// Hero: the tilted browser window settles flat, and the marquee strip is filled.
import {marqueeItems} from '../content.js';

export function initHero() {
  const win = document.getElementById('hero-window');
  setTimeout(() => win.classList.add('flat'), 500);

  // Items are doubled so the CSS loop (translateX -50%) is seamless.
  document.getElementById('marquee').innerHTML = [...marqueeItems, ...marqueeItems]
    .map(text => `<span>${text}</span>`)
    .join('');
}
