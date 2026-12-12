# NoteStream — Developer Documentation

Welcome. This folder explains **how NoteStream works inside**, from the 10,000-ft view down to individual functions. It is written for a developer who has just cloned the repo and has never seen the code.

> **NoteStream** (shown as *Lecture Notes* in older docs) is a Chrome Manifest V3 extension. While a YouTube, Udemy or local video plays, it reads the captions, asks an AI model (Google Gemini or Chrome's built-in Gemini Nano) to write timestamped study notes, grabs useful screenshots, and then lets you study with Ask, quizzes, interview questions and spaced-repetition flashcards. Lecture content is stored locally in the browser. Account-enabled builds also connect to the NoteStream Console for workspace access.

The end-user guide is the root [README.md](../README.md). The older developer handoff is [project-handoff.md](project-handoff.md). Where these docs and the handoff disagree, these docs were written from the current code (see [Known drift](12-contributing.md#124-known-documentation-drift)).

## Reading order

| # | Document | What you learn | Level |
| --- | --- | --- | --- |
| 1 | [Overview](01-overview.md) | What the product does, tech stack, repo map, glossary | Start here |
| 2 | [Getting started](02-getting-started.md) | Install, build, load in Chrome, npm scripts, debugging | Setup |
| 3 | [Architecture (HLD)](03-architecture-hld.md) | Pages, layers, runtime contexts, data stores, communication | **HLD** |
| 4 | [Live notes pipeline](04-lld-live-notes-pipeline.md) | Side panel poll loop, caption merge, sections, AI job queue, screenshots | **LLD** |
| 5 | [AI layer](05-lld-ai-layer.md) | Engine routing, Gemini transport/retry/validation, Chrome built-in AI | **LLD** |
| 6 | [Storage & sync](06-lld-storage.md) | IndexedDB schema, record keys, chrome.storage keys, cross-page events | **LLD** |
| 7 | [Lecture sources](07-lld-lecture-sources.md) | YouTube, Udemy and local-video adapters, chapters, transcription (Whisper) | **LLD** |
| 8 | [Study Studio](08-lld-study-studio.md) | Ask retrieval, quiz/interview, flashcards (Leitner), weak topics, language backfill | **LLD** |
| 9 | [Exports](09-lld-exports.md) | PDF, HTML, Markdown, Notion ZIP, Anki TSV, Library ZIP | **LLD** |
| 10 | [Themes, FX & XP](10-lld-themes-fx-xp.md) | Reading comfort, theme skins, ambient canvas engine, celebrations, XP | **LLD** |
| 11 | [Testing & CI](11-testing.md) | Node tests, Playwright e2e, fixtures, mocks, CI | Quality |
| 12 | [Contributing guide](12-contributing.md) | Invariants you must not break, recipes, gotchas, known drift | Must read before a PR |
| 13 | [Audio layer](13-lld-audio.md) | Theme sounds: cues, packs, mixer, per-event volumes, settings | **LLD** |
| 14 | [Hindi audio (beta)](14-lld-hindi-audio.md) | NoteStream Player dub: caption lines, Chrome Translator / Gemini, Web Speech voice, timing | **LLD** |
| — | [NoteStream SaaS plan](plans/notestream-saas.md) | Company contracts, individual subscriptions, and workspace access | Architecture |
| — | [Console setup](../src/admin-console/backend/README.md) | Supabase, Docker, operator access and Razorpay setup | Operations |
| — | [Store listing](store-listing.md) | Chrome Web Store single purpose, permission justifications, data-use disclosures | Release |
| — | [Showcase website](../site/README.md) | The public walkthrough site in `site/`: structure, screenshots, Vercel deploy. Separate from the extension. | Marketing |

## One-picture summary

```mermaid
flowchart LR
    subgraph Sources["Lecture sources"]
        YT["YouTube watch page"]
        UD["Udemy lecture page"]
        LV["Local video<br/>(player.html)"]
    end

    subgraph Ext["NoteStream extension"]
        SP["Side panel<br/>(panel.html)"]
        SS["Study Studio<br/>(study.html)"]
        PDF["PDF preview<br/>(pdf-preview.html)"]
    end

    subgraph AI["AI engines"]
        GEM["Google Gemini API<br/>gemini-3.1-flash-lite"]
        NANO["Chrome built-in AI<br/>(Gemini Nano)"]
        WH["Whisper tiny<br/>(in-browser, WASM/WebGPU)"]
    end

    DB[("IndexedDB<br/>lecture-notes")]

    YT -- "captions, time, frames<br/>(chrome.scripting)" --> SP
    UD -- "captions, time, frames" --> SP
    LV -- "runtime messages" --> SP
    LV -- "audio" --> WH
    SP -- "caption sections" --> GEM
    SP -- "caption sections" --> NANO
    SP <--> DB
    SS <--> DB
    SS -- "questions, notes" --> GEM
    SS --> NANO
    SP --> PDF
    PDF <--> DB
```

## Conventions used in these docs

- File links are relative to the repo root, e.g. [src/extension/ui/features/panel/panel-store.ts](../src/extension/ui/features/panel/panel-store.ts).
- "Section" always means a **time bucket of captions** (30 s or 60 s), not a document heading.
- "Topic" means one AI-written note inside a section (a section has 0–2 topics).
- "Lecture ID" / `videoId` is the storage key for a lecture: a YouTube video id, `udemy:/course/...`, or `local:...`.
- Diagrams are [Mermaid](https://mermaid.js.org/). GitHub and VS Code (with the Markdown Mermaid extension) render them.
