import {resolveActiveSkin} from './seasonal-calendar.ts';
import type {ThemeAssignment} from './seasonal-calendar.ts';
import {THEME_ASSIGNMENT_MIRROR_KEY} from '../../backend/platform/cloud/theme-assignment.ts';
import {THEME_LOCKS_MIRROR_KEY, lockedThemesIn} from '../../backend/platform/cloud/theme-locks.ts';
import {THEME_SKINS, applySkin, getThemeSkin} from './theme-skins.ts';
import type {SkinId} from './theme-skins.ts';
import {asRecord} from '../../backend/domain/validation.ts';
import {DEFAULT_SOUND_SETTINGS, normalizeSoundSettings} from '../audio/index.ts';
import type {SoundSettings} from '../audio/index.ts';

export type Theme = 'auto' | 'light' | 'sepia' | 'dark' | 'ember';
export type AutoMethod = 'time' | 'system';
export type EffectsMode = 'off' | 'low' | 'full';

export interface ReadingPrefs {
  skin: SkinId | null;
  seasonal: boolean;
  seasonalPinned: boolean;
  seasonalSkip: string | null;
  /** The user picked a Classic appearance. It outranks an unlocked workspace theme. */
  classic: boolean;
  theme: Theme;
  autoMethod: AutoMethod;
  fontSize: number;
  lineHeight: number;
  reduceMotion: boolean;
  effects: EffectsMode;
  /** Motivational extras: milestone celebrations now, XP and streaks later. */
  motivation: boolean;
  /** Theme sounds; owned by the audio layer (src/extension/ui/audio), stored here with the other prefs. */
  sound: SoundSettings;
}

export const THEME_OPTIONS: readonly Theme[] = ['auto', 'light', 'sepia', 'dark', 'ember'];
export const AUTO_METHODS: readonly AutoMethod[] = ['time', 'system'];
export const EFFECTS_MODES: readonly EffectsMode[] = ['off', 'low', 'full'];
export const FONT_SIZES = [14, 15, 16, 18, 20];
export const LINE_HEIGHTS = [1.5, 1.7, 1.9];

export const DEFAULT_READING_PREFS = Object.freeze<ReadingPrefs>({
  skin: null,
  seasonal: false,
  seasonalPinned: false,
  seasonalSkip: null,
  classic: false,
  theme: 'auto',
  autoMethod: 'time',
  fontSize: 16,
  lineHeight: 1.7,
  reduceMotion: false,
  effects: 'low',
  motivation: true,
  sound: DEFAULT_SOUND_SETTINGS,
});

export function normalizePrefs(value: unknown): ReadingPrefs {
  const raw = asRecord(value);
  if (!raw) return {...DEFAULT_READING_PREFS};
  const theme = THEME_OPTIONS.find(theme => theme === raw.theme) ?? DEFAULT_READING_PREFS.theme;
  const autoMethod = AUTO_METHODS.find(method => method === raw.autoMethod) ?? DEFAULT_READING_PREFS.autoMethod;
  const fontSize = FONT_SIZES.includes(Number(raw.fontSize)) ? Number(raw.fontSize) : DEFAULT_READING_PREFS.fontSize;
  const lineHeight = LINE_HEIGHTS.includes(Number(raw.lineHeight))
    ? Number(raw.lineHeight)
    : DEFAULT_READING_PREFS.lineHeight;
  const reduceMotion = Boolean(raw.reduceMotion);
  const effects = EFFECTS_MODES.find(mode => mode === raw.effects) ?? DEFAULT_READING_PREFS.effects;
  const motivation = raw.motivation !== false;
  // Older versions stored flat `sounds` / `soundVolume`; the audio layer migrates them.
  const sound = normalizeSoundSettings(raw.sound, {sounds: raw.sounds, soundVolume: raw.soundVolume});
  // Any catalog skin is kept, even one this build hides; resolving the active skin ignores those.
  const skin = THEME_SKINS.find(item => item.id === raw.skin)?.id ?? null;
  return {
    skin,
    theme,
    autoMethod,
    fontSize,
    lineHeight,
    reduceMotion,
    effects,
    motivation,
    sound,
    // Applying a skin or turning seasonal auto on ends the Classic choice.
    classic: raw.classic === true && !skin && raw.seasonal !== true,
    seasonal: raw.seasonal === true,
    seasonalPinned: raw.seasonalPinned === true,
    seasonalSkip:
      typeof raw.seasonalSkip === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.seasonalSkip)
        ? raw.seasonalSkip
        : null,
  };
}

/** Validates a cached workspace assignment ({skin, locked}); unknown skins are ignored. */
export function parseThemeAssignment(value: unknown): ThemeAssignment | null {
  const raw = asRecord(value);
  const skin = getThemeSkin(raw?.skin)?.id;
  return skin ? {skin, locked: raw?.locked === true} : null;
}

/** The workspace assignment from the synchronous localStorage copy, for use before first paint. */
export function readAssignmentMirror(): ThemeAssignment | null {
  try {
    const raw = globalThis.localStorage?.getItem(THEME_ASSIGNMENT_MIRROR_KEY);
    return parseThemeAssignment(raw ? JSON.parse(raw) : null);
  } catch {
    return null;
  }
}

/** Locked (not bought) themes from the synchronous localStorage copy. */
export function readLocksMirror(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(THEME_LOCKS_MIRROR_KEY);
    return lockedThemesIn(raw ? JSON.parse(raw) : null);
  } catch {
    return [];
  }
}

export function resolveTheme(theme: Theme, autoMethod: AutoMethod = 'time', date = new Date()) {
  if (theme === 'light' || theme === 'sepia' || theme === 'dark' || theme === 'ember') return theme;
  if (autoMethod === 'system') {
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const hour = date.getHours();
  if (hour >= 7 && hour < 17) return 'light';
  if (hour >= 17 && hour < 20) return 'sepia';
  return 'dark';
}

export function resolveReadingAppearance(
  prefs: ReadingPrefs,
  root: HTMLElement,
  assignment: ThemeAssignment | null = null,
  locked: readonly string[] = [],
): void {
  const skin = resolveActiveSkin(prefs, assignment, undefined, undefined, locked);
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
