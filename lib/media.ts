import { ExpiredUrlError, HttpError, MediaTooLargeError } from './errors.js';

/** Options for {@link downloadMedia}. */
export interface DownloadOptions {
  /** Abort with {@link MediaTooLargeError} above this size. Defaults to 100 MiB. */
  maxBytes?: number;
  /** Injectable fetch, mainly for testing. Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Request timeout in ms. Defaults to 120000. */
  timeoutMs?: number;
}

const DEFAULT_MAX_BYTES = 100 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;

/**
 * Download a media file from its direct Instagram CDN URL. No login, cookies or
 * Cloudflare session are needed, but the URL is signed and stops working about
 * 4 days after issue: download right after reading the post.
 *
 * @param url - A `PostMedia.url` (or `PostSummary.thumbnailUrl`).
 * @throws {ExpiredUrlError} On `403` / `410`.
 * @throws {MediaTooLargeError} When the file exceeds `maxBytes`.
 * @throws {HttpError} On any other non-2xx status.
 */
export async function downloadMedia(
  url: string,
  options: DownloadOptions = {},
): Promise<Uint8Array> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });

  if (response.status === 403 || response.status === 410) {
    throw new ExpiredUrlError(url);
  }
  if (!response.ok) {
    throw new HttpError(response.status, url);
  }

  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new MediaTooLargeError(url, maxBytes, declared);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) {
    throw new MediaTooLargeError(url, maxBytes, bytes.byteLength);
  }
  return bytes;
}
