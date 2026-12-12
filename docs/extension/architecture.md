# Extension architecture (high-level design)

_Docs › Extension_

> This document covers the **extension** only. For how it relates to the admin console and the shared layer, see the [system architecture](../architecture/system-overview.md); for the UI and backend split inside the extension, see the [extension hub](README.md).

## 3.1 System context

NoteStream runs entirely inside the user's Chrome profile. The extension has no server of its own: its only optional contact with NoteStream's cloud is the account check described in [account integration](backend/account-integration.md).

```mermaid
flowchart TB
    User(["Learner"])

    subgraph Chrome["User's Chrome profile"]
        NS["NoteStream extension"]
        YT["youtube.com tab"]
        UD["udemy.com tab"]
        FS["Local video files<br/>(File System Access API)"]
        IDB[("IndexedDB +<br/>chrome.storage")]
        NANO["Chrome built-in AI<br/>(Gemini Nano, on-device)"]
    end

    GEM["Google Gemini API<br/>(user's own key)"]
    HF["Hugging Face CDN<br/>(Whisper model download)"]

    User --> NS
    NS -- "read captions, time,<br/>frames; seek" --> YT
    NS -- "read captions, time,<br/>frames; seek" --> UD
    NS -- "open / re-open files" --> FS
    NS <--> IDB
    NS -- "prompt APIs" --> NANO
    NS -- "HTTPS JSON (x-goog-api-key)" --> GEM
    NS -- "first-time model fetch" --> HF
```

**Trust boundaries**

- Captions and chapter titles are **untrusted input**. The prompts explicitly say so, and every model response is schema-validated and cue-checked before use.
- The Gemini key lives in `chrome.storage.session` (cleared when Chrome restarts), never in IndexedDB or exports.
- Screenshots, quiz answers and flashcard drafts never leave the device.

## 3.2 Runtime surfaces (containers)

An MV3 extension is made of several separate JavaScript contexts. Each NoteStream page is its own React app.

```mermaid
flowchart LR
    subgraph Worker["Service worker"]
        BG["extension/background.js<br/>side panel on icon click,<br/>review badge, daily reminder"]
    end

    subgraph Pages["Extension pages (chrome-extension://id/...)"]
        P["panel.html<br/>Side panel<br/>build/panel.js"]
        S["study.html<br/>Study Studio + Library<br/>build/study.js"]
        L["player.html<br/>Local video player<br/>build/player.js"]
        R["pdf-preview.html<br/>Print preview<br/>build/print.js"]
        LIB["library.html<br/>(redirect → study.html)"]
    end

    subgraph Injected["Injected into lecture tabs"]
        I1["YouTube reader<br/>(isolated world)"]
        I2["YouTube chapters<br/>(MAIN world)"]
        I3["Udemy reader<br/>(isolated world)"]
        I4["Frame grabber"]
    end

    subgraph Workers["Web worker"]
        W["build/whisper-worker.js<br/>Whisper ASR"]
    end

    P -- "executeScript" --> I1
    P -- "executeScript" --> I2
    P -- "executeScript" --> I3
    P -- "executeScript" --> I4
    P -- "chrome.tabs.sendMessage<br/>notestream:local-*" --> L
    L -- "postMessage" --> W
    P -- "open tab ?video=&lang=&tab=" --> S
    P -- "open tab ?job=" --> R
    S -- "open tab ?job=" --> R
```

