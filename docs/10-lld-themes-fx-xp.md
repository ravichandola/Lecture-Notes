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

## 10.5 XP, levels, streaks, achievements

Pure logic in [domain/gamification/xp.ts](../src/domain/gamification/xp.ts); persistence in [xp-store.ts](../src/ui/fx/xp-store.ts); badge UI in [xp-badge.tsx](../src/ui/xp-badge.tsx).

```mermaid
sequenceDiagram
    participant F as Feature (panel / studio / player)
    participant XS as recordStudy(event)
    participant LK as navigator.locks "notestream-xp"
    participant CS as chrome.storage.local
    participant M as moments

    F->>XS: {type: notes | quiz | flashcard | milestone, ...}
    XS->>LK: request lock
    LK->>CS: get notestreamProgress + lectureNotesComfort
    alt motivation off
        LK-->>XS: null (nothing recorded)
    else
        LK->>LK: award(state, event) — dedupe key, streak, counters, achievements
        LK->>CS: set notestreamProgress (if changed)
        XS->>M: announce level up / achievement
    end
    CS-->>F: onChanged → useXp() updates every page
```

| Rule | Value |
| --- | --- |
| XP per event | milestone 25/50/75% = 10, finish (100%) = 40, note section = 5, quiz = 15 + 15 × score ratio, flashcard = 2 |
| Level formula | Level *n* starts at `50 × (n − 1)²` XP → 0, 50, 200, 450, 800… |
| Dedupe | Each event has a key (e.g. one section in one language, one quiz by question text, one card per day); last 3000 keys kept |
| Flashcard cap | 60 XP per day from cards |
| Streak | +1 if the previous XP day was yesterday, else reset to 1 |
| Achievements | first-finish, lectures-5, streak-3, streak-7, notes-50, quiz-ace (100% on ≥ 5 Qs), cards-100 |

Everything is local; nothing is sent anywhere.
