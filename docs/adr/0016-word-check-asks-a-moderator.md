# ADR-0016: Check new voices by their words, and only ask a moderator to look

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
Until now a harmful voice reached moderators only if someone reported it. docs/08 §2.2 asks for automatic signals. Word lists are cheap and private but can't tell a threat from a joke or a quote, and students say "I'll kill you" to friends every day. Sending every voice to an outside AI service would judge context better, but it shares students' words with a third party, costs money and needs a privacy decision we haven't made.

## Decision
- Each new voice (its text and photo descriptions) is compared with a built-in list of phrases and with a list each community's moderators keep in the app ("Words to watch"). It runs on our own server; nothing is sent out.
- Text is compared without capitals, accents, punctuation, spaced-out letters or number-for-letter swaps. Twi, Ga and Ewe letters match the Latin letters many people type instead.
- A match opens the voice's case, or joins the open one, marked **Found automatically** and not counted as a report. **The voice stays up.** Nobody is warned, limited or banned by the check, and the author isn't told, except as below.
- While the case is open the voice isn't promoted: it's left out of other people's For You and doesn't count towards trends. It still shows in Latest, Following and the profile.
- Signs of self-harm go to the top of the queue, and the app offers the author help straight after posting. Moderators are reminded that the person needs help, not a penalty.
- A threat found by words ranks 4, below a threat a person reported (5, which hides the voice, [ADR-0015](0015-auto-hide-on-severe-reports.md)).
- The same longer text counts as spam only when people repeat themselves. Many people posting the same words once each is a campaign.

## Alternatives considered
- **Hide on a match:** stops a real threat sooner, but would silence jokes, quotes, news and people asking for help, and anyone could learn which words to avoid.
- **An outside moderation service or AI model:** better at context and worth adding later, once there is a privacy policy for it. It can open cases through the same path.

## Consequences
- Positive: moderators hear about problems nobody reports; no new service, cost or data sharing.
- Negative / trade-offs: it misses anything phrased in a new way and flags some harmless voices. Photos aren't looked at. A real threat stays visible in Latest until a moderator or a report acts, so the queue must be watched.
- Follow-ups: fill the local-language list with student moderators; measure how many flagged voices are cleared, and drop phrases that are mostly wrong; image scanning and CSAM hash-matching.
