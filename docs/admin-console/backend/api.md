# Console API (server.mjs)

_Docs › Admin console › Backend_

[src/admin-console/backend/server.mjs](../../../src/admin-console/backend/server.mjs) is one Node file with no framework and no dependencies. It does four things:

1. serves the console UI and seven shared design-system files,
2. exposes a small JSON API under `/api/`,
3. keeps sign-in sessions (cookies for the web console, bearer tokens for the extension),
4. talks to Supabase and Razorpay on the user's behalf.

## Structure

```mermaid
flowchart TD
    REQ["HTTP request"] --> HDR["security headers on every response<br/>CSP, nosniff, frame DENY, no-store"]
    HDR --> R1{"path"}
    R1 -- "/healthz" --> HZ["200 ok"]
    R1 -- "GET /api/plans/free" --> FREE["public CORS *<br/>rpc ns_free_features"]
    R1 -- "POST /api/billing/webhook" --> WH["verify HMAC, then sync"]
    R1 -- "/api/*" --> ORIG{"origin check"}
    R1 -- "anything else, GET" --> AS["assets map -> file read"]
    ORIG -- "allow-listed extension origin" --> EXTM["CORS for that origin<br/>bearer token"]
    ORIG -- "same origin as PUBLIC_ORIGIN" --> WEBM["cookie session"]
    ORIG -- "other origin, POST" --> D403["403"]
    EXTM --> API["api()"]
    WEBM --> API
    API --> SUP["supabase() / rpc()"]
    API --> BILL["billingAction()"]
    BILL --> RZP["razorpay()"]
```

## Two kinds of caller

| | Web console (browser) | Extension |
| --- | --- | --- |
| How it is recognised | `Origin` equals `NOTESTREAM_PUBLIC_ORIGIN` | `Origin` is in `NOTESTREAM_EXTENSION_ORIGINS` (comma list of `chrome-extension://id`) |
| Where tokens live | `HttpOnly`, `SameSite=Strict` cookies: `ns-access`, `ns-refresh` (`__Host-` prefix over HTTPS) | Returned in the JSON body, stored by the extension in `chrome.storage.local` |
| How the token is sent | Cookie | `Authorization: Bearer …` |
| Endpoints reachable | All | `auth/*` (start, verify, refresh, logout), `account`, `account/personal`, `plans/free`. Anything else is `404` |
| CORS | None needed (same origin) | `access-control-allow-origin` echoes the allow-listed origin |

## Endpoint reference

