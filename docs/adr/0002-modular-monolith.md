# ADR-0002: Start with a modular monolith, not microservices

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
The MVP targets one university (~60–70k potential users; optimistic year-1 load ~5k DAU, ~10k posts/day, a few hundred requests/second at peak). The team is 1–2 developers. Microservices add network calls, distributed failures, deployment pipelines and observability work per service.

## Decision
We will build **one backend application** (Node.js/TypeScript) divided into **modules** with strict boundaries: Auth, Identity & Verification, Communities, Profiles & Graph, Posts, Timelines, Trends, Search, Notifications, Media, Moderation, Admin. Each module owns its tables and exposes a service interface; cross-module side effects go through asynchronous jobs/events (BullMQ). API and workers are the same codebase, run as separate process types.

## Alternatives considered
- **Microservices from day one** — independent scaling, but far too much operational overhead for the team and load.
- **Unstructured monolith** — fastest at first, but hard to split later and easy to tangle.
- **Backend-as-a-Service only (e.g. Supabase/Firebase)** — fastest start; custom verification, trends and moderation logic become awkward. Kept as a fallback route.

## Consequences
- Positive: one deploy, one repo, easy local development, transactions across modules where needed, cheap hosting.
- Negative: a bad bug can take down everything; one language/runtime for all.
- Follow-ups: enforce module boundaries with lint rules (e.g. dependency-cruiser); revisit when a module needs independent scaling (see 03-system-architecture §9).
