import { describe, expect, it } from 'vitest';

import { ParseError } from '../lib/errors.js';
import { matchesInstagramPk } from '../lib/ids.js';
import { parsePost } from '../lib/post.js';
import { fixture } from './setup.js';

const URL_ = 'https://www.pixnoy.com/it/post/1/';

describe('parsePost', () => {
  it('parses a single photo: pk is the post pk, date comes from the pk', () => {
    const post = parsePost(fixture('post-image.html'), '6717203271224149681936', URL_);

    expect(post).toMatchObject({
      id: '6717203271224149681936',
      kind: 'image',
      username: 'nasa',
      fullName: 'NASA',
      mediaPks: ['4057922842305244203'],
      takenAtSource: 'mediaPk',
    });
    expect(post.media).toHaveLength(1);
    expect(post.media[0]).toMatchObject({ kind: 'image', pk: '4057922842305244203' });
    expect(post.media[0].url).toContain('dl=1');
    expect(post.takenAt?.toISOString()).toBe('2026-12-22T17:55:20.804Z');
    expect(post.caption.startsWith('Jupiter, you’re glowing!\n')).toBe(true);
    expect(post.caption).toContain('#NASA #Jupiter #Aurora');
    expect(post.likeCount).toBeGreaterThan(0);
    expect(post.uploadDate).toBeUndefined();
    expect(matchesInstagramPk(post, '4057922842305244203')).toBe(true);
  });

  it('parses every slide of a carousel in order', () => {
    const post = parsePost(fixture('post-carousel.html'), '6713465853424615406122', URL_);

    expect(post.kind).toBe('carousel');
    expect(post.media).toHaveLength(7);
    expect(post.media.every((m) => m.kind === 'image' && m.pk)).toBe(true);
    expect(post.mediaPks[0]).toBe('4047108283276563394');
    expect(post.mediaPks).toHaveLength(7);
    expect(post.caption).toContain('Roman Space Telescope');
    // StoryNavigation knows this post as 4047129633062088525 (children were made 42 min earlier).
    expect(matchesInstagramPk(post, '4047129633062088525')).toBe(true);
  });

  it('parses a video: mp4 url, uploadDate with offset, no pk', () => {
    const post = parsePost(fixture('post-video.html'), '6713154222111353676369', URL_);

    expect(post.kind).toBe('video');
    expect(post.username).toBe('astro_anil');
    expect(post.media).toHaveLength(1);
    expect(post.media[0].kind).toBe('video');
    expect(post.media[0].url).toContain('.mp4');
    expect(post.media[0].pk).toBeUndefined();
    expect(post.mediaPks).toEqual([]);
    expect(post.uploadDate).toBe('2026-12-07T00:56:15+08:00');
    expect(post.takenAt?.toISOString()).toBe('2026-12-06T16:56:15.000Z');
    expect(post.takenAtSource).toBe('uploadDate');
    expect(post.likeCount).toBeGreaterThan(1000);
  });

  it('throws ParseError when the page has no media or no author', () => {
    expect(() => parsePost('<html></html>', '1', URL_)).toThrow(ParseError);
    const noAuthor = fixture('post-image.html').replace(
      '<div class="username">',
      '<div class="x">',
    );
    expect(() => parsePost(noAuthor, '1', URL_)).toThrow(/author/);
  });
});
