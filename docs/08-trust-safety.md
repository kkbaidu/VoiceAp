# 08 — Trust, Safety & Moderation

> On a campus app, **one viral post about a named student or lecturer can end the project.** Yik Yak's first run (2014–2017) is the cautionary tale: anonymity + location feeds led to bullying and threats, schools blocked it, and it shut down. Safety is a launch requirement, not a later feature.

## 1. Policy foundations

### 1.1 VoiceAp UG Community Rules (draft, shown and accepted at join)
1. **Be real.** One person, one account. Don't impersonate people, offices or organisations.
2. **Debate ideas, don't attack people.** No harassment, bullying, threats or hate based on ethnicity, religion, gender, disability, origin or other identity.
3. **Respect privacy.** No posting others' phone numbers, addresses, private chats, intimate images or photos of people in private situations without consent.
4. **Accusations need care.** You can raise issues about offices and public roles (e.g. SRC, administration). Don't post unproven accusations of crimes or misconduct against named individuals; use the proper university or legal channels. Moderators may limit such posts.
5. **No sexual content involving minors — ever.** Zero tolerance; reported to authorities.
6. **No exam leaks, cheating services or academic fraud.**
7. **No spam, scams or misleading "official" announcements.**
8. **No incitement to violence or illegal activity.**
9. **Keep it legal.** Follow Ghanaian law.

### 1.2 Enforcement ladder
| Level | Action | Typical trigger |
|-------|--------|-----------------|
| 0 | Label / reduce reach | Borderline, misleading, unverified claim |
| 1 | Remove post + notice | Clear rule violation |
| 2 | Warning (strike 1) | First violation of a serious rule |
| 3 | 24 h – 7 day posting suspension | Repeated or serious violations |
| 4 | Community ban | Persistent abuse, threats, doxxing |
| 5 | Platform ban + report to authorities | CSAM, credible threats of violence |

Strikes expire after 6 months. Every action tells the user **which rule**, **what was affected**, and **how to appeal**.

## 2. Moderation system

```mermaid
flowchart TB
    subgraph Inputs
      R[User reports]
      A[Automatic signals<br/>text & image classifiers,<br/>keyword lists, spam heuristics]
      T[Trend safety checks]
    end
    R & A & T --> C[Case created / merged<br/>one case per target]
    C --> S{Severity}
    S -- "5: CSAM, credible threat, self-harm" --> P[Immediate auto-hide<br/>+ page on-call platform admin]
    S -- "3–4: harassment, doxxing, hate" --> Q1[Priority queue<br/>target: < 1 h]
    S -- "1–2: spam, mild, misinformation" --> Q2[Standard queue<br/>target: < 24 h]
    P & Q1 & Q2 --> M[Moderator decision]
    M --> X[Action + user notice + audit log]
    X --> AP{Appeal?}
    AP -- yes --> RV[Reviewed by a different moderator]
```

### 2.1 Who moderates
- **Platform admins** (VoiceAp team): all communities; severity-5 cases; appeals; policy.
- **Community moderators** (trusted UG students/staff, e.g. 1 per hall + a few at large): their community only. Trained, sign a moderator agreement, and their actions are audit-logged.
- Moderator tooling shows the author's history in the community, prior strikes, report count and similar posts.

### 2.2 Automatic signals
- **Text classifier** (toxicity, threats, sexual content, self-harm) via a hosted moderation API or an LLM-based classifier, plus custom keyword lists in English, Twi, Ga, Ewe and Pidgin built with student moderators.
- **Image scanning** for nudity/violence; **hash-matching for known CSAM** (e.g. Microsoft PhotoDNA or similar services available to platforms; apply early).
- **Spam heuristics:** new account + links + many posts quickly; identical text across accounts.
- **Rate limits:** e.g. new members max 20 posts/day in their first week; max 50 follows/hour.

Automated systems **label or hide pending review**; they don't ban people on their own.

### 2.3 User tools
Block, mute, mute words, restrict replies on your post (everyone / people you follow / mentioned only), hide replies on your post, report (3 taps), "Why am I seeing this?".

### 2.4 Self-harm & crisis
If a post signals self-harm risk: show the poster supportive resources (UG Counselling and Placement Centre and national helplines — **verify current numbers before launch**), alert a trained moderator, never trend the post.

