// The fake lecture video in the hero and the journey screen:
// bars on the slide run a binary search, and captions are typed under it.
import {heroCaptions} from '../content.js';
import {reduced, wait} from '../lib/motion.js';

const BAR_COUNT = 16;
const TARGET = 11;

function buildBars(container) {
  container.innerHTML = '';
  for (let i = 0; i < BAR_COUNT; i++) {
    const bar = document.createElement('span');
    bar.style.height = 18 + i * (82 / BAR_COUNT) + '%';
    container.appendChild(bar);
  }
  return [...container.children];
}

/** Every lo/hi/mid step binary search takes to find TARGET. */
function searchSteps() {
  const steps = [];
  let lo = 0,
    hi = BAR_COUNT - 1;
  while (lo <= hi) {
    const mid = lo + ((hi - lo) >> 1);
    steps.push({lo, hi, mid});
    if (mid === TARGET) break;
    if (mid < TARGET) lo = mid + 1;
    else hi = mid - 1;
  }
  return steps;
}

function animateBars() {
  const barSets = [...document.querySelectorAll('[data-search-bars]')].map(buildBars);
  const steps = searchSteps();
  let k = 0;
  const tick = () => {
    const step = steps[k];
    for (const bars of barSets)
      bars.forEach((bar, i) => {
        bar.className = !step ? '' : i === step.mid ? 'hit' : i < step.lo || i > step.hi ? 'gone' : '';
      });
    k = (k + 1) % (steps.length + 1); // one extra tick shows the full array again
  };
  tick();
  if (!reduced) setInterval(tick, 1400);
}

async function typeCaptions() {
  const el = document.getElementById('hero-caption');
  if (!el) return;
  for (let i = 0; ; i++) {
    const text = heroCaptions[i % heroCaptions.length];
    if (reduced) {
      el.textContent = text;
      await wait(3500);
      continue;
    }
    for (let c = 1; c <= text.length; c++) {
      el.textContent = text.slice(0, c);
      await wait(28);
    }
    await wait(2200);
  }
}

export function initLectureVideo() {
  animateBars();
  typeCaptions();
}
