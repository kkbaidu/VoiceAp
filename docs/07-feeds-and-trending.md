# 07 — Feeds & Trending Algorithm

## 1. Feeds

### 1.1 Following (chronological)
Posts (originals, replies to people you follow, revoices) from accounts you follow **in the active community**, newest first.

**Implementation:** fan-out-on-write into Redis ([ADR-0006](adr/0006-timeline-fanout-strategy.md)).
- When a post is created, a worker pushes its ID onto `tl:following:{follower}:{community}` for each follower who is a member of that community, trimmed to the newest ~800.
- At UG scale (a popular account might have 10,000 followers) this is cheap.
- Cache miss (inactive user, evicted cache) → rebuild from Postgres with one query:
  ```sql
  SELECT p.id FROM posts p
  JOIN follows f ON f.followee_id = p.author_id AND f.follower_id = $viewer
  WHERE p.community_id = $community
    AND p.deleted_at IS NULL AND p.moderation_state = 'visible'
    AND p.created_at < $cursor_time
  ORDER BY p.created_at DESC
  LIMIT 50;
  ```
- Filtered at read time: blocked/muted users, muted words, removed posts.

### 1.2 For You (ranked)
Small community = small candidate pool, so a **simple, explainable scoring formula** works better than machine learning at the start.

**Candidates (last 48 h), ~500 posts:**
1. Posts from people you follow.
2. Popular posts across the community (top engagement in the last 24 h).
3. Posts in trends you've engaged with.
4. Posts from your spaces (your hall, department) — Phase 1.5.
5. Posts liked/replied to by people you follow ("network").

**Score:**
```
engagement = 1·likes + 3·replies + 2·revoices + 2.5·quotes + 0.5·bookmarks
affinity   = 1.0 if you follow the author, +0.5 if you've interacted with them recently, +0.3 same space
freshness  = 1 / (1 + age_hours / 6) ^ 1.5
quality    = 0 if moderation_state != visible; 0.5 if author is new (<7 days) and has prior reports; else 1

score = (1 + log(1 + engagement)) · (1 + affinity) · freshness · quality
```

**Diversity rules after scoring:**
- Max 2 posts from the same author in any 10.
- Max 3 posts about the same trend in any 10.
- At least 30% from people you follow if you follow ≥ 20 people.
- Inject 1–2 posts from new members ("Say hello to new voices") to help newcomers get seen — important for cold start.

All weights live in config so they can be tuned without redeploying. Log impressions and engagements so you can later compare variants (A/B tests) and eventually train a model.

**As built (MVP, Dec 2026):** computed in one Postgres query when the feed is opened (about 30 ms with 4,000 voices in the window), no Redis. Code and every weight: `apps/api/src/lib/ranking.ts`. Differences from the plan above:
- **Candidates:** all visible voices and quotes in the community from the last 48 h (newest 2,000, best 300 kept), not separate pools. Followed by older voices, newest first, so a quiet week never looks empty.
- **Engagement counts different people and never the author**, so replying to or liking your own voice doesn't lift it. Bookmarks aren't used: they are private.
- **Affinity:** +1 if you follow the author, +0.5 if you liked, replied to, quoted or revoiced them in the last 14 days, +0.3 if someone you follow acted on the voice.
- **Quality:** ×0.5 for members of under 7 days with a report that is open or led to a decision (not if it was cleared or overturned). ×0.25 for voices you've already acted on.
- **Your own voice** comes first for 10 minutes, then isn't shown to you here (it stays in Latest and Following).
- **Mixing:** the rules above, except that new members get positions 5 and 15. Not being lost beats the rules: if only one person has posted, you still see everything.
- **Scrolling:** the order is fixed when the feed is opened and the cursor carries that moment, so nothing repeats or is skipped. The order is kept in memory for 30 minutes; after a restart it is worked out again.
- **Not built yet:** trends you've engaged with, spaces, impression logging and A/B tests, "Why am I seeing this?", and marking voices you've seen but not acted on.

Home has three tabs: For you (opens first), Latest (everything, newest first) and Following.

## 2. Trending

### 2.1 What "trending" means
A term is trending when it's being used **much more than usual, by many different people, right now**, inside one community. Raw volume alone isn't enough, or "#UG" and "exam" would trend forever.