## 2.5 As built (MVP, Dec 2026)
- **User tools:** report (voice or person, 13 reasons), block (both ways, removes follows, stops notifications), mute (forever or 1/7/30 days), muted words (whole words, any case, hashtags too). Restrict/hide replies and "Why am I seeing this?" are not built yet.
- **Cases:** one open case per voice or person; severity from the reason; a severity-5 report hides the voice at once ([ADR-0015](adr/0015-auto-hide-on-severe-reports.md)).
- **Moderator queue** is in the app (Settings → Moderation queue) and on the web at `/moderate` ([ADR-0019](adr/0019-web-page-for-moderators.md)), only for moderators, with the same rules in both. Both ask for an emailed code first: the web page at sign-in ([ADR-0020](adr/0020-email-code-for-moderator-web-sign-in.md)), the app once on each phone ([ADR-0022](adr/0022-confirm-phones-for-moderator-tools.md)). Moderators can't change their own verified UG email, because codes go there. Decisions: clear, remove, warn, suspend (24 h / 3 days / 7 days), ban. Each needs a rule; the author gets a notice with the rule and an optional message; moderators and reporters stay anonymous; every decision is in `audit_log`.
- **Profile photos:** on a report about an account, moderators see the profile photo and banner and can take down either, alone or with a warning, suspension or ban. A removal alone is not a strike. They can only remove photos they have seen (not one added since), and only from members of their community. The photo is kept privately, for moderators only, until the 30-day appeal window closes and any appeal is decided, then deleted for good. A successful appeal puts it back unless the person has added a new one.
- **Rate limits:** new members 20 voices a day in their first week (300 after), 50 follows an hour, 20 reports an hour.
- **Making moderators:** `pnpm mod:role <handle> moderator` (audit-logged).
- **Appeals:** every notice has an Appeal button for 30 days. One appeal per decision. A different moderator reviews it (never the one who decided, never your own); moderators see the appeal in Settings → Moderation queue → Appeals. Overturning restores the voice or profile photo and cancels the strike, suspension or ban; the record stays, marked overturned. The person gets a notice with the result. Platform-admin review of severity-5 appeals is not separate yet.
- **Deleting an account is not a way around moderation:** a ban or running suspension comes back when the same UG email is verified again, erasing waits for open reports and appeals, and reports the person sent stay without their name.
- **Automatic check of new voices** ([ADR-0016](adr/0016-word-check-asks-a-moderator.md)): built-in English and some Pidgin phrases for threats, hate, harassment, self-harm, sexual content, exam leaks and scams, plus the same text posted again and again. A match opens a case marked "Found automatically"; the voice stays up but isn't promoted (For You, trends) until a moderator decides. Moderators add local words in Settings → Moderation queue → Words to watch (audit-logged, up to 500).
- **Photo scan** ([ADR-0024](adr/0024-scan-photos-ask-a-moderator.md)): when switched on, photos are checked for nudity, violence and self-harm, and a match asks moderators to look in the same way. It doesn't detect child abuse images.
- **Self-harm:** someone whose voice suggests they're at risk sees a support screen right after posting, and the case goes to the top of the queue.
- **Alerts:** when a case reaches severity 5, every moderator except the person it's about (and the reporter) gets a notification and a push that doesn't say what it's about ([ADR-0017](adr/0017-alert-moderators-to-urgent-cases.md)). If nobody decides within an hour, they're reminded, then every three hours, five times at most. Cases show which other moderators have them open. Each community needs at least two moderators.
- **Strike ladder** ([ADR-0018](adr/0018-strike-ladder-suggests-moderators-decide.md)): each case suggests a step from the person's active strikes (warn, 24 h, 3 days, 7 days, ban). The moderator decides, and a different penalty needs a private reason. Rule 5 suggests a ban at once.
- **Not built yet, needed before the pilot:** Twi, Ga and Ewe words (student moderators must supply them), checked support numbers (the app shows only 112, not yet verified; add UG Counselling and a helpline in `apps/mobile/src/components/Support.tsx`), and matching against known child abuse images (PhotoDNA: apply early).

## 3. Legal considerations (Ghana) — get a lawyer to confirm

> This is orientation, not legal advice. Book a session with a Ghanaian lawyer (some university law clinics help student founders) before public launch.

| Area | What to look at |
|------|-----------------|
| Data protection | **Data Protection Act, 2012 (Act 843)**: register with the **Data Protection Commission** as a data controller; lawful basis; data-subject rights; security; cross-border transfers (your servers may be abroad). See [10-security-privacy](10-security-privacy.md). |
| Cyber law | **Cybersecurity Act, 2020 (Act 1038)** and the **Electronic Transactions Act, 2008 (Act 772)**: obligations for online services, handling of illegal content and lawful requests from authorities. |
| Defamation | Criminal libel was repealed in Ghana in 2001, but **civil defamation** remains. A platform hosting defamatory posts can be drawn into disputes; fast notice-and-takedown helps. |
| Misinformation | Ghana has laws against publishing false news that may cause fear/panic; have a clear process for law-enforcement requests and keep them logged. |
| Minors | Most students are 18+, but some first-years may be 16–17. Processing children's data needs extra care (e.g. parental consent) under data-protection law. Decide the minimum age with your lawyer (18+ is simplest), state it in the Terms and ask for date of birth at sign-up. |
| Branding | Don't use the UG crest or name in a way that suggests official endorsement without permission. |
| Terms & policies | Terms of Service, Privacy Policy, Community Rules, Moderator Guidelines, Law-Enforcement Request Policy, Copyright/takedown process. |

## 4. Transparency
- Publish a simple **transparency report** each semester: number of reports, actions by type, appeals overturned, government/law-enforcement requests.
- Build a relationship with the **SRC** and the **Dean of Students' office** so there's a known channel for urgent issues (e.g. a threat against a hall).

## 5. Launch checklist (safety)
- [ ] Rules written and reviewed by a few students and a lawyer
- [ ] Report flow, moderator console, audit log live
- [ ] At least 6 trained moderators covering mornings, evenings and nights for the pilot
- [ ] Text + image classifiers wired in; keyword lists in local languages
- [ ] Rate limits on
- [ ] Self-harm resources verified
- [ ] Escalation contacts (on-call admin, UG Dean of Students, police cybercrime unit contact) documented
- [ ] Trend safety rules (no names without approval) enabled
