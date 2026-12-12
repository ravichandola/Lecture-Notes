# Service worker

_Docs › Extension › Backend_

The extension's only background context. Code: [src/extension/backend/worker](../../../src/extension/backend/worker). It is built as one script, `extension/background.js`, and registered in [manifest.json](../../../src/extension/manifest.json) as `background.service_worker`.

It does three jobs and nothing else: **open the side panel**, **keep the toolbar badge in step with today's review**, and **send the daily reminder**. It never talks to AI, the lecture tabs or the account service.

## Files

| File | Responsibility |
| --- | --- |
| [background.ts](../../../src/extension/backend/worker/background.ts) | Entry point. Registers every Chrome event listener at the top level, so a click or alarm can wake the worker. |
| [review-badge.ts](../../../src/extension/backend/worker/review-badge.ts) | Writes the due-card count on the toolbar icon. Runs refreshes one at a time and batches bursts. |
| [reminders.ts](../../../src/extension/backend/worker/reminders.ts) | Decides whether to remind, shows the notification, handles click and snooze, schedules alarms. |
| [domain/reminders.ts](../../../src/extension/backend/domain/reminders.ts) | The pure rules (alarm names, message type, `decideReminder`, badge text). Unit-tested in Node. |

## Events handled

```mermaid
flowchart TD
    subgraph Chrome["Chrome events"]
        INS["runtime.onInstalled"]
        STA["runtime.onStartup"]
        CLK["action.onClicked"]
        ALM["alarms.onAlarm"]
        MSG["runtime.onMessage<br/>type: review-changed"]
        STG["storage.onChanged<br/>review or reminder settings"]
        NOT["notifications.onClicked<br/>onButtonClicked<br/>optional permission"]
    end

    INS --> START["start(): schedule refresh alarm,<br/>schedule reminders, refresh badge"]
    STA --> START
    CLK --> OPEN["sidePanel.open(windowId)<br/>grants activeTab"]
    ALM --> WHICH{"which alarm?"}
    WHICH -- "review-refresh" --> BADGE["refresh badge"]
    WHICH -- "review-reminder, streak-saver, snooze" --> RUN["runReminder(trigger)"]
    MSG --> SOON["badge.soon()<br/>debounced 1.5 s"]
    STG --> SOON
    STG --> SCH["scheduleReminders()"]
    NOT --> CB["open Review all<br/>or snooze"]
```

## Where the data comes from

The worker holds no state of its own. Everything is read from storage on each run, so Chrome may stop and restart it at any time.

```mermaid
flowchart LR
    W["worker/review-badge.ts<br/>worker/reminders.ts"] --> GD["backend/study/global-deck.ts<br/>loadTodaysDeck, loadGlobalDeck"]
    W --> ED["backend/study/exam-data.ts<br/>loadExamReminder"]
    W --> RS["backend/database/review-day.ts<br/>reminder settings, review day"]
    GD --> LD["backend/study/library-data.ts<br/>and revision.ts"]
    GD --> HIS["backend/database/history.ts<br/>IndexedDB lectures"]
    ED --> HIS
    GD --> DOM["backend/domain<br/>global-review, exam-plan, review-schedule"]
    W --> RULES["domain/reminders.ts<br/>decideReminder, badgeText"]
```

Because the badge count and the Study Studio **Review all · N** button are built by the same function (`loadTodaysDeck`), they always agree. That is also why this code lives in `backend/study/` and not under `ui/`: the worker must not import React or DOM code, and [tests/unit/architecture.test.js](../../../tests/unit/architecture.test.js) fails if backend code imports `ui/`.

## Reminder decision

```mermaid
flowchart TD
    A["alarm fires:<br/>daily, streak saver or snooze"] --> B["readReminderSnapshot(now)"]
    B --> C["decideReminder(snapshot, trigger)"]
    C --> D{"decision"}
    D -- "cards due or exam plan today" --> E["show notification<br/>needs notifications permission"]
    D -- "already studied, nothing due" --> F["skip"]
    E --> G{"user action"}
    G -- "click or first button" --> H["openReview(): focus or open<br/>extension/pages/study.html?mode=review"]
    G -- "second button" --> I["snooze alarm"]
    H --> J["next daily alarm is scheduled"]
    I --> J
```

The full rules (streak saver, exam override, copy in three languages) are specified in [plans/global-review-and-reminders.md](../../plans/global-review-and-reminders.md).

## Rules for changing the worker

1. Register new listeners at the top level of `background.ts`, never inside an async callback. The one exception is the notifications listeners, which exist only after the optional permission is granted.
2. Do not keep state in module variables across events; read it again from storage.
3. Do not import anything from `ui/`. If the worker needs logic that lives in a screen, move that logic into `backend/study/` or `backend/domain/` and let the screen import it from there.
4. Keep `domain/reminders.ts` free of `chrome.*` so it stays unit-testable ([tests/unit/reminders.test.js](../../../tests/unit/reminders.test.js)).
