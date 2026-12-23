/** Base class for all errors thrown by the Pixnoy client. */
export class PixnoyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PixnoyError';
  }
}

/**
 * Thrown when Cloudflare serves an anti-bot challenge that could not be
 * cleared, or when a configured {@link ChallengeSolver} (e.g. `ByparrSolver`)
 * fails. Post pages always need a solver: configure one (such as a
 * `ByparrSolver`).
 */
export class ChallengeError extends PixnoyError {
  constructor(
    message = 'Cloudflare challenge encountered: a ChallengeSolver (e.g. ByparrSolver) is required or failed',
    public readonly url?: string,
  ) {
    super(url ? `${message} (${url})` : message);
    this.name = 'ChallengeError';
  }
}

/**
 * Thrown when the site keeps answering `429 Too Many Requests` after all
 * retries (and re-solves) were used. Slow the crawl down (`pageDelayMs`).
 */
export class RateLimitError extends PixnoyError {
  constructor(public readonly url: string) {
    super(`Rate limited (HTTP 429): ${url}`);
    this.name = 'RateLimitError';
  }
}

/**
 * Thrown when a profile cannot be resolved (`profile.m_code !== 200` in the
 * API response): the account does not exist, is private, or is otherwise
 * unavailable on Pixnoy.
 */
export class ProfileError extends PixnoyError {
  constructor(
    public readonly username: string,
    public readonly code: number,
    public readonly detail?: string,
  ) {
    super(`Profile unavailable: ${username} (code ${code}${detail ? `, ${detail}` : ''})`);
    this.name = 'ProfileError';
  }
}

/** Thrown when a post page does not exist (HTTP 404 from the solver). */
export class PostNotFoundError extends PixnoyError {
  constructor(public readonly postId: string) {
    super(`Post not found: ${postId}`);
    this.name = 'PostNotFoundError';
  }
}

/** Thrown for unexpected, non-mapped HTTP failures. */
export class HttpError extends PixnoyError {
  constructor(
    public readonly status: number,
    public readonly url: string,
    message?: string,
  ) {
    super(message ?? `Unexpected HTTP ${status} (${url})`);
    this.name = 'HttpError';
  }
}

/**
 * Thrown when a response body cannot be parsed: not valid JSON from `/api/*`,
 * or a post page whose markup no longer matches what the parser expects.
 */
export class ParseError extends PixnoyError {
  constructor(
    public readonly url: string,
    public readonly bodySnippet: string,
  ) {
    super(`Could not parse response (${url}): ${bodySnippet}`);
    this.name = 'ParseError';
  }
}

/**
 * Thrown when the Instagram CDN refuses a media URL with `403`/`410`: the
 * signed URL has expired (`oe=` is about 4 days after issue). Fetch the post
 * again to get fresh URLs and download right away.
 */
export class ExpiredUrlError extends PixnoyError {
  constructor(public readonly url: string) {
    super(`Media URL expired or rejected: ${url}`);
    this.name = 'ExpiredUrlError';
  }
}

/** Thrown when a media download exceeds the configured `maxBytes` cap. */
export class MediaTooLargeError extends PixnoyError {
  constructor(
    public readonly url: string,
    public readonly maxBytes: number,
    public readonly actualBytes: number,
  ) {
    super(`Media exceeds the ${maxBytes}-byte limit (got ${actualBytes}): ${url}`);
    this.name = 'MediaTooLargeError';
  }
}
