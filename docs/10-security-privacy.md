# 10 — Security & Privacy

## 1. What we protect
| Asset | Why it matters |
|-------|----------------|
| Institutional email ↔ account link | Reveals real identity behind a handle; the most sensitive data we hold |
| Passwords, sessions, tokens | Account takeover |
| Posts, DMs (later), drafts | Private community content must not leak outside the community |
| Moderation records & reports | Reporter identity must stay confidential |
| Verification evidence (ID photos) | Highly sensitive; delete quickly |

## 2. Threat model (STRIDE summary)

| Threat | Example | Controls |
|--------|---------|----------|
| **S**poofing | Fake UG membership; stolen account | Email OTP verification, Argon2id passwords, optional 2FA (TOTP), login alerts, session list |
| **T**ampering | Changing another user's post via API bug | Authorisation checks in every handler; ownership checks; integration tests for access rules |
| **R**epudiation | Moderator denies removing a post | Append-only audit log |
| **I**nformation disclosure | Non-members reading UG posts; leaking which email a handle uses | Community-scoped queries + Postgres Row-Level Security; never expose emails in API; return 404 rather than 403 for hidden content |
| **D**enial of service | Spam bots, OTP email bombing | Cloudflare WAF/rate limiting, per-user/IP limits, Turnstile on sensitive forms |
| **E**levation of privilege | Member gains moderator powers | Role checks server-side only; admin actions need re-authentication; least privilege for staff |

## 3. Controls checklist (MVP)

**Application**
- [ ] OWASP ASVS Level 1 baseline; OWASP Top 10 reviewed
- [ ] Input validation with schemas (e.g. Zod) on every endpoint
- [ ] Parameterised queries only (ORM), no string-built SQL
- [ ] Output encoding; strict Content-Security-Policy on web
- [x] CSRF protection for cookie-based web sessions (`SameSite=Strict` plus a required header; the moderator page is the only one)
- [x] Upload checks: type sniffing, size limit, strip EXIF/GPS metadata from images (protects people's locations!)
- [x] Link previews can't reach private networks: public addresses only, checked when connecting and after every redirect; standard ports, 8 s, size limits after unpacking. Pictures are copied and re-encoded, so seeing a voice never contacts the linked site
- [x] Shared voices: only with the author's say, through an unguessable link; pages allow no scripts, stay out of search engines and aren't cached, so switching off works at once
- [x] Password reset: emailed code, hashed, 10 min, 5 guesses; the answer never reveals whether an address has an account; resetting signs out every device
- [x] Limit on wrong passwords: 10 per account from one network in 15 minutes, 50 per account from anywhere in an hour, 300 from one network in 15 minutes (high, because campus Wi-Fi can look like one address). Resetting the password clears an account's count. Made-up addresses get the same answers in the same time
- [ ] `TRUSTED_PROXIES` set to the hosting provider's and Cloudflare's addresses in production, and checked: without it everyone shares one network limit
- [ ] Short-lived access tokens (15 min), rotating refresh tokens with reuse detection

**Infrastructure**
- [ ] TLS everywhere; HSTS
- [ ] Secrets in the hosting provider's secret store, never in git
- [ ] Database not publicly reachable; encrypted at rest; daily backups + point-in-time recovery; **restore tested**
- [ ] Separate staging and production credentials
- [ ] Dependency scanning (Dependabot/Renovate) and `npm audit` in CI
- [ ] 2FA on all admin accounts (GitHub, cloud, email provider, app stores, domain registrar)

**Process**
- [ ] Incident response plan (who does what, how users and the Data Protection Commission are notified)
- [ ] Security contact (`security@` address) and a simple responsible-disclosure page
- [ ] Penetration test or peer security review before public launch

## 4. Privacy (Ghana Data Protection Act, 2012 — Act 843)

Act 843 sets out data-protection principles (accountability, lawful processing, specified purpose, minimality, quality, openness, security safeguards, data-subject participation) and requires data controllers to **register with the Data Protection Commission (DPC)**.

| Requirement | How VoiceAp meets it |
|-------------|---------------------|
| Registration | Register VoiceAp (the company) with the DPC before launch; renew as required |
| Lawful basis & purpose | Consent at sign-up + contract (providing the service); purposes listed in the Privacy Policy |
| Minimality | Only collect what's needed: no IP-based location profiling, no contacts upload in MVP, optional profile fields |
| Openness | Clear, short Privacy Policy; just-in-time explanations ("We use your UG email only to confirm you're at UG; other users can't see it") |
| Security | Controls above |
| Data-subject rights | In-app correction, deletion and download (all built). The download leaves out who reported you, who moderated, other people's words and photos moderators took down; contact for requests. Say in the Privacy Policy that a ban outlives the account as a keyed hash of the UG email |
| Cross-border transfer | If servers are outside Ghana, document the safeguards (provider DPAs, encryption) and disclose in the policy |
| Push notifications | Text goes through Expo, Apple and Google (outside Ghana): name them in the Privacy Policy. People can leave voice text out of notifications; moderator notices never say what they are about; off by default on the server |
| Email | Goes through Resend (outside Ghana), which keeps addresses and contents for 30 days: name it in the Privacy Policy |
| Photo storage | A private bucket with a storage company (R2 or S3), possibly outside Ghana: name it in the Privacy Policy. Versioning stays off, so erased photos are really gone |
| Photo scanning | If switched on, photos (nothing else) go to OpenAI, outside Ghana, to be checked for nudity and violence: name it in the Privacy Policy first |
| Retention | See retention table in [04-data-model](04-data-model.md#7-data-retention) |
| Children | Age gate; see [08-trust-safety](08-trust-safety.md) |

**Privacy promises worth making publicly (they're also good marketing):**
- We never show your institutional email to other users.
- We never sell your personal data.
- We don't track your location.
- You can download or delete your data at any time.

> Have the Privacy Policy and Terms reviewed by a Ghanaian lawyer. Templates from other apps don't cover Act 843 properly.
