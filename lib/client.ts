import { ByparrSolver } from './byparr.js';
import { HttpClient, type HttpClientOptions } from './http.js';
import { type DownloadOptions, downloadMedia } from './media.js';
import { fetchPost } from './post.js';
import { fetchPostsPage } from './posts.js';
import type { Feed, Post, PostSummary, PostsCursor, PostsPage } from './types.js';

/** Options accepted by {@link PixnoyClient}. */
export interface PixnoyClientOptions extends HttpClientOptions {
  /**
   * Convenience: build a `ByparrSolver` for this URL. Used only when `solver`
   * is not given. Without any solver, feeds work while Cloudflare is quiet and
   * `getPost` is unavailable.
   */
  byparrUrl?: string;
  /** With `byparrUrl`: pass `blockMedia` to the built `ByparrSolver`. Defaults to `false`. */
  byparrBlockMedia?: boolean;
  /**
   * Pause between pages while iterating, in ms: a fixed number, or a
   * `[min, max]` range picked at random. Defaults to `[2500, 4000]`, which got
   * through 690+ pages without a `429`; 500 ms triggers one after about 10.
   */
  pageDelayMs?: number | readonly [number, number];
  /** Per-download size cap in bytes. Defaults to 100 MiB. */
  maxDownloadBytes?: number;
  /** Injectable fetch used for media downloads (and the Byparr call). */
  fetch?: typeof fetch;
  /** Injectable random source in `[0, 1)`, mainly for tests. */
  random?: () => number;
}

/** Options for {@link PixnoyClient.pages} and {@link PixnoyClient.posts}. */
export interface IterateOptions {
  /** `posts` (default) or `reels`. */
  feed?: Feed;
  /** Resume from a previously returned `nextCursor`. */
  cursor?: PostsCursor;
  /** Override the client's default pause between pages. */
  pageDelayMs?: number | readonly [number, number];
  /** Stop after this many pages. */
  maxPages?: number;
  /** Abort the iteration (checked between pages). */
  signal?: AbortSignal;
}

const DEFAULT_PAGE_DELAY_MS = [2_500, 4_000] as const;

/**
 * High-level facade for Pixnoy.
 *
 * @example
 * ```ts
 * const client = new PixnoyClient({ byparrUrl: 'http://localhost:8191' });
 * for await (const summary of client.posts('mixeriofficial')) {
 *   const post = await client.getPost(summary.id); // needs Byparr, ~16 s each
 *   for (const media of post.media) {
 *     const bytes = await client.downloadMedia(media.url);
 *   }
 * }
 * ```
 */
export class PixnoyClient {
  private readonly http: HttpClient;
  private readonly pageDelayMs: number | readonly [number, number];
  private readonly download: DownloadOptions;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;

  constructor(options: PixnoyClientOptions = {}) {
    const solver =
      options.solver ??
      (options.byparrUrl
        ? new ByparrSolver({
            baseUrl: options.byparrUrl,
            fetch: options.fetch,
            ...(options.byparrBlockMedia ? { blockMedia: true } : {}),
          })
        : undefined);
    this.http = new HttpClient({ ...options, solver });
    this.pageDelayMs = options.pageDelayMs ?? DEFAULT_PAGE_DELAY_MS;
    this.download = { maxBytes: options.maxDownloadBytes, fetch: options.fetch };
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
  }

  /**
   * Fetch a single page of a profile's feed. The first page (no cursor) also
   * validates the profile.
   *
   * @param username - Public Instagram username.
   * @throws {ProfileError} When the profile is unavailable.
   */
  getPostsPage(
    username: string,
    options: { feed?: Feed; cursor?: PostsCursor } = {},
  ): Promise<PostsPage> {
    return fetchPostsPage(this.http, username, options.feed ?? 'posts', options.cursor);
  }

  /**
   * Iterate a profile's feed page by page, pausing between pages. Each page
   * carries a `nextCursor` you can persist to resume later.
   *
   * @param username - Public Instagram username.
   */
  async *pages(username: string, options: IterateOptions = {}): AsyncGenerator<PostsPage> {
    const feed = options.feed ?? 'posts';
    let cursor = options.cursor;
    for (
      let pageNumber = 0;
      options.maxPages === undefined || pageNumber < options.maxPages;
      pageNumber += 1
    ) {
      options.signal?.throwIfAborted();
      const page = await fetchPostsPage(this.http, username, feed, cursor);
      yield page;
      if (!page.nextCursor) {
        return;
      }
      cursor = page.nextCursor;
      await this.sleep(this.pause(options.pageDelayMs ?? this.pageDelayMs));
    }
  }

  /**
   * Iterate every post of a profile in Pixnoy's order (mostly, not strictly,
   * newest first). An 8000-post profile is about 690 pages, roughly 40 minutes
   * with the default pause.
   *
   * @param username - Public Instagram username.
   */
  async *posts(
    username: string,
    options: IterateOptions & { maxPosts?: number } = {},
  ): AsyncGenerator<PostSummary> {
    let count = 0;
    for await (const page of this.pages(username, options)) {
      for (const item of page.items) {
        if (options.maxPosts !== undefined && count >= options.maxPosts) {
          return;
        }
        count += 1;
        yield item;
      }
    }
  }

  /**
   * Fetch full post details: every carousel slide in full resolution, video
   * URLs, caption, publication time and the Instagram media pks.
   *
   * Costs one Byparr browser load (5 to 17 s). Pixnoy answers `403` to plain
   * requests for post pages, so a solver is required.
   *
   * @param postId - Pixnoy post id (`PostSummary.id`).
   * @throws {ChallengeError} Without a solver, or when it keeps failing.
   * @throws {PostNotFoundError} When the post does not exist.
   */
  getPost(postId: string): Promise<Post> {
    return fetchPost(this.http, postId);
  }

  /**
   * Download a media file (`PostMedia.url`). Do it right after `getPost`: the
   * signed URL expires after about 4 days.
   *
   * @param url - Direct Instagram CDN URL.
   */
  downloadMedia(url: string): Promise<Uint8Array> {
    return downloadMedia(url, this.download);
  }

  private pause(delay: number | readonly [number, number]): number {
    if (typeof delay === 'number') {
      return delay;
    }
    const [min, max] = delay;
    return Math.round(min + this.random() * (max - min));
  }
}
