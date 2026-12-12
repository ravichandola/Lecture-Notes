# NoteStream — Developer Documentation

How NoteStream works inside, from the whole system down to individual functions. Written for a developer who has just cloned the repo.

NoteStream is **two applications and a shared layer**, all under [src/](../src). The documentation follows the same split: every application has a **UI** part and a **backend** part.

```mermaid
flowchart TB
    subgraph SYS["System"]
        ARCH["architecture/<br/>system overview"]
    end

    subgraph EXT["Extension — src/extension"]
        direction LR
        EU["ui/<br/>live notes, Study Studio,<br/>exports, themes, audio"]
        EB["backend/<br/>AI, storage, sources,<br/>Hindi audio, account, worker"]
        EU --> EB
    end

    subgraph ADM["Admin console — src/admin-console"]
        direction LR
        AU["ui/<br/>console UI"]
        AB["backend/<br/>API, billing, database"]
        AU --> AB
    end

    subgraph SHR["Shared — src/shared"]
        DS["design system, icons"]
    end

    subgraph GDE["Guides"]
        G["overview, getting started,<br/>testing, contributing, handoff"]
    end

    ARCH --> EXT
    ARCH --> ADM
    EU -.-> DS
    AU -.-> DS
    EB -. "entitlements over HTTPS" .-> AB
    G -.-> SYS
```

## Start here

| If you want to… | Read |
| --- | --- |
| See the whole system and how the two apps connect | [System architecture](architecture/system-overview.md) |
| Set up, build and run | [Setup guide](../SETUP.md), [Getting started](guides/getting-started.md) |
| Know the rules before changing code | [Contributing](guides/contributing.md) |
| Understand what the product does and the repo map | [Overview](guides/overview.md) |

## Extension — [src/extension](../src/extension)

Start with the [extension hub](extension/README.md) (UI/backend diagram and build output) and the [extension architecture](extension/architecture.md) (pages, runtime contexts, data stores).

| Part | Document | You learn |
| --- | --- | --- |
| **UI** | [Live notes panel](extension/ui/live-notes-panel.md) | Side panel poll loop, caption merge, sections, AI job queue, screenshots |
| **UI** | [Study Studio](extension/ui/study-studio.md) | Ask retrieval, quizzes, flashcards (Leitner), weak topics, exams, review |
| **UI** | [Exports](extension/ui/exports.md) | PDF, HTML, Markdown, Notion ZIP, Anki TSV, Library ZIP |
| **UI** | [Themes, FX and XP](extension/ui/themes-fx-xp.md) | Reading comfort, skins, ambient effects, celebrations, XP |
| **UI** | [Audio](extension/ui/audio.md) | Theme sounds: cues, packs, mixer, settings |
| **Backend** | [AI layer](extension/backend/ai-layer.md) | Engine routing, Gemini transport and validation, Chrome built-in AI |
| **Backend** | [Storage](extension/backend/storage.md) | IndexedDB schema, record keys, `chrome.storage` keys, cross-page events |
| **Backend** | [Lecture sources](extension/backend/lecture-sources.md) | YouTube, Udemy, web and local video adapters, Whisper |
| **Backend** | [Hindi audio](extension/backend/hindi-audio.md) | Dub: translate lines, read aloud, timing |
| **Backend** | [Account integration](extension/backend/account-integration.md) | Sign-in, plans, feature gating, managed devices |
| **Backend** | [Service worker](extension/backend/service-worker.md) | Side panel, review badge, daily reminder |

## Admin console — [src/admin-console](../src/admin-console)

Start with the [console hub](admin-console/README.md).

| Part | Document | You learn |
| --- | --- | --- |
| **UI** | [Console UI](admin-console/ui/console-ui.md) | Screens, routing, state, theme, activity charts |
| **Backend** | [API](admin-console/backend/api.md) | Endpoints, sessions, origins, security headers, configuration |
| **Backend** | [Billing](admin-console/backend/billing.md) | Razorpay checkout, webhook, cancellation, failure behaviour |
| **Backend** | [Database](admin-console/backend/database.md) | Schema, plans, access model, functions, migrations, tests |
| **Operations** | [Console setup](../src/admin-console/backend/README.md) | Supabase, Docker, operator access, Razorpay settings |

