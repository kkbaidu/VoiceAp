# ADR-0004: Pluggable membership verifiers, email-domain OTP first

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
VoiceAp's value depends on members really belonging to their community. Universities and companies have institutional email domains (`st.ug.edu.gh`, `ug.edu.gh`); many other communities (churches, associations, towns) do not. Requirements: strong for UG at launch, extensible for others later, minimal personal data kept.

## Decision
- Define a `Verifier` interface: `start(user, community, input) → VerificationRequest` and `confirm(request, input) → Membership | Rejection`.
- Implement **`email_domain`** first: exact domain match against `community_domains`, a 6-digit OTP (hashed, 10-min expiry, 5 attempts, rate-limited), one institutional email per account, affiliation derived from domain, membership expiry with yearly re-verification.
- Later verifiers plug into the same interface: `invite_code`, `admin_approval`, `vouch`, `roster`, `sso` (OIDC/SAML), manual `document` review.
- Evidence (e.g. ID images) deleted after decision; only outcome + method stored.

## Alternatives considered
- **Magic links instead of codes** — friendlier, but institutional mail scanners may pre-click links. Codes first, links maybe later.
- **SSO with UG from day one** — strongest, but requires a formal partnership and IT approval; not realistic for an independent launch.
- **Self-declared membership** — no trust; defeats the purpose.

## Consequences
- Positive: strong trust signal at launch; new community types need only a new verifier.
- Negative: dependent on institutional email deliverability; graduates lose access (handled by alumni status).
- Follow-ups: test deliverability to UG domains; design alumni policy.
