# Admin console

_Docs › Admin console_

The account side of NoteStream, in [src/admin-console](../../src/admin-console). It is where people **sign in**, learners **subscribe to Pro**, companies get **workspaces with contracts**, and the **platform operator** controls which features each plan includes.

> Read the [system architecture](../architecture/system-overview.md) first to see how this app and the extension relate. The console is optional: an extension build without an account origin never calls it.

## UI and backend inside the console

```mermaid
flowchart LR
    subgraph Browser["Browser"]
        direction TB
        UI["ui/<br/>index.html<br/>css/app.css<br/>js/app.js, theme.js"]
        DS["shared/design-system<br/>foundation, themes, select,<br/>dialog, search, chart"]
    end

    subgraph Node["Node container"]
        SRV["backend/server.mjs<br/>static files, /api/*,<br/>billing webhook"]
    end

    subgraph SBX["Supabase"]
        AUTH["Auth<br/>email OTP, TOTP MFA"]
        PG[("Postgres<br/>schema notestream<br/>public.ns_* functions")]
    end

    RZ["Razorpay"]
    EXT["Extension<br/>(Bearer tokens)"]

    UI -- "GET assets" --> SRV
    DS -. "served at /foundation.css ..." .-> SRV
    UI -- "POST /api/* with cookies" --> SRV
    EXT -- "POST /api/account, /api/auth/*" --> SRV
    SRV -- "REST /auth/v1" --> AUTH
    SRV -- "RPC /rest/v1/rpc/ns_*" --> PG
    SRV <--> RZ
```

| Layer | Code | What it contains | Document |
| --- | --- | --- | --- |
| **UI** | [ui/](../../src/admin-console/ui) | A dependency-free browser app: screens, charts, theme switch. No business rules. | [Console UI](ui/console-ui.md) |
| **Backend (server)** | [backend/server.mjs](../../src/admin-console/backend/server.mjs) | Static file server, JSON API, cookie and token sessions, Razorpay calls, webhook. | [API](backend/api.md), [Billing](backend/billing.md) |
| **Backend (database)** | [backend/database/supabase](../../src/admin-console/backend/database/supabase) | Schema, row-level security, `ns_*` functions that hold every rule, email template, local config. | [Database](backend/database.md) |
| **Shared** | [src/shared](../../src/shared) | CSS tokens, themes and widgets, also used by the extension. | [Design system](../shared/design-system.md) |
| **Operations** | [backend/README.md](../../src/admin-console/backend/README.md) | Local setup, Docker, operator access, Razorpay settings. | — |
| **Plan** | [plans/notestream-saas.md](../plans/notestream-saas.md) | Product intent: contracts, subscriptions, workspace access. | — |

## Franchise themes

The franchise-linked themes (`franchise: true` in the [theme catalog](../../src/shared/theme-catalog.json)) are **off by default**: the console does not list them and rejects them when assigning. Set `NOTESTREAM_FRANCHISE_THEMES=1` in the server environment to offer them, and build the extension with the same variable, or members' copies will ignore the assignment. A stored assignment to a hidden theme shows as unset.

## Who uses it

```mermaid
flowchart TD
    subgraph Roles
        L["Learner<br/>personal workspace"]
        M["Company member"]
        AD["Company admin / owner"]
        OP["Platform operator<br/>MFA required"]
    end

    L --> A1["Sign in with email code"]
    L --> A2["Subscribe, cancel, see plan"]
    M --> A3["Accept invitation, see allowed features"]
    AD --> A4["Invite and remove members,<br/>switch features off per person"]
    OP --> A5["Create companies and contracts,<br/>suspend workspaces"]
    OP --> A6["Edit feature catalog and Free plan"]
    OP --> A7["Platform activity and audit"]
```

| Role | Defined by | May do |
| --- | --- | --- |
| Learner | `workspaces.kind = personal`, owner | Subscribe to Pro (monthly or yearly), cancel, read own account. |
| Member | `members.role = member` | Use the features their company contract grants. |
| Company admin / owner | `members.role in (admin, owner)` on an **active company** workspace | Invite, revoke, remove members; turn features off for one member. |
| Platform operator | row in `notestream.operators` **and** an MFA (`aal2`) session | Everything above for any workspace, plus contracts, status, catalog, Free plan, activity. |

Who may do what is decided in Postgres (`notestream.can_manage`, `is_operator`, `require_operator`), never in the browser. See [database](backend/database.md#access-model).

## Request path at a glance

```mermaid
sequenceDiagram
    participant B as Browser UI
    participant S as server.mjs
    participant SB as Supabase REST
    participant P as Postgres function

    B->>S: POST /api/workspace {id}
    S->>S: check Origin, read access cookie
    S->>SB: POST /rest/v1/rpc/ns_workspace + user JWT
    SB->>P: run as role authenticated, auth.uid() = user
    P->>P: can_manage(), build JSON
    P-->>SB: jsonb
    SB-->>S: 200 jsonb
    S-->>B: 200 JSON
```

The server never builds SQL. It maps each URL to one named database function and passes the **user's own JWT**, so Postgres sees the real user. Only the billing functions use the service key.

## Testing

| Layer | Test | Command |
| --- | --- | --- |
| Server | [tests/backend/http.test.mjs](../../tests/backend/http.test.mjs): headers, 404s, asset serving, webhook signature | `npm run test:saas` |
| Database | [tests/database](../../tests/database): isolation and billing assertions on a throw-away Postgres | see [backend/README.md](../../src/admin-console/backend/README.md) |
| Whole stack | [tests/console-e2e](../../tests/console-e2e): drives console and extension in a browser with a faked Razorpay | `npm run test:saas:e2e` |
| Catalog sync | [tests/unit/feature-catalog.test.js](../../tests/unit/feature-catalog.test.js): extension's feature list equals the database seed | `npm test` |
