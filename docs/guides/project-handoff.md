# Lecture Notes developer handoff

This document describes the current root extension and its compatibility requirements. The [user guide](../../README.md) covers the interface and workflows. The current manifest declares **2.0.2**, Manifest V3, and desktop Chrome 114 or newer. The app uses React, strict TypeScript and TSX, CSS, and esbuild.

## Architecture and entry points

The extension runs as a Chrome side panel plus dedicated Study Studio, Library and PDF preview pages. The side panel coordinates live lecture processing and subscribes to its store through React’s `useSyncExternalStore`. Study Studio and Library read saved data from IndexedDB. The toolbar service worker installs the action behavior to open the side panel.

| Path | Responsibility |
| --- | --- |
| `src/domain/` | Shared lecture and note types, languages, transcript parsing, section boundaries, playback note selection, quiz scoring and review scheduling. |
| [src/extension/ui/features/panel](../../src/extension/ui/features/panel) | Live React panel, tab polling, caption collector orchestration, Gemini note jobs, screenshot selection and note editing. |
| [src/extension/ui/features/notes](../../src/extension/ui/features/notes) | Shared note renderer, citation links, diagrams, screenshot previews, personal notes and the bundled sample. |
| [src/extension/ui/features/study](../../src/extension/ui/features/study) | Study Studio, caption and note search for Ask, interview and quiz components, flashcard prompts, weak-topic tracking and Anki card data. |
| [src/extension/ui/features/library](../../src/extension/ui/features/library) | Saved Library, search, sorting, storage display, lecture reader and projection of stored records into notes. |
| [src/extension/ui/features/exports](../../src/extension/ui/features/exports) | Export filtering, Markdown, standalone HTML, the print preview and ZIP assembly. |
| [src/extension/ui/features/diagnostics](../../src/extension/ui/features/diagnostics) | Read-only Self-check probes and shareable diagnostic report. |
| [src/extension/backend/platform](../../src/extension/backend/platform) | YouTube and Udemy DOM and player access, Gemini HTTP requests, IndexedDB, browser downloads, scroll intent and extension APIs. |
| [src/extension/ui/common](../../src/extension/ui/common) | Reading Comfort defaults, theme resolution, theme persistence and React hooks. |
| [src/extension](../../src/extension) | TypeScript sources for the classic Chrome toolbar worker and pre-render theme initializer. |
| [scripts/build.mjs](../../scripts/build.mjs) | Bundles the application and runtime scripts, stages replacement files, and packages installable assets. |
| `manifest.json`, `extension/pages/*.html`, root stubs `panel/study/player/library.html` | Chrome runtime entry points; the stubs keep old saved links working. |

Application source lives in `src/` and uses strict TypeScript. Chrome loads the compiled JavaScript. The worker and theme initializer are built as classic scripts under `extension/`. React entry bundles live in `build/`. Keep the existing extension URLs and install folder when updating an unpacked installation so its IndexedDB origin stays accessible.

## Playback, captions and note generation

