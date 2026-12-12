# Overview

## What the product does

NoteStream turns a lecture video into study material **while you watch it**.

| Capability | Where it lives | Needs AI? |
| --- | --- | --- |
| Collect captions from YouTube / Udemy / a local file | Side panel | No |
| Write timestamped notes per 30–60 s section, in **Hinglish**, **English** or **Hindi** | Side panel | Yes |
| Auto-follow the note that matches the playback position | Side panel | No |
| Capture useful video frames (slides, diagrams) automatically or manually | Side panel | No |
| Edit, rate, regenerate, rewrite, translate notes; add personal notes | Side panel | Partly |
| Ask questions grounded in the lecture | Study Studio | Yes |
| Generate quizzes and interview questions | Study Studio | Yes |
| Spaced-repetition flashcards + weak topics, and **Review all** across lectures | Study Studio | No |
| Due-count badge on the toolbar icon and an opt-in daily review reminder | Service worker | No |
| Lecture Library (search, sort, bulk export, delete) | Study Studio | No |
| Export to PDF, HTML, Markdown, Notion ZIP, Anki TSV | Panel + Studio | No |
| Local video player with subtitles upload or in-browser transcription | `player.html` | Optional |
| Hindi audio (beta): captions translated and read aloud in Hindi at a natural pace; the video waits for long lines | `player.html` | Translator or Gemini |
| Themes, ambient animations, celebrations, XP/streaks | All pages | No |

Two AI engines are supported and chosen automatically:

- **Gemini API** — user pastes their own Google AI Studio key. Fast, best quality.
- **Chrome built-in AI (Gemini Nano)** — on-device, no key, slower, English-first.

## Tech stack

| Concern | Choice |
| --- | --- |
| Platform | Chrome extension, **Manifest V3**, Chrome ≥ 114 |
| UI | **React 19** (function components + hooks), no router |
| Language | **TypeScript** (strict), TSX; tests are plain JS |
| State in the panel | Hand-written external store + `useSyncExternalStore` |
| Styling | Hand-written CSS in `src/extension/ui/styles/` + **Tailwind v4** (`src/extension/ui/styles/tailwind.css` → built into `dist/extension`) |
| Bundler | **esbuild** (ESM with code-splitting for pages; IIFE for the service worker / theme bootstrap) |
| Persistence | IndexedDB, `chrome.storage.local`, `chrome.storage.session`, `localStorage` mirror |
| On-device speech-to-text | `@huggingface/transformers` (Whisper tiny, ONNX Runtime Web: WebGPU or WASM) |
| Tests | `node --test` + **Playwright (`playwright-core`)** driving real Chromium with the unpacked extension |
| CI | GitHub Actions → `npm run verify` |

The extension itself needs **no backend server** (the separate [admin console](../admin-console/README.md) only decides which features a signed-in account may use; see the [system architecture](../architecture/system-overview.md)). Its only network calls are: the Gemini API (when the user connects a key), Hugging Face model download for Whisper (first local transcription without a key), and the lecture websites themselves.

## Repository map

