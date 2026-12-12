# Database (Supabase Postgres)

_Docs › Admin console › Backend_

Everything the console knows lives here, and **every rule about who may do what is written in SQL**. The server and the browser only ask questions and show answers.

Location: [src/admin-console/backend/database/supabase](../../../src/admin-console/backend/database/supabase) (`config.toml`, `migrations/`, `templates/otp.html`). The Supabase CLI expects a folder named `supabase`, so it is run with `--workdir src/admin-console/backend/database` ([scripts/console.sh](../../../scripts/console.sh)).

## What is (and is not) stored

| Stored | Not stored |
| --- | --- |
| Identity (Supabase `auth.users`), workspaces, memberships, invitations | Lecture notes, transcripts, screenshots, quiz data |
| Contracts, feature catalog and overrides | The learner's Gemini key |
| Pro subscriptions, checkout attempts, Razorpay event ids | Card or payment details (Razorpay holds them) |
| An audit log of every administrative change | Anything the extension keeps in IndexedDB |

## Schema

All tables are in the private schema `notestream`. Clients cannot reach it directly.

```mermaid
erDiagram
    auth_users ||--o{ members : "belongs to"
    auth_users ||--o| operators : "may be"
    workspaces ||--o{ members : "has"
    workspaces ||--o| contracts : "company has one"
    workspaces ||--o{ invites : "issues"
    workspaces ||--o{ workspace_features : "overrides"
    workspaces ||--o{ member_features : "per person"
    workspaces ||--o{ checkout_attempts : "personal buys"
    workspaces ||--o| subscriptions : "personal has"
    workspaces ||--o{ audit : "changes logged"
    features ||--o{ workspace_features : "keyed by"
    features ||--o{ member_features : "keyed by"
    subscriptions ||--o{ subscription_history : "trigger copies"

    auth_users {
        uuid id PK
    }
    operators {
        uuid user_id PK
    }
    workspaces {
        uuid id PK
        text name
        text kind "company or personal"
        uuid personal_owner UK
        text status "active or suspended"
    }
    members {
        uuid workspace_id PK
        uuid user_id PK
        text role "owner, admin, member"
    }
    contracts {
        uuid workspace_id PK
        text reference UK
        bigint amount_minor
        text currency
        text cadence "month, year, custom"
        int seats
        timestamptz starts_at
        timestamptz ends_at
        text_array grants "feature keys"
    }
    invites {
        uuid id PK
        text email
        text role
        bytea token_hash UK "SHA-256, token never stored"
        text state "pending, accepted, revoked"
        timestamptz expires_at "7 days"
    }
    features {
        text key PK
        text label
        text module
        int position
        bool available "operator master switch"
        bool free "in Free plan"
        bool pro "in Pro plan"
        text requires "parent feature"
    }
    workspace_features {
        uuid workspace_id PK
        text feature PK
        bool enabled
    }
    member_features {
        uuid workspace_id PK
        uuid user_id PK
        text feature PK
        bool enabled
    }
    subscriptions {
        uuid workspace_id PK
        text external_subscription UK
        text status
        timestamptz period_end
        bool cancel_at_period_end
    }
    checkout_attempts {
        uuid id PK
        uuid workspace_id FK
        text price_id
        text checkout_url
    }
    subscription_history {
        bigint id PK
        uuid workspace_id
        text status
        timestamptz changed_at
    }
    audit {
        bigint id PK
        uuid workspace_id
        uuid actor_id
        text action
        jsonb details
    }
```

`billing_events (external_id)` stores processed Razorpay event ids so a webhook runs once.

### Workspace kinds

| | `personal` | `company` |
| --- | --- | --- |
| Created by | The learner (`ns_personal_workspace`) | The operator (`ns_create_company`) |
| Members | Exactly the owner | Owner, admins, members by invitation |
| Plan comes from | A Razorpay subscription | A contract (`contracts` row) |
| Constraint | `personal_owner` is set and unique | `personal_owner` is null |

## Plans

```mermaid
flowchart TD
    A["notestream.plan(workspace)"] --> B{"workspace.status = suspended?"}
    B -- "yes" --> S["suspended"]
    B -- "no" --> C{"kind = company?"}
    C -- "yes" --> D{"now within contract starts_at..ends_at?"}
    D -- "yes" --> CO["company"]
    D -- "no" --> IN["inactive"]
    C -- "no (personal)" --> E{"subscription active or trialing<br/>and period_end in the future?"}
    E -- "yes" --> PRO["pro"]
    E -- "no" --> FR["free"]
```

