# 09 — Design System (VoiceAp UG)

## 1. "Like X" — what to copy and what not to

You want VoiceAp to feel like X. That's sensible: people already know how to use it. But there's a line:

| ✅ Use (familiar, generic patterns) | ❌ Avoid (X's protected identity) |
|------------------------------------|----------------------------------|
| A single scrolling feed of short posts | X's logo, the bird, or anything resembling them |
| Avatar left, name + handle + time on top, action row below | X's exact icon set and illustrations |
| Floating compose button, bottom tab bar on mobile | Copying screens pixel-for-pixel |
| Three-column web layout (nav / feed / trends) | Words like "tweet", "retweet", "X Premium" |
| Threads, quote posts, trends list, "Show more replies" | The black-and-white X colour scheme as your brand |

Apple's App Store guideline 4.1 ("Copycats") rejects apps that imitate another app's look too closely, and a strong resemblance invites trade-dress complaints. VoiceAp's own vocabulary (**Voice, Revoice, Voice up**), its colours, its logo and the **community switcher** will make it feel familiar without being a copy.

## 2. Brand

- **Name:** VoiceAp. Community editions: **VoiceAp UG**, later VoiceAp KNUST, etc.
- **Tagline ideas:** "Voice up." · "What's Legon saying?" · "Your campus, out loud."
- **Logo direction:** a speech bubble whose tail or inner mark forms an **upward arrow/chevron** (voice + up). Works as a single-colour icon on navy and on white. Get a designer to draw it; register it with the trademark.
- **UG edition marker:** "UG" in gold beside the wordmark. **Do not use the University of Ghana crest or official logo** unless the university gives written permission. Add "Independent student project, not an official University of Ghana service" in About/onboarding until there's a formal relationship.

## 3. Colour

### 3.1 Core colours (from the UG palette)

| Token | Hex | RGB | Use |
|-------|-----|-----|-----|
| `navy-600` (primary) | `#2F4A75` | 47, 74, 117 | Primary buttons, links, active tab, selected states, app bar on splash |
| `gold-500` (accent) | `#B79A64` | 183, 154, 100 | Verification badge, trend highlights, "Voice up" button accent, focus rings on dark |

### 3.2 Extended scale (derived; fine-tune with a designer)

| Token | Hex | Use |
|-------|-----|-----|
| `navy-50` | `#EEF2F8` | Hover background, selected row (light) |
| `navy-100` | `#D6DFEC` | Borders on selected chips |
| `navy-300` | `#8EA4C6` | Links, hashtags, active states and primary buttons (with dark text) in **dark mode** (≈ 7 : 1 on `navy-950`) |
| `navy-400` | `#6F8FC4` | Decorative accents in dark mode |
| `navy-700` | `#243A5C` | Pressed primary |
| `navy-900` | `#141F33` | Dark-mode raised surfaces |
| `navy-950` | `#0B1220` | Dark-mode background ("Legon night") |
| `gold-100` | `#F3ECDD` | Trend highlight background (light) |
| `gold-300` | `#D4BF94` | Gold text on dark backgrounds |
| `gold-700` | `#8A7144` | Gold text on white (decorative/large only) |
| `ink-900` | `#0F1419` | Primary text (light) |
| `ink-500` | `#536471` | Secondary text (light) |
| `ink-100` | `#EFF3F4` | Dividers (light) |
| `paper` | `#FFFFFF` | Light background |
| `danger` | `#D0342C` | Delete, errors |
| `success` | `#1E8E5A` | Confirmations |
| `like` | `#E0245E`-ish pink/red | Like (heart) active state — consider using **gold** instead as a UG twist |

### 3.3 Accessibility checks (WCAG 2.1)

| Combination | Contrast | Result |
|-------------|----------|--------|
| White text on navy `#2F4A75` | ≈ 8.9 : 1 | ✅ AAA — great for buttons |
| Navy `#2F4A75` text on white | ≈ 8.9 : 1 | ✅ AAA — use for links |
| **White text on gold `#B79A64`** | ≈ 2.7 : 1 | ❌ **Fails** — never put white text on gold |
| Near-black `#0F1419` on gold | ≈ 7 : 1 | ✅ Use dark text on gold buttons/badges |
| Navy on gold | ≈ 3.3 : 1 | ⚠️ Large text/icons only |
| Gold on dark `#0B1220` | ≈ 7 : 1 | ✅ Good for dark-mode accents |
| Navy `#2F4A75` on dark `#0B1220` | ≈ 2.1 : 1 | ❌ Use `navy-300` for links/buttons in dark mode |

**Rule of thumb:** navy carries actions and text; gold is a highlight colour used sparingly (badges, trends, special moments), always with dark text on it.

### 3.4 Themes
- **Light:** white background, navy actions, gold highlights.
- **Dark ("Legon night"):** `navy-950` background (deep navy rather than pure black, which keeps the UG feel), `navy-900` raised surfaces, `navy-300` links and active states, gold for the compose button and tab underline. Badge tints darken (student badge `#2A2518` with `gold-300` text).
- Optional **"Lights out"** pure-black theme for OLED battery saving.

## 4. Typography
- **Font:** Inter (free, excellent on Android and the web) or the system font (San Francisco on iOS, Roboto on Android) for performance.
- Scale (mobile): Display 28/34 bold · Title 20/24 bold · Body 15/20 regular (post text) · Meta 13/16 (handles, timestamps) · Caption 12/16.
- Respect the user's system font-size setting.

## 5. Layout

### 5.1 Mobile (primary)
```
┌──────────────────────────────┐
│ [avatar]  VoiceAp UG ▾   [⚙] │  ← community switcher in header
│  For you      Following      │  ← tabs, navy underline
├──────────────────────────────┤
│ (A) Ama K. 🎓 @ama_k · 2m     │
│     Water has been off in    │
│     Volta Hall since 6am…    │
│     [ image ]                │
│     💬 12   🔁 4   ♡ 31   🔖 ↗ │
├──────────────────────────────┤
│ …                            │
│                        (＋)  │  ← compose FAB, navy with gold "+"/mark
├──────────────────────────────┤
│  🏠    🔍/🔥    🔔    ✉    👤  │  ← Home · Explore & Trends · Notifications · Messages(later) · Profile
└──────────────────────────────┘
```

### 5.2 Web (≥ 1024 px)
Three columns: **left nav** (logo, Home, Explore, Notifications, Bookmarks, Profile, "Voice up" button) · **centre feed** (600 px) · **right rail** (search, "Trending in UG", "Who to follow", community card).

### 5.3 Key screens
1. Welcome → Sign up → **Find your community** (search "University of Ghana") → **Verify** (email + code) → Accept rules → Pick interests/halls → Suggested follows → Home.
2. Home (For you / Following).
3. Explore: **Trending in UG** list at top, then search, spaces.
4. Post detail / thread.
5. Compose (community selector shown when you have more than one).
6. Notifications (All / Mentions).
7. Profile (Voices / Replies / Media / Likes) with affiliation badge.
8. Settings: account, privacy & safety, notifications, data saver, display, communities & verification.
9. Moderation console (web).

## 6. Components (starter list)
Button (primary navy, secondary outline, accent gold-with-dark-text, destructive) · PostCard · Avatar (with affiliation badge) · Badge (Student 🎓, Staff, Alumni, Official org in gold) · Tabs · TrendRow · CommunitySwitcher · Composer · MediaGrid · Toast · BottomSheet · EmptyState · Skeleton loaders · ReportSheet.

## 7. Accessibility & inclusion
- Touch targets ≥ 44×44 pt.
- Alt text prompt on image upload.
- Don't rely on colour alone (liked state = filled icon + colour).
- Support screen readers (VoiceOver/TalkBack labels on all actions).
- Data saver: load images on tap, lower resolution.

## 8. Next step for design
Build the design system and the ~9 key screens in **Figma** (free for students), test them with 5–10 UG students using a clickable prototype, then start coding.
