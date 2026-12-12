# Shared: design system and icons

_Docs › Shared_

[src/shared](../../src/shared) is the only code both applications use. It contains **CSS and small dependency-free JavaScript widgets**, so both UIs can load it without a bundler (the console serves the files as they are; the extension copies them into `dist/extension`).

```text
src/shared/
├── design-system/
│   ├── foundation.css   tokens (light theme), buttons, inputs, switches, dialog, tabs, timeline, charts, motion
│   ├── themes.css       every other theme: sepia, dark, ember (same tokens, different values)
│   ├── select.css       themed <select> using Chrome's customizable select
│   ├── select.js        fallback themed dropdown for browsers without that feature
│   ├── dialog.js        confirmDialog / promptDialog (replaces window.confirm and prompt)
│   ├── search.js        search rules: query limit, cleaning, debounce, result label
│   ├── chart.js         column charts in plain HTML and CSS (console activity graphs)
│   └── *.d.ts           types for dialog.js and search.js
└── icons/               notestream-16/32/48/128.png, notestream.svg
```

## Who uses what

```mermaid
flowchart LR
    subgraph Shared["src/shared/design-system"]
        F["foundation.css"]
        T["themes.css"]
        SC["select.css"]
        SJ["select.js"]
        D["dialog.js"]
        SE["search.js"]
        C["chart.js"]
    end

    subgraph Ext["Extension"]
        FEAT["ui/features<br/>library, player, playlists,<br/>study (bundled by esbuild)"]
        P1["panel.html"]
        P2["study.html"]
        P3["player.html"]
        P4["pdf-preview.html"]
        EXTCSS["ui/styles/*.css<br/>panel, study, player, theme-fx"]
        TS["ui/common/theme.ts<br/>sets data-theme"]
    end

    subgraph Con["Console"]
        CI["index.html"]
        CCSS["css/app.css"]
        CJS["js/app.js"]
    end

    F --> P1 & P2 & P3 & P4 & CI
    T --> P1 & P2 & P3 & P4 & CI
    SC --> P1 & P2 & P3 & P4 & CI
    SJ --> P1 & P2 & P3 & P4 & CI
    EXTCSS -. "after foundation, before themes" .-> F
    CCSS -. "after foundation" .-> F
    D --> CJS
    SE --> CJS
    C --> CJS
    D -- "import" --> FEAT
    SE -- "import" --> FEAT
    SE -. "unit tested" .-> TEST["tests/unit/search.test.js"]
```

| File | Extension | Console | Notes |
| --- | --- | --- | --- |
| `foundation.css`, `themes.css`, `select.css`, `select.js` | all pages | yes | Load order matters, see below. |
| `dialog.js`, `search.js` | imported by screens (`library`, `player`, `playlists`, `study`) and bundled by esbuild | imported by `app.js` as `/dialog.js`, `/search.js` | The same code runs in both apps. |
| `chart.js` | not used | yes | Activity graphs. |
| `icons/` | manifest, notifications, favicons | brand mark `/brand.png` | One source image for both. |

## Load order and cascade

Every page loads, in this order:

1. `foundation.css` defines every token on `:root` for the light theme and the shared components.
2. The app's own CSS (`ui/styles/*.css` or `css/app.css`) uses those tokens and adds screen-specific rules.
3. `themes.css` overrides the **same tokens** under `[data-theme="sepia"|"dark"|"ember"]`.

Because themes only change token values, a component written once looks right in every theme. Never write a hard-coded colour in app CSS; use a token (`--canvas`, `--surface`, `--ink`, `--body`, `--muted`, `--line`, `--purple`, …).

```mermaid
flowchart LR
    A["foundation.css<br/>:root tokens + components"] --> B["app CSS<br/>uses var(--token)"]
    B --> C["themes.css<br/>[data-theme] overrides tokens"]
    C --> D["rendered page"]
    E["html data-theme=dark"] --> C
```

## Who sets `data-theme`

| App | Code | Choices | Stored in |
| --- | --- | --- | --- |
| Extension | [ui/common/theme.ts](../../src/extension/ui/common/theme.ts), [theme-init.ts](../../src/extension/ui/theme-init.ts) (runs before paint) | auto, light, sepia, dark, ember + skins | `chrome.storage` reading preferences |
| Console | [ui/js/theme.js](../../src/admin-console/ui/js/theme.js) | system, light, dark, ember | `localStorage` key `notestream-console-theme` |

The extension adds extra decoration on top (skins, ambient canvas effects, sounds). Those live in `src/extension/ui/common/` and `ui/styles/theme-fx.css`, not here; see [themes, FX and XP](../extension/ui/themes-fx-xp.md).

## Widgets

| Widget | Contract | Why it exists |
| --- | --- | --- |
| `confirmDialog({title, message, confirmLabel})` → `Promise<boolean>` and `promptDialog({title, label, value})` → `Promise<string \| null>` | Styles are `.ns-dialog` in `foundation.css` | The console forbids `window.confirm` and `prompt`: one accessible, themed dialog everywhere. |
| `createSearch(run, delay)`, `cleanQuery`, `SEARCH_MAX`, `resultLabel` | Pure functions plus a debounced runner | One set of search rules (120 characters, trimmed, 250 ms) for every search box. |
| `columnChart({days, parts, …})`, `sizeCharts(root)` | Returns HTML; sizes are set through the CSSOM after render | The console CSP is `style-src 'self'`, so no inline `style=""` is allowed. |
| `select.js` | Active only where `appearance: base-select` is unsupported | Same themed dropdown in every browser while keeping the real `<select>` as the source of truth. |

## Rules for changing shared code

1. **Both apps must still work.** Run `npm run test:e2e` (builds first; extension themes and contrast) and open the console with `npm run console:dev`.
2. **No imports from either app.** `tests/unit/architecture.test.js` fails if `src/shared` imports `src/extension` or `src/admin-console`.
3. **No build step needed.** Plain CSS and ES modules only, no TypeScript, no framework, no Node APIs.
4. **New file → serve it.** The console serves only the files listed in `assets` in [server.mjs](../../src/admin-console/backend/server.mjs), `deploy/Dockerfile` copies them, and `deploy/Dockerfile.dockerignore` allows them. Extension files are copied by [scripts/build.mjs](../../scripts/build.mjs) (`designSystem` list).
5. **Add a new theme token to `foundation.css` first**, then give it a value in every block of `themes.css`; [tests/e2e/theme-contrast.e2e.test.js](../../tests/e2e/theme-contrast.e2e.test.js) checks text contrast in each theme.
