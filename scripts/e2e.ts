/**
 * End-to-end smoke test against the **live** Pixnoy site.
 *
 * Unlike the unit tests (which mock HTTP with MSW), this script hits the real
 * site, the Instagram CDN and, for post pages, a real Byparr. It is kept out of
 * the default test run: invoke it with `npm run test:e2e`.
 *
 * Configuration (all optional, no secrets):
 *   PIXNOY_USERNAME   public IG username to probe (default: nasa)
 *   BYPARR_URL        Byparr base URL; without it the post-page checks are skipped
 *   PIXNOY_E2E_PAGES  feed pages to walk (default: 3)
 *   PIXNOY_E2E_POSTS  post pages to fetch through Byparr, one per kind first (default: 3)
 *
 * The process exits non-zero if any hard assertion fails.
 */

import { matchesInstagramPk, PixnoyClient, type PostKind, type PostSummary } from '../lib/index.js';

const username = process.env.PIXNOY_USERNAME ?? 'nasa';
const byparrUrl = process.env.BYPARR_URL;
const pages = Number(process.env.PIXNOY_E2E_PAGES ?? 3);
const postBudget = Number(process.env.PIXNOY_E2E_POSTS ?? 3);

const client = new PixnoyClient(byparrUrl ? { byparrUrl } : {});

let failures = 0;

function pass(label: string, detail = ''): void {
  console.log(`  ok   ${label}${detail ? ` - ${detail}` : ''}`);
}

function skip(label: string, reason: string): void {
  console.log(`  skip ${label} - ${reason}`);
}

function fail(label: string, error: unknown): void {
  failures += 1;
  console.log(`  FAIL ${label} - ${error instanceof Error ? error.message : String(error)}`);
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

async function main(): Promise<void> {
  console.log(`\nE2E against https://www.pixnoy.com for @${username}\n`);

  const seen: PostSummary[] = [];
  try {
    let count = 0;
    for await (const page of client.pages(username, { maxPages: pages })) {
      count += 1;
      assert(page.items.length > 0, 'page has no items');
      seen.push(...page.items);
    }
    assert(count === pages || seen.length > 0, 'no pages walked');
    assert(new Set(seen.map((p) => p.id)).size === seen.length, 'duplicate ids across pages');
    pass('feed pagination', `${count} page(s), ${seen.length} unique post(s)`);
  } catch (error) {
    fail('feed pagination', error);
  }

  try {
    const reels = await client.getPostsPage(username, { feed: 'reels' });
    assert(reels.items.length > 0, 'reels page is empty');
    pass('reels feed', `${reels.items.length} reel(s)`);
  } catch (error) {
    fail('reels feed', error);
  }

  if (!byparrUrl) {
    skip('post pages', 'set BYPARR_URL to test them');
  } else {
    const picked: PostSummary[] = [];
    for (const kind of ['image', 'carousel', 'video'] as PostKind[]) {
      const item = seen.find((p) => p.kind === kind);
      if (item && picked.length < postBudget) {
        picked.push(item);
      }
    }
    for (const summary of picked) {
      const label = `post ${summary.id} (${summary.kind})`;
      try {
        const post = await client.getPost(summary.id);
        assert(post.media.length > 0, 'no media');
        assert(post.kind === summary.kind, `kind ${post.kind} != listed ${summary.kind}`);
        assert(post.takenAt !== undefined, 'no takenAt');
        if (post.kind !== 'video') {
          assert(post.mediaPks.length === post.media.length, 'photo without pk');
          assert(matchesInstagramPk(post, post.mediaPks[0]), 'pk does not match itself');
        }
        const bytes = await client.downloadMedia(post.media[0].url);
        assert(bytes.byteLength > 1000, `download too small (${bytes.byteLength} bytes)`);
        pass(
          label,
          `${post.media.length} media, ${bytes.byteLength} B first file, takenAt ${post.takenAt?.toISOString()} (${post.takenAtSource})`,
        );
      } catch (error) {
        fail(label, error);
      }
    }
  }

  console.log(failures === 0 ? '\nAll checks passed.\n' : `\n${failures} check(s) failed.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

await main();
