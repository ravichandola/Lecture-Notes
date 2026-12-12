# Plan: Global review queue + review reminders

Status: **Phases A–E done** (Review all, the toolbar badge, the daily reminder, docs and store text). Open: owner decisions 2–5 in §8 (built with the badge on and the streak saver kept, both switchable). · Date: 2026-12-08 · Defaults in §8.1 confirmed by the owner

Goal: turn flashcard review from "open each lecture and review it" into **one daily session across every lecture**, and bring the learner back to it every day.

1. **Global review queue**: one "Review all" session that mixes due cards from all lectures and languages, with daily caps the learner controls.
2. **Reminders**: a due-count badge on the toolbar icon, plus an opt-in daily notification that sends the learner straight into the session.

Everything stays local. No server, no account, no IndexedDB schema change. This work does not depend on [managed-ai-and-sync.md](managed-ai-and-sync.md) and can ship before it.

---

## 1. Why: what is wrong today

| Today | Problem |
| --- | --- |
| The deck is built per lecture and language (`buildFlashcards` in [revision.ts](../../src/extension/ui/features/study/revision.ts)) | A learner with 15 lectures must open 15 decks to clear their due cards. Most won't. |
| `DAILY_LIMIT = 20` is per lecture and language ([review-schedule.ts](../../src/extension/backend/domain/review-schedule.ts)) | No limit applies across lectures, so the real daily workload is unknown and can't be controlled. |
| New cards have `dueAt = 0`, so `isCardDue` treats every new card as due | Up to 20 new cards per lecture count as due. Summed across lectures, the number is too large to present. |
| The "recall" quest jumps to `mostDue` ([quest-target.ts](../../src/extension/ui/features/study/quest-target.ts)) | It sends the learner to one lecture, and the other lectures' due cards stay hidden. |
| Nothing brings the learner back | Spaced repetition only works if reviews happen on the due day. Without a prompt to return, intervals slip and the streak breaks. |

The pieces already exist. `reviewLoad()` in [history.ts](../../src/extension/backend/database/history.ts) already scans every lecture's `revision:*` records cheaply, and `changeRevision()` already writes each lecture's review state in its own transaction. `recordStudy` already keys card XP by `videoId:cardId`. What is missing is a deck that combines lectures, a screen for it, and a reason to come back.

---

## 2. Guiding decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Storage | **No change to the `lecture-notes` DB.** Review state stays in `revision:{lang}` per lecture. New settings go in `chrome.storage.local`. | Compatibility rule 1 in [06-lld-storage.md](../06-lld-storage.md). The per-lecture deck and the global deck read and write the same records, so they always agree. |
| Per-lecture limit | **Keep `DAILY_LIMIT = 20` per lecture and language.** Add a separate global cap on top of it. | `rateRevision → canRateCard` enforces the per-lecture limit at write time. The global deck must respect it, or ratings would be refused silently. |
| New cards | Introduced through a **global "new per day" quota** (default 10), not counted as due | Keeps "due" meaningful and the session short. |
| Deck logic | A **pure** function in `src/domain/` | It can be tested in Node like the rest of `domain/`, and the service worker can reuse it later. |
| UI reuse | Extract the single-card view out of `FlashcardsDeck` and use it in both decks | One card UI, one set of keyboard shortcuts, one rating flow. |
| Badge | **On by default.** No permission needed. | Lowest-friction reminder there is. |
| Notifications | **Opt-in.** `notifications` goes in `optional_permissions` and is requested from the toggle. | A new required permission with an install warning disables the extension for existing users until they accept it. |
| Alarms | `alarms` added to required `permissions` | It shows no install warning, so updating does not interrupt users. |
| Notification language | The learner's preferred notes language (Hinglish by default) | Matches the product voice. |

---

## 3. Global review queue

### 3.1 Data flow

```mermaid
flowchart TD
    A["study.html?mode=review"] --> B["scanReviewSources()<br/>key cursor, reads only revision:* and miss:* values"]
    B --> C{"lecture-language has<br/>due reviewed cards, quiz misses,<br/>or is a new-card candidate?"}
    C -- yes --> D["readLectureParts(videoId, lang)<br/>notes, edits, miss, practice:quiz, revision, progress<br/>(no rows, no frames)"]
    D --> E["buildLectureNotes → buildFlashcards<br/>(existing code)"]
    E --> F["composeGlobalDeck(lectureDecks, settings, now)<br/>pure, src/extension/backend/domain/global-review.ts"]
    F --> G["GlobalReview UI"]
    G -- rate --> H["changeRevision(videoId, lang, rateRevision)"]
    H --> I["recordStudy({type:'card', cardId: videoId:id})"]
    H --> J["notifyHistoryChange + runtime message 'review-changed'"]
```

