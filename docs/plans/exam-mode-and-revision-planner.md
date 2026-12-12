# Plan: Exam mode + revision planner

Status: **Phases A–E done** (planner, storage, exam screen, exam-aware Review all, exam reminders, exam pack import, docs). Next: the decisions in §8, then the pack store (§7). · Date: 2026-12-08 · Defaults in §8 still need the owner's sign-off

Goal: a learner says "my exam is on 14 March and these lectures are the syllabus", and gets **a day-by-day plan to the exam** that adjusts itself as they study or miss days: what to watch, what to revise, when to fix weak topics, and a mock test on the last day.

Why it matters: for Indian students, studying is organised around exams (semester exams, GATE, CA, NEET/JEE, UPSC prelims). "Kitne din bache hain, aur roz kya karna hai" is the question they ask every day. A planner that answers it is the product's USP for this market, and **exam packs** (§7) are what we can sell on top of it.

Everything stays local, like the global review queue: no server, no account, no IndexedDB schema change. It builds on [global-review-and-reminders.md](global-review-and-reminders.md) (Review all, badge, reminders), which is done.

---

## 1. What the learner gets

| Where | What |
| --- | --- |
| **Library → playlist → "Exam banao"** | Exam name, date, study time per day (30 min – 4 h), study weekdays. The playlist's lectures become the syllabus, in playlist order. Lectures can also be picked one by one. |
| **Study Studio → Exam** (`study.html?mode=exam&id=…`) | Countdown ("12 din bache"), readiness score, **today's checklist**, and the plan calendar to the exam. A status line: on track / tight / "90 min/day chahiye, aapne 60 rakha hai". |
| **Today's checklist** | Review all (~15 min) · Watch *Lecture 4, 0:00–38:00* · Revise *Lecture 2* (round 1) · Weak topics · Mock test. Each item opens the right page; ticks come from real progress. |
| **Review all** | Exam-syllabus cards come back at least once before the exam (§4). An "Exam only" filter. |
| **Reminders / badge** | The daily reminder leads with the nearest exam: "OS exam: 5 din bache" / "Aaj ka plan 70 min · 14 cards due hain", and a click opens the exam plan. On exam day: "All the best! 🍀". The badge still shows the Review all count. |

---

## 2. Guiding decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Plan storage | **The plan is not stored.** It is recomputed from real progress each time it is shown. Only the exam settings and revision-round ticks are stored. | A missed day spreads over the days left instead of leaving a red backlog. No stale plan to migrate. |
| Today's list | **Frozen at the first look of the day** (`notestreamExamDay`) | Otherwise finishing a task pulls tomorrow's work into today, and the day never feels done. |
| Progress | Derived from data that exists: `watchedThrough`, notes, cards, weak topics. Revision rounds are the only new state. | No double bookkeeping; the plan agrees with Library and Studio. |
| Revision rounds | 2 per lecture. Round 2 is the first thing dropped when time is short. | The classic "do baar revision" habit, made explicit. |
| Final day | The last study day, if the exam was planned with ≥ 3 study days: weak topics + a mock test only | Matches how students actually prepare; the day before is for consolidation, not new material. |
| Overload | The plan still places every task and reports the minutes per day needed | Hiding work makes the plan look fine until it fails. Telling the truth early lets the learner add time or drop lectures. |
| Logic | Pure functions in [exam-plan.ts](../../src/extension/backend/domain/exam-plan.ts) | Tested in Node like the rest of `domain/`; the service worker can reuse it for reminders. |

---

## 3. Data

`chrome.storage.local`, normalised defensively ([exams.ts](../../src/extension/backend/database/exams.ts), under a Web Lock):

