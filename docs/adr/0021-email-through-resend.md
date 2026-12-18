# ADR-0021: Send email through Resend

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
Verifying a UG email, resetting a password and signing in as a web moderator all wait on an emailed code. Until now email only went to a local test mailbox.

## Decision
- Send through **Resend's https API** (`apps/api/src/lib/resend.ts`). Many hosts block the ports SMTP needs.
- Busy or unreachable: up to three tries with the same idempotency key, so nobody gets the same email twice. A wrong key, an unverified domain or a used-up quota isn't retried.
- If a code someone is waiting for can't be sent, they're told at once and it doesn't count towards their limit.
- **Off unless switched on:** `MAIL_PROVIDER=smtp` (the local mailbox) stays the default, even with a key present. Test accounts use made-up UG addresses that may belong to real people, and Resend pauses accounts whose bounces pass 4%.
- `pnpm mail:test <address>` sends one real email to check the key, the domain and delivery.

## Alternatives considered
- **Amazon SES:** cheaper at volume, more to set up. The `Mailer` interface keeps a switch small.
- **Resend over SMTP:** no new code, but blocked by many hosts and gives poorer error messages.

## Consequences
- **The free plan sends 100 emails a day and 3,000 a month** (checked December 2026), and stops at the limit. Each sign-up needs at least one, so launch day needs a paid plan.
- Resend keeps each email, including its code, for 30 days. Codes stop working after 10 minutes. Name Resend in the Privacy Policy: it handles people's email addresses outside Ghana.
- Needs a domain we own, with Resend's DNS records plus DMARC. Use a subdomain such as `mail.` and leave open and click tracking off.
- Follow-ups: learn about bounces from Resend's webhooks; warn us when the quota is nearly used.
