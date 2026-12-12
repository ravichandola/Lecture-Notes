# Plan: Gamification Phase 1 — Core Engine

Status: **proposal** · Date: 2026-12-08

Goal: turn today's XP badge into a gamification engine that **rewards remembering, not watching**, and that later phases (Knowledge Map, bosses, theme packs, seasons) can build on without changing its rules.

Phase 1 ships four things:

1. **Rebalanced XP**: recall earns more than watching or generating notes.
2. **Mastery**: a second currency earned only by successful recall, which sets a **rank**.
3. **Daily goal + streak v2**: the streak counts days the goal was met, with **freezes** and a **repair**.
4. **Daily quests**: three quests a day, built from the learner's real review load.

Out of scope for Phase 1 (later phases): Knowledge Map, boss battles, recall combos, loot/variable rewards, `ThemePack`, seasons, predict-before-reveal, course mastery.

---

## 1. Why: what is wrong today

Code read: `ui/fx/xp.ts` (since moved and replaced by `domain/gamification/`), [xp-store.ts](../../src/extension/ui/common/fx/xp-store.ts), [xp-badge.tsx](../../src/extension/ui/common/xp-badge.tsx), [review-schedule.ts](../../src/extension/backend/domain/review-schedule.ts), [revision.ts](../../src/extension/backend/study/revision.ts), call sites in [study.tsx](../../src/extension/ui/features/study/study.tsx), [panel.tsx](../../src/extension/ui/features/panel/panel.tsx), [panel-store.ts](../../src/extension/ui/features/panel/panel-store.ts), [player.tsx](../../src/extension/ui/features/player/player.tsx).

| Problem | Today | Effect |
| --- | --- | --- |
| Rewards favour consumption | Lecture finish 40 XP, note section 5 XP, flashcard 2 XP (cap 60/day) | A learner who only watches levels up faster than one who reviews |
| Streak counts any activity | One note section or one 25% milestone keeps the streak | The streak does not protect memory |
| No forgiveness | Streak resets to 1 after one missed day | Losing a long streak is the most common reason people quit streak apps |
| Card XP is awarded before the rating is accepted | `handleReviewCard` calls `recordStudy` before `rateRevision`, which can refuse the rating (`canRateCard`) | XP for a review that never happened. Rare, but the new engine must not repeat it, because quests will count reviews |
| No daily direction | Nothing tells the learner what to do today | No "done for today" moment |

---

## 2. Guiding decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Where the engine lives | **`src/extension/backend/domain/gamification/`**, pure functions, no `chrome.*`, no DOM | Same rule as the rest of `domain`: runs in `node --test`. `xp.ts` is already pure but sits in `src/extension/ui/common/fx/` |
| Old imports | Updated in place, **no shim** | Only four internal files imported `xp.ts` (`xp-store.ts`, `xp-badge.tsx`, `study.tsx`, its test); panel and player go through `xp-store.ts` |
| Theme independence | The engine returns **semantic outcomes** (`level-up`, `quest-complete`…), never UI strings | Phase 3 theme packs only change how outcomes are named and shown |
| Existing XP | **Kept.** New rates apply from the upgrade forward | Taking XP away from users feels like a punishment |
| Mastery for existing users | **Backfilled once** from the current Leitner boxes | Long-time reviewers should not start at rank 0 |
| Penalties | **None.** Mastery and XP never go down | Loss aversion comes from the streak and (Phase 2) the Knowledge Map, not from taking points away |
| Randomness | **None in Phase 1.** Quests are deterministic for a given day and snapshot | Easier to test and explain. Variable rewards come in Phase 2 with a seeded RNG |
| Storage | New key `notestreamProgress2` in `chrome.storage.local`, **`version: 2`**, migrated once from `notestreamProgress` (§9) | Same lock (`notestream-xp`); an old v1 page cannot overwrite v2 data |
| Off switch | `motivation: false` still records nothing | Unchanged behaviour |

---

## 3. Module layout

