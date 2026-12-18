# ADR-0015: Hide a voice on one severe report; moderators decide everything else

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Founder

## Context
docs/08 asks for "immediate auto-hide" when a post may involve a credible threat, self-harm or child sexual content, because on a campus app one such post can do real harm in minutes. But hiding on a report gives every member a button that takes any voice down, and that can be abused (for example, to silence a critic of the SRC).

## Decision
- Report reasons carry a **severity** (shared package, `REPORT_REASONS`). Reports about the same voice or person join **one open case**; the case takes the highest severity.
- A single report at **severity 5** (threat, self-harm, child safety) **hides the voice at once** (`moderation_state = 'hidden'`), marks the case `auto_hidden` and writes an audit entry. Everything else stays visible until a moderator acts.
- Moderators clear the case (which restores an auto-hidden voice), remove it, warn, suspend (24 h / 3 days / 7 days) or ban. Each action except "clear" needs a community rule; on a voice case, warn/suspend/ban also remove the voice. The author is told which rule, but never who reported them or which moderator acted.
- Reporters are anonymous to moderators too. Moderators can't act on cases about themselves.

## Alternatives considered
- **Hide only after N reports:** harder to abuse, but a real threat stays up until enough people see it.
- **Never auto-hide; page an admin:** safest against abuse, but needs a 24/7 on-call rota we don't have for the pilot.

## Consequences
- Positive: the worst content disappears in seconds; the queue shows urgent cases first; every decision is explainable and logged.
- Negative / trade-offs: a false severity-5 report hides a legitimate voice until a moderator clears it. The urgent queue must be watched closely (target < 1 h) during the pilot.
- Follow-ups: track how often each reporter's reports are cleared with no action and lower the weight of people who misuse severity-5 reasons; add appeals; add automated classifiers (docs/08 §2.2) so auto-hide doesn't depend only on reports.
