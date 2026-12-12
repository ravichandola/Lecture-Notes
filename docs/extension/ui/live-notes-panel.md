# Live notes pipeline (side panel)

_Docs › Extension › UI_

The side panel is the heart of NoteStream. Almost all of its logic lives in one module:
[src/extension/ui/features/panel/panel-store.ts](../../../src/extension/ui/features/panel/panel-store.ts) (~1600 lines). The React UI in
[panel.tsx](../../../src/extension/ui/features/panel/panel.tsx) only renders `getSnapshot()` and calls exported actions.

## 4.1 Store pattern

```mermaid
flowchart LR
    subgraph Store["panel-store.ts (module singletons)"]
        ST["sessions: Map (tabId:videoId → PanelSession)<br/>session (current)<br/>key, aiState, aiJobs, regenJob"]
        CV["createView()<br/>→ immutable PanelView"]
        PUB["publish()"]
    end
    UI["panel.tsx<br/>useSyncExternalStore(subscribe, getSnapshot)"]
    ACT["Exported actions<br/>connect, selectLanguage, jumpTo,<br/>takeFrame, regenerateSection, exportNotes, ..."]

    UI -- "user events" --> ACT
    ACT -- "mutate state" --> ST
    ST --> PUB --> CV
    CV -- "notify listeners" --> UI
```

- **All mutable state is module-level.** `publish()` rebuilds a fresh `view` object and notifies React. Never mutate `view` directly.
- Up to **6 sessions** are cached (LRU). A session key is `tabId:videoId`, so the same video in two tabs is two sessions.
- `startPanel()` wires everything and returns a cleanup function.

### PanelSession (per tab + lecture)

| Field group | Fields | Meaning |
| --- | --- | --- |
| Identity | `id`, `tabId`, `videoId`, `lecture` | Current playback snapshot (`time`, `duration`, `paused`, `ended`, `seeking`, `ad`) |
| Progress | `watchedThrough`, `pausedAt` | Furthest position reached (not counting seeks); when the pause began |
| Captions | `transcript`, `cues`, `captions`, `archivedRows`, `rows`, `savedRows` | Raw sources, restored rows, merged result, and what has already been saved |
| Chapters | `chapters`, `chapterSource`, `nextChapterCheck`, `chapterChecks` | `native` > `panel` > `description` |
| Languages | `language`, `languages[lang]` | Per-language `summaries`, `edits`, `undo`, `regenErrors`, `practice`, `archive`, `revision`, `notesClearedUntil`, `failure` |
| Frames | `frames`, `autoFrames`, `frameBusy`, `frameAttemptAt`, `captureQueued`, … | Screenshot state |
| View | `scope` (`follow`/`all`), `selectedChapter` | Persisted in the `view` record |

## 4.2 Startup

```mermaid
sequenceDiagram
    autonumber
    participant UI as panel.tsx
    participant S as panel-store
    participant CS as chrome.storage
    participant R as ai/router
    participant C as chrome.tabs

    UI->>S: startPanel()
    S->>CS: session.get("geminiKey")
    S->>R: getAiRuntimeState(key) — probe Chrome AI, read aiMode
    S->>CS: storage.onChanged.addListener (aiMode, geminiKey)
    S->>C: tabs.onActivated / onUpdated / onRemoved listeners
    S->>S: open BroadcastChannel("lecture-notes-library")
    S->>S: update() now, then setInterval(update, 1000)
```

`tabRevision` is bumped on every navigation event. Every async step in `update()` checks `revision !== tabRevision` and bails out, so a stale read can never write into a new tab's session.

## 4.3 The poll loop — `update()`

