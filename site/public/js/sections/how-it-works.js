// How it works: pipeline nodes light up one after another once the section is visible.
import {reduced, onFirstView} from '../lib/motion.js';

export function initHowItWorks() {
  const pipeline = document.getElementById('pipeline');
  const nodes = [...pipeline.querySelectorAll('.node')];
  let i = 0;
  onFirstView(pipeline, () => {
    const step = () => {
      nodes.forEach((n, j) => n.classList.toggle('lit', j === i));
      i = (i + 1) % nodes.length;
    };
    step();
    if (!reduced) setInterval(step, 1300);
  });
}