```text
src/extension/backend/domain/gamification/
├── types.ts          # StudyEvent v2, ProgressState v2, Quest, Outcome
├── rules.ts          # constants: XP table, mastery table, caps, rank thresholds, goal, freeze rules
├── boxes.ts          # boxOf(intervalDays), transition(prev, rating) using scheduleCard()
├── award.ts          # award(state, event, now) → {state, outcomes}
├── streak.ts         # applyGoal(state, today) → streak up / saved / broken / repaired
├── quests.ts         # planQuests(day, snapshot), progressQuests(quests, event, today)
├── ranks.ts          # rankFor(mastery), rankProgress(mastery)
├── achievements.ts   # data-driven achievement table + check(state, event)
├── migrate.ts        # normalizeProgress(raw): v1 → v2, defensive decoding
└── index.ts          # public API

src/extension/backend/database/history.ts
└── reviewLoad(now)   # NEW: cross-lecture snapshot for quest planning + mastery backfill

src/extension/ui/common/fx/
├── xp-store.ts       # recordStudy(event), ensureToday(), useProgress(); maps outcomes → moments
└── outcome-copy.ts   # NEW: default English copy for each outcome (Phase 3 replaces with ThemePack.vocab)

src/extension/ui/common/xp-badge.tsx   # adds rank, freezes, today's goal and quests
```

Dependency direction stays legal: `ui → platform`, `ui → domain`, `domain → domain` (`gamification` imports `review-schedule.ts`).

---

## 4. Events (v2)

```ts
export type StudyEvent =
  | {type: 'milestone'; videoId: string; milestone: number}
  | {type: 'notes'; videoId: string; language: string; sectionId: number}
  | {type: 'quiz'; videoId: string; language: string; key: string; correct: number; total: number}
  // CHANGED: carries the rating and the schedule BEFORE the review, so the engine can compute the box move.
  | {type: 'card'; cardId: string; rating: Rating; previous: Pick<CardSchedule, 'intervalDays' | 'reps' | 'lastReviewedAt'> | null}
  // NEW: a weak topic was resolved by recall (not by the manual "Mastered" button).
  | {type: 'weak-resolved'; videoId: string; language: string; topicKey: string; missedAt: number};
```

The old `{type: 'flashcard', cardId}` is still accepted and treated as `card` with `rating: 'good'`, `previous: null`, so an older page open during an update keeps working.

### Call-site changes

| Where | Change |
| --- | --- |
| `study.tsx` `handleReviewCard` | Read `revision.cards[card.id]` **before** the update. Call `recordStudy` **only after** `updateRevision` returns `changed === true`. Inside the update callback, compare `weakTopics` before/after; for each topic that went `resolved: false → true`, also send `weak-resolved` |
| `study.tsx` `handleResolveWeak` | **No event.** The manual "Mastered" button earns nothing, so it cannot be farmed |
| `study.tsx` `handleSaveQuiz` | Unchanged event; the engine adds mastery for correct answers |
| `panel.tsx`, `player.tsx`, `panel-store.ts` | Unchanged |

Note on `previous.lastReviewedAt === 0`: that card has never been reviewed. It counts as a **new card** for the "learn new" quest.

---

## 5. State (v2)

```ts
export interface ProgressState {
  version: 2;
  xp: number;
  mastery: number;
  /** Mastery was seeded from existing Leitner boxes (runs once). */
  backfilled: boolean;

  streak: {
    current: number;
    best: number;
    lastGoalDay: string | null;          // YYYY-MM-DD, local
    freezes: number;                     // 0..MAX_FREEZES
    broken: {value: number; day: string} | null;   // for repair
  };

  counters: {
    lectures: number; notes: number; quizzes: number; cards: number;
    recalls: number;          // good/easy ratings
    weakResolved: number;
    deepCards: number;        // cards that reached box 5
    questsDone: number;
    perfectDays: number;      // all three quests done
    repairs: number;
  };

  today: DayLog;
  quests: {day: string; items: Quest[]; chestClaimed: boolean};
  /** Last 60 day logs, oldest first. Feeds local retention stats now and Phase 2 charts. */
  days: DaySummary[];

  achievements: Partial<Record<AchievementId, number>>;
  seen: string[];             // dedupe keys, last 3000 (unchanged)
}

export interface DayLog {
  day: string;
  cardXp: number;             // for the daily cap
  reviews: number;            // unique cards rated today
  newCards: number;           // first-ever reviews today
  recalls: number;            // good/easy
  quizzes: number;            // graded quizzes
  milestones: number;
  notes: number;
  weakResolved: number;
  masteryGained: number;
  dueAtStart: number;         // from the snapshot when the day was planned
  goalMet: boolean;
}

export type DaySummary = Pick<DayLog, 'day' | 'reviews' | 'recalls' | 'masteryGained' | 'goalMet'>;
```