### 3.2 Storage: two new read helpers in `history.ts` (no schema change)

```ts
/** One cursor over keys only. Reads revision:* and miss:* values; counts notes:{lang}:* keys. */
export async function scanReviewSources(now = Date.now()): Promise<ReviewSource[]>;

interface ReviewSource {
  videoId: string;
  language: Language;
  reviewedDue: number;      // cards with lastReviewedAt > 0 and dueAt <= now, not reviewed today
  reviewedToday: number;    // feeds the per-lecture DAILY_LIMIT
  quizMisses: number;       // miss:{lang}:* not yet recalled
  noteSections: number;     // notes:{lang}:* keys: is it a new-card candidate?
  preferredLanguage: boolean; // matches the lecture's view.language
  lastStudiedAt: number;    // max lastReviewedAt, used for ordering new cards
}

/** Reads only the parts a deck needs, by primary-key range [videoId, prefix] .. [videoId, prefix + '￿']. */
export async function readLectureParts(videoId: string, language: Language): Promise<HistoryRecord[]>;
```

- `readLectureParts` skips `rows:*` (captions) and `frame:*` (images), which are the heavy records. A card's screenshot is fetched lazily, only when its answer is revealed: `readFrameNear(videoId, start)`.
- `reviewLoad()` can be rewritten on top of `scanReviewSources()` so the quests, the badge and the global deck all count the same way. Not done in Phase A, to keep quest planning unchanged; do it with the badge in Phase C.

### 3.3 Deck composition: `src/extension/backend/domain/global-review.ts` (pure)

```ts
export interface LectureDeck {
  videoId: string; language: Language; title: string;
  cards: Flashcard[];          // from buildFlashcards
  reviewedToday: number;       // per lecture-language, for DAILY_LIMIT
}
export interface ReviewSettings { dailyCap: number; newPerDay: number; interleave: boolean }
export const DEFAULT_REVIEW_SETTINGS = {dailyCap: 60, newPerDay: 10, interleave: true};

export function composeGlobalDeck(decks: LectureDeck[], settings: ReviewSettings,
  today: {reviewed: number; newIntroduced: number}, now = Date.now()): GlobalCard[];
```

Rules, applied in order:

1. **Per lecture:** take `dailyDeck(cards, reviewedToday, now)`. This keeps today's retries, repeated quiz misses and the 20-per-lecture limit exactly as they work now.
2. **Split** each lecture's deck into *review* cards (`state.lastReviewedAt > 0`, or quiz misses) and *new* cards (never reviewed).
3. **Review cards:** retries first, then quiz misses, then weak, then most overdue (`dueAt` ascending). Cap at `dailyCap − today.reviewed`.
4. **New cards:** at most `newPerDay − today.newIntroduced`. Take them from the learner's preferred language only, so the same lecture is not taught twice in two languages. Prefer the lecture studied most recently, then the lecture order of the active playlist. Within a lecture, keep note order (by `start`) so concepts arrive in the order they were taught.
5. **Mix:** one new card after every 4 review cards. With `interleave` on, avoid two cards in a row from the same lecture when another lecture has a card waiting. Mixing topics this way, known as interleaving, improves long-term recall.
6. Each `GlobalCard` is a `Flashcard` with `videoId`, `language` and `lectureTitle` set. `videoId` is already an optional field on `Flashcard`.

**Counting new cards introduced today:** once a card is rated, its stored state can no longer show whether it was new. So keep a small day log in `chrome.storage.local`:

```json
"notestreamReviewDay": {"day": "2026-12-08", "reviewed": 23, "newIntroduced": 6}
```

It is written by one helper, `noteReviewed(card)`, called from **both** `handleReviewCard` in [study.tsx](../../src/extension/ui/features/study/study.tsx) and the global session. It runs under the same Web Lock pattern as `recordStudy`. The day log only controls caps, never XP. If it is lost, the worst case is a few extra new cards that day.

### 3.4 Session behaviour

