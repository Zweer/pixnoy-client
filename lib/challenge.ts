/**
 * Detect a Cloudflare anti-bot interstitial from a response status and body.
 * Cloudflare answers `403` (managed challenge) or `429` (rate limit) with the
 * "Just a moment..." page, or sets the `cf-mitigated: challenge` header.
 *
 * @param status - HTTP status of the response.
 * @param headers - Lower-cased response headers.
 * @param body - The response body, if available.
 * @returns `true` when the response is a Cloudflare challenge.
 */
export function isCloudflareChallenge(
  status: number,
  headers: Record<string, string>,
  body?: string,
): boolean {
  if (status !== 403 && status !== 429 && status !== 503) {
    return false;
  }
  if (headers['cf-mitigated']) {
    return true;
  }
  return Boolean(body?.includes('Just a moment'));
}

/**
 * Is this HTML the Cloudflare "Just a moment..." interstitial (as opposed to a
 * real page)? Used on pages a solver returned with a `200`.
 */
export function isChallengePage(body: string): boolean {
  return /<title>\s*Just a moment/i.test(body);
}
