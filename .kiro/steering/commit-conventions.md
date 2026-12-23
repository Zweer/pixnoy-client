# Commit Conventions

**IMPORTANT**: The agent NEVER commits, pushes, or creates tags. The developer handles all git operations manually. At the end of each task, suggest a commit message.

## Format

Conventional commits with gitmoji as text codes (not emoji):

```
type(scope): :emoji_code: short description

Detailed explanation of what changed and why.
```

## Types

- `feat` — New feature (`:sparkles:`)
- `fix` — Bug fix (`:bug:`)
- `perf` — Performance improvement (`:zap:`)
- `docs` — Documentation (`:memo:`)
- `chore` — Maintenance tasks (`:wrench:`, `:arrow_up:`, `:bookmark:`)
- `refactor` — Code refactoring (`:recycle:`)
- `test` — Tests (`:white_check_mark:`)
- `style` — Code formatting (`:art:`)
- `ci` — CI/CD changes (`:construction_worker:`)
- `build` — Build system (`:hammer:`)

## Scope

Use the module or area affected:

- `client` — Main PixnoyClient class (iteration, facade)
- `http` — HTTP client internals (session, retry, backoff, re-solve)
- `transport` — node:https transport
- `byparr` — ByparrSolver
- `posts` — paginated feeds (/api/posts, /api/reels)
- `post` — post page parser
- `media` — media download
- `ids` — Instagram pk helpers and the StoryNavigation match
- `errors` — typed error classes
- `types` — type definitions
- `docs` — documentation

Scope is optional for cross-cutting changes.

## Gitmoji

**Always use text codes** (`:sparkles:`), **never actual emoji** (✨).

## Body

**Always include a detailed body** explaining:

1. What was changed
2. Why it was changed
3. Any important context or side effects

## Examples

```
feat(posts): :sparkles: add cursor-paginated feed iteration

Page through a profile with the opaque cursor from /api/posts, pausing
between pages. Maps img_sig/img_multi/video to PostKind.
```

```
docs(readme): :memo: document the media URL lifetime

Signed Instagram CDN URLs carry oe=<hex epoch>, about 4 days after issue.
Download right after reading the post; expired URLs answer 403.
```

```
fix(http): :bug: re-solve the session after a 429

A rate-limited request kept replaying the stale cf_clearance. Back off,
ask the solver for a fresh session, then retry.
```