- **Rating:** call `changeRevision(card.videoId, card.language, cur => rateRevision(cur, card, rating))`. This is the same call the per-lecture deck makes, so weak topics, mastery and quest events behave the same way.
- **Stale state guard:** `rateRevision` refuses a card whose `state.lastReviewedAt` no longer matches the stored value. After every rating, replace the card's `state` in the session with the value `changeRevision` returned. Without this, a retried card would be silently refused.
- **Again:** reinsert the card 3 positions later, matching the per-lecture "after up to two other reviews" rule. Keep **Review tomorrow**.
- **Live updates:** listen on `HISTORY_CHANNEL`. If another page changes a lecture in the deck, rebuild that lecture's cards and drop any already rated elsewhere.
- **XP and quests:** unchanged. `recordStudy({type: 'card', cardId: videoId + ':' + card.id, ...})` plus `weak-resolved` events, exactly as in `handleReviewCard`.
- **End of session:** the summary shows reviewed, recalled on retry, left for tomorrow, a short list of each lecture's weak topics with timestamps, and "Next review: tomorrow, ~N cards".

### 3.5 UI

| Where | Change |
| --- | --- |
| **Study Studio header** | A **Review all · 14** button, shown when anything is due. Opens `study.html?mode=review`. |
| **Library sidebar** | A "Today's review" row at the top, with the due count and lecture count. |
| **Today strip** | The `review-due` and `review-any` quests open the global review instead of `mostDue` (`questTarget` gains `{mode: 'review'}`). |
| **New component** `src/extension/ui/features/study/global-review.tsx` | Progress (`12 / 35 · ~6 min`), and the card with a **lecture chip** (title + language) above the front. The timestamp opens the source lecture at that time. |
| **Refactor** [flashcards.tsx](../../src/extension/ui/features/study/flashcards.tsx) | Extract `FlashcardCard` (front, options, recall form, answer, ratings, shortcuts) out of `FlashcardsDeck`. Both decks use it. No visible change to the per-lecture deck. |
| **Review settings** (Studio settings → Daily review) | Daily review cap 30 / **60** / 100 / No cap; new cards per day 0 / 5 / **10** / 20; interleave lectures on/off. Stored as `notestreamReview` in `chrome.storage.local`, normalized defensively the way sound settings are. |
| **Side panel header** (optional, not built) | A small "14 due" chip linking to the review. |

### 3.6 Performance

- The scan reads keys plus small `revision:*` / `miss:*` values. That is already done on every quest plan, so the cost is known.
- Full parts are loaded only for lecture-languages with work today. The `stress-20-lectures` test already covers 20 lectures, and it can be extended to assert that opening the review stays under 500 ms.
- Load lectures in parallel, at most 4 at a time, and render the first card as soon as the first deck resolves.

### 3.7 Known limitation

Card IDs come from note content. When a section is regenerated, some IDs change and their old `revision` states become orphans. The scan counts orphans as due, and the built deck does not contain them, so the badge can overcount slightly. This already happens with `reviewLoad()` today. Fix: whenever Studio builds a deck, it writes the exact count to `notestreamReviewDay.dueExact` and the badge prefers that value when it is from today. Do not prune orphan states in this project, because pruning is risky for the per-lecture compatibility rules.

---

## 4. Reminders

### 4.1 Badge (Phase C, no new permission)

- `chrome.action.setBadgeText({text})` shows the due count (`99+` above 99) and is empty when nothing is due. Use a quiet badge colour from the theme accent.
- The service worker refreshes it at:
  - `chrome.runtime.onStartup` / `onInstalled`
  - a repeating `chrome.alarms` alarm, `review-refresh`, every 60 min (so local midnight is picked up)
  - a `chrome.runtime.sendMessage({type: 'review-changed'})` sent by the pages after each rating. A `BroadcastChannel` message does **not** wake a sleeping service worker, and a runtime message does.
- Setting: **Show due count on the toolbar icon**, on by default.
- **As built:** the worker counts with `loadTodaysDeck()`, the same code as the Review all button, so the badge and the button always show the same number and orphan states (§3.7) are never counted. `dueExact` is not needed. The alarm is one-shot and rescheduled each time: within the hour, or 5 s after local midnight if sooner. Pages send `review-changed` from `notifyHistoryChange` (every change except `frames-cleared`), and the worker debounces it by 1.5 s. Code: [reminders.ts](../../src/extension/backend/domain/reminders.ts), [review-badge.ts](../../src/extension/backend/worker/review-badge.ts), [background.ts](../../src/extension/backend/worker/background.ts).
- `reviewLoad()` still feeds the quests unchanged. Moving it onto `scanReviewSources()` is left for later, because it would change quest planning.

### 4.2 Daily notification (Phase D, opt-in)

