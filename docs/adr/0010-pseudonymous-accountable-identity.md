# ADR-0010: Pseudonymous but accountable identity; no anonymous posting in MVP

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
Campus apps with anonymous posting (Yik Yak's first run, some confession pages) grew fast but suffered bullying, threats and defamation, leading to bans by schools and shutdowns. Fully real-name policies discourage people from raising sensitive issues (e.g. complaints about administration). VoiceAp needs both safety and candour.

## Decision
- Users choose a **handle and display name** (no real-name requirement).
- Every account is **verified** (e.g. UG email) and the platform privately knows which institutional email backs it. That email is **never shown** to other users.
- Profiles show **affiliation badges** (Student, Staff, Alumni).
- **No anonymous posting in MVP.** Revisit later with safeguards (e.g. anonymous posts limited to specific spaces, heavier moderation, rate limits).
- Lawful requests to identify users are handled under a published law-enforcement policy.

## Consequences
- Positive: accountability deters abuse; still allows people to speak without their full name.
- Negative: some users want full anonymity; growth may be slower than anonymous competitors.
- Risk: a data leak of the email↔account mapping would be very damaging → treat it as the most sensitive data (see 10-security-privacy).
