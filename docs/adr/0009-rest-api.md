# ADR-0009: REST + JSON API with cursor pagination (not GraphQL)

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
Clients are our own mobile and web apps. Feeds need efficient pagination on changing data. The team is small.

## Decision
A versioned **REST/JSON** API (`/v1`), resources nested under `/communities/{slug}` where community-scoped, **cursor-based pagination**, `Idempotency-Key` on creates, standard error envelope, OpenAPI spec generated from code and used to generate the typed client.

## Alternatives considered
- **GraphQL** — flexible queries, but more complexity (caching, N+1, query-cost limits, security) than we need now.
- **tRPC** — great DX in a TypeScript monorepo, but couples clients tightly to the server and is less suitable as a future public/partner API.

## Consequences
- Positive: simple, cacheable at the CDN for public share pages, easy to document and to open to partners later.
- Negative: some over/under-fetching; mitigated by purpose-built endpoints (e.g. timeline returns hydrated posts).
