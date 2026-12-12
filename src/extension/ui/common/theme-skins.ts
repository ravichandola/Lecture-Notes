/** Curated palette data shared by the early bootstrap, Tailwind UI and previews. */
import rawCatalog from '../../../shared/theme-catalog.json' with {type: 'json'};

export const THEME_CATEGORIES = [
  'Focus & Motivation',
  'Cinema & Fandom',
  'Anime',
  'Gaming',
  'Music & Audiophile',
] as const;
export type ThemeCategory = (typeof THEME_CATEGORIES)[number];
/** Shared skin catalog (src/shared/theme-catalog.json); the single source of truth for every skin list. */
type CatalogRow = {
  id: string;
  name: string;
  category: string;
  description: string;
  canvas: string;
  surface: string;
  accent: string;
  secondary: string;
  franchise: boolean;
};
const catalog: readonly CatalogRow[] = rawCatalog;
/** Literal ids in catalog order. Must match theme-catalog.json (checked by tests/unit/theme-catalog.test.js). */
export const SKIN_IDS = [
  'scholar-ascent',
  'sunrise-sprint',
  'cosmic-desk',
  'gotham-noir',
  'web-verse',
  'wizarding-hall',
  'galactic-saber',
  'winterfell-frost',
  'neon-edgerunner',
  'nichirin-ember',
  'cursed-indigo',
  'matcha-sanctuary',
  'dualsense-pulse',
  'erdtree-gold',
  'leviathan-frost',
  'vice-horizon',
  'sunset-heist',
  'dark-prism',
  'heavy-chrome',
  'midnight-lofi',
] as const;
export type SkinId = (typeof SKIN_IDS)[number];
export const THEME_SKINS = catalog.map(row => ({
  ...row,
  id: row.id as SkinId,
  category: row.category as ThemeCategory,
  ink: '#f8fafc',
  muted: '#cbd5e1',
}));
export type ThemeSkin = (typeof THEME_SKINS)[number];
/** Skins to offer. Franchise-themed skins are hidden when `franchise` is false; the default keeps all skins. */
export function themeSkinsFor({franchise = true}: {franchise?: boolean} = {}): ThemeSkin[] {
  return franchise ? THEME_SKINS : THEME_SKINS.filter(skin => !skin.franchise);
}
declare const __NOTESTREAM_FRANCHISE_THEMES__: boolean | undefined;
/** Build flag (scripts/build.mjs). Outside a build (unit tests) it is undefined and counts as off, like the default build. */
export const FRANCHISE_THEMES = typeof __NOTESTREAM_FRANCHISE_THEMES__ === 'boolean' && __NOTESTREAM_FRANCHISE_THEMES__;
/** The skins this build offers. THEME_SKINS stays the full catalog. */
export const OFFERED_SKINS = themeSkinsFor({franchise: FRANCHISE_THEMES});
/** An offered skin by id; a hidden or unknown id gives undefined. */
export function getThemeSkin(id: unknown, franchise = FRANCHISE_THEMES) {
  return themeSkinsFor({franchise}).find(skin => skin.id === id);
}

/** Static, motion-free identity per theme: progress-bar style and reading-surface texture. Applied before first paint. */
export const SCRUBBER_SKINS = [
  'steel',
  'thread',
  'gold',
  'blade',
  'frost',
  'neon',
  'ember',
  'ink',
  'leaf',
  'pulse',
  'spectrum',
  'eq',
  'lofi',
  'sunrise',
  'starlight',
] as const;
export type ScrubberSkin = (typeof SCRUBBER_SKINS)[number];
export type SurfaceTexture = 'parchment' | 'frost' | 'metal' | 'glass' | 'paper';
export const SKIN_APPEARANCE: Record<SkinId, {scrubber: ScrubberSkin; texture?: SurfaceTexture}> = {
  'scholar-ascent': {scrubber: 'gold', texture: 'paper'},
  'sunrise-sprint': {scrubber: 'sunrise'},
  'cosmic-desk': {scrubber: 'starlight'},
  'gotham-noir': {scrubber: 'steel', texture: 'metal'},
  'web-verse': {scrubber: 'thread'},
  'wizarding-hall': {scrubber: 'gold', texture: 'parchment'},
  'galactic-saber': {scrubber: 'blade'},
  'winterfell-frost': {scrubber: 'frost', texture: 'frost'},
  'neon-edgerunner': {scrubber: 'neon', texture: 'glass'},
  'nichirin-ember': {scrubber: 'ember'},
  'cursed-indigo': {scrubber: 'ink'},
  'matcha-sanctuary': {scrubber: 'leaf', texture: 'paper'},
  'dualsense-pulse': {scrubber: 'pulse', texture: 'glass'},
  'erdtree-gold': {scrubber: 'gold'},
  'leviathan-frost': {scrubber: 'frost', texture: 'frost'},
  'vice-horizon': {scrubber: 'neon'},
  'sunset-heist': {scrubber: 'sunrise', texture: 'glass'},
  'dark-prism': {scrubber: 'spectrum'},
  'heavy-chrome': {scrubber: 'eq', texture: 'metal'},
  'midnight-lofi': {scrubber: 'lofi'},
};

export function skinTokens(skin: ThemeSkin): Record<string, string> {
  return {
    '--canvas': skin.canvas,
    '--surface': skin.surface,
    '--surface-raised': skin.surface,
    '--surface-subtle': skin.canvas,
    '--header-bg': skin.surface,
    '--ink': skin.ink,
    '--body': '#e2e8f0',
    '--muted': `color-mix(in srgb, ${skin.muted} 88%, ${skin.ink})`,
    '--purple': skin.accent,
    '--purple-hover': skin.secondary,
    '--line': `color-mix(in srgb, ${skin.accent} 25%, ${skin.surface})`,
    '--line-strong': `color-mix(in srgb, ${skin.accent} 55%, ${skin.surface})`,
    '--lavender': skin.canvas,
    '--tab-track': skin.canvas,
    '--highlight-bg': skin.canvas,
    '--code-inline-bg': skin.canvas,
    '--code-inline-border': skin.secondary,
    '--code-inline-ink': skin.accent,
    '--code-bg': skin.canvas,
    '--code-bar': skin.surface,
    '--code-ink': skin.ink,
    '--term-bg': skin.canvas,
    '--term-border': skin.secondary,
    '--skin-accent': skin.accent,
    '--skin-secondary': skin.secondary,
    '--skin-on-accent': skin.canvas,
    '--skin-spectrum':
      skin.id === 'dark-prism'
        ? 'linear-gradient(90deg, #fca5a5, #fde68a, #86efac, #67e8f9, #c4b5fd)'
        : `linear-gradient(90deg, ${skin.accent}, ${skin.secondary})`,
  };
}
const tokenNames = Object.keys(skinTokens(THEME_SKINS[0]));
export function applySkin(root: HTMLElement, id: SkinId | null) {
  const skin = getThemeSkin(id);
  for (const name of tokenNames) root.style.removeProperty(name);
  delete root.dataset.scrubber;
  delete root.dataset.texture;
  if (!skin) {
    delete root.dataset.skin;
    return;
  }
  root.dataset.skin = skin.id;
  const look = SKIN_APPEARANCE[skin.id];
  root.dataset.scrubber = look.scrubber;
  if (look.texture) root.dataset.texture = look.texture;
  // Keep existing dark-mode component treatments while changing their semantic tokens.
  root.dataset.theme = 'dark';
  for (const [name, value] of Object.entries(skinTokens(skin))) root.style.setProperty(name, value);
}
