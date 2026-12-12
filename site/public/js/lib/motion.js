// Shared helpers for animation code.

/** True when the visitor asked the OS for less motion. Every looping animation checks this. */
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Runs `callback` once, the first time `el` is at least `threshold` visible. */
export function onFirstView(el, callback, threshold = 0.3) {
  if (!el) return;
  new IntersectionObserver(
    (entries, observer) => {
      if (!entries[0].isIntersecting) return;
      observer.disconnect();
      callback();
    },
    {threshold},
  ).observe(el);
}
