import { HttpResponse, http } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import {
  ChallengeError,
  HttpError,
  ParseError,
  PostNotFoundError,
  RateLimitError,
} from '../lib/errors.js';
import { DEFAULT_USER_AGENT, HttpClient } from '../lib/http.js';
import type { ChallengeSolver, SolvedSession } from '../lib/solver.js';
import { BASE_URL, fixture, server } from './setup.js';

const API = `${BASE_URL}/api/posts`;
const REFERER = `${BASE_URL}/it/profile/nasa/`;
const SOLVER_UA = 'SolverBrowser/1.0';

function solved(overrides: Partial<SolvedSession> = {}): SolvedSession {
  return {
    cookies: { cf_clearance: 'clear' },
    userAgent: SOLVER_UA,
    status: 200,
    body: '<html>ok</html>',
    ...overrides,
  };
}

function fakeSolver(
  ...sessions: SolvedSession[]
): ChallengeSolver & { solve: ReturnType<typeof vi.fn> } {
  const queue = [...sessions];
  return {
    solve: vi.fn(async () => queue.shift() ?? solved()),
  };
}

function client(options: ConstructorParameters<typeof HttpClient>[0] = {}): {
  http: HttpClient;
  sleeps: number[];
} {
  const sleeps: number[] = [];
  return {
    http: new HttpClient({
      retryBackoffMs: 100,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      ...options,
    }),
    sleeps,
  };
}

const challenge = (status = 403): HttpResponse =>
  new HttpResponse(fixture('challenge-429.html'), {
    status,
    headers: { 'content-type': 'text/html', server: 'cloudflare' },
  });

describe('HttpClient.getJson', () => {
  it('sends browser-like headers and no cookie before any solve', async () => {
    let request: Request | undefined;
    server.use(
      http.get(API, ({ request: r }) => {
        request = r;
        return HttpResponse.json({ ok: true });
      }),
    );
    const { http: h } = client();

    const data = await h.getJson('posts', { username: 'nasa' }, REFERER);

    expect(data).toEqual({ ok: true });
    expect(request?.url).toBe(`${API}?username=nasa`);
    expect(request?.headers.get('user-agent')).toBe(DEFAULT_USER_AGENT);
    expect(request?.headers.get('referer')).toBe(REFERER);
    expect(request?.headers.get('x-requested-with')).toBe('XMLHttpRequest');
    expect(request?.headers.get('cookie')).toBeNull();
  });

  it('on 429 backs off, re-solves, and retries with the solver cookies and User-Agent', async () => {
    const requests: Request[] = [];
    server.use(
      http.get(API, ({ request }) => {
        requests.push(request);
        return requests.length === 1 ? challenge(429) : HttpResponse.json({ ok: true });
      }),
    );
    const solver = fakeSolver(solved());
    const { http: h, sleeps } = client({ solver });

    await expect(h.getJson('posts', {}, REFERER)).resolves.toEqual({ ok: true });

    expect(solver.solve).toHaveBeenCalledExactlyOnceWith(REFERER);
    expect(sleeps).toEqual([100]);
    expect(requests[1].headers.get('cookie')).toBe('cf_clearance=clear');
    expect(requests[1].headers.get('user-agent')).toBe(SOLVER_UA);
    expect(h.getUserAgent()).toBe(SOLVER_UA);
    expect(h.getCookieHeader()).toBe('cf_clearance=clear');
  });

  it('on a 403 challenge re-solves immediately (no backoff)', async () => {
    let calls = 0;
    server.use(http.get(API, () => (++calls === 1 ? challenge() : HttpResponse.json({ ok: 1 }))));
    const solver = fakeSolver();
    const { http: h, sleeps } = client({ solver });

    await expect(h.getJson('posts', {}, REFERER)).resolves.toEqual({ ok: 1 });

    expect(solver.solve).toHaveBeenCalledOnce();
    expect(sleeps).toEqual([]);
  });

  it('throws ChallengeError at once on a 403 challenge without a solver', async () => {
    server.use(http.get(API, () => challenge()));
    const { http: h } = client();

    await expect(h.getJson('posts', {}, REFERER)).rejects.toThrow(ChallengeError);
  });

  it('gives up with ChallengeError when the challenge survives every re-solve', async () => {
    server.use(http.get(API, () => challenge()));
    const solver = fakeSolver();
    const { http: h } = client({ solver, maxRetries: 2 });

    await expect(h.getJson('posts', {}, REFERER)).rejects.toThrow(ChallengeError);
    expect(solver.solve).toHaveBeenCalledTimes(2);
  });

  it('backs off exponentially on 429 without a solver, then throws RateLimitError', async () => {
    server.use(http.get(API, () => challenge(429)));
    const { http: h, sleeps } = client({ maxRetries: 3 });

    await expect(h.getJson('posts', {}, REFERER)).rejects.toThrow(RateLimitError);
    expect(sleeps).toEqual([100, 200, 400]);
  });

  it('solves only once when parallel requests hit the limit together', async () => {
    const seen = new Set<string>();
    server.use(
      http.get(API, ({ request }) => {
        const user = new URL(request.url).searchParams.get('username') ?? '';
        if (!request.headers.get('cookie') && !seen.has(user)) {
          seen.add(user);
          return challenge(429);
        }
        return HttpResponse.json({ user });
      }),
    );
    const solver = {
      solve: vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return solved();
      }),
    };
    const { http: h } = client({ solver });

    const results = await Promise.all([
      h.getJson('posts', { username: 'a' }, REFERER),
      h.getJson('posts', { username: 'b' }, REFERER),
    ]);

    expect(results).toEqual([{ user: 'a' }, { user: 'b' }]);
    expect(solver.solve).toHaveBeenCalledOnce();
  });

  it('drops an expired solver session before the next request', async () => {
    const requests: Request[] = [];
    server.use(
      http.get(API, ({ request }) => {
        requests.push(request);
        return requests.length === 1 ? challenge() : HttpResponse.json({ ok: true });
      }),
    );
    let now = 1_000_000;
    const solver = fakeSolver(solved({ expiresAt: 1_100_000 }));
    const { http: h } = client({ solver, now: () => now });
    await h.getJson('posts', {}, REFERER);
    expect(h.getCookieHeader()).toBe('cf_clearance=clear');

    now = 1_100_000;
    await h.getJson('posts', {}, REFERER);

    expect(requests[2].headers.get('cookie')).toBeNull();
    expect(h.getCookieHeader()).toBe('');
  });

  it('retries 5xx and network errors, then surfaces the failure', async () => {
    let calls = 0;
    server.use(
      http.get(API, () =>
        ++calls < 3 ? new HttpResponse(null, { status: 502 }) : HttpResponse.json({ ok: 1 }),
      ),
    );
    const { http: h, sleeps } = client();

    await expect(h.getJson('posts', {}, REFERER)).resolves.toEqual({ ok: 1 });
    expect(sleeps).toEqual([100, 200]);

    server.use(http.get(API, () => HttpResponse.error()));
    await expect(client({ maxRetries: 1 }).http.getJson('posts', {}, REFERER)).rejects.toThrow();
  });

  it('maps other statuses to HttpError, bad bodies to ParseError and a 200 interstitial to ChallengeError', async () => {
    const { http: h } = client();

    server.use(http.get(API, () => new HttpResponse(null, { status: 404 })));
    await expect(h.getJson('posts', {}, REFERER)).rejects.toThrow(HttpError);

    server.use(http.get(API, () => new HttpResponse('<html>oops</html>')));
    await expect(h.getJson('posts', {}, REFERER)).rejects.toThrow(ParseError);

    server.use(http.get(API, () => new HttpResponse(fixture('challenge-429.html'))));
    await expect(h.getJson('posts', {}, REFERER)).rejects.toThrow(ChallengeError);
  });
});