1. [panel-store.ts](../../src/extension/ui/features/panel/panel-store.ts) polls the active lecture tab about once a second and responds to tab activation, navigation and removal. In-memory sessions use the tab ID and video ID. Persisted lecture records use the video ID.
2. [player.ts](../../src/extension/backend/platform/youtube/player.ts) reads rendered transcript rows, enabled text-track cues, and rolling captions. Rows normalize to `{start, text}`, where `start` is measured in seconds. The merge combines available sources and fills gaps with archived rows. The rolling collector runs in the isolated world and tears down on navigation.
3. [chapters.ts](../../src/extension/backend/platform/youtube/chapters.ts) checks native YouTube chapter metadata, rendered chapter markers and description timestamps. Native metadata is read in the page’s main world. Chapter lookup may add **Before the first chapter**. The unchaptered path uses timed note sections. Functions injected through `chrome.scripting.executeScript` must run with their parameters and page globals.
4. [timeline.ts](../../src/extension/backend/domain/timeline.ts) uses a 30-second opening section and 60-second subsequent sections inside a chapter, clipped to the chapter boundary. Videos without chapters use 30-second sections. Storage still groups raw captions in fixed 30-second buckets.
5. The note queue prioritizes the active eligible section, then the earliest remaining eligible section. In playback mode, eligibility includes about two seconds past a section boundary, about six seconds paused in the active section, or an active caption span of at least 15 seconds across two or more rows. The end of the video makes available partial sections eligible. Full-lecture mode can process accessible future captions. Ads and seeks suspend automatic generation.
6. Note jobs use source signatures to reuse previous summaries. A meaningful extension of caption coverage can trigger an update. Locked sections are protected from automatic replacement. The panel can run up to two concurrent note jobs in normal operation. Retry recovery can reduce concurrency.
7. [playback-notes.ts](../../src/extension/backend/domain/playback-notes.ts) chooses an eligible note and the most recent topic citation reached by playback. While a new section is pending, the last ready section can remain the scroll target. The panel suspends following during manual chapter browsing or manual scroll input and resumes on **Follow playback**. The app and system motion settings determine the scroll behavior.

The language registry contains `hinglish`, `english`, and `hindi`. Each language has its own note and study data. Timings, captions and screenshots are shared. Switching languages selects a separate generation path and can cancel work associated with the previous language.

### Udemy detection and ingestion

- [manifest.json](../../src/extension/manifest.json) grants access to the Udemy course path on `www.udemy.com`. [lecture-source.ts](../../src/extension/backend/domain/lecture-source.ts) matches `/course/<slug>/learn/lecture/<number>` and uses `udemy:<normalized-path>` as the lecture ID. Query strings, fragments, and a trailing slash are ignored. YouTube keeps its existing video IDs. The same storage record shape supports both providers.
- [player.ts](../../src/extension/backend/platform/udemy/player.ts) uses Chrome scripting in the lecture tab to find a visible, ready video. It prefers subtitle or caption cues from an enabled text track. The fallback samples visible caption elements on the existing poll and uses the current playback time. Brief overlay lines can fall between polls. The buffer resets when the lecture path or video element changes.
- [panel-store.ts](../../src/extension/ui/features/panel/panel-store.ts) dispatches playback reads and seeks by provider. Udemy rows go through the same caption merge, timeline, checkpoint, and Gemini queue. Udemy uses timed note sections and skips YouTube chapter lookup. In-panel seeks validate the active lecture path, while external links reopen the Udemy lecture page. Udemy screenshot capture and the player Self-check are outside this implementation.

## Gemini and grounding

[gemini.ts](../../src/extension/backend/platform/gemini.ts) sends requests from Chrome to the configured Gemini `generateContent` model. The configured model in source is `gemini-3.1-flash-lite`. The optional host permission is requested when connecting. Model outputs are decoded from unknown input and source references are checked before use.

| Request | Input and validation |
| --- | --- |
| Notes | Section captions, chapter context, up to five previous headings, language instructions and an optional regeneration hint. The decoder accepts up to two cited topics, up to three cited points per topic, up to three glossary terms, and an optional cited flow or comparison diagram. Takeaway, example and code are optional. Informationally empty sections can return zero topics. |
| Interview | Completed topics in the selected language, excluding flagged incorrect topics. Up to six open-ended questions with sample answers and a source-note index. |
| Quiz | Completed topics in the selected language, excluding flagged incorrect topics. Up to ten questions. Each accepted question has four distinct options, one zero-based correct index, an explanation and a valid source index. Quiz choices and grades are handled locally. |
| Ask | The question, relevant captions and notes, up to four recent turns, and available chapter context. Local retrieval scores text and selects up to 24 caption rows. In follow mode, candidate material is limited by the saved playback boundary. A returned claim must reference valid caption cues. Up to six claim segments can be rendered, with an optional supporting note link. |

