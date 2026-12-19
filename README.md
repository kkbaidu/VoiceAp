# VoiceAp

> **Voice up. Your community, your conversation.**

VoiceAp is a microblogging app (posts, replies, reposts, likes, follows, trends, notifications) where **feeds and trending topics are scoped to verified communities** (a university, a company, an association, a town) instead of countries.

The first launch is **VoiceAp UG**, for the University of Ghana. Members join by verifying a `@st.ug.edu.gh` (student) or `@ug.edu.gh` (staff) email address.

*"Ap" is meant to sound like both "Up" (voice up) and "App".*

---

## Documentation map

| # | Document | What it answers |
|---|----------|-----------------|
| 01 | [Feasibility & Market Analysis](docs/01-feasibility.md) | Is this realistic? Who are the competitors? What are the real risks? |
| 02 | [Product Requirements (PRD)](docs/02-product-requirements.md) | What exactly is in the MVP, and what comes later? |
| 03 | [System Architecture](docs/03-system-architecture.md) | How the system is built: components, diagrams, deployment, scaling |
| 04 | [Data Model & ER Diagrams](docs/04-data-model.md) | Database tables, relationships, indexes |
| 05 | [API Specification](docs/05-api-spec.md) | REST endpoints the apps will call |
| 06 | [Community Membership & Verification](docs/06-community-verification.md) | How people prove they belong, including people without an institutional email |
| 07 | [Feeds & Trending Algorithm](docs/07-feeds-and-trending.md) | How timelines and per-community trends are computed |
| 08 | [Trust, Safety & Moderation](docs/08-trust-safety.md) | Rules, reporting, moderation tools, legal exposure |
| 09 | [Design System (VoiceAp UG)](docs/09-design-system.md) | Colours, typography, layout, accessibility |
| 10 | [Security & Privacy](docs/10-security-privacy.md) | Threat model, data protection law (Ghana Act 843), controls |
| 11 | [Go-to-Market Plan](docs/11-go-to-market.md) | Launching at UG, growth, metrics, monetisation |
| 12 | [Roadmap & Delivery Plan](docs/12-roadmap.md) | Phases, milestones, team, costs |
| — | [Interview Guide](docs/research/interview-guide.md) | Questions for 30 discovery interviews with UG students and staff |
| — | [App screen designs](https://claude.ai/artifact/Cs7uMXCZpyV6YHtRH9oUiK) | 10 clickable phone screens + web moderation console (private canvas on claude.ai) |
| — | [Waitlist page](waitlist/README.md) | Sign-up page for early users, saved to your Google Sheet |
| — | [Architecture Decision Records](docs/adr/README.md) | Why each major technical decision was made |
| — | [Glossary](docs/glossary.md) | Shared vocabulary |

## Status

**Stage:** MVP in progress. The backend core works: accounts, UG email verification, community rules, posting, replies, likes, follows, feeds (a ranked For You, Latest and Following), notifications (in the app and as push), hashtag feeds, UG trends, and safety: report, block, mute, muted words, rate limits, a moderation queue and appeals, plus revoices, quotes, bookmarks, @mentions, search, photos, link previews, public links to single voices, password reset, account deletion, a limit on password guesses, data download, erasing deleted voices after 30 days, and an automatic check that points moderators to possibly harmful voices, alerts and reminds them about urgent ones, and a strike ladder that suggests fair penalties (303 automated tests). The mobile app (Expo) runs the whole journey: sign up, verify a UG email, accept the rules, then Home, Explore (Trending in UG), Notifications and Profile tabs; post with up to 4 photos or a link card, reply, like, revoice, quote, bookmark, @mention, follow, tap hashtags, search, share a voice by link (to WhatsApp, for example), report, block and mute, edit their profile with a photo and banner, appeal moderator decisions, reset a forgotten password, download their data, and delete their account (30 days to change their mind); moderators review reports, automatically found voices and appeals in the app, keep a list of words to watch, and can remove voices and profile photos. They can do the same on a laptop at `/moderate`, after a code sent to their UG email. Light and dark mode.

## Running the code

You need Node 22+, pnpm and Docker Desktop.

```bash
pnpm install
cp .env.example apps/api/.env   # then replace the two secrets (see below)
pnpm db:up                       # Postgres on :5544, Mailpit on :8125
pnpm db:migrate
pnpm db:seed                     # adds the University of Ghana community
pnpm dev                         # API on http://localhost:3100
pnpm test                        # runs the API tests against the voiceap_test database
pnpm mobile                      # in a second terminal: starts the app (press i for the iOS Simulator)
pnpm mod:role <handle> moderator # lets a verified member review reports (Settings → Moderation queue, or http://localhost:3100/moderate)
pnpm mail:test <address>         # sends one real email through Resend (needs RESEND_API_KEY)
pnpm storage:test                # checks the photo bucket (needs the S3_ settings)
pnpm scan:test [picture.jpg]     # checks photo scanning (needs OPENAI_API_KEY; sends the picture to OpenAI)
```

The app runs in **Expo Go**. In the iOS Simulator it finds the API on `localhost`. On your own phone, install Expo Go, make sure the phone and computer are on the same Wi-Fi, and scan the QR code that `pnpm mobile` prints: the app reaches the API through your computer's network address. To point it at another server, set `EXPO_PUBLIC_API_URL`, e.g. `EXPO_PUBLIC_API_URL=https://staging.example.com/v1 pnpm mobile`.

Make the two secrets with `openssl rand -base64 48`, once for `JWT_SECRET` and once for `OTP_SECRET`.

In development, verification emails are not sent to real inboxes. Open **http://localhost:8125** (Mailpit) to read the codes.

| Folder | What's in it |
|--------|--------------|
| `apps/api` | Fastify REST API (`/v1`); SQL migrations in `src/db/migrations`; the web page for moderators in `src/web` |
| `apps/mobile` | Expo (React Native) app; screens in `src/app`, one file per screen |
| `packages/shared` | Input validation rules and types shared by the API and the apps |
| `waitlist` | The waitlist page |
| `docs` | Product and architecture documentation |
**Last updated:** 18 December 2026
