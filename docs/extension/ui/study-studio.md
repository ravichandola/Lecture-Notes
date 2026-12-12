# Study Studio

_Docs › Extension › UI_

Entry: [study.html](../../../src/extension/ui/pages/study.html) → [src/extension/ui/features/study/study.tsx](../../../src/extension/ui/features/study/study.tsx) (`StudyApp`).
The old Library page ([library.html](../../../src/extension/ui/pages/legacy/library.html)) now just redirects here via [legacy-library.ts](../../../src/extension/ui/features/library/legacy-library.ts), preserving its query string.

## 8.1 Screen structure

```mermaid
flowchart LR
    subgraph Studio["study.html?video=ID&lang=hinglish&tab=notes"]
        SB["Lecture Library sidebar<br/>lecture-sidebar.tsx<br/>(search, select)"]
        LM["Manage library<br/>library.tsx: LibraryManager<br/>(sort, sizes, bulk export, delete)"]
        HD["Lecture header<br/>language picker, Resume ↗, AI connect"]
        subgraph Tabs
            T1["Notes<br/>study-notes.tsx"]
            T2["Ask<br/>ask.tsx"]
            T3["Interview<br/>practice.tsx"]
            T4["Quiz<br/>practice.tsx"]
            T5["Flashcards<br/>flashcards.tsx"]
        end
    end
    SB --> HD --> Tabs
    SB --> LM
```

- The sidebar has two views: **Lectures** and **Playlists** (create, import/sync a YouTube playlist, reorder, remove). Opening a playlist shows a YouTube-style list with progress; the lecture header gets a Save-to-playlist button, a previous/next stepper and a collapsible description (timestamps seek the video). Entries not studied yet open on YouTube inside the playlist (`watch?v=…&list=…`); local entries open `player.html?video=…&playlist=…`.
- URL params `video`, `lang`, `tab`, `playlist` are the source of truth for what is selected (bookmarkable). Each lecture remembers its last tab and language.
- Layout ([study.css](../../../src/extension/ui/styles/study.css)): above 980px the library is a column beside the lecture; at 980px and below it is an overlay drawer (backdrop click or Escape closes it, and so does picking a lecture, opening Review all, Exam or Manage library). `DRAWER_QUERY` in study.tsx must match the CSS breakpoint. At 640px and below the header buttons go icon-only and the tool tabs scroll sideways.
- Data comes from `listLectures()` (sidebar) and `readHistory(videoId)` → `parseStudyRecords()` (selected lecture).
- Studio listens on `lecture-notes-library` and re-reads when another page changes the lecture.

## 8.2 Notes in another language (backfill)

When the user switches to a language that has fewer notes than another language for the same lecture, Studio fills the gap from saved captions — no video needed.

```mermaid
sequenceDiagram
    autonumber
    participant S as StudyApp
    participant LN as language-notes.ts
    participant AI as ai/client
    participant DB as IndexedDB
    participant BC as BroadcastChannel

    S->>DB: readHistory(videoId)
    S->>LN: planLanguageNotes(records, language)
    LN-->>S: {missing sections (with rows), withoutCaptions, sourceLanguage}
    S->>LN: generateLanguageNotes({concurrency: 2, signal + 150 s per section})
    loop worker × 2
        LN->>AI: generateSectionNotes(rows, last 5 headings, chapter, language)
        AI-->>LN: topics
        LN->>DB: noteRecord → notes:{lang}:{id} (same shape as panel)
        LN->>BC: notes-updated
        LN-->>S: onProgress(done, total)
    end
    Note over LN: first failure stops all workers and is rethrown
```

`planLanguageNotes` only plans sections that **some other language already has topics for** and that still have saved caption rows.

## 8.3 Ask this lecture

```mermaid
flowchart TD
    Q["Question"] --> R["retrieveLectureContext()<br/>ask-retrieval.ts"]
    R --> TOK["tokenize (stop-words removed)"]
    TOK --> LIM{"scope = follow?"}
    LIM -- yes --> LT["limit = watchedThrough<br/>(only watched captions + notes)"]
    LIM -- no --> ALL["no limit"]
    LT --> SPO{"Spoiler guard:<br/>question matches only<br/>unwatched captions / later chapter titles?"}
    SPO -- yes --> BLOCK(["spoilerBlocked — tell user to watch further<br/>or switch to Full lecture"])
    SPO -- no --> SC
    ALL --> SC["BM25-style scoring<br/>(k1 = 1.5, b = 0.75)<br/>rows and notes"]
    SC --> SEL["top 12 rows ± 1 neighbour,<br/>max 24 rows;<br/>top 6 matching notes<br/>(fallback: 16 evenly spaced rows<br/>of current chapter, 4 chapter notes)"]
    SEL --> AI["answerLectureQuestion()<br/>+ last 4 turns + chapter title"]
    AI --> V["validateAskResponse:<br/>≤ 6 claims, each with real cue IDs,<br/>optional note link"]
    V --> SAVE["chat:{lang} (max 50 turns)"]
```

