# 6. LLD — Storage & sync

## 6.1 Overview of every persisted value

| Store | Name / key | Written by | Contents | Lifetime |
| --- | --- | --- | --- | --- |
| IndexedDB | `lecture-notes` → `lectures` | panel, studio, player | All lecture data (one record per *part*) | Until deleted by user |
| IndexedDB | `lecture-notes` → `prints` | export | PDF print jobs | 1 hour (expired rows purged on next write) |
| IndexedDB | `notestream-local-handles` → `handles` | player | `FileSystemFileHandle` per local lecture, for 1-click reopen | Until lecture deleted |
| chrome.storage.session | `geminiKey` | panel, studio | Gemini API key | Until Chrome restarts / Disconnect |
| chrome.storage.local | `aiMode` | settings | `auto` \| `gemini` \| `chrome` | Permanent |
| chrome.storage.local | `lectureNotesComfort` | settings | Reading prefs (theme, skin, font, effects, sounds, motivation…) | Permanent |
| chrome.storage.local | `notestreamProgress` | XP store | XP, level, streak, counters, achievements | Permanent |
| localStorage | `lecture-notes-comfort` | theme | Mirror of reading prefs for the synchronous `theme-init.js` | Permanent |
| localStorage | `notestream-player-prefs` | player | Player-only UI prefs | Permanent |
| In memory only | flashcard drafts, regenerate Undo, active Gemini key fallback | — | — | Page lifetime |

## 6.2 The `lectures` store

Code: [src/platform/storage/history.ts](../src/platform/storage/history.ts), decoders in [record-values.ts](../src/platform/storage/record-values.ts).

```mermaid
erDiagram
    LECTURE ||--o| PROGRESS : "part = progress"
    LECTURE ||--o| VIEW : "part = view"
    LECTURE ||--o{ ROWS : "part = rows:{bucketStart}"
    LECTURE ||--o{ NOTES : "part = notes:{lang}:{sectionStart}"
    LECTURE ||--o{ EDITS : "part = edits:{lang}:{sectionStart}"
    LECTURE ||--o{ CLEARED : "part = cleared:{lang}"
    LECTURE ||--o{ FRAME : "part = frame:{second}"
    LECTURE ||--o{ PRACTICE : "part = practice:{lang}:quiz|interview"
    LECTURE ||--o{ CHAT : "part = chat:{lang}"
    LECTURE ||--o{ MISS : "part = miss:{lang}:{key}"
    LECTURE ||--o{ REVISION : "part = revision:{lang}"

    LECTURE {
        string videoId PK "YouTube id | udemy:/course/... | local:..."
    }
    PROGRESS {
        string title
        number duration
        number watchedThrough "merged with max()"
        array chapters
        bool fullTranscript
    }
    VIEW {
        string language
        string scope "follow | all"
        number selectedChapter
        bool autoFrames
        object practice
    }
    ROWS {
        array rows "CaptionRow[] in a fixed 30 s bucket"
    }
    NOTES {
        array topics "NoteTopic[]; [] = skipped"
        string signature "JSON of rows used"
        number first
        number last
    }
    EDITS {
        array userLines
        object ratings "topicIndex -> good|bad + reason"
        bool locked
    }
    CLEARED {
        number cutoff "-1 = resume"
    }
    FRAME {
        number start
        string image "JPEG data URL"
        object visual "fingerprint pixels, edgeRatio, flatRatio"
    }
    PRACTICE {
        array questions
        array answers
        bool graded
        number sectionCount
    }
    CHAT {
        array turns "max 50"
    }
    MISS {
        string key
        string front
        number missedAt
    }
    REVISION {
        object cards "cardId -> CardSchedule"
        object weakTopics "key -> WeakTopic"
    }
```

Physical record shape: `{videoId, part, value}` with keyPath `['videoId','part']` and index `video` on `videoId`.

### Write semantics