```mermaid
sequenceDiagram
    participant U as Learner
    participant S as Study Studio settings
    participant SW as Service worker
    participant N as chrome.notifications
    U->>S: turn on "Daily review reminder" (19:00)
    S->>S: chrome.permissions.request({permissions:['notifications']})
    S->>SW: message 'reminders-changed'
    SW->>SW: chrome.alarms.create('review-reminder', {when: next 19:00 local})
    Note over SW: at 19:00
    SW->>SW: scanReviewSources() + read progress + reminder log
    SW->>SW: decideReminder(...) (pure)
    alt should remind
        SW->>N: create(id, {title, message, buttons})
        U->>N: click / "Review now"
        N->>SW: onClicked
        SW->>U: open study.html?mode=review&src=reminder
    else skip
        SW->>SW: log reason
    end
    SW->>SW: reschedule next occurrence
```

**Scheduling:** use one-shot alarms (`when`) and reschedule after each run, not `periodInMinutes`. That keeps the time correct across DST and time-zone changes. Recompute the next occurrence on `onStartup` too.

**Settings** (`notestreamReminders` in `chrome.storage.local`):

```json
{"enabled": false, "time": "19:00", "days": [0,1,2,3,4,5,6],
 "streakSaver": true, "badge": true, "showTitles": false}
```

**State** (`notestreamReminderLog`): `{lastShownDay, ignoredInRow, snoozeUntil, lastClickedDay}`.

### 4.3 Decision: `src/extension/backend/domain/reminders.ts` (pure)

```ts
export function decideReminder(input: {
  now: Date; settings: ReminderSettings; log: ReminderLog;
  due: number; weakOpen: number; lectures: number;
  goalMetToday: boolean; streak: number; reviewedInLast2h: boolean;
  firedAt: Date; scheduledFor: Date; motivation: boolean;
}): {show: false; reason: string} | {show: true; kind: 'due' | 'streak' | 'weak'; title: string; body: string};
```

| Skip when | Why |
| --- | --- |
| Disabled, today not in `days`, or `snoozeUntil > now` | The learner's choice. |
| Already shown today (max 1, plus 1 streak-saver) | No nagging. |
| `goalMetToday` | The work is done, so don't interrupt. |
| `reviewedInLast2h` | The learner is already studying. |
| `due === 0 && weakOpen === 0` and no streak at risk | Nothing to do. |
| Fired more than 3 h after `scheduledFor` (Chrome was closed) | A 19:00 reminder showing at 02:00 is noise. Skip and reschedule. |
| Fatigue: `ignoredInRow >= 3` → remind only every other day. `>= 7` → weekly. Studio then shows "Reminders paused. Turn back on?" | Notifications the learner ignores train them to disable the extension. |

**Streak saver:** a second notification at 21:30, only if `streakSaver` is on, `motivation` is on, `streak >= 3`, the goal is not met, and the 19:00 reminder was ignored.

**Copy** (Hinglish shown; English and Hindi follow the preferred language). Lecture titles appear only if `showTitles` is on, because notifications can be visible to others:

| Kind | Title | Body |
| --- | --- | --- |
| due | 14 cards due hain | 3 lectures se · ~6 min ka kaam |
| streak | 🔥 9 din ka streak khatre mein | Bas 10 reviews aur streak bach jayega |
| weak | 2 weak topics wait kar rahe hain | Aaj fix karo, kal ke quiz mein kaam aayega |

The estimate uses ~25 s per card. Buttons are **Review now** and **Snooze 1 hr**. macOS can hide notification buttons, so clicking the notification body must always open the review.

**Counting "ignored":** a reminder counts as ignored when that day ends with no click and no review. Reset `ignoredInRow` on any click or review.

**As built (Phase D):** [reminders.ts](../../src/extension/backend/domain/reminders.ts) holds `decideReminder`, scheduling and copy. [extension/reminders.ts](../../src/extension/backend/worker/reminders.ts) gathers the input (the due count comes from the same deck as Review all) and handles the alarms and clicks. Settings are in [reminder-settings.tsx](../../src/extension/ui/features/study/reminder-settings.tsx). Differences from the sketch above:
- There is no stored "preferred language". Copy follows the language of the lecture rated most recently, else Hinglish.
- The streak saver fires 2.5 h after the reminder time (21:30 for 19:00), and not when that would pass midnight.
- The worker reacts to `storage.onChanged` for `notestreamReminders` instead of a `reminders-changed` message.
- "Remind me daily again" in settings resets `ignoredInRow` when fatigue has paused reminders to weekly.
- A skipped run stores its reason in `notestreamReminderLog.lastSkip` (e.g. `daily:goal-met`), for debugging.

### 4.4 Service worker changes

