import { ParseError, ProfileError } from './errors.js';
import { htmlToText, parseCount } from './html.js';
import type { HttpClient } from './http.js';
import type { Feed, PostKind, PostSummary, PostsCursor, PostsPage, ProfileInfo } from './types.js';

/** Raw shape of one item in `/api/posts` and `/api/reels`. */
interface RawItem {
  type?: string;
  sum?: string;
  shortcode?: string;
  down_pic?: string;
  pic?: string;
  is_video?: boolean | string;
  count_like_pure?: string | number;
  count_comment_pure?: string | number;
}

interface RawProfile {
  userid?: string;
  id2?: string;
  username?: string;
  avatar?: string;
  m_code?: number;
  m_message?: string;
}

interface RawFeed {
  has_next?: boolean;
  next?: string;
  items?: RawItem[];
}

type RawResponse = { profile?: RawProfile } & { [feed: string]: unknown };

const KINDS: Record<string, PostKind> = {
  img_sig: 'image',
  img_multi: 'carousel',
  video: 'video',
};

function kindOf(item: RawItem): PostKind {
  const known = item.type ? KINDS[item.type] : undefined;
  if (known) {
    return known;
  }
  return item.is_video === true || item.is_video === 'true' ? 'video' : 'image';
}

function toSummary(http: HttpClient, item: RawItem): PostSummary {
  if (!item.shortcode) {
    throw new ParseError('/api', 'item without shortcode');
  }
  const summary: PostSummary = {
    id: item.shortcode,
    kind: kindOf(item),
    caption: htmlToText(item.sum ?? ''),
    thumbnailUrl: item.down_pic ?? item.pic ?? '',
    url: http.postUrl(item.shortcode),
  };
  const likeCount = parseCount(item.count_like_pure?.toString());
  const commentCount = parseCount(item.count_comment_pure?.toString());
  if (likeCount !== undefined) {
    summary.likeCount = likeCount;
  }
  if (commentCount !== undefined) {
    summary.commentCount = commentCount;
  }
  return summary;
}

/**
 * Fetch one page of a profile's feed.
 *
 * Without a cursor this is the first page, and it also resolves the profile
 * (`userid` + `id2`) that later pages need. With a cursor it continues there.
 *
 * @param http - The HTTP client.
 * @param username - Public Instagram username.
 * @param feed - `posts` (grid) or `reels`.
 * @param cursor - Position to continue from; omit for the first page.
 * @throws {ProfileError} When the profile is not available on Pixnoy.
 */
export async function fetchPostsPage(
  http: HttpClient,
  username: string,
  feed: Feed,
  cursor?: PostsCursor,
): Promise<PostsPage> {
  const query: Record<string, string> = { username, hl: http.locale };
  if (cursor) {
    Object.assign(query, { userid: cursor.userId, id2: cursor.id2, next: cursor.next, maxid: '' });
  }
  const data = await http.getJson<RawResponse | null>(feed, query, http.profileUrl(username));

  const rawFeed = data?.[feed] as RawFeed | undefined;
  let profile: ProfileInfo;
  if (cursor) {
    // Continuation pages carry no `profile` block: the cursor holds the ids.
    profile = { username, userId: cursor.userId, id2: cursor.id2 };
  } else {
    const rawProfile = data?.profile;
    if (!rawProfile) {
      throw new ParseError(`/api/${feed}`, 'response without a profile');
    }
    if (rawProfile.m_code !== 200 || !rawProfile.userid || !rawProfile.id2) {
      throw new ProfileError(username, rawProfile.m_code ?? 0, rawProfile.m_message);
    }
    profile = {
      username: rawProfile.username ?? username,
      userId: rawProfile.userid,
      id2: rawProfile.id2,
    };
    if (rawProfile.avatar) {
      profile.avatarUrl = rawProfile.avatar;
    }
  }
  if (!rawFeed || !Array.isArray(rawFeed.items)) {
    throw new ParseError(`/api/${feed}`, 'response without items');
  }

  return {
    profile,
    items: rawFeed.items.map((item) => toSummary(http, item)),
    nextCursor:
      rawFeed.has_next && rawFeed.next
        ? { next: rawFeed.next, userId: profile.userId, id2: profile.id2 }
        : null,
  };
}
