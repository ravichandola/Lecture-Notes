# Getting started

## Prerequisites

| Tool | Version | Why |
| --- | --- | --- |
| Node.js | **22.18+** | Build script, `node --test`, TypeScript type-stripping in tests |
| npm | bundled | Dependencies |
| Chrome | **114+** desktop | Side panel API |
| `zip` CLI | any | Only for `npm run package` |
| Playwright Chromium | via `npx playwright-core install chromium` | Only for e2e tests |

## First run

```sh
git clone <repo>
cd LectureNotes
npm ci
npm run build          # bundles src/ → dist/extension/ (the unpacked extension)
```

Then in Chrome:

1. Open `chrome://extensions` and switch on **Developer mode**.
2. **Load unpacked** → choose `dist/extension` (the folder that contains `manifest.json`).
3. Pin **NoteStream**, open any YouTube lecture, press **CC**, click the toolbar icon. The side panel opens.
4. Optional: paste a Gemini key from <https://aistudio.google.com/apikey> in **Settings → Gemini**, or enable **Chrome built-in AI**.

> **The extension is built, not committed.** Chrome loads `dist/extension`, a generated folder that is git-ignored. A fresh clone has nothing to load until you run `npm run build`.
>
> **Development loop:** run `npm run dev` (rebuilds `dist/extension` on every change under `src/`), edit, then click **Reload** on the extension in `chrome://extensions`. Without a rebuild, Reload keeps running the old code. `npm run test:e2e` builds first by itself.
>
> **Moving from an older checkout?** The repo root used to be the extension, and Chrome ties saved lectures to the folder path, so **do not click Remove** on that install. Move the data with [Backup & restore](../extension/backend/storage.md#66-backup-and-restore):
>
> 1. `npm run backup:old-install` writes a temporary `manifest.json` at the repo root.
> 2. In `chrome://extensions`, **Reload** the old NoteStream, open **Details → Extension options**, and click **Download backup**.
> 3. **Load unpacked** → `dist/extension`, then Study Studio → **Manage library → Backup & restore** and choose the file.
> 4. `npm run backup:old-install -- --remove`

> Keep the **same folder and Chrome profile** when you update. IndexedDB is tied to the extension origin; a new unpacked folder gets a new extension ID and an empty library.

## npm scripts

| Script | What it runs |
| --- | --- |
| `npm run dev` | Watches `src/` and rebuilds `dist/extension` on every change (you still click Reload in Chrome) |
| `npm run dev:console` | Admin console with live reload on http://localhost:8787; opens it and the sign-in code inbox. Needs the local database (`npm run console` once) |
| `npm run backup:old-install` | Temporary manifest so an install loaded from the repo root can download a backup |
| `npm run build` | Tailwind CLI → `dist/extension/extension/styles/tailwind.css`; esbuild → `dist/extension/build/*.js`, `extension/background.js`, `extension/theme-init.js`; copies the manifest, icons, pages, styles, design system and ONNX/ffmpeg files into `dist/extension/` |
| `npm run typecheck` | `tsc --project tsconfig.json` (strict, `noEmit`) |
| `npm test` | `node --test tests/unit/*.test.js` (fast, no browser) |
| `npm run test:e2e` | `node --test tests/e2e/*.test.js` (launches Chromium with the unpacked extension) |
| `npm run package` | Build + write `dist/NoteStream-Chrome-<version>.zip` (manifest at ZIP root, Web Store ready) |
| `npm run verify` | typecheck → build → test → test:e2e → package. **Run before every PR.** CI runs exactly this. |

## How the build works

```mermaid
flowchart LR
    subgraph In["Inputs"]
        TW["src/extension/ui/common/tailwind.css"]
        PAGES["Page entries<br/>panel.tsx, study.tsx, player.tsx,<br/>print.tsx, legacy-library.ts,<br/>history.ts, html-export.tsx,<br/>whisper-worker.ts"]
        BOOT["Bootstrap entries<br/>background.ts, theme-init.ts"]
        ORT["node_modules ORT<br/>.mjs + .wasm"]
    end

    TW -- "@tailwindcss/cli --minify" --> TWO["dist/extension/extension/styles/tailwind.css"]
    PAGES -- "esbuild ESM, splitting, minify,<br/>target chrome114" --> BUILD["build/*.js<br/>build/shared/chunk-*.js"]
    BOOT -- "esbuild IIFE (classic scripts)" --> EXT["extension/background.js<br/>extension/theme-init.js"]
    ORT -- "copy" --> BORT["build/ort/"]

    BUILD --> STAGE["Staged install:<br/>write to .staging-*, publish<br/>shared chunks first, then entries,<br/>delete stale chunks"]
    EXT --> STAGE
    BORT --> STAGE
    STAGE -. "--package" .-> ZIP["dist/NoteStream-Chrome-x.y.z.zip"]
```

Key points in [scripts/build.mjs](../../scripts/build.mjs):

- **Why chunks are published first:** if Chrome reloads a page mid-build, the stable entry file (e.g. `build/panel.js`) must never point at a chunk that doesn't exist yet.
- **Why two esbuild passes:** the service worker and `theme-init.js` are loaded as classic `<script>` / worker scripts, so they are IIFE bundles without imports.
- `dist/extension/` is generated and **not committed**: run `npm run build` after cloning and after any `src/` change, then click **Reload** in Chrome.

## Daily development loop

```mermaid
flowchart LR
    A["Edit src/**"] --> B["npm run build"]
    B --> C["chrome://extensions → Reload"]
    C --> D["Refresh the lecture tab<br/>(re-inject scripts)"]
    D --> E["Re-open side panel"]
    E --> F{"Works?"}
    F -- no --> G["Debug (see below)"] --> A
    F -- yes --> H["npm test (fast)"] --> I["npm run verify before PR"]
```

## Debugging tips

| What to debug | How |
| --- | --- |
| Side panel React / store | Right-click inside the panel → **Inspect**. `panel-store.ts` logs `console.warn` on caught errors. |
| Injected page scripts (captions, frames) | Open DevTools **on the YouTube/Udemy tab**. Injected functions run in the isolated world, except chapter reading which runs in `MAIN`. Look for `globalThis.lectureNotesCapture` / `lectureNotesUdemyCaption`. |
| Service worker | `chrome://extensions` → NoteStream → **service worker** link. |
| IndexedDB | DevTools → Application → IndexedDB → `lecture-notes` → `lectures` (key `[videoId, part]`). |
| chrome.storage | DevTools console: `await chrome.storage.local.get()` / `chrome.storage.session.get()`. |
| Whisper worker | DevTools → Sources → Threads → `whisper-worker.js`. |
| Environment problems | Panel **Settings → Self-check** runs read-only probes (tab, player, transcript, text track, rolling captions, chapters, Gemini, storage, screenshot access). |
| Gemini errors | Network tab in the panel DevTools: `generativelanguage.googleapis.com/.../gemini-3.1-flash-lite:generateContent`. |

## Permissions (from [manifest.json](../../src/extension/manifest.json))

| Permission | Used for |
| --- | --- |
| `sidePanel` | The panel UI |
| `scripting` | Injecting caption/frame/chapter readers into lecture tabs |
| `activeTab` | `captureVisibleTab` fallback for screenshots |
| `storage` | Settings, session API key, XP |
| Host `https://www.youtube.com/*`, `https://www.udemy.com/course/*` | Reading lecture pages |
| Optional host `https://generativelanguage.googleapis.com/*` | Requested at runtime when the user connects Gemini |
| CSP `'wasm-unsafe-eval'` | ONNX Runtime WASM for Whisper |
