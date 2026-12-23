import { HttpResponse, http } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { PixnoyClient } from '../lib/client.js';
import { ChallengeError, ParseError, ProfileError } from '../lib/errors.js';
import type { ChallengeSolver } from '../lib/solver.js';
import { BASE_URL, fixture, server } from './setup.js';

const POSTS = `${BASE_URL}/api/posts`;
const REELS = `${BASE_URL}/api/reels`;

/** Serve the two real (sanitized) feed pages: first page, then the cursor page. */
function mockFeed(): { urls: URL[] } {
  const urls: URL[] = [];
  server.use(
    http.get(POSTS, ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      return new HttpResponse(
        fixture(url.searchParams.has('next') ? 'api-posts-last.json' : 'api-posts-first.json'),
        { headers: { 'content-type': 'text/html; charset=utf-8' } },
      );
    }),
  );
  return { urls };
}

function client(options: ConstructorParameters<typeof PixnoyClient>[0] = {}): {
  pixnoy: PixnoyClient;
  sleeps: number[];
} {
  const sleeps: number[] = [];
  return {
    pixnoy: new PixnoyClient({
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0.5,
      ...options,
    }),
    sleeps,
  };
}

describe('PixnoyClient.getPostsPage', () => {
  it('maps the first page: profile ids, post kinds, plain-text captions, cursor', async () => {
    const { urls } = mockFeed();

    const page = await client().pixnoy.getPostsPage('nasa');

    expect(urls[0].searchParams.get('username')).toBe('nasa');
    expect(page.profile).toMatchObject({
      username: 'nasa',
      userId: '528817151',
      id2: '17841401474538262',
    });
    expect(page.items.map((i) => i.kind)).toEqual(['carousel', 'image', 'video']);
    expect(page.items[0].id).toMatch(/^\d{22}$/);
    expect(page.items[0].url).toBe(`${BASE_URL}/it/post/${page.items[0].id}/`);
    expect(page.items[0].caption).toContain('Roman Space Telescope');
    expect(page.items[0].caption).not.toMatch(/<a |&#/);
    expect(page.items[0].thumbnailUrl).toContain('scontent.cdninstagram.com');
    expect(page.nextCursor).toEqual({
      next: 'CURSOR_PAGE_2',
      userId: '528817151',
      id2: '17841401474538262',
    });
  });

  it('sends ids and cursor for later pages and ends with a null cursor', async () => {
    const { urls } = mockFeed();
    const first = await client().pixnoy.getPostsPage('nasa');
    if (!first.nextCursor) throw new Error('expected a cursor');

    const page = await client().pixnoy.getPostsPage('nasa', { cursor: first.nextCursor });

    const params = urls[1].searchParams;
    expect(params.get('next')).toBe('CURSOR_PAGE_2');
    expect(params.get('userid')).toBe('528817151');
    expect(params.get('id2')).toBe('17841401474538262');
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
    expect(page.profile.userId).toBe('528817151');
  });

  it('reads the reels feed, including like and comment counts', async () => {
    server.use(http.get(REELS, () => new HttpResponse(fixture('api-reels-first.json'))));

    const page = await client().pixnoy.getPostsPage('nasa', { feed: 'reels' });

    expect(page.items[0].likeCount).toBeGreaterThan(0);
    expect(page.items[0].commentCount).toBeGreaterThanOrEqual(0);
    expect(page.nextCursor?.next).toBe('CURSOR_REELS_2');
  });

  it('throws ProfileError for an unavailable profile', async () => {
    server.use(http.get(POSTS, () => new HttpResponse(fixture('api-profile-missing.json'))));

    const error = await client()
      .pixnoy.getPostsPage('nosuchuser')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ProfileError);
    expect(error).toMatchObject({ username: 'nosuchuser', code: 403, detail: '21408' });
  });

  it('throws ParseError for malformed feeds', async () => {
    server.use(http.get(POSTS, () => HttpResponse.json({})));
    await expect(client().pixnoy.getPostsPage('nasa')).rejects.toThrow(ParseError);

    server.use(
      http.get(POSTS, () => HttpResponse.json({ profile: { m_code: 200, userid: '1', id2: '2' } })),
    );
    await expect(client().pixnoy.getPostsPage('nasa')).rejects.toThrow(/without items/);

    server.use(
      http.get(POSTS, () =>
        HttpResponse.json({
          profile: { m_code: 200, userid: '1', id2: '2' },
          posts: { has_next: false, items: [{ type: 'img_sig' }] },
        }),
      ),
    );
    await expect(client().pixnoy.getPostsPage('nasa')).rejects.toThrow(/shortcode/);

    server.use(http.get(POSTS, () => new HttpResponse('null')));
    await expect(
      client().pixnoy.getPostsPage('nasa', { cursor: { next: 'x', userId: '1', id2: '2' } }),
    ).rejects.toThrow(/without items/);
  });

  it('falls back to is_video for unknown types', async () => {
    server.use(
      http.get(POSTS, () =>
        HttpResponse.json({
          profile: { m_code: 200, userid: '1', id2: '2' },
          posts: {
            has_next: false,
            items: [
              { type: 'new_type', shortcode: '1', is_video: 'true', pic: 'https://x.test/a.jpg' },
              { type: 'new_type', shortcode: '2', is_video: false },
            ],
          },
        }),
      ),
    );

    const page = await client().pixnoy.getPostsPage('nasa');

    expect(page.items.map((i) => [i.kind, i.thumbnailUrl])).toEqual([
      ['video', 'https://x.test/a.jpg'],
      ['image', ''],
    ]);
  });
});

