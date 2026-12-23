import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';

import { delay, HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { httpsTransport } from '../lib/transport.js';
import { server } from './setup.js';

const HANDLER = 'https://www.pixnoy.com/api/posts';
const URL_ = `${HANDLER}?username=nasa`;
const body = JSON.stringify({ ok: 'è' });

describe('httpsTransport', () => {
  it('returns status, lower-cased headers and the body, sending the given headers', async () => {
    let seen: Request | undefined;
    server.use(
      http.get(HANDLER, ({ request }) => {
        seen = request;
        return new HttpResponse(body, { status: 201, headers: { 'X-Thing': 'a' } });
      }),
    );

    const response = await httpsTransport({
      url: URL_,
      headers: { 'User-Agent': 'UA' },
      timeoutMs: 1000,
    });

    expect(response).toMatchObject({ status: 201, body });
    expect(response.headers['x-thing']).toBe('a');
    expect(seen?.headers.get('user-agent')).toBe('UA');
  });

  it.each([
    ['gzip', gzipSync],
    ['br', brotliCompressSync],
    ['deflate', deflateSync],
  ])('decompresses %s bodies', async (encoding, compress) => {
    server.use(
      http.get(
        HANDLER,
        () =>
          new HttpResponse(compress(Buffer.from(body)), {
            headers: { 'content-encoding': encoding },
          }),
      ),
    );

    const response = await httpsTransport({ url: URL_, headers: {}, timeoutMs: 1000 });

    expect(response.body).toBe(body);
  });

  it('rejects a corrupt compressed body', async () => {
    server.use(
      http.get(
        HANDLER,
        () => new HttpResponse('not gzip', { headers: { 'content-encoding': 'gzip' } }),
      ),
    );

    await expect(httpsTransport({ url: URL_, headers: {}, timeoutMs: 1000 })).rejects.toThrow();
  });

  it('times out slow responses', async () => {
    server.use(
      http.get(HANDLER, async () => {
        await delay(300);
        return new HttpResponse(body);
      }),
    );

    await expect(httpsTransport({ url: URL_, headers: {}, timeoutMs: 30 })).rejects.toThrow(
      /timed out/,
    );
  });
});
