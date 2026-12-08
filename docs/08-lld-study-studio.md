# 8. LLD — Study Studio

Entry: [study.html](../study.html) → [src/features/study/study.tsx](../src/features/study/study.tsx) (`StudyApp`).
The old Library page ([library.html](../library.html)) now just redirects here via [legacy-library.ts](../src/features/library/legacy-library.ts), preserving its query string.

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
| Grading | Local only — `getQuizProgress()` in [practice.ts](../src/domain/practice.ts) | Self-assessed |
| Side effects | Misses → `miss:{lang}:{key}` archive + weak topics (`changeRevision`); XP `quiz` event (100% on ≥5 Qs unlocks *Quiz ace*) | — |
| Stale flag | When new sections are generated after the set, the set is marked stale and the user can regenerate | same |

## 8.5 Flashcards

Code: [revision.ts](../src/features/study/revision.ts) (deck building, weak topics, Anki), [review-schedule.ts](../src/domain/review-schedule.ts) (scheduler), [flashcards.tsx](../src/features/study/flashcards.tsx) (UI).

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

[library.tsx](../src/features/library/library.tsx) + [library-data.ts](../src/features/library/library-data.ts):

| Feature | Implementation |
| --- | --- |
| Search | `matchLecture()` over title, chapters, note search items and terms; returns snippets around matches |
| Sort | `notes` (most topics), `size`, `watched`, `title` |
| Sizes | Byte size of JSON per record, frame bytes separately, plus `navigator.storage.estimate()` |
| Open notes | `buildLectureNotes()` projects stored records into `NoteSection[]` |
| Resume | `videoLink(id, watchedThrough)`; local lectures use `openLocalPlayerTab` |
| Clear screenshots / Delete lecture | `deleteLectureFrames` / `deleteLecture` (+ local file handle) then broadcast |
| Export library | See [Exports](09-lld-exports.md#96-library-zip) |
