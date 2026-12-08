// Entry point. Shared UI lives in ./components, one module per page section in ./sections.
import { initNav } from './components/nav.js';
import { initReveal } from './components/reveal.js';
import { initHero } from './sections/hero.js';
import { initLectureVideo } from './components/lecture-video.js';
import { initJourney } from './sections/journey.js';
import { initFeatures } from './sections/features.js';
import { initThemes } from './sections/themes.js';
import { initHowItWorks } from './sections/how-it-works.js';
import { initLightbox } from './components/lightbox.js';

initNav();
initReveal();
initHero();
initLectureVideo();
initJourney();
initFeatures();
initThemes();
initHowItWorks();
initLightbox();
