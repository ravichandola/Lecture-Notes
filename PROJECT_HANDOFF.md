# Lecture Notes for YouTube Project Handoff

Lecture Notes for YouTube is a desktop Chrome extension that turns a YouTube lecture into study notes in English or Roman Hinglish. It follows playback in a side panel, links notes to source timestamps, and saves study progress locally. Learners can return to the same video, review screenshots, practice interview questions, take a scored quiz, and export a chapter or the available lecture notes.

The current release is **2.0.2**. It uses Manifest V3, React, strict TypeScript and TSX, CSS, and esbuild. The manifest sets Chrome 114 as the minimum version. The project root contains the release source. `HinglishTeacher/LectureNotes/` is a separate older prototype.

## What the learner can do

| Feature | Current behavior |
| --- | --- |
| Watch and collect notes | Open a supported `www.youtube.com/watch?v=…` page and launch Lecture Notes in Chrome. Available captions appear as highlights before Gemini is connected. |
| Choose a language | English produces plain English notes. Hinglish produces everyday Hindi in Latin letters while retaining English technical terms and formulas. Each language has its own saved notes and practice sets. Hinglish is the initial default. |
| Browse chapters | Choose a chapter to read it while playback continues. Click a chapter timestamp to seek, or use **Follow playback** to read the playing chapter again. |
| Choose note coverage | **Up to playback** uses material collected through the furthest observed playback position. **Full lecture** becomes available when the panel detects a usable transcript or full caption track and can process later sections. |
| Understand unfamiliar terms | Gemini produces short explanations, key points, definitions of unfamiliar terms, examples where useful, and supported flow or comparison diagrams. Content links back to its caption evidence. |
| Keep visual references | **Auto screenshots** looks for useful frames and skips visually similar ones. The **Screenshot** button saves the current frame. Screenshots appear inline and link back to the video. |
| Resume a lecture | Reopen the same lecture in the same extension installation and Chrome profile to restore notes, screenshots, practice results, and preferences. **Resume at** can seek to the saved position. |
| Reading Comfort | **Settings → Reading** offers Auto (time or system), Light, Sepia, and Dark themes without startup flash, five text sizes (14–20 px), three line spacings (1.5 / 1.7 / 1.9, keeping a 1.7 floor for Indic/Devanagari scripts), a scroll-preserving resize anchor, and an in-app Reduced Motion toggle alongside system Reduced Motion. |
| Self-check diagnostics | **Settings → Self-check** (or the automatic link after 3 consecutive poll errors or 15 seconds with no captions) runs 9 read-only checks with 3-second per-check timeouts and a sanitized **Copy report** option. |
| Practice for interviews | Open an interview question, think through the answer, then reveal a sample answer and its source timestamp. |
| Check understanding | Choose one answer per quiz question. The panel shows answer progress, scores the quiz locally, explains the answers, and links to relevant timestamps. A learner can retake the quiz or generate a new set. |
| Export notes | Choose PDF, HTML with visuals, or Markdown, then choose **All lecture notes** or **Current chapter**. Exports use the selected language and available notes. |

Chapter and language changes, new notes, screenshots, diagram disclosures, and quiz feedback use short CSS animations. The animations follow the system’s Reduced Motion preference. React keeps a note section’s identity stable during ordinary playback updates.

## Source map

