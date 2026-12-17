# 01 — Feasibility & Market Analysis

## 1. The idea in one paragraph

X (Twitter) decides what is "trending" for you mainly by **country or city**, using your IP address, device location and profile settings. That is too broad for a university: what 60,000+ people at Legon are discussing (a hall issue, an exam timetable clash, an SRC election, a lecturer strike, ECG power cuts on campus) never trends nationally, so it lives on in scattered WhatsApp groups and word of mouth. **VoiceAp** replaces "country" with **verified community**. Your feed and trends come from the people you share a real-world institution with, and you prove you belong (for example with your `@st.ug.edu.gh` email) before you can join.

## 2. Verdict

| Dimension | Rating | Summary |
|-----------|--------|---------|
| **Technical** | High feasibility | A Twitter-style app at campus scale is well understood. One developer can build an MVP; a single database server can handle all of UG. |
| **Verification model** | High feasibility (for UG) | Email-domain verification is proven: Facebook launched in 2004 with `.edu` emails; Blind uses work emails today. |
| **Market / adoption** | Medium, the main risk | You are competing with **WhatsApp habits**, not with X. Getting the first few thousand students to post is the hard part. |
| **Trust & safety** | Medium, the second main risk | Campus apps that allowed anonymity (Yik Yak 2014–2017) collapsed under bullying and threats. Moderation must be designed in from day one. |
| **Legal / institutional** | Medium | Ghana Data Protection Act, 2012 (Act 843) compliance; using "UG" and UG colours without endorsement could draw a complaint. Both are manageable. |
| **Business model** | Medium–low early on | Revenue at one campus is small. It becomes interesting with many communities. Plan to be cheap to run until then. |

**Overall: realistic and worth building**, provided you treat it as a **community-building and moderation problem with an app attached**, not as a software problem. The code is the easy 30%.

## 3. Why this can work

1. **Density beats size.** Social networks die when your friends aren't on them. A single campus gives you a dense, closed network where *everyone you see is someone you might meet tomorrow*. That is exactly how Facebook started (Harvard only, then other Ivies, then all colleges, then everyone).
2. **A real gap.** WhatsApp groups are private, siloed (one class, one hall), not searchable, and have no notion of "what is *the whole campus* talking about right now". X is public and national. Nothing sits in between for Ghanaian campuses.
3. **Verification is a feature.** "Everyone here is verified UG" means less spam, fewer bots, fewer outsiders stirring trouble, and more trust in what's trending.
4. **Natural expansion path.** UG → other Ghanaian universities (KNUST, UCC, UPSA, Ashesi, UEW…) → companies, churches, associations, towns. Every new community reuses the same software.

## 4. Why it might fail (and the mitigation)

| Risk | Why it matters | Mitigation |
|------|----------------|------------|
| **Cold start** | An empty feed kills an app in one session. | Launch hall-by-hall with ambassadors; seed content from clubs/SRC/JCRs; launch around a high-attention event (SRC elections, Hall Week, start of semester). See [11-go-to-market](11-go-to-market.md). |
| **WhatsApp gravity** | Students already discuss everything on WhatsApp. | Don't fight WhatsApp, **feed from it**: every post has a rich link preview designed to be shared into WhatsApp groups, which brings people back to VoiceAp. |
| **Toxicity / defamation** | Lecturers, students and staff can be named and attacked. Real legal and reputational risk. | Pseudonymous but **verified and accountable** accounts (no fully anonymous posting in MVP), fast report flow, community moderators, clear rules, rate limits. See [08-trust-safety](08-trust-safety.md). |
| **University pushback** | "VoiceAp UG" + UG colours may look like an official UG product. | Clear "independent, not affiliated with the University of Ghana" disclaimer; never use the UG crest/logo; approach the SRC and the university's relevant offices early for goodwill or partnership. |
| **Student email quirks** | Some students rarely check their UG email; alumni lose access. | Fast OTP flow with mail-delivery best practice (SPF/DKIM/DMARC); yearly re-verification; alumni status instead of deletion. |
| **Copycat-design risk** | "Exactly like X" in visuals can be rejected by app stores (Apple guideline 4.1 "Copycats") and invite trade-dress complaints. | Use the familiar *interaction patterns* (feed, compose button, tab bar, reply threads) with VoiceAp's own logo, icons, colours and vocabulary. See [09-design-system](09-design-system.md). |
| **Money** | Hosting is cheap but not free; one campus won't pay much. | Keep the architecture simple (one server + managed DB) so it costs tens of dollars a month at UG scale. |

