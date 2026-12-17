# ADR-0001: Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
VoiceAp will be built by a small, changing team (students, freelancers, future hires). Decisions made early (database, tenancy, verification) shape everything later. Without a record, new contributors repeat old debates or undo good decisions without knowing why they were made.

## Decision
We will keep Architecture Decision Records in `docs/adr/`, numbered sequentially, using the format in `template.md` (based on Michael Nygard's ADR format). An accepted ADR is not edited; a new ADR supersedes it.

## Consequences
- Positive: shared memory of *why*; easier onboarding; better investor/partner due diligence.
- Negative: small writing overhead per decision.