### 2.2 Why campus trending is different from X
- **Low volume:** a hot campus issue might be 50–300 posts, not millions. Thresholds must be low but manipulation-resistant.
- **Easy to game:** 10 friends spamming a hashtag could make it trend. So we count **unique verified authors**, not posts.
- **Daily rhythms:** lectures, nights, weekends. Baselines should compare to the same hour on previous days.

### 2.3 Pipeline

```mermaid
flowchart LR
    A[post.created event] --> B[Extract terms<br/>hashtags, 1–3 word phrases,<br/>known entities: halls, courses, people]
    B --> C[Normalise<br/>lower-case, strip accents,<br/>merge #SRCElection/#SRCElections]
    C --> D[Drop stop-words and<br/>always-on terms<br/>e.g. ug, legon, the, chale]
    D --> E[Increment Redis counters<br/>5-min bucket per community<br/>+ unique-author HyperLogLog]
    E --> F[Every 2–5 min: scoring job]
    F --> G[Rank, filter, label]
    G --> H[(trends:{community} cache<br/>+ trend_snapshots table)]
    H --> I[GET /trends]
```

**As built (MVP, Dec 2026):** hashtags only, scored on request with one Postgres query over `post_hashtags` (no Redis, no snapshots yet): `cur` = unique authors in the last 60 minutes; `base` = unique authors in the same 2-hour slot on each of the previous 7 days ÷ 14; trend if `cur ≥ 5`, `(cur+1)/(base+1) ≥ 2` and ≥ 60% of the posts are visible; ranked by `z · log2(1+cur)`, top 20. Explore also shows "Popular this week" (≥ 2 authors) while nothing trends. This is fine for one campus; move to the pipeline above before the query gets slow or when phrases are added. Code: `apps/api/src/modules/explore.ts`.

**Term extraction (target):** hashtags + frequent 1–3 word phrases (n-grams) after stop-word removal. Include a Ghanaian/campus stop-word list (e.g. common Twi/Pidgin fillers like "chale", "abeg", "paa" — build it from real data after launch). Later: a curated **entity list** (hall names, course codes like `UGCS301`, SRC candidates) to group variations.

### 2.4 Scoring

For each term *t* in community *c*:

- `cur` = unique authors using *t* in the **last 60 minutes** (from HyperLogLog)
- `base` = average unique authors for *t* per hour over the **previous 7 days at the same hour ± 1 h** (smoothed; defaults to a small prior if the term is new)

```
velocity  = (cur + 1) / (base + 1)
z         = (cur - base) / sqrt(base + 1)          # surprise, Poisson-style
score     = z · log2(1 + cur) · decay(age_of_first_spike)
```

**Trend if all are true:**
- `cur ≥ MIN_AUTHORS` (start with **5** for UG; tune with real data)
- `velocity ≥ 2.0`
- term not on the block list (slurs, doxxing patterns, phone numbers, names flagged by moderators)
- at least 60% of the contributing posts are not hidden/limited

Keep the top 20 by score. A term stays listed while its score remains above a lower "exit" threshold (hysteresis), so trends don't flicker in and out.

### 2.5 Labelling
Each trend shows context: *"Trending in UG"*, *"Trending in UG · Halls"*, plus post count ("318 voices"). Later: a one-line summary generated from top posts (AI-assisted summarisation, reviewed by moderators for sensitive topics).

### 2.6 Safety rules for trends (very important on a campus)
- **A person's name** (student or lecturer) can trend only after a moderator approves it, because this is where harassment and defamation start.
- Terms linked to self-harm, sexual content or threats never trend; they route to moderators.
- Moderators can pin, hide or rename trends. Every change is audit-logged.
- Coordinated activity detection: if most contributors joined recently, are connected by follows and posted within minutes of each other, the trend is held for review.

### 2.7 Space-level trends (Phase 1.5)
The same pipeline keyed by `{community}:{space}` gives *"Trending in Volta Hall"* or *"Trending in Computer Science"*.

## 3. Search (MVP)
- PostgreSQL full-text search (`tsvector` + GIN index) on post bodies within the community; trigram index on handles and display names.
- Recent-first with a light engagement boost.
- **As built (migration 006):** voices are newest first, with no engagement boost yet. Feeds' block, mute and muted-word filters apply. People match on handle or name, with close spellings allowed from 4 characters (trigram word similarity 0.5). Hashtags need at least one visible voice. Stemming is English only: words in Twi, Ga and other languages match as typed.
- Move to Meilisearch when search quality or speed becomes a complaint.