| Folder or file | Responsibility |
| --- | --- |
| `src/domain/` | Language definitions, transcript parsing, caption sectioning, playback note selection, quiz scoring and flashcard scheduling. These modules have no React or Chrome dependencies. |
| `src/features/panel/` | Side-panel React view and store. The store coordinates tab polling, live captions, Gemini note jobs and screenshots. |
| `src/features/notes/` | Shared note components, diagram and screenshot rendering, source links and the sample lecture. |
| `src/features/study/` | Study Studio, Ask retrieval, flashcards, quizzes, interview questions and Anki card data. |
| `src/features/library/` | Saved Library view, search, filters and saved-note projection. |
| `src/features/exports/` | Markdown, standalone HTML, PDF preview, Anki and ZIP export workflows. |
| `src/features/diagnostics/` | Read-only checks of the YouTube page, Chrome permissions, storage and frame capture. |
| `src/platform/` | YouTube DOM and video adapters, Gemini requests, IndexedDB history and PDF jobs, plus browser downloads and scrolling. |
| `src/ui/` | Shared React theme and Reading Comfort hooks. |
| `src/extension/` | TypeScript sources for the browser theme initializer and toolbar worker. |
| `extension/`, `icons/` | Browser-loaded scripts, CSS and icons. |
| `manifest.json`, root HTML pages | Chrome entry points. The existing page URLs are used by unpacked installs and links between extension views. |
| `print.js`, `cards.js`, `history.js`, `panel.css` | Compatibility entry points for older pages and PDF exports. They forward to the bundled modules or the current stylesheet. |
| `scripts/build.mjs`, `build/` | esbuild entry points and packaging script, plus the compiled extension bundles loaded by Chrome. |
| `tests/`, `.github/workflows/ci.yml` | Unit tests, saved DOM fixtures, Playwright scenarios with mocked services and CI. |

React subscribes to the panel store through `useSyncExternalStore`. The store publishes a snapshot of UI state after playback changes, user actions, and completed jobs. The Chrome service worker sets the toolbar’s side-panel behavior. The panel coordinates lecture processing while it is open.


Study Studio owns Ask, quiz and interview interactions. The side panel reads saved study results for export and shows the flashcard due count. Shared quiz and interview components receive their data and callbacks from the calling view.

Application source lives in `src/` and is checked in strict TypeScript mode. Gemini responses and saved records are decoded at their input boundaries. Chrome still loads JavaScript emitted by esbuild and the small JavaScript compatibility entry points. The setup script and toolbar worker are compiled as classic scripts. IndexedDB retains the existing version and record keys.

## How playback becomes notes

1. The panel tracks the active tab in the current window and polls playback about once per second. Tab navigation and removal trigger updates. The live session uses the tab ID and YouTube video ID, while durable history uses the video ID.
2. The player reader collects visible transcript rows, enabled text-track cues, and rolling captions from the player. Captions are normalized to `{start, text}`, with `start` in seconds. The merge preserves earlier captured rows when a transcript appears later and fills gaps with other sources or archived rows.
3. Chapter discovery checks YouTube’s creator and automatic chapter metadata, rendered chapter markers, and chapter timestamps in the description. It can insert a **Before the first chapter** section. The panel still works with timed sections on videos without chapter metadata.
4. With chapters, the opening section uses up to 30 seconds, then later sections use up to 60 seconds. Sections end at chapter boundaries. Without chapters, sections are 30 seconds long. In playback mode, a section becomes eligible about two seconds after its end. Pausing for six seconds can make the active partial section eligible. Ending the video makes remaining available sections eligible.
5. With a Gemini key, the store processes eligible sections from earliest to latest. It reuses saved summaries and revisits a section when its source signature changes and its caption coverage extends by more than a second on either end. The generation queue and chapter being read are independent, so browsing a chapter does not interrupt note generation for earlier material.

YouTube’s internal DOM and metadata can change. Keep injected functions passed to `chrome.scripting.executeScript` self-contained so they can run in the target tab. The chapter reader uses the page’s main execution world for native metadata. The rolling caption collector runs in the isolated world and tears down on navigation. Keep video identity, ad, and seek checks when changing the capture or playback paths.

## Gemini notes and practice

`src/platform/gemini.ts` currently calls `gemini-3.1-flash-lite` through the Gemini `generateContent` endpoint. The user grants access to the Gemini origin when connecting. The extension calls Gemini directly from Chrome. Caption excerpts, the chapter title when available, and up to five recent headings from the same chapter provide context for note generation.

A note response contains up to two topics per section. Each topic has a heading, explanation, source cue and up to three points. It can also include an example, up to three terms with meanings, and a diagram with two to five steps. A response may have zero topics if the section adds no instructional material. Captions and chapter titles are treated as source data. The model returns cue indexes, which the extension validates against the original caption rows before creating timestamp links.

