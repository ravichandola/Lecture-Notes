# System architecture

_Docs › System_

NoteStream is **one repository with two applications and a shared layer**. Everything lives in [src/](../../src):

| Application | What it is | Runs where | Code |
| --- | --- | --- | --- |
| **Extension** | The product. Turns YouTube, Udemy and local lectures into notes, quizzes and flashcards. Works fully offline from any server. | The learner's Chrome | [src/extension](../../src/extension) |
| **Admin console** | The account side: sign-in, personal Pro subscriptions, company workspaces, contracts, feature access and the platform operator tools. | A Node container plus Supabase | [src/admin-console](../../src/admin-console) |
| **Shared** | Design system (CSS and small JS widgets) and the brand icons used by both UIs. | Copied into both builds | [src/shared](../../src/shared) |

Each application is split the same way: **`ui/`** is what a person sees (pages, CSS, screens), **`backend/`** is everything that does not draw anything (logic, data access, servers, database).

## 1. System context

Who talks to what. The extension never needs the console to work; the console only decides **which features the extension may show**.

```mermaid
flowchart TB
    Learner(["Learner"])
    Staff(["Company admin / member"])
    Operator(["Platform operator<br/>(MFA required)"])

    subgraph Chrome["Learner's Chrome"]
        EXT["NoteStream extension<br/>src/extension"]
        TABS["youtube.com / udemy.com<br/>tabs and local video files"]
        STORE[("IndexedDB + chrome.storage<br/>notes, history, settings")]
        NANO["Chrome built-in AI<br/>Gemini Nano"]
    end

    subgraph Cloud["Operated by NoteStream"]
        CON["Admin console<br/>Node server + web UI<br/>src/admin-console"]
        SB[("Supabase<br/>Auth + Postgres")]
    end

    GEM["Google Gemini API<br/>learner's own key"]
    RZP["Razorpay<br/>subscriptions"]
    SITE["Showcase site<br/>site/ on Vercel"]

    Learner --> EXT
    EXT <--> STORE
    EXT -- "captions, time, frames, seek" --> TABS
    EXT -- "prompts" --> NANO
    EXT -- "HTTPS, user key" --> GEM
    EXT -. "entitlements only<br/>/api/account, /api/plans/free" .-> CON

    Staff --> CON
    Operator --> CON
    Learner -- "subscribe, manage plan" --> CON
    CON <--> SB
    CON -- "create subscription<br/>read state" --> RZP
    RZP -- "signed webhook" --> CON
    SITE -. "link to subscribe" .-> CON
```

**What crosses the line between the two apps**

- Extension → console: only sign-in tokens and two reads, `account` (my workspaces, plan, allowed features) and `plans/free` (the Free plan feature list). Lecture content, notes, keys and screenshots never leave the browser. See [account integration](../extension/backend/account-integration.md).
- Console → extension: a list of **feature keys** (`capture`, `studio`, `ask`, …). The extension turns each key into "show" or "hide" ([`hasProductAccess`](../../src/extension/backend/platform/cloud/workspace.ts)).
- A build **without** `NOTESTREAM_ACCOUNT_ORIGIN` has no account code path at all: every feature stays on.

## 2. Code map: apps, layers, owners

```mermaid
flowchart LR
    subgraph SRC["src/"]
        direction TB
        subgraph E["extension/"]
            direction TB
            EUI["ui/<br/>pages, styles, features,<br/>common (theme, FX, XP), audio"]
            EBE["backend/<br/>domain, platform, database,<br/>worker, workspace-policy.json"]
            EM["manifest.json"]
        end
        subgraph A["admin-console/"]
            direction TB
            AUI["ui/<br/>index.html, css/, js/"]
            ABE["backend/<br/>server.mjs<br/>database/supabase"]
        end
        subgraph S["shared/"]
            DS["design-system/<br/>foundation, themes, select, dialog,<br/>search, chart"]
            IC["icons/"]
        end
    end

    EUI --> EBE
    AUI --> ABE
    EUI -. "CSS + widgets" .-> DS
    AUI -. "CSS + widgets" .-> DS
    EUI -.-> IC
    AUI -.-> IC
```

### Dependency rules

These are the rules the tests and reviews enforce. They keep the two apps from tangling.

```mermaid
flowchart TD
    subgraph Extension
        F["ui/features<br/>React screens + stores"] --> P["backend/platform<br/>Chrome, sites, AI, cloud"]
        F --> D["backend/domain<br/>pure logic and types"]
        F --> DB["backend/database<br/>IndexedDB access"]
        F --> C["ui/common<br/>theme, FX, XP"]
        P --> D
        DB --> D
        W["backend/worker<br/>service worker"] --> D
        W --> DB
        C --> D
        AU["ui/audio<br/>imports nothing from the app"]
        F --> AU
    end
    subgraph Console
        CUI["ui/js<br/>browser app"] -- "fetch /api/*" --> SRV["backend/server.mjs"]
        SRV -- "REST + RPC" --> PG[("Postgres ns_* functions")]
    end
    Extension -. "never imports" .- Console
```

| Rule | Why |
| --- | --- |
| `domain/` imports no `chrome.*`, no DOM, no React | It is unit-tested in plain Node ([tests/unit](../../tests/unit)). |
| `ui/` may import `backend/`; `backend/` never imports `ui/` | UI can change without touching data or business rules. |
| Only [`ui/audio/index.ts`](../../src/extension/ui/audio/index.ts) is imported from outside `audio/` | One person can own sound ([audio doc](../extension/ui/audio.md)). |
| The extension and the console never import each other | They deploy separately. The contract between them is the HTTP API and the feature keys. |
| Shared code is **CSS and dependency-free JS only** | Both UIs consume it without a build step in the console. |
| The console UI contains no business rules | The database functions decide who may do what. The browser only displays results. |

