# Extension

_Docs › Extension_

The Chrome (Manifest V3) extension in [src/extension](../../src/extension). It reads a lecture, writes notes with AI, and lets the learner study from them. Everything runs in the learner's browser.

> New here? Read the [system architecture](../architecture/system-overview.md) first for how the extension relates to the admin console, then [architecture](architecture.md) for this app's pages and layers.

## UI and backend inside the extension

```mermaid
flowchart TB
    subgraph UI["ui/ — what the learner sees"]
        direction TB
        PG["pages/<br/>panel, study, player,<br/>library, pdf-preview .html"]
        ST["styles/<br/>panel, study, player,<br/>playlists, theme-fx, tailwind"]
        FE["features/<br/>panel · study · player · library<br/>notes · exports · playlists · diagnostics"]
        CM["common/<br/>theme, reading prefs, skins,<br/>FX engine, XP, workspace gate"]
        AUD["audio/<br/>theme sounds"]
    end

    subgraph BE["backend/ — no drawing code"]
        direction TB
        DOM["domain/<br/>pure logic and types"]
        PLT["platform/<br/>ai · chrome-ai · youtube · udemy · web<br/>local · translate · tts · cloud"]
        DBS["database/<br/>IndexedDB access"]
        WRK["worker/<br/>service worker"]
    end

    PG --> FE
    ST --> PG
    FE --> CM
    FE --> AUD
    FE --> PLT
    FE --> DOM
    FE --> DBS
    PLT --> DOM
    DBS --> DOM
    WRK --> DOM
    WRK --> DBS
```

## Where each part is documented

### UI ([src/extension/ui](../../src/extension/ui))

| Area | Code | Document |
| --- | --- | --- |
| Side panel: live notes engine, caption merge, AI job queue, screenshots | `features/panel` | [Live notes panel](ui/live-notes-panel.md) |
| Study Studio: Ask, quizzes, flashcards, exams, review | `features/study`, `features/library`, `features/playlists` | [Study Studio](ui/study-studio.md) |
| Exports: PDF, HTML, Markdown, Notion, Anki, Library ZIP | `features/exports` | [Exports](ui/exports.md) |
| Themes, ambient effects, celebrations, XP | `common/`, `styles/` | [Themes, FX and XP](ui/themes-fx-xp.md) |
| Theme sounds | `audio/` | [Audio](ui/audio.md) |
| Shared tokens and widgets | [src/shared/design-system](../../src/shared/design-system) | [Design system](../shared/design-system.md) |

### Backend ([src/extension/backend](../../src/extension/backend))

| Area | Code | Document |
| --- | --- | --- |
| Engine routing, Gemini transport, Chrome built-in AI | `platform/ai`, `platform/gemini.ts`, `platform/chrome-ai` | [AI layer](backend/ai-layer.md) |
| IndexedDB schema, record keys, `chrome.storage` keys | `database/`, `platform/extension-api.ts` | [Storage](backend/storage.md) |
| YouTube, Udemy, web pages, local video, Whisper | `platform/youtube`, `udemy`, `web`, `local` | [Lecture sources](backend/lecture-sources.md) |
| Hindi dub: translate lines, read aloud, timing | `platform/translate`, `platform/tts`, `domain/dubbing.ts` | [Hindi audio](backend/hindi-audio.md) |
| Account, plans and feature access | `platform/cloud` | [Account integration](backend/account-integration.md) |
| Side panel opening, review badge, reminders | `worker/` | [Service worker](backend/service-worker.md) |
| Pure rules: review schedule, exam plan, XP, subtitles | `domain/` | [Storage](backend/storage.md), [Study Studio](ui/study-studio.md) |

## Build output

`npm run build` writes the unpacked extension to **`dist/extension/`**. That folder, not `src/`, is what Chrome loads.

```mermaid
flowchart LR
    subgraph src["src/extension + src/shared"]
        T["ui/features/**/*.tsx"]
        W["backend/platform/local/whisper-worker.ts"]
        B["backend/worker/background.ts<br/>ui/theme-init.ts"]
        TW["ui/styles/tailwind.css"]
        ST["ui/styles/*.css, fonts"]
        PG["ui/pages/*.html + legacy/"]
        MF["manifest.json"]
        SH["shared/design-system, icons"]
    end

    T -- "esbuild, ESM, splitting" --> BJ["build/*.js<br/>build/shared/chunk-*.js"]
    W --> BJ
    B -- "esbuild, IIFE" --> EJ["extension/background.js<br/>extension/theme-init.js"]
    TW -- "tailwind cli" --> EC["extension/styles/tailwind.css"]
    ST --> ES["extension/styles/"]
    PG --> EP["extension/pages/ + root stubs"]
    MF --> RM["manifest.json"]
    SH --> RS["shared/design-system, icons/"]
    NM["node_modules<br/>onnxruntime, ffmpeg"] --> BO["build/ort, build/ffmpeg"]

    subgraph dist["dist/extension — load this in Chrome"]
        BJ
        EJ
        EC
        ES
        EP
        RM
        RS
        BO
    end
```

The root stubs (`panel.html`, `study.html`, `player.html`, `library.html`) forward old saved links to `extension/pages/`; see [storage](backend/storage.md) for why those addresses are a compatibility contract.
