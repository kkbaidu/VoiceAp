# ADR-0020: Email a code when moderators sign in on the web

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
On the web page for moderators ([ADR-0019](0019-web-page-for-moderators.md)), a password was enough to see reports and ban people. Passwords get reused, guessed and typed on shared computers.

## Decision
- After the password, the page asks for a **6-digit code sent to the moderator's verified community email**, not their sign-in email, because whoever reads the sign-in email can already reset the password.
- A code works once, for 10 minutes, with 5 tries. Any of the person's codes still running works, so a late email isn't useless. We keep only a keyed hash.
- **At most 5 unused codes an hour and 10 a day** for each account, so a thief with the password gets few guesses.
- **Trusted computers:** a moderator can skip the code on a computer for 30 days. It's off by default, the password is still needed, and "Forget this computer" ends it.
- **Resetting the password** forgets every trusted computer and clears waiting codes, so a thief can't keep the owner out by using up the limit.
- The email says what to do if it wasn't them: someone knows their password, so choose a new one.

## Alternatives considered
- **Authenticator app or passkeys:** stronger, but more to set up and recover. A good next step for admins.
- **SMS:** costs money for each message, and numbers can be hijacked by SIM swap.

## Consequences
- Positive: a stolen password no longer opens the web page.
- Negative / trade-offs: signing in depends on UG email arriving. Moderators without a verified community email can't use the page.
- **Still open: the app.** Its sign-in takes only a password, and moderators can do the same work there. Until the app asks for a code too, a stolen password still gives someone moderator powers.
- Follow-ups: ask for the same code before moderator tools open on a new phone.