`effective_features(workspace, user)` then turns a plan into the list of allowed feature keys; the flow is drawn in the [system architecture](../../architecture/system-overview.md#43-how-a-feature-decision-is-made).

### Feature catalog (seed)

| Key | Module | Free | Requires |
| --- | --- | --- | --- |
| `capture` | Capture | yes | |
| `screenshots` | Capture | yes | `capture` |
| `studio` | Study Studio | yes | |
| `ask`, `practice`, `flashcards` | Study Studio | yes | `studio` |
| `exams` (Exam Planner) | Study Studio | no | `studio` |
| `player` | NoteStream Player | yes | |
| `hindi-audio` | NoteStream Player | no | `player` |
| `exports` | Exports | yes | |
| `export-packages` | Exports | no | `exports` |

The operator can change `available`, `free` and `pro` at runtime from the console (`ns_catalog_toggle`, `ns_catalog_plan`). The extension keeps a copy of the keys and the default Free list; [tests/unit/feature-catalog.test.js](../../../tests/unit/feature-catalog.test.js) keeps both equal.

## Access model

```mermaid
flowchart TD
    subgraph Client["Supabase clients"]
        ANON["anon<br/>no schema access"]
        AUTHD["authenticated<br/>the signed-in user"]
        SVC["service_role<br/>server billing calls only"]
    end

    ANON -- "execute ns_free_features only" --> PUB["public.ns_* functions<br/>security definer, search_path = ''"]
    AUTHD -- "execute ns_* (user level)" --> PUB
    SVC -- "execute billing functions" --> PUB
    PUB --> PRIV["schema notestream<br/>tables with RLS enabled,<br/>no direct grants"]
    PUB --> CHK["checks: auth.uid(), is_operator(),<br/>can_manage(workspace)"]
    CHK --> PRIV
```

| Mechanism | Detail |
| --- | --- |
| Schema isolation | `revoke all on schema notestream from public, anon, authenticated`. Tables have RLS enabled and no policies for clients. |
| Only RPC | The only way in is a `public.ns_*` function (`security definer`, `set search_path = ''`). |
| Permission helpers | `is_operator()` = row in `operators` **and** JWT `aal = aal2` (MFA). `can_manage(ws)` = operator, or owner/admin of an *active company* workspace. |
| Grants | A DO block in the first migration revokes everything from every `ns_*` function, then grants billing functions to `service_role` and the rest to `authenticated`. Later migrations grant their own functions explicitly. |
| Audit | `write_audit` records the actor, action and details of every change; the console's activity views read it. |
| Invitations | Token is two random UUIDs (64 hex characters), emailed as a link `#invite=…`; the database stores only `sha256(token)`. Accepting requires the same verified email and an unexpired contract. |

## Functions

Callable from the server (`/rest/v1/rpc/ns_<name>`). **Operator** means `require_operator()` is called first.

| Function | Who | Purpose |
| --- | --- | --- |
| `ns_account` | any signed-in user | Email, `operator` flag, workspaces with plan, features, role and billing summary |
| `ns_personal_workspace` | user | Create the personal workspace |
| `ns_accept_invite`, `ns_issue_invite` | user, admin | Invitations |
| `ns_workspace` | company admin or owner, operator (`can_manage`) | One workspace's detail |
| `ns_workspace_action` | admin (`revoke-invite`, `remove-member`); operator (`contract`, `status`, `workspace-feature`, `member-feature`) | Mutations, each audited |
| `ns_catalog` | user | The feature catalog |
| `ns_free_features` | anon | Keys in the Free plan |
| `ns_create_company` | operator | Company, contract and first owner invite |
| `ns_directory` | operator | Search and page workspaces |
| `ns_catalog_toggle`, `ns_catalog_plan` | operator | Availability and Free plan |
| `ns_activity_series`, `ns_activity` | operator | Chart data and event log |
| `ns_checkout_attempt`, `ns_checkout_link`, `ns_billing_subscription`, `ns_billing_customer`, `ns_billing_observation`, `ns_sync_subscription` | service role | Billing, see [billing](billing.md) |

## Migrations

Applied in filename order, once. **Never edit an applied migration; add a new one.**

| Migration | Adds |
| --- | --- |
| `202612100001_notestream` | Schema, all core tables, RLS, helpers, `ns_*` functions, feature seed |
| `202612110002_disable_operator_mfa`, `202612120001_restore_operator_mfa` | Temporarily relaxed, then restored, the MFA requirement for operators |
| `202612110003_exam_planner_label` | The `exams` feature is labelled *Exam Planner* (exam packs were dropped) |
| `202612130001_razorpay_billing` | Razorpay checkout columns, `keep_cancellation` trigger, link and subscription functions |
| `202612140001_free_plan_control` | `ns_free_features`, `ns_catalog_plan` |
| `202612150001_feature_requires` | `features.requires` and dependency-aware `effective_features`; the *Local Player* module is renamed *NoteStream Player* |
| `202612150002_directory_total` | Total count in `ns_directory` |
| `202612160001_activity_all_events` | The activity feed includes workspace events (members, access, contract, billing) with the workspace name |
| `202612170001_activity_series`, `202612170002_subscription_history` | Daily activity series and the history table behind it |
| `202612180001_activity_feed`, `202612190001_activity_day` | Event log with kind and day filters |

## Authentication settings

From [config.toml](../../../src/admin-console/backend/database/supabase/config.toml): email sign-in only, six-digit one-time code, email confirmation required, TOTP multi-factor enabled. The email body is [templates/otp.html](../../../src/admin-console/backend/database/supabase/templates/otp.html), used for both the magic-link and confirmation messages so the learner always sees a code, not a link. Local ports: API `55321`, mail inbox `55324`.

## Tests

[tests/database/run-isolated.sh](../../../tests/database/run-isolated.sh) starts a throw-away Postgres with no network listener, creates a minimal `auth` schema and roles, applies **every migration in order** (so a fresh project and the test agree), then runs [workspace.sql](../../../tests/database/workspace.sql), which asserts isolation between workspaces, operator and admin rules, invitation handling and billing transitions.
