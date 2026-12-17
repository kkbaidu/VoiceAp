# ADR-0008: TypeScript everywhere — React Native (Expo), Next.js, Node.js

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
1–2 developers must ship iOS, Android, web and a backend. Most students use Android (often low/mid-range); iOS matters for staff and some students. Hiring pool in Ghana: JavaScript/TypeScript is widely known.

## Decision
- **Mobile:** React Native with **Expo** (EAS Build/Submit/Update, push notifications, OTA fixes).
- **Web + moderation console + share pages:** **Next.js** (server-rendered Open Graph previews for WhatsApp sharing).
- **Backend:** **Node.js LTS + TypeScript** with Fastify (or NestJS if more structure is wanted), Zod for validation, Drizzle or Prisma for DB access.
- **Monorepo** (pnpm workspaces + Turborepo) with a shared `packages/shared` for types, validation schemas and API client.

## Alternatives considered
- **Flutter** — excellent mobile performance and UI control; but Dart on mobile + another language on backend/web, less code sharing.
- **Native Swift + Kotlin** — best quality, two codebases; too slow for a tiny team.
- **Go / Python / PHP backend** — all viable; TypeScript chosen for one-language productivity.

## Consequences
- Positive: shared types end to end; one skill set; fast iteration; OTA updates.
- Negative: React Native needs care for long-list performance on low-end Android (use FlashList, image caching, avoid heavy re-renders).
