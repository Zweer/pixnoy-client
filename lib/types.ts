/** Kind of a post: a single photo, a carousel (several photos/videos), or a video/reel. */
export type PostKind = 'image' | 'carousel' | 'video';

/** Kind of a single media file. */
export type MediaKind = 'image' | 'video';

/** Which listing to page through: the main grid (`posts`) or the reels tab (`reels`). */
export type Feed = 'posts' | 'reels';

/** Public profile data returned alongside every first page of posts. */
export interface ProfileInfo {
  username: string;
  /** Numeric Instagram user id (as a string, it exceeds nothing but stays opaque). */
  userId: string;
  /** Secondary id Pixnoy needs to page through posts (`id2`). */
  id2: string;
  /** Direct (signed) Instagram CDN avatar URL, when present. */
  avatarUrl?: string;
}

/**
 * Resumable position inside a feed. Persist it to continue a crawl later;
 * it is only valid together with the same username and feed.
 */
export interface PostsCursor {
  /** Opaque cursor from Pixnoy (`next`). */
  next: string;
  userId: string;
  id2: string;
}

/**
 * A post as listed in the paginated feed. Thin by design: use
 * {@link PixnoyClient.getPost} for full-resolution media, every carousel slide,
 * video URLs and the upload date.
 */
export interface PostSummary {
  /**
   * Pixnoy's own post id (22 digits, e.g. `6713595533501513216159`). It is NOT
   * an Instagram shortcode or media pk; see `Post.mediaPks` / `matchesInstagramPk`.
   */
  id: string;
  kind: PostKind;
  /** Caption as plain text (line breaks kept, HTML removed). */
  caption: string;
  /** Direct Instagram CDN thumbnail (about 640px on the long side), signed. */
  thumbnailUrl: string;
  /** Canonical Pixnoy page of the post. */
  url: string;
  /** Like count. Only the reels feed carries it. */
  likeCount?: number;
  /** Comment count. Only the reels feed carries it. */
  commentCount?: number;
}

/** One page of a feed. */
export interface PostsPage {
  profile: ProfileInfo;
  items: PostSummary[];
  /** Where to continue, or `null` on the last page. */
  nextCursor: PostsCursor | null;
}

/** One downloadable media file of a post. */
export interface PostMedia {
  kind: MediaKind;
  /** Full-resolution direct Instagram CDN URL (signed, expires after about 4 days). */
  url: string;
  /**
   * Numeric Instagram media pk, decoded from the URL's `ig_cache_key`. Present
   * on photos; videos carry no `ig_cache_key`.
   */
  pk?: string;
}

/** Where {@link Post.takenAt} came from. */
export type TakenAtSource = 'uploadDate' | 'mediaPk';

/** Full details of a post, parsed from its Pixnoy page. */
export interface Post {
  /** Pixnoy post id (see {@link PostSummary.id}). */
  id: string;
  kind: PostKind;
  url: string;
  /** Author username (collab posts show the first author). */
  username: string;
  fullName?: string;
  /** Caption as plain text. */
  caption: string;
  /** Caption exactly as Pixnoy renders it (HTML). */
  captionHtml: string;
  /** Every media file in carousel order; one entry for photos and videos. */
  media: PostMedia[];
  /** Numeric Instagram pks of the photos, in order (videos have none). */
  mediaPks: string[];
  /** Raw `uploadDate` from the page's JSON-LD, only present on videos (`+08:00` offset). */
  uploadDate?: string;
  /**
   * Best publication timestamp: `uploadDate` when present, otherwise the time
   * encoded in the first photo's pk (UTC, accurate to a few seconds).
   */
  takenAt?: Date;
  takenAtSource?: TakenAtSource;
  likeCount?: number;
  commentCount?: number;
}
