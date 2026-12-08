# 10. LLD — Themes, ThemeFX, celebrations & XP

Everything here is optional polish shared by the panel, Study Studio and the local player. Code: [src/ui/](../src/ui/) and [extension/styles/](../extension/styles/).

## 10.1 Reading comfort & theme resolution

Preferences type: `ReadingPrefs` in [reading-prefs.ts](../src/ui/reading-prefs.ts).

| Pref | Values | Default |
| --- | --- | --- |
| `theme` | auto · light · sepia · dark | auto |
| `autoMethod` | time (Light 07:00, Sepia 17:00, Dark 20:00) · system | time |
| `fontSize` | 14 · 15 · 16 · 18 · 20 | 16 |
| `lineHeight` | 1.5 · 1.7 · 1.9 (Devanagari min 1.7) | 1.7 |
| `reduceMotion` | bool (OS preference also respected) | false |
| `skin` | one of 19 skins or null | null |
| `seasonal`, `seasonalPinned`, `seasonalSkip` | monthly rotating skin | off |
| `effects` | off · low · full (ThemeFX) | low |
| `motivation` | celebrations + XP | true |
| `sounds`, `soundVolume` | synthesized cues | off, 0.6 |

```mermaid
sequenceDiagram
    participant H as page head
    participant TI as theme-init.js (sync)
    participant LS as localStorage mirror
    participant App as React app (useReadingComfort)
    participant CS as chrome.storage.local

    H->>TI: runs before CSS paints
    TI->>LS: read lecture-notes-comfort
    TI->>H: html data-theme + font/line vars (no flash)
    App->>CS: get lectureNotesComfort (source of truth)
    App->>H: applyReadingPrefs() + applySkin()
    App->>LS: update mirror
    CS-->>App: onChanged (another page changed prefs) → re-apply
```

## 10.2 Skins

[theme-skins.ts](../src/ui/theme-skins.ts) defines 19 skins in 5 categories (*Focus & Motivation, Cinema & Fandom, Anime, PS5 & Gaming, Music & Audiophile*). Each is a tuple of colours (`canvas`, `surface`, `accent`, `secondary`) turned into CSS custom properties by `skinTokens()` / `applySkin()`, plus a scrubber style and optional surface texture (`SKIN_APPEARANCE`). [seasonal-calendar.ts](../src/ui/seasonal-calendar.ts) maps months to skins; `resolveSkin()` honours pin and "skip this month". The picker UI is [theme-gallery.tsx](../src/ui/theme-gallery.tsx).

> Skin names reference popular franchises only as mood labels; no artwork or assets from those works are included — just colour palettes and procedural animations.

## 10.3 ThemeFX ambient engine

```mermaid
flowchart TD
    HOOK["useThemeFx(surface, {playing})<br/>use-theme-fx.ts"] --> ENG["ThemeFxEngine<br/>engine.ts"]
    SC["sceneFor(skin)<br/>scenes.ts (SceneConfig per skin)"] --> ENG
    VAL["validateScene()<br/>scene-schema.ts: ≤ 4 layers,<br/>reading surfaces ≤ 0.5 opacity"] -.-> SC
    MOD["MODULES registry<br/>modules/index.ts"] --> ENG
    subgraph Modules["19 procedural modules"]
        M1["sky.ts: starfield, rain, lightning,<br/>hyperspace-streak, searchlight…"]
        M2["drifters.ts: particles, snowfall,<br/>embers, leaves, floating-lights"]
        M3["glow.ts: gradient-drift, glow-pulse,<br/>spectrum-beam, scanlines"]
        M4["structures.ts: parallax-silhouette,<br/>web-lines, neon-grid, eq-bars, rune-shimmer"]
    end
    Modules --> MOD
    ENG --> CV["canvas behind content<br/>+ scrim (vignette, under-text)"]
```

Engine behaviour:

| Mechanism | Detail |
| --- | --- |
| Levels | **Low**: 30 fps, DPR ≤ 1, density × 0.5, sleeps on a timer between frames. **Full**: 60 fps, DPR ≤ 1.5. |
| Auto-degrade | ≥ 3 s of frames slower than 28 ms at Full → drop to Low (`onDegrade`). |
| Soft layers | `gradient-drift`, `glow-pulse` render at 1/8 resolution, ≤ 15 fps, then upscale (~20× cheaper). |
| Idle | Pauses after 45 s without interaction (`IDLE_MS`). |
| Reduced motion / effects off | Shows the scene's `staticScene` CSS gradient instead of animating. |
| Triggers | `triggerThemeFx(name)` dispatches a DOM event that modules may react to (e.g. lightning flash). |
| Crossfade | 600 ms when the skin changes. |

Contrast is protected by e2e test [theme-contrast.e2e.test.js](../tests/e2e/theme-contrast.e2e.test.js) (WCAG AA over every live scene).

## 10.4 Moments: press FX, bursts, milestones, sounds

| Piece | File | What it does |
| --- | --- | --- |
| Moment styles per skin | [moments-config.ts](../src/ui/fx/moments-config.ts) | Burst shape/motion, press style, sound pack |
| Bursts & toasts | [moments.ts](../src/ui/fx/moments.ts) | `spawnBurst` (≤ 4 at once, 1.1 s), `announceMoment` toast (2.6 s), `celebrateMilestone`, button press FX |
| Milestones | [milestones.ts](../src/ui/fx/milestones.ts) | `MilestoneTracker` fires 25/50/75/100% **only for watched progress** — seeks, resumes and paused jumps never celebrate; each fires once per lecture |
| Sounds | [sound.ts](../src/ui/fx/sound.ts) | WebAudio-synthesised chords (no audio files) per pack: `click`, `milestone`, `complete`, `error` |