Practice uses completed notes across the lecture within the active range and language. In playback mode, it can use the notes ready so far. In full-lecture mode, it waits while eligible sections are pending. The model receives note content such as explanations, examples, terms, and diagram steps, with IDs that let the extension link questions back to a supporting note.

- Interview sets contain up to six open-ended questions with sample answers.
- Quizzes contain up to ten questions. Each has four distinct options, a zero-based correct answer index, an explanation, and a supporting timestamp. The browser grades answers and saves progress locally.
- Notes requests time out after 35 seconds. Practice requests time out after 45 seconds. Note retries handle temporary failures and use Gemini’s `Retry-After` for rate-limit responses when available. Switching the lecture or language cancels in-progress work for the previous view.

## Screenshots and browser permissions

The extension first draws the current video frame into a canvas when the player allows it. It can fall back to `chrome.tabs.captureVisibleTab` and crop to the visible player. The fallback checks the active tab and player geometry around the capture. If Chrome blocks this fallback, open Lecture Notes from its toolbar action on the YouTube tab to grant active-tab access.

Automatic capture attempts are spaced at least eight seconds apart. The panel skips an automatic shot within 15 seconds of a saved frame, checks for slide-like contrast or references in nearby captions, and compares each candidate against prior screenshots. A chapter without a recent shot can also receive an overview frame when the image has enough detail. Automatic capture stops once 120 frames are stored. The manual button can save a frame during playback or while the video is paused.

Screenshots and their visual fingerprints stay in the extension’s local history. The Gemini paths exchange caption and note text. Quiz selections, scoring, and export jobs stay local. Preserve these boundaries when adding features.

## Local history and compatibility

The database is IndexedDB `lecture-notes` at schema version `1`. The `lectures` store uses the composite key `[videoId, part]` and a `video` index. Each record has `videoId`, `part`, and `value`.

| Record key in `part` | Stored value |
| --- | --- |
| `progress` | Title, duration, furthest observed playback position, chapter list, and whether a full transcript was available. |
| `view` | Notes language and range, selected chapter, automatic screenshot preference, and open practice type per language. |
| `rows:<start>` | Normalized caption rows grouped into fixed 30-second storage buckets. |
| `notes:<language>:<sectionStart>` | Completed topics, source signature, and the first and last caption timestamps covered by the summary. |
| `practice:<language>:interview` or `practice:<language>:quiz` | Questions, section coverage, quiz answers, and grading state. |
| `frame:<wholeSecond>` | Capture timestamp, JPEG data URL, and local visual fingerprint. |

Progress merges using the furthest saved position when multiple tabs write it. Note and practice languages use the keys `english` and `hinglish`. Reuse these keys and the existing record shapes to keep saved lectures accessible. Any schema change should include a migration for existing records.

The Gemini key uses `chrome.storage.session` when available. If Chrome cannot save it there, the key stays in memory for the open panel and the learner can reconnect on the next open. The current startup code guards access to session storage and advises opening the extension from Chrome when browser APIs are missing.

Version 2.0.0 restored notes, screenshots, and a graded quiz from 1.4.2 in a browser upgrade test. Keeping the existing unpacked extension directory preserves the installation associated with that history.

## Flashcard review and acceptance coverage

The Panel, Study Studio and Library share `src/features/study/flashcards.tsx`. The `flashcards` view derives stable card IDs from saved concepts, diagram steps, terms and missed graded quiz answers. Grading archives each missed question under a separate `miss:<language>:<key>` part. Retaking or replacing an older saved quiz backfills its current misses. When saved frames are available, the answer shows the nearest frame within 12 seconds of the source in the same note section. `revision:<language>` stores `{cards, weakTopics}` under the existing lecture ID in IndexedDB v1. The previous implementation already supported reveal, four ratings, weak-topic tracking and TSV content. It used ease-based intervals and had no daily limit or keyboard review.

Card fronts are written as recall questions in the selected language. Term cards ask for the term’s meaning. Concept cards ask about the named idea, and diagram cards name the step or alternative. The deck skips generic section titles, unnamed steps, and glossary entries with a blank or repeated definition. Note-derived cards keep their IDs when prompt wording changes.