When the first event of a new day arrives, `today` is rolled: the old log is pushed into `days` (bounded to 60) and a fresh `DayLog` starts.

---

## 6. Rules

All numbers live in [rules.ts](../../src/extension/backend/domain/gamification/rules.ts) so they can be tuned in one place.

### 6.1 XP (effort)

| Event | Today | Phase 1 |
| --- | --- | --- |
| Milestone 25/50/75% | 10 | **5** |
| Lecture finished (100%) | 40 | **20** |
| Note section | 5 | **2** |
| Quiz graded | 15 + 15 × ratio | **10 + 30 × ratio** |
| Card: Again | 2 | **1** |
| Card: Hard | 2 | **3** |
| Card: Good / Easy | 2 | **5** |
| Card XP daily cap | 60 | **150** |
| Weak topic resolved by recall | — | **20** |
| Quest complete | — | **15** each |
| Daily chest (all three quests) | — | **30** |

Dedupe keys are unchanged (`m:`, `n:`, `q:`, `c:{cardId}:{day}`), plus `w:{videoId}:{lang}:{topicKey}:{missedAt}` for `weak-resolved`, so a topic that is missed again and resolved again earns again.

The level curve stays `50 × (n − 1)²`.

### 6.2 Mastery (memory)

Mastery is earned only by successful recall:

| Event | Mastery |
| --- | --- |
| Card rated Good/Easy, landing in box 1 / 2 / 3 / 4 / 5 | **1 / 2 / 4 / 6 / 10** |
| Card rated Good/Easy while already in box 5 (held a 16-day memory) | **10** |
| Card rated Hard or Again | 0 |
| Quiz: each correct answer (first grading only, same dedupe as XP) | **3** |
| Weak topic resolved by recall | **15** |

`boxOf(intervalDays)` uses the same mapping as `scheduleCard()`: `BOX_DAYS.filter(d => d <= intervalDays).length` (0 = new). `transition(previous, rating)` calls `scheduleCard()` itself, so there is one source of truth for box moves. `BOX_DAYS` must be exported from `review-schedule.ts` for this.

Mastery shares the card's daily dedupe key. A retry after **Again** on the same day earns nothing more.

### 6.3 Ranks

| Rank id | Mastery from | Default label |
| --- | --- | --- |
| `r0` | 0 | Novice |
| `r1` | 50 | Learner |
| `r2` | 200 | Retainer |
| `r3` | 600 | Scholar |
| `r4` | 1 500 | Expert |
| `r5` | 4 000 | Master |
| `r6` | 10 000 | Grandmaster |

The engine only knows ids. Labels live in `outcome-copy.ts`, and Phase 3 theme packs replace them (Seed → Forest, Bronze → Platinum, …).

### 6.4 Daily goal

The goal is met on a day when **any** of these holds:

| Condition | Why |
| --- | --- |
| `reviews ≥ 10` | Real retrieval practice |
| `dueAtStart ≥ 1` and `reviews ≥ dueAtStart` | Cleared everything due, even if it was under 10 |
| `quizzes ≥ 1` | Retrieval through a quiz |
| **Onboarding only**: the learner has **no cards at all** (`counters.cards === 0` and `snapshot.reviewedCards === 0`) and earned any XP today | A brand-new learner has nothing to recall yet; watching or making notes is the only way to start |

Once a learner has any cards, watching alone no longer keeps the streak. This is the central rule change of Phase 1.

### 6.5 Streak, freezes, repair

```mermaid
flowchart TD
    G["Goal met today (first time today)"] --> L{"lastGoalDay?"}
    L -- "null" --> S1["current = 1"]
    L -- "yesterday" --> UP["current + 1"]
    L -- "today" --> NOP["no change"]
    L -- "gap of k ≥ 2 days" --> F{"freezes ≥ k − 1?"}
    F -- yes --> SAVE["freezes −= k − 1<br/>current + 1<br/>outcome: streak-saved"]
    F -- no --> BR["broken = {value: current, day: today}<br/>current = 1<br/>outcome: streak-broken"]
    UP & SAVE --> FZ{"current % 7 == 0?"}
    FZ -- yes --> ADD["freezes = min(2, freezes + 1)<br/>outcome: freeze-earned"]
```

