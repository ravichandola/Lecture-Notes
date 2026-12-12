// Journey: the sticky screen shows the layer that matches the step in the middle of the viewport.
// Step N (`.step[data-step=N]`) pairs with layer N (`.layer[data-layer=N]`); keep them in the same order.
export function initJourney() {
  const steps = [...document.querySelectorAll('.step')];
  const layers = [...document.querySelectorAll('.layer')];
  const url = document.getElementById('screen-url');
  const dots = document.getElementById('dots');
  dots.innerHTML = steps.map(() => '<i></i>').join('');
  const dotEls = [...dots.children];

  const activate = i => {
    steps.forEach((s, j) => s.classList.toggle('active', j === i));
    layers.forEach((l, j) => l.classList.toggle('on', j === i));
    dotEls.forEach((d, j) => d.classList.toggle('on', j === i));
    url.textContent = layers[i].dataset.url;
  };

  const observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) if (entry.isIntersecting) activate(Number(entry.target.dataset.step));
    },
    {rootMargin: '-45% 0px -45% 0px'},
  );
  steps.forEach(step => observer.observe(step));
  activate(0);
}