The review rules below specify the defaults chosen where the earlier handoff left values open. An unseen card starts before box one. Again goes to the first box, Hard stays in the current box (at least one), Good advances one and Easy advances two. The boxes correspond to 1, 2, 4, 8 and 16 calendar days. Each due date falls at local midnight. Existing due dates stay in force until review. On the next rating a legacy interval maps to the highest box it reached. The stored ease field remains readable.

Up to 20 distinct cards may be rated per lecture and language per local day across Due, Weak and All. Browsing, exporting and same-day retries remain available after the cap. Again schedules the card for tomorrow and queues a same-day attempt after up to two other reviews. The session summary reports missed, recalled and deferred cards. Daily totals include cards from replaced quizzes. New misses reopen mastered topics. Good or Easy resolves a weak topic once each known missed card has been recalled. The Mastered button resolves it manually. Review, grading and mastery update the current revision inside a local read/write transaction.

| AC | Behavior and test |
| --- | --- |
| FC1 | Stable IDs, legacy due dates, terms and missed quiz items. Unit test “FC1 stable derived IDs and legacy states, FC4 weak topic lifecycle”. |
| FC2 | Box transitions, ceiling, legacy intervals, unchanged card keys and spring/fall DST. Unit test “FC2 Leitner transitions, old intervals, local midnight across both DST changes”. |
| FC3 | Weak-first due queue, daily cap, repeat-rating guard and next-day reset. Unit test “FC3 daily quota survives reconstruction, rejects duplicate ratings and resets at local midnight”. |
| FC4 | Quiz miss and Again accumulate misses. Mastery is tracked across the topic’s missed cards and can be set manually. Covered by the FC1/FC4 unit test and the FC5/FC7 browser scenario. |
| FC5 | Enter a response or select a quiz option before checking the reference answer. Drafts stay in memory. Use Ctrl+Enter or Cmd+Enter in the answer field, or Space when focus is on the card. Use 1–4 to rate after checking. Choosing an incorrect quiz option or “I don’t remember” offers Again. The FC5/FC7 browser scenario covers blank answers, typed comparison, keyboard rating and the no-recall path. The Retake browser scenario covers incorrect and correct quiz choices. |
| FC6 | Anki TSV includes front, back, source and tags, with escaped content, Unicode and timestamp links. Unit test “FC6 Anki TSV has four columns, escaped HTML, Unicode, tags and timestamp”. The FC5/FC7 browser scenario checks the download filename. |
| FC7 | Offline persistence and lecture/language isolation. Unit test “FC7 offline history round trip keeps language and lecture records independent” uses a mocked database and rejects fetch calls. The FC5/FC7 browser scenario uses real extension IndexedDB and observes external HTTP requests. |

The flashcard regressions also cover term ID collisions, concepts with no glossary, diagram screenshots, archived quiz choices, same-day retries at the daily limit and mastery across multiple missed questions. Unit regressions are in `tests/flashcards.test.js`. The Chromium scenario is in `tests/e2e/extension.e2e.test.js`. Verification uses fixtures. Anki desktop import and live YouTube/Gemini are outside the automated suite.

## Export flow

The export dialog snapshots the selected language and the chapter currently open in the panel. **All lecture notes** includes exportable saved material, including notes previously generated beyond playback. **Current chapter** uses the visible chapter, which can differ from the playing chapter when browsing manually. The chapter option needs a chapter with exportable material.

| Format | Implementation and output |
| --- | --- |
| PDF | The panel stores an export job in the IndexedDB `prints` store, then opens `pdf-preview.html`. The preview expands diagrams, loads screenshots, and opens Chrome’s print dialog. Choose **Save as PDF**. Jobs expire after one hour. |
| HTML with visuals | React renders a standalone HTML file with embedded CSS and screenshot images, expandable diagrams, and clickable timestamps. |
| Markdown | The extension writes chapter headings, note text, terms, diagram explanations, and screenshot timestamps. |

PDF and HTML use the same note components as the panel. The browser tests verified that PDFs contain selectable text, embedded screenshots, diagram details, and clickable YouTube links.

