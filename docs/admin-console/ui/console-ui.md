# Console UI

_Docs › Admin console › UI_

A single-page app with **no framework and no build step**. The browser loads the files exactly as they are in [src/admin-console/ui](../../../src/admin-console/ui); the server maps them to short URLs.

```text
ui/
├── index.html        shell: loads theme.js first, then CSS, then app.js as a module
├── css/app.css       console-only layout and components (CSS only)
└── js/
    ├── theme.js      applies the saved theme before first paint (no flash)
    └── app.js        all screens, state, routing, API calls
```

CSS and JavaScript are kept in separate folders on purpose: `css/` is the only place styles live, `js/` holds behaviour. Shared styling comes from the [design system](../../shared/design-system.md), not from this folder.

## How the files reach the browser

```mermaid
flowchart LR
    subgraph Disk["Repository"]
        IDX["ui/index.html"]
        CSS["ui/css/app.css"]
        APPJS["ui/js/app.js, theme.js"]
        DS["src/shared/design-system/*"]
        ICON["src/shared/icons/notestream-128.png"]
    end

    subgraph URLs["Served by server.mjs (assets map)"]
        U1["/"]
        U2["/app.css"]
        U3["/app.js, /theme.js"]
        U4["/foundation.css, /themes.css, /select.css<br/>/select.js, /dialog.js, /search.js, /chart.js"]
        U5["/brand.png"]
    end

    IDX --> U1
    CSS --> U2
    APPJS --> U3
    DS --> U4
    ICON --> U5
```

Because the URLs are flat, `index.html` and `app.js` import `/dialog.js`, `/chart.js` and `/search.js` directly. The CSP is `script-src 'self'; style-src 'self'`, so there are no inline scripts or styles anywhere.

## Layers inside app.js

```mermaid
flowchart TD
    subgraph State["state (one object)"]
        ST["account, view, detail, detailTab,<br/>catalog, search, offset,<br/>activity filters, mfa, config"]
    end

    subgraph Net["Network"]
        API["api(path, data)<br/>one fetch wrapper,<br/>refreshes once on 401"]
    end

    subgraph Views["Views: state -> HTML string"]
        V1["authScreen"]
        V2["accountView"]
        V3["directoryView"]
        V4["detailView<br/>features, members,<br/>contract, activity"]
        V5["createView"]
        V6["catalogView"]
        V7["activityView<br/>chart + log"]
        V8["mfaView"]
    end

    subgraph Control["Control"]
        RT["routePath / openRoute<br/>hash router"]
        EV["handleAction<br/>clicks via data-action"]
        FM["form submit handler"]
    end

    RT --> API
    EV --> API
    FM --> API
    API --> ST
    ST --> R["render()"]
    R --> Views
    Views --> DOM["innerHTML of #app"]
    DOM -- "user input" --> EV
    DOM -- "user input" --> FM
```

- **One state object, one `render()`.** Every action changes `state`, then `render()` rebuilds the screen as an HTML string. All dynamic text passes through `escapeHtml`.
- **Event delegation.** Buttons carry `data-action="name"` or `data-action="name:arg"`; a single `handleAction` switch runs them. Forms are handled by one submit handler.
- **No rules in the browser.** The UI hides buttons that do not apply, but the server and database decide. Opening a URL for something forbidden returns an error, not data.

## Screens and addresses

Every screen has its own hash address, so Back, Forward, refresh and shared links work. `#invite=…` and `#subscribe` are reserved for invitation and subscribe entry.

| Address | View | Who | Backed by |
| --- | --- | --- | --- |
| `#/account` | My workspace: plan, features, subscribe or cancel, switch workspace | everyone | `account`, `billing/checkout`, `billing/cancel` |
| `#/workspaces` | Directory: search, filter by kind, page through | operator | `admin/directory` |
| `#/workspaces/new` | Create a company with a contract and owner invite | operator | `admin/company` |
| `#/workspaces/<id>/features` | Feature overrides per workspace | operator | `workspace`, `workspace/action` |
| `#/workspaces/<id>/members` | Members, invitations, per-person features | admin, operator | `workspace`, `invite`, `workspace/action` |
| `#/workspaces/<id>/contract` | Contract terms | operator | `workspace/action` |
| `#/workspaces/<id>/activity` | Audit trail of this workspace | admin, operator | `workspace` |
| `#/catalog` | Feature catalog: availability and Free plan | operator | `admin/catalog`, `admin/plan` |
| `#/activity` | Platform activity: KPIs, daily chart, event log | operator | `admin/activity`, `admin/activity-feed` |
| `#/verify` | Enrol or confirm an authenticator app (operator MFA) | operator | `auth/mfa/*` |

Routing is two small functions: `routePath()` turns state into a hash, `openRoute()` loads whatever the hash names. The sidebar only lists screens the account may use; a typed address still goes through the server.

## Sign-in and session

```mermaid
stateDiagram-v2
    [*] --> Loading
    Loading --> SignedOut: account returns 401
    Loading --> SignedIn: account loaded
    SignedOut --> CodeSent: email submitted (auth/start)
    CodeSent --> SignedIn: code verified (auth/verify sets cookies)
    CodeSent --> SignedOut: change email
    SignedIn --> MFA: operator without MFA session
    MFA --> SignedIn: authenticator code verified
    SignedIn --> SignedOut: logout
```

`api()` refreshes the session once, in a shared promise, when a request returns `401`. Invitation links (`#invite=<token>`) are kept in `sessionStorage` through sign-in, then accepted automatically.

## Activity screen

The most involved view. Three controls drive one chart and one log:

```mermaid
flowchart LR
    K["KPI cards<br/>choose the metric"] --> CH["column chart<br/>shared/design-system/chart.js"]
    RG["range: 7 / 30 / 90 days"] --> CH
    BAR["click a bar = a day"] --> LOG["event log<br/>ns_activity"]
    CAT["category filter<br/>Billing, Members, Access ..."] --> CH
    CAT --> LOG
    CH --> BAR
```

Event names shown to the operator come from `describeActivity()` in `app.js`. It must match the kinds produced by the database function `notestream.activity_kind`; a new audit action needs a line in both.

## Theme and look

- [theme.js](../../../src/admin-console/ui/js/theme.js) reads `notestream-console-theme` (`system`, `light`, `dark`, `ember`) and sets `data-theme` on `<html>` before first paint.
- Colours come from the shared [themes.css](../../../src/shared/design-system/themes.css), the same file the extension uses. [css/app.css](../../../src/admin-console/ui/css/app.css) only adds console layout and density.
- Motion (page enter, count-up numbers, hover lift) runs only under `prefers-reduced-motion: no-preference`.

## Changing the UI

| Task | Where |
| --- | --- |
| New screen | Add a `…View()` function, register it in the `views` map inside `render()`, give it a hash in `routePath()` / `openRoute()`, add a sidebar entry in `sidebar()` |
| New button action | `data-action="x"` in the HTML string, then a `case 'x'` in `handleAction` |
| New server data | A new endpoint ([API](../backend/api.md#adding-an-endpoint)), then `api('path')` |
| Change colours or spacing for both apps | The [design system](../../shared/design-system.md) |
| Console-only styling | `css/app.css` |
| Check it | `npm run console:dev` (live reload against the local stack), `npm run test:saas:e2e` |
