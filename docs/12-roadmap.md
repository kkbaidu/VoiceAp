# 12 — Roadmap & Delivery Plan

## 1. Phases

| Phase | Duration (estimate) | Outcome |
|-------|---------------------|---------|
| **0. Validate** | 2–4 weeks | 30+ student interviews; Figma prototype tested with 10 students; waitlist with 500+ UG sign-ups; UG email deliverability confirmed |
| **1. Build MVP** | 10–14 weeks (1–2 developers) | Features in [PRD §3.1](02-product-requirements.md#31-must-have) on iOS, Android, web + moderation console |
| **2. Pilot** | 3–4 weeks | 1–2 halls, closed beta → fix, tune trends & safety |
| **3. Campus launch** | Start of a semester | Public on app stores; ambassadors live |
| **4. Phase 1.5 features** | 2–3 months after launch | Spaces (halls, departments), polls, org badges, realtime |
| **5. Multi-community** | ~6–9 months after launch | Community switcher, invite/approval/vouch verifiers, second university |
| **6. Monetise & scale** | Year 2 | Promoted voices, B2B community plans, DMs, video |

## 2. MVP build plan (sprints of 2 weeks)

```mermaid
gantt
    title VoiceAp UG MVP (indicative)
    dateFormat  YYYY-MM-DD
    axisFormat  %d %b
    section Foundations
    Repo, CI, environments, design system in code   :s1, 2027-01-11, 14d
    section Core
    Auth, profiles, email-domain verification         :s2, after s1, 14d
    Posts, media upload, threads, likes, revoices     :s3, after s2, 14d
    Timelines (Following, For You), follows           :s4, after s3, 14d
    section Differentiators
    Trends pipeline, Explore, search                  :s5, after s4, 14d
    Notifications, push, reports, moderation console  :s6, after s5, 14d
    section Launch prep
    Hardening, load test, security review, store submission :s7, after s6, 14d
    Pilot in 1–2 halls                                :s8, after s7, 21d
```

## 3. Team

| Role | MVP | Notes |
|------|-----|-------|
| Founder / product | You | Interviews, priorities, community, partnerships |
| Full-stack engineer(s) | 1–2 | TypeScript across mobile, web, backend |
| Designer | Part-time / freelance | Logo, design system, key screens |
| Community & moderation lead | 1 + volunteer moderators | Critical from the pilot onward |
| Legal | Ad-hoc | Terms, privacy policy, DPC registration |

Good co-founder profile: a strong engineer from Computer Science or a designer/marketer with campus influence.

## 4. Budget (first year, rough)

| Item | Cost (USD, approx.) |
|------|---------------------|
| Hosting, DB, Redis, storage, CDN | $50–150 / month → ~$600–1,800 / year |
| Email delivery | ~$0–20 / month at this volume |
| Apple Developer Program | $99 / year |
| Google Play developer account | $25 one-time |
| Domain names | $20–60 / year |
| Sentry/PostHog | Free tiers initially |
| Business registration (Ghana) | Check current ORC fees |
| DPC registration | Check current fees |
| Legal review | Varies; try law clinics / startup programmes |
| Design (logo, system) | $0–1,000 depending on who does it |
| Merch & launch posters | $200–800 |

Cloud startup credits can cover most hosting for year one.

## 5. Pre-launch checklist

**Business**
- [ ] Trademark search + application for "VoiceAp" (Ghana; consider other markets later)
- [ ] Register business entity
- [ ] Domains (voiceap.app / voiceap.com / voiceap.com.gh — check availability), social handles
- [ ] Apple & Google developer accounts under the company
- [ ] DPC registration

**Product & engineering**
- [ ] MVP features complete and tested on low-end Android phones
- [ ] Load test: 1,000 concurrent users, 50 posts/s
- [ ] Backups restored successfully once
- [ ] Monitoring, alerts, on-call rota
- [ ] App Store / Play Store listings, screenshots, privacy labels / data-safety form

**Community & safety**
- [ ] Rules, Terms, Privacy Policy published
- [ ] Moderators trained; escalation contacts set
- [ ] Ambassadors onboarded; seed accounts ready
- [ ] SRC / Dean of Students informed

## 6. Immediate next steps (this month)
1. **Talk to 30 UG students** (different halls, levels, some staff) using the [interview guide](research/interview-guide.md): how do they hear about campus issues today? Would they use this? What would make them post?
2. **Confirm UG email domains** and test OTP delivery to several real addresses.
3. **Trademark & domain check** for "VoiceAp".
4. **Figma prototype** of onboarding + home + trends; test it.
5. **Decide build route:** custom stack (this doc) vs. faster Supabase-based start ([03 §10](03-system-architecture.md#10-technology-summary)).
6. Set up the monorepo and start Sprint 1.
