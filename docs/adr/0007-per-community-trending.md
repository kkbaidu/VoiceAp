# ADR-0007: Per-community trending using unique-author sliding windows

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
Trends are the headline feature ("what is UG talking about?"). Campus volumes are low (dozens to hundreds of posts per topic), so trends are easy to manipulate by a few friends, and some terms ("UG", "Legon", "exam") are always frequent.

## Decision
- Count terms (hashtags + 1–3-word phrases, normalised, stop-words removed) per **community** (later per space) in **5-minute Redis buckets**.
- Count **unique verified authors** per term with HyperLogLog, not raw posts.
- Every 2–5 minutes, score each term by **surprise versus its baseline** at the same hour over the past 7 days, weighted by unique-author volume; require minimum unique authors (start: 5) and velocity ≥ 2×.
- Apply safety filters: personal names need moderator approval to trend; blocked terms never trend; coordinated-activity detection holds suspicious trends for review.
- Store results in `trend_snapshots` for history and tuning.

## Alternatives considered
- **Raw post counts** — trivially gamed; always-on terms dominate.
- **ML topic models** — better grouping, but overkill and opaque at launch. Can come later.
- **Hashtags only** — simpler, but campus users often don't use hashtags; phrases catch "no water in Volta".

## Consequences
- Positive: meaningful, manipulation-resistant, explainable trends at small scale.
- Negative: thresholds need tuning with real data; phrase extraction in mixed English/Twi/Pidgin text will be noisy at first.