Note and regenerate requests have a 35-second abort timer. Ask and practice use a 45-second timer. The transport handles temporary failures and reads `Retry-After` for quota responses. The note queue also schedules retry recovery and exposes **Retry Gemini** when manual action is useful. Study Studio reads the completed saved notes available for its selected language, while Ask separately applies the saved range and playback boundary.

The Gemini key is held in `chrome.storage.session` when supported, with an in-memory fallback in the active panel or Study Studio. **Disconnect Gemini** clears the panel key and attempts to remove the session copy. Video frames, visual fingerprints, quiz selections and flashcard drafts remain local.

## Notes, screenshots and study state

### Note actions

- **Helpful** adds feedback and locks the section against automatic replacement. Adding a personal note also locks the section.
- **Incorrect** records a feedback reason. The practice generator excludes those topics. Supported export filters can exclude them as well.
- **Regenerate** uses the original section captions and the chosen hint. A successful run replaces the summary and clears its prior topic ratings. **Undo** uses an in-memory copy to restore the previous summary during that session.
- A section delete stores a skipped summary, removes its personal edits and clears associated frames. **Clear all** clears notes and edits across languages, removes screenshots, and sets a generation cutoff. The panel can clear the selected language’s cutoff through **Generate notes**.
- A full lecture deletion in Library removes that video’s durable records and sends a refresh notification to other views.

### Screenshot pipeline

[frames.ts](../../src/extension/backend/platform/youtube/frames.ts) tries to read the current frame through canvas. The visible-tab fallback crops the player and checks that the active tab and player geometry are still consistent. The toolbar action can grant the active-tab permission used by that fallback.

The current automatic policy allows at least 14 seconds between attempts. It skips a new attempt when a saved frame is within 45 seconds of the playhead and stops automatic captures once 40 frames are stored. Candidate analysis checks visual detail and compares against saved fingerprints. Visual words in nearby captions or a chapter overview can help qualify a frame. Manual captures use the player-access checks and bypass the automatic spacing and image-novelty policy. Screenshots are attached to visible note sections using playback time and chapter context.

### Flashcards and weak topics

[revision.ts](../../src/extension/backend/study/revision.ts) builds cards from terms, concepts, named diagram steps and missed quiz questions. The card identity derives from original note or quiz content and its timestamp, separately from the rendered question wording. Collision handling distinguishes terms such as `C` and `C++`. Quiz misses are archived when graded, and existing misses can be backfilled when retaking or replacing a saved quiz.

[flashcards.tsx](../../src/extension/ui/features/study/flashcards.tsx) requires a typed recall attempt or a choice before **Check my answer**, with an explicit **I don’t remember** path. Compare-and-rate is local. When present, a nearby screenshot within 12 seconds of the source in the same section appears after checking. The side panel shows the due count and opens Study Studio for review. Study Studio and the Library reader share the card component.

[review-schedule.ts](../../src/extension/backend/domain/review-schedule.ts) implements five Leitner intervals of 1, 2, 4, 8 and 16 calendar days. **Again** resets to the first box, **Hard** stays with a one-box minimum, **Good** advances one box, and **Easy** advances two. Due times use local midnight. A card with an existing due time retains it until the next rating, when legacy intervals map to their highest compatible box.

The daily cap is 20 distinct rated cards per lecture and language. Same-day retries can re-enter the queue after up to two other reviews and consume the same card’s existing allowance. An archived quiz miss can bring the card back to review. Weak-topic mastery requires recall of the known missed cards or a manual **Mastered** action. A later miss can reopen the topic.

## Local history and compatibility

IndexedDB uses the database `lecture-notes` at version `1`. The `lectures` store uses the compound key `[videoId, part]` and a `video` index. A stored envelope contains `{videoId, part, value}`. Known payloads are decoded at the read boundary, where older notes can receive default caption or point values. Preserve unknown records and existing keys when changing the document model.

