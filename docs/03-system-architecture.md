# 03 — System Architecture

> Diagrams use [Mermaid](https://mermaid.js.org/). They render on GitHub, GitLab, VS Code (with a Mermaid extension) and Notion.

## 1. Guiding principles

1. **Simple first.** One deployable backend (modular monolith), one PostgreSQL database, one Redis. Split only when measurements say so. ([ADR-0002](adr/0002-modular-monolith.md))
2. **Multi-community from day one.** Even though only UG launches, every row that belongs to a community carries a `community_id`. Adding KNUST later is configuration, not a rewrite. ([ADR-0003](adr/0003-multi-tenant-community-model.md))
3. **One language end to end.** TypeScript on mobile, web and backend, so one developer can work everywhere. ([ADR-0008](adr/0008-typescript-everywhere.md))
4. **Managed services over self-hosting.** Pay a little to avoid running databases at 2 a.m.
5. **Data-light clients.** Students pay for data; every design choice favours small payloads.

## 2. System context (C4 level 1)

```mermaid
flowchart LR
    student([Student / Staff member])
    mod([Community moderator])
    admin([VoiceAp platform admin])

    subgraph VoiceAp[VoiceAp platform]
      sys[VoiceAp system]
    end

    email[[Email delivery service<br/>Resend]]
    push[[Push services<br/>FCM / APNs via Expo]]
    ugmail[[UG mail servers<br/>st.ug.edu.gh / ug.edu.gh]]
    stores[[App Store / Google Play]]
    safety[[Content-safety API<br/>image & text classification]]

    student -- posts, reads, verifies --> sys
    mod -- reviews reports --> sys
    admin -- manages communities --> sys
    sys -- sends OTP codes --> email
    email -- delivers to --> ugmail
    sys -- notifications --> push
    sys -- scans uploads/text --> safety
    stores -- distributes apps --> student
```

## 3. Containers (C4 level 2)

```mermaid
flowchart TB
    subgraph Clients
      mobile[Mobile app<br/>React Native + Expo<br/>iOS & Android]
      web[Web app<br/>Next.js]
      modweb[Moderation console<br/>Next.js, same codebase as web]
    end

    cdn[CDN + WAF<br/>Cloudflare]

    subgraph Backend[Backend: modular monolith, Node.js/TypeScript]
      api[HTTP API<br/>REST + JSON]
      ws[Realtime gateway<br/>WebSocket / SSE]
      workers[Background workers<br/>BullMQ]
    end

    pg[(PostgreSQL<br/>primary data)]
    redis[(Redis<br/>cache, rate limits,<br/>trend counters, queues)]
    s3[(Object storage<br/>Cloudflare R2 / S3<br/>images)]
    search[(Search<br/>Postgres full-text in MVP;<br/>Meilisearch later)]

    mobile --> cdn
    web --> cdn
    modweb --> cdn
    cdn --> api
    cdn --> ws
    cdn -- images --> s3

    api --> pg
    api --> redis
    api --> s3
    api --> search
    api -- enqueue jobs --> redis
    workers -- consume jobs --> redis
    workers --> pg
    workers --> s3
    ws --> redis
```

### Container responsibilities

| Container | Technology | Responsibility |
|-----------|-----------|----------------|
| Mobile app | React Native + Expo (TypeScript) | Main product. Offline cache of the last feed, image compression before upload, push notifications. |
| Web app | Next.js | Web version + server-rendered **share pages** for links pasted into WhatsApp (Open Graph previews). |
| Moderation console | Built as one page served by the API ([ADR-0019](adr/0019-web-page-for-moderators.md)); Next.js later if needed | Report queue, appeals, words to watch. User lookup, actions log and community settings aren't built yet. |
| HTTP API | Node.js + Fastify (or NestJS) | All business logic, split into modules (below). Stateless; scale by adding instances. |
| Realtime gateway | WebSocket/SSE (same process in MVP) | "New voices" pill, live notification badge. Optional in MVP; polling every 30 s is acceptable at first. |
| Workers | BullMQ on Redis | Fan-out, notifications, push, email, image processing, trend computation, safety scans, scheduled re-verification. |
| PostgreSQL | Managed (e.g. Neon, Supabase, AWS RDS, DigitalOcean) | Source of truth. ([ADR-0005](adr/0005-postgresql-primary-datastore.md)) |
| Redis | Managed (e.g. Upstash, Redis Cloud) | Caches, rate limiting, trend sliding windows, job queues, timeline caches. |
| Object storage | Cloudflare R2 (no egress fees) or S3 | User images, served via CDN with resized variants. ([ADR-0011](adr/0011-media-storage-and-cdn.md)) |

## 4. Backend modules (C4 level 3)

The monolith is divided into modules with clear boundaries. Each module owns its tables; other modules call its service interface, never its tables directly. This keeps the option to extract a module into its own service later.

```mermaid
flowchart LR
    subgraph API[Backend modules]
      auth[Auth<br/>sign-up, login, sessions, tokens]
      identity[Identity & Verification<br/>emails, OTP, verifiers, re-verification]
      community[Communities<br/>communities, spaces, memberships, roles]
      profile[Profiles & Graph<br/>profiles, follows, blocks, mutes]
      posts[Posts<br/>voices, replies, revoices, likes, bookmarks, media refs]
      timeline[Timelines<br/>For You, Following, community feed]
      trends[Trends<br/>term extraction, windows, scoring]
      search[Search<br/>users, hashtags, posts]
      notif[Notifications<br/>in-app, push, email digests]
      media[Media<br/>upload URLs, processing, variants]
      mod[Moderation<br/>reports, actions, appeals, rules, safety scans]
      admin[Admin & Audit<br/>platform admin, audit log]
    end

    auth --> identity
    identity --> community
    posts --> community
    posts --> media
    posts -- events --> timeline
    posts -- events --> trends
    posts -- events --> search
    posts -- events --> notif
    posts -- events --> mod
    profile -- events --> notif
    mod --> posts
    mod --> community
```

**Events** (`post.created`, `post.deleted`, `post.liked`, `user.followed`, `membership.verified`, `report.created`…) are written to a jobs queue; consumers in other modules react asynchronously. In the MVP these are BullMQ jobs; at larger scale they could move to a proper event bus.

## 5. Key flows

### 5.1 Joining VoiceAp UG (email-domain verification)

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant App as Mobile app
    participant API as API (Identity module)
    participant R as Redis
    participant Q as Job queue
    participant E as Email service
    participant DB as PostgreSQL

    U->>App: Enters ama@st.ug.edu.gh
    App->>API: POST /v1/communities/ug/verifications {method: email, email}
    API->>DB: Look up verifier for domain "st.ug.edu.gh" → community UG, affiliation=student
    API->>R: Check rate limits (per user, per email, per IP)
    API->>DB: Store hashed 6-digit code, expires in 10 min
    API->>Q: enqueue send_otp_email
    API-->>App: 202 Accepted {verification_id}
    Q->>E: Send email with code
    E-->>U: Code arrives in UG inbox
    U->>App: Types code
    App->>API: POST /v1/verifications/{id}/confirm {code}
    API->>DB: Compare hash, check expiry & attempts
    API->>DB: Create/activate membership (UG, student, expires 1 Oct next year)
    API->>Q: enqueue membership.verified (welcome notification, suggested follows)
    API-->>App: 200 {membership}
    App-->>U: "Welcome to VoiceAp UG" + community rules
```

### 5.2 Posting a voice

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant App
    participant API as API (Posts)
    participant S3 as Object storage
    participant DB as PostgreSQL
    participant Q as Job queue
    participant W as Workers

    U->>App: Picks photo, writes text
    App->>App: Compress image (≤ 1600px, WebP)
    App->>API: POST /v1/media/uploads → presigned URL
    App->>S3: PUT image (direct upload)
    App->>API: POST /v1/communities/ug/posts {text, media_ids}
    API->>API: Check membership active, rate limits, text rules
    API->>DB: INSERT post, hashtags, mentions (one transaction)
    API->>Q: enqueue post.created
    API-->>App: 201 {post}
    par Async consumers
      W->>W: Safety scan (text + image)
      W->>DB: Fan-out to followers' cached timelines (Redis)
      W->>W: Update trend counters
      W->>DB: Index for search
      W->>W: Notify mentioned users
    end
```

### 5.3 Reading the feed

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant API as API (Timelines)
    participant R as Redis
    participant DB as PostgreSQL

    App->>API: GET /v1/communities/ug/timeline/following?cursor=…
    API->>R: Read cached timeline (list of post IDs)
    alt cache hit
      R-->>API: post IDs
    else cache miss
      API->>DB: SELECT recent posts from followed users in UG
      API->>R: Store timeline (TTL)
    end
    API->>R: Hydrate posts by ID (post cache)
    API->>DB: Fill cache misses + viewer state (liked? reposted?)
    API-->>App: 20 posts + next cursor
```

## 6. Multi-community (tenancy) design

- **Shared database, shared schema, `community_id` column** on every community-scoped table. ([ADR-0003](adr/0003-multi-tenant-community-model.md))
- **Users are global**; **memberships** connect users to communities.
- Every API route that touches community content is nested under `/communities/{slug}/…`. A middleware loads the membership and rejects requests from non-members.
- PostgreSQL **Row-Level Security (RLS)** can be added as a second safety net so a bug cannot leak one community's posts to another.
- Each community has its own: verifiers, rules, moderators, trends, theme colours (UG navy and gold for VoiceAp UG), and default spaces.

## 7. Deployment

### 7.1 MVP (cheap, simple)

```mermaid
flowchart LR
    users((Users in Ghana)) --> cf[Cloudflare<br/>DNS, CDN, WAF, TLS]
    cf --> app1[API + workers<br/>container #1]
    cf --> app2[API + workers<br/>container #2]
    app1 & app2 --> pg[(Managed PostgreSQL<br/>+ daily backups + PITR)]
    app1 & app2 --> rd[(Managed Redis)]
    app1 & app2 --> r2[(Cloudflare R2)]
    cf --> r2
```

- **Hosting options:** Render, Railway, Fly.io, DigitalOcean App Platform, or AWS (ECS Fargate / App Runner). Pick one that offers managed Postgres in the same region.
- **Region:** Measure latency from Accra before choosing. European regions (London, Frankfurt, Paris) usually give good latency to Ghana over the West African submarine cables; AWS `af-south-1` (Cape Town) is in Africa but is not necessarily faster from Accra. See [ADR-0012](adr/0012-hosting-and-region.md).
- **Estimated monthly cost at UG MVP scale:** roughly **US $50–150/month** (2 small containers, managed Postgres, Redis, R2, email, Cloudflare free/pro). Apple developer account US $99/year; Google Play one-time US $25.

### 7.2 CI/CD

- GitHub repository (monorepo: `apps/mobile`, `apps/web`, `apps/api`, `packages/shared`).
- GitHub Actions: lint → type-check → tests → build → deploy to **staging** automatically; **production** on tagged release.
- Database migrations run as a deploy step (e.g. Drizzle/Prisma migrations).
- Mobile: Expo EAS Build & Submit; EAS Update for over-the-air JS fixes.

### 7.3 Environments

| Env | Purpose | Data |
|-----|---------|------|
| `local` | Developer machine via Docker Compose (Postgres, Redis, MinIO, Mailpit) | Seed data |
| `staging` | Testing with real devices; beta testers | Fake + test accounts |
| `production` | Live | Real |

## 8. Observability

- **Logs:** structured JSON (pino) → hosting provider logs or Grafana Loki / Better Stack.
- **Errors:** Sentry on mobile, web and API.
- **Metrics:** request latency, error rate, queue depth, DB connections; uptime checks.
- **Product analytics:** PostHog (self-host or cloud), privacy-respecting, no selling of data.
- **Alerts:** API error rate > 2%, p95 latency > 1 s, queue backlog > 5 min, DB CPU > 80%.

## 9. Scaling path (when, not if)

| Trigger | Action |
|---------|--------|
| > 50k DAU or DB CPU consistently > 60% | Add Postgres read replica; route feed reads there. |
| Search slow / complex queries | Move search to Meilisearch or OpenSearch. |
| Fan-out jobs lagging | Hybrid fan-out: push to timelines for normal users, pull for accounts with very many followers ([ADR-0006](adr/0006-timeline-fanout-strategy.md)). |
| Many communities, one is huge | Partition large tables by `community_id`; consider moving that community to its own DB shard. |
| A module needs independent scaling (e.g. media, notifications) | Extract that module into its own service — boundaries already exist. |

## 10. Technology summary

| Layer | Choice | Alternatives considered |
|-------|--------|-------------------------|
| Mobile | React Native + Expo | Flutter, native Swift/Kotlin |
| Web | Next.js | Remix, SvelteKit |
| Backend | Node.js 22 LTS + TypeScript + Fastify (or NestJS for more structure) | Go, Python/Django, Laravel, Elixir |
| ORM / migrations | Drizzle ORM or Prisma | Knex, raw SQL |
| Database | PostgreSQL 16+ | MySQL, MongoDB |
| Cache / queues | Redis + BullMQ | RabbitMQ, SQS |
| Object storage | Cloudflare R2 | AWS S3, Backblaze B2 |
| Search | Postgres full-text → Meilisearch | Elasticsearch/OpenSearch, Typesense |
| Email | Resend ([ADR-0021](adr/0021-email-through-resend.md)) | Amazon SES, Postmark |
| Push | Expo Notifications (FCM/APNs) | OneSignal |
| Auth | Own implementation (sessions + JWT access tokens) or a library like Better Auth / Lucia-style | Firebase Auth, Supabase Auth, Clerk |
| Monitoring | Sentry, PostHog, Better Stack | Datadog |

> **Alternative "fastest to MVP" path:** Supabase (Postgres + Auth + Storage + Realtime) with Edge Functions. It cuts weeks off the start but couples you to Supabase and makes custom verification and trend logic slightly more awkward. A reasonable choice if you're building alone and want to launch within one semester.
