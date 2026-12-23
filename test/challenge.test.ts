import { describe, expect, it } from 'vitest';

import { isChallengePage, isCloudflareChallenge } from '../lib/challenge.js';
import { fixture } from './setup.js';

describe('isCloudflareChallenge', () => {
  it('detects the interstitial body on 403, 429 and 503', () => {
    const body = fixture('challenge-429.html');

    expect(isCloudflareChallenge(403, {}, body)).toBe(true);
    expect(isCloudflareChallenge(429, {}, body)).toBe(true);
    expect(isCloudflareChallenge(503, {}, body)).toBe(true);
  });

  it('detects the cf-mitigated header without a body', () => {
    expect(isCloudflareChallenge(403, { 'cf-mitigated': 'challenge' })).toBe(true);
  });

  it('ignores normal statuses and unrelated errors', () => {
    expect(isCloudflareChallenge(200, {}, 'Just a moment')).toBe(false);
    expect(isCloudflareChallenge(403, {}, 'Forbidden')).toBe(false);
    expect(isCloudflareChallenge(429, {})).toBe(false);
  });
});

describe('isChallengePage', () => {
  it('tells the interstitial from a real page', () => {
    expect(isChallengePage(fixture('challenge-429.html'))).toBe(true);
    expect(isChallengePage(fixture('post-image.html'))).toBe(false);
  });
});
