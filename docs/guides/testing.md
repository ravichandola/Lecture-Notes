# Testing & CI

## 11.1 Test pyramid

```mermaid
flowchart TB
    E2E["Playwright e2e — tests/e2e/*.e2e.test.js<br/>real Chromium + unpacked extension,<br/>YouTube and Gemini routed to fixtures"]
    UNIT["Node unit/integration — tests/unit/*.test.js<br/>node --test, imports src/*.ts directly,<br/>mock chrome / IndexedDB / BroadcastChannel"]
    TYPES["tsc strict — npm run typecheck"]
    E2E --- UNIT --- TYPES
```

No test needs a real Gemini key or network access.

## 11.2 Running

```sh
npm test                                   # all Node tests (seconds)
node --test tests/unit/flashcards.test.js       # one file
npx playwright-core install chromium       # once
npm run test:e2e                           # browser tests (needs a display or headless Chromium)
npm run verify                             # everything, same as CI
```

Node ≥ 22.18 runs the `.ts` sources directly via type stripping — this is why `tsconfig.json` enables `erasableSyntaxOnly` and `allowImportingTsExtensions` (imports always end in `.ts`/`.tsx`; avoid `enum`, `namespace`, parameter properties).

## 11.3 Node test suites

| File | Covers |
| --- | --- |
| `fixtures.test.js` | Caption ingestion and chapter discovery from recorded YouTube JSON fixtures; injected functions run without closures |
| `transcript-and-export.test.js` | Transcript parsing, sections, Markdown/HTML export |
| `udemy.test.js` | Udemy URL matching, lecture identity, links, text tracks, overlay captions, seeking |
| `local-video.test.js` | Local ids, subtitle parsing (VTT/SRT/TXT), WebVTT generation, local bridge |
| `mpeg-convert-filter.test.js` | When MPEG conversion deinterlaces (stream listing), and the 854 px output width |
| `gemini-and-e2e.test.js` | Gemini request/response validation, retry, diagnostics |
| `note-language-guard.test.js`, `notes-language.test.js`, `study-language-notes.test.js` | Language detection, retry on wrong language, Studio backfill planning |
| `ai-capabilities.test.js`, `chrome-ai.test.js` | Engine routing and Chrome built-in AI wrappers |
| `flashcards.test.js` | Card ids, prompts, quiz-miss archive, DST-safe midnights, daily quota, retries, mastery, Anki TSV |
| `history-and-comfort.test.js` | Legacy record decoding, reading prefs |
| `playback-notes.test.js` | Auto-follow selection |
| `screenshots.test.js` | Frame usefulness / similarity policy |
| `player-ui.test.js` | NoteStream Player helpers |
| `stress-20-lectures.test.js` | Cross-lecture export at scale |
| `theme-*.test.js`, `seasonal-calendar.test.js` | Skins, scenes schema, FX engine budget, moments, seasonal rotation |
| `dubbing.test.js` | Hindi audio ([14](../extension/backend/hindi-audio.md#148-testing)): caption-to-line merging, active line lookup, natural speech rate, speak/hold decisions, translation look-ahead, numbered batch packing, Hindi voice choice, translator passthrough and unavailable error |
| `audio.test.js` | Audio layer ([13](../extension/ui/audio.md#1310-testing)): cue limits and distinct shapes in every pack, mixer gain and switches, pack override, settings normalization and legacy keys, import boundaries of `src/extension/ui/audio/` |
| `global-review.test.js`, `review-session.test.js` | Review all: scan, load plan, per-lecture limit inside the global deck, daily cap and new-card quota, 4:1 mix, interleaving, day log; session retries, stale-state refresh, cards rated in another tab |
| `reminders.test.js` | Badge text and refresher coalescing; reminder settings and log normalization; next reminder across both DST changes (runs with `TZ=Europe/London`); every `decideReminder` skip rule, fatigue, streak saver, snooze; copy in three languages; `runReminder` with a fake environment |
| `gamification-*.test.js`, `outcome-copy.test.js` | Gamification engine: XP and mastery, dedupe, daily goal, streak freezes and repair, quests and chest, v1 → v2 migration, ranks, `todayStatus`, toast choice and copy |

Helper: [tests/helpers/mock-env.js](../../tests/unit/helpers/mock-env.js) `installMockEnv({...})` installs fake `chrome.*`, an in-memory IndexedDB, `BroadcastChannel`, and a programmable Gemini handler, then returns handles to inspect what was written/posted.

## 11.4 E2E suites

| File | Scenario |
| --- | --- |
| `extension.e2e.test.js` | Full panel flow: captions, notes, screenshots, practice, persistence, recall shortcuts, auto-scroll, reduced motion, narrow layout |
| `study-studio.e2e.test.js`, `study-language.e2e.test.js`, `cross-page-language.e2e.test.js` | Studio tabs and language switching across pages |
| `local-player.e2e.test.js` | Local video player |
| `chrome-ai.e2e.test.js` | Built-in AI path with stubbed globals |
| `themes`, `theme-fx`, `theme-moments`, `theme-contrast` | Skins, ambient FX, celebrations, WCAG AA contrast over live scenes (writes images/reports into `output/`, git-ignored). `theme-moments` also covers the XP progress card (`output/theme-xp-card.png`), the sound settings panel and its stored `prefs.sound` (`output/theme-sound-settings.png`), and **Show XP** bringing the badge back after XP is hidden |
| `global-review.e2e.test.js` | Review all across lectures, retries and stored ratings; new-card setting; a card rated in another tab; the toolbar badge (`chrome.action.getBadgeText`) after seeding, a rating and the setting; reminder settings scheduling the `review-reminder` alarm and a run logged as `daily:no-permission` (the permission prompt cannot be automated) |
| `gamification.e2e.test.js` | Quests planned from seeded revisions and mastery backfill; badge, Today strip and its shortcut; recall fixing a weak topic; chest toast on the third quest; a refused rating earns nothing; motivation off writes nothing |

[tests/e2e/fixtures.js](../../tests/e2e/fixtures.js) builds a fake YouTube watch page (`watchHtml`) with player, transcript and chapter markers, launches Chromium with the extension loaded from the repo root, and routes `youtube.com` + Gemini requests to fixtures.

## 11.5 CI

[.github/workflows/ci.yml](../../.github/workflows/ci.yml): on push to `main`/`master` and on every PR → Node 22, `npm ci`, `npx playwright-core install --with-deps chromium`, `npm run verify`. A failing stage stops the pipeline.

## 11.6 Manual release checklist

Automated tests use fixtures; before a release also check against live sites (see [project-handoff.md → Manual release checks](project-handoff.md#manual-release-checks)):

1. Reopen a saved lecture after updating: notes per language, quiz answers, screenshots, review state, **Resume at**.
2. Live YouTube with and without chapters: chapter picker, auto-scroll, pause, seek, ads, **Follow playback**.
3. Gemini in all three languages; regenerate; partial sections.
4. Manual + auto screenshots; flashcard with a nearby frame.
5. Ask, interview, quiz → misses appear as flashcards.
6. Every export format, all notes and single chapter.
7. Library search, sort, bulk export, deletes; keyboard review; reduced motion; narrow panel.
8. Signed-in Udemy lecture with CC.
9. Local video: subtitles upload, Whisper transcription (no key), Gemini transcription (with key), reopen from Library.
10. Review reminders: grant the notification permission from **Studio settings → Reminders**, set the time a few minutes ahead, and check the notification on macOS and Windows: copy, a click on the body, **Review now**, **Snooze 1 hr**. Check the badge drops after a rating and clears at 0.
