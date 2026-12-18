# ADR-0022: Confirm a phone before moderator tools open on it

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
The web page for moderators asks for an emailed code ([ADR-0020](0020-email-code-for-moderator-web-sign-in.md)). The app didn't, so a stolen password still gave someone moderator powers there.

## Decision
- The first time a moderator opens moderator tools after signing in to the app, it asks for a **6-digit code sent to their verified community email**. Same codes, limits and email as the web page.
- **The API enforces it**, in one place (`requireSession`), for every path under `/mod/`. New moderator endpoints must live there.
- The confirmation belongs to the sign-in: it lasts while that sign-in renews itself, and ends on sign-out or a password reset. Another phone needs its own code.
- **Moderators can't change their verified community email themselves.** Otherwise a thief could verify their own UG address and get the codes. The team does it.
- Only moderator tools are locked. Posting and reading work as before, and urgent alerts still arrive.

## Alternatives considered
- **A code at every moderator sign-in:** simpler to explain, but holds up people who only want to read or post.
- **Ask again every 30 days:** safer for a phone left unlocked, but could delay an urgent case. Worth revisiting.

## Consequences
- Positive: a stolen password alone no longer gives moderator powers anywhere.
- Negative / trade-offs: an urgent case on a new phone waits for an email. Everyone signed in before this change enters a code once.
- Not covered: an unlocked, confirmed phone in someone else's hands, or a thief who can also read the moderator's UG email.
- **Alerts on an unconfirmed phone** still say an urgent case is waiting. The list in the app also gives the kind of report, such as "Threat of violence", but not who it's about or what was said.
