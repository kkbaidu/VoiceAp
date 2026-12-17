# ADR-0006: Fan-out-on-write timelines in Redis, with pull fallback

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
The Following timeline must load fast on slow mobile networks. Two classic strategies: **fan-out-on-write** (push each new post ID into every follower's cached timeline) and **fan-out-on-read** (query followed accounts' posts at read time). X uses a hybrid: push for most users, pull for accounts with huge follower counts.

## Decision
- **Fan-out-on-write** to Redis lists/sorted sets keyed `tl:following:{user}:{community}`, trimmed to ~800 IDs, done by background workers on `post.created`.
- Only fan out to followers who are **active members of the post's community** and were active in the last 30 days; others are rebuilt on demand.
- **Pull fallback** from Postgres on cache miss.
- If an account exceeds a threshold (e.g. 50k followers), switch it to pull-at-read and merge (hybrid). Not expected at UG scale.
- For You is computed at read time from a candidate set (see 07-feeds-and-trending), cached briefly per user.

## Consequences
- Positive: fast reads; simple at campus scale; clear path to the hybrid model.
- Negative: write amplification; deletions/blocks must be filtered at read time; Redis memory to watch.
