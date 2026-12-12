# Storage & sync

_Docs › Extension › Backend_

## 6.1 Overview of every persisted value

| Store | Name / key | Written by | Contents | Lifetime |
| --- | --- | --- | --- | --- |
| IndexedDB | `lecture-notes` → `lectures` | panel, studio, player | All lecture data (one record per *part*) | Until deleted by user |
| IndexedDB | `lecture-notes` → `prints` | export | PDF print jobs | 1 hour (expired rows purged on next write) |
| IndexedDB | `notestream-local-handles` → `handles` | player | `FileSystemFileHandle` per local lecture, for 1-click reopen | Until lecture deleted |
| IndexedDB | `notestream-playlists` → `playlists` | player, studio | Playlists (`{id, title, items[{videoId,title,duration,…}], source?: {kind:'youtube', listId, syncedAt}}`) | Until deleted by user |
| IndexedDB | `notestream-playlists` → `videos` | player, studio | Video description, channel, publish date (fetched from YouTube or written by the user) | Permanent |
| chrome.storage.session | `geminiKey` | panel, studio | Gemini API key | Until Chrome restarts / Disconnect |
| chrome.storage.local | `aiMode` | settings | `auto` \| `gemini` \| `chrome` | Permanent |
| chrome.storage.local | `lectureNotesComfort` | settings | Reading prefs (theme, skin, font, effects, motivation…). `sound` holds the theme sound settings `{enabled, volume, pack, events}`, owned by the audio layer ([13.8](../ui/audio.md#138-settings-and-storage)); flat `sounds`/`soundVolume` from older versions are migrated on read | Permanent |
| chrome.storage.local | `notestreamProgress2` | XP store | Progress v2: XP, mastery, streak and freezes, counters, today's log and quests, last 60 days, achievements, dedupe keys ([10.5](../ui/themes-fx-xp.md#105-gamification-xp-mastery-streaks-quests-achievements)) | Permanent |
| chrome.storage.local | `notestreamProgress` | XP store | Progress v1, read once to migrate to v2; never written | Permanent (legacy) |
| chrome.storage.local | `notestreamReview` | studio settings | Review all size `{dailyCap: 30\|60\|100\|null, newPerDay: 0\|5\|10\|20, interleave}` | Permanent |
| chrome.storage.local | `notestreamReviewDay` | studio, global review | `{day, newIntroduced}`: new cards introduced today, for the new-card quota only (never XP) | Replaced the next day |
| chrome.storage.local | `notestreamReminders` | studio settings | `{enabled, time: 'HH:MM', days: [0–6], streakSaver, badge, showTitles}` | Permanent |
| chrome.storage.local | `notestreamReminderLog` | service worker | `{lastShownDay, streakShownDay, lastClickedDay, ignoredInRow, settledDay, snoozeUntil, lastSkip}` | Permanent |
| localStorage | `lecture-notes-comfort` | theme | Mirror of reading prefs for the synchronous `theme-init.js` | Permanent |
| localStorage | `notestream-player-prefs` | player | Player-only UI prefs | Permanent |
| In memory only | flashcard drafts, regenerate Undo, active Gemini key fallback | — | — | Page lifetime |

## 6.2 The `lectures` store

Code: [src/extension/backend/database/history.ts](../../../src/extension/backend/database/history.ts), decoders in [record-values.ts](../../../src/extension/backend/database/record-values.ts).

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

A BroadcastChannel message does not wake a sleeping service worker. So `notifyHistoryChange` also sends the runtime message `{type: 'review-changed'}` for every type except `frames-cleared`, and the worker refreshes the toolbar badge ([8.8](../ui/study-studio.md#88-review-badge-and-reminders)).

## 6.4 Lecture identity — [lecture-source.ts](../../../src/extension/backend/domain/lecture-source.ts)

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

## 6.4.1 Playlists — [playlists.ts](../../../src/extension/backend/database/playlists.ts)

Playlists live in their own database so `lecture-notes` keeps its schema. A playlist only references lecture ids; deleting a lecture never edits a playlist, and deleting a playlist never deletes notes. Edits go through `changePlaylist()` (one read-modify-write transaction) and are broadcast on `BroadcastChannel("notestream-playlists")`.

**YouTube sync** ([playlist-sync.ts](../../../src/extension/backend/platform/youtube/playlist-sync.ts)): the extension page fetches `youtube.com/playlist?list=…` (allowed by the existing `https://www.youtube.com/*` host permission, with cookies, so private lists work when signed in), reads `ytInitialData`, then follows `youtubei/v1/browse` continuation pages (max 60 pages / 5000 videos). `applyPlaylistSync()` makes YouTube's order win, drops videos removed on YouTube and keeps hand-added non-YouTube entries. Synced playlists re-sync quietly in Study Studio when older than 12 h.

**Descriptions**: `useVideoMeta()` reads `videos`; for YouTube ids it fetches `ytInitialPlayerResponse` from the watch page once (refreshed weekly). A description the user edits is marked `edited` and never overwritten. Page text is rendered as text only; `linkifyDescription()` turns `http(s)` URLs, `m:ss` timestamps and hashtags into links/buttons.

## 6.5 Compatibility rules (do not break)

1. Database name `lecture-notes`, version `1`, store names and keyPath are part of every user's saved data. A schema change needs an `onupgradeneeded` migration that keeps old records.
2. Part key formats above are a public contract between panel, studio, player and exports.
3. The extension ID (= unpacked folder for side-loaded installs) is the IndexedDB origin. Moving folders loses data.
4. Pages live in `extension/pages/`. The old root addresses (`panel.html`, `study.html`, `player.html`, `library.html`) must stay as forwarding stubs, because saved notes and bookmarks link to them.

## 6.6 Backup and restore

Saved data belongs to one extension ID, so moving to another install needs a file. The page `extension/pages/backup.html` (Manage library → **Backup & restore**, on every plan) downloads and restores it. Code: [database/backup.ts](../../../src/extension/backend/database/backup.ts).

```mermaid
flowchart LR
    subgraph Old["Old install"]
        DB1[("lecture-notes<br/>notestream-playlists<br/>chrome.storage.local<br/>localStorage")]
    end
    F["backup .ndjson<br/>one JSON object per line"]
    subgraph New["New install"]
        CHK["check whole file"] --> WR["write, one transaction per lecture"]
        WR --> DB2[("same stores")]
    end
    DB1 -- "createBackup" --> F -- "restoreBackup" --> CHK
```

| Included | Left out |
| --- | --- |
| Every `lectures` record (notes, screenshots, flashcards, progress), playlists and video descriptions | Gemini key, account sign-in tokens, cached Free plan |
| Settings and XP in `SETTING_KEYS`, page preferences in `LOCAL_KEYS` | Local video file handles (re-open the file; its notes are matched by name, size and time) and unfinished print jobs |

Restore rules: a damaged or cut-off file writes **nothing**; a lecture or playlist that is already saved is **left untouched**; settings and progress are taken **from the backup**. A new storage key that should survive a move must be added to `SETTING_KEYS` or `LOCAL_KEYS`.

