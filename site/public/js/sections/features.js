// Feature tiles: a glow that follows the pointer, and the language tile that cycles every 3 s.
import {reduced} from '../lib/motion.js';

export function initFeatures() {
  document.querySelectorAll('.tile').forEach(tile =>
    tile.addEventListener('pointermove', e => {
      const r = tile.getBoundingClientRect();
      tile.style.setProperty('--mx', e.clientX - r.left + 'px');
      tile.style.setProperty('--my', e.clientY - r.top + 'px');
    }),
  );

  const langs = [...document.querySelectorAll('#lang-swap div')];
  let current = 0;
  if (!reduced)
    setInterval(() => {
      langs[current].classList.remove('on');
      current = (current + 1) % langs.length;
      langs[current].classList.add('on');
    }, 3000);
}
