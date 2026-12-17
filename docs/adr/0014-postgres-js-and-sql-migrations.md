# ADR-0014: Plain SQL with postgres.js and hand-written migrations (no ORM)

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Founder

## Context
The API needs a way to talk to PostgreSQL ([ADR-0005](0005-postgresql-primary-datastore.md)) and to change the schema safely over time. The schema relies on Postgres features that ORMs often handle badly: `citext`, partial indexes, `CHECK` constraints, `ON CONFLICT … DO UPDATE … WHERE`, CTEs that update counters, and `SELECT … FOR UPDATE` in the verification flow. The team is small, and every query that touches membership is security-sensitive, so it must be easy to read.

## Decision
We will use **postgres.js** (`postgres` on npm) with tagged-template SQL, which parameterises every value automatically. Schema changes are **numbered `.sql` files** in `apps/api/src/db/migrations/`, applied in order by a small runner (`src/db/migrate.ts`) that records them in `schema_migrations`. Migrations are forward-only: to undo a change, write a new migration.

## Alternatives considered
- **Drizzle ORM:** typed queries and generated migrations. But it adds a schema DSL to learn, and the trickier queries would end up as raw SQL anyway.
- **Prisma:** good developer experience, but it brings a separate engine, weaker support for partial indexes and `ON CONFLICT` conditions, and less control over transactions and locking.
- **Knex:** a mature query builder, but less type-friendly and more verbose than tagged templates.

## Consequences
- Positive: the SQL that runs is the SQL you read; full access to Postgres features; few dependencies; fast tests.
- Negative / trade-offs: result types are declared by hand (`sql<Row[]>`), so a renamed column is caught by tests, not the compiler; there is no automatic migration generation.
- Follow-ups: keep every query that touches membership covered by tests; revisit if the schema grows past what we can keep track of by hand.
