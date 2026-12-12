// Captures screenshots of the real extension into public/shots/ for the showcase site.
//
//   npm run build                       (repo root: the extension must be built first)
//   cd site && npm run capture          (every scene)
//   cd site && npm run capture -- ask   (only some scenes; names are in capture/scenes.mjs)
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openExtension, newPage } from './capture/browser.mjs';
import { seedLibrary } from './capture/seed.mjs';
import { scenes } from './capture/scenes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const EXTENSION_DIR = resolve(here, '../../dist/extension');
const OUT = resolve(here, '../public/shots');
mkdirSync(OUT, { recursive: true });

const only = process.argv.slice(2);
const unknown = only.filter(name => !scenes.some(s => s.name === name));
if (unknown.length) {
  console.error(`Unknown scene: ${unknown.join(', ')}. Scenes: ${scenes.map(s => s.name).join(', ')}`);
  process.exit(1);
}

async function shot(page, name, { wait = 900 } = {}) {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: join(OUT, name + '.png') });
  console.log('✓', name);
}

const { context, base, close } = await openExtension(EXTENSION_DIR);
try {
  const page = await newPage(context);
  await page.goto(base + 'extension/pages/study.html');
  await seedLibrary(page);
  for (const scene of scenes) {
    if (only.length && !only.includes(scene.name)) continue;
    await scene.run({ context, page, base, shot });
  }
} finally {
  await close();
}