All `POST` unless noted; bodies are JSON objects (max 32 KB, webhook 1 MB). "RPC" is a Postgres function, see [database](database.md#functions).

### Public and session

| Endpoint | Auth | Does | Backing call |
| --- | --- | --- | --- |
| `GET /healthz` | none | Liveness for Docker | — |
| `GET /api/config` | none | `{configured, billingEnabled}` so the UI knows what to show | env |
| `GET /api/plans/free` | none, CORS `*` | Feature keys in the Free plan | `ns_free_features` |
| `auth/start` | none | Send a 6-digit code to an email | Supabase `/auth/v1/otp` |
| `auth/verify` | none | Exchange email + code for a session | `/auth/v1/verify` |
| `auth/refresh` | refresh token | New session | `/auth/v1/token?grant_type=refresh_token` |
| `auth/logout` | token (optional) | Clear cookies, revoke locally | `/auth/v1/logout?scope=local` |

### Signed-in user (web and extension)

| Endpoint | Does | RPC |
| --- | --- | --- |
| `account` | My email, workspaces, plan, features, billing state | `ns_account` |
| `account/personal` | Create my personal workspace | `ns_personal_workspace` |

### Signed-in user (web console only)

| Endpoint | Does | RPC |
| --- | --- | --- |
| `auth/mfa/factors`, `auth/mfa/user`, `auth/mfa/verify` | Enrol and verify a TOTP authenticator for operators | Supabase `/auth/v1/factors/*` |
| `catalog` | Feature catalog | `ns_catalog` |
| `invite/accept` | Accept an invitation by token | `ns_accept_invite` |
| `invite` | Issue an invitation, return the link | `ns_issue_invite` |
| `workspace` | One workspace's detail | `ns_workspace` |
| `workspace/action` | Contract, status, feature switches, revoke invite, remove member | `ns_workspace_action` |
| `billing/checkout` | Start a Pro subscription (`interval`: `monthly` or `yearly`) | see [billing](billing.md) |
| `billing/cancel` | Cancel my subscription | see [billing](billing.md) |

### Platform operator only

| Endpoint | Does | RPC |
| --- | --- | --- |
| `admin/company` | Create a company workspace, contract and first owner invitation | `ns_create_company` |
| `admin/directory` | Search workspaces, paged | `ns_directory` |
| `admin/catalog` | Switch a feature on or off globally | `ns_catalog_toggle` |
| `admin/plan` | Put a feature in or out of the Free plan | `ns_catalog_plan` |
| `admin/activity` | Daily event counts for the chart | `ns_activity_series` |
| `admin/activity-feed` | Event log, filtered by kind and day | `ns_activity` |

Operator-only is enforced inside each function by `require_operator()`, not in `server.mjs`. The server table `consoleOperations` just maps URL → function name → parameters.

### Webhook

| Endpoint | Auth | Does |
| --- | --- | --- |
| `POST /api/billing/webhook` | `x-razorpay-signature` HMAC-SHA256 | Updates the subscription. See [billing](billing.md#webhook). |

## How the server calls Supabase

```mermaid
flowchart LR
    A["rpc(name, data, token, service)"] --> B["supabase(path, options)"]
    B --> C{"service?"}
    C -- "no" --> U["apikey = publishable key<br/>Authorization = the user's JWT"]
    C -- "yes" --> V["apikey = service role key<br/>(no user)"]
    U --> F["fetch with 12 s timeout"]
    V --> F
    F --> E{"error mapping"}
    E -- "42501" --> E1["403 with message"]
    E -- "22023" --> E2["400 with message"]
    E -- "constraint codes" --> E3["400 'Check the values'"]
    E -- "5xx or any service error" --> E4["502 generic, details only in the log"]
```

User-scoped calls carry the user's own JWT, so Row Level Security and `auth.uid()` inside the functions see the real person. Only the four billing functions (`ns_checkout_attempt`, `ns_billing_customer`, `ns_billing_observation`, `ns_sync_subscription`, plus the later `ns_checkout_link`/`ns_billing_subscription`) are called with the service role.

## Security controls

| Control | Where |
| --- | --- |
| Strict CSP: `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'` | every response |
| `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` | every response |
| Cookies `HttpOnly; SameSite=Strict; Secure` (HTTPS) | `cookie()` |
| Origin check for state-changing requests | `req.method === 'POST' && origin !== PUBLIC_ORIGIN && !isExtension` → 403 |
| Body size limits and JSON-object-only bodies | `readBody`, `decodeJson` |
| Webhook HMAC with `timingSafeEqual` | `verifyRazorpaySignature` |
| Upstream errors never reach the browser verbatim | `supabase()` error mapping |
| Invite tokens are random 64-hex strings, stored only as SHA-256 | `ns_issue_invite`, `ns_accept_invite` |
| Operators need MFA (`aal2`) | `notestream.is_operator()` |

## Configuration

Set in [deploy/compose.yaml](../../../deploy/compose.yaml) from `.env.saas` (template: [deploy/.env.saas.example](../../../deploy/.env.saas.example)).

| Variable | Purpose |
| --- | --- |
| `NOTESTREAM_PUBLIC_ORIGIN` | The console's public address. Decides cookie names and the origin check. |
| `NOTESTREAM_EXTENSION_ORIGINS` | Allow-listed `chrome-extension://…` origins. |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | User-scoped calls. |
| `SUPABASE_SERVICE_ROLE_KEY` | Billing calls only. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_MONTHLY_PLAN_ID`, `RAZORPAY_YEARLY_PLAN_ID` | Online billing. If any is missing, `billingEnabled` is false and billing endpoints answer 503. |
| `PORT` | Default `8787`. |

## Adding an endpoint

1. Write the rule as a `public.ns_<name>` function in a **new** migration, with `security definer set search_path = ''` and an explicit permission check. Grant `execute` to `authenticated` (or `service_role` for billing).
2. Add one line to `consoleOperations` in `server.mjs` (URL → function → parameter mapping).
3. Call it from [ui/js/app.js](../../../src/admin-console/ui/js/app.js) with `api('your/path', data)`.
4. Add assertions to [tests/database/workspace.sql](../../../tests/database/workspace.sql) and, if it changes headers or routing, to [tests/backend/http.test.mjs](../../../tests/backend/http.test.mjs).
