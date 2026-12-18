# 02 — Product Requirements (PRD)

## 1. Vision

Give every real-world community its own "town square": a place where members discuss what matters *to them*, and where the community can see at a glance what everyone is talking about right now.

## 2. Target users (VoiceAp UG)

| Persona | Needs | Example |
|---------|-------|---------|
| **Ama, Level 200 student** | Know what's happening on campus; complain about hall water supply and see if others agree; follow SRC elections | Posts "Is anyone else in Volta Hall without water since morning? #VoltaHall" |
| **Kwame, SRC/JCR officer** | Reach students fast; gauge opinion; announce events | Posts the hall week schedule; watches replies |
| **Dr. Mensah, lecturer** | Occasionally share announcements; see what students care about | Rarely posts, mostly reads trends |
| **Club / association account** | Promote events, recruit members | GES Club, Debate Society, fellowships |
| **Esi, new fresher** | Find out how things work; feel part of the campus | Asks "Where do I register for courses?" |

## 3. MVP scope (Phase 1: "VoiceAp UG")

### 3.1 Must have

**Accounts & verification**
- Sign up with any email or phone + password, or "Continue with Google" (it makes onboarding easier).
- Verify UG membership by entering a `@st.ug.edu.gh` or `@ug.edu.gh` address and typing a 6-digit code sent to it.
- Affiliation badge set automatically from the domain: `st.ug.edu.gh` → *Student*, `ug.edu.gh` → *Staff*.
- Profile: display name, unique @handle, avatar, banner, bio, affiliation badge, optional programme/hall/year.
- Unverified users can **browse a limited preview** but cannot post, reply, like or see full threads.

**Posting ("voices")**
- Text up to 280 characters; up to 4 images; hashtags; @mentions; links with previews.
- Reply (threaded), revoice (repost), quote revoice, like, bookmark, share link.
- Delete own post. No editing in MVP (decide later; see open questions).

**Feeds**
- **For You**: ranked posts from the active community.
- **Following**: chronological posts from people you follow.
- Pull-to-refresh, infinite scroll, "N new voices" pill.

**Trends & Explore**
- **Trending in UG**: top 10–20 rising hashtags/phrases in the last few hours.
- Tap a trend → posts about it.
- Search: people, hashtags, posts (simple full-text).

**Notifications**
- In-app + push: likes, replies, mentions, revoices, new followers.

**Safety**
- Report post/user (reasons list); block; mute; mute words.
- Moderator queue (web) for VoiceAp staff and appointed UG moderators.
- Community rules shown at join time, must be accepted.
- Rate limits on posting, following and verification attempts.

**Platform**
- iOS and Android apps; a mobile-friendly web app.
- Light and dark mode.

### 3.2 Should have (Phase 1.5)
- Spaces: halls, colleges, departments, clubs (sub-feeds with their own trends).
- Polls.
- Verified organisation accounts (SRC, JCRs, official clubs) with a distinct badge.
- Pinned post on profile.
- Draft saving.

### 3.3 Later (Phase 2+)
- Multiple communities per user with a community switcher (the core model is built for this from day one; see [ADR-0003](adr/0003-multi-tenant-community-model.md)).
- Direct messages.
- Video, GIFs.
- Cross-community "public" posts visible on a VoiceAp-wide feed.
- Self-serve community creation with other verification methods (invite codes, vouching, admin approval, roster, SSO).
- Ads / promoted posts for campus vendors and events.
- Live audio rooms ("VoiceAp Live") — fits the brand.

### 3.4 Explicitly out of scope for MVP
- Anonymous posting (see [ADR-0010](adr/0010-pseudonymous-accountable-identity.md)).
- Monetisation features.
- Payments.

## 4. Key user stories (MVP)

| ID | As a… | I want to… | So that… | Acceptance criteria |
|----|-------|-----------|----------|---------------------|
| US-01 | new user | sign up and verify my UG student email | I can join VoiceAp UG | Code arrives within 60 s; code expires after 10 min; 5 wrong attempts locks for 15 min; on success I see "Welcome to VoiceAp UG" and a *Student* badge |
| US-02 | member | post a voice with a photo and hashtag | others on campus see it | Post appears at the top of my profile immediately and in followers' Following feed within seconds |
| US-03 | member | see what's trending in UG | I know what the campus is talking about | Trends list refreshes at least every 5 min; each trend shows post count and context |
| US-04 | member | reply to a voice | I can join the discussion | Reply appears in the thread; the author gets a notification |
| US-05 | member | report an abusive post | moderators can act | Report submitted in ≤3 taps; I'm told what happens next; post hidden from me immediately |
| US-06 | moderator | review reported posts in a queue | I can remove rule-breaking content quickly | Queue sorted by severity and report count; one-click remove/keep/suspend with reason |
| US-07 | graduated student | keep my account after my student email stops working | I don't lose my history | On failed yearly re-verification I become *Alumni* with read + limited posting rights (policy decision) |
| US-08 | member | share a voice to WhatsApp | friends see it and join | Shared link renders a preview card (author, short text, VoiceAp UG branding) and opens the app or web |

## 5. Non-functional requirements

| Category | Requirement |
|----------|-------------|
| Performance | Feed loads in < 1 s on a 3G/4G connection in Accra (p95 API latency < 300 ms server-side). Images compressed and served via CDN. |
| Data usage | Students pay for data: images compressed (WebP/AVIF), thumbnails first, "data saver" mode, no autoplay video. |
| Availability | 99.5% monthly in MVP (about 3.6 h downtime/month allowed). |
| Scalability | Handle 20,000 DAU on the initial architecture without redesign. |
| Security | OWASP ASVS Level 1 baseline; passwords hashed with Argon2id; all traffic over TLS. |
| Privacy | Compliant with Ghana Data Protection Act, 2012 (Act 843); data export & account deletion. |
| Accessibility | WCAG 2.1 AA for text contrast and touch targets; screen-reader labels; image alt text. |
| Device support | Android 8+ (most students use Android), iOS 15+, low-RAM devices. |

## 6. Success metrics (first semester)

| Metric | Target |
|--------|--------|
| Verified UG users | 5,000 |
| DAU / MAU ("stickiness") | ≥ 30% |
| Day-7 retention of new users | ≥ 35% |
| Share of DAU who post or reply in a day | ≥ 15% |
| Median time to action on high-severity reports | < 1 hour |
| Trends: share of DAU who tap a trend daily | ≥ 25% |

## 7. Open questions (decide before build)

1. **Can unverified people read anything?** Recommendation: a small public preview (single shared posts via link) but no browsing of feeds or trends. **Decided and built:** one voice at a time by link, if its author allows it (on by default for new voices, shown in Compose).
2. **What can alumni do?** Recommendation: keep account, *Alumni* badge, can read and reply, cannot appear in "Trending" counts.
3. **Post editing?** Recommendation: no edit in MVP; allow delete + repost. Add a 30-minute edit window with visible history later.
4. **Character limit?** 280 keeps the X feel; consider 500 for longer campus complaints.
5. **Real names?** Recommendation: display names are free text, but the platform knows the verified email (see [ADR-0010](adr/0010-pseudonymous-accountable-identity.md)).
6. **Can staff see students' posts?** Yes, everyone in the community sees the same feed. Make this clear in onboarding.
