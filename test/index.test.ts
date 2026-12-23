import { describe, expect, it } from 'vitest';

import * as api from '../lib/index.js';

describe('public API', () => {
  it('exports the client, solver, helpers and every typed error', () => {
    for (const name of [
      'PixnoyClient',
      'ByparrSolver',
      'HttpClient',
      'downloadMedia',
      'parsePost',
      'fetchPostsPage',
      'matchesInstagramPk',
      'pkToDate',
      'decodeIgCacheKey',
      'mediaUrlExpiresAt',
      'httpsTransport',
      'isCloudflareChallenge',
      'isChallengePage',
      'DEFAULT_BASE_URL',
      'DEFAULT_USER_AGENT',
    ]) {
      expect(api, name).toHaveProperty(name);
    }
    for (const error of [
      api.ChallengeError,
      api.RateLimitError,
      api.ProfileError,
      api.PostNotFoundError,
      api.HttpError,
      api.ParseError,
      api.ExpiredUrlError,
      api.MediaTooLargeError,
    ]) {
      expect(new error('x', 1, 2)).toBeInstanceOf(api.PixnoyError);
    }
  });
});