`buildSuggestedQuestions` produces starter questions from the current chapter and note headings.

## 8.4 Quiz & interview

| Step | Quiz | Interview |
| --- | --- | --- |
| Input | Completed topics in selected language, **excluding topics rated Incorrect** | same |
| AI | `generateStudyPractice({kind: 'quiz'})` → ≤10 Qs × 4 options | `kind: 'interview'` → ≤6 Qs with sample answers |
| Storage | `practice:{lang}:quiz` with `answers`, `graded`, `sectionCount` | `practice:{lang}:interview` |
| Grading | Local only — `getQuizProgress()` in [practice.ts](../../../src/extension/backend/domain/practice.ts) | Self-assessed |
| Side effects | Misses → `miss:{lang}:{key}` archive + weak topics (`changeRevision`); XP `quiz` event (100% on ≥5 Qs unlocks *Quiz ace*) | — |
| Stale flag | When new sections are generated after the set, the set is marked stale and the user can regenerate | same |

## 8.5 Flashcards

Code: [revision.ts](../../../src/extension/backend/study/revision.ts) (deck building, weak topics, Anki), [review-schedule.ts](../../../src/extension/backend/domain/review-schedule.ts) (scheduler), [flashcards.tsx](../../../src/extension/ui/features/study/flashcards.tsx) (UI).

### Where cards come from

```mermaid
flowchart LR
    T["Topic terms<br/>(with a real definition)"] --> D
    C["Topic concepts<br/>(skip generic headings like Intro, Recap)"] --> D
    DG["Named diagram steps<br/>(skip 'Step 1' style labels)"] --> D
    M["Archived quiz misses<br/>miss:{lang}:{key}"] --> D
    D["buildFlashcards()<br/>stable id from original content + timestamp<br/>(not from prompt wording)"] --> DEDUPE["de-duplicate<br/>(handles C vs C++)"]
    DEDUPE --> ENR["attach schedule state,<br/>weak flag, nearest frame<br/>(≤ 12 s, same section)"]
    ENR --> DECK["dailyDeck()"]
```

Prompts are language-aware, e.g. Hinglish term card: **"Transformer kya hai?"**.

### Leitner scheduling

Boxes are **1, 2, 4, 8, 16 days**; due times are local midnight.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> New
    New --> B1: Again / Hard / Good
    New --> B2: Easy
    B1 --> B1: Again / Hard
    B1 --> B2: Good
    B1 --> B3: Easy
    B2 --> B1: Again
    B2 --> B2: Hard
    B2 --> B3: Good
    B2 --> B4: Easy
    B3 --> B1: Again
    B3 --> B3: Hard
    B3 --> B4: Good
    B3 --> B5: Easy
    B4 --> B1: Again
    B4 --> B4: Hard
    B4 --> B5: Good
    B4 --> B5: Easy
    B5 --> B1: Again
    B5 --> B5: Hard / Good / Easy

    state "Box 1 · 1 day" as B1
    state "Box 2 · 2 days" as B2
    state "Box 3 · 4 days" as B3
    state "Box 4 · 8 days" as B4
    state "Box 5 · 16 days" as B5
```

`scheduleCard()` also tracks `reps`, `lapses`, `lastReviewedAt`, `lastRating`. Legacy interval values map to the highest box they already reached.

### Daily deck rules — `dailyDeck()`

```mermaid
flowchart TD
    A["all cards"] --> B["due today and not yet reviewed today<br/>sorted: due → weak → quiz-miss → dueAt"]
    B --> C["take up to 20 − reviewedToday<br/>(DAILY_LIMIT = 20 per lecture × language)"]
    A --> D["new quiz misses on cards already<br/>reviewed today → front of deck"]
    A --> E["'Again' retries from today →<br/>re-inserted after ≤ 2 other cards"]
    C & D & E --> F(["session deck"])
