# Account integration (workspace access)

_Docs › Extension › Backend_

How the extension learns **which features this learner may use**. The code is one file, [`platform/cloud/workspace.ts`](../../../src/extension/backend/platform/cloud/workspace.ts), plus a small UI gate. The decisions themselves are made by the [admin console](../../admin-console/README.md); the extension only displays the answer.

## Build-time switch

`accountOrigin` is replaced by esbuild from the environment variable `NOTESTREAM_ACCOUNT_ORIGIN` ([scripts/build.mjs](../../../scripts/build.mjs)).

| Build | `accountOrigin` | Behaviour |
| --- | --- | --- |
| Normal (Web Store, local use) | empty | `hasProductAccess()` is always `true`. No network call, no sign-in UI. |
| Account build | `https://console.example` (HTTPS, or HTTP on localhost) | Features follow the signed-in workspace. The origin is added to `optional_host_permissions`, and `workspace-policy.json` is attached as the managed-storage schema. |

## Pieces

```mermaid
flowchart LR
    subgraph UI["ui/"]
        WA["common/workspace-access.tsx<br/>WorkspaceAccount, WorkspaceGate"]
        FE["features: panel, study,<br/>player, library, exports"]
    end

    subgraph BE["backend/platform/cloud/workspace.ts"]
        SNAP["snapshot<br/>status, account, workspace"]
        HPA["hasProductAccess(feature)"]
        REQ["request() / signedRequest()<br/>fetch + 401 refresh under a lock"]
        FP["loadFreePlan()<br/>cached Free feature list"]
    end

    subgraph ST["Browser storage"]
        LOC[("chrome.storage.local<br/>notestreamWorkspaceSession<br/>notestreamFreePlan")]
        MAN[("chrome.storage.managed<br/>companyWorkspaceId")]
    end

    CON["Admin console<br/>/api/*"]

    WA -- "subscribeWorkspace" --> SNAP
    FE -- "WorkspaceGate feature" --> HPA
    HPA --> SNAP
    SNAP --> REQ
    REQ <--> CON
    FP <--> CON
    REQ <--> LOC
    FP <--> LOC
    SNAP -- "reads policy" --> MAN
```

| Part | Responsibility |
| --- | --- |
| `snapshot` | Single in-memory state: `loading`, `local` (signed out), `signed-in`, `unavailable`. React reads it with `useSyncExternalStore` ([`useWorkspaceAccess`](../../../src/extension/ui/common/workspace-access.tsx)). |
| `hasProductAccess(feature)` | The only question the rest of the app asks. See the rules below. |
| `signedRequest` | Sends the access token. On `401` it refreshes once, inside `navigator.locks`, so several open pages never refresh twice. |
| `loadFreePlan` | Reads `/api/plans/free` (no sign-in needed) and caches the list, so a signed-out learner gets the operator's current Free plan, even on the next offline start. |
| `WorkspaceGate` | A component that renders its children only when `hasProductAccess(feature)` is true; otherwise it shows an explanation. |
| `WorkspaceAccount` | Email-code sign-in form, workspace picker, "create personal workspace" and sign-out. |

## Access rules

```mermaid
flowchart TD
    A["hasProductAccess(feature)"] --> B{"accountOrigin set?"}
    B -- "no" --> Y["true"]
    B -- "yes" --> C{"snapshot.workspace?"}
    C -- "yes" --> D["workspace.features includes feature"]
    C -- "no" --> E{"status is not unavailable<br/>and managed === false?"}
    E -- "yes" --> F["Free plan list includes feature"]
    E -- "no" --> N["false"]
```

- **Signed out on a normal browser:** Free plan features only.
- **Managed device** (company policy sets `companyWorkspaceId`): no Free fallback. The learner must sign in to *that* company workspace. The policy schema is [workspace-policy.json](../../../src/extension/backend/workspace-policy.json).
- **Server unreachable:** an already verified session keeps its access for **15 minutes** (`OUTAGE_GRACE_MS`), then the state becomes `unavailable` and gated features hide.

## State machine

```mermaid
stateDiagram-v2
    [*] --> loading: page opens
    loading --> local: no session
    loading --> signed_in: session verified
    loading --> unavailable: server refused or unreachable too long
    local --> loading: sign-in saved
    signed_in --> loading: workspace switched, session changed
    signed_in --> unavailable: server down more than 15 min
    unavailable --> loading: retry or focus
    signed_in --> local: sign out
    unavailable --> local: sign out
```

`signed_in` re-verifies itself on: window focus (at most every 15 s), a change to the stored session or the managed policy, and a 60-second timer while any page is open.

## Sign-in sequence

```mermaid
sequenceDiagram
    participant U as Learner
    participant UI as WorkspaceAccount
    participant WS as workspace.ts
    participant CH as chrome.permissions / storage
    participant API as Console /api

    U->>UI: enter email
    UI->>WS: sendAccountCode(email)
    WS->>CH: permissions.request(console origin)
    CH-->>WS: granted
    WS->>API: auth/start
    U->>UI: enter 6-digit code
    UI->>WS: signInToWorkspace
    WS->>API: auth/verify
    API-->>WS: access + refresh tokens
    WS->>CH: storage.local.set(session)
    WS->>API: account (Bearer)
    API-->>WS: workspaces and features
    WS-->>UI: publish(signed-in)
```

The console origin permission is requested **only at this moment** (it is an optional host permission), so installing the extension never asks for access to it.

## What the extension never sends

Only the session tokens and workspace id leave the browser. No notes, transcripts, screenshots, quiz data or Gemini key are ever sent to the console. The console cannot read them either: it stores identity, workspaces, contracts and billing only ([database](../../admin-console/backend/database.md)).

## Keeping the client and the catalog in step

`FREE_FEATURES` and the `ProductFeature` union in `workspace.ts` are a copy of the feature catalog seeded in the database. [tests/unit/feature-catalog.test.js](../../../tests/unit/feature-catalog.test.js) fails if the migration and this file disagree. When you add a feature: add the key to a migration, to `ProductFeature`, and wrap its UI in `WorkspaceGate`.