```json
"notestreamExams": [{
  "id": "…", "title": "Sem 5 · Operating Systems", "examDay": "2027-03-14",
  "lectureIds": ["dQw4w9WgXcQ", "udemy:/course/…"], "playlistId": "…",
  "dailyMinutes": 90, "studyDays": [0,1,2,3,4,5,6],
  "revised": {"dQw4w9WgXcQ": 1}, "createdAt": 1765180800000
}],
"notestreamExamDay": {"<examId>": {"examId": "…", "day": "2026-12-08", "tasks": [ … ], "ticked": ["mock"]}}
```

At most 10 exams, 500 lectures each. Planner input per lecture (`SyllabusLecture`) comes from `listLectures()` (duration, watchedThrough, notes, weak topics) plus the lecture's `revision:{lang}` record (cards rated, cards in box 4+).

---

## 4. Planner rules (`planExam`)

```mermaid
flowchart LR
    A["Study days: today → exam eve<br/>(chosen weekdays)"] --> B{"Planned with ≥ 3 days?"}
    B -- yes --> C["Last day = final<br/>weak topics + mock"]
    B -- no --> D["All days = study"]
    A --> E["Queue, in syllabus order:<br/>1. lectures to watch (resume point)<br/>2. revision round 1<br/>3. round 2, only if it fits"]
    E --> F["Pack into days<br/>budget = dailyMinutes − review block<br/>split long lectures (≥ 10 min pieces)"]
    F --> G{"Fits?"}
    G -- no --> H["Stretch the budget, status = overloaded,<br/>show minutes/day needed"]
```

- **Estimates:** watching = remaining video × 1.2 (pauses, notes); unknown duration = 30 min. Revision round 1 = ¼ of the lecture, 10–30 min; round 2 = half of that. Weak topic = 5 min. Mock = 30 min.
- **Review block:** every study day starts with Review all, 20% of the study time, at most 20 min. Spaced repetition continues during exam prep.
- **Status:** on-track below 85% of capacity, tight up to 100%, overloaded above.
- **Readiness (0–100):** 40% syllabus watched, 30% revision rounds done, 20% cards in long-term memory (box 4+), 10% open weak topics. A motivation signal, labelled as an estimate.
- **Exam-aware spaced repetition:** `capDueForExam` moves a syllabus card's next due date to the exam eve when it would land on or after the exam (never earlier than tomorrow). Applied when a card is rated, in Review all and in the lecture's own Flashcards tab, using the nearest upcoming exam with that lecture. It changes only `dueAt`, so the Leitner box and the per-lecture deck keep working.
- **Syllabus first:** in an exam's last 7 days (`EXAM_FOCUS_DAYS`), Review all picks that exam's syllabus cards before any other lecture's (retries still lead), for both reviews and new cards, so the daily cap is spent on the syllabus. The daily cap counts every review done today, whichever filter is on.

### Known limitations

- A lecture that was never opened has no duration, so its estimate is 30 min until the learner opens it once. Playlist entries usually carry the duration; Phase B should prefer it.
- "Watched" means 90% of the video. Skipping around counts by `watchedThrough`, which is the furthest point reached.
- Revision rounds are ticked by hand, or automatically when the learner opens a revise task's lecture from today's checklist, rates at least one card and has none left for today (the per-lecture daily limit counts as finished). Reading notes without cards cannot be detected. A lecture with nothing due that day says so and points back to marking by hand.

---

## 5. Rollout