## 3. Build and deployment

Three things ship from this repo, and each has its own build.

```mermaid
flowchart LR
    subgraph Source["src/"]
        EX["extension/ + shared/"]
        AD["admin-console/ + shared/"]
        DBS["admin-console/backend/database/supabase"]
    end

    EX -- "npm run build<br/>scripts/build.mjs" --> DIST["dist/extension<br/>unpacked, loadable in Chrome"]
    DIST -- "npm run package" --> ZIP["dist/NoteStream-Chrome-x.y.z.zip<br/>Chrome Web Store"]
    AD -- "docker build<br/>deploy/Dockerfile" --> IMG["Docker image<br/>node backend/server.mjs :8787"]
    DBS -- "Supabase CLI migrations" --> PROJ[("Supabase project")]
    IMG --> PROJ
    SITE["site/"] -- "Vercel build" --> WEB["Public website"]
```

| Output | Command | Notes |
| --- | --- | --- |
| Extension | `npm run build` → [`dist/extension`](../guides/getting-started.md) | esbuild bundles each page, Tailwind builds utilities, static files are copied in. `dist/` is git-ignored. |
| Extension ZIP | `npm run package` | Web Store ready; `manifest.json` at the ZIP root. |
| Console image | [deploy/Dockerfile](../../deploy/Dockerfile), [deploy/compose.yaml](../../deploy/compose.yaml) | The image contains only `server.mjs`, the console UI and the seven shared design-system files it serves. |
| Database | [migrations](../../src/admin-console/backend/database/supabase/migrations) | Applied in filename order. The Supabase CLI is run with `--workdir src/admin-console/backend/database`. |
| Showcase site | [site/](../../site/README.md) | Independent of the two apps. |

The extension and the console are linked at **build time** by one value, `NOTESTREAM_ACCOUNT_ORIGIN` (see [account integration](../extension/backend/account-integration.md#build-time-switch)).

## 4. Key flows across both apps

### 4.1 Signing in from the extension

```mermaid
sequenceDiagram
    autonumber
    participant UI as Extension UI<br/>WorkspaceAccount
    participant WS as backend/platform/cloud<br/>workspace.ts
    participant API as Console backend<br/>server.mjs
    participant AU as Supabase Auth
    participant DB as Postgres ns_* functions

    UI->>WS: sendAccountCode(email)
    WS->>API: POST /api/auth/start
    API->>AU: POST /auth/v1/otp
    AU-->>UI: email with 6-digit code
    UI->>WS: signInToWorkspace(email, code)
    WS->>API: POST /api/auth/verify
    API->>AU: POST /auth/v1/verify
    AU-->>API: access + refresh token
    API-->>WS: tokens in the JSON body (extension origin)
    WS->>WS: save session in chrome.storage.local
    WS->>API: POST /api/account (Bearer token)
    API->>DB: rpc ns_account as the user
    DB-->>API: workspaces, plan, features
    API-->>WS: account
    WS-->>UI: snapshot signed-in, features visible
```

The same API serves the web console. The difference is only where the tokens live: **HttpOnly cookies** for the browser console, **the response body** for an allow-listed extension origin ([API doc](../admin-console/backend/api.md#two-kinds-of-caller)).

### 4.2 From a payment to an unlocked feature

```mermaid
sequenceDiagram
    autonumber
    participant U as Learner in console UI
    participant API as Console backend
    participant DB as Postgres
    participant RZ as Razorpay
    participant EX as Extension

    U->>API: POST /api/billing/checkout monthly or yearly
    API->>DB: ns_checkout_attempt (service role)
    API->>RZ: create subscription, notes.notestream_attempt
    API->>DB: ns_checkout_link (store payment page URL)
    API-->>U: url, learner pays on Razorpay
    RZ-->>API: POST /api/billing/webhook (signed)
    API->>API: verify HMAC signature
    API->>RZ: read the current subscription state
    API->>DB: ns_sync_subscription
    DB->>DB: plan becomes pro while period_end is in the future
    EX->>API: POST /api/account (focus or reopen)
    API->>DB: ns_account
    DB-->>EX: features now include pro-only keys
```

Detail and failure handling: [billing](../admin-console/backend/billing.md).

### 4.3 How a feature decision is made

One function in Postgres, [`notestream.effective_features`](../../src/admin-console/backend/database/supabase/migrations/202612150001_feature_requires.sql), is the single source of truth. Both the console and the extension only display its answer.

```mermaid
flowchart TD
    S["Workspace + signed-in user"] --> PL{"notestream.plan(workspace)"}
    PL -- "suspended / inactive" --> NONE["no features"]
    PL -- "company, contract active" --> CO["contract.grants"]
    PL -- "pro, subscription active" --> PRO["features.pro = true"]
    PL -- "free" --> FREE["features.free = true"]
    CO --> OVR["workspace_features override<br/>operator can force on or off"]
    PRO --> OVR
    FREE --> OVR
    OVR --> MEM["member_features override<br/>admin can switch off per person"]
    MEM --> AV["features.available must be true"]
    AV --> REQ["requires: a feature needs its parent<br/>for example ask needs studio"]
    REQ --> OUT["features[] sent to the extension"]
```

## 5. Where to read next

| You want to understand… | Read |
| --- | --- |
| The extension's pages, layers and storage | [Extension architecture](../extension/architecture.md) and the [extension hub](../extension/README.md) |
| The console's API, billing and database | [Admin console hub](../admin-console/README.md) |
| CSS tokens, themes and shared widgets | [Design system](../shared/design-system.md) |
| Running everything locally | [Getting started](../guides/getting-started.md) and [console setup](../../src/admin-console/backend/README.md) |
| Rules before sending a PR | [Contributing](../guides/contributing.md) |