```

A retry re-uses the card's existing daily allowance (it doesn't count twice). **Review tomorrow** defers a retry.

### Weak topics

| Event | Effect |
| --- | --- |
| Quiz graded with a wrong answer | `recordQuizWeakTopics` → `quizMisses++`, `lastMissedAt` |
| Flashcard rated **Again** | `updateWeakTopicOnReview` → `reviewMisses++` |
| All known missed cards recalled with Good/Easy after the miss | Topic resolves |
| **Mastered** button | `resolveTopic` |
| Later miss | Re-opens |

All writes go through `changeRevision()` (one IndexedDB transaction) so the panel and Studio can't overwrite each other.

## 8.6 Library manager

[library.tsx](../../../src/extension/ui/features/library/library.tsx) + [library-data.ts](../../../src/extension/backend/study/library-data.ts):

| Feature | Implementation |
| --- | --- |
| Search | `matchLecture()` over title, chapters, note search items and terms; returns snippets around matches |
| Sort | `notes` (most topics), `size`, `watched`, `title` |
| Sizes | Byte size of JSON per record, frame bytes separately, plus `navigator.storage.estimate()` |
| Open notes | `buildLectureNotes()` projects stored records into `NoteSection[]` |
| Resume | `videoLink(id, watchedThrough)`; local lectures use `openLocalPlayerTab` |
| Clear screenshots / Delete lecture | `deleteLectureFrames` / `deleteLecture` (+ local file handle) then broadcast |
| Export library | See [Exports](exports.md#96-library-zip) |

## 8.7 Review all (global queue)

`study.html?mode=review` opens one flashcard session across every lecture and language ([global-review.tsx](../../../src/extension/ui/features/study/global-review.tsx)). The full design and its reasons are in [plans/global-review-and-reminders.md](../../plans/global-review-and-reminders.md).

```mermaid
flowchart TD
    A["scanReviewSources()<br/>keys + revision:*, miss:*, view values"] --> B["planDeckLoads()<br/>due lectures, then new-card candidates"]
    B --> C["readLectureParts()<br/>no rows, no frames"]
    C --> D["deckFromRecords() → buildFlashcards()<br/>same cards as the per-lecture tab"]
    D --> E["composeGlobalDeck()<br/>per-lecture DAILY_LIMIT, daily cap, new quota,<br/>4 reviews : 1 new, interleave"]
    E --> F["ReviewSession<br/>review-session.ts"]
    F -- rate --> G["changeRevision(videoId, lang, rateRevision)"]
