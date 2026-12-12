import {useEffect} from 'react';
import {MILESTONE_LABELS, momentsFor} from './moments-config.ts';
import type {BurstStyle} from './moments-config.ts';
import {configureAudio, playCue} from '../../audio/index.ts';
import type {SoundCue, SoundSettings} from '../../audio/index.ts';
import {triggerThemeFx} from './trigger.ts';

/**
 * One-shot theme moments: click feedback, milestone celebrations and their toast. Pure DOM + CSS animations
 * in a single fixed, pointer-transparent layer; nothing runs between moments, so the cost at rest is zero.
 * Particles appear only when theme effects are Low/Full (never with Off or reduced motion); the toast and
 * the scrubber glow still give a calm, motion-free acknowledgement.
 */
const BURST_MS = 1100;
const TOAST_MS = 2600;
const MAX_BURSTS = 4;
const PRESSABLE = 'button, [role="button"], [role="tab"], summary, a.button, .primary';
const SPECTRUM = ['#fca5a5', '#fde68a', '#86efac', '#67e8f9', '#c4b5fd'];

const state = {motivation: true};

function root() {
  return document.documentElement;
}
/** Particles are allowed only for animated theme effects. */
export function particlesAllowed(el: HTMLElement = root()) {
  return (el.dataset.fx === 'low' || el.dataset.fx === 'full') && el.dataset.reducedMotion !== 'true';
}

function layer() {
  let el = document.querySelector<HTMLElement>('.theme-moments');
  if (!el) {
    el = document.createElement('div');
    el.className = 'theme-moments';
    el.setAttribute('aria-hidden', 'true');
    document.body.append(el);
  }
  return el;
}

/** Spawns one burst at viewport coordinates. Returns the number of particles (0 when not allowed). */
export function spawnBurst(style: BurstStyle, x: number, y: number, scale = 1) {
  if (!particlesAllowed()) return 0;
  const host = layer();
  const live = host.querySelectorAll('.fx-burst');
  if (live.length >= MAX_BURSTS) live[0].remove();
  const full = root().dataset.fx === 'full';
  const count = Math.max(1, Math.round(style.count * (full ? 1 : 0.6) * scale));
  const burst = document.createElement('div');
  burst.className = 'fx-burst';
  burst.dataset.shape = style.shape;
  burst.dataset.motion = style.motion;
  burst.style.left = x + 'px';
  burst.style.top = y + 'px';
  for (let i = 0; i < count; i++) {
    const p = document.createElement('span');
    p.className = 'fx-p';
    const r = Math.random();
    const angle =
      style.motion === 'sweep'
        ? (i % 2 ? 180 : 0) + (r - 0.5) * 30
        : style.motion === 'rise'
          ? -90 + (r - 0.5) * 100
          : style.motion === 'fall'
            ? 90 + (r - 0.5) * 120
            : (i / count) * 360 + r * 24;
    const distance = style.spread * scale * (style.motion === 'expand' ? 1 : 0.55 + 0.45 * Math.random());
    const colors = style.colors[0] === 'spectrum' ? SPECTRUM : style.colors;
    p.style.setProperty('--a', angle.toFixed(1) + 'deg');
    p.style.setProperty('--d', distance.toFixed(0) + 'px');
    p.style.setProperty('--c', colors[i % colors.length]);
    p.style.setProperty('--delay', (style.motion === 'expand' ? i * 140 : Math.random() * 120).toFixed(0) + 'ms');
    p.style.setProperty('--s', (0.7 + Math.random() * 0.6).toFixed(2));
    burst.append(p);
  }
  host.append(burst);
  setTimeout(() => burst.remove(), BURST_MS + 200);
  return count;
}

let toastFreeAt = 0;

/**
 * Shows a toast. Milestones replace whatever is showing (the newest progress matters); queued toasts
 * (level-ups, achievements) wait for the current one so they never hide a milestone.
 */
function toast(eyebrow: string, title: string, {queue = false} = {}) {
  const now = Date.now();
  if (!queue) {
    toastFreeAt = Math.max(toastFreeAt, now + TOAST_MS);
    showToast(eyebrow, title);
    return;
  }
  const wait = toastFreeAt - now;
  toastFreeAt = Math.max(now, toastFreeAt) + TOAST_MS;
  if (wait > 0) setTimeout(() => showToast(eyebrow, title), wait);
  else showToast(eyebrow, title);
}

