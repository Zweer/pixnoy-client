# Code Review

**Cognitive mode: Paranoid Staff Engineer**

Green CI does not mean safe. Hunt for bugs that survive tests but blow up in production.

## Trigger

Invoke with: `code review`, `code-review`, or `review`

## When to Use

- After implementing a feature, before committing
- When reviewing a specific file or set of changes
- When something "feels off" but tests pass

## Pre-flight

Detect what to review:

- Uncommitted changes → review the diff
- User provided a file → review that file
- No context → ask what to review

## Checklist

### Security

- [ ] Trust boundaries: does the username / any input flow into URLs/headers unsanitized?
- [ ] Injection: URL manipulation, header injection via the username or base64 payloads?
- [ ] Does the CDN proxy Referer get set correctly (a missing/wrong Referer leaks intent or 403s)?

### Correctness

- [ ] Edge cases: unknown/private profile (`profile.m_code`), empty `items`, post without video URL, carousel mixing photos and videos?
- [ ] Feed requests use `node:https` (TLS fingerprint), never `fetch`?
- [ ] 429 / challenge: backoff, then a re-solve, with a bounded number of retries?
- [ ] Unexpected markup on post pages surfaces as `ParseError`, not as silent empty media?

### Media / Expiry (the fragile part)

- [ ] Fetch-then-download-now: are signed URLs used immediately, never persisted?
- [ ] Expired signed URL (`oe=`) → `ExpiredUrlError`, not swallowed?
- [ ] Photo vs video detected from the `.mp4` path; photo pks decoded from `ig_cache_key`?

### Performance

- [ ] Unnecessary sequential awaits that could be parallel?
- [ ] Missing timeouts on fetch calls?
- [ ] Large media downloads without size checks?

### Error Handling

- [ ] API errors surface useful info (status, endpoint, body)?
- [ ] Rate limits (429) distinguished from challenges (403), server errors (5xx) and expired URLs (403 on the CDN)?
- [ ] Known-broken endpoints (`paginate-medias`, `get-post-by-short-code`) fail with a clear typed error, not a silent hang?
- [ ] Retry logic handles transient failures without hammering the site?

## Output Format

```markdown
# Code Review: {branch/file}

## Summary

- Changes: {N} files, +{N} -{N} lines
- Findings: {N} Critical, {N} High, {N} Medium, {N} Low

## Critical

### [C1] {title}

- File: `{path}:{line}`
- Problem: {description}
- Impact: {what happens in production}
- Fix: {specific suggestion}

## High

### [H1] {title}

...

## Verified OK

- ✅ {check}: {why it's fine}

## Verdict

- {ship it / fix Critical first / needs rework}
```

## Principles

- No flattery — find problems, not compliments
- Every finding must have Impact + Fix
- Items verified as OK should be listed (proves you checked)
- Structural issues > style issues (ignore naming, focus on logic)
