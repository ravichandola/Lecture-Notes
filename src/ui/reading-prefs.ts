import {resolveSkin} from './seasonal-calendar.ts';
import {applySkin, getThemeSkin} from './theme-skins.ts';
import type {SkinId} from './theme-skins.ts';
import {asRecord} from '../domain/validation.ts';
import {DEFAULT_SOUND_EVENTS, SOUND_EVENTS, SOUND_PACK_IDS} from './fx/sound.ts';
import type {SoundEventSettings} from './fx/sound.ts';
import type {SoundPack} from './fx/moments-config.ts';

export type Theme = 'auto' | 'light' | 'sepia' | 'dark';
export type AutoMethod = 'time' | 'system';
export type EffectsMode = 'off' | 'low' | 'full';

export interface ReadingPrefs {
  skin: SkinId | null;
  seasonal: boolean;
  seasonalPinned: boolean;
  seasonalSkip: string | null;
  theme: Theme;
  autoMethod: AutoMethod;
  fontSize: number;
  lineHeight: number;
  reduceMotion: boolean;
  effects: EffectsMode;
  /** Motivational extras: milestone celebrations now, XP and streaks later. */
  motivation: boolean;
  /** Synthesized theme sounds; off by default. */
  sounds: boolean;
  /** Master volume, 0–1 in steps of 0.05. */
  soundVolume: number;
  /** 'theme' follows the active theme's pack; otherwise one pack everywhere. */
  soundPack: SoundPack | 'theme';
  /** Per-event switch and volume. */
  soundEvents: SoundEventSettings;
}

export const THEME_OPTIONS: readonly Theme[] = ['auto', 'light', 'sepia', 'dark'];
export const AUTO_METHODS: readonly AutoMethod[] = ['time', 'system'];
export const EFFECTS_MODES: readonly EffectsMode[] = ['off', 'low', 'full'];
export const FONT_SIZES = [14, 15, 16, 18, 20];
export const LINE_HEIGHTS = [1.5, 1.7, 1.9];

export const DEFAULT_READING_PREFS = Object.freeze<ReadingPrefs>({
  skin: null,
  seasonal: false,
  seasonalPinned: false,
  seasonalSkip: null,
  theme: 'auto',
  autoMethod: 'time',
  fontSize: 16,
  lineHeight: 1.7,
  reduceMotion: false,
  effects: 'low',
  motivation: true,
  sounds: false,
  soundVolume: 0.6,
  soundPack: 'theme',
  soundEvents: DEFAULT_SOUND_EVENTS,
});

/** A 0–1 volume rounded to 5% steps, or the fallback for anything else. */
function volumeOr(value: unknown, fallback: number) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 20) / 20 : fallback;
}

export function normalizePrefs(value: unknown): ReadingPrefs {
  const raw = asRecord(value);
  if (!raw) return {...DEFAULT_READING_PREFS};
  const theme = THEME_OPTIONS.find(theme => theme === raw.theme) ?? DEFAULT_READING_PREFS.theme;
  const autoMethod = AUTO_METHODS.find(method => method === raw.autoMethod) ?? DEFAULT_READING_PREFS.autoMethod;
  const fontSize = FONT_SIZES.includes(Number(raw.fontSize)) ? Number(raw.fontSize) : DEFAULT_READING_PREFS.fontSize;
  const lineHeight = LINE_HEIGHTS.includes(Number(raw.lineHeight)) ? Number(raw.lineHeight) : DEFAULT_READING_PREFS.lineHeight;
  const reduceMotion = Boolean(raw.reduceMotion);
  const effects = EFFECTS_MODES.find(mode => mode === raw.effects) ?? DEFAULT_READING_PREFS.effects;
  const motivation = raw.motivation !== false;
  const sounds = raw.sounds === true;
  const soundVolume = volumeOr(raw.soundVolume, DEFAULT_READING_PREFS.soundVolume);
  const soundPack = SOUND_PACK_IDS.find(pack => pack === raw.soundPack) ?? 'theme';
  const rawEvents = asRecord(raw.soundEvents);
  const soundEvents = Object.fromEntries(SOUND_EVENTS.map(event => {
    const value = asRecord(rawEvents?.[event]);
    const fallback = DEFAULT_SOUND_EVENTS[event];
    return [event, {on: typeof value?.on === 'boolean' ? value.on : fallback.on, volume: volumeOr(value?.volume, fallback.volume)}];
  })) as SoundEventSettings;
  return {skin: getThemeSkin(raw.skin)?.id ?? null, theme, autoMethod, fontSize, lineHeight, reduceMotion, effects, motivation, sounds, soundVolume,
    soundPack, soundEvents,
    seasonal: raw.seasonal === true, seasonalPinned: raw.seasonalPinned === true,
    seasonalSkip: typeof raw.seasonalSkip === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.seasonalSkip) ? raw.seasonalSkip : null,
  };
}

export function resolveTheme(theme: Theme, autoMethod: AutoMethod = 'time', date = new Date()) {
  if (theme === 'light' || theme === 'sepia' || theme === 'dark') return theme;
  if (autoMethod === 'system') {
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const hour = date.getHours();
  if (hour >= 7 && hour < 17) return 'light';
  if (hour >= 17 && hour < 20) return 'sepia';
  return 'dark';
}

export function resolveReadingAppearance(prefs: ReadingPrefs, root: HTMLElement): void {
  const skin = resolveSkin(prefs);
  applySkin(root, skin);
  root.style.setProperty('--reader-font-size', prefs.fontSize + 'px');
  root.style.setProperty('--reader-line-height', String(prefs.lineHeight));
  const reduced = prefs.reduceMotion || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) root.dataset.reducedMotion = 'true';
  else delete root.dataset.reducedMotion;
  // Theme scenes exist only for skins. Reduced motion swaps the animated scene for a still one.
  if (skin && prefs.effects !== 'off') root.dataset.fx = reduced ? 'static' : prefs.effects;
  else delete root.dataset.fx;
}
