// Themes: the light/dark drag-to-compare slider and the scrolling strip of skins.
import {skins} from '../content.js';
import {reduced, onFirstView} from '../lib/motion.js';

function initCompare() {
  const compare = document.getElementById('compare');
  let dragging = false;
  const setSplit = x => {
    const r = compare.getBoundingClientRect();
    const p = Math.min(100, Math.max(0, ((x - r.left) / r.width) * 100));
    compare.style.setProperty('--split', p + '%');
  };
  compare.addEventListener('pointerdown', e => {
    dragging = true;
    compare.setPointerCapture(e.pointerId);
    setSplit(e.clientX);
  });
  compare.addEventListener('pointermove', e => {
    if (dragging) setSplit(e.clientX);
  });
  compare.addEventListener('pointerup', () => {
    dragging = false;
  });

  // A short sweep the first time it is seen, so people know it can be dragged.
  onFirstView(
    compare,
    () => {
      if (reduced) return;
      let t = 0;
      const sweep = () => {
        if (dragging) return;
        t += 0.018;
        compare.style.setProperty('--split', 50 + Math.sin(t * Math.PI) * 22 + '%');
        if (t < 2) requestAnimationFrame(sweep);
        else compare.style.setProperty('--split', '50%');
      };
      setTimeout(sweep, 600);
    },
    0.5,
  );
}

function renderSkins() {
  const chip = ([name, ...colours]) =>
    `<div class="skin"><i>${colours.map(c => `<b style="background:${c}"></b>`).join('')}</i>${name}</div>`;
  // Doubled for a seamless CSS loop.
  document.getElementById('skins').innerHTML = [...skins, ...skins].map(chip).join('');
}

export function initThemes() {
  initCompare();
  renderSkins();
}
