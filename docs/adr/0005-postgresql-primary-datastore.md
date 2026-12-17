# ADR-0005: PostgreSQL as the primary datastore

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
Data is highly relational (users, memberships, follows, posts, replies, likes, reports) and needs strong consistency for things like "one email, one account" and moderation actions. Volume at UG scale is small (a few GB per year excluding media).

## Decision
Use **managed PostgreSQL (16+)** as the source of truth, with: UUIDv7 primary keys, `citext` for emails/handles, JSONB for flexible config, full-text search (`tsvector` + GIN) and `pg_trgm` for MVP search, Row-Level Security for tenancy defence in depth. **Redis** is used only for derived/ephemeral data (caches, counters, queues) that can be rebuilt from Postgres.

## Alternatives considered
- **MongoDB** — flexible documents, but the domain is relational; joins and constraints matter here.
- **MySQL** — viable; Postgres chosen for RLS, JSONB, full-text, extensions and ecosystem (Supabase/Neon).
- **Cassandra/ScyllaDB** — built for massive write scale we don't have; operational burden.

## Consequences
- Positive: one well-understood database covers relational data, search and JSON config; easy backups and point-in-time recovery.
- Negative: very large scale (millions of DAU) would need replicas, partitioning or specialised stores — acceptable future problem.
