# Audio layer (theme sounds)

_Docs › Extension › UI_

NoteStream plays short sounds for study moments: XP earned, rewards, finishing a lecture, watch milestones
and button presses. Every sound is **synthesized in the browser** with Web Audio. No audio file ships, so
nothing is copyrighted and the extension stays small.

All sound code lives in **one self-contained module, [src/extension/ui/audio/](../../../src/extension/ui/audio/index.ts)**. One person can
own it: they can change how the app sounds, add a sound or replace the synth with recorded files without
touching themes, XP, storage or page code. The rest of the app never needs to know how a sound is made.

| Read this if you want to… | Section |
| --- | --- |
| See the folder and its rules | [13.1](#131-module-map-and-boundaries) |
| Call audio from app code | [13.2](#132-public-api) |
| Follow a sound from a study action to the speaker | [13.3](#133-runtime-flows) |
| Know which sound plays when | [13.4](#134-cues-and-events) |
| Change how a theme sounds | [13.5](#135-sound-packs) |
| Change loudness | [13.6](#136-mixing-and-volume) |
| Change the synthesis itself | [13.7](#137-engine) |
| Change settings, defaults or storage | [13.8](#138-settings-and-storage) |
| Change the settings screen | [13.9](#139-settings-panel) |
| Test it | [13.10](#1310-testing) |
| Add a cue or pack, or use recorded files | [13.11](#1311-recipes) |
| Debug "no sound" | [13.12](#1312-troubleshooting) |

---

## 13.1 Module map and boundaries

```text
src/extension/ui/audio/
├── index.ts              Public API: the only entry the app imports (plus sound-settings.tsx)
├── types.ts              Vocabulary: SoundCue, SoundEvent, SoundPack, Voice, Note, SoundSettings
├── voices.ts             Sound design (data): one synth recipe per pack + display labels
├── cues.ts               Composition (pure): the notes each cue plays in a pack
├── mixer.ts              Mixing rules (pure): who may play, and how loud
├── settings.ts           Settings (pure): defaults, safe reading, legacy migration
├── player.ts             Service: holds current settings; playCue = mixer → cues → engine
├── engine.ts             Web Audio rendering: the only file with audio side effects
├── sound-settings.tsx    Settings panel (React), driven only by props
└── README.md             Pointer to this document
```

```mermaid
flowchart TB
    subgraph App["App code (outside src/extension/ui/audio)"]
        MO["ui/fx/moments.ts<br/>celebrations, clicks, themeSoundPack()"]
        XS["ui/fx/xp-store.ts<br/>XP outcomes"]
        TG["ui/theme-gallery.tsx<br/>Themes dialog"]
        RP["ui/reading-prefs.ts<br/>prefs.sound"]
        MC["ui/fx/moments-config.ts<br/>theme → pack"]
    end
    subgraph Audio["src/extension/ui/audio"]
        IDX["index.ts (public API)"]
        UI["sound-settings.tsx"]
        P["player.ts"]
        MX["mixer.ts"]
        C["cues.ts"]
        V["voices.ts"]
        S["settings.ts"]
        E["engine.ts"]
        T["types.ts"]
    end
    MO --> IDX
    XS --> MO
    RP --> IDX
    MC --> IDX
    TG --> UI
    IDX --> P & MX & C & V & S
    UI --> P
    P --> MX & C & E
    C --> V
    S --> V
    E -.-> WA["Web Audio API"]
```

**Rules.** [tests/unit/audio.test.js](../../../tests/unit/audio.test.js) enforces both of them:

1. **In:** code outside `src/extension/ui/audio/` imports only `src/extension/ui/audio/index.ts` or `src/extension/ui/audio/sound-settings.tsx`.
   The other files are private, so they can be renamed or split freely.
2. **Out:** files in `src/extension/ui/audio/` import only each other (and `react` for the panel). The layer does not
   know about themes, XP, prefs storage or pages.

The panel is kept out of `index.ts` so that Node tests can import the pure layer without React.

**One bridge to themes.** Themes choose a pack in [moments-config.ts](../../../src/extension/ui/common/fx/moments-config.ts)
(`MOMENTS[skin].sound`). `themeSoundPack()` in [moments.ts](../../../src/extension/ui/common/fx/moments.ts) reads the active skin
and returns its pack. That is the only place where theme knowledge reaches audio.

| File | Kind | Owns | Pure? |
| --- | --- | --- | --- |
| [types.ts](../../../src/extension/ui/audio/types.ts) | types | Names shared by every file | — |
| [voices.ts](../../../src/extension/ui/audio/voices.ts) | data | `VOICES`, `SOUND_PACK_IDS`, `SOUND_PACK_LABELS` | yes |
| [cues.ts](../../../src/extension/ui/audio/cues.ts) | logic | `cueNotes(pack, cue)` | yes |
| [mixer.ts](../../../src/extension/ui/audio/mixer.ts) | logic | `CUE_EVENT`, `CUE_LEVEL`, `cueGain`, `resolvePack` | yes |
| [settings.ts](../../../src/extension/ui/audio/settings.ts) | logic | Defaults, `normalizeSoundSettings`, `normalizeVolume` | yes |
| [player.ts](../../../src/extension/ui/audio/player.ts) | service | Current settings, click throttle, `playCue` | module state only |
| [engine.ts](../../../src/extension/ui/audio/engine.ts) | I/O | AudioContext, compressor, oscillators | **no**: Web Audio |
| [sound-settings.tsx](../../../src/extension/ui/audio/sound-settings.tsx) | UI | `SoundSettingsPanel` | React |

---

## 13.2 Public API

Everything below comes from `src/extension/ui/audio/index.ts`, except the panel.

### Playing

| Export | Signature | Notes |
| --- | --- | --- |
| `configureAudio` | `(settings: SoundSettings) => void` | Sets the settings this page plays with. `useThemeMoments` calls it on every page whenever `prefs.sound` changes. |
| `playCue` | `(cue: SoundCue, {themePack, preview?, settings?}) => void` | Plays a cue. `themePack` is the active theme's pack, used when `settings.pack === 'theme'`. `preview: true` plays even when switched off (settings ▶ buttons). `settings` overrides the configured ones for this call only. Never throws. |
| `audioSettings` | `() => SoundSettings` | The settings currently configured on this page. |

App code normally does not call `playCue` directly. It uses the theme-aware helpers in
[moments.ts](../../../src/extension/ui/common/fx/moments.ts):

| Helper (app side) | Does |
| --- | --- |
| `playThemeSound(cue)` | `playCue(cue, {themePack: themeSoundPack()})` |
| `themeSoundPack()` | Active skin → its `SoundPack` (default skin → `bell`) |
| `announceMoment(eyebrow, title, {cue = 'reward'})` | Toast + burst + cue, queued after any visible toast |
| `celebrateMilestone(pct, anchor)` | 25/50/75 → `milestone`, 100 → `complete` |

### Pure building blocks (safe in Node)

| Export | Signature | Use |
| --- | --- | --- |
| `cueNotes` | `(pack, cue) => Note[]` | The notes, timing and loudness a cue plays |
| `cueGain` | `(settings, cue, {preview?}) => number` | Final gain, or `0` for silence |
| `resolvePack` | `(settings, themePack) => SoundPack` | The learner's pack, or the theme's pack |
| `CUE_EVENT` | `Record<SoundCue, SoundEvent \| null>` | Which settings row controls a cue |
| `CUE_LEVEL` | `Record<SoundCue, number>` | Built-in loudness per cue |
| `VOICES` | `Record<SoundPack, Voice>` | Synth recipes |
| `SOUND_PACK_IDS`, `SOUND_PACK_LABELS` | `SoundPack[]`, `Record<SoundPack, string>` | Picker order and names |
| `SOUND_EVENTS` | `SoundEvent[]` | Settings rows, in display order |
| `DEFAULT_SOUND_SETTINGS`, `DEFAULT_SOUND_EVENTS` | frozen objects | Defaults ([13.8](#138-settings-and-storage)) |
| `normalizeSoundSettings` | `(raw, legacy?) => SoundSettings` | Reads stored settings safely and migrates old keys |
| `normalizeVolume` | `(raw, fallback) => number` | A value from 0 to 1 in 5% steps, or the fallback |

### Types

`SoundCue`, `SoundEvent`, `SoundPack`, `Voice`, `Note`, `SoundEventSetting`, `SoundEventSettings`,
`SoundSettings` are all defined in [types.ts](../../../src/extension/ui/audio/types.ts).

### Settings panel

```ts
import {SoundSettingsPanel} from '../audio/sound-settings.tsx';

<SoundSettingsPanel
  settings={prefs.sound}                     // SoundSettings
  themePack={themeSoundPack()}               // shown as "Match theme (…)"
  buttonClassName={themeButton}              // host's button style for ▶
  onChange={(sound, message) => updatePrefs({sound}, {message})} />
```

---

## 13.3 Runtime flows

### Page start

```mermaid
sequenceDiagram
    participant Page as Page (panel / study / player)
    participant RC as useReadingComfort
    participant MO as useThemeMoments
    participant AU as audio/player.ts

    Page->>RC: load prefs (localStorage mirror, then chrome.storage.local "lectureNotesComfort")
    RC->>RC: normalizePrefs → prefs.sound = normalizeSoundSettings(raw.sound, legacy keys)
    Page->>MO: useThemeMoments(prefs)
    MO->>AU: configureAudio(prefs.sound)
    Note over AU: No AudioContext yet: it is created on the first sound only
```

### A study action earns XP

```mermaid
sequenceDiagram
    participant F as Feature (rate a card)
    participant XS as xp-store recordStudy
    participant MO as moments.ts
    participant AU as audio playCue
    participant MX as mixer
    participant C as cues
    participant E as engine

    F->>XS: recordStudy({type: 'card', ...})
    XS->>XS: award → outcomes
    alt outcomes include a toast (level-up, chest, achievement, quest, goal…)
        XS->>MO: announceMoment(eyebrow, title) (cue 'reward')
        MO->>AU: playCue('reward', {themePack})
    else only XP
        XS->>MO: playThemeSound('xp')
        MO->>AU: playCue('xp', {themePack})
    end
    AU->>MX: cueGain(settings, cue)
    alt gain is 0 (master off, event off or volume 0)
        AU-->>AU: return (silent)
    else
        AU->>MX: resolvePack(settings, themePack)
        AU->>C: cueNotes(pack, cue)
        AU->>E: renderNotes(VOICES[pack], notes, gain)
    end
```

A plain XP gain plays `xp`. An action that also earns a toast plays `reward` for each toast (at most two,
queued) and does not play `xp` on top.

### Watching a lecture

`celebrateMilestone` fires once per milestone, for watched progress only (seeks never count): 25/50/75%
play `milestone` and 100% plays `complete`. It is silent when **Celebrations & XP** is off. Theme sounds
can be on while celebrations are off; then clicks still tick but milestones stay silent.

### Changing a setting

```mermaid
sequenceDiagram
    actor L as Learner
    participant UI as SoundSettingsPanel
    participant TG as ThemeGallery
    participant RC as updatePrefs
    participant AU as audio
    participant O as Other open pages

    L->>UI: untick "XP gained"
    UI->>TG: onChange(next, "XP gained sound off")
    TG->>RC: updatePrefs({sound: next}, {message})
    RC->>RC: normalizePrefs, persist to chrome.storage.local + localStorage mirror
    RC->>AU: (re-render) useThemeMoments → configureAudio(next)
    RC-->>O: storage change → each page normalizes and calls configureAudio
    L->>UI: ▶ or release a slider
    UI->>AU: playCue(cue, {preview: true, settings: next})
```

Previews pass the new settings directly, so they play the new pack or volume before the stored prefs
have round-tripped.

---

## 13.4 Cues and events

A **cue** is what code asks to play. An **event** is a settings row that the learner can switch off and set a
volume for. `CUE_EVENT` in [mixer.ts](../../../src/extension/ui/audio/mixer.ts) maps one to the other.

| Cue | Event row | Played by | Musical shape ([cues.ts](../../../src/extension/ui/audio/cues.ts)) | Length* |
| --- | --- | --- | --- | --- |
| `click` | 👆 Button clicks | Any button, tab or `summary` press (`onPress` in moments.ts), at most one per 120 ms | One short note, an octave up | 0.05 s |
| `xp` | ✨ XP gained | `presentOutcomes` in [xp-store.ts](../../../src/extension/ui/common/fx/xp-store.ts) when XP is earned with no toast | Two-note "coin": a short note, then a fifth above | ~0.3–0.65 s |
| `milestone` | 🏁 Watch milestones | `celebrateMilestone(25 \| 50 \| 75)` | Three-note arpeggio of the pack's chord | ~0.2–1.5 s |
| `reward` | 🎁 Rewards | `announceMoment`: rank-up, level-up, chest, streak repaired or saved, daily goal, achievement, quest | Quick arpeggio that lands on a held three-note chord | ~0.9–1.9 s |
| `complete` | 🎓 Lecture complete | `celebrateMilestone(100)` | Slow climb (root → octave), then the whole chord rings | ~1.7–2.6 s |
| `error` | none (master only) | Reserved; nothing plays it yet | Two falling notes | 0.4 s |

\* Lengths depend on the pack's `decay`. The tests keep every cue at or under 2.6 s, keep
`xp` < `reward` < `complete` in length in every pack, and keep each cue's notes different from the others.

Each shape is built from the pack's three ratios `notes: [root, middle, top]`, so a cue keeps its shape in
every pack while the timbre, pitch and chord colour change.

---

## 13.5 Sound packs

A pack is a synth recipe (`Voice`) in [voices.ts](../../../src/extension/ui/audio/voices.ts):

| Field | Meaning |
| --- | --- |
| `wave` | Oscillator type: `sine` (pure), `triangle` (soft), `square` (retro), `sawtooth` (bright, buzzy) |
| `base` | Root pitch in Hz |
| `notes` | Chord ratios: major `[1, 1.25, 1.5]`, minor `[1, 1.2, 1.5]`, pentatonic `[1, 1.125, 1.5]`, open `[1, 1.5, 2]` |
| `decay` | Typical note length in seconds; the bigger cues scale from it |
| `cutoff` | Low-pass filter in Hz; lower is darker and softer |
| `detune` | Cents for a second, slightly detuned oscillator (chorus/warmth); `0` = none |

| Pack | Label | Wave | Base Hz | Chord | Decay | Used by themes |
| --- | --- | --- | --- | --- | --- | --- |
| `bell` | Bell | sine | 659 | major | 0.9 | scholar-ascent, wizarding-hall, default |
| `bright` | Bright chime | triangle | 784 | major | 0.5 | sunrise-sprint |
| `glass` | Glass | sine | 1047 | pentatonic | 1.1 | cosmic-desk, dark-prism |
| `noir` | Noir piano | triangle | 220 | minor | 0.7 | gotham-noir |
| `pluck` | Pluck | square | 523 | major | 0.22 | web-verse |
| `hum` | Hum | sawtooth | 147 | open | 0.8 | galactic-saber |
| `crystal` | Crystal | sine | 1175 | custom | 1.2 | winterfell-frost |
| `synth` | Synthwave | sawtooth | 330 | minor | 0.35 | neon-edgerunner, vice-horizon, sunset-heist |
| `taiko` | Taiko drum | sine | 98 | open | 0.45 | nichirin-ember |
| `koto` | Koto | triangle | 587 | pentatonic | 0.6 | matcha-sanctuary |
| `blip` | 8-bit blip | square | 880 | open | 0.14 | dualsense-pulse |
| `grace` | Golden chime | sine | 523 | open | 1.3 | erdtree-gold |
| `rune` | Rune | triangle | 196 | minor | 0.9 | cursed-indigo, leviathan-frost |
| `metal` | Metal | sawtooth | 247 | open | 0.3 | heavy-chrome |
| `lofi` | Lo-fi keys | triangle | 392 | minor | 0.7 | midnight-lofi |

The learner can override the pack in settings (**Style**). `'theme'` (the default) follows the active skin,
and the override applies on every theme.

---

## 13.6 Mixing and volume

All loudness rules are in [mixer.ts](../../../src/extension/ui/audio/mixer.ts), as pure code:

```text
gain = master volume × event volume × CUE_LEVEL[cue] × HEADROOM (0.55)
```

| `CUE_LEVEL` | click 0.35 · xp 0.6 · milestone 0.7 · reward 0.85 · complete 1 · error 0.6 |
| --- | --- |

`cueGain` returns `0` (silent) when:

- master sound is off, or the cue's event is off (unless `preview`)
- master volume × event volume is 0 (silent **even in preview**)

**Worked example.** With the defaults (master 60%, reward 90%), a reward plays at
`0.6 × 0.9 × 0.85 × 0.55 ≈ 0.25`, and a click plays at `0.6 × 0.4 × 0.35 × 0.55 ≈ 0.05`.

That gain goes into a master `GainNode`. Each note's envelope peaks at `note.gain` (≤ 1). Chords add up, and
a shared **compressor** keeps the sum from clipping (threshold −14 dB, ratio 4:1, 3 ms attack). This lets
sounds be clearly audible at 100% without distorting.

To change how loud one moment is **for everyone**, change `CUE_LEVEL`. To change it **for one learner**, use
the event slider. To change the overall ceiling, change `HEADROOM`.

---

## 13.7 Engine

[engine.ts](../../../src/extension/ui/audio/engine.ts) exposes one function, `renderNotes(voice, notes, gain)`. It knows nothing
about cues or settings.

```mermaid
flowchart LR
    subgraph PerNote["per note"]
        O1["Oscillator<br/>wave, freq"] --> ENV["Envelope gain<br/>12 ms attack → peak<br/>exp. decay to 'length'"]
        O2["Detuned osc<br/>(+detune cents)"] --> ENV
        O3["Octave partial<br/>(+1200 cents, ×0.5)<br/>only if freq < 220 Hz"] --> PG["×0.5"] --> ENV
    end
    ENV --> F["Low-pass filter<br/>voice.cutoff"] --> M["Master gain<br/>= cueGain"] --> CMP["Compressor<br/>(shared, created once)"] --> D["AudioContext.destination"]
```

| Behaviour | Detail |
| --- | --- |
| Lazy context | The `AudioContext` (or `webkitAudioContext`) is created on the first sound. Pages that never play a sound never create one. |
| Autoplay policy | Chrome starts a context `suspended` until the page has had a user gesture; the engine calls `resume()` every time. Sounds after a click (ratings, buttons) always play. A milestone on a page that has had no gesture yet may stay silent. |
| Low notes | Packs like `taiko` (98 Hz) and `hum` (147 Hz) get an octave partial so laptop speakers still carry them. |
| Clean-up | Each envelope disconnects when its last oscillator ends, and the filter and master disconnect after the cue's length + 0.5 s. |
| Failure | Everything is wrapped in `try/catch`: audio is decoration and must never break a page. |

---

## 13.8 Settings and storage

```ts
interface SoundSettings {
  enabled: boolean;                 // master switch
  volume: number;                   // 0–1, 5% steps
  pack: SoundPack | 'theme';        // 'theme' = follow the active skin
  events: Record<SoundEvent, {on: boolean; volume: number}>;
}
```

| Setting | Default | Notes |
| --- | --- | --- |
| `enabled` | **false** | Sound is opt-in. Nothing plays until the learner turns it on (previews excepted). |
| `volume` | 0.6 | Master |
| `pack` | `'theme'` | |
| `events.xp` | on, 0.7 | |
| `events.reward` | on, 0.9 | |
| `events.complete` | on, 1.0 | |
| `events.milestone` | on, 0.7 | |
| `events.click` | on, 0.4 | Quiet on purpose: it plays on every press |

**Where it is stored.** `prefs.sound` inside the reading prefs object (`lectureNotesComfort` in
`chrome.storage.local`, mirrored to `localStorage` for first paint; see [06 Storage](../backend/storage.md)).
Reading prefs are owned by [reading-prefs.ts](../../../src/extension/ui/common/reading-prefs.ts), which hands the raw value to
`normalizeSoundSettings`. The audio layer decides what valid sound settings are, and the app decides where
they are stored.

**Normalization** (`normalizeSoundSettings(raw, legacy)`):

| Input | Result |
| --- | --- |
| Missing or non-object | Defaults |
| `enabled` not a boolean | `legacy.sounds === true`, else `false` |
| Volume outside 0–1, NaN, junk | That field's default; valid values are rounded to 5% |
| Unknown `pack` | `'theme'` |
| Missing or partial event | Each missing field falls back to that event's default |

**Migration.** Versions before the audio layer stored flat `sounds: boolean` and `soundVolume: number` on
the prefs. They are passed as `legacy` and used only when `prefs.sound` does not have the field, so
new keys win. The old keys are dropped the next time prefs are saved.

---

## 13.9 Settings panel

**Where:** header **Themes** button → Themes dialog → **🔊 Theme sounds**. It is rendered by
[sound-settings.tsx](../../../src/extension/ui/audio/sound-settings.tsx) and mounted in [theme-gallery.tsx](../../../src/extension/ui/common/theme-gallery.tsx).

| Control | Shown | Behaviour |
| --- | --- | --- |
| 🔊 Theme sounds | always | Master switch |
| Master slider | when on | 0–100% in 5% steps; plays a `reward` preview on release |
| Style | when on | "Match theme (current pack)" or any of the 15 packs; plays a preview on change |
| One row per event | when on | Checkbox, icon, label + hint, volume slider (disabled when off), %, ▶ preview. Releasing the slider plays that event's cue |

The panel is **controlled**: it renders `settings` and reports every change through
`onChange(next, message?)`. `message` is a short status line ("Rewards sound off") that the host
announces in its `aria-live` region. The panel never reads or writes storage.

**Stable hooks for tests** (keep these when restyling):

| Selector | Element |
| --- | --- |
| `#theme-sounds` | master checkbox |
| `#theme-sound-volume` | master slider |
| `#theme-sound-pack` | style select |
| `[data-sound-event="xp"]` … | event rows (`data-on` = switch state) |
| `#theme-sound-xp`, `#theme-sound-reward`, … | event checkboxes |
| `.sound-settings` | panel root |

Accessibility: every slider has an `aria-label` or label text and an `aria-valuetext` (e.g. "70%"), and
every ▶ button has an `aria-label` ("Play Rewards sound").

---

## 13.10 Testing

| Test | Checks |
| --- | --- |
| [tests/unit/audio.test.js](../../../tests/unit/audio.test.js) | Every cue in every pack: 1–7 notes, ≤ 2.6 s, 80–4200 Hz, notes in time order. Cues have distinct shapes; xp < reward < complete in length. Every pack has a label. Mixer: off by default, master scales linearly, clicks quieter than big moments, event switch silences only its event, preview ignores switches but not volume 0, every event has a cue. Pack override. Settings: defaults, 5% rounding, fallbacks, unknown pack, legacy keys, new keys win over legacy. **Boundary rules** in both directions. |
| [tests/unit/theme-moments.test.js](../../../tests/unit/theme-moments.test.js) | Every theme names a pack that exists; `prefs.sound` defaults and legacy loading through `normalizePrefs` |
| [tests/e2e/theme-moments.e2e.test.js](../../../tests/e2e/theme-moments.e2e.test.js) | In a real browser: turn sounds on → 5 event rows → switch XP off and pick Taiko → stored `lectureNotesComfort.sound` reflects it. Writes `output/theme-sound-settings.png` |

```sh
node --test tests/unit/audio.test.js                      # the audio layer alone (fast)
node --test tests/e2e/theme-moments.e2e.test.js      # settings UI in Chromium
```

Tests cannot hear. After changing `voices.ts`, `cues.ts`, `mixer.ts` or `engine.ts`, **listen**: open
Themes, turn sounds on, press ▶ on each row, and try a few packs (at least a high one like `glass`, a low
one like `taiko` and a harsh one like `synth`).

---

## 13.11 Recipes

### Change how a moment sounds

Edit its `case` in [cues.ts](../../../src/extension/ui/audio/cues.ts). Keep it within the test limits. Make sure it still
sounds different from the other cues, and run `node --test tests/unit/audio.test.js`.

### Change how a theme sounds

Either point the theme at another pack in [moments-config.ts](../../../src/extension/ui/common/fx/moments-config.ts)
(`sound: 'koto'`), or tune the pack's recipe in [voices.ts](../../../src/extension/ui/audio/voices.ts). Tuning a recipe affects
every theme that uses the pack ([13.5](#135-sound-packs)).

### Add a sound pack

1. Add the id to `SoundPack` in [types.ts](../../../src/extension/ui/audio/types.ts).
2. Add a recipe to `VOICES` and a label to `SOUND_PACK_LABELS` in [voices.ts](../../../src/extension/ui/audio/voices.ts).
3. Optional: use it for a theme in `moments-config.ts`.
4. Run the tests: every cue is checked in the new pack automatically, and the picker lists it automatically.

### Add a cue (example: `streak`)

```mermaid
flowchart LR
    A["types.ts<br/>add 'streak' to SoundCue<br/>(+ SoundEvent if learners control it)"] --> B["cues.ts<br/>case 'streak': notes"]
    B --> C["mixer.ts<br/>CUE_EVENT + CUE_LEVEL"]
    C --> D["settings.ts<br/>SOUND_EVENTS order + DEFAULT_SOUND_EVENTS"]
    D --> E["sound-settings.tsx<br/>EVENT_COPY + EVENT_PREVIEW"]
    E --> F["App: playThemeSound('streak')<br/>where the moment happens"]
    F --> G["tests/unit/audio.test.js<br/>add to CUES; update e2e row count"]
```

TypeScript flags every `Record<SoundCue, …>` or `Record<SoundEvent, …>` you forget to update.

### Use recorded sound files instead of synthesis

Only [engine.ts](../../../src/extension/ui/audio/engine.ts) changes (plus where the files are shipped):

1. Put the files in `extension/sounds/<pack>/<cue>.ogg` and add them to the build's copied assets in
   [scripts/build.mjs](../../../scripts/build.mjs).
2. In the engine, `fetch(chrome.runtime.getURL(...))` → `decodeAudioData` once, cache the `AudioBuffer`, and
   play it through the same master gain → compressor chain. Keep the synth as a fallback.
3. **Licensing:** ship only **CC0 / public-domain** sounds, or sounds you made yourself. Record each file's
   source URL, author and licence in `extension/sounds/LICENSES.md`. Do not use "free to use" sounds whose
   terms are unclear, sounds from games or films, or anything that needs attribution you cannot show in the UI.
4. Keep the files short (≤ 2.6 s) and small (≤ 30 KB each) so the extension stays light.

### Change a default

Edit `DEFAULT_SOUND_SETTINGS` / `DEFAULT_SOUND_EVENTS` in [settings.ts](../../../src/extension/ui/audio/settings.ts). A new
default reaches only learners who have never changed that field; saved choices are kept. Think twice
before turning `enabled` on by default: sounds that play without asking annoy many learners during a
lecture.

---

## 13.12 Troubleshooting

| Symptom | Cause → fix |
| --- | --- |
| Nothing plays at all | Sound is **off by default**. Themes → tick **🔊 Theme sounds**. Check the master slider isn't 0%. |
| ▶ plays but real moments don't | That event's checkbox is off, or (for milestones and rewards) **Celebrations & XP** is off. |
| Milestone silent right after opening a page | Browser autoplay policy: no user gesture yet, so the AudioContext stays suspended. Any click fixes it. |
| One theme is much quieter | Low packs (`taiko`, `hum`, `rune`) carry less on laptop speakers. Raise that pack's level via `CUE_LEVEL`, or tune the voice's `base` or `cutoff`. |
| Crackle or distortion at 100% | Too many chord notes or `note.gain` too high. Lower the gains in `cues.ts` or `HEADROOM`; the compressor handles normal stacking. |
| Every card rating plays a sound | That's the `xp` cue. Turn **XP gained** off or lower it. |
| A pack choice "doesn't stick" | Check `normalizeSoundSettings`: an id not listed in `VOICES` falls back to `'theme'`. |
| Boundary test fails | Some file outside `src/extension/ui/audio` imports `src/extension/ui/audio/<internal>.ts`. Import from `src/extension/ui/audio/index.ts` instead. |

---

## 13.13 Invariants

1. No copyrighted audio. Today everything is synthesized; future files must be CC0 or self-made, with the
   licence recorded.
2. Sound is opt-in (`enabled: false` by default). Only the settings previews play before opt-in.
3. `playCue` never throws, and pages without sound never create an AudioContext.
4. The boundary rules in [13.1](#131-module-map-and-boundaries) hold, and the tests enforce them.
5. Every cue stays short (≤ 2.6 s) and in the 80–4200 Hz range. Bigger moments last longer than smaller ones.
6. Stored settings are always read through `normalizeSoundSettings`, and old keys keep loading.

## 13.14 Known limits and ideas

- `error` exists but nothing plays it yet.
- Settings are per Chrome profile, not per theme. A per-theme override would add `byTheme` to
  `SoundSettings` and leave the engine unchanged.
- No "quiet hours" or "mute while the lecture has audio" yet. Either one would be a rule in `mixer.ts`.