```mermaid
flowchart TD
    A(["tick (1 s) or tab event"]) --> B{"already reading?"}
    B -- yes --> B1["refreshRequested = true"] --> Z
    B -- no --> C["tabs.query active tab"]
    C --> D["lectureId(url)<br/>YouTube / Udemy / local"]
    D --> E{"id found?"}
    E -- "no, but active tab is an<br/>extension page" --> E1["keep previous lecture tab<br/>if it still shows the same video"]
    E1 --> F
    E -- yes --> F["selectSession(tab, id)<br/>create/restore PanelSession,<br/>restoreHistory() once"]
    E -- "no" --> Z1["no session → publish()"] --> Z
    F --> G["await historyReady"]
    G --> H["Read playback by provider:<br/>readLecture / readUdemyLecture /<br/>readLocalLecture"]
    G --> H2["readChapters (YouTube only,<br/>2.5 s backoff then 15 s,<br/>stop once native)"]
    H --> I{"snapshot valid<br/>and same id?"}
    I -- no --> Z1
    I -- yes --> J["updateSources(): merge captions"]
    J --> K["update lecture, watchedThrough<br/>(ignore ads and seeks)"]
    K --> L{"paused?"}
    L -- yes --> L1["set pausedAt;<br/>cancel LIVE AI jobs only"]
    L -- no --> L2["pausedAt = 0"]
    L1 --> M
    L2 --> M["publish()"]
    M --> N["checkpoint() — save progress + rows"]
    M --> O["summarizeReady() — start AI jobs"]
    M --> P["takeFrame() — auto screenshot"]
    N --> Z(["finally: reading=false;<br/>rerun if refreshRequested"])
    O --> Z
    P --> Z
```

**Error handling:** transient script errors (tab closed, frame removed, bfcache…) are counted in `pollFailStreak`. The UI only shows *"Could not read this YouTube tab"* after 5 consecutive failures, so a single hiccup is invisible.

## 4.4 Caption merging — `updateSources()`

YouTube exposes up to three caption sources with different quality:

| Source | Origin | Quality | Coverage |
| --- | --- | --- | --- |
| `transcript` | Rendered "Show transcript" panel rows | Best (clean, timed) | Full video, if the user opened the panel |
| `cues` | `video.textTracks` cues | Good | Full if `fullTrack` (last cue within 30 s of the end) |
| `captions` | Rolling on-screen caption DOM, sampled by a collector that lives in the page's isolated world | Noisy | Only what has been displayed |

```mermaid
flowchart LR
    T["transcript"] --> M1
    C["cues"] -- "drop rows within 8 s<br/>of a transcript row" --> M1
    R["rolling captions"] -- "drop rows covered by transcript (8 s)<br/>then by cues (3 s, or 8 s if fullTrack)" --> M1
    M1["current = cleanRows(transcript + cues' + live')"] --> M2
    A["archivedRows<br/>(restored from IndexedDB)"] -- "fill gaps not in current" --> M2
    M2["rows = cleanRows(current + archive')"] --> OUT["session.rows"]
```

- `mergeCaptions()` replaces an earlier partial line when a newer line at the same start extends it.
- `cleanRows()` ([transcript.ts](../../../src/extension/backend/domain/transcript.ts)) de-duplicates by `start:text`, trims whitespace, drops invalid times and sorts.
- After the first 2 rows, Chrome's `LanguageDetector` (if present) detects the spoken language once (`detectedLanguage`).

## 4.5 Sections — turning rows into AI work units

Defined in [timeline.ts](../../../src/extension/backend/domain/timeline.ts):

```mermaid
flowchart TD
    A["sectionAt(chapters, t)"] --> B{"chapter at t?"}
    B -- no --> C["start = floor(t/30)*30<br/>limit = start + 30"]
    B -- yes --> D{"t < chapter.start + 30?"}
    D -- yes --> E["start = chapter.start<br/>limit = min(start+30, chapter.end)"]
    D -- no --> F["start = chapter.start + 30 + floor((t - chapter.start - 30)/60)*60<br/>limit = min(start+60, chapter.end)"]
```

Example, chapter "Binary Trees" from 120 s to 400 s → sections `120–150`, `150–210`, `210–270`, `270–330`, `330–390`, `390–400`.

> Raw caption **storage** (`rows:<n>`) always uses fixed 30 s buckets from `makeSections(rows)` with no chapters. Note sections use chapters. Don't confuse the two.