```text
LectureNotes/
├── src/                          # ALL application code
│   ├── extension/                # Chrome extension (MV3)
│   │   ├── manifest.json
│   │   ├── ui/                   # everything the user sees
│   │   │   ├── pages/            # HTML entry pages (+ legacy/ stubs for old saved links)
│   │   │   ├── styles/           # CSS only (panel, study, player, theme-fx, tailwind source, fonts)
│   │   │   ├── features/         # React screens + stores: panel, study, player, library, notes, exports…
│   │   │   ├── common/           # theme, reading prefs, skins, FX engine, XP
│   │   │   ├── audio/            # theme sounds (own module, see doc 13)
│   │   │   └── theme-init.ts     # runs before paint to avoid theme flash
│   │   └── backend/              # logic with no UI
│   │       ├── domain/           # Pure logic + types. No chrome.*, no DOM.
│   │       ├── platform/         # Chrome APIs, YouTube/Udemy/web readers, Gemini, Chrome AI, Whisper, TTS
│   │       ├── database/         # IndexedDB access + record decoders
│   │       ├── study/            # Study data builders: library notes, flashcards, global review deck, exam data
│   │       └── worker/           # service worker: side panel, review badge, daily reminder
│   ├── admin-console/            # Account, billing and operator console
│   │   ├── ui/                   # index.html, css/, js/
│   │   └── backend/              # server.mjs (API, Razorpay) + database/supabase (migrations, config, templates)
│   └── shared/                   # design-system (CSS/JS used by both UIs) and icons
├── tests/                        # unit/, e2e/, backend/, console-e2e/, database/
├── scripts/                      # build.mjs (writes dist/extension), app/console helpers
├── deploy/                       # Dockerfile, compose.yaml, .env.saas.example
├── site/                         # public showcase website
├── docs/                         # Developer docs + store-assets/
├── README.md, PRIVACY.md
├── dist/                         # (git-ignored) dist/extension = the unpacked extension; release ZIP
└── output/                       # (git-ignored) screenshots/reports from e2e runs
```

### Dependency direction (important)

```mermaid
flowchart TD
    features["src/features/*<br/>(React screens, stores)"] --> platform["src/platform/*<br/>(Chrome APIs, sites, AI, DB)"]
    features --> ui["src/ui/*<br/>(theme, FX, XP)"]
    features --> domain["src/domain/*<br/>(pure types + logic)"]
    platform --> domain
    ui --> platform
    ui --> domain
    ext["src/extension/*<br/>(worker, theme-init)"] --> ui
    ext --> platform
    ext --> domain
```

The worker also imports `backend/study/global-deck.ts` so the badge counts exactly what Review all shows. That module and what it imports must stay free of React and the DOM. Never import `ui/common/fx/xp-store.ts` (or anything under `ui/`) into the worker; `tests/unit/architecture.test.js` fails if backend code imports UI.

`domain` must never import from `platform`, `features` or `ui`. That keeps it runnable in Node tests without a browser.

## Glossary

| Term | Meaning |
| --- | --- |
| **Lecture ID / videoId** | Storage key of a lecture. YouTube: `dQw4w9WgXcQ`. Udemy: `udemy:/course/<slug>/learn/lecture/<n>`. Local: `local:<slug>-<size36>-<mtime36>`. See [lecture-source.ts](../../src/extension/backend/domain/lecture-source.ts). |
| **CaptionRow** | `{start: seconds, text}` — the universal caption unit. |
| **Transcript / cues / captions** | Three caption sources on YouTube: rendered *transcript panel* rows, *text-track cues*, and *rolling on-screen captions*. Merged into `rows`. |
| **Section** | A time bucket of captions that gets one AI call. 30 s without chapters; inside a chapter: first 30 s, then 60 s buckets. See [timeline.ts](../../src/extension/backend/domain/timeline.ts). |
| **Topic** | One note (heading, explanation, cited points, optional terms/takeaway/code/example/diagram). |
| **Cue ID** | Index into the caption rows sent to the model. The model must cite cue IDs; the validator maps them back to real timestamps. |
| **Scope** | `follow` (= "Up to playback") or `all` (= "Full lecture"). |
| **Engine** | `gemini`, `chrome` (built-in AI) or `none`. |
| **Part** | Second half of the IndexedDB compound key, e.g. `notes:hindi:120`. |
| **Lock** | A section marked *Helpful* or with personal notes is never auto-regenerated. |
| **Skin** | One of 19 decorative theme packs (optional, on top of Light/Sepia/Dark). |
| **Sound pack** | A synth timbre (bell, koto, taiko, synthwave…) that a skin uses for its sounds. The learner can override it. See [13 Audio](../extension/ui/audio.md). |
| **Cue / sound event** | A *cue* is a sound the code asks for (`xp`, `reward`, `complete`, `milestone`, `click`). An *event* is the settings row that switches a cue on or off and sets its volume. |
| **ThemeFX** | Canvas ambient animation engine behind the UI. |