## 5. Competitive landscape

| Product | Model | Relevance to VoiceAp |
|---------|-------|---------------------|
| **X (Twitter)** | Public, global, country-level trends | The UX reference. Too broad and noisy for campus issues. |
| **WhatsApp groups / Communities / Channels** | Private chats, one group at a time | The real competitor for attention. No cross-campus discovery or trends. |
| **Telegram channels/groups** | Same as above, bigger groups | Same. |
| **Facebook Groups** | Group-based, declining among Gen-Z | Some campus groups exist; not verified; low engagement with young users. |
| **Threads, Bluesky** | X alternatives | Global/public; no institutional verification. |
| **Yik Yak / Sidechat** (US) | Anonymous, campus/location-based | Proves campus demand. Also proves anonymity → harassment → backlash. Sidechat used school-email verification. |
| **Fizz** (US) | Anonymous campus app, `.edu` verified | Closest analogue. Grew fast at US colleges; shows the model works with strong moderation. |
| **Blind** | Verified work-email communities | Proves the *email-domain-as-community* model works for companies. |
| **Nextdoor** | Address-verified neighbourhoods | Proves the *verified local community* model works outside schools. |
| **Discord / Slack** | Server/workspace chat | Chat, not public discussion with trends. |

**VoiceAp's position:** *Twitter-style public discussion, scoped to a verified community, with per-community trends.* Nobody serves this in Ghana/West Africa today as far as I'm aware — **validate this with a quick search of the app stores and by asking around campus before you build.**

## 6. Market size (UG first)

These are planning assumptions; replace them with real numbers when you have them.

- UG enrolment: roughly **60,000–70,000** students plus several thousand staff (check the latest official figure).
- Realistic adoption targets:
  - Pilot (one or two halls): 500 verified users.
  - End of first semester: 5,000 verified (≈7–8% of students).
  - End of first year: 15,000 verified, 5,000 DAU.
- Ghanaian tertiary students overall: hundreds of thousands across public and private universities. This is the expansion market.
- Beyond universities: companies (work email), churches and associations (invite/roster), estates and towns (admin approval).

## 7. Technical feasibility in numbers

Even the optimistic UG case is **small** in infrastructure terms:

| Metric (optimistic year 1) | Value |
|-----------------------------|-------|
| Verified users | 15,000 |
| Daily active users | 5,000 |
| Posts per day | ~10,000 |
| Likes/reposts per day | ~100,000 |
| Peak requests per second | ~100–300 |
| Database size after 1 year (excluding media) | a few GB |

A single well-configured PostgreSQL server handles this comfortably. **You do not need microservices, Kafka, Cassandra or Kubernetes**, and building them would slow you down. See [ADR-0002](adr/0002-modular-monolith.md).

## 8. What you need to get to market

| Area | Needed | Doc |
|------|--------|-----|
| Product definition | MVP scope, user stories | [02](02-product-requirements.md) |
| Engineering | Architecture, data model, API, ADRs | [03](03-system-architecture.md), [04](04-data-model.md), [05](05-api-spec.md), [ADRs](adr/README.md) |
| Core differentiators | Verification, per-community trends | [06](06-community-verification.md), [07](07-feeds-and-trending.md) |
| Safety & legal | Community rules, moderation, privacy policy, terms, Data Protection Commission registration | [08](08-trust-safety.md), [10](10-security-privacy.md) |
| Brand & design | Name check, logo, design system | [09](09-design-system.md) |
| Business | Launch plan, metrics, monetisation | [11](11-go-to-market.md) |
| Company admin | Business registration in Ghana (Office of the Registrar of Companies), Apple & Google developer accounts, domain name, trademark search for "VoiceAp" | [12](12-roadmap.md) |

## 9. On the name "VoiceAp"

**Strengths:** short, meaningful ("voice up"), distinct from existing "VoiceApp" products, and it works as a platform name with community suffixes (VoiceAp UG, VoiceAp KNUST, VoiceAp Ashesi).

**Watch out for:**
- People will mistype it as "VoiceApp". Buy the misspelt domains too if affordable, and make app-store search terms include "voice app".
- Check the **Ghana trademark register** and app stores before printing anything.
- Spoken aloud, "VoiceAp" is ambiguous. Reinforce the "up" reading in the logo (e.g. an upward mark) and tagline ("Voice up.").
