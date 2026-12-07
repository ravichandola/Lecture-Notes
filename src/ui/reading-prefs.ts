import {resolveSkin} from './seasonal-calendar.ts';
import {applySkin, getThemeSkin} from './theme-skins.ts';
import type {SkinId} from './theme-skins.ts';
import {asRecord} from '../domain/validation.ts';

export type Theme = 'auto' | 'light' | 'sepia' | 'dark';
export type AutoMethod = 'time' | 'system';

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
}

export const THEME_OPTIONS: readonly Theme[] = ['auto', 'light', 'sepia', 'dark'];
export const AUTO_METHODS: readonly AutoMethod[] = ['time', 'system'];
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
});

export function normalizePrefs(value: unknown): ReadingPrefs {
  const raw = asRecord(value);
  if (!raw) return {...DEFAULT_READING_PREFS};
  const theme = THEME_OPTIONS.find(theme => theme === raw.theme) ?? DEFAULT_READING_PREFS.theme;
  const autoMethod = AUTO_METHODS.find(method => method === raw.autoMethod) ?? DEFAULT_READING_PREFS.autoMethod;
  const fontSize = FONT_SIZES.includes(Number(raw.fontSize)) ? Number(raw.fontSize) : DEFAULT_READING_PREFS.fontSize;
  const lineHeight = LINE_HEIGHTS.includes(Number(raw.lineHeight)) ? Number(raw.lineHeight) : DEFAULT_READING_PREFS.lineHeight;
  const reduceMotion = Boolean(raw.reduceMotion);
  return {skin: getThemeSkin(raw.skin)?.id ?? null, theme, autoMethod, fontSize, lineHeight, reduceMotion,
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
  applySkin(root, resolveSkin(prefs));
  root.style.setProperty('--reader-font-size', prefs.fontSize + 'px');
  root.style.setProperty('--reader-line-height', String(prefs.lineHeight));
  const reduced = prefs.reduceMotion || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) root.dataset.reducedMotion = 'true';
  else delete root.dataset.reducedMotion;
}
