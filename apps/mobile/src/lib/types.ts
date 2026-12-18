import type { Affiliation } from "@voiceap/shared";

export interface Author {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  affiliation: Affiliation | null;
}

export interface PostMedia {
  id: string;
  /** Small version for feeds. Pass through assetUrl() before showing. */
  url: string;
  fullUrl: string;
  width: number;
  height: number;
  alt: string | null;
}

/** The page a voice links to. */
export interface PostLink {
  url: string;
  /** The site it really leads to, after redirects. */
  host: string;
  title: string;
  description: string | null;
  /** Our copy of the page's picture. Pass through assetUrl() before showing. */
  imageUrl: string | null;
}

export interface Post {
  id: string;
  /** A revoice has an empty body and carries the original in `revoiceOf`. */
  kind: "original" | "reply" | "quote" | "revoice";
  body: string;
  replyToId: string | null;
  rootId: string | null;
  quoteOfId: string | null;
  revoiceOfId: string | null;
  likeCount: number;
  replyCount: number;
  revoiceCount: number;
  quoteCount: number;
  createdAt: string;
  communitySlug: string;
  author: Author;
  likedByViewer: boolean;
  revoicedByViewer: boolean;
  bookmarkedByViewer: boolean;
  /** Handles (lower-case) that were @mentioned and are members: only these become links. */
  mentions: string[];
  media: PostMedia[];
  /** Null when there is no link, or nothing to show for it yet. */
  link: PostLink | null;
  /** Its author lets people outside read it through a shared link. */
  canShare: boolean;
  /** On quotes: the quoted voice, or null if it was deleted or you can't see it. */
  quoted?: Post | null;
  /** On revoices: the original voice. */
  revoiceOf?: Post;
}

/** What a feed row shows: the original for a revoice, otherwise the voice itself. */
export const shownPost = (p: Post): Post => (p.kind === "revoice" && p.revoiceOf ? p.revoiceOf : p);

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface Me {
  /** People may share your voices by link. */
  allowSharing: boolean;
  id: string;
  email: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  programme: string | null;
  hall: string | null;
  year: number | null;
  followerCount: number;
  followingCount: number;
}

export interface Membership {
  slug: string;
  name: string;
  shortName: string;
  affiliation: Affiliation;
  status: string;
  role: "member" | "moderator" | "admin";
  expiresAt: string | null;
  rulesAccepted: boolean;
}

export interface Profile {
  id: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  programme: string | null;
  hall: string | null;
  year: number | null;
  followerCount: number;
  followingCount: number;
  followedByViewer: boolean;
  blockedByViewer: boolean;
  blocksViewer: boolean;
  mutedByViewer: boolean;
  badges: { community: string; affiliation: Affiliation }[];
}

export interface PersonLite {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
}

/** "Computer Science · Commonwealth Hall · Level 300". Years show as UG levels. */
export function campusLine(p: { programme: string | null; hall: string | null; year: number | null }): string {
  return [p.programme, p.hall, p.year ? `Level ${p.year * 100}` : null].filter(Boolean).join(" · ");
}
