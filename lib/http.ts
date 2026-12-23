import { isChallengePage, isCloudflareChallenge } from './challenge.js';
import {
  ChallengeError,
  HttpError,
  ParseError,
  PostNotFoundError,
  RateLimitError,
} from './errors.js';
import type { ChallengeSolver, SolvedSession } from './solver.js';
import { httpsTransport, type Transport } from './transport.js';

/** Default site root. */
export const DEFAULT_BASE_URL = 'https://www.pixnoy.com';

/**
 * Default User-Agent. Cloudflare answers `/api/*` with `403` to default
 * library User-Agents (`curl/x`, Node) but accepts a current browser one.
 */
export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0';

/** Options for the low-level {@link HttpClient}. */
export interface HttpClientOptions {
  /** Site root. Defaults to {@link DEFAULT_BASE_URL}. */
  baseUrl?: string;
  /** Interface language segment used in page URLs. Defaults to `it`. */
  locale?: string;
  /** Solver used to clear Cloudflare and to load post pages. */
  solver?: ChallengeSolver;
  /** Initial User-Agent. The solver's User-Agent replaces it after a solve. */
  userAgent?: string;
  /** Retries on 429, challenge, 5xx and network errors. Defaults to 3. */
  maxRetries?: number;
  /** Base backoff in ms, doubled each retry. Defaults to 5000. */
  retryBackoffMs?: number;
  /** Per-request timeout in ms. Defaults to 30000. */
  timeoutMs?: number;
  /** Injectable GET transport. Defaults to {@link httpsTransport}. */
  transport?: Transport;
  /** Injectable sleep, mainly for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable clock, mainly for tests. */
  now?: () => number;
}

interface Session {
  cookies: Record<string, string>;
  userAgent: string;
  expiresAt?: number;
}

const EXPIRY_MARGIN_MS = 60_000;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Low-level HTTP client for Pixnoy.
 *
 * - Feed requests (`/api/*`) go through a browser-like GET. They need no cookies
 *   and no solver while Cloudflare is quiet.
 * - On a challenge or a `429` the client backs off, asks the solver for a fresh
 *   session (cookies + User-Agent) and retries; the session is then reused for
 *   every later request until it fails or expires.
 * - Post pages always go through the solver: a plain GET gets `403`, even with a
 *   valid `cf_clearance` and the solver's User-Agent.
 */
export class HttpClient {
  readonly baseUrl: string;
  readonly locale: string;
  private readonly solver?: ChallengeSolver;
  private readonly maxRetries: number;
  private readonly retryBackoffMs: number;
  private readonly timeoutMs: number;
  private readonly transport: Transport;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private session: Session;
  private pendingSolve?: Promise<void>;

  constructor(options: HttpClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.locale = options.locale ?? 'it';
    this.solver = options.solver;
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBackoffMs = options.retryBackoffMs ?? 5_000;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.transport = options.transport ?? httpsTransport;
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? Date.now;
    this.session = { cookies: {}, userAgent: options.userAgent ?? DEFAULT_USER_AGENT };
  }

  /** Page URL of a profile, in the configured locale. */
  profileUrl(username: string): string {
    return `${this.baseUrl}/${this.locale}/profile/${encodeURIComponent(username)}/`;
  }

  /** Page URL of a post, in the configured locale. */
  postUrl(postId: string): string {
    return `${this.baseUrl}/${this.locale}/post/${encodeURIComponent(postId)}/`;
  }

  /** Current User-Agent (the solver's, once a solve happened). */
  getUserAgent(): string {
    return this.session.userAgent;
  }

