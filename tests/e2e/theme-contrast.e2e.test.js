import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {decodePng} from './png.js';
import {themeSkinsFor} from '../../src/extension/ui/common/theme-skins.ts';

// The default build hides franchise skins.
const SKINS = themeSkinsFor({franchise: false});
import {EXT_DIR} from './ext-dir.js';

/**
 * Contrast over the live, animated scene: for every theme at Full on all three surfaces, hide all text,
 * screenshot what is actually behind it (scene, scrim, surfaces) twice, and measure the WCAG contrast of each
 * visible text element against the real backdrop pixels.
 */
const AA = 4.5,
  AA_LARGE = 3;
const luminance = ([r, g, b]) => {
  const f = v => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Visible text elements with their colour, size and box (one per distinct class/role, capped). */
function collectText() {
  // Read settled colours, not a frame of a running colour transition.
  for (const animation of document.getAnimations()) if (animation instanceof CSSTransition) animation.finish();
  const out = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const el = node.parentElement;
    if (
      text.length < 2 ||
      !el ||
      el.closest('[aria-hidden="true"], svg, .sr-only, dialog:not([open]), input, textarea, select, option')
    )
      continue;
    const style = getComputedStyle(el);
    if (
      style.visibility !== 'visible' ||
      style.backgroundClip === 'text' ||
      style.webkitTextFillColor === 'rgba(0, 0, 0, 0)'
    )
      continue;
    let opacity = 1;
    for (let p = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    if (opacity < 0.98 || el.closest(':disabled')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (
      rect.width < 4 ||
      rect.height < 6 ||
      rect.bottom <= 0 ||
      rect.top >= innerHeight ||
      rect.right <= 0 ||
      rect.left >= innerWidth
    )
      continue;
    // Only points where this element is actually painted: skips text clipped by collapsed sections and the
    // parts of a box covered by other content (an open popover, a sticky header).
    const points = [];
    for (let gy = 0.2; gy < 1; gy += 0.3)
      for (let gx = 0.05; gx < 1; gx += 0.1) {
        const x = rect.left + rect.width * gx,
          y = rect.top + rect.height * gy;
        const hit = document.elementFromPoint(x, y);
        if (hit && el.contains(hit)) points.push([x, y]);
      }
    if (points.length < 4) continue;
    const key = el.tagName + '.' + el.className + style.color;
    if (seen.has(key)) continue;
    seen.add(key);
    // Computed colours are rgb()/rgba(), or color(srgb r g b / a) with 0–1 channels when color-mix() is involved.
    const channels = style.color.match(/[\d.]+/g).map(Number);
    const color = style.color.startsWith('color(')
      ? [...channels.slice(0, 3).map(v => v * 255), channels[3] ?? 1]
      : channels;
    const size = parseFloat(style.fontSize),
      weight = Number(style.fontWeight);
    out.push({
      label:
        (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.classList[0] ? '.' + el.classList[0] : '')) +
        ' "' +
        text.slice(0, 24) +
        '"',
      color,
      large: size >= 24 || (size >= 18.66 && weight >= 700),
      points,
      cell: Math.max(2, Math.min(rect.width / 10, rect.height / 3)),
    });
    if (out.length >= 60) break;
  }
  return out;
}

/**
 * 5th-percentile contrast of the text colour over the backdrop pixels around each visible sample point
 * (a small cell per point, so a few anti-aliased edge pixels do not decide the result).
 */
function worstContrast(image, {color, points, cell}, dpr) {
  const [r, g, b, a = 1] = color;
  const values = [];
  const half = Math.max(1, Math.round((cell * dpr) / 2));
  for (const [px, py] of points)
    for (let dy = -half; dy <= half; dy += Math.max(1, half >> 1))
      for (let dx = -half; dx <= half; dx += Math.max(1, half >> 1)) {
        const x = Math.min(image.width - 1, Math.max(0, Math.round(px * dpr) + dx)),
          y = Math.min(image.height - 1, Math.max(0, Math.round(py * dpr) + dy));
        const i = (y * image.width + x) * 4;
        const bg = [image.pixels[i], image.pixels[i + 1], image.pixels[i + 2]];
        const fg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
        values.push(ratio(fg, bg));
      }
  values.sort((p, q) => p - q);
  return values[Math.floor(values.length * 0.05)] ?? Infinity;
}

// Hide text instantly: buttons transition `color`, and a half-faded glyph must not count as backdrop.
const HIDE_TEXT =
  '*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important; }';

test(
  'every theme keeps AA text contrast over its animated scene on player, panel and Study Studio',
  {timeout: 600000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-contrast-'));
    mkdirSync('output', {recursive: true});
    const context = await chromium.launchPersistentContext(dir, {
      channel: 'chromium',
      headless: true,
      viewport: {width: 1280, height: 860},
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });
    const failures = [];
    let measured = 0;
    try {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const base = `chrome-extension://${new URL(worker.url()).host}`;
      const player = await context.newPage();
      await player.goto(base + '/extension/pages/player.html');
      await player.evaluate(async () => {
        const {writeHistory} = await import('/build/history.js');
        const rows = Array.from({length: 12}, (_, i) => ({
          start: i * 10,
          duration: 10,
          text: 'Hash maps give constant average lookup ' + i,
        }));
        const topic = (start, heading) => ({
          heading,
          caption: {start},
          explanation: '**Hash maps** store `key → value` pairs and give O(1) average lookup.',
          points: [{text: 'Collisions are handled by chaining or probing.', evidence: {start}}],
          takeaway: 'Pick a good hash function.',
        });
        await writeHistory('contrast', [
          ['progress', {title: 'Data Structures', duration: 600, watchedThrough: 120}],
          ['view', {language: 'english', scope: 'follow'}],
          ['rows', rows],
          ['notes:english:0', {first: 0, last: 50, topics: [topic(0, 'Hash maps')]}],
          ['notes:english:60', {first: 60, last: 110, topics: [topic(60, 'Collisions')]}],
        ]);
      });
      const study = await context.newPage();
      const panel = await context.newPage();
      await panel.setViewportSize({width: 400, height: 860});
      await study.goto(base + '/extension/pages/study.html?video=contrast&lang=english&tab=notes');
      await study.getByText('Collisions').first().waitFor();
      await panel.goto(base + '/extension/pages/panel.html');
      const pages = [
        ['player', player],
        ['study', study],
        ['panel', panel],
        ['panel settings', panel],
      ];
      const setOpen = async (page, open) => {
        await page.evaluate(open => {
          for (const details of document.querySelectorAll('#settings, #settings details')) details.open = open;
        }, open);
        await page.waitForTimeout(500); // let open/close transitions settle before measuring
      };

      for (const skin of SKINS) {
        await player.evaluate(async id => {
          const key = 'lectureNotesComfort';
          const current = (await chrome.storage.local.get(key))[key] ?? {};
          await chrome.storage.local.set({
            [key]: {...current, skin: id, seasonal: false, effects: 'full', reduceMotion: false},
          });
        }, skin.id);
        for (const [, page] of pages) {
          await page.waitForFunction(
            id =>
              document.documentElement.dataset.skin === id && document.querySelector('.theme-fx-layer.is-ready canvas'),
            skin.id,
            {timeout: 10000},
          );
        }
        await player.waitForTimeout(900); // crossfade done, scene populated
        for (const [surface, page] of pages) {
          // Background tabs freeze CSS transitions mid-way; measure each page in front, once they have settled.
          await page.bringToFront();
          await page.waitForTimeout(350);
          // The settings popover (and its sections) only paints when opened.
          if (surface === 'panel settings') await setOpen(page, true);
          const items = await page.evaluate(collectText);
          const style = await page.addStyleTag({content: HIDE_TEXT});
          await page.evaluate(
            () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          );
          const dpr = await page.evaluate(() => devicePixelRatio);
          const shots = [decodePng(await page.screenshot())];
          await page.waitForTimeout(700);
          shots.push(decodePng(await page.screenshot()));
          await style.evaluate(node => node.remove());
          if (surface === 'panel settings') await setOpen(page, false);
          for (const item of items) {
            const worst = Math.min(...shots.map(image => worstContrast(image, item, dpr)));
            const need = item.large ? AA_LARGE : AA;
            measured++;
            if (worst < need) {
              const [px, py] = item.points[0];
              const i = (Math.round(py * dpr) * shots[0].width + Math.round(px * dpr)) * 4;
              failures.push(
                `${skin.id} ${surface}: ${item.label} ${worst.toFixed(2)} < ${need} (text rgba(${item.color.map(v => Math.round(v * 100) / 100)}) over rgb(${[...shots[0].pixels.subarray(i, i + 3)]}))`,
              );
            }
          }
        }
      }
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
    writeFileSync(
      'output/theme-contrast-report.txt',
      `${measured} text checks, ${failures.length} below AA\n` + failures.join('\n') + '\n',
    );
    assert.ok(measured > SKINS.length * 3 * 5, 'measured ' + measured);
    assert.deepEqual(failures, []);
  },
);
