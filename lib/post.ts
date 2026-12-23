import { ParseError } from './errors.js';
import { decodeEntities, htmlToText, parseCount } from './html.js';
import type { HttpClient } from './http.js';
import { decodeIgCacheKey, pkToDate } from './ids.js';
import type { MediaKind, Post, PostKind, PostMedia } from './types.js';

const VIEW_START = '<div class="view">';
const META_START = '<div class="meta">';

function isVideoUrl(url: string): boolean {
  try {
    return new URL(url).pathname.endsWith('.mp4');
  } catch {
    return false;
  }
}

/** Collect every `downbtn` link (one per carousel slide) in page order. */
function parseMedia(region: string): PostMedia[] {
  const media: PostMedia[] = [];
  for (const tag of region.matchAll(/<a\b[^>]*>/g)) {
    if (!/class="[^"]*\bdownbtn\b[^"]*"/.test(tag[0])) {
      continue;
    }
    const href = tag[0].match(/\bhref="([^"]+)"/)?.[1];
    if (!href) {
      continue;
    }
    const url = decodeEntities(href);
    const kind: MediaKind = isVideoUrl(url) ? 'video' : 'image';
    const pk = kind === 'image' ? decodeIgCacheKey(url) : undefined;
    media.push(pk ? { kind, url, pk } : { kind, url });
  }
  return media;
}

function parseUploadDate(html: string): string | undefined {
  for (const block of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const data: unknown = JSON.parse(block[1]);
      const nodes = Array.isArray(data) ? data : [data];
      for (const node of nodes) {
        const value = (node as { uploadDate?: unknown }).uploadDate;
        if (typeof value === 'string') {
          return value;
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks; the date is optional.
    }
  }
  return undefined;
}

function kindOf(media: PostMedia[]): PostKind {
  if (media.length > 1) {
    return 'carousel';
  }
  return media[0]?.kind === 'video' ? 'video' : 'image';
}

/**
 * Parse a Pixnoy post page into a {@link Post}.
 *
 * @param html - The rendered page, as returned by the solver.
 * @param postId - The Pixnoy post id the page was requested for.
 * @param url - The page URL (for error messages).
 * @throws {ParseError} When the page has no downloadable media or no author.
 */
export function parsePost(html: string, postId: string, url: string): Post {
  const viewStart = html.indexOf(VIEW_START);
  const metaStart = html.indexOf(META_START, viewStart);
  const region =
    viewStart === -1 ? '' : html.slice(viewStart, metaStart === -1 ? undefined : metaStart);
  const media = parseMedia(region);
  if (media.length === 0) {
    throw new ParseError(url, 'no downloadable media found on the post page');
  }

  const username = html.match(
    /<div class="username">\s*<h2><a href="[^"]*\/profile\/([^/"]+)\/?"/,
  )?.[1];
  if (!username) {
    throw new ParseError(url, 'author not found on the post page');
  }
  const fullName = html.match(/<h1 class="fullname"><a[^>]*>([^<]*)<\/a>/)?.[1];
  const captionHtml = html.match(/<div class="sum_full">([\s\S]*?)<\/div>/)?.[1]?.trim() ?? '';
  const like = html.match(/count_item_like[\s\S]*?<span class="num">([^<]*)</)?.[1];
  const comment = html.match(/count_item_comment[\s\S]*?<span class="num">([^<]*)</)?.[1];

  const mediaPks = media.flatMap((item) => (item.pk ? [item.pk] : []));
  const uploadDate = parseUploadDate(html);

  const post: Post = {
    id: postId,
    kind: kindOf(media),
    url,
    username: decodeURIComponent(username),
    caption: htmlToText(captionHtml),
    captionHtml,
    media,
    mediaPks,
  };
  if (fullName) {
    post.fullName = decodeEntities(fullName);
  }
  if (uploadDate) {
    post.uploadDate = uploadDate;
    const takenAt = new Date(uploadDate);
    if (!Number.isNaN(takenAt.getTime())) {
      post.takenAt = takenAt;
      post.takenAtSource = 'uploadDate';
    }
  }
  if (!post.takenAt && mediaPks.length > 0) {
    post.takenAt = pkToDate(mediaPks[0]);
    post.takenAtSource = 'mediaPk';
  }
  const likeCount = parseCount(like);
  const commentCount = parseCount(comment);
  if (likeCount !== undefined) {
    post.likeCount = likeCount;
  }
  if (commentCount !== undefined) {
    post.commentCount = commentCount;
  }
  return post;
}

/**
 * Fetch and parse a post page through the solver.
 *
 * @param http - The HTTP client (needs a solver).
 * @param postId - Pixnoy post id.
 */
export async function fetchPost(http: HttpClient, postId: string): Promise<Post> {
  const html = await http.getPostHtml(postId);
  return parsePost(html, postId, http.postUrl(postId));
}
