# ADR-0003: Multi-community (multi-tenant) model from day one, shared schema with `community_id`

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
Launch is UG-only ("VoiceAp UG"), but the vision is many communities (universities, companies, associations, towns), and one user may belong to several. Retrofitting tenancy into a single-tenant codebase later is one of the most expensive rewrites a startup can face.

## Decision
- **Users are global.** A `memberships` table links users to `communities` with role, affiliation, status and expiry.
- **Shared database and schema**; every community-scoped table has a non-null `community_id`, included in relevant indexes.
- Community-scoped API routes are nested under `/communities/{slug}/…`; middleware resolves the community and the caller's active membership before any handler runs.
- **PostgreSQL Row-Level Security** policies on community-scoped tables as defence in depth (enabled before the second community launches).
- Per-community configuration: verifiers, rules, theme, moderators, trend settings.

## Alternatives considered
- **Database per community** — strong isolation, but heavy operations, cross-community features (one user, many communities) become hard.
- **Schema per community** — similar drawbacks, migration pain with many schemas.
- **Single-tenant now, tenancy later** — cheaper this month, much more expensive later.

## Consequences
- Positive: adding a community is data/config, not code; cross-community features are straightforward.
- Negative: every query must be community-aware (bugs could leak data) → mitigated by middleware, RLS and tests.
- Follow-ups: if one community becomes very large, partition big tables by `community_id`.
