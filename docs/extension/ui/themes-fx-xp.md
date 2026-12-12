# Themes, ThemeFX, celebrations & XP

_Docs › Extension › UI_

> Sounds have their own document: [13 Audio layer](audio.md).

Everything here is optional polish shared by the panel, Study Studio and the NoteStream Player. Code: [src/extension/ui/common/](../../../src/extension/ui/common) and [src/extension/ui/styles/](../../../src/extension/ui/styles).

## Franchise themes

The catalog entries with `franchise: true` (Gotham Noir, Web-Verse, Leviathan Frost, Dark Prism) are **off by default**. Build with `NOTESTREAM_FRANCHISE_THEMES=1` to offer them. Without it they are left out of Theme Studio, a stored preference or workspace assignment naming one is ignored (the stored value is kept), and seasonal auto uses Sunrise Sprint in April and Indigo Surge in October. The admin console needs the same variable ([Admin console](../../admin-console/README.md)).

## Pro themes

Operators can sell the non-franchise themes one by one. The extension asks `POST /api/account/themes` for the active workspace, or `GET /api/plans/themes` when signed out, and caches the locked ids in `notestreamThemeLocks` with a `localStorage` copy for first paint ([theme-locks.ts](../../../src/extension/backend/platform/cloud/theme-locks.ts)). The cache is cleared on sign-out and workspace switch, like the assigned theme.

