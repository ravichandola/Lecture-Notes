# Contributing guide

## 12.1 Invariants — do not break these

| # | Invariant | Why | Where |
| --- | --- | --- | --- |
| 1 | IndexedDB name `lecture-notes` v1, stores `lectures`/`prints`, keyPath `[videoId, part]`, and every part-key format | Users' saved data | [history.ts](../../src/extension/backend/database/history.ts), [06-lld-storage.md](../extension/backend/storage.md) |
| 2 | Decode every stored value at read time; keep unknown records | Old installs have old shapes | [record-values.ts](../../src/extension/backend/database/record-values.ts) |
| 3 | Per-language isolation of notes, edits, practice, chat, misses, revision; shared captions, frames, progress | Language switch must never lose data | `languages[lang]` in panel-store |
| 4 | Every timestamp shown must come from a real caption row (cue-ID validation) | Trust / clickable sources | `validateNotes`, `validateAskResponse` |
| 5 | Injected functions are self-contained (no imports/closures) | `executeScript` serialises source | [platform/youtube](../../src/extension/backend/platform/youtube), [platform/udemy](../../src/extension/backend/platform/udemy) |
| 6 | Async work in the panel checks `tabRevision` / `target === session` before writing | No cross-tab contamination | `update()`, jobs |
| 7 | Screenshots, quiz picks, flashcard drafts never sent to an AI (only explicit "Explain screenshot") | Privacy promise | panel-store, [PRIVACY.md](../../PRIVACY.md) |
| 8 | Gemini key only in `chrome.storage.session` / memory | Privacy | `saveSessionKey`, `readGeminiSessionKey` |
| 9 | Root stubs `panel.html`, `study.html`, `player.html`, `library.html` keep forwarding to `extension/pages/` | Saved notes and bookmarks link to the old addresses | root stubs, `extension/pages/legacy-redirect.js`, [build.mjs](../../scripts/build.mjs) `runtimeAssets` |
| 10 | `src/domain` stays pure | Node tests import it directly | — |
| 11 | Locked sections (Helpful / personal note) are never auto-regenerated | User trust | `needsNotes` |
| 12 | Imports end in `.ts`/`.tsx`; only erasable TS syntax | Node runs sources via type stripping | [tsconfig.json](../../tsconfig.json) |
| 13 | Outside `src/extension/ui/audio/`, import only `src/extension/ui/audio/index.ts` (and `sound-settings.tsx` for the panel); `src/extension/ui/audio/` imports nothing from the app | One person can own and change audio safely | [13 Audio](../extension/ui/audio.md#131-module-map-and-boundaries), enforced by `tests/unit/audio.test.js` |
| 14 | Sound stays opt-in, and no copyrighted audio ships (synth only, or CC0/self-made files with the licence recorded) | Learner trust; legal | [13.13](../extension/ui/audio.md#1313-invariants) |

## 12.2 Recipes

### Add a new note language

```mermaid
flowchart LR
    A["languages.ts: add entry to LANGUAGES<br/>(label, nativeLabel, script, fontStack,<br/>exampleLabel, instruction)"] --> B["detectNoteLanguage:<br/>teach it the new language<br/>or it returns english/unknown"]
    B --> C["chrome-ai/prompt.ts: decide the Nano path<br/>(direct, or English + Translator)"]
    C --> D["revision.ts prompts<br/>(conceptPrompt / diagramPrompt wording)"]
    D --> E["tests: notes-language, note-language-guard,<br/>flashcards"]
```

`createLanguageMap` / `LANGUAGE_IDS` make storage, pickers and stats pick it up automatically.

### Add a new lecture provider (e.g. Coursera)

1. `manifest.json` → add the host permission.
2. [lecture-source.ts](../../src/extension/backend/domain/lecture-source.ts) → recognise the URL in `lectureId()`, add a prefix, extend `lectureSource()` and `videoLink()`.
3. `src/platform/<provider>/player.ts` → `read<Provider>Lecture(tabId, id)` returning the standard snapshot and `seek<Provider>Lecture`. Keep injected functions self-contained.
4. `panel-store.update()` and `jumpTo()` → dispatch by provider.
5. [frames.ts](../../src/extension/backend/platform/youtube/frames.ts) `inspectPlayer` → how to find the video element.
6. Self-check and tests (`tests/<provider>.test.js` with mocked DOM).

### Add a new AI task

1. Gemini: schema + instructions + validator in [gemini.ts](../../src/extension/backend/platform/gemini.ts) using `requestJson`.
2. Chrome AI: equivalent in [chrome-ai/prompt.ts](../../src/extension/backend/platform/chrome-ai/prompt.ts) using `promptNanoJson`.
3. Façade function in [ai/client.ts](../../src/extension/backend/platform/ai/client.ts) that calls `resolveExecutionEngine()` and dispatches.
4. Validate everything the model returns; never trust indexes or timestamps.
5. Unit test with `installMockEnv({geminiHandler})`.

### Add a new stored part

1. Pick a key `kind:<lang?>:<id?>` that doesn't collide with existing prefixes (`deleteLectureNotes` matches by prefix!).
2. Write via `writeHistory` (or `changeRevision` if it's read-modify-write and contended).
3. Add a decoder in `record-values.ts`.
4. Teach `listLectures()` if the Library should show stats, and `deleteLecture*` if it should be cleared.
5. Broadcast with `notifyHistoryChange` so other pages refresh.

### Add a theme skin

1. Add a tuple to `packs` in [theme-skins.ts](../../src/extension/ui/common/theme-skins.ts) and an entry in `SKIN_APPEARANCE`.
2. Add a `SceneConfig` in [scenes.ts](../../src/extension/ui/common/fx/scenes.ts) using existing modules (must pass `validateScene`).
3. Add `MOMENTS` styling in [moments-config.ts](../../src/extension/ui/common/fx/moments-config.ts), including its `sound` pack ([13.5](../extension/ui/audio.md#135-sound-packs)).

### Add or change a sound

Work only inside [src/extension/ui/audio/](../../src/extension/ui/audio/index.ts). The recipes for changing a moment's sound, adding a
pack, adding a cue and switching to recorded CC0 files are in [13.11](../extension/ui/audio.md#1311-recipes). Run
`node --test tests/unit/audio.test.js`, then **listen** with the ▶ buttons in Themes → 🔊 Theme sounds.
4. Run `theme-*.test.js` and `theme-contrast.e2e.test.js` (AA contrast).

## 12.3 Gotchas

| Symptom | Cause |
| --- | --- |
| Change in `src/` has no effect | You didn't `npm run build` and **Reload** the extension, or the lecture tab still has old injected state — refresh it. |
| Saved lectures "disappeared" after reinstall | Loaded from a different folder → new extension ID → new IndexedDB origin. |
| Notes never generate | No ready engine (`hasReadyAi()`), the section isn't eligible yet, `failure.until` is in the future, or section is before a `cleared:` cutoff. |
| Two panels fight | Each page has its own store; they sync only through IndexedDB + `BroadcastChannel`. Always broadcast after a write. |
| `executeScript` returns `null` | Page not ready, wrong video id, ad showing, or the function referenced something outside itself. |
| Gemini works in panel but not Studio | Key is in session storage; after a Chrome restart reconnect. |
| Whisper slow | No WebGPU → WASM, 1 thread. Upload subtitles or use a Gemini key. |
| PDF says expired | Print jobs live 1 hour. |
| A dropdown looks native or shows two arrows | It sets `appearance: none` or draws its own chevron. Remove both: [select.css](../../src/shared/design-system/select.css) themes every `<select>` ([10.7](../extension/ui/themes-fx-xp.md#107-themed-dropdowns)). Chrome < 135 always shows the native menu. |
| No sound at all | Theme sounds are off by default: Themes → 🔊 Theme sounds. More in [13.12](../extension/ui/audio.md#1312-troubleshooting). |
| XP badge gone from the header | **Celebrations & XP** is off and the header shows **✦ Show XP** instead; a brand-new profile with no progress shows nothing. |

## 12.4 Known documentation drift

The following were found while writing these docs from the code (December 2026). The code is the source of truth.

| Topic | Older docs say | Code does |
| --- | --- | --- |
| Auto screenshot policy | ≥ 14 s between attempts, skip if a frame within 45 s, max 40 frames ([project-handoff.md](project-handoff.md)) | ≥ 7 s between attempts, skip if a frame within 5 s (20 s when the section already has one), max 120 frames (`takeFrame`) |
| Udemy screenshots | "outside this implementation" (handoff) | Supported via `inspectPlayer(udemyPath)` (root README agrees) |
| Product name | "Lecture Notes" | Manifest name is **NoteStream** |
| Features not in the handoff | — | Local video player + Whisper, Chrome built-in AI engine and AI mode, ThemeFX, skins, celebrations, XP, audio layer with per-moment sounds |
| Library ZIP version | — | `buildLibraryZipBlob` defaults `version = '2.0.2'`; keep callers passing the manifest version |

## 12.5 Before you open a PR

- [ ] `npm run verify` passes locally.
- [ ] New logic in `src/domain` has unit tests.
- [ ] Storage changes keep old records readable (add a legacy fixture to a test).
- [ ] Any new model output is validated.
- [ ] Version bumped in **both** `manifest.json` and `package.json` if releasing.
- [ ] These docs updated if you changed a flow, a storage key or an invariant.