## Build, verify, and load the extension

Run these commands from the source root with Node.js 22.18 or newer and npm installed. The packaging command also uses the system `zip` command.

```sh
npm ci
npm run verify
```

`npm run verify` runs `npm run typecheck && npm run build && npm test && npm run test:e2e && npm run package` in sequence so a release ZIP (`LectureNotes-Chrome-2.0.2.zip`) is never produced unless the build, unit/fixture tests, and Playwright Chromium E2E tests all pass.

- `npm run typecheck` checks all application source in strict TypeScript mode.
- `npm run build` bundles the React views (`panel`, `study`, `library`, `print`, `history`, `legacy-cards`) into `build/` and compiles the classic runtime scripts into `extension/`.
- `npm run package` packages the static assets and only the bundles produced by the current build.
- `npm test`: Runs Node's test runner (`node --test tests/*.test.js`) with no browser or network calls covering caption merging, section eligibility, chapter parsing, DOM fixtures (`tests/fixtures/*.json`), Gemini schema/cue validation, BM25 Ask retrieval, v1 IndexedDB history compatibility, transient error classification, Reading Comfort normalization, and Markdown/Anki/Notion exports.
- `npm run test:e2e`: Loads the unpacked extension in Playwright Chromium (`playwright-core`, `channel: 'chromium'`) against a local test server with a generated video and mocked Gemini API routes across 10 end-to-end scenarios plus Reduced Motion and 320px/200% layout checks.
- `.github/workflows/ci.yml`: Runs `npm ci && npm run verify` on push and pull requests.

To add a new YouTube DOM fixture when YouTube changes its markup, add a new JSON snapshot under `tests/fixtures/` and include it in `tests/fixtures.test.js`.

On a new installation, unzip the package, open `chrome://extensions`, enable **Developer mode**, and select the folder containing `manifest.json` using **Load unpacked**. To update an existing installation, put the new files in the existing unpacked folder, including `build/`. Click **Reload**, confirm the version, and reopen the side panel from a YouTube lecture.

## Regression checks for future changes

The 2.0.0 browser verification used headless Chromium, a local video for frame capture, and mocked Gemini responses. Use a real YouTube lecture with captions and a connected Gemini key to verify behavior against the live services. The source project provides build and package commands. Use this checklist for manual validation when extending the app.

1. Open a lecture with captions and chapters. Check rolling captions, note section boundaries, timestamps, chapter selection, and **Follow playback**.
2. Generate both languages, switch back to a previously generated language, and verify that its saved notes reappear. Exercise a rate-limit or temporary network error with a mock when possible.
3. Capture a screenshot manually and let automatic capture run. Check inline display, deduplication, and screenshot persistence. Verify that ad content and seeks do not create unrelated notes or screenshots.
4. Generate interview questions and a quiz. Submit answers, check the score and explanations, then reopen the lecture and confirm quiz state is restored.
5. Export the whole lecture and one chapter. Check chapter boundaries and timestamps in each export. Verify that PDF and HTML include screenshots and Markdown includes screenshot references.
6. Check a narrow side panel, keyboard navigation, and Reduced Motion. Reload the extension and reopen a lecture that already has saved history.
7. Test startup without access to `chrome.storage.session`. Captions should load and Gemini should be able to connect for the current panel. If Chrome reports the old `panel.js:325` session error, check the installed version and folder, then reload the current release.

## Prompt to use with a coding model

Upload this document for project context. For a code change, also share the relevant files identified in the source map. For a full review, include `src/`, `extension/`, the root Chrome entry points, `scripts/`, and the dependency files. Use the source files for editing and the compiled ZIP for installation.

> This is the Lecture Notes for YouTube Chrome extension. Use this handoff to understand the product and the source map. My task is [describe the change]. Locate the implementation in the current root source tree and verify the behavior against the code. Preserve saved lecture history, independent English and Hinglish notes, source timestamps, and local screenshot handling. Keep the scope focused on my request. Build the extension and tell me which normal user flows you verified, including whether you used live services or browser fixtures.