describe('HttpClient.getPostHtml', () => {
  it('needs a solver', async () => {
    const { http: h } = client();

    await expect(h.getPostHtml('1')).rejects.toThrow(/ChallengeSolver/);
  });

  it('returns the solved page and keeps its session for later requests', async () => {
    const solver = fakeSolver(solved({ body: '<html>post</html>' }));
    const { http: h } = client({ solver });

    await expect(h.getPostHtml('6717203271224149681936')).resolves.toBe('<html>post</html>');

    expect(solver.solve).toHaveBeenCalledWith(`${BASE_URL}/it/post/6717203271224149681936/`);
    expect(h.getUserAgent()).toBe(SOLVER_UA);
  });

  it('maps a 404 page to PostNotFoundError', async () => {
    const { http: h } = client({ solver: fakeSolver(solved({ status: 404 })) });

    await expect(h.getPostHtml('1')).rejects.toThrow(PostNotFoundError);
  });

  it('retries a challenge page and a failing solve, then succeeds', async () => {
    const solver = {
      solve: vi
        .fn()
        .mockResolvedValueOnce(solved({ body: fixture('challenge-429.html') }))
        .mockRejectedValueOnce(new ChallengeError('unreachable'))
        .mockResolvedValueOnce(solved({ body: '<html>post</html>' })),
    };
    const { http: h, sleeps } = client({ solver });

    await expect(h.getPostHtml('1')).resolves.toBe('<html>post</html>');
    expect(sleeps).toEqual([100, 200]);
  });

  it('gives up: rethrows the solver error, or reports rate limits and challenges', async () => {
    const failing = { solve: vi.fn().mockRejectedValue(new ChallengeError('down')) };
    await expect(client({ solver: failing, maxRetries: 1 }).http.getPostHtml('1')).rejects.toThrow(
      /down/,
    );

    const limited = fakeSolver(solved({ status: 429 }), solved({ status: 429 }));
    await expect(client({ solver: limited, maxRetries: 1 }).http.getPostHtml('1')).rejects.toThrow(
      RateLimitError,
    );

    const blocked = fakeSolver(
      solved({ body: fixture('challenge-429.html') }),
      solved({ body: fixture('challenge-429.html') }),
    );
    await expect(client({ solver: blocked, maxRetries: 1 }).http.getPostHtml('1')).rejects.toThrow(
      ChallengeError,
    );
  });
});

describe('HttpClient urls', () => {
  it('builds locale-aware, encoded page urls', () => {
    const h = new HttpClient({ baseUrl: 'https://example.test/', locale: 'en' });

    expect(h.profileUrl('a b')).toBe('https://example.test/en/profile/a%20b/');
    expect(h.postUrl('123')).toBe('https://example.test/en/post/123/');
  });
});
