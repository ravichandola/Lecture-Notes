# NoteStream showcase site

The public walkthrough of NoteStream: an animated page with screenshots of the real extension.
Live at **<https://notestream-rho.vercel.app>**.

This folder is independent of the extension. The extension's build, tests and release ZIP never read it, and it has no dependencies of its own: plain HTML, CSS and ES modules. The deployment build copies the site and adds the subscription link when the account origin is configured.

## Layout

```text
site/
├── public/                    ← source for the public site
│   ├── index.html             all page markup, one <section> per part of the page
│   ├── css/
│   │   ├── main.css           entry: @imports the files below in cascade order
│   │   ├── base/              tokens (colours, radius, shadows), reset, section spacing, reveal, responsive
│   │   ├── components/        pieces used in more than one section: buttons, nav, browser window, lecture video, lightbox
│   │   └── sections/          one file per page section: hero, journey, features, showcase, themes, …
│   ├── js/
│   │   ├── main.js            entry: calls each init function once
│   │   ├── content.js         copy and data used by the animations (captions, marquee, theme skins)
│   │   ├── lib/motion.js      reduced-motion flag, wait(), onFirstView()
│   │   ├── components/        nav, reveal-on-scroll, lightbox, fake lecture video
│   │   └── sections/          hero, journey, features, themes, how-it-works
│   ├── img/                   logo
│   └── shots/                 screenshots of the extension (made by scripts/capture.mjs)
├── scripts/                   not deployed
│   ├── build.mjs              copies public/ into dist/ and adds the optional subscription link
│   ├── capture.mjs            entry: makes every screenshot in public/shots/
│   └── capture/
│       ├── browser.mjs        starts Chromium with the unpacked extension; fakes Gemini
│       ├── seed.mjs           demo lectures, notes, quiz, flashcards and playlist
│       └── scenes.mjs         one scene per group of screenshots
├── package.json               dev / capture / deploy scripts
└── vercel.json                builds and serves dist/
```

The CSS and JS folders mirror each other: a page section `X` has `css/sections/X.css` and, if it animates, `js/sections/X.js`.

## Common changes

| I want to… | Edit |
| --- | --- |
| Change text on the page | `public/index.html` |
| Change the typed captions, marquee items or theme skin list | `public/js/content.js` |
| Change colours, fonts or shadows everywhere | `public/css/base/tokens.css` |
| Restyle one section | `public/css/sections/<section>.css` |
| Add a journey step | In `index.html`, add an `<article class="step" data-step="N">` **and** a matching `<div class="layer" data-layer="N">`, in the same order |
| Add a page section | Add a `<section>` in `index.html`, a `css/sections/<name>.css` imported from `main.css`, and, if it animates, a `js/sections/<name>.js` called from `main.js` |
| Add or refresh a screenshot | Add a scene in `scripts/capture/scenes.mjs`, then run `npm run capture -- <scene>` |

## Commands

Run these from `site/`:

```sh
npm run dev                  # http://localhost:4173
npm run capture              # every screenshot (run `npm run build` in the repo root first)
npm run capture -- ask quiz  # only some scenes: panel notes ask quiz flashcards review library themes exam player
npm run deploy:preview       # a preview URL on Vercel
npm run deploy               # production: notestream-rho.vercel.app
```

`capture` uses `playwright-core` from the repo root's `node_modules`, so run `npm ci` in the root once.

## Deploying

The Vercel project **notestream** is linked to this folder (`site/.vercel/`, not committed), so `npm run deploy` publishes straight from here.

To deploy on every push instead:

1. Connect GitHub to your Vercel account (Account Settings → Authentication).
2. In the **notestream** project: Settings → Git → connect the repo, and set **Root Directory** to `site`.

Vercel runs `npm run build` and serves `dist/`. Set `NOTESTREAM_ACCOUNT_ORIGIN` to the HTTPS account host to add the subscription link. [Console setup](../src/admin-console/backend/README.md)
