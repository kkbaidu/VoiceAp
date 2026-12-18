import type { Affiliation } from "@voiceap/shared";

export interface Author {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  affiliation: Affiliation | null;
}

export interface Post {
  id: string;
  kind: "original" | "reply";
  body: string;
  replyToId: string | null;
  rootId: string | null;
  likeCount: number;
  replyCount: number;
  createdAt: string;
  communitySlug: string;
  author: Author;
  likedByViewer: boolean;
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface Me {
  id: string;
  email: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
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
