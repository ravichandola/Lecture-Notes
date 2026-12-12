# Plan: Managed AI + Cloud Sync

Status: **proposal** · Date: 2026-12-08

Goal: make NoteStream sellable. Today a user must paste their own Gemini key (BYOK) and all data lives in one Chrome profile. This plan adds:

1. **Managed AI**: a signed-in user gets notes, Ask and quizzes with no key, paid through credits or a subscription.
2. **Cloud sync**: notes, flashcards, progress and settings follow the user to every device, and are backed up.

Both need the same base: **accounts, a backend and entitlements**. That comes first (Phase 0).

---

## 1. Guiding decisions

| Decision                         | Choice                                                                                    | Why                                                                                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend vendor                   | **Supabase** (Auth + Postgres + Storage + Edge Functions)                                 | One vendor for a solo developer. Postgres suits record sync. If proxy load grows, the AI proxy can move to Cloudflare Workers later without touching the client.                 |
| What the server owns             | **Prompts, schemas and the model call**                                                   | The client sends structured inputs (caption rows, question…), never a raw prompt. Otherwise the proxy is a free Gemini relay for anyone with a token, and prompts can be copied. |
| BYOK and Gemini Nano             | **Keep both** as the free tier                                                            | No regression for existing users. Nano costs us nothing.                                                                                                                         |
| Unit the user sees               | **Lecture minutes** (credits internally)                                                  | "40 hours of lectures a month" is clear. Tokens are not.                                                                                                                         |
| Sync conflict model              | **Per-record merge**, last-write-wins by default, custom merges where the data needs them | The store is already `{videoId, part, value}` records, which is the right grain for sync.                                                                                        |
| Encryption                       | TLS + encrypted at rest. **No end-to-end encryption for now**                             | E2EE blocks future server features (course-level Ask, institute dashboards). Revisit as a "Private vault" add-on.                                                                |
| Touch `lecture-notes` IndexedDB? | **No.** Sync metadata goes in a new DB, `notestream-sync`                                 | Compatibility rule 1 ([storage.md §6.5](../extension/backend/storage.md#65-compatibility-rules-do-not-break)): no schema bump and no migration risk for existing users.              |

---

## 2. Target architecture

```mermaid
flowchart LR
    subgraph Ext["NoteStream extension"]
        UI["panel / studio / player"]
        AIC["platform/ai/client.ts"]
        CL["platform/cloud/*<br/>auth, api, entitlements"]
        SY["platform/sync/*<br/>outbox, push, pull, merge"]
        SW["service worker<br/>(sync alarm)"]
        IDB[("lecture-notes")]
        SDB[("notestream-sync<br/>meta + outbox")]
    end

    subgraph SB["Supabase"]
        AUTH["Auth (Google, email OTP)"]
        EF["Edge Functions<br/>/ai/*  /sync/*  /me  /billing/webhook"]
        PG[("Postgres<br/>profiles, usage, records")]
        ST[("Storage<br/>screenshots")]
    end

    GEM["Gemini API<br/>(our server key)"]
    PAY["Razorpay (India)<br/>Lemon Squeezy / Stripe (intl)"]

    UI --> AIC --> CL --> EF
    UI --> IDB
    IDB -. "write hook" .-> SDB
    SW --> SY --> EF
    SY <--> IDB
    CL --> AUTH
    EF --> PG & ST
    EF --> GEM
    PAY -- webhook --> EF
```

---

## 3. Phase 0: Accounts and entitlements (about 1–1.5 weeks)

### 3.1 Sign-in in the extension

- Use `chrome.identity.launchWebAuthFlow` with Supabase OAuth (Google) and redirect URL `https://<extension-id>.chromiumapp.org/`. Add an email OTP fallback for users without Google.
- New permission: `identity` (no install warning).
- **Stable extension ID**: add the `key` field to `manifest.json` for development builds, so the OAuth redirect and IndexedDB origin do not change between machines.
- Store the session (access token + refresh token) in `chrome.storage.local` under `notestreamAccount`. Refresh shortly before expiry. Never sync it and never export it.
- New UI: an **Account** section in the panel settings and the Study Studio header with sign in, plan, minutes left, Manage plan and Sign out.

### 3.2 `GET /me` (entitlements)

```json
{
  "userId": "uuid",
  "plan": "free | pro | institute",
  "ai": {
    "minutesLeft": 1840,
    "periodEndsAt": "2027-01-08T00:00:00Z",
    "dailyCap": 600
  },
  "sync": {
    "enabled": true,
    "frames": true,
    "storageBytesLimit": 2147483648,
    "storageBytesUsed": 81234567
  },
  "features": ["managed-ai", "sync", "course-ask"]
}
```

Cache it in `chrome.storage.local` (`notestreamEntitlements`) and refresh on startup, after each AI call (the response carries the updated balance) and after checkout returns. **Only the server enforces limits**; the cache is for UI only.

### 3.3 Database (Postgres)

```sql
profiles(user_id pk, plan, period_ends_at, created_at)
usage_ledger(id, user_id, task, input_tokens, output_tokens, minutes_charged, created_at)  -- append-only
credit_balance(user_id pk, minutes_left, period_ends_at)                                   -- updated in the same txn as the ledger
```

Row-level security: a user can read only their own rows. Edge Functions write with the service role.

### 3.4 Legal and store listing

- Rewrite `PRIVACY.md`. When managed AI or sync is on, captions, notes and (optionally) screenshots go to our server. Say exactly what is logged: token counts, never content.
- India's DPDP Act: give users account deletion and a data export (the Library ZIP already exists, so add "Delete my cloud data").
- Update the Chrome Web Store data-use disclosures.

---

## 4. Phase 1: Managed AI (about 2 weeks)

### 4.1 Client: a fourth engine, `cloud`

Change [router.ts](../../src/extension/backend/platform/ai/router.ts): `AiMode` becomes `auto | cloud | gemini | chrome`.

```mermaid
flowchart TD
    A["mode = auto"] --> B{"signed in and<br/>minutesLeft > 0?"}
    B -- yes --> CLOUD(["engine = cloud"])
    B -- no --> C{"Gemini key?"}
    C -- yes --> GEM(["engine = gemini"])
    C -- no --> D{"Chrome AI ready?"}
    D -- yes --> CHR(["engine = chrome"])
    D -- no --> NONE(["engine = none → show 'Sign in to start free'"])
```

- `hasReadyAi()` becomes true for `cloud` too.
- [client.ts](../../src/extension/backend/platform/ai/client.ts) is already the single façade, so each of its 7 functions gets one new branch that calls `platform/cloud/ai.ts`. **No feature code changes.**
- Every timestamp still comes from real caption rows: the client **still runs `validateNotes` / `validateAskResponse`** on server output. Defence in depth.

### 4.2 Refactor `gemini.ts` into shared prompt code

Today [gemini.ts](../../src/extension/backend/platform/gemini.ts) (586 lines) mixes prompt building, schemas, transport and validation. Split it:

| New module                  | Contents                                                                             | Runs on                                                             |
| --------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `src/extension/backend/domain/ai-tasks/*.ts`  | System instructions, `responseJsonSchema`, input shaping, `maxOutputTokens` per task | Client (BYOK) **and** server (imported by the Edge Function bundle) |
| `src/extension/backend/domain/ai-validate.ts` | `validateNotes`, `validateAskResponse`, practice decoders                            | Both                                                                |
| `src/extension/backend/platform/gemini.ts`    | Transport + retry only                                                               | Client (BYOK)                                                       |

`domain` is already pure (no `chrome.*`, no DOM), so these modules run in Deno or Node without changes. That keeps BYOK and cloud output identical.

### 4.3 Server API (one endpoint per task)

| Endpoint            | Body (structured, not a prompt)                                                                                | Charges                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `POST /ai/notes`    | `{lectureId, sectionStart, sectionEnd, rows, previousHeadings, chapterTitle, language, hint?, languageRetry?}` | section length (0.5 or 1 min)  |
| `POST /ai/ask`      | `{lectureId, question, rows≤24, notes, recentTurns≤4, chapter, language}`                                      | flat 0.5 min                   |
| `POST /ai/practice` | `{lectureId, kind, topics, language}`                                                                          | flat 2 min                     |
| `POST /ai/slide`    | `{lectureId, imageJpegBase64, context}`                                                                        | flat 1 min (vision costs more) |
| `POST /ai/text`     | `{op: expand/proofread/…/translate, text, targetLanguage?}`                                                    | flat 0.25 min                  |
| `POST /ai/chapters` | `{lectureId, sampledRows, duration}`                                                                           | flat 1 min                     |

The server validates input sizes (max rows, max chars, image ≤ 1 MB), so one request cannot burn large amounts of tokens.

**Response:** `{result, usage: {minutesCharged, minutesLeft}}`.

**Errors**, mapped onto the existing error codes so the panel's job queue keeps working:

| HTTP                | Client `code`                         | Panel behaviour                                                      |
| ------------------- | ------------------------------------- | -------------------------------------------------------------------- |
| 401                 | `auth` (new message: "Sign in again") | refresh the token once, then prompt sign-in                          |
| 402                 | **`credits`** (new)                   | stop the queue and show the **Upgrade / top-up** card. Do not retry. |
| 429                 | `quota` + `retryAfter`                | existing delayed retry                                               |
| 5xx / upstream fail | `network` + `retryAfter 5 s`          | existing retry                                                       |

### 4.4 Metering and abuse control

- **Charge after success only.** A failed or blocked upstream call is free. The ledger insert and balance decrement run in one transaction.
- **Idempotency:** the client sends `Idempotency-Key = hash(lectureId, task, sectionStart, language, rowsSignature)`. A retry inside 10 minutes returns the cached result and is not charged again. The panel already computes a row `signature`, so reuse it.
- **Limits per user:** 3 concurrent requests, a per-minute rate limit and a daily cap. This stops one script draining a plan.
- **Free trial:** e.g. 60 lecture minutes once per Google account. No device fingerprinting.
- Keep the Gemini server key only in Supabase secrets. It must never ship in the extension.

### 4.5 Cost model (check current Gemini prices before fixing a price)

Rough cost for one section call: ~1.5–2.5k input tokens (instructions + caption rows + context) and ~400–700 output tokens.

```
1 lecture hour ≈ 60–120 sections ≈ ~250k input + ~70k output tokens
Cost/hour ≈ 0.25M × P_in + 0.07M × P_out
```

At flash-lite-class prices (roughly $0.10–0.25 per M input, $0.40–1.50 per M output) that is about **$0.05–0.17 per lecture hour (₹4–15)**, before Ask and quizzes.

Example: Pro at ₹249/month with 40 lecture hours costs at most about ₹600 in AI at the worst-case price, which loses money. At the low end it is about ₹160. **So the real price has to be measured.** Ship Phase 1 behind a flag with internal users, read the `usage_ledger`, then set the allowance. Levers if margins are thin:

- Gemini **context caching** for the fixed system instruction (the largest part of input tokens).
- Do not regenerate unchanged sections (the signature check already exists).
- Use Nano for cheap tasks (`/ai/text`, translate) when it is available, even for Pro users.

### 4.6 Host permission

Add the API origin (`https://<project>.supabase.co/*` or a custom `api.notestream.app/*`) to **`optional_host_permissions`** and request it at sign-in, the same way the Gemini origin is requested today. Adding it to required `host_permissions` would disable the extension for existing users until they accept a new warning.

---

## 5. Phase 2: Payments (about 1 week)

| Market        | Provider                                         | Why                                             |
| ------------- | ------------------------------------------------ | ----------------------------------------------- |
| India         | **Razorpay Subscriptions**                       | UPI Autopay, cards, INR invoices with GST       |
| International | **Lemon Squeezy** (merchant of record) or Stripe | MoR handles VAT and sales tax for a solo seller |

Flow: the extension opens a hosted checkout page in a tab. The provider sends a webhook to `/billing/webhook`, which verifies the signature and updates `profiles.plan` and `credit_balance`. The extension calls `/me` again when the tab closes or on next focus. **Never trust the client** about payment status.

Products: Pro monthly, Pro yearly (about 2 months free) and a one-time **top-up** (e.g. 10 lecture hours) for exam season.

---

## 6. Phase 3: Sync of text data (about 2–3 weeks)

### 6.1 What syncs

| Data                                   | Syncs?  | Merge rule                                                                                                                                    |
| -------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `progress`                             | Yes     | `watchedThrough = max`, `fullTranscript = OR`, keep non-empty chapters (the same as today's `writeHistory` merge)                             |
| `view`                                 | Yes     | last write wins (LWW)                                                                                                                         |
| `rows:*`                               | Yes     | LWW. Captions are deterministic, so conflicts are harmless.                                                                                   |
| `notes:*`                              | Yes     | LWW, **except a record from a device where the section is `locked` wins**                                                                     |
| `edits:*`                              | Yes     | LWW per record; `userLines` are union-merged if both sides changed since the last sync                                                        |
| `cleared:*`                            | Yes     | LWW                                                                                                                                           |
| `practice:*`                           | Yes     | LWW                                                                                                                                           |
| `chat:*`                               | Yes     | union by turn id, sort by time, keep the last 50                                                                                              |
| `miss:*`                               | Yes     | insert-only (as today); a real miss beats `missedAt === 0`                                                                                    |
| `revision:*`                           | Yes     | **per card**: the schedule with the later `lastReviewedAt` wins; weak topics are merged by key, keeping the higher miss count and latest time |
| `frame:*`                              | Phase 4 | blob in Storage, metadata record synced                                                                                                       |
| `prints` store                         | **No**  | one-hour temporary                                                                                                                            |
| `notestream-local-handles`             | **No**  | file handles are per device                                                                                                                   |
| `geminiKey`, account session, `aiMode` | **No**  | secrets or per-device                                                                                                                         |

All merge functions go in **`src/extension/backend/domain/sync-merge.ts`** as pure functions with Node unit tests. Then `writeHistory` and the sync engine share one copy of the merge rules.

### 6.2 Local bookkeeping: new DB `notestream-sync`

```
meta    keyPath [videoId, part]  → { hash, localUpdatedAt, serverSeq, deleted }
outbox  keyPath [videoId, part]  → { op: "put" | "delete", queuedAt }   // one entry per record: later writes collapse
state   key "cursor"            → { lastServerSeq, lastFullSyncAt, deviceId }
```

**Write hook:** every write already goes through `writeHistory`, `changeRevision` and the `delete*` functions in [history.ts](../../src/extension/backend/database/history.ts). After each transaction commits they call `enqueueSync(videoId, parts, op)`. That is a single choke point, so no feature code changes. When sync is off (free tier, signed out) `enqueueSync` does nothing.

### 6.3 Server table

```sql
records(
  user_id uuid, video_id text, part text,
  value jsonb, value_hash text,
  updated_at timestamptz, device_id text,
  deleted boolean default false,            -- tombstone, purged after 90 days
  server_seq bigint generated by sequence,  -- monotonic per user for pull
  primary key (user_id, video_id, part)
)
index on (user_id, server_seq)
```

### 6.4 Protocol

```mermaid
sequenceDiagram
    participant W as Service worker (sync engine)
    participant L as IndexedDB (lecture-notes + notestream-sync)
    participant S as /sync
    participant P as Open pages

    Note over W: trigger: alarm every 5 min, write kick (debounced 5 s), startup, sign-in
    W->>L: read outbox (batch ≤ 200 records / 1 MB)
    W->>S: POST /sync/push {deviceId, records:[{videoId, part, value, baseSeq, updatedAt}]}
    S-->>W: per record: accepted (newSeq) | conflict (serverValue)
    W->>W: conflict → sync-merge(local, server) → push merged next round
    W->>S: GET /sync/pull?since=lastServerSeq&limit=500
    S-->>W: changed records + nextSeq
    W->>L: merge + write (sync-origin writes are not re-queued)
    W->>P: BroadcastChannel "lecture-notes-library" (notes-updated / revision-updated / deleted…)
    P->>L: re-read (existing listeners)
```

- **Optimistic concurrency:** a push sends `baseSeq` (the server seq it last saw). If the server row has moved on, it returns `conflict` and the client merges. Nothing is overwritten silently.
- **Pages update for free:** the engine sends the **existing** cross-page events ([storage.md §6.3](../extension/backend/storage.md#63-cross-page-change-events)), so the panel and Studio refresh with no new code.
- **Why the service worker:** one sync engine per profile, not one per open page. It needs the `alarms` permission (no install warning). The MV3 worker can be stopped at any time, so every step must be resumable from `notestream-sync` state.
- **First sync on an existing library:** a "Back up my library" progress dialog that queues everything and pushes in batches. On a new device: pull text first, then frames lazily.

### 6.5 Local lectures (`local:` ids)

Notes sync, but the video file does not. On another device the Library shows the lecture with "Open the file to play" and reuses the existing re-open flow. The id is name + size + mtime, so the same file matches.

### 6.6 Settings and XP (`chrome.storage.local`)

Sync as two special records under `videoId = "_account"`:

- `comfort` (theme, skin, font…): LWW.
- `progress-xp`: `xp = max`, counters `max` per key, achievements union, streak recomputed from a synced set of active days. Plain LWW would let a device with an old streak wipe the real one.

---

## 7. Phase 4: Screenshot sync (about 1 week)

- Upload each `frame:*` JPEG to Supabase Storage at `frames/<userId>/<videoId>/<second>.jpg`. The synced record keeps `{start, visual, storagePath}` without the data URL.
- On another device, download lazily when the lecture is opened. Cache in IndexedDB as today.
- Counts toward `storageBytesLimit`. Settings toggle: "Sync screenshots" (Pro, default on, off on metered connections).

---

## 8. Phase 5: Hardening (about 1 week)

- **Tests:** unit tests for `sync-merge.ts` (every row of the §6.1 table, plus two-device conflict scenarios). A **mock cloud server** in `tests/e2e/fixtures` for Playwright: sign-in, 402 → upgrade card, push/pull between two browser profiles. `npm run verify` must not need network access.
- **Observability:** server logs hold `{userId, task, tokens, latency, status}` and never content. Alert on spikes in the upstream error rate and on cost per user.
- **Load:** test one lecture in "Full lecture" mode, which bursts 60+ section jobs, against the concurrency limit.
- **Kill switch:** a remote config flag in `/me` to turn managed AI off and fall back to BYOK or Nano if costs or the vendor go wrong.

---

## 9. Timeline (one developer, rough)

| Phase | Scope                                    | Estimate     |
| ----- | ---------------------------------------- | ------------ |
| 0     | Accounts, `/me`, privacy                 | 1–1.5 wk     |
| 1     | Managed AI, metering                     | 2 wk         |
| 2     | Payments                                 | 1 wk         |
| —     | **Beta release: managed AI is sellable** | **~4–5 wk**  |
| 3     | Text sync                                | 2–3 wk       |
| 4     | Screenshot sync                          | 1 wk         |
| 5     | Hardening                                | 1 wk         |
| —     | **Full release**                         | **~8–10 wk** |

Managed AI comes before sync because it earns money on its own; sync mainly helps retention.

---

## 10. Decisions still needed from the owner

1. **Price and allowance** for Pro. Set after Phase 1 beta usage data (see §4.5).
2. **Free tier sync:** none, or a small limit (e.g. 5 lectures) as an upgrade hook?
3. **Vendor:** Supabase-only (recommended) or Cloudflare Workers + Supabase?
4. **Payments:** Razorpay only at first (India focus), or international from day one?
5. **E2EE "Private vault"** as a later paid add-on: yes or no?
