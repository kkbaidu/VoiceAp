# Architecture Decision Records

An ADR captures **one** important decision: the context, the choice, and its consequences. ADRs are never edited after acceptance; if a decision changes, write a new ADR that *supersedes* the old one. Copy [template.md](template.md) to add one.

| # | Title | Status |
|---|-------|--------|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-modular-monolith.md) | Start with a modular monolith, not microservices | Accepted |
| [0003](0003-multi-tenant-community-model.md) | Multi-community (multi-tenant) model from day one, shared schema with `community_id` | Accepted |
| [0004](0004-pluggable-membership-verification.md) | Pluggable membership verifiers, email-domain OTP first | Accepted |
| [0005](0005-postgresql-primary-datastore.md) | PostgreSQL as the primary datastore | Accepted |
| [0006](0006-timeline-fanout-strategy.md) | Fan-out-on-write timelines in Redis, with pull fallback | Accepted |
| [0007](0007-per-community-trending.md) | Per-community trending using unique-author sliding windows | Accepted |
| [0008](0008-typescript-everywhere.md) | TypeScript everywhere: React Native (Expo), Next.js, Node.js | Accepted |
| [0009](0009-rest-api.md) | REST + JSON API with cursor pagination (not GraphQL) | Accepted |
| [0010](0010-pseudonymous-accountable-identity.md) | Pseudonymous but accountable identity; no anonymous posting in MVP | Accepted |
| [0011](0011-media-storage-and-cdn.md) | Direct-to-object-storage uploads with CDN delivery | Accepted |
| [0012](0012-hosting-and-region.md) | Managed PaaS hosting; region chosen by latency measured from Accra | Proposed |
| [0013](0013-posts-belong-to-one-community.md) | Every post belongs to exactly one community; global follow graph | Accepted |
| [0014](0014-postgres-js-and-sql-migrations.md) | Plain SQL with postgres.js and hand-written migrations (no ORM) | Accepted |
| [0015](0015-auto-hide-on-severe-reports.md) | Hide a voice on one severe report; moderators decide everything else | Accepted |
| [0016](0016-word-check-asks-a-moderator.md) | Check new voices by their words, and only ask a moderator to look | Accepted |
| [0017](0017-alert-moderators-to-urgent-cases.md) | Alert every moderator when a case becomes urgent | Accepted |
| [0018](0018-strike-ladder-suggests-moderators-decide.md) | The strike ladder suggests the next step; moderators decide | Accepted |
| [0019](0019-web-page-for-moderators.md) | A web page for moderators, served by the API | Accepted |
| [0020](0020-email-code-for-moderator-web-sign-in.md) | Email a code when moderators sign in on the web | Accepted |
| [0021](0021-email-through-resend.md) | Send email through Resend | Accepted |
| [0022](0022-confirm-phones-for-moderator-tools.md) | Confirm a phone before moderator tools open on it | Accepted |
| [0023](0023-private-bucket-for-photos.md) | Keep photos in a private bucket, served by the API | Accepted |
| [0024](0024-scan-photos-ask-a-moderator.md) | Scan photos for nudity and violence, and ask a moderator to look | Accepted |