| Phase | Scope | Estimate |
| --- | --- | --- |
| A ✅ | `exam-plan.ts` (settings, calendar, `planExam`, readiness, today's list, `capDueForExam`), `exams.ts` storage, 17 unit tests | 2 days |
| B ✅ | Exam screen in Study Studio ([exam-mode.tsx](../../src/extension/ui/features/study/exam-mode.tsx), [exam-data.ts](../../src/extension/ui/features/study/exam-data.ts)): create/edit form, countdown, readiness, today's checklist, calendar; header **Exam** button with a days-left badge; "Plan an exam from this playlist" in the Library sidebar (Library lives in Study Studio); playlist durations used for unopened lectures; [e2e](../../tests/e2e/exam-mode.e2e.test.js) | 4–5 days |
| — | **Release 1: Exam planner** | **~1 week** |
| C ✅ | Review all: `capDueForExam` on every rating (Review all and the lecture's Flashcards tab, via `rateRevision`); syllabus cards first in an exam's last 7 days (`examFocusLectures` → `composeGlobalDeck` focus); "Only <exam>" / "Exam only" filter in Review all; revision-round tick when a lecture's cards for today are finished after opening it from the exam checklist | 2 days |
| D ✅ | Reminder copy with the countdown and today's plan minutes (`loadExamReminder` in the service worker: same plan, frozen list and progress checks as the exam screen); the plan's open minutes keep the reminder even when the review goal is met; exam-day "All the best" note; "Today's plan" button and click open the exam (`reminderTarget`); badge unchanged | 1 day |
| E ✅ | Exam pack format + import from file (§7): [exam-pack.ts](../../src/extension/backend/domain/exam-pack.ts) (`parseExamPack`, YouTube ids or URLs, ≤ 500 lectures, ≤ 1 MB, a sentence for every refusal), **Import exam pack…** in the exam form (fills name, lectures and study time; saved as a playlist on **Create plan**, reused on a repeat import), exam form reachable from the empty library; docs (README, [08-lld-study-studio.md](../08-lld-study-studio.md) §8.9, store text, PRIVACY), [sample pack](../examples/exam-pack.sample.json); [unit](../../tests/unit/exam-pack.test.js) and e2e tests | 2 days |
| — | **Release 2: Exam mode** | **~2 weeks total** |

---

## 6. Testing

- **Unit** ([exam-plan.test.js](../../tests/unit/exam-plan.test.js), done): defensive settings, weekday calendar, plan order, splitting with resume, round 2 dropped first, overload still places everything, missed days spread out, done rounds skipped, short runway, final day stays put, readiness order, frozen today's list and ticks, due-date cap, nearest exam.
- **E2E (Phase B, done):** seed a playlist of 3 lectures, create an exam from it, check the checklist; watch part of a lecture (set `watchedThrough`) and see the tick; reload next day (clock override) and see the plan shrink.
- **Stress:** 200-lecture syllabus plans in < 50 ms (extend `stress-20-lectures.test.js`).

---

## 7. Exam packs (the paid part, later)

An **exam pack** is a ready syllabus for a specific exam: an ordered lecture list (public YouTube lectures), chapter weightage, suggested study time, and optionally pre-made notes and a question bank. Importing a pack creates a playlist and an exam in one step.

```json
{"format": "notestream-exam-pack", "version": 1, "title": "GATE CSE · Operating Systems",
 "lectures": [{"videoId": "…", "title": "…", "duration": 2710, "weight": 3}],
 "suggestedDailyMinutes": 120, "notes": "optional: pre-generated notes bundle"}
```

- Phase E ships **import from a file** only, so packs can be tested by hand (done; see the README's *Exam packs*). The store, payments and pre-generated notes depend on the backend in [managed-ai-and-sync.md](managed-ai-and-sync.md).
- `weight` is reserved: a later phase can use it to give high-weightage chapters an extra revision round. Phase E accepts and ignores it, and `notes`.
- Content rights: packs only reference public videos by ID; we sell the structure, notes and questions, not the videos.

---

## 8. Decisions needed from the owner

1. **Defaults:** 90 min/day, all weekdays, 2 revision rounds, final day with a 30 min mock. OK?
2. **Readiness score:** show the number, or only a band (Shuruaat / Aadha ready / Ready)? A number can discourage when it is low.
3. **First exam packs:** which exams first? Suggest semester engineering subjects (huge free YouTube supply) and GATE CSE.
4. **Free vs paid:** recommend the planner free (it drives daily use) and packs paid, consistent with keeping Review all free.
5. **Multiple exams at once** (a semester has 5–6 papers): Phase B shows one active exam; a combined plan across exams is a later phase. OK to defer?
