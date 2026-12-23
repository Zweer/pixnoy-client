/**
 * A resolved session produced by a {@link ChallengeSolver}: the cookies to
 * replay, the User-Agent that must accompany them, and the page the solver
 * loaded while solving.
 */
export interface SolvedSession {
  /** Cookie name to value map (includes `cf_clearance` when a challenge was solved). */
  cookies: Record<string, string>;
  /** User-Agent string paired with the solved cookies. */
  userAgent: string;
  /** HTTP status of the solved page. */
  status: number;
  /** Rendered HTML of the solved page. */
  body: string;
  /** Epoch ms when the clearance expires, when the solver reports it. */
  expiresAt?: number;
}

/**
 * Abstraction for an external service that loads a URL in a real browser,
 * clears any Cloudflare challenge, and returns the rendered page together with
 * a replayable {@link SolvedSession}. Implementations must throw a
 * `ChallengeError` on failure.
 */
export interface ChallengeSolver {
  /**
   * Load `url` through the solver.
   *
   * @param url - The URL to request through the solver.
   */
  solve(url: string): Promise<SolvedSession>;
}
