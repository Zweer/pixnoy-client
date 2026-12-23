import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { ByparrSolver } from '../lib/byparr.js';
import { ChallengeError } from '../lib/errors.js';
import { server } from './setup.js';

const BYPARR_URL = 'http://localhost:8191';
const TARGET_URL = 'https://www.pixnoy.com/it/post/1/';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0';

describe('ByparrSolver.solve', () => {
  it('maps cookies, userAgent, status, body and clearance expiry', async () => {
    let captured: Request | undefined;
    server.use(
      http.post(`${BYPARR_URL}/v1`, ({ request }) => {
        captured = request;
        return HttpResponse.json({
          status: 'ok',
          message: 'Success',
          solution: {
            url: TARGET_URL,
            status: 200,
            response: '<html>page</html>',
            userAgent: USER_AGENT,
            cookies: [
              { name: 'cf_clearance', value: 'cf', expires: 1_829_565_414.266 },
              { name: '_ga', value: 'ga', expires: 1_832_589_414 },
            ],
          },
        });
      }),
    );

    const solved = await new ByparrSolver({ baseUrl: `${BYPARR_URL}/` }).solve(TARGET_URL);

    expect(solved).toEqual({
      cookies: { cf_clearance: 'cf', _ga: 'ga' },
      userAgent: USER_AGENT,
      status: 200,
      body: '<html>page</html>',
      expiresAt: 1_829_565_414_266,
    });
    expect(await captured?.json()).toEqual({
      cmd: 'request.get',
      url: TARGET_URL,
      maxTimeout: 60_000,
    });
  });

  it('defaults status and body, and omits expiresAt without a clearance cookie', async () => {
    server.use(
      http.post(`${BYPARR_URL}/v1`, () =>
        HttpResponse.json({
          status: 'ok',
          solution: { userAgent: USER_AGENT, cookies: [{ name: '_ga', value: 'x' }] },
        }),
      ),
    );

    const solved = await new ByparrSolver({ baseUrl: BYPARR_URL, maxTimeoutMs: 1000 }).solve(
      TARGET_URL,
    );

    expect(solved).toEqual({
      cookies: { _ga: 'x' },
      userAgent: USER_AGENT,
      status: 200,
      body: '',
    });
  });

  it('sends blockMedia only when enabled', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(`${BYPARR_URL}/v1`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          status: 'ok',
          solution: { userAgent: USER_AGENT, cookies: [] },
        });
      }),
    );

    await new ByparrSolver({ baseUrl: BYPARR_URL, blockMedia: true }).solve(TARGET_URL);
    await new ByparrSolver({ baseUrl: BYPARR_URL, blockMedia: false }).solve(TARGET_URL);

    expect(bodies).toEqual([
      { cmd: 'request.get', url: TARGET_URL, maxTimeout: 60_000, blockMedia: true },
      { cmd: 'request.get', url: TARGET_URL, maxTimeout: 60_000 },
    ]);
  });

  it('throws ChallengeError when Byparr is unreachable', async () => {
    server.use(http.post(`${BYPARR_URL}/v1`, () => HttpResponse.error()));

    await expect(new ByparrSolver({ baseUrl: BYPARR_URL }).solve(TARGET_URL)).rejects.toThrow(
      /unreachable/,
    );
  });

  it('throws ChallengeError on HTTP errors, bad JSON and failed solves', async () => {
    const solver = new ByparrSolver({ baseUrl: BYPARR_URL });

    server.use(http.post(`${BYPARR_URL}/v1`, () => new HttpResponse(null, { status: 500 })));
    await expect(solver.solve(TARGET_URL)).rejects.toThrow(/HTTP 500/);

    server.use(http.post(`${BYPARR_URL}/v1`, () => new HttpResponse('nope')));
    await expect(solver.solve(TARGET_URL)).rejects.toThrow(/non-JSON/);

    server.use(
      http.post(`${BYPARR_URL}/v1`, () =>
        HttpResponse.json({ status: 'error', message: 'timeout' }),
      ),
    );
    await expect(solver.solve(TARGET_URL)).rejects.toThrow(ChallengeError);
    await expect(solver.solve(TARGET_URL)).rejects.toThrow(/timeout/);
  });
});
