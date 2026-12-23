import type { Post } from './types.js';

/** Instagram media ids are `(ms since 2011-08-24T21:07:01.721Z) << 23 | shard | seq`. */
const INSTAGRAM_EPOCH_MS = 1_314_220_021_721n;

/**
 * Publication time encoded in an Instagram media pk (UTC).
 *
 * @param pk - Numeric media id, e.g. `4057922842305244203`.
 */
export function pkToDate(pk: string): Date {
  return new Date(Number((BigInt(pk) >> 23n) + INSTAGRAM_EPOCH_MS));
}

/**
 * Decode the numeric media pk hidden in a CDN URL's `ig_cache_key` query
 * parameter (url-encoded base64 of `<pk>`, followed by `.3-ccb7-5`).
 *
 * @param url - A direct Instagram CDN URL.
 * @returns The pk, or `undefined` when the URL has no usable `ig_cache_key`.
 */
export function decodeIgCacheKey(url: string): string | undefined {
  let value: string | null;
  try {
    value = new URL(url).searchParams.get('ig_cache_key');
  } catch {
    return undefined;
  }
  if (!value) {
    return undefined;
  }
  const decoded = Buffer.from(value.split('.')[0], 'base64').toString('utf8');
  return /^\d{10,22}$/.test(decoded) ? decoded : undefined;
}

/**
 * When a signed Instagram CDN URL stops working (`oe` query parameter, hex
 * epoch seconds). Observed lifetime: about 4 days.
 *
 * @param url - A direct Instagram CDN URL.
 */
export function mediaUrlExpiresAt(url: string): Date | undefined {
  try {
    const oe = new URL(url).searchParams.get('oe');
    return oe && /^[0-9a-f]+$/i.test(oe) ? new Date(Number.parseInt(oe, 16) * 1000) : undefined;
  } catch {
    return undefined;
  }
}

/** Tuning for {@link matchesInstagramPk}. */
export interface MatchOptions {
  /**
   * How long after its last child a carousel's own pk may be. Typical gap is 5
   * to 8 seconds, but a post prepared in the app for 43 minutes was seen.
   * Defaults to 1 hour.
   */
  carouselWindowMs?: number;
  /** Allowed distance between a video's `uploadDate` and the pk time. Defaults to 60000. */
  videoToleranceMs?: number;
}

const CAROUSEL_LEAD_MS = 5_000;

/**
 * Does `pk` (an Instagram post id, e.g. the id StoryNavigation returns) identify
 * this post? Pixnoy exposes the media pks, not the post's own pk:
 *
 * - Photo: the post pk IS the photo pk, so the match is exact (verified).
 * - Carousel: the post pk is not among the child pks. Children are created
 *   BEFORE the post (5 to 8 s typically, 43 min once), so the match is a time
 *   window from the first child to the last child plus `carouselWindowMs`.
 * - Video: no pk is exposed; the pk time must be within `videoToleranceMs` of
 *   `uploadDate`.
 *
 * Windowed matches are heuristics: two posts of one account inside the window
 * would collide, so also compare the caption when it matters.
 *
 * @param post - A post from {@link PixnoyClient.getPost}.
 * @param pk - The Instagram post pk to test.
 */
export function matchesInstagramPk(
  post: Pick<Post, 'kind' | 'mediaPks' | 'takenAt'>,
  pk: string,
  options: MatchOptions = {},
): boolean {
  if (post.mediaPks.includes(pk)) {
    return true;
  }
  const t = pkToDate(pk).getTime();
  if (post.kind === 'carousel' && post.mediaPks.length > 0) {
    const times = post.mediaPks.map((p) => pkToDate(p).getTime());
    const window = options.carouselWindowMs ?? 3_600_000;
    return t >= Math.min(...times) - CAROUSEL_LEAD_MS && t <= Math.max(...times) + window;
  }
  if (post.kind === 'video' && post.takenAt) {
    return Math.abs(t - post.takenAt.getTime()) <= (options.videoToleranceMs ?? 60_000);
  }
  return false;
}
