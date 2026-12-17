# 06 — Community Membership & Verification

This is VoiceAp's core differentiator. X decides your "place" from your IP address; VoiceAp decides your community from **proof of membership**.

## 1. Principles

1. **Proof, not claims.** You can't just pick "University of Ghana" from a list; you must prove it.
2. **One proof, one account.** One institutional email (or invite, or roster entry) verifies exactly one VoiceAp account. This limits fake and duplicate accounts.
3. **Membership expires.** People graduate, change jobs and move. Memberships have an expiry and are re-checked.
4. **Collect the minimum.** Verify, record the outcome, delete the evidence.
5. **Pluggable.** Each community chooses which verification methods ("verifiers") it accepts. The code treats them all through one interface.

## 2. Verifier types

| Verifier | How it works | Strength | Good for | Phase |
|----------|--------------|----------|----------|-------|
| **Email domain** | User enters an email on an accepted domain; we send a 6-digit code; user types it back. | Strong (as strong as the institution's email accounts) | Universities, companies, government bodies | **MVP** |
| **Invite code / link** | A verified admin or member generates a single- or multi-use code. | Medium (depends on who invites) | Associations, churches, clubs, small orgs | 2 |
| **Admin approval** | User requests to join with a short note; community admins approve/reject. | Medium (depends on admins knowing members) | Small communities, estates | 2 |
| **Vouching** | N existing verified members (e.g. 3) vouch for the newcomer; vouchers are accountable if it goes wrong. | Medium | Towns, informal groups, people without institutional email | 2 |
| **Roster upload** | Community admin uploads a list of member emails/phone numbers (e.g. association member list); matching users are verified by OTP to that email/phone. | Strong | Professional associations, alumni bodies, churches | 2 |
| **SSO (OIDC/SAML)** | "Sign in with your university account" via the institution's identity provider (e.g. Microsoft Entra ID / Google Workspace). | Strongest | Institutions that formally partner with VoiceAp | 3 |
| **Phone + location check-in** | Phone OTP + a few check-ins inside a geofence. | Weak (GPS can be spoofed) | Neighbourhood communities only, as a secondary signal | 3 (maybe) |
| **Document check** | Upload a student/staff ID; a human reviews it; image deleted after decision. | Medium, privacy-heavy | Last-resort fallback (e.g. a student whose email is broken) | 2, manual only |

**For VoiceAp UG (MVP):** email domain only.

| Domain | Affiliation | Membership validity |
|--------|-------------|---------------------|
| `st.ug.edu.gh` | Student | Until 1 October of the following academic year, then re-verify |
| `ug.edu.gh` | Staff | 1 year, then re-verify |

> **Check before launch:** confirm the exact domains UG uses today (students, staff, any sub-domains or legacy domains) and that external senders can deliver to them without being filtered as spam. Send test codes to several real UG addresses.

## 3. Membership lifecycle

```mermaid
stateDiagram-v2
    [*] --> Pending: starts verification
    Pending --> Active: proof accepted + rules accepted
    Pending --> [*]: abandoned / code expired
    Active --> Expiring: 30 days before expires_at<br/>(reminders sent)
    Expiring --> Active: re-verified
    Expiring --> Expired: not re-verified by expires_at
    Expired --> Active: re-verified later
    Expired --> Alumni: was student, chooses alumni status
    Active --> Suspended: moderation action (temporary)
    Suspended --> Active: suspension ends
    Active --> Banned: severe/repeated violations
    Active --> Left: user leaves
    Alumni --> Active: becomes staff / re-verifies
    Left --> Pending: wants to rejoin
```

**What each state can do**

| State | Read feed & trends | Post / reply / like | Counted in trends | Badge |
|-------|-------------------|---------------------|-------------------|-------|
| Active | ✅ | ✅ | ✅ | Student / Staff |
| Expiring | ✅ | ✅ | ✅ | + reminder banner |
| Expired | ✅ (7-day grace) then ❌ | ❌ | ❌ | — |
| Alumni | ✅ | Reply only (configurable) | ❌ | Alumni |
| Suspended | ✅ | ❌ | ❌ | — |
| Banned / Left | ❌ | ❌ | ❌ | — |

## 4. Email-domain verification in detail

1. **Normalise** the email (lower-case; reject `+tags` for institutional domains if they're not supported, to avoid one inbox verifying many accounts).
2. **Match domain** against `community_domains`. Exact match only (`st.ug.edu.gh`), not "ends with", so `fake-ug.edu.gh.example.com` can't pass.
3. **Check uniqueness:** if the email already verifies another account → `409 email_already_verified` with a "Recover that account" link.
4. **Rate limit:** max 3 codes per email per hour, 5 per user per day, 20 per IP per hour; global circuit breaker if send volume spikes.
5. **Generate code:** 6 random digits from a cryptographically secure generator; store only a hash (HMAC-SHA256 with a server secret); expires in 10 minutes; max 5 attempts.
6. **Send** via a reputable provider with SPF, DKIM and DMARC configured on the VoiceAp domain. Plain, short email, no links required (links get rewritten/blocked by some school mail filters). Include "If you didn't request this, ignore this email."
7. **Confirm** in constant time; on success create the membership, record `verified_via_email_id`, set `expires_at`.
8. **Audit:** log the event (not the code).

**Alternative to codes — magic links:** a one-click link is friendlier, but university mail scanners sometimes "click" links automatically, consuming them. Codes are more reliable; offer both later if needed.

## 5. People without an institutional email

You raised this exception directly. The plan:

| Situation | Solution |
|-----------|----------|
| UG student who can't access their student email | Manual review: request with student ID photo → moderator checks → image deleted. Limited to a small number per day to prevent abuse. |
| Former student / alumni | *Alumni* affiliation through a past verification, or later through an alumni association roster. |
| UG-adjacent people (vendors, residents of Legon, visiting students) | *Guest* affiliation via invite or admin approval, if the community allows guests. Guests are clearly badged and excluded from trend counts by default. |
| Communities with no shared email (church, association, town) | Invite codes, admin approval, vouching, roster upload. |
| Big institutions that partner officially | SSO. |

## 6. Multiple communities per user

- One VoiceAp account; many memberships (e.g. *UG — Student* and *Accra Tech Community — Member*).
- A **community switcher** at the top of the Home tab (like switching accounts, but it's one identity).
- Every post is published into **exactly one** community, chosen at compose time (defaults to the active community).
- Trends, For You and search are always per community.
- Profile shows affiliation badges only for communities the *viewer* also belongs to (privacy: a stranger in community A shouldn't learn which other communities you're in).

## 7. Abuse cases & defences

| Attack | Defence |
|--------|---------|
| Buying/borrowing a classmate's student email to make a second account | One email = one account; behavioural signals (same device, same IP, posting pattern); reports. |
| Sharing an account | Session/device visibility for the owner; unusual-login alerts. |
| Brute-forcing OTPs | Hashed codes, 5 attempts, short expiry, per-email and per-IP limits. |
| Email-bombing someone by requesting codes to their address | Per-email hourly limit; CAPTCHA-style friction (e.g. Cloudflare Turnstile) after repeated requests. |
| Lookalike domains | Exact domain match from an admin-controlled list. |
| A compromised staff email posting fake "official" announcements | Official/organisation badges are granted manually, not from email alone. |
| Graduated students staying "Student" forever | Yearly re-verification and expiry. |

## 8. Adding a new community (Phase 2+ process)

1. Someone applies: name, type, size, proposed verification methods, at least 2 proposed moderators.
2. VoiceAp staff review (is the institution real? are the domains really theirs? DNS / public website checks).
3. Community created in `pilot` status with configured verifiers, rules template, theme colours.
4. Moderators verified and trained (short moderator guide).
5. Status → `active`; appears in community discovery.