A locked theme shows a **Pro** badge in Theme Studio and can be previewed, but not applied or pinned. It is never applied from a stored preference (the value is kept, so it returns after purchase), a workspace assignment (ignored) or seasonal auto (which takes the next unlocked month's theme). Builds without an account service, and users the service has not answered yet, have nothing locked; after that the cached answer applies offline.

## 10.1 Reading comfort & theme resolution

Preferences type: `ReadingPrefs` in [reading-prefs.ts](../../../src/extension/ui/common/reading-prefs.ts).

| Pref | Values | Default |
| --- | --- | --- |
| `theme` | auto · light · sepia · dark | auto |
| `autoMethod` | time (Light 07:00, Sepia 17:00, Dark 20:00) · system | time |
| `fontSize` | 14 · 15 · 16 · 18 · 20 | 16 |
| `lineHeight` | 1.5 · 1.7 · 1.9 (Devanagari min 1.7) | 1.7 |
| `reduceMotion` | bool (OS preference also respected) | false |
| `skin` | one of 20 skins (16 offered by default) or null | null |
| `seasonal`, `seasonalPinned`, `seasonalSkip` | monthly rotating skin | off |
| `effects` | off · low · full (ThemeFX) | low |
| `motivation` | celebrations + XP | true |
| `sound` | theme sounds: master switch + volume, pack, per-event switches/volumes ([13 Audio](audio.md)) | off, 60% |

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

[theme-skins.ts](../../../src/extension/ui/common/theme-skins.ts) defines 20 skins in 5 categories (*Focus & Motivation, Cinema & Fandom, Anime, Gaming, Music & Audiophile*). Each is a tuple of colours (`canvas`, `surface`, `accent`, `secondary`) turned into CSS custom properties by `skinTokens()` / `applySkin()`, plus a scrubber style and optional surface texture (`SKIN_APPEARANCE`). [seasonal-calendar.ts](../../../src/extension/ui/common/seasonal-calendar.ts) maps months to skins; `resolveSkin()` honours pin and "skip this month". The picker UI is [theme-gallery.tsx](../../../src/extension/ui/common/theme-gallery.tsx).

> Each entry in [theme-catalog.json](../../../src/shared/theme-catalog.json) has a `franchise` flag. Four skins are flagged: `gotham-noir` and `web-verse` keep their Batman and Spider-Man links by choice; `leviathan-frost` and `dark-prism` are awaiting a decision on their artwork. The other 16 use neutral names, descriptions and original artwork, and a unit test keeps franchise names out of them. Skin ids are internal and never change (saved preferences use them), so some still reflect older names. No official artwork or assets are bundled.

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

Contrast is protected by e2e test [theme-contrast.e2e.test.js](../../../tests/e2e/theme-contrast.e2e.test.js) (WCAG AA over every live scene).

### Illustrated theme identities

`theme-artwork.tsx` supplies a distinct SVG subject for all 20 skins, shared by Theme Studio thumbnails,
the live preview, and the applied background. Examples include the Leviathan axe and frost-recall trail,
the candlelit hall and book, a gamepad, a prism, a forest cottage, and a vinyl desk. These are original
vector illustrations bundled with the extension; there are no image downloads or external assets.

Theme Studio previews a skin without saving it. **Apply** saves the selection; **Replay animation** restarts
its entry sequence. Only the hovered/focused thumbnail and selected preview animate. Closing the dialog
unmounts its artwork. Intersection and visibility observers pause offscreen and hidden-tab artwork.

Applied artwork sits above the ambient canvas but below the reading scrim, with lower opacity on panel
and Study Studio. The existing hidden/fullscreen/idle rules pause it. Lecture starts and milestones replay
the identity animation. Off removes the applied scene and stills the picker; reduced motion retains the
illustration with no animation. This also suppresses the Sunset Heist sweep for the explicit app preference.

Validation: `tests/e2e/theme-identity.e2e.test.js` covers all subjects, animation playback, preview isolation,
replay, applied artwork, close cleanup, reduced motion, Off, unique SVG paint IDs and a narrow viewport.
It writes review images to `output/theme-identities/`. Existing contrast tests cover all three applied surfaces.

## 10.4 Moments: press FX, bursts, milestones, sounds

| Piece | File | What it does |
| --- | --- | --- |
| Moment styles per skin | [moments-config.ts](../../../src/extension/ui/common/fx/moments-config.ts) | Burst shape/motion, press style, sound pack |
| Bursts & toasts | [moments.ts](../../../src/extension/ui/common/fx/moments.ts) | `spawnBurst` (≤ 4 at once, 1.1 s), `announceMoment` toast (2.6 s), `celebrateMilestone`, button press FX |
| Milestones | [milestones.ts](../../../src/extension/ui/common/fx/milestones.ts) | `MilestoneTracker` fires 25/50/75/100% **only for watched progress** — seeks, resumes and paused jumps never celebrate; each fires once per lecture |
| Sounds | [src/extension/ui/audio/](../../../src/extension/ui/audio/index.ts) | Separate layer, see [13 Audio](audio.md). Moments call `playCue` / `playThemeSound`; `themeSoundPack()` maps the skin to its pack |

## 10.5 Gamification: XP, mastery, streaks, quests, achievements

The engine rewards **recall**, not watching. XP measures effort, **mastery** measures memory (only successful recall earns it), and **rank** comes from mastery. Full design and the reasons behind each rule: [gamification phase 1 plan](../../plans/gamification-phase-1-core-engine.md).

| Layer | Code | Role |
| --- | --- | --- |
| Engine (pure) | [domain/gamification/](../../../src/extension/backend/domain/gamification/index.ts) | `award(state, event)`, rules, streak, quests, migration, `todayStatus()`. No `chrome.*`, no DOM |
| Review load | [history.ts](../../../src/extension/backend/database/history.ts) `reviewLoad()` | Reads `revision:*` records in IndexedDB and counts due cards, boxes and weak topics with `summarizeRevisions()` |
| Store | [xp-store.ts](../../../src/extension/ui/common/fx/xp-store.ts) | `recordStudy()`, `ensureToday()`, `useProgress()`; lock, read, plan, award, write |
| Words | [outcome-copy.ts](../../../src/extension/ui/common/fx/outcome-copy.ts) | Rank, achievement and quest labels, toast choice; themes can replace them |
| UI | [xp-badge.tsx](../../../src/extension/ui/common/xp-badge.tsx), [today-strip.tsx](../../../src/extension/ui/features/study/today-strip.tsx) | Badge chip, progress card and Show XP chip on every page ([10.6](#106-xp-badge-progress-card-and-show-xp)); Today strip in Study Studio |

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

**Presentation.** `toastsFor()` shows at most two toasts per action, in this order: rank-up, level-up, chest, streak repaired, streak saved, daily goal met, achievements, quests. XP and mastery make the badge glow instead. The badge chip shows `Lv · rank · 🔥streak · ❄freezes`; the flame pulses when today's goal is still needed to keep the streak. Each toast plays the `reward` sound; an action that earns XP but no toast plays the `xp` sound ([13.4](audio.md#134-cues-and-events)).

Everything is local; nothing is sent anywhere.

## 10.6 XP badge, progress card and Show XP

One component, [xp-badge.tsx](../../../src/extension/ui/common/xp-badge.tsx) (`XpBadge`), renders in the header of the side panel,
Study Studio and the NoteStream Player. Its styles are in [theme-fx.css](../../../src/extension/ui/styles/theme-fx.css): the
`.xp-badge*` rules and the `.xpc-*` block "XP progress card". The card's colours come from theme tokens
(`--purple` accent, `--surface`, `--ink`, `--muted`, `--line`), so it follows every skin and the light,
sepia and dark modes.

```mermaid
stateDiagram-v2
    [*] --> Hidden: motivation off
    [*] --> Nothing: motivation on, brand-new learner (0 XP, 0 mastery, no streak)
    [*] --> Chip: motivation on, any progress
    Hidden: "✦ Show XP" chip (#xp-show)
    Nothing: renders nothing
    Chip: Lv · bar · rank · 🔥 · ❄ (#xp-badge)
    Hidden --> Chip: click Show XP (sets motivation on)
    Chip --> Card: click chip
    Card --> Chip: click outside / Esc / chip again
    Card --> Hidden: Hide XP (sets motivation off)
```

### Header chip

| State | Renders | Notes |
| --- | --- | --- |
| Motivation on | `#xp-badge` button: `Lv n`, mini XP bar, rank, `🔥streak`, `❄freezes` | Glows when XP or mastery grows (`data-gain`). The flame pulses when the streak is at risk. Below 640 px the rank hides; below 420 px only the level shows. Full `aria-label` with level, XP, rank, streak and freezes. |
| Motivation off | `#xp-show` "✦ Show XP" dashed chip | One click turns **Celebrations & XP** back on, with the toast "Celebrations and XP on". Same pref as the Themes checkbox `#theme-motivation`, so both stay in step. Below 420 px only ✦ shows. |
| On, no progress yet | nothing | An empty "Lv 1" bar looks broken |

### Progress card (`#xp-card`)

A dialog portalled to `<body>` (so headers with their own stacking context cannot clip it). It is anchored
under the chip, 22 rem wide, scrolls when tall and fades in (no animation with reduced motion).

| Section | Class | Shows | Data |
| --- | --- | --- | --- |
| Hero | `.xpc-hero` | Level ring (conic gradient = progress to the next level; `role=progressbar`), rank chip, "N XP to level n+1", mastery bar + "N mastery to next rank" / "Top rank reached" | `todayStatus().level`, `.rank` |
| Streak | `.xpc-streak` | 🔥 + `streakText()`, best streak, freeze explanation, ❄❄ pips (held freezes lit). Orange tint; amber border when at risk; grey flame with no streak | `today.streak` |
| Repair | `.xpc-repair` | Shown only when a broken streak can still be restored today | `today.repair` |
| Today's quests | `.xpc-panel` + `.xpc-quests` | Daily goal text (✓ when met); one row per quest with a check circle, the task, `progress/target` and a bar; the chest row with one pip per finished quest | `today.quests`, `today.goal`, `today.chestClaimed` |
| Achievements | `.xpc-badges` | "unlocked / total" count; 2-column grid of badges, **unlocked first**, each with its own icon (🎬 🔥 📅 📝 🎯 🃏 📚 🧠 ⚔️ 🏔️ ❄️ 💪 🌟 🎓); locked ones dimmed with 🔒; the full detail is in `title` | `xp.achievements` |
| Footer | `.xpc-foot` | "Stored only on this device", **Hide XP**, **Reset progress** (turns red and asks "Confirm reset" before resetting) | — |

**Hooks used by tests** (keep them when restyling): `#xp-badge`, `#xp-show`, `#xp-card`,
`[data-quest=<slot>][data-done]`, `[data-achievement=<id>][data-unlocked]`, `.xp-card-chest[data-open]`,
`.xp-card-streak[data-at-risk]`, and the chest text "N of 3 quests done".

`QuestProgress` (exported from the same file) is the compact quest row that the Study Studio
[Today strip](../../../src/extension/ui/features/study/today-strip.tsx) uses. The card has its own richer row and does not use it.

### Sounds for these moments

XP gains, rewards (level-up, chest, achievements, quests, daily goal) and lecture milestones each have their
own sound. They are controlled per moment in Themes → **🔊 Theme sounds** and are off by default. The audio
lives in its own layer: see [13 Audio](audio.md).

## 10.7 Themed dropdowns

Every `<select>` in the extension (notes language, scope, sort, sound style…) uses the theme instead of the
OS menu. [select.css](../../../src/shared/design-system/select.css) is loaded last on the panel, Study Studio and player
pages. It switches selects to Chrome's **customizable select** (`appearance: base-select`, Chrome 135+):

| Part | Styled as |
| --- | --- |
| Closed button | Page's own select styles, plus a chevron (`::picker-icon`) that turns when open and an accent ring while open |
| Open list (`::picker(select)`) | Surface card, accent-tinted border, 14 px radius, shadow, at least as wide as the button, max 360 px tall with scrolling, short fade/slide in (none with reduced motion) |
| Options | 34 px rows with rounded hover/focus highlight; the selected option is bold in the accent colour with a ✓ on the right |

The element stays a real `<select>`, so keyboard use (arrows, type-ahead, Enter, Esc), screen readers,
`onChange` and Playwright's `selectOption` work unchanged. Chrome older than 135 skips the whole block and
shows the native menu (the manifest allows Chrome 114+).

When adding a select, write a plain `<select>` with page styles for its size only. Do not set
`appearance: none` or draw your own chevron; `select.css` already provides both. The language pill's
old `::after` chevron is hidden in favour of the built-in icon.