### Section state (what the UI shows)

```mermaid
stateDiagram-v2
    [*] --> captions: rows exist, no AI ready
    [*] --> waiting: rows exist, AI ready
    captions --> waiting: AI connected
    waiting --> pending: summarizeReady() picks it
    pending --> ready: topics.length > 0
    pending --> skipped: topics = [] (no learning content)
    pending --> waiting: job failed / aborted (restore previous)
    ready --> pending: captions grew (signature changed) and not locked
    ready --> pending: Regenerate
    ready --> skipped: Delete section
    waiting --> skipped: Clear all (cutoff)
```

## 4.6 Eligibility — when may a section be summarised?

`isSectionEligible()` (exported for tests):

```mermaid
flowchart TD
    A["section"] --> W{"watchedThrough ≥ limit + 2 s?<br/>(fully watched)"}
    A --> P{"player paused<br/>(and not ended)?"}
    P -- yes --> PW["eligible only if fully watched<br/>(backfill keeps working, no live notes)"]
    P -- no --> O{"any of:"}
    O --> O1["scope = all (Full lecture)"]
    O --> O2["video ended"]
    O --> O3["fully watched"]
    O --> O4["active section AND paused ≥ 6 s ago"]
    O --> O5["active section AND ≥ 2 rows AND<br/>caption span ≥ 5 s"]
    O1 & O2 & O3 & O4 & O5 --> YES(["eligible"])
```

And `needsNotes()` decides whether an eligible section actually needs (re)work:

| Condition | Result |
| --- | --- |
| Section locked (Helpful / personal note) | No |
| No summary yet | Yes |
| Summary pending | No |
| Same caption `signature` as when summarised | No |
| New rows appeared **before** the old first row | Yes |
| New rows appeared after the old last row (> 10 s for the active section, > 1 s otherwise) | Yes |

Also skipped: sections before `notesClearedUntil` (after **Clear all**), ads, seeks, and while `failure.until` is in the future.

## 4.7 AI job queue — `summarizeReady()` + `runAiJob()`

```mermaid
sequenceDiagram
    autonumber
    participant Q as summarizeReady()
    participant J as runAiJob()
    participant C as ai/client.generateSectionNotes
    participant DB as IndexedDB
    participant BC as BroadcastChannel

    Q->>Q: limit = 1 if Chrome AI or after a failure, else 2
    loop while aiJobs.size < limit
        Q->>Q: candidates = eligible ∧ needsNotes
        Q->>Q: pick ACTIVE section first, else earliest
        Q->>Q: previousHeadings = last 5 headings in same chapter
        Q->>Q: summaries[id] = {status: pending, previous}
        Q->>J: start (live = not yet fully watched)
    end
    J->>J: 35 s timeout → abort
    J->>C: rows, headings, chapterTitle, language
    alt success
        C-->>J: topics
        J->>J: summaries[id] = {topics, signature, first, last}
        J->>DB: notes:{lang}:{id}
        J->>BC: notes-updated
        J->>J: recordStudy({type: notes}) → XP
    else error
        J->>J: classify: timeout / network / parse / empty = temporary
        J->>J: retryAfter = server Retry-After or 3.5 s × attempts
        J->>J: auto-retry up to 3 attempts (1st is silent)
    end
    J->>J: finally: restore previous if still pending
    J->>Q: summarizeReady() again
```

Cancellation rules:

| Event | Jobs cancelled |
| --- | --- |
| Pause (not ended) | Only `live` jobs (the section being watched) |
| Language switch | All jobs |
| Tab / lecture switch | All jobs + regenerate job |
| Lecture deleted in another page | All jobs, session dropped |

## 4.8 Auto-follow (which note is "current")

[playback-notes.ts](../../../src/extension/backend/domain/playback-notes.ts) `findPlaybackNote(entries, chapters, time)`:

