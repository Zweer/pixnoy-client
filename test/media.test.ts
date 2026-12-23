import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { ExpiredUrlError, HttpError, MediaTooLargeError } from '../lib/errors.js';
import { downloadMedia } from '../lib/media.js';
import { server } from './setup.js';

const URL_ = 'https://scontent.cdninstagram.com/v/media-1.jpg';

describe('downloadMedia', () => {
  it('returns the file bytes', async () => {
    server.use(http.get(URL_, () => HttpResponse.arrayBuffer(new Uint8Array([9, 8]).buffer)));

    expect([...(await downloadMedia(URL_))]).toEqual([9, 8]);
  });

  it.each([403, 410])('maps %i to ExpiredUrlError', async (status) => {
    server.use(http.get(URL_, () => new HttpResponse(null, { status })));

    await expect(downloadMedia(URL_)).rejects.toThrow(ExpiredUrlError);
  });

  it('maps other failures to HttpError', async () => {
    server.use(http.get(URL_, () => new HttpResponse(null, { status: 500 })));

    await expect(downloadMedia(URL_)).rejects.toThrow(HttpError);
  });

  it('rejects files over maxBytes, by declared size and by actual size', async () => {
    server.use(
      http.get(URL_, () =>
        HttpResponse.arrayBuffer(new Uint8Array(10).buffer, {
          headers: { 'content-length': '10' },
        }),
      ),
    );
    await expect(downloadMedia(URL_, { maxBytes: 5 })).rejects.toThrow(MediaTooLargeError);

    // No content-length: only the downloaded size can reveal it.
    const noLength = (async () => new Response(new Uint8Array(10))) as unknown as typeof fetch;
    const error = await downloadMedia(URL_, { maxBytes: 5, fetch: noLength }).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ maxBytes: 5, actualBytes: 10 });
  });

  it('uses an injected fetch', async () => {
    const fake = (async () => new Response(new Uint8Array([7]))) as unknown as typeof fetch;

    expect([...(await downloadMedia(URL_, { fetch: fake }))]).toEqual([7]);
  });
});