| `part` key | Value |
| --- | --- |
| `progress` | Title, duration, furthest playback position, chapter metadata and transcript coverage. Concurrent progress writes merge the furthest saved position. |
| `view` | Language, note range, selected chapter, automatic screenshot setting and any retained practice view metadata. |
| `rows:<start>` | Normalized caption rows in fixed storage buckets. |
| `notes:<language>:<sectionStart>` | Topics, source signature, first timestamp and last timestamp. An empty topic list can represent a skipped section. |
| `edits:<language>:<sectionStart>` | Personal notes, topic ratings and section lock. |
| `cleared:<language>` | Playback cutoff for cleared notes. `-1` resumes generation. |
| `frame:<wholeSecond>` | Capture timestamp, image data URL and optional visual fingerprint. |
| `practice:<language>:interview` | Current interview questions and their section coverage. |
| `practice:<language>:quiz` | Current quiz questions, section coverage, answer choices and grading state. |
| `chat:<language>` | Recent Ask turns and source references. The saved thread is capped at 50 turns. |
| `miss:<language>:<key>` | Archived wrong quiz question, original choices and answer reference. |
| `revision:<language>` | Card schedules and weak topics. Review changes use a read/write transaction. |

[history.ts](../../src/extension/backend/database/history.ts) publishes change events on `lecture-notes-library` so extension views can refresh. Reading Comfort preferences use local Chrome storage and a local-storage mirror for the early theme initializer. PDF jobs live in the separate IndexedDB `prints` store, keyed by job ID with an expiry index.

## Export and PDF compatibility

The panel snapshots the chosen language and open chapter for the export dialog. **All lecture notes** can include saved material beyond playback. **Current chapter** uses the chapter open in the panel. Export filtering handles personal notes, screenshots, and flagged topics according to the selected options.

| Output | Implementation |
| --- | --- |
| PDF | Save a one-hour export job in IndexedDB, then open `pdf-preview.html?job=…`. The preview renders notes, expands diagrams, waits for images, and opens Chrome’s print dialog. |
| HTML | Render standalone React markup with embedded CSS and image data. The reader can expand diagrams and follow timestamps. |
| Markdown | Serialize notes, snippets, diagrams, personal notes and timestamp links. Plain Markdown includes screenshot references. |
| Notion ZIP | Write Markdown and screenshot files with relative image links. |
| Anki TSV | Export Front, Back, Source and Tags with HTML and lecture timestamp links. The deck command exports review cards, including archived misses. The lecture and library commands can build cards from saved notes, quiz questions and interview questions. Cloze mode applies to quiz cards. |
| Library ZIP | Export selected lectures or the whole library with language and inclusion options. The archive can include per-lecture Markdown, a shared image folder, Anki cards and a manifest of exported lectures. |

A retained old PDF tab can reference an expired job. A fresh export should open `pdf-preview.html` with a new job ID.

## Build and verification

Use Node.js 22.18 or newer, npm, and the system `zip` command. Run these commands at the repository root.

```sh
npm ci
npm run build
```

For browser verification, install Playwright’s Chromium and then run the full verification command.

```sh
npx playwright-core install chromium
npm run verify
```

| Command | Coverage |
| --- | --- |
| `npm run typecheck` | Strict type checking for application TypeScript and TSX. |
| `npm run build` | Generates split app bundles in `build/` and the two classic scripts in `extension/`. |
| `npm test` | Node tests with local fixtures and mocked services. Includes caption and chapter parsing, storage compatibility, Gemini response validation, flashcards, exports, playback following and Reading Comfort. |
| `npm run test:e2e` | Launches the unpacked extension in Playwright Chromium. Routes YouTube and Gemini to fixtures. Covers playback, capture, practice, persistence, recall, exports, themes, and auto-follow. |
| `npm run package` | Builds and writes the installable ZIP with static assets and the current bundles. |
| `npm run verify` | Runs type checking, build, Node tests, Playwright and packaging in that order. A failing stage stops this command. |

