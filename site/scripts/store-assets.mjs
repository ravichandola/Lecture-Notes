// Makes the Chrome Web Store graphics into docs/store-assets/ from the real built extension.
//
//   npm run build                          (repo root: the extension must be built first)
//   cd site && npm run store-assets
//
// Writes: 5 screenshots (1280x800 JPEG), small promo tile (440x280), marquee (1400x560), store icon (128x128).
import {copyFileSync, mkdirSync, readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openExtension, newPage} from './capture/browser.mjs';
import {seedLibrary} from './capture/seed.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../..');
const OUT = join(ROOT, 'docs/store-assets');
mkdirSync(OUT, {recursive: true});
const LECTURE = 'video=bsearch&lang=english';

const {context, base, close} = await openExtension(join(ROOT, 'dist/extension'));
try {
  const page = await newPage(context, 1280, 800);
  await page.goto(base + 'extension/pages/study.html');
  await seedLibrary(page);

  const shot = async (name, wait = 1500) => {
    await page.waitForTimeout(wait);
    await page.screenshot({path: join(OUT, name + '-1280x800.jpg'), type: 'jpeg', quality: 92});
    console.log('✓', name);
  };
  const studio = q => page.goto(base + 'extension/pages/study.html?' + q);

  await studio(LECTURE + '&tab=notes');
  await page.locator('.studio-note-list').waitFor();
  await shot('1-live-notes');

  await studio(LECTURE + '&tab=quiz');
  await shot('2-quiz');

  await studio(LECTURE + '&tab=flashcards');
  await shot('3-flashcards');

  await studio('mode=review');
  await shot('4-review-all');

  await studio(LECTURE + '&tab=notes');
  await page.getByRole('button', {name: 'Manage library'}).click();
  await page.locator('.library-card').first().waitFor();
  await shot('5-library', 1200);

  // Promo tile and marquee: rendered from HTML with the real icon and a real screenshot.
  const icon =
    'data:image/png;base64,' + readFileSync(join(ROOT, 'src/shared/icons/notestream-128.png')).toString('base64');
  const notes = 'data:image/jpeg;base64,' + readFileSync(join(OUT, '1-live-notes-1280x800.jpg')).toString('base64');
  const card = (w, h, big) => `<!doctype html><meta charset=utf-8><style>
    *{box-sizing:border-box;margin:0}
    body{width:${w}px;height:${h}px;overflow:hidden;font-family:-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff;
      background:linear-gradient(135deg,#1b1240 0%,#3b2a8c 55%,#6a4cf0 100%);position:relative}
    .t{position:absolute;left:${big ? 72 : 28}px;top:50%;transform:translateY(-50%);width:${big ? 620 : 384}px}
    .brand{display:flex;align-items:center;gap:${big ? 18 : 10}px;margin-bottom:${big ? 22 : 12}px}
    .brand img{width:${big ? 72 : 44}px;height:${big ? 72 : 44}px;border-radius:${big ? 16 : 10}px}
    .brand b{font-size:${big ? 46 : 28}px;letter-spacing:-.5px}
    h1{font-size:${big ? 40 : 21}px;line-height:1.2;font-weight:650;letter-spacing:-.3px}
    p{margin-top:${big ? 16 : 8}px;font-size:${big ? 22 : 13}px;opacity:.82;line-height:1.35}
    .s{position:absolute;${big ? 'left:760px;top:70px;width:560px' : 'display:none'};border-radius:14px;overflow:hidden;
      box-shadow:0 24px 60px rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.25)}
    .s img{display:block;width:100%}
  </style>
  <div class=t><div class=brand><img src="${icon}"><b>NoteStream</b></div>
  <h1>${big ? 'Turn any lecture into study notes while you watch' : 'Lectures into live study notes'}</h1>
  <p>${big ? 'Live notes, quizzes and flashcards. Private by default.' : 'Notes, quizzes, flashcards'}</p></div>
  <div class=s><img src="${notes}"></div>`;
  for (const [name, w, h, big] of [
    ['small-promo-tile-440x280', 440, 280, false],
    ['marquee-promo-tile-1400x560', 1400, 560, true],
  ]) {
    const p = await context.newPage();
    await p.setViewportSize({width: w, height: h});
    await p.setContent(card(w, h, big));
    await p.waitForTimeout(300);
    await p.screenshot({path: join(OUT, name + '.jpg'), type: 'jpeg', quality: 94});
    console.log('✓', name);
    await p.close();
  }
  copyFileSync(join(ROOT, 'src/shared/icons/notestream-128.png'), join(OUT, 'store-icon-128x128.png'));
  console.log('✓ store-icon-128x128');
} finally {
  await close();
}
