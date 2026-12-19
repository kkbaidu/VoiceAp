# ADR-0024: Scan photos for nudity and violence, and ask a moderator to look

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Founder

## Context
New voices are checked by their words ([ADR-0016](0016-word-check-asks-a-moderator.md)), but nothing looked at photos. Judging a photo needs a trained model, which means an outside service.

## Decision
- With `PHOTO_SCAN=openai`, photos on voices, profile photos and banners are checked by **OpenAI's moderation service** a few seconds after they're used. It's free and covers nudity, violence and self-harm in pictures. It's off unless switched on.
- It gets a small copy of the photo and **nothing else**: no name, words or link. Location data is already gone.
- A match opens the case, or joins the open one, as **Found automatically**, naming the photo. **The voice stays up** and isn't promoted until a moderator decides, as with words. A self-harm match alerts moderators at once.
- New reason **"Violent or graphic"**, which people can also pick when they report.
- If the service is down, photos wait and are tried again, at most an hour apart. An answer we can't read counts as a failure, never as a clean photo.
- Photos in an open child safety case are never sent. OpenAI forbids sending suspected child abuse images, and passing them on can be a crime.

## Alternatives considered
- **Amazon Rekognition, Google SafeSearch, Azure:** similar, for about a dollar or so per 1,000 photos after any free allowance. `PhotoScanner` keeps a switch small.
- **Hide until checked, or hide on a match:** safer against nudity, but an outage would stop all photos, and news, art and sport would disappear by mistake. Blurring flagged photos until a moderator decides is a good middle way to consider.

## Consequences
- **This does not detect child abuse images.** That needs matching against known images (PhotoDNA), which Microsoft must approve. Until then, launching with photos means relying on reports.
- A flagged photo can be seen until a moderator decides.
- Turning it on also checks photos already in use.
- Photos go to a company outside Ghana: name OpenAI in the Privacy Policy before switching it on.
- The service's limits for our account are unknown until we use it. Follow-up: measure how many flagged photos are cleared.