describe('PixnoyClient.pages / posts', () => {
  it('pages through the feed, pausing between pages with the default 2.5-4 s range', async () => {
    mockFeed();
    const { pixnoy, sleeps } = client();

    const pages = [];
    for await (const page of pixnoy.pages('nasa')) {
      pages.push(page);
    }

    expect(pages.map((p) => p.items.length)).toEqual([3, 2]);
    expect(sleeps).toEqual([3250]);
  });

  it('honours fixed and ranged delays, maxPages, and per-call overrides', async () => {
    mockFeed();
    const fixed = client({ pageDelayMs: 1234 });
    for await (const _ of fixed.pixnoy.pages('nasa')) {
      // drain
    }
    expect(fixed.sleeps).toEqual([1234]);

    const override = client();
    for await (const _ of override.pixnoy.pages('nasa', { pageDelayMs: [1000, 2000] })) {
      // drain
    }
    expect(override.sleeps).toEqual([1500]);

    const limited = client();
    const seen = [];
    for await (const page of limited.pixnoy.pages('nasa', { maxPages: 1 })) {
      seen.push(page);
    }
    expect(seen).toHaveLength(1);
  });

  it('flattens every post and can resume from a saved cursor', async () => {
    const { urls } = mockFeed();
    const { pixnoy } = client();

    const all = [];
    for await (const post of pixnoy.posts('nasa')) {
      all.push(post.id);
    }
    expect(all).toHaveLength(5);
    expect(new Set(all).size).toBe(5);

    const resumed = [];
    for await (const post of pixnoy.posts('nasa', {
      cursor: { next: 'CURSOR_PAGE_2', userId: '528817151', id2: '17841401474538262' },
    })) {
      resumed.push(post.id);
    }
    expect(resumed).toHaveLength(2);
    expect(urls.at(-1)?.searchParams.get('next')).toBe('CURSOR_PAGE_2');
  });

  it('stops at maxPosts', async () => {
    mockFeed();
    const { pixnoy } = client();

    const ids = [];
    for await (const post of pixnoy.posts('nasa', { maxPosts: 4 })) {
      ids.push(post.id);
    }

    expect(ids).toHaveLength(4);
  });

  it('stops when the signal is aborted', async () => {
    mockFeed();
    const { pixnoy } = client();
    const controller = new AbortController();

    const iterate = async (): Promise<void> => {
      for await (const _ of pixnoy.pages('nasa', { signal: controller.signal })) {
        controller.abort(new Error('stop'));
      }
    };

    await expect(iterate()).rejects.toThrow('stop');
  });
});

describe('PixnoyClient.getPost', () => {
  it('loads the post through the solver and parses it', async () => {
    const solver: ChallengeSolver = {
      solve: vi.fn(async () => ({
        cookies: {},
        userAgent: 'UA',
        status: 200,
        body: fixture('post-image.html'),
      })),
    };

    const post = await client({ solver }).pixnoy.getPost('6717203271224149681936');

    expect(solver.solve).toHaveBeenCalledWith(`${BASE_URL}/it/post/6717203271224149681936/`);
    expect(post.mediaPks).toEqual(['4057922842305244203']);
  });

  it('builds a Byparr solver from byparrUrl', async () => {
    server.use(
      http.post('http://byparr.test:8191/v1', () =>
        HttpResponse.json({
          status: 'ok',
          solution: {
            status: 200,
            userAgent: 'UA',
            cookies: [],
            response: fixture('post-video.html'),
          },
        }),
      ),
    );

    const post = await client({ byparrUrl: 'http://byparr.test:8191' }).pixnoy.getPost('1');

    expect(post.kind).toBe('video');
  });

  it('passes byparrBlockMedia to the built Byparr solver', async () => {
    let body: unknown;
    server.use(
      http.post('http://byparr.test:8191/v1', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({
          status: 'ok',
          solution: {
            status: 200,
            userAgent: 'UA',
            cookies: [],
            response: fixture('post-image.html'),
          },
        });
      }),
    );

    await client({ byparrUrl: 'http://byparr.test:8191', byparrBlockMedia: true }).pixnoy.getPost(
      '1',
    );

    expect(body).toMatchObject({ blockMedia: true });
  });

  it('fails clearly without a solver', async () => {
    await expect(client().pixnoy.getPost('1')).rejects.toThrow(ChallengeError);
  });
});

describe('PixnoyClient.downloadMedia', () => {
  it('downloads bytes from the CDN', async () => {
    server.use(
      http.get('https://scontent.cdninstagram.com/v/media-1.jpg', () =>
        HttpResponse.arrayBuffer(new Uint8Array([1, 2, 3]).buffer),
      ),
    );

    const bytes = await client().pixnoy.downloadMedia(
      'https://scontent.cdninstagram.com/v/media-1.jpg',
    );

    expect([...bytes]).toEqual([1, 2, 3]);
  });
});