  /** Cookie header for the current session; empty before any solve. */
  getCookieHeader(): string {
    return Object.entries(this.session.cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }

  /**
   * GET a JSON endpoint under `/api`, with retry, backoff, and re-solve on
   * `429` / Cloudflare challenge.
   *
   * @param endpoint - Path under `/api`, e.g. `posts`.
   * @param query - Query-string parameters.
   * @param referer - Page the request pretends to come from; also what the
   *   solver loads when a new session is needed.
   */
  async getJson<T>(endpoint: string, query: Record<string, string>, referer: string): Promise<T> {
    const url = `${this.baseUrl}/api/${endpoint}?${new URLSearchParams(query)}`;
    for (let attempt = 0; ; attempt += 1) {
      this.dropExpiredSession();
      let response: Awaited<ReturnType<Transport>> | undefined;
      let networkError: unknown;
      try {
        response = await this.transport({
          url,
          headers: this.apiHeaders(referer),
          timeoutMs: this.timeoutMs,
        });
      } catch (error) {
        networkError = error;
      }

      if (response?.status === 200) {
        if (isCloudflareChallenge(403, response.headers, response.body)) {
          throw new ChallengeError(undefined, url);
        }
        try {
          return JSON.parse(response.body) as T;
        } catch {
          throw new ParseError(url, snippet(response.body));
        }
      }

      const last = attempt >= this.maxRetries;
      if (response === undefined) {
        if (last) {
          throw networkError instanceof Error ? networkError : new Error('Request failed');
        }
        await this.sleep(this.retryBackoffMs * 2 ** attempt);
        continue;
      }

      const challenge = isCloudflareChallenge(response.status, response.headers, response.body);
      if (response.status === 429 || challenge) {
        if (last || (response.status !== 429 && !this.solver)) {
          throw response.status === 429
            ? new RateLimitError(url)
            : new ChallengeError(undefined, url);
        }
        if (response.status === 429) {
          await this.sleep(this.retryBackoffMs * 2 ** attempt);
        }
        if (this.solver) {
          await this.renewSession(referer);
        }
        continue;
      }
      if (response.status >= 500 && !last) {
        await this.sleep(this.retryBackoffMs * 2 ** attempt);
        continue;
      }
      throw new HttpError(response.status, url);
    }
  }

  /**
   * Load a post page through the solver and return its HTML. Costs one browser
   * load (5 to 17 s); a plain GET is rejected with `403`.
   *
   * @param postId - Pixnoy post id.
   * @throws {ChallengeError} When no solver is configured or the solver keeps failing.
   * @throws {PostNotFoundError} When the page answers 404.
   */
  async getPostHtml(postId: string): Promise<string> {
    const url = this.postUrl(postId);
    if (!this.solver) {
      throw new ChallengeError('Post pages need a ChallengeSolver (e.g. ByparrSolver)', url);
    }
    for (let attempt = 0; ; attempt += 1) {
      const last = attempt >= this.maxRetries;
      let solved: SolvedSession | undefined;
      try {
        solved = await this.solver.solve(url);
      } catch (error) {
        if (last) {
          throw error;
        }
      }
      if (solved) {
        this.adopt(solved);
        if (solved.status === 404) {
          throw new PostNotFoundError(postId);
        }
        if (solved.status === 200 && !isChallengePage(solved.body)) {
          return solved.body;
        }
        if (last) {
          throw solved.status === 429
            ? new RateLimitError(url)
            : new ChallengeError(undefined, url);
        }
      }
      await this.sleep(this.retryBackoffMs * 2 ** attempt);
    }
  }

  private apiHeaders(referer: string): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': this.session.userAgent,
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'it-IT,it;q=0.8,en-US;q=0.5,en;q=0.3',
      Referer: referer,
      'X-Requested-With': 'XMLHttpRequest',
    };
    const cookie = this.getCookieHeader();
    if (cookie) {
      headers.Cookie = cookie;
    }
    return headers;
  }

  private adopt(solved: SolvedSession): void {
    this.session = {
      cookies: { ...solved.cookies },
      userAgent: solved.userAgent,
      expiresAt: solved.expiresAt,
    };
  }

  private dropExpiredSession(): void {
    const { expiresAt } = this.session;
    if (expiresAt !== undefined && this.now() >= expiresAt - EXPIRY_MARGIN_MS) {
      this.session = { cookies: {}, userAgent: this.session.userAgent };
    }
  }

  /** Solve once even when several requests fail at the same time. */
  private renewSession(url: string): Promise<void> {
    this.pendingSolve ??= (async () => {
      try {
        const solver = this.solver;
        if (!solver) {
          return;
        }
        this.adopt(await solver.solve(url));
      } finally {
        this.pendingSolve = undefined;
      }
    })();
    return this.pendingSolve;
  }
}

function snippet(body: string): string {
  return body.slice(0, 120).replace(/\s+/g, ' ').trim();
}