- [background.ts](../../src/extension/backend/worker/background.ts) grows from 3 lines into a small module: `src/extension/backend/worker/reminders.ts` (alarms, notifications, badge) plus the pure domain functions. It is still bundled as an IIFE by [build.mjs](../../scripts/build.mjs).
- **Do not import** `ui/fx/xp-store.ts` into the worker. It pulls in React and DOM sound code. Read `notestreamProgress2` directly and use `normalizeProgress` and `todayStatus` from `domain/gamification`.
- `history.ts` is safe in a worker (IndexedDB, BroadcastChannel and `navigator.storage` all exist there), and it shares the extension origin, so it sees the same DB.
- Opening the review: `chrome.tabs.create({url: chrome.runtime.getURL('study.html?mode=review&src=reminder')})`. Focusing an already open Studio tab needs `chrome.runtime.getContexts` (Chrome 116+). Use it when available, and open a new tab on Chrome 114–115.

### 4.5 Manifest

```json
"permissions": ["sidePanel", "scripting", "activeTab", "storage", "alarms"],
"optional_permissions": ["notifications"]
```

Update the Chrome Web Store permission justifications and [PRIVACY.md](../../PRIVACY.md): reminders are computed and shown on the device, and nothing is sent anywhere.

---

## 5. Rollout

| Phase | Scope | Estimate |
| --- | --- | --- |
| A | `scanReviewSources`, `readLectureParts`, `readFrameNear`, `composeGlobalDeck`, day log, unit tests | 2–3 days |
| B | `FlashcardCard` extraction, `GlobalReview` screen, settings, header and sidebar entry points, quest target, e2e | 3–4 days |
| — | **Release 1: Review all** | **~1 week** |
| C | Badge + `review-refresh` alarm + `review-changed` message | 1 day |
| D | Notifications: settings UI, optional permission, `decideReminder`, streak saver, fatigue, copy in 3 languages | 2–3 days |
| E | Docs (README "Flashcards", [08-lld-study-studio.md](../08-lld-study-studio.md), PRIVACY), store listing text | 1 day |
| — | **Release 2: Reminders** | **~2 weeks total** |

Ship A+B first. That release alone fixes the core problem, and it lets the badge count be checked against a real deck before any notification is sent.

---

## 6. Testing

**Unit** (Node, `tests/*.test.js`):

- `global-review.test.js`:
  - The per-lecture 20 limit is respected inside the global deck.
  - The global cap and the new-card quota are enforced.
  - Retries and quiz misses come first.
  - The 4:1 review/new mix.
  - Interleave never puts two cards in a row from the same lecture when it can avoid it.
  - New cards come only from the preferred language, in note order.
  - Orphan states are ignored.
  - Day rollover at local midnight.
- `reminders.test.js`: every skip rule in §4.3, a late fire after Chrome was closed, the next occurrence across a DST change, fatigue steps, streak-saver conditions, and copy for each language.
- Extend `stress-20-lectures.test.js`: compose the deck from 20 lectures × 2 languages within the time budget.

**E2E** (`tests/e2e/global-review.e2e.test.js`, using `launchExtension` from fixtures):

- Seed 3 lectures, open `study.html?mode=review`, and rate cards from different lectures. Assert that each lecture's `revision:{lang}` changed, XP rose, and the per-lecture Flashcards tab shows the same counts.
- Open two Studio tabs and rate in one. The other drops that card.
- Badge: after seeding, the worker sets the badge text. After rating, it drops by one (`chrome.action.getBadgeText`).
- Notifications are covered by unit tests on `decideReminder`, because the permission prompt cannot be automated.

---

## 7. How we know it works

There is no telemetry yet, so start with local counters and switch to real metrics once the analytics from the managed-AI plan exist.

| Signal | Target |
| --- | --- |
| Share of days with the daily goal met (progress state) | Up, compared with before the release, on our own test profiles |
| Average overdue days at review time (`now − dueAt` at rating) | Down. Cards are reviewed closer to their due day. |
| Reminder click rate (`notestreamReminderLog`) | ≥ 25%. If it is lower, change the time or the copy. |
| Notification opt-out within 7 days | < 20% |
| Later, with analytics: D7 / D30 retention | The headline business metric for this feature |

---

## 8. Decisions needed from the owner

1. ~~**Defaults:** daily cap 60, new 10/day, reminder at 19:00.~~ Confirmed 2026-12-08.
2. **Badge on by default?** Recommended yes. Some users find a red number on an icon stressful, so it can be turned off.
3. **Streak saver** as a second notification: keep, or one notification a day at most?
4. **Should "Review all" become the default flashcard entry** in Study Studio, with the per-lecture deck as a filter inside it?
5. **Pro hook later:** keep reminders and the global queue free (recommended, because they drive retention), and charge for course-level features from the other plan.
