# AGENTS.md — pixnoy-client

Universal steering file for AI agents working on this project.

## Project Identity

**pixnoy-client** is a TypeScript library for [Pixnoy](https://www.pixnoy.com), an Instagram mirror. It pages through the full post history of a public profile, fetches full-resolution post details (every carousel slide, video URLs, publication time, Instagram media pks) and downloads the media. There is no official API: the library reverse-engineers Pixnoy's internal endpoints.

> **Unofficial.** Pixnoy mirrors Instagram content; all media belongs to the original authors. The endpoints are private and may change or break at any time. Use for personal and informational purposes only.

## Stack

- **Language:** TypeScript (strict, ES modules)
- **Runtime:** Node.js 22+
- **HTTP:** `node:https` for the feed API (see Domain Quirks), native `fetch` for media downloads
- **Testing:** Vitest + MSW, real sanitized fixtures in `test/fixtures`
- **Build:** tsdown
- **Lint/Format:** Biome
- **Package:** `@zweer/pixnoy-client` (npm)
- **Anti-bot:** Cloudflare. Feed requests need only a browser User-Agent. Post pages need an injectable `ChallengeSolver` (bundled `ByparrSolver`).

## Library Structure

```
lib/
├── index.ts      # Public barrel
├── client.ts     # PixnoyClient facade
├── http.ts       # HttpClient: GETs, 429/challenge backoff + re-solve, post pages via the solver
├── transport.ts  # node:https GET transport
├── solver.ts     # ChallengeSolver / SolvedSession
├── byparr.ts     # ByparrSolver
├── challenge.ts  # Cloudflare interstitial detection
├── posts.ts      # /api/posts and /api/reels
├── post.ts       # post page parser
├── ids.ts        # pk helpers, StoryNavigation match
├── media.ts      # direct Instagram CDN download
├── html.ts       # entities, caption text, counters
├── errors.ts     # typed errors
└── types.ts
```

`docker-compose.byparr.yml` starts Byparr on `:8191`; `scripts/e2e.ts` is the live smoke test (`npm run test:e2e`).

## Domain Quirks (must-know)

Full details in `README.md`.

- **Feed API:** `GET /api/posts?username=` returns `{profile, posts:{items[12], has_next, next}}`; continuation needs `userid`, `id2` (from `profile`) and `next`. Continuation pages carry no `profile`. `/api/reels` has the same shape. `/api/tagged` returned 500.
- **TLS fingerprint:** `/api/*` answers `403` to Node's `fetch` (undici) even with a valid browser User-Agent, but `node:https` and `curl` pass. That is why `httpsTransport` exists. Default library User-Agents (`curl/x`) are also blocked.
- **Post pages always need a solver:** a plain GET is `403`, even with `cf_clearance` and the solver's User-Agent. One Byparr load (5 to 17 s) per post.
- **Rate limit:** 0.5 s between pages gives `429` (a Cloudflare challenge) after about 10 requests; 2.5 to 4 s got through 693 pages. The client backs off and re-solves on `429`.
- **Pixnoy ids are not Instagram ids:** the 22-digit `shortcode` is Pixnoy's own. Photo pks come from `ig_cache_key` in the full-resolution URLs.
- **Dates:** only videos have `uploadDate` (JSON-LD, `+08:00` offset). Photos get `takenAt` from the pk (UTC).
- **Media URLs:** direct, signed Instagram CDN URLs. No login or cookies. They expire after about 4 days (`oe=`). Download right after reading the post.

## Conventions (Summary)

Full details in `.kiro/steering/`.

- TypeScript strict, no `any`, explicit return types on exports
- ES modules with `.js` extensions in imports, no default exports
- Biome for lint and format (not ESLint/Prettier)
- Vitest for tests (AAA pattern), no secrets in fixtures
- Conventional commits + gitmoji (text codes, not emoji)

## Interaction Rules

### Language

- **Conversation:** Italian
- **Code, comments, commits, docs:** English

### Git

- **NEVER commit, push, or create tags** unless the maintainer asks: prepare changes and suggest a commit message.

### Workflow Triggers

| Trigger        | Mode              | When                                                |
| -------------- | ----------------- | --------------------------------------------------- |
| `plan product` | Product Owner     | Starting a feature, vague requirements              |
| `plan eng`     | Tech Lead         | After product direction is set, before implementing |
| `code review`  | Paranoid Reviewer | After implementation, before committing             |
| `ship prep`    | Release Engineer  | Final checklist before commit                       |

Details for each mode in `.kiro/steering/`.