| Surface | Entry source | Responsibility |
| --- | --- | --- |
| **Service worker** | [src/extension/backend/worker/background.ts](../../src/extension/backend/worker/background.ts) | Makes the toolbar icon open the side panel. Keeps the review badge current ([review-badge.ts](../../src/extension/backend/worker/review-badge.ts)) and runs the opt-in daily reminder ([reminders.ts](../../src/extension/backend/worker/reminders.ts)). See [8.8](ui/study-studio.md#88-review-badge-and-reminders). |
| **Side panel** | [panel.tsx](../../src/extension/ui/features/panel/panel.tsx) + [panel-store.ts](../../src/extension/ui/features/panel/panel-store.ts) | The live engine: polls the active tab every second, merges captions, queues AI jobs, captures frames, saves history. |
| **Study Studio** | [study.tsx](../../src/extension/ui/features/study/study.tsx) | Library sidebar, Notes reader, Ask, Interview, Quiz, Flashcards for any saved lecture. Also backfills notes in another language. |
| **NoteStream Player** | [player.tsx](../../src/extension/ui/features/player/player.tsx) | Plays local files, loads/creates subtitles, transcribes, answers the panel's `local-read/seek/frame` messages. |
| **PDF preview** | [print.tsx](../../src/extension/ui/features/exports/print.tsx) | Reads a print job from IndexedDB and opens the print dialog. |
| **Whisper worker** | [whisper-worker.ts](../../src/extension/backend/platform/local/whisper-worker.ts) | Speech-to-text off the main thread. |
| **theme-init** | [theme-init.ts](../../src/extension/ui/theme-init.ts) | Synchronous script in every page `<head>`: applies theme from a `localStorage` mirror before first paint. |

## 3.3 Layered architecture

```mermaid
flowchart TB
    subgraph L4["Presentation — src/features/*  (React)"]
        F1["panel"] ~~~ F2["study"] ~~~ F3["player"] ~~~ F4["library"] ~~~ F5["notes"] ~~~ F6["exports"] ~~~ F7["diagnostics"]
    end
    subgraph L3["Cross-cutting UI — src/ui/*"]
        U1["theme + reading prefs"] ~~~ U2["skins + seasonal"] ~~~ U3["ThemeFX engine"] ~~~ U4["moments"] ~~~ U6["audio (src/extension/ui/audio)"] ~~~ U5["XP store"]
    end
    subgraph L2["Platform adapters — src/platform/*"]
        A1["ai/router + client"] ~~~ A2["gemini.ts"] ~~~ A3["chrome-ai/*"] ~~~ A4["youtube/*"] ~~~ A5["udemy/*"] ~~~ A6["local/*"] ~~~ A7["storage/*"]
    end
    subgraph L1["Domain — src/domain/*  (pure)"]
        D1["lecture types"] ~~~ D2["timeline + transcript"] ~~~ D3["languages"] ~~~ D4["lecture-source"] ~~~ D5["review-schedule"] ~~~ D6["subtitles"] ~~~ D7["playback-notes"]
    end
    L4 --> L3 --> L2 --> L1
    L4 --> L2
    L4 --> L1
```

| Layer | Rule |
| --- | --- |
| **Domain** | No `chrome.*`, no DOM, no network. Deterministic functions + types. Imported by Node tests directly. |
| **Platform** | The only place that knows about Chrome APIs, site DOM selectors, Gemini HTTP, IndexedDB. Each function is small and returns domain types. |
| **UI** | Theme/FX/XP shared by all pages. Audio is its own module in `src/extension/ui/audio/` with one public entry ([13 Audio](ui/audio.md)). |
| **Features** | Screens and their state. May call platform + domain + ui. |

## 3.4 Key end-to-end flow: watching a lecture

```mermaid
sequenceDiagram
    autonumber
    actor U as Learner
    participant SW as Service worker
    participant P as Side panel (panel-store)
    participant T as Lecture tab (injected)
    participant AI as AI client (Gemini / Nano)
    participant DB as IndexedDB

    U->>SW: Click toolbar icon
    SW-->>P: Chrome opens side panel
    P->>DB: readHistory(videoId) — restore saved notes, frames, view
    loop every 1 s (and on tab events)
        P->>T: executeScript(inspectPage)
        T-->>P: time, paused, ad, transcript rows, cues, rolling captions
        P->>P: merge captions → sections (30/60 s)
        P->>DB: checkpoint: progress + rows:{bucket}
        alt section eligible and AI ready
            P->>AI: generateSectionNotes(rows, headings, chapter, language)
            AI-->>P: validated topics (cue IDs → timestamps)
            P->>DB: notes:{lang}:{section}
            P-->>P: BroadcastChannel "notes-updated"
        end
        opt auto screenshots on
            P->>T: grab frame (canvas or captureVisibleTab)
            P->>DB: frame:{second}
        end
        P-->>U: re-render, auto-scroll to the current topic
    end
```

## 3.5 Data stores at a glance

```mermaid
flowchart LR
    subgraph IDB1["IndexedDB: lecture-notes v1"]
        LS[("lectures<br/>key [videoId, part]<br/>index: video")]
        PR[("prints<br/>key id<br/>index: expiry")]
    end
    subgraph IDB2["IndexedDB: notestream-local-handles v1"]
        HS[("handles<br/>key videoId → FileSystemFileHandle")]
    end
    subgraph CS["chrome.storage"]
        SL["local: lectureNotesComfort,<br/>aiMode, notestreamProgress2"]
        SE["session: geminiKey"]
    end
    LSM["localStorage:<br/>lecture-notes-comfort (mirror),<br/>notestream-player-prefs"]
```

Full schema: [Storage & sync](backend/storage.md).

## 3.6 Cross-page communication

| Channel | Type | Producers → Consumers | Purpose |
| --- | --- | --- | --- |
| `lecture-notes-library` | `BroadcastChannel` | any page → all pages | `notes-updated`, `revision-updated`, `study-updated`, `frames-cleared`, `deleted`. Each message carries `origin` so a page ignores its own echoes. |
| `notestream-sidepanel` | `BroadcastChannel` | panel ↔ player | `panel-opened`, `panel-closed`, `panel-ping`, `panel-close` (player shows whether the panel is open and can close it). |
| `chrome.tabs.sendMessage` | runtime message | panel → player tab | `notestream:local-read`, `notestream:local-seek`, `notestream:local-frame`. |
| `chrome.storage.onChanged` | storage event | any → any | AI mode, Gemini key, reading prefs, XP stay in sync across pages. |
| `navigator.locks` (`notestream-xp`) | Web Lock | any | Serialises XP read-modify-write across pages. |
| URL params | navigation | panel → study / print | `study.html?video=&lang=&tab=`, `pdf-preview.html?job=`, `player.html?video=&t=`. |

## 3.7 Cross-cutting design decisions

| Decision | Why |
| --- | --- |
| **Polling (1 s) instead of content scripts** | No persistent content script means no work on pages where the panel is closed, and readers are re-injected fresh each tick. Injected functions must be self-contained (no closures). |
| **One store, many languages** | Captions, frames and timing are shared; notes, edits, practice, chat and revision are per language (`notes:<lang>:…`). Switching language never destroys other languages. |
| **Append-only, part-keyed records** | Each piece of a lecture is its own IndexedDB record, so writes are small and concurrent pages rarely conflict. Progress writes merge `watchedThrough` with `max`. |
| **Model output is never trusted** | JSON schema in the request + decoder/validator on the response + cue-ID check + language check. |
| **Graceful degradation** | No key → Chrome AI; no Chrome AI → captions/screenshots/flashcards still work. No transcript → rolling captions. No canvas readback → `captureVisibleTab`. |
| **Stable page URLs** | Pages live in `extension/pages/`. Older saved notes and bookmarks point at the former root addresses, so `panel.html`, `study.html`, `player.html` and `library.html` remain at the extension root as tiny stubs that forward (keeping `?query` and `#hash`) via `extension/pages/legacy-redirect.js`; `library.html` then redirects on to `study.html`. |

## 3.8 Deployment

```mermaid
flowchart LR
    Dev["Developer"] -- "git push / PR" --> GH["GitHub"]
    GH -- "Actions: ci.yml" --> CI["ubuntu-latest<br/>Node 22, npm ci,<br/>playwright chromium,<br/>npm run verify"]
    Dev -- "npm run package" --> ZIP["dist/NoteStream-Chrome-x.y.z.zip"]
    ZIP -- "upload" --> CWS["Chrome Web Store"]
    ZIP -- "unzip + Load unpacked" --> Users["Side-loaded users"]
```

Version lives in **both** [`src/extension/manifest.json`](../../src/extension/manifest.json) and `package.json` — bump both. `npm run build` produces the unpacked extension in `dist/extension/`.