```

- `loadTodaysDeck()` in [global-deck.ts](../../../src/extension/backend/study/global-deck.ts) is the single source of today's count. The header button, the sidebar row and the toolbar badge all call it.
- Ratings go through the same `changeRevision` + `rateRevision` as the per-lecture deck, so the 20-per-lecture limit, weak topics, XP and quests behave the same. After each rating the session takes the stored revision back, so a retry is not refused as stale.
- New cards are counted in `notestreamReviewDay` by `noteReviewed()` from both decks.

## 8.8 Review badge and reminders

Both run in the service worker. The decisions are pure functions in [domain/reminders.ts](../../../src/extension/backend/domain/reminders.ts); [extension/review-badge.ts](../../../src/extension/backend/worker/review-badge.ts) and [extension/reminders.ts](../../../src/extension/backend/worker/reminders.ts) gather input and call Chrome.

| Alarm | Set | Does |
| --- | --- | --- |
| `review-refresh` | On install/startup, then after each run: in an hour, or 5 s after local midnight if sooner | Refreshes the badge |
| `review-reminder` | From `notestreamReminders` on install/startup (kept if already pending) and whenever the settings change | Runs `decideReminder` (`daily`), then schedules the next day |
| `review-streak-saver` | After a daily reminder is shown: 2½ h later, same day only | `decideReminder` (`streak`) |
| `review-snooze` | **Snooze 1 hr** | `decideReminder` (`snooze`) |

All alarms are one-shot (`when`), so the local time stays right across DST and time-zone changes.

**Badge:** `refreshBadge()` sets `badgeText(loadTodaysDeck().cards.length)` (`99+` above 99, empty at 0) in brand purple. Besides the alarm, it runs 1.5 s after a `review-changed` message and after changes to `notestreamReview` or `notestreamReminders`. `createBadgeRefresher` runs one refresh at a time and coalesces bursts.

**Reminder:** `readReminderSnapshot()` reads settings, the log, progress (`notestreamProgress2` with `normalizeProgress` + `todayStatus`; `ui/fx/xp-store.ts` is not imported because it pulls in React), the motivation switch from `lectureNotesComfort`, and today's deck. `decideReminder()` skips, in order:

| Reason | When |
| --- | --- |
| `disabled` | Reminder off |
| `late` | Fired more than 3 h after its time (Chrome closed or asleep) |
| `day-off`, `snoozed` | Not a chosen weekday; snoozed (daily and streak runs) |
| `clicked` | Snooze run after the learner already clicked today |
| `already-shown` | Daily, or streak saver, already shown today |
| `streak-saver-off`, `daily-not-ignored`, `streak-safe` | Streak saver: setting off; no unanswered reminder today; streak under 3, goal met or motivation off |
| `goal-met` | Today's goal is met |
| `studying` | A card was rated in the last 2 h |
| `fatigue` | `ignoredInRow ≥ 3`: at most every other day. `≥ 7`: weekly |
| `nothing-due` | No due cards, no open weak topics and no streak at risk |
| `no-permission` | The optional `notifications` permission is not granted (checked by the worker) |

Otherwise it shows one kind: `due` (cards waiting), else `weak` (open weak topics), else `streak`. The reason for a skip is stored in `notestreamReminderLog.lastSkip`, e.g. `daily:goal-met`.

A shown day counts as ignored once it is over without a click or a review (`settleReminderLog`). A click resets the run to 0, and so does **Remind me daily again** in settings.

**Copy** is in Hinglish, English and Hindi, chosen from the lecture rated most recently (`reminderLanguage`; Hinglish when nothing has been rated). Lecture titles appear only with `showTitles`. A click on the notification or **Review now** focuses an open `study.html?mode=review` tab or opens one with `&src=reminder`.

**Permission:** `notifications` is in `optional_permissions`. [reminder-settings.tsx](../../../src/extension/ui/features/study/reminder-settings.tsx) calls `chrome.permissions.request` inside the click, before any `await`, and saves `enabled: true` only if it is granted. The `chrome.notifications` namespace exists only after the grant, so the worker registers its click listeners at the top level when it can, and otherwise on `permissions.onAdded`.

## 8.9 Exam mode and exam packs

`study.html?mode=exam&id=…` opens the exam screen ([exam-mode.tsx](../../../src/extension/ui/features/study/exam-mode.tsx)). The design, planner rules and rollout are in [plans/exam-mode-and-revision-planner.md](../../plans/exam-mode-and-revision-planner.md).

```mermaid
flowchart TD
    A["Exam form<br/>playlist, picked lectures, or exam pack"] --> B["saveExam()<br/>notestreamExams (chrome.storage.local)"]
    P["parseExamPack()<br/>domain/exam-pack.ts"] --> Q["findPackPlaylist() or playlists.create()"] --> A
    B --> C["loadSyllabus()<br/>exam-data.ts: summaries, playlist entries, card counts"]
    C --> D["planExam()<br/>domain/exam-plan.ts"]
    D --> E["todaysTasks()<br/>frozen in notestreamExamDay"]
    E --> F["checkToday()<br/>ticks from real progress"]
```

- **Pure logic** is in [domain/exam-plan.ts](../../../src/extension/backend/domain/exam-plan.ts) (settings, calendar, `planExam`, readiness, today's list, `capDueForExam`, `examFocusLectures`) and [domain/exam-pack.ts](../../../src/extension/backend/domain/exam-pack.ts). Storage is [platform/storage/exams.ts](../../../src/extension/backend/database/exams.ts), under the `notestream-exams` Web Lock.
- **Only settings and revision-round ticks are stored.** The plan is rebuilt from `listLectures()`, the exam's playlist entries (durations of unopened lectures) and each lecture's deck on every view, and when another page writes lecture data (`lecture-notes-library` channel, debounced 800 ms).
- **Review all:** `rateRevision` calls `capDueForExam` with the nearest exam that has the lecture, in both decks. `composeGlobalDeck` takes `examFocusLectures` as its focus in an exam's last 7 days and the exam filter's lecture ids.
- **Reminders:** the service worker calls `loadExamReminder()` ([exam-data.ts](../../../src/extension/backend/study/exam-data.ts)), which runs the same plan, frozen list and checks as the screen; see §8.8 for how `decideReminder` uses it.
- **Exam packs:** `parseExamPack()` takes the file text (≤ 1 MB), checks `format` and `version`, keeps YouTube ids (or ids from YouTube URLs) in order without repeats, and returns a sentence for every refusal. The form holds the parsed pack in memory and saves nothing until **Create plan**: then `findPackPlaylist()` reuses a playlist with the same title and lectures, else `playlists.create(title, packEntries(pack))` saves one, and the exam is saved with its `playlistId`. The pack's `weight` and `notes` are not read yet.
- The empty-library screen gives way to the exam screen, so a learner with no saved lectures can start from a pack.
