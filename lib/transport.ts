import https from 'node:https';
import { brotliDecompress, gunzip, inflate } from 'node:zlib';

/** A plain GET request handed to a {@link Transport}. */
export interface TransportRequest {
  url: string;
  headers: Record<string, string>;
  timeoutMs: number;
}

/** The response a {@link Transport} returns (body already decompressed and decoded). */
export interface TransportResponse {
  status: number;
  /** Lower-cased header names; repeated headers are joined with `, `. */
  headers: Record<string, string>;
  body: string;
}

/** Performs a GET request. Injectable so tests (or users) can swap the HTTP stack. */
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

function decompress(body: Buffer, encoding: string | undefined): Promise<Buffer> {
  const run = (fn: typeof gunzip): Promise<Buffer> =>
    new Promise((resolve, reject) => {
      fn(body, (error, result) => (error ? reject(error) : resolve(result)));
    });
  switch (encoding) {
    case 'gzip':
      return run(gunzip);
    case 'br':
      return run(brotliDecompress);
    case 'deflate':
      return run(inflate);
    default:
      return Promise.resolve(body);
  }
}

/**
 * Default {@link Transport}, built on `node:https`.
 *
 * Why not `fetch`: Cloudflare in front of Pixnoy fingerprints the TLS
 * handshake. Node's `fetch` (undici) is answered with `403` on `/api/*` even
 * with a valid browser User-Agent, while `node:https` and `curl` pass. Media
 * downloads go to the Instagram CDN, which has no such check, and use `fetch`.
 */
export const httpsTransport: Transport = ({ url, headers, timeoutMs }) =>
  new Promise<TransportResponse>((resolve, reject) => {
    const req = https.request(
      url,
      { method: 'GET', headers, signal: AbortSignal.timeout(timeoutMs) },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          const responseHeaders: Record<string, string> = {};
          for (const [name, value] of Object.entries(res.headers)) {
            if (value !== undefined) {
              responseHeaders[name] = Array.isArray(value) ? value.join(', ') : value;
            }
          }
          decompress(Buffer.concat(chunks), responseHeaders['content-encoding'])
            .then((buffer) =>
              resolve({
                status: res.statusCode ?? 0,
                headers: responseHeaders,
                body: buffer.toString('utf8'),
              }),
            )
            .catch(reject);
        });
      },
    );
    req.on('error', (error) =>
      reject(
        error.name === 'AbortError' || error.name === 'TimeoutError'
          ? new Error(`Request timed out after ${timeoutMs}ms`)
          : error,
      ),
    );
    req.end();
  });