| Rule | Value |
| --- | --- |
| Freeze earned | Every 7th day of a streak, **max 2** held |
| Freeze used | Automatically, one per missed day, when the next goal is met |
| Repair window | The day the break was detected **and the next day** |
| Repair condition | `today.reviews ≥ 20` (twice the review goal) while `broken` is set and `broken.value ≥ 3` |
| Repair effect | `current = broken.value + current`, `broken = null`, outcome `streak-repaired`. **No freezes are granted** for the restored days (otherwise break → repair would farm freezes) |
| Shown streak | `current` if `lastGoalDay` is today or yesterday, else 0 (same as today's `currentStreak`) |

Freezes are applied lazily when the next goal is met, because nothing runs on a missed day. The badge shows "streak at risk" when `lastGoalDay` is yesterday and today's goal is not met yet.

---

## 7. Daily quests

### 7.1 Snapshot

Quest planning needs the learner's real review load. A new platform function:

```ts
// src/extension/backend/database/history.ts
export interface ReviewLoad {
  dueCards: number;          // stored card states with dueAt <= now and not reviewed today
  reviewedCards: number;     // cards with any stored state
  openWeakTopics: number;    // listWeakTopics() semantics: unresolved, misses > 0
  lectures: number;
  boxCounts: [number, number, number, number, number];   // for the mastery backfill
}
export async function reviewLoad(now = Date.now()): Promise<ReviewLoad>;
```

Implementation: one readonly transaction, `openKeyCursor()` over `lectures`, then `get()` only for keys whose part starts with `revision:`. That avoids loading caption, notes and frame values. Card states are decoded with `readRevision()`.

Known limit: **new cards** have no stored state (they appear only when `buildFlashcards()` runs for a lecture), so `dueCards` counts only cards already reviewed at least once. This is acceptable: the "learn new" quest covers new cards.

### 7.2 Planning: `planQuests(day, snapshot)`

Three slots, deterministic:

| Slot | Condition | Quest | Target |
| --- | --- | --- | --- |
| **Recall** | `dueCards ≥ 3` | `review-due`: clear due cards | `min(dueCards, 30)` reviews |
| | else `reviewedCards > 0` | `review-any`: review cards | 10 reviews |
| | else | `watch`: reach a milestone in any lecture | 1 milestone |
| **Fix** | `openWeakTopics ≥ 1` | `resolve-weak`: fix a weak topic | 1 resolved by recall |
| | else | `quiz`: pass a quiz | 1 graded quiz with ratio ≥ 0.6 |
| **Learn** | `reviewedCards > 0` or `lectures > 0` | `new-cards`: learn new cards | 5 first-ever reviews |
| | else | `notes`: make notes | 5 note sections |

```ts
export interface Quest {
  id: 'recall' | 'fix' | 'learn';
  kind: 'review-due' | 'review-any' | 'watch' | 'resolve-weak' | 'quiz' | 'new-cards' | 'notes';
  target: number;
  progress: number;
  doneAt: number | null;
}
```

Quests are fixed once planned for a day. Targets do not move when the due count changes later.

### 7.3 When quests are planned

`xp-store.ensureToday()` runs under the `notestream-xp` lock:

1. If `state.quests.day === today`, do nothing.
2. Otherwise call `reviewLoad()`, then `planQuests(today, load)`, and set `today.dueAtStart = load.dueCards`.
3. If mastery has not been backfilled yet, seed it from `load.boxCounts` (§9) in the same write.

Callers: Study Studio on mount, the side panel on open, and `recordStudy()` itself before awarding the first event of a day. If `reviewLoad()` fails, quests are planned from an empty snapshot (`watch / quiz / notes`), and planning is retried on the next call that same day only if no quest has progress yet.

### 7.4 Progress

`progressQuests(quests, event, outcomeOfAward)` runs inside `award()`, after dedupe (a deduped event never moves a quest):

| Quest kind | Advances on |
| --- | --- |
| `review-due`, `review-any` | Every accepted `card` event |
| `new-cards` | `card` with `previous === null` or `previous.lastReviewedAt === 0` |
| `resolve-weak` | `weak-resolved`; or a passed `quiz` when `openWeakTopics === 0` (see Step 5 notes) |
| `quiz` | `quiz` with `correct / total ≥ 0.6` |
| `watch` | `milestone` |
| `notes` | `notes` |

When a quest reaches its target: `doneAt = now`, +15 XP, outcome `quest-complete`. When all three are done and `chestClaimed` is false: +30 XP, `chestClaimed = true`, `counters.perfectDays++`, outcome `chest`.

---

## 8. `award()` and outcomes

```ts
export type Outcome =
  | {kind: 'xp'; amount: number}
  | {kind: 'mastery'; amount: number}
  | {kind: 'level-up'; level: number}
  | {kind: 'rank-up'; rank: RankId}
  | {kind: 'goal-met'}
  | {kind: 'streak-up'; current: number}
  | {kind: 'streak-saved'; freezesUsed: number}
  | {kind: 'streak-broken'; lost: number}
  | {kind: 'streak-repaired'; current: number}
  | {kind: 'freeze-earned'; freezes: number}
  | {kind: 'quest-complete'; quest: Quest['id']}
  | {kind: 'chest'; amount: number}
  | {kind: 'achievement'; id: AchievementId};

export function award(previous: ProgressState, event: StudyEvent, now = new Date()):
  {state: ProgressState; outcomes: Outcome[]};
```

Order inside `award()`:

1. Roll `today` if the day changed.
2. Dedupe. A seen key returns `{state: previous, outcomes: []}` (same object, as today's test expects).
3. XP and mastery from the tables, card XP cap.
4. Update `today` counters and lifetime `counters`.
5. Progress quests (XP from quests and the chest is added here).
6. Evaluate the daily goal; if it became true, run the streak flow.
7. Check repair.
8. Level and rank before/after.
9. Achievements.

`recordStudy()` keeps its shape (lock → read → award → write if changed), returns the outcomes, and passes them to `presentOutcomes()` in `xp-store.ts`. That function maps outcomes to the existing `announceMoment` / `celebrateMilestone` calls using `outcome-copy.ts`. Phase 1 shows at most **two** toasts per event, in priority order: rank-up, level-up, chest, streak-repaired/saved, achievement, quest-complete. Plain `xp` and `mastery` outcomes animate the badge instead of showing a toast.

---

## 9. Migration and backfill

`normalizeProgress(raw)`:

| v1 field | v2 field |
| --- | --- |
| `xp` | `xp` (kept) |
| `streak`, `best`, `lastDay` | `streak.current`, `streak.best`, `streak.lastGoalDay` (grandfathered: yesterday's activity counts as a met goal) |
| `counters.*` | same names; new counters start at 0 |
| `cardsToday` | `today.cardXp` if the day matches |
| `achievements`, `seen` | kept |
| — | `mastery: 0`, `backfilled: false`, `freezes: 0`, `broken: null`, empty quests and days |

A legacy `flashcard` key (`c:{id}:{day}`) has the same format as v2's, so dedupe carries over.

**Mastery backfill** (once, in `ensureToday()`): `mastery = Σ boxCounts[b] × MASTERY_BY_BOX[b]`. A learner with 100 cards in box 3 starts at 400 mastery (rank *Retainer*). No toast for a backfill rank, only the badge.

Unknown fields are ignored safely (the decoder returns defaults for what it cannot read, as `normalizeXp` does today).

**Version risk.** Today's v1 `normalizeXp` treats any `version !== 1` as empty, and `recordStudy` would then write a fresh v1 state, **wiping a v2 state**. This only matters if a v1 page keeps running after the update writes v2. Chrome normally invalidates old extension pages on update, but to be safe:

- v2 code writes to a **new key**, `notestreamProgress2`, and migrates from `notestreamProgress` once (leaving the v1 key in place for one release).
- v2 code refuses to write when the stored `version` is newer than the one it knows, so a future v3 is protected the same way.

---

## 10. Achievements

Kept: `first-finish`, `lectures-5`, `streak-3`, `streak-7`, `notes-50`, `quiz-ace`, `cards-100`.

New (data-driven table, `check(state, event) → boolean`):

| Id | Condition |
| --- | --- |
| `perfect-day` | First day with all three quests done |
| `deep-memory` | First card reaches box 5 |
| `weak-slayer` | 10 weak topics resolved by recall |
| `saved-by-freeze` | First streak kept by a freeze |
| `comeback` | First streak repair |
| `streak-30` | 30-day streak |
| `rank-scholar` | Rank `r3` reached |

Titles and details move to `outcome-copy.ts`, so themes can rename them.

---

## 11. UI changes (minimal, theme-neutral)

**XP badge chip** (header): `Lv 7 · Scholar · 🔥12 ❄1`. The flame turns into a pulsing "at risk" state when yesterday's goal was met and today's is not yet met.

**XP card** (popover), top to bottom:

1. Level bar (XP) and rank bar (mastery), side by side.
2. **Today**: goal status ("Review 10 cards or clear 6 due") and the three quests with progress bars; a chest icon that opens when all three are done.
3. Streak, best, freezes held; repair offer when `broken` is set ("Review 20 cards today to restore your 14-day streak").
4. Achievements (existing list + new ones).
5. Existing Hide XP / Reset buttons.

**Study Studio**: a slim **Today** strip above the tab bar with the three quests, each linking to where it is done (`review-due` → Flashcards tab of the lecture with the most due cards, `resolve-weak` → weak topics, `quiz` → Quiz tab).

The panel and the player get no new UI in Phase 1 beyond the badge.

---

## 12. Testing

Unit tests (`node --test`), replacing the old `tests/xp.test.js`:

| File | Covers |
| --- | --- |
| `tests/unit/gamification-award.test.js` | New XP table, card cap 150, dedupe for every event type, mastery by box, `Hard`/`Again` give no mastery, retry same day earns nothing, legacy `flashcard` event |
| `tests/unit/gamification-streak.test.js` | Goal conditions (10 reviews, due cleared, quiz, onboarding); watching alone does **not** meet the goal once cards exist; freeze earned at 7/14 and capped at 2; one- and two-day gaps with and without freezes; repair inside and outside the window; repair needs `broken.value ≥ 3` |
| `tests/unit/gamification-quests.test.js` | Every planning branch; fixed targets for the day; progress per kind; deduped events do not progress; chest once per day |
| `tests/unit/gamification-migrate.test.js` | v1 → v2 field mapping, grandfathered streak, junk input, newer version is not overwritten |
| `tests/unit/gamification-ranks.test.js` | Thresholds and backfill sum |

E2E (Playwright), extending the existing XP badge coverage:

- Rate cards in Studio → quest bar advances → chest toast after the third quest.
- Rating refused by `canRateCard` → no XP, no quest progress (regression for the bug in §1).
- `motivation: false` → nothing written to `notestreamProgress2`.

`npm run verify` must stay green.

---

## 13. Rollout steps

| Step | Work | Size |
| --- | --- | --- |
| 1 | ✅ Done: `xp.ts` moved to `domain/gamification/` (behind `index.ts`), imports updated, test renamed `gamification-xp.test.js` | S |
| 2 | ✅ Done: types, rules, `boxes.ts`, new `award()` with XP + mastery + dedupe; migration to `notestreamProgress2` (see notes below) | M |
| 3 | ✅ Done: daily goal and streak v2 (freeze, repair), see notes below | M |
| 4 | ✅ Done: `reviewLoad()` + `planQuests` + `progressQuests` + `ensureToday()` + backfill, see notes below | M |
| 5 | ✅ Done: call-site fixes in `study.tsx` (`card` event after accepted rating, `weak-resolved`), see notes below | S |
| 6 | ✅ Done: outcomes → moments (`presentOutcomes`, `outcome-copy.ts`), see notes below | S |
| 7 | ✅ Done: badge + popover + Studio Today strip, see notes below | M |
| 8 | ✅ Done: tests (§12), docs update in [themes-fx-xp.md](../extension/ui/themes-fx-xp.md) §10.5, see notes below | M |

Each step is shippable on its own after step 2.

**Step 2 notes (what differs from the text above):**

- Extra small modules: `days.ts` (day keys), `keys.ts` (dedupe keys, `quizKey`), `levels.ts`, `state.ts` (`emptyProgress`, day roll-over, `currentStreak`).
- **Interim streak** in `streak.ts`: until step 3, any accepted event counts the day (v1 rule), stored in the v2 `streak` shape.
- `study.tsx` already sends `{type: 'card', rating, previous}`, because mastery needs it. Recording only **after** the rating is accepted is still step 5.
- Achievements added now: `deep-memory`, `weak-slayer`, `rank-scholar`. The rest (`perfect-day`, `saved-by-freeze`, `comeback`, `streak-30`) come with steps 3 and 4.
- Toasts for now: level-up and achievements only. A rank-up is recorded but not announced until step 6.
- v1 fix carried over: the store now writes whenever the state changed. v1 skipped the write when card XP hit the cap, so those reviews were not counted.
- [themes-fx-xp.md](../extension/ui/themes-fx-xp.md) §10.5 still lists the v1 numbers; it is rewritten in step 8.

**Step 3 notes:**

- `streak.ts` now holds `isGoalMet`, `goalProgress` (for the badge in step 7), `applyGoalMet` and `applyRepair`; the interim rule is gone.
- Onboarding uses `counters.cards === 0` only. `snapshot.reviewedCards` is added in step 4, so until then a learner who has flashcards but never rated one still keeps the streak by watching.
- `dueAtStart` stays 0 until step 4 sets it, so "cleared all due" cannot trigger yet; 10 reviews or a quiz can.
- A freeze is spent only if there are enough to cover every missed day; otherwise none are spent and the streak breaks.
- `streak-broken` is reported for any lost streak; a repair offer is stored only for streaks of 3+ days.
- New counter `freezeSaves`; achievements added: `streak-30`, `saved-by-freeze`, `comeback`. `streak-3` / `streak-7` copy now says "met your daily goal".
- Behaviour change for existing users: one card review or a milestone no longer keeps the streak once they have cards.

**Step 4 notes:**

- Counting is a pure function, `summarizeRevisions()` in `domain/gamification/review-load.ts`; `platform/storage/history.ts` `reviewLoad()` only walks keys (`openKeyCursor`) and reads `revision:*` values.
- `planDay(state, load)` in `quests.ts` rolls the day, plans quests, sets `today.dueAtStart` and the new `today.knownCards`, and runs the one-time backfill (`mastery = max(current, backfill)`). `needsPlanning()` tells the store when to read IndexedDB, so storage is read at most on the first event of a day (or while a failed plan can still be redone).
- Onboarding now also needs `today.knownCards === 0` (cards stored in IndexedDB but never rated with this engine end onboarding). This replaces `snapshot.reviewedCards` in §6.4.
- `quests.planned` (new field) marks a day planned from a real load. A day planned without one is re-planned only while no quest has progress.
- `ensureToday()` is called from `XpBadge` on mount, because every page (panel, player, Studio) renders the badge.
- Quest and chest XP is part of the event's `xp` outcome; `quest-complete` and `chest` outcomes follow it. New achievement: `perfect-day`.
- A day opened without study is still archived into `days` (all zeros): "opened but did not study" is retention data.
- The `resolve-weak` quest became reachable in step 5.
- E2E: `tests/e2e/gamification.e2e.test.js` seeds two lectures in IndexedDB and checks quests, due count and backfill; `theme-moments` now expects 50 XP (the `watch` quest adds 15). Steps 3 and 4 can be built in parallel.

**Step 5 notes:**

- `handleReviewCard` sends `card` only when `updateRevision` reports the revision changed, so a rating `rateRevision` refused (`canRateCard`, stale card) earns nothing.
- `previous` now comes from the stored `revision.cards[card.id]` read inside the update, not from the card on screen. A card with no stored state sends `previous: null` (a new card).
- Topics that went `resolved: false → true` in that same update are found by `newlyResolvedTopics()` in `features/study/revision.ts`, and each sends `weak-resolved` with the topic's `lastMissedAt` as `missedAt`.
- `handleResolveWeak` (the manual "Mastered" button) and `handleSaveQuiz` are unchanged: no event, and the same quiz event.
- E2E: a seeded lapsed card rated Good resolves its topic, earns card XP once and completes the `resolve-weak` quest.
- **Fallback for "Mastered":** closing the last weak topic by hand used to leave the fix quest (and so the chest) unreachable for the day. Now a passed quiz completes `resolve-weak` once no weak topic is open. The quiz event carries an optional `openWeakTopics`, which `xp-store` fills from `reviewLoad()` only while that quest is open. `handleSaveQuiz` records the quiz **after** writing its misses, so a quiz that creates new weak topics does not count as the fallback. The button itself still earns nothing.

**Step 6 notes:**

- `ui/fx/outcome-copy.ts` holds the words: `DEFAULT_COPY` (rank labels, achievement titles and details, quest slot names) and the pure `toastsFor(outcomes, copy)`. Phase 3 themes pass their own `OutcomeCopy`.
- Achievement titles and details moved out of `domain/gamification/achievements.ts`, which now only says when each is earned. The badge popover reads `DEFAULT_COPY`.
- Toast priority, at most two per action: rank-up, level-up, chest, streak repaired, streak saved, **daily goal met** (with the streak count), achievements, quests. The daily goal was added to the §8 list because it is the core daily loop; a freeze save replaces it, since it already tells the streak story.
- No toast for `xp`, `mastery`, `streak-broken` or `freeze-earned`. The badge animation for `xp` / `mastery` and the popover text for a broken streak are step 7.
- Unit tests: `tests/unit/outcome-copy.test.js` (copy coverage for every id, priority, cap, freeze-save wording, theme override).

**Step 7 notes:**

- `domain/gamification/today.ts` `todayStatus(state, now)` is the one read model for the UI: level and rank progress, today's goal, today's quests and chest, and the streak as it stands **now** (stored progress may still describe an earlier day). The streak counts as alive while freezes can cover the missed days (`frozenDays`), and as at risk from the day after the last goal until today's goal is met. A repair offer shows while `broken` is inside its window, with the reviews still needed.
- Words for these live in `outcome-copy.ts`: `questText`, `goalText`, `streakText`, `repairText`, and `questTasks` in `OutcomeCopy`, so themes can rename quests too.
- Badge chip: `Lv 7 ▬ Scholar 🔥12 ❄1`. The flame pulses amber when the streak is at risk; the chip glows for a moment when XP or mastery grows. Rank and freezes hide below 640 px and 420 px, like the other parts. The chip now also shows for a learner with mastery but no XP yet (backfilled users).
- Popover: level and rank meters side by side, Today (goal, three quest bars, chest), streak with best and freezes, repair offer, achievements, Hide XP / Reset.
- Studio Today strip (`features/study/today-strip.tsx`) above the tabs. Each quest is a button: `review-due` opens the Flashcards tab of the lecture and language with the most due cards, `resolve-weak` the one with the most open weak topics (new `ReviewLoad.mostDue` / `mostWeak`; `summarizeRevisions` now takes `{videoId, language, revision}` sources). Others open their tab in the current lecture (`quest-target.ts`, unit-tested).
- Flashcards: under "Weak topics", a hint when motivation is on: "Rate a topic’s cards Good to fix it and earn XP. Mastered just hides it."
- Tests: `tests/unit/gamification-today.test.js`; the quests e2e also checks the badge rank, the strip and its shortcut, and the popover quests.

**Step 8 notes:**

- The unit tests in §12 were written with each step; this step adds the three E2E cases in `tests/e2e/gamification.e2e.test.js`: chest toast on the third quest (level-up first, at most two toasts), a rating refused because another tab took the last daily slot (no XP, no quest progress; checked to fail if `recordStudy` runs before the rating is accepted), and `motivation: false` (nothing written to `notestreamProgress2`, no badge, strip or hint).
- Docs: [10.5](../extension/ui/themes-fx-xp.md) rewritten for the v2 engine; `notestreamProgress2` added to [storage](../extension/backend/storage.md) and the [architecture](../extension/architecture.md) diagram; [testing](../guides/testing.md) lists the new suites.

---

## 14. How we know it works

Everything stays local; the `days` log is enough to compute these on-device (and show them to the learner later):

| Signal | From | Target after Phase 1 |
| --- | --- | --- |
| Days with goal met / active days | `days[].goalMet` | ↑ |
| Return on day 1 and day 7 after first card | `days` | ↑ |
| Share of due cards cleared | `reviews` vs `dueAtStart` | ≥ 70% |
| Recall rate at box 3+ | ratings with `previous` box ≥ 3 | stable or ↑ while volume ↑ |

No telemetry is added. If the managed-sync plan ([managed-ai-and-sync.md](managed-ai-and-sync.md)) ships, `notestreamProgress2` syncs as one record with a custom merge (max of counters, union of `seen`, newest `today`).

---

## 15. Open questions

1. **Goal size**: is 10 reviews right for a first-year student with one lecture a day, or should it scale with `dueAtStart`?
2. **Repair cost**: 20 reviews may be impossible for a learner with only 8 cards. Fallback: "clear all due + one quiz"?
3. ~~**Manual "Mastered"**: should it earn a small XP?~~ Decided: no XP; a passed quiz completes the fix quest when no weak topic is left (Step 5 notes). Step 7 adds a hint near the button.
4. **Quest count**: three fixed slots, or let the learner reroll one quest a day (Phase 2 candidate)?
