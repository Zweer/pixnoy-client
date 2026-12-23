import { describe, expect, it } from 'vitest';

import { decodeIgCacheKey, matchesInstagramPk, mediaUrlExpiresAt, pkToDate } from '../lib/ids.js';

describe('pkToDate', () => {
  it('decodes the time embedded in an Instagram media pk', () => {
    expect(pkToDate('4057922842305244203').toISOString()).toBe('2026-12-22T17:55:20.804Z');
  });
});

describe('decodeIgCacheKey', () => {
  it('decodes the pk from an url-encoded ig_cache_key', () => {
    const url =
      'https://scontent.cdninstagram.com/v/x.jpg?ig_cache_key=NDA1NzkyMjg0MjMwNTI0NDIwMw%3D%3D.3-ccb7-5&dl=1';
    expect(decodeIgCacheKey(url)).toBe('4057922842305244203');
  });

  it('returns undefined without an ig_cache_key or with garbage', () => {
    expect(decodeIgCacheKey('https://scontent.cdninstagram.com/v/x.mp4?oe=1')).toBeUndefined();
    expect(decodeIgCacheKey('https://x.test/?ig_cache_key=%%%')).toBeUndefined();
    expect(decodeIgCacheKey('not a url')).toBeUndefined();
  });
});

describe('mediaUrlExpiresAt', () => {
  it('reads the hex oe timestamp', () => {
    expect(mediaUrlExpiresAt('https://x.test/a.jpg?oe=6B315E87')?.toISOString()).toBe(
      '2026-12-27T18:52:55.000Z',
    );
  });

  it('returns undefined when oe is missing or invalid', () => {
    expect(mediaUrlExpiresAt('https://x.test/a.jpg')).toBeUndefined();
    expect(mediaUrlExpiresAt('https://x.test/a.jpg?oe=zz')).toBeUndefined();
    expect(mediaUrlExpiresAt('nope')).toBeUndefined();
  });
});

describe('matchesInstagramPk', () => {
  it('matches a photo post exactly (post pk equals the photo pk)', () => {
    const post = { kind: 'image', mediaPks: ['4057922842305244203'], takenAt: undefined } as const;

    expect(matchesInstagramPk(post, '4057922842305244203')).toBe(true);
    expect(matchesInstagramPk(post, '4057245533255150229')).toBe(false);
  });

  it('matches a carousel by time window when the post pk is not a child pk', () => {
    // Real pair: children created seconds before StoryNavigation's parent id.
    const post = {
      kind: 'carousel',
      mediaPks: ['4057318715384670032', '4057318715611196767'],
      takenAt: undefined,
    } as const;

    expect(matchesInstagramPk(post, '4057318773249292651')).toBe(true);
    expect(matchesInstagramPk(post, '4057245533255150229')).toBe(false);
    expect(matchesInstagramPk(post, '4057318773249292651', { carouselWindowMs: 1_000 })).toBe(
      false,
    );
  });

  it('matches a video by distance from uploadDate', () => {
    const takenAt = new Date('2026-12-22T17:55:20.000Z');
    const post = { kind: 'video', mediaPks: [], takenAt } as const;

    expect(matchesInstagramPk(post, '4057922842305244203')).toBe(true);
    expect(matchesInstagramPk(post, '4057245533255150229')).toBe(false);
  });

  it('never matches a video without a date', () => {
    expect(
      matchesInstagramPk(
        { kind: 'video', mediaPks: [], takenAt: undefined },
        '4057922842305244203',
      ),
    ).toBe(false);
  });
});
