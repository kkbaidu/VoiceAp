# ADR-0013: Every post belongs to exactly one community; global follow graph

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
Users may belong to several communities. We need clear rules for where a post appears, who can see it, which trends it counts towards, and which moderators are responsible for it.

## Decision
- Each post has exactly one `community_id` (its home community), chosen at compose time (default: active community). Replies inherit the parent's community.
- Visibility: members of that community only (a future `public` visibility may expose selected posts VoiceAp-wide).
- Trends, search, For You and moderation are all per community.
- **Follows are global** (you follow a person), but timelines are filtered by the active community, so you only see someone's posts from communities you share.
- Profile badges are shown only for communities the viewer shares with the profile owner.
- No cross-posting in MVP.

## Alternatives considered
- **Posts in multiple communities** — confusing moderation responsibility and double-counted trends.
- **Per-community follow graphs** — users would have to re-follow the same friend in each community; heavier data model.

## Consequences
- Positive: clear ownership for moderation and trends; simple privacy model.
- Negative: a user wanting to tell two communities the same thing must post twice (acceptable).
