# @zweer/pixnoy-client

TypeScript client for [Pixnoy](https://www.pixnoy.com), an Instagram mirror. It pages through the **full post history** of a public profile (8,000+ posts), fetches full-resolution post details (every carousel slide, video URLs, publication time) and downloads the media.

> **Unofficial.** This library reverse-engineers Pixnoy's private endpoints. They may change or break at any time. Pixnoy mirrors Instagram content; all media belongs to the original authors. Use for personal and informational purposes only.

## Install

```bash
npm install @zweer/pixnoy-client
```

Node.js 22 or later. No runtime dependencies.

## Usage

```ts
import { PixnoyClient } from '@zweer/pixnoy-client';

// byparrUrl is only needed for getPost (post pages), see "Cloudflare" below.
const client = new PixnoyClient({ byparrUrl: 'http://localhost:8191' });

// 1. Walk the whole history, 12 posts per page, 2.5 to 4 s between pages.
for await (const summary of client.posts('mixeriofficial')) {
  // summary: { id, kind, caption, thumbnailUrl, url }

  // 2. Full details (one Byparr browser load, 5 to 17 s).
  const post = await client.getPost(summary.id);
  // post.media: every slide in full resolution, or the mp4
  // post.takenAt, post.caption, post.mediaPks, post.likeCount ...

  // 3. Download right away: the signed URLs expire after about 4 days.
  for (const media of post.media) {
    const bytes = await client.downloadMedia(media.url);
  }
}
```

Resume a crawl: every page carries a `nextCursor` you can store and pass back.

```ts
for await (const page of client.pages('mixeriofficial')) {
  save(page.items);
  saveCursor(page.nextCursor); // { next, userId, id2 } or null on the last page
}
// later
client.pages('mixeriofficial', { cursor: loadCursor() });
```

Other options: `feed: 'reels'`, `maxPages`, `maxPosts`, `pageDelayMs` (number or `[min, max]`), `signal` (AbortSignal).

### Client options

| Option                        | Default        | Description                                         |
| ----------------------------- | -------------- | --------------------------------------------------- |
| `byparrUrl`                   | none           | Builds a `ByparrSolver`. Or pass your own `solver`. |
| `byparrBlockMedia`            | `false`        | Byparr skips images, media, fonts (~15% faster).    |
| `pageDelayMs`                 | `[2500, 4000]` | Pause between pages (random in the range).          |
| `maxRetries`                  | `3`            | Retries on `429`, challenge, 5xx, network errors.   |
| `retryBackoffMs`              | `5000`         | Backoff base, doubled each retry.                   |
| `timeoutMs`                   | `30000`        | Per-request timeout.                                |
| `locale`                      | `it`           | Language segment in page URLs.                      |
| `userAgent`                   | Firefox 159    | Browser User-Agent for feed requests.               |
| `maxDownloadBytes`            | 100 MiB        | Cap per media download.                             |
| `transport`, `fetch`, `sleep` |                | Injection points for tests.                         |

## How the site works (verified 2026-12-23)

### Feed: `/api/posts`

`GET https://www.pixnoy.com/api/posts?username=<u>` returns `{ profile, posts: { items[12], has_next, next } }`.

- First page: `username` alone is enough. `profile` has `userid` and `id2`.
- Next pages: `username`, `userid`, `id2`, `next`, `maxid=` (empty). Continuation responses have **no** `profile` block, and without `userid`/`id2` the answer is `null`.
- `has_next=false` marks the end. `mixeriofficial` has **8,309 posts in 693 pages**, 0 duplicates (5,111 photos, 1,903 carousels, 1,295 videos).
- Item fields: `type` (`img_sig` photo, `img_multi` carousel, `video`), `shortcode`, `sum` (caption HTML), `down_pic` (640px thumbnail on the Instagram CDN).
- `/api/reels` has the same shape plus like and comment counts. `/api/tagged` answered `500` (not implemented). An unknown profile returns `profile.m_code = 403`.
- Order is mostly newest first, not strictly.

### Post page: `/it/post/<id>/`

Parsed from HTML: one `a.downbtn` per carousel slide (full resolution, `dl=1`, about 1086x1448 against 480x640 in the feed), the mp4 for videos, `.sum_full` (full caption), counters, author, and JSON-LD.

### Cloudflare

| Request                                                                                                 | Needs                                   | Observed                                                                                                     |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `/api/*`                                                                                                | browser User-Agent, `node:https`/`curl` | 200 with no cookies and no Byparr                                                                            |
| `/api/*` with Node `fetch` (undici)                                                                     | n/a                                     | **403** even with a valid User-Agent and `cf_clearance`: Cloudflare fingerprints TLS. Hence `httpsTransport` |
| `/api/*` with default `curl/x` User-Agent                                                               | n/a                                     | 403                                                                                                          |
| `/it/post/<id>/`, `/it/profile/<u>/` with curl or Node, with `cf_clearance` and the solver's User-Agent | n/a                                     | **403 on every try**: one Byparr load per post                                                               |
| Instagram CDN media URLs                                                                                | nothing                                 | 200, no login, no cookies                                                                                    |

Rate limit: 0.5 s between pages gives `429` (the "Just a moment" interstitial) after about 10 requests. With 2.5 to 4 s, 693 pages in about 29 minutes passed with no `429`. On `429` or a challenge the client backs off, asks the solver for a fresh session and retries. A Byparr solve of a post page takes 5 to 17 s; Byparr ignores sessions, so each post costs a full load.

### Media URLs

Direct, signed Instagram CDN URLs (`scontent.cdninstagram.com`). No login. The `oe=` parameter (hex epoch) is the expiry, about **4 days** after issue (`mediaUrlExpiresAt(url)`). Download right after `getPost`. An expired URL answers 403 (`ExpiredUrlError`). The signature covers the query string: removing `stp=` to get a larger image gives 403.

## IDs and dates

Pixnoy's `shortcode` is its own 22-digit id (`6713595533501513216159`). It is **not** an Instagram shortcode and **not** the numeric media pk.

The numeric Instagram media pk of each **photo** is hidden in its URL: `ig_cache_key` is the base64 of the pk. `post.mediaPks` has them (videos have none).

Matching the pks that StoryNavigation (and the social-archiver archive) uses, checked on `@nasa` against StoryNavigation's `get-user-medias`:

| Post              | StoryNavigation id vs Pixnoy pks                                       | Match                           |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------- |
| Photo (Dec 22)    | `4057922842305244203` = the photo pk                                   | exact                           |
| Photo (Dec 21)    | `4057245533255150229` = the photo pk                                   | exact                           |
| Carousel (Dec 21) | `4057318773249292651`; children `4057318715384670032`, `…611196767`    | not equal; children 7 s earlier |
| Carousel (Dec 18) | `4055060328014089589`; children `4055060265410714148`, `…264362330782` | not equal; 7 s                  |
| Carousel (Dec 17) | `4054220513404192018`; children `4054220459113079393`, `…461412470516` | not equal; 6 s                  |
| Carousel (Dec 7)  | `4047129633062088525`; 7 children from `4047108283276563394`           | not equal; 42 min               |

So a **photo** post id equals its single media pk. A **carousel** id is not among the child pks: the children are created before the post (6 to 8 s usually, 42 min once). A **video** exposes no pk at all. `matchesInstagramPk(post, pk)` implements this: exact for photos, a time window for carousels (first child to last child plus 1 hour) and `uploadDate ± 60 s` for videos. Windowed matches are heuristics: compare captions too when two posts of an account can fall in the same window.

Every pk embeds its creation time: `pkToDate(pk)` (UTC, `(pk >> 23) + 1314220021721 ms`). StoryNavigation's `createdTime` is UTC and is 0 to 28 s after the pk time.

Dates: only videos carry `uploadDate` in JSON-LD (e.g. `2026-12-07T00:56:15+08:00`, explicit offset, parsed as an instant). Photos and carousels have no date on the page, only a relative "12 giorni fa"; `takenAt` falls back to the first photo's pk time (`takenAtSource: 'mediaPk'`). I could not cross-check a video's `uploadDate` against an independent source (no video on both sites in the same window); the explicit offset is trusted.

## Cloudflare solver

```bash
docker compose -f docker-compose.byparr.yml up -d   # Byparr on :8191
```

```ts
new PixnoyClient({ byparrUrl: 'http://localhost:8191' });
// faster: Byparr renders post pages without images, media and fonts (Byparr 3.x).
// Every download link is still on the page.
new PixnoyClient({ byparrUrl: 'http://localhost:8191', byparrBlockMedia: true });
new ByparrSolver({ baseUrl: 'http://localhost:8191', blockMedia: true });
// or any ChallengeSolver:
new PixnoyClient({ solver: { solve: async (url) => ({ cookies, userAgent, status, body }) } });
```

Without a solver, feeds work while Cloudflare is quiet and `getPost` throws `ChallengeError`.

## Errors

All extend `PixnoyError`: `ChallengeError`, `RateLimitError` (429 after all retries), `ProfileError` (unknown or private profile), `PostNotFoundError`, `HttpError`, `ParseError` (non-JSON body, or post page markup changed), `ExpiredUrlError`, `MediaTooLargeError`.

## Development

```bash
npm install
npm run lint          # biome, package lint, typecheck, lockfile
npm test              # unit tests (MSW, sanitized real fixtures)
npm run test:coverage
BYPARR_URL=http://localhost:8191 npm run test:e2e   # live smoke test
```

Fixtures in `test/fixtures` are real responses with signatures and tokens removed.

## License

MIT
