// Click a screenshot to see it full size; click again or press Escape to close.
export function initLightbox() {
  const box = document.getElementById('lightbox');
  const img = box.querySelector('img');
  document.querySelectorAll('.shot img, .mobile-shot').forEach(shot =>
    shot.addEventListener('click', () => {
      img.src = shot.src;
      img.alt = shot.alt;
      box.classList.add('open');
    }),
  );
  box.addEventListener('click', () => box.classList.remove('open'));
  addEventListener('keydown', e => {
    if (e.key === 'Escape') box.classList.remove('open');
  });
}
