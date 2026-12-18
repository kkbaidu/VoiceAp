# ADR-0018: The strike ladder suggests the next step; moderators decide

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
docs/08 §1.2 says penalties should grow when someone keeps breaking rules. Moderators could see a person's strikes but had to work out the next step, so two people could be treated differently for the same thing.

## Decision
- The case screen suggests a step from the person's active strikes (warnings and suspensions from the last 6 months that weren't overturned):

  | Active strikes | Suggested step |
  |---|---|
  | 0 | Warn |
  | 1 | Suspend for 24 hours |
  | 2 | Suspend for 3 days |
  | 3 | Suspend for 7 days |
  | 4 or more | Ban |

- **The moderator always decides.** Nothing is applied automatically. Choosing a different penalty, milder or harsher, needs a private note saying why. Clearing a case never does, and neither does removing a first bad voice without a strike.
- **Only strikes from before the voice was posted count.** Otherwise several old voices reported together would take someone from a first warning to a ban with no chance to change.
- A rule can mean **a ban at once** (`community_rules.ban_at_once`). For UG that's rule 5, child sexual content.
- **No step is suggested** when the case may involve self-harm, or for someone already banned.
- Each decision records what was suggested, so we can see how often moderators choose something else.

## Alternatives considered
- **Apply the penalty automatically:** consistent, but docs/08 says automated systems don't ban people on their own, and context matters.
- **Show strikes only (as before):** simple, but leaves consistency to memory.
- **Weigh strikes by rule:** more precise, harder to explain to a student who asks "why 3 days?".

## Consequences
- Positive: like cases get like penalties; departures are explained, which also helps whoever reviews an appeal.
- Negative / trade-offs: a first threat of violence is still suggested as a warning, because rule 2 covers insults and threats alike. Moderators should go straight to a suspension or ban for a real threat and say why.
- Follow-ups: review departures monthly and adjust the steps; consider a separate rule for threats.