1. Find the section bucket for `time`.
2. If that section has topics (or is only showing captions) use it, otherwise fall back to the **last ready section before it** — so while the next note is being written, the previous one stays on screen.
3. Inside it, pick the topic whose cited caption start is the latest one `≤ time`.

Manual scrolling ([note-scroll.ts](../../../src/extension/backend/platform/note-scroll.ts) `isManualNoteScroll`: wheel, touch, arrow/page keys outside inputs) or browsing a chapter pauses following until **Follow playback** is pressed.

## 4.9 Screenshots — `takeFrame()`

```mermaid
flowchart TD
    A["takeFrame(manual)"] --> B{"frameBusy?"}
    B -- "yes + manual" --> B1["captureQueued = true"]
    B -- "yes" --> X(["return"])
    B -- no --> C{"manual?"}
    C -- no --> D{"autoFrames on, not ended,<br/>≥ 7 s since last attempt,<br/>under 120 frames, no frame within<br/>5 s (20 s if section has one),<br/>not same paused time?"}
    D -- no --> X
    D -- yes --> E
    C -- yes --> E["captureFrame(tabId, windowId, id)"]
    E --> F{"tab still active?"}
    F -- no --> X
    F -- yes --> G{"local video?"}
    G -- yes --> G1["message player tab: local-frame<br/>(canvas JPEG)"]
    G -- no --> H["inject inspectPlayer: draw video<br/>to canvas (≤720 px, JPEG 0.79)"]
    H --> I{"canvas readable<br/>and not blank?"}
    I -- yes --> K
    I -- no --> J["chrome.tabs.captureVisibleTab,<br/>crop to player rect,<br/>verify rect unchanged"]
    J --> K["decodeFrame → visual fingerprint<br/>(pixels, edgeRatio, flatRatio)"]
    G1 --> K
    K --> L{"manual?"}
    L -- yes --> S
    L -- no --> M{"usefulFrame?<br/>structured (edges ≥ 1.6% and flat ≥ 42%)<br/>or meaningful (edges ≥ 0.8% AND<br/>visual words in last 12 s of captions<br/>or first frame of section)<br/>AND not similar to a saved frame"}
    M -- no --> X
    M -- yes --> S["frames.set(floor(t)); save frame:{t}"]
```

Visual words (`VISUAL_CUE`) include English *slide, diagram, chart, equation, code, on the screen…* and Hinglish *dekho, yahan, likha, screen pe, board par…*.

## 4.10 Note editing actions

| Action | Function | Effect |
| --- | --- | --- |
| Helpful / Incorrect | `rateTopic` | Writes `edits:<lang>:<id>.ratings`; Helpful also locks the section |
| + My note / Edit / Delete | `saveUserNote`, `deleteUserNote` | `edits.userLines`, locks the section |
| Regenerate (Default / Simpler / Add example / Shorter / custom) | `regenerateSection(id, hint)` | One regenerate job at a time; keeps old summary in `undo` |
| Undo | `undoRegenerate` | In-memory only (this panel session) |
| Rewrite / Translate topics | `rewriteSectionNotes`, `translateSectionNotes` | Uses `transformStudyText` / `translateStudyText` |
| Explain screenshot | `explainFrame` | Multimodal prompt (Gemini or Nano vision) |
| Delete section | `deleteSection` | Saves an empty (skipped) summary, deletes edits + frames of that section |
| Clear all | `clearAllNotes` | Deletes notes/edits/frames in all languages, sets `cleared:<lang>` cutoff |
| Generate notes (after clear) | `resumeNotes` | Sets cutoff back to `-1` |

## 4.11 Cross-page sync inside the panel

The panel listens on `lecture-notes-library`:

| Message | Panel reaction |
| --- | --- |
| `notes-updated` (from another page) | `mergeSavedNotes()` for every cached session of that video — e.g. Study Studio generated Hindi notes |
| `study-updated`, `revision-updated`, `frames-cleared` | `syncStudyData()` for the current session |
| `deleted` | Drop sessions of that video, cancel jobs, re-poll |