function showToast(eyebrow: string, title: string) {
  let el = document.querySelector<HTMLElement>('.theme-moment-toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'theme-moment-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  const node = el;
  node.replaceChildren();
  const small = document.createElement('span');
  small.textContent = eyebrow;
  const strong = document.createElement('strong');
  strong.textContent = title;
  node.append(small, strong);
  node.classList.remove('is-visible');
  void node.offsetWidth;
  node.classList.add('is-visible');
  clearTimeout(Number(node.dataset.timer));
  node.dataset.timer = String(setTimeout(() => node.classList.remove('is-visible'), TOAST_MS));
}

/**
 * Celebrates a watch milestone in the active theme's style. `anchor` is the progress bar, so the burst
 * leaves from the milestone's position on it. Silent when the motivational extras are turned off.
 */
export function celebrateMilestone(milestone: number, anchor?: Element | null) {
  if (!state.motivation) return false;
  const el = root();
  const moments = momentsFor(el.dataset.skin);
  const done = milestone >= 100;
  toast(
    done ? moments.end.eyebrow : milestone + '% watched',
    done ? MILESTONE_LABELS[100] : (MILESTONE_LABELS[milestone] ?? ''),
  );
  el.dataset.celebrating = String(milestone);
  setTimeout(() => {
    if (el.dataset.celebrating === String(milestone)) delete el.dataset.celebrating;
  }, BURST_MS);
  const rect = anchor?.getBoundingClientRect();
  const x = rect && rect.width ? rect.left + rect.width * Math.min(1, milestone / 100) : innerWidth / 2;
  const y = rect && rect.width ? rect.top + rect.height / 2 : innerHeight * 0.3;
  spawnBurst(moments.burst, x, y, done ? 1.3 : 1);
  playCue(done ? 'complete' : 'milestone', {themePack: moments.sound});
  triggerThemeFx('milestone');
  return true;
}

/** Announces a level-up or achievement in the theme's style (queued after any visible toast). */
export function announceMoment(eyebrow: string, title: string, {burst = true, cue = 'reward' as SoundCue} = {}) {
  if (!state.motivation || typeof document === 'undefined') return;
  const wait = Math.max(0, toastFreeAt - Date.now());
  toast(eyebrow, title, {queue: true});
  setTimeout(() => {
    const moments = momentsFor(root().dataset.skin);
    if (burst) spawnBurst(moments.burst, innerWidth / 2, innerHeight - 60, 0.8);
    playCue(cue, {themePack: moments.sound});
  }, wait);
}

/** The active theme's sound pack: the one bridge from themes to the audio layer. */
export function themeSoundPack() {
  return momentsFor(typeof document === 'undefined' ? undefined : root().dataset.skin).sound;
}

/** Plays a cue in the active theme's pack (or the learner's chosen pack). */
export function playThemeSound(cue: SoundCue) {
  playCue(cue, {themePack: themeSoundPack()});
}

function onPress(event: PointerEvent) {
  if (event.button !== 0) return;
  const target = (event.target as Element | null)?.closest?.<HTMLElement>(PRESSABLE);
  if (!target || target.matches(':disabled, [aria-disabled="true"]')) return;
  const moments = momentsFor(root().dataset.skin);
  playCue('click', {themePack: moments.sound});
  if (!particlesAllowed()) return;
  const {press} = moments;
  if (press === 'glitch' || press === 'shimmer') {
    target.classList.remove('fx-' + press);
    void target.offsetWidth;
    target.classList.add('fx-' + press);
    setTimeout(() => target.classList.remove('fx-' + press), 520);
    return;
  }
  const small: Partial<Record<typeof press, BurstStyle>> = {
    ripple: {shape: 'ring', motion: 'expand', count: 1, spread: 40, colors: moments.burst.colors},
    pulse: {shape: 'ring', motion: 'expand', count: 1, spread: 54, colors: moments.burst.colors},
    spark: {shape: 'dot', motion: 'radial', count: 6, spread: 26, colors: moments.burst.colors},
  };
  const style = small[press];
  if (style) spawnBurst(style, event.clientX, event.clientY);
}

function syncPress() {
  const el = root();
  if (el.dataset.skin) el.dataset.press = momentsFor(el.dataset.skin).press;
  else delete el.dataset.press;
}

/** Wires click feedback and sound settings for a page. Call once per surface. */
export function useThemeMoments(prefs: {motivation: boolean; sound: SoundSettings}) {
  useEffect(() => {
    state.motivation = prefs.motivation;
    configureAudio(prefs.sound);
  }, [prefs.motivation, prefs.sound]);

  useEffect(() => {
    syncPress();
    const observer = new MutationObserver(syncPress);
    observer.observe(root(), {attributes: true, attributeFilter: ['data-skin']});
    document.addEventListener('pointerdown', onPress, {capture: true, passive: true});
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', onPress, {capture: true});
    };
  }, []);
}