## Shared — [src/shared](../src/shared)

| Document | You learn |
| --- | --- |
| [Design system](shared/design-system.md) | CSS tokens, themes, dialog, search, chart, select; load order; rules for changing shared code |

## Guides, plans and release

| Document | Purpose |
| --- | --- |
| [Overview](guides/overview.md) | Product, tech stack, repository map, glossary |
| [Getting started](guides/getting-started.md) | Install, build, load in Chrome, scripts, debugging |
| [Testing and CI](guides/testing.md) | Unit, backend, database and Playwright tests, fixtures, CI |
| [Contributing](guides/contributing.md) | Invariants you must not break, recipes, known drift |
| [Project handoff](guides/project-handoff.md) | The older developer handoff (where it disagrees, these docs follow the code) |
| [Store listing](guides/store-listing.md) | Chrome Web Store purpose, permissions, data use |
| [SaaS plan](plans/notestream-saas.md) | Company contracts, subscriptions, workspace access |
| [Other plans](plans/) | Exam planner, global review and reminders, gamification, managed AI |
| [Showcase website](../site/README.md) | The public site in `site/` (separate from both apps) |

## Where code and documents meet

| Source folder | Document |
| --- | --- |
| `src/extension/ui/features/panel` | [Live notes panel](extension/ui/live-notes-panel.md) |
| `src/extension/ui/features/{study,library,playlists}` and `src/extension/backend/study` | [Study Studio](extension/ui/study-studio.md) |
| `src/extension/ui/features/exports` | [Exports](extension/ui/exports.md) |
| `src/extension/ui/common`, `ui/styles` | [Themes, FX and XP](extension/ui/themes-fx-xp.md) |
| `src/extension/ui/audio` | [Audio](extension/ui/audio.md) |
| `src/extension/backend/platform/{ai,chrome-ai}`, `platform/gemini.ts` | [AI layer](extension/backend/ai-layer.md) |
| `src/extension/backend/database` | [Storage](extension/backend/storage.md) |
| `src/extension/backend/platform/{youtube,udemy,web,local}` | [Lecture sources](extension/backend/lecture-sources.md) |
| `src/extension/backend/platform/{translate,tts}`, `domain/dubbing.ts` | [Hindi audio](extension/backend/hindi-audio.md) |
| `src/extension/backend/platform/cloud` | [Account integration](extension/backend/account-integration.md) |
| `src/extension/backend/worker` | [Service worker](extension/backend/service-worker.md) |
| `src/extension/backend/domain` | [Storage](extension/backend/storage.md), [Study Studio](extension/ui/study-studio.md) |
| `src/admin-console/ui` | [Console UI](admin-console/ui/console-ui.md) |
| `src/admin-console/backend/server.mjs` | [API](admin-console/backend/api.md), [Billing](admin-console/backend/billing.md) |
| `src/admin-console/backend/database` | [Database](admin-console/backend/database.md) |
| `src/shared` | [Design system](shared/design-system.md) |
| `tests/` | [Testing and CI](guides/testing.md) |

## Conventions used in these docs

- File links are relative, so they work on GitHub and in your editor.
- "Section" means a **time bucket of captions** (30 s or 60 s), not a document heading. "Topic" is one AI-written note inside a section.
- "Lecture ID" / `videoId` is the storage key for a lecture: a YouTube video id, `udemy:/course/...`, or `local:...`.
- **UI** means code that draws or reacts to the user. **Backend** means everything else in that app: logic, data access, servers, database. A UI file may import backend code; never the reverse (enforced by [tests/unit/architecture.test.js](../tests/unit/architecture.test.js)).
- Diagrams are [Mermaid](https://mermaid.js.org/). GitHub and VS Code (with a Mermaid extension) render them.
- When a document and the code disagree, the code wins. Fix the document in the same pull request.
