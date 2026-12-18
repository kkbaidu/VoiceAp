# ADR-0017: Alert every moderator when a case becomes urgent

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
A voice that suggests self-harm, or a reported threat, waited until a moderator happened to open the queue. We have volunteers, not an on-call rota, and alerts can be misused: anyone can report, and anyone can post worrying words.

## Decision
- When a case reaches **severity 5**, every active moderator and admin of the community gets a notification and a push, except the person the case is about and the member whose report made it urgent.
- **Once per case** for each moderator, however many people report it. Lesser cases don't alert; they wait in the queue.
- The push says only "Urgent UG case". The reason shows inside the app. Nobody's name or words reach a lock screen.
- The alert disappears for everyone when the case is decided, and for anyone who stops being a moderator.
- While an earlier alert is unread, a moderator's phone buzzes at most once in each 10-minute slot. Every alert still shows in the app.
- Moderators can't switch these off in the app.
- **Reminders:** if nobody decides within an hour of the case becoming urgent, everyone except the person it's about is alerted again ("Overdue UG case"), then every three hours, five times at most. No reminder goes out while a moderator has the case open.
- **Who's looking:** moderators see which other moderators have a case open now (seen in the last 3 minutes; the app refreshes every minute). It's a courtesy, not a lock: anyone can still decide. The person the case is about never sees it, even if they're a moderator.

## Alternatives considered
- **An on-call rota:** one clear person responsible, but needs more moderators than a pilot has.
- **Alert for every case:** people would soon ignore them.
- **Email or SMS too:** reaches people without the app open, but SMS costs money. Worth adding if pushes are missed.

## Consequences
- Positive: urgent cases are seen in minutes if any moderator has their phone.
- Negative / trade-offs: several moderators may still look at once; the first decision wins and the others are told it's resolved. If the only moderator is the person it's about, nobody is alerted, so a community needs at least two.
- Follow-ups: tell the platform team when reminders run out; measure how long urgent cases take to decide.
