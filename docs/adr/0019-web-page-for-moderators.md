# ADR-0019: A web page for moderators, served by the API

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
Moderators could only work in the app, one screen at a time. Going through a queue is easier on a laptop. [ADR-0008](0008-typescript-everywhere.md) planned a Next.js console, but there is no web app yet to share it with.

## Decision
- The API serves one page at **`/moderate`**: queue, appeals, resolved cases and words to watch, with the list and the open case side by side. Plain TypeScript, bundled with esbuild when first asked for. Nothing extra to host.
- It uses the **same endpoints** as the app, so the same rules and audit log apply. Wording and checks live in `packages/shared/src/moderation.ts`, used by both.
- **Its own kind of session** (`sessions.kind = 'web'`), started only for people who are moderators. The browser holds a random token in a cookie that scripts can't read. It lasts **8 hours**, or until the browser closes. The page also signs out after **30 minutes** without activity, since campus computers are shared.
- A web session works **only on `/v1/mod/…` and `/v1/communities/{slug}/mod/…`**. It can't post, read messages or settings, or be exchanged for an app session.
- **Other sites can't use the cookie:** it is `SameSite=Strict`, and the server ignores it without an `x-voiceap-web` header, which other sites can't send.
- **Nothing a member writes can run:** text is never turned into HTML, and the page's security policy allows only our own script and no inline code.

## Alternatives considered
- **Next.js console now:** a second app to build, host and update for four screens. Still possible later; the endpoints don't change.
- **Keeping the app's tokens in browser storage:** simpler, but any script that got in could steal a 90-day sign-in.

## Consequences
- Positive: moderators can work on any laptop, and a stolen cookie can't reach the rest of the account.
- Negative / trade-offs: the 30-minute limit is kept by the page, not the server; the server's limit is 8 hours. There are no desktop alerts: the tab's title shows how many cases wait, and phones still get the push.
- Follow-ups: a second step at sign-in (done, [ADR-0020](0020-email-code-for-moderator-web-sign-in.md)); let moderators of several communities switch between them (the page uses their first).