| Function | Behaviour |
| --- | --- |
| `writeHistory(videoId, parts)` | One read-write transaction. `progress` is **merged**: `watchedThrough = max(old, new)`, `fullTranscript = old ‖ new`, chapters kept if new list is empty. `miss:*` with `missedAt === 0` is insert-only (backfill never overwrites a real miss). Everything else is `put`. |
| `changeRevision(videoId, lang, update, extraParts)` | Read-modify-write of `revision:<lang>` inside **one transaction** (safe when panel and studio rate cards at once), then broadcasts `revision-updated`. |
| `deleteLecture` / `deleteLectureFrames` / `deleteLectureNotes(lang?)` / `deleteSectionRecords` | Key-cursor over the `video` index, delete matching parts. |
| `listLectures()` | Full cursor scan → `LectureSummary[]` with byte sizes, per-language stats and a search index (headings, explanations, points, code, diagram text, terms). |
| `preparePrint(doc)` / `readPrint(id)` | Print jobs with 1 h expiry. |

### Read semantics — decode at the boundary

Every value read from IndexedDB is `unknown` and goes through a decoder (`readCaption`, `readStoredSummary`, `readStoredEdits`, `readScreenshot`, `readChapters`, `readRevision`). Old records get defaults instead of crashing. **Unknown parts are preserved** — never delete records you don't recognise.

## 6.3 Cross-page change events

```mermaid
sequenceDiagram
    participant A as Page A (e.g. Study Studio)
    participant DB as IndexedDB
    participant BC as BroadcastChannel "lecture-notes-library"
    participant B as Page B (e.g. Side panel)

    A->>DB: writeHistory / changeRevision / delete
    A->>BC: {type, videoId, origin: PAGE_ID}
    BC-->>A: (own message — ignored via isOwnHistoryChange)
    BC-->>B: message
    B->>DB: re-read affected records
    B-->>B: publish / setState
```

| `type` | Sent when | Typical listener reaction |
| --- | --- | --- |
| `notes-updated` | notes or edits written; local transcript saved | Panel merges saved notes; Studio refreshes |
| `revision-updated` | flashcard rating, quiz graded, mastery | Panel due-count refresh; Studio refresh |
| `study-updated` | practice / chat changed | Panel `syncStudyData` |
| `frames-cleared` | Library "Clear screenshots" | Panel drops frames |
| `deleted` | Library "Delete lecture" | Panel drops sessions; Studio removes card |

## 6.4 Lecture identity — [lecture-source.ts](../src/domain/lecture-source.ts)

```mermaid
flowchart TD
    U["tab URL"] --> Y{"www.youtube.com/watch?v=ID"}
    Y -- yes --> YID(["ID"])
    U --> D{"www.udemy.com/course/slug/learn/lecture/N"}
    D -- yes --> DID(["udemy:/course/slug/learn/lecture/N<br/>(query, hash, trailing / ignored)"])
    U --> L{"chrome-extension://{own id}/player.html?video=local:…"}
    L -- yes --> LID(["local:slug-size36-mtime36"])
    U --> N(["null → panel shows 'Open a lecture'"])
```

`makeLocalLectureId(file)` derives a stable id from file name, size and last-modified time, so re-opening the same file finds its notes. `videoLink(id, t)` turns any id back into a URL (YouTube `&t=`, Udemy lecture page, or `player.html?video=&t=`).

## 6.5 Compatibility rules (do not break)

1. Database name `lecture-notes`, version `1`, store names and keyPath are part of every user's saved data. A schema change needs an `onupgradeneeded` migration that keeps old records.
2. Part key formats above are a public contract between panel, studio, player and exports.
3. The extension ID (= unpacked folder for side-loaded installs) is the IndexedDB origin. Moving folders loses data.
4. Page URLs (`panel.html`, `study.html`, `player.html`, `pdf-preview.html`, `library.html`) must stay at the extension root.