The [CI workflow](../../.github/workflows/ci.yml) installs Chromium and its platform dependencies. The local tests do not require a Gemini key. For the Udemy change, type checking, the build, all 31 Node tests, and a separate packaging run passed. The sandboxed browser run stopped at Chromium launch. A browser rerun outside the sandbox completed with one pass and four failures, including three stale extension page paths and one quiz radio interaction. The browser suite uses YouTube and Gemini fixtures. Signed-in Udemy playback and live Gemini generation on Udemy remain unverified.

| Area | Regression coverage |
| --- | --- |
| Caption ingestion, chapter discovery, injected function isolation | [tests/unit/fixtures.test.js](../../tests/unit/fixtures.test.js) and [transcript-and-export tests](../../tests/unit/transcript-and-export.test.js) |
| Udemy URL matching, lecture identity, source links, mocked text tracks, overlay capture and seeking | [tests/unit/udemy.test.js](../../tests/unit/udemy.test.js) |
| Note, practice and Ask validation, retry and diagnostics | [tests/unit/gemini-and-e2e.test.js](../../tests/unit/gemini-and-e2e.test.js) and [transcript-and-export tests](../../tests/unit/transcript-and-export.test.js) |
| Flashcard prompts, IDs, missed-quiz history, DST, quota, retries, mastery and TSV | [tests/unit/flashcards.test.js](../../tests/unit/flashcards.test.js) |
| Legacy records, reading settings and auto-follow selection | [tests/unit/history-and-comfort.test.js](../../tests/unit/history-and-comfort.test.js) and [tests/unit/playback-notes.test.js](../../tests/unit/playback-notes.test.js) |
| Cross-lecture export and fixture stress | [tests/unit/stress-20-lectures.test.js](../../tests/unit/stress-20-lectures.test.js) |
| Real browser UI, recall keyboard shortcuts, history reload, screenshot capture, auto-scroll, reduced motion and narrow layout | [tests/e2e/extension.e2e.test.js](../../tests/e2e/extension.e2e.test.js) using mocked YouTube and Gemini responses |

### Manual release checks

1. Update the original unpacked installation and reopen a previously saved lecture. Verify language-specific notes, quiz answers, screenshots, review state and **Resume at**.
2. Use live YouTube lectures with and without chapters and with a usable caption source. Verify the current-chapter picker, topic-level auto-scroll, manual pause, seeking, ads and **Follow playback**.
3. Connect a Gemini key and generate notes in each language. Check timestamps, glossary explanations, diagrams, personal edits, regeneration, and the partial-section behavior.
4. Try manual and automatic screenshots, then review a note and flashcard with a nearby saved frame. Test the permission guidance from the toolbar.
5. Ask a question grounded in the lecture. Generate an interview set, grade a quiz, retake it and confirm its previous misses still appear in the flashcard deck.
6. Export all notes and a single chapter. Check the PDF’s selectable text, diagrams, screenshots and timestamps. Open the HTML offline and inspect the Markdown, Anki fields and ZIP relative image paths.
7. Check Library search, sorting, bulk export, and the distinct screenshot and lecture deletion actions. Test keyboard review and Reduced Motion in a narrow panel.

8. On a signed-in Udemy course, play two video lectures with CC enabled. Check that the timer moves, captions reach the panel, Gemini generates a section, and an in-panel timestamp seeks to the expected point. Switch lectures, then reopen the first lecture to verify its saved notes and history.

## Prompt for a coding model

Share this handoff, the [user guide](../../README.md), and the relevant source and tests from the table above. For a full code review, include `src/`, `scripts/`, `tests/`, the root entry points, the manifest, and the dependency files.

> This is Lecture Notes, a Manifest V3 extension using React, strict TypeScript and esbuild. The user task is [describe the change]. Trace it through the actual Chrome entry point and relevant feature directory. Preserve the existing IndexedDB record keys, language isolation, caption references, local screenshot handling and legacy PDF compatibility. Report which flows passed on local fixtures, in Chromium, or against live services.
