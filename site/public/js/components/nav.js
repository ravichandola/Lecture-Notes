// Nav background after scrolling, and the reading-progress bar under it.
export function initNav() {
  const nav = document.getElementById('nav');
  const progress = document.getElementById('progress');
  const update = () => {
    nav.classList.toggle('scrolled', scrollY > 30);
    const max = document.documentElement.scrollHeight - innerHeight;
    progress.style.width = (scrollY / max) * 100 + '%';
  };
  addEventListener('scroll', update, { passive: true });
  update();
}