## 10.5 Gamification: XP, mastery, streaks, quests, achievements

The engine rewards **recall**, not watching. XP measures effort, **mastery** measures memory (only successful recall earns it), and **rank** comes from mastery. Full design and the reasons behind each rule: [gamification phase 1 plan](plans/gamification-phase-1-core-engine.md).

| Layer | Code | Role |
| --- | --- | --- |
| Engine (pure) | [domain/gamification/](../src/domain/gamification/index.ts) | `award(state, event)`, rules, streak, quests, migration, `todayStatus()`. No `chrome.*`, no DOM |
| Review load | [history.ts](../src/platform/storage/history.ts) `reviewLoad()` | Reads `revision:*` records in IndexedDB and counts due cards, boxes and weak topics with `summarizeRevisions()` |
| Store | [xp-store.ts](../src/ui/fx/xp-store.ts) | `recordStudy()`, `ensureToday()`, `useProgress()`; lock, read, plan, award, write |
| Words | [outcome-copy.ts](../src/ui/fx/outcome-copy.ts) | Rank, achievement and quest labels, toast choice; themes can replace them |
| UI | [xp-badge.tsx](../src/ui/xp-badge.tsx), [today-strip.tsx](../src/features/study/today-strip.tsx) | Badge chip and card on every page; Today strip in Study Studio |

```mermaid
sequenceDiagram
    participant F as Feature (panel / studio / player)
    participant XS as recordStudy(event)
    participant LK as navigator.locks "notestream-xp"
    participant CS as chrome.storage.local
    participant DB as IndexedDB (revisions)
    participant M as moments

    F->>XS: {type: milestone | notes | quiz | card | weak-resolved, ...}
    XS->>LK: request lock
    LK->>CS: get notestreamProgress2 (+ v1 notestreamProgress to migrate) + lectureNotesComfort
    alt motivation off, or stored by a newer version
        LK-->>XS: null (nothing written)
    else
        opt first event of the day (needsPlanning)
            LK->>DB: reviewLoad()
            LK->>LK: planDay: roll day, plan 3 quests, one-time mastery backfill
        end
        LK->>LK: award(state, event): dedupe, XP + mastery, quests/chest, goal + streak, repair, level/rank, achievements
        LK->>CS: set notestreamProgress2 (if changed)
        XS->>M: at most 2 toasts (toastsFor)
    end
    CS-->>F: onChanged → useProgress() updates every page
```

Every page renders the badge, and the badge calls `ensureToday()` on load, so quests exist before the first study action.

**Events.** Study Studio sends `card` only after `rateRevision` accepted the rating, with the card's stored schedule as `previous`; `weak-resolved` when that rating closed a weak topic; `quiz` after its misses are saved. The manual **Mastered** button sends nothing.

| Rule | Value |
| --- | --- |
| XP | milestone 25/50/75% = 5, finish = 20, note section = 2, quiz = 10 + 30 × score ratio, card again/hard/good/easy = 1/3/5/5, weak topic fixed = 20, quest = 15, chest = 30 |
| Card XP cap | 150 XP a day from cards; reviews, mastery and quests still count past it |
| Mastery | Good/Easy only, by the Leitner box the card lands in: box 1–5 = 1/2/4/6/10; quiz correct answer = 3; weak topic fixed = 15 |
| Level | Level *n* starts at `50 × (n − 1)²` XP → 0, 50, 200, 450, 800… |
| Rank | Mastery 0/50/200/600/1500/4000/10000 → Novice, Learner, Retainer, Scholar, Expert, Master, Grandmaster |
| Dedupe | One key per event (section, quiz by question text, card per day, weak topic per miss); last 3000 kept |
| Daily goal | 10 reviews, or all of today's due cards (when fewer), or one quiz. Before a learner has any card, any study counts |
| Streak | +1 per day the goal is met. A freeze is earned every 7 days (hold 2) and covers one missed day. A lost streak of 3+ days can be restored by 20 reviews the day it breaks or the next |
| Quests | 3 a day, planned once from the review load: **recall** (clear due cards, review 10, or watch), **fix** (fix a weak topic, or pass a quiz; a passed quiz also counts once no weak topic is open), **learn** (5 new cards, or 5 note sections). All three open the chest |
| History | Last 60 day logs kept for retention metrics |
| Achievements | first-finish, lectures-5, streak-3/7/30, notes-50, quiz-ace, cards-100, deep-memory, weak-slayer, saved-by-freeze, comeback, perfect-day, rank-scholar |

**Storage.** Progress v2 lives under `notestreamProgress2`. The v1 key `notestreamProgress` is read once to migrate (XP, streak, counters, achievements and dedupe keys carry over) and never written again, so a page still running v1 cannot overwrite v2. A stored version newer than the code is never overwritten.

**Presentation.** `toastsFor()` shows at most two toasts per action, in this order: rank-up, level-up, chest, streak repaired, streak saved, daily goal met, achievements, quests. XP and mastery make the badge glow instead. The badge chip shows `Lv · rank · 🔥streak · ❄freezes`; the flame pulses when today's goal is still needed to keep the streak.

Everything is local; nothing is sent anywhere.
