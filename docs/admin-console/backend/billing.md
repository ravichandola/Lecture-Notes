# Billing (Razorpay)

_Docs › Admin console › Backend_

Personal **Pro** subscriptions are sold through Razorpay. Company workspaces are **not** billed here; they are governed by a contract the operator saves by hand (see [database](database.md#plans)).

Code: `billingAction`, `syncSubscription`, `webhook` and `razorpay()` in [server.mjs](../../../src/admin-console/backend/server.mjs); tables and functions in [the migrations](../../../src/admin-console/backend/database/supabase/migrations) (`checkout_attempts`, `subscriptions`, `billing_events`, `ns_*` billing functions).

## Principles

| Principle | How it is met |
| --- | --- |
| The browser is never trusted with money or plan state | The UI only receives a payment-page URL. The plan changes only after Razorpay reports it. |
| Only the owner of a **personal** workspace can buy | `billingAction` checks the caller's account for `kind === 'personal'` and `role === 'owner'`. |
| One checkout at a time, and old tabs cannot double-charge | A workspace with a live subscription cannot start another ("Cancel the existing subscription before starting a new one"). A `checkout_attempt` lasts 24 h 5 min, the Razorpay subscription is created with the same `expire_by`, and a second click resumes the same payment page (first writer wins in `ns_checkout_link`). |
| Webhooks arrive late, twice or out of order | Each event id is stored once (`billing_events`); the server re-reads the **current** subscription from Razorpay; a monotonic `observation` number stops an older read from overwriting a newer one. |
| Secrets stay on the server | Razorpay keys and the service-role key exist only in the container's environment. |

## Data involved

```mermaid
erDiagram
    workspaces ||--o{ checkout_attempts : "starts"
    workspaces ||--o| subscriptions : "has one"
    checkout_attempts ||--o| subscriptions : "became"
    subscriptions ||--o{ subscription_history : "audited by trigger"
    billing_events }o--|| subscriptions : "dedupes webhooks for"

    checkout_attempts {
        uuid id PK
        uuid workspace_id FK
        text price_id "Razorpay plan id"
        text checkout_url "payment page"
        timestamptz expires_at "now + 24 h 5 min"
    }
    subscriptions {
        uuid workspace_id PK
        uuid attempt_id FK
        text external_subscription UK
        text status "active, past_due, canceled ..."
        timestamptz period_end
        bool cancel_at_period_end
        bigint observation
    }
    billing_events {
        text external_id PK "Razorpay event id"
    }
```

## Subscribe

```mermaid
sequenceDiagram
    autonumber
    participant UI as Console UI
    participant S as server.mjs
    participant DB as Postgres
    participant RZ as Razorpay

    UI->>S: POST /api/billing/checkout {id, interval}
    S->>DB: ns_account as the user
    S->>S: personal workspace and owner?
    S->>DB: ns_checkout_attempt (service role)
    DB-->>S: attempt, reuses a live checkout_url if one exists
    alt no payment page yet
        S->>RZ: POST /v1/subscriptions {plan_id, total_count, notes.notestream_attempt, expire_by}
        RZ-->>S: id, short_url
        S->>DB: ns_checkout_link(attempt, subscription id, short_url)
    end
    S-->>UI: {url}
    UI->>UI: open Razorpay payment page
```

`total_count` is a fixed cycle count (`120` monthly, `10` yearly) because Razorpay requires one: ten years of either interval.

## Webhook

```mermaid
sequenceDiagram
    autonumber
    participant RZ as Razorpay
    participant S as server.mjs
    participant DB as Postgres

    RZ->>S: POST /api/billing/webhook + x-razorpay-signature
    S->>S: HMAC-SHA256(raw body, webhook secret), timing-safe compare
    alt signature wrong
        S-->>RZ: 400
    else ignored event type or id
        S-->>RZ: 200 received
    else subscription.* event
        S->>DB: ns_billing_observation (next sequence number)
        S->>RZ: GET /v1/subscriptions/{id} (current truth)
        S->>S: map Razorpay status to database status
        S->>DB: ns_sync_subscription(event id, attempt, price, status, period end, cancel flag, observation)
        DB->>DB: insert billing_events; stop if already seen
        DB->>DB: upsert subscriptions unless older observation
        DB->>DB: audit subscription.updated if anything changed
        S-->>RZ: 200 received
    end
```

### Status mapping

Only `active` grants Pro (and only while `period_end` is in the future; see `notestream.plan`).

| Razorpay | Stored as | Grants Pro |
| --- | --- | --- |
| `created`, `authenticated` | `incomplete` | no |
| `active` | `active` | **yes** |
| `pending` | `past_due` | no |
| `halted` | `unpaid` | no |
| `paused` | `paused` | no |
| `cancelled`, `completed` | `canceled` | no |
| `expired` | `incomplete_expired` | no |

An `incomplete` subscription with no `current_end` is ignored: nothing has been charged, so there is no period to record.

## Cancel

```mermaid
flowchart TD
    A["POST /api/billing/cancel"] --> B["load current subscription<br/>ns_billing_subscription"]
    B --> C{"exists and not already canceled?"}
    C -- "no" --> E409["409 There is no subscription to cancel"]
    C -- "yes" --> D{"status active?"}
    D -- "yes" --> F["Razorpay cancel at cycle end<br/>paid period keeps running"]
    D -- "no: failed or paused payments" --> G["Razorpay cancel now"]
    F --> H["ns_sync_subscription with cancel flag"]
    G --> H
    H --> I["account shows 'cancels on period_end'"]
```

A trigger (`keep_cancellation`) keeps the cancel flag set once it is set, because a scheduled cancellation cannot be undone and later webhooks do not repeat it.

## Failure behaviour

| Situation | Result |
| --- | --- |
| Razorpay not configured | `/api/config` reports `billingEnabled: false`; billing endpoints answer `503`; the UI hides subscribe. |
| Razorpay API error | `502 The payment service could not complete this request.` The cause is logged without payload. |
| Same webhook delivered twice | Second call stops at `billing_events` insert. |
| Webhook for an unknown attempt id | `ns_sync_subscription` raises `22023`; the webhook returns an error and Razorpay retries. |
| Webhook before the user returns from the payment page | Fine: the plan is updated by the webhook; the extension and console pick it up on next refresh. |

## Testing

[tests/console-e2e/billing.flow.mjs](../../../tests/console-e2e/billing.flow.mjs) runs the real server against the local database with only `api.razorpay.com` faked. [tests/backend/http.test.mjs](../../../tests/backend/http.test.mjs) covers the signature check. Database rules are in [tests/database/workspace.sql](../../../tests/database/workspace.sql).
