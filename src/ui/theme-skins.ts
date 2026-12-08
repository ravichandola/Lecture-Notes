/** Curated palette data shared by the early bootstrap, Tailwind UI and previews. */
export const THEME_CATEGORIES = ['Focus & Motivation', 'Cinema & Fandom', 'Anime', 'PS5 & Gaming', 'Music & Audiophile'] as const;
export type ThemeCategory = typeof THEME_CATEGORIES[number];
const packs = [
  ['scholar-ascent', 'Scholar Ascent', 0, 'Deep emerald · warm gold', '#081c18', '#102b24', '#f4d578', '#6ee7b7'],
  ['sunrise-sprint', 'Sunrise Sprint', 0, 'Amber Pomodoro energy', '#24160b', '#342214', '#ffca80', '#fda4af'],
  ['cosmic-desk', 'Cosmic Desk', 0, 'Midnight starlight focus', '#101329', '#1c2340', '#c4b5fd', '#93c5fd'],
  ['gotham-noir', 'Gotham Noir', 1, 'Batman · night watch', '#11151b', '#202730', '#fde68a', '#94a3b8'],
  ['web-verse', 'Web-Verse', 1, 'Spider-Man · build momentum', '#151629', '#26213a', '#fda4af', '#93c5fd'],
  ['wizarding-hall', 'Wizarding Hall', 1, 'Harry Potter · candlelit study', '#211513', '#332321', '#fcd38c', '#fca5a5'],
  ['galactic-saber', 'Galactic Saber', 1, 'Star Wars · focus awakens', '#0b1822', '#172a37', '#67e8f9', '#86efac'],
  ['winterfell-frost', 'Winterfell Frost', 1, 'Jon Snow · winter focus', '#111d29', '#203140', '#bae6fd', '#cbd5e1'],
  ['neon-edgerunner', 'Neon Edgerunner', 2, 'Cyberpunk · electric nights', '#191329', '#2b203b', '#f0abfc', '#fef08a'],
  ['nichirin-ember', 'Nichirin Ember', 2, 'Demon Slayer · steady flame', '#241311', '#38221c', '#fdba74', '#fca5a5'],
  ['cursed-indigo', 'Cursed Indigo', 2, 'Jujutsu · quiet intensity', '#14152b', '#252640', '#a5b4fc', '#e9d5ff'],
  ['matcha-sanctuary', 'Matcha Sanctuary', 2, 'Ghibli cozy · forest calm', '#142018', '#24352a', '#bef264', '#fde68a'],
  ['dualsense-pulse', 'DualSense Pulse', 3, 'PS5 · console glow', '#101a2c', '#1e2c43', '#93c5fd', '#e2e8f0'],
  ['erdtree-gold', 'Erdtree Gold', 3, 'Elden Ring · quest for knowledge', '#1c1d12', '#2e3020', '#fde68a', '#bef264'],
  ['leviathan-frost', 'Leviathan Frost', 3, 'God of War · icy resolve', '#101f26', '#1d313b', '#a5f3fc', '#93c5fd'],
  ['vice-horizon', 'Vice Horizon', 3, 'GTA · neon sunset', '#22132a', '#35213e', '#f9a8d4', '#67e8f9'],
  ['sunset-heist', 'Sunset Heist', 3, 'GTA 6 · Vice City nights', '#1d0f22', '#2e1a33', '#ffb38a', '#7dd3fc'],
  ['dark-prism', 'Dark Prism', 4, 'Pink Floyd · spectrum drift', '#171723', '#282836', '#d8b4fe', '#6ee7b7'],
  ['heavy-chrome', 'Heavy Chrome', 4, 'Metallica · brushed metal', '#18191b', '#2b2d31', '#e2e8f0', '#fca5a5'],
  ['midnight-lofi', 'Midnight Lo-Fi', 4, 'Rainy nights · mellow notes', '#19182a', '#2a2740', '#c4b5fd', '#f9a8d4'],
] as const;
export type SkinId = typeof packs[number][0];
export const THEME_SKINS = packs.map(([id, name, category, description, canvas, surface, accent, secondary]) => ({
  id, name, category: THEME_CATEGORIES[category], description, canvas, surface, accent, secondary,
  ink: '#f8fafc', muted: '#cbd5e1',
}));
export type ThemeSkin = typeof THEME_SKINS[number];
export function getThemeSkin(id: unknown) { return THEME_SKINS.find(skin => skin.id === id); }

/** Static, motion-free identity per theme: progress-bar style and reading-surface texture. Applied before first paint. */
export const SCRUBBER_SKINS = ['steel', 'thread', 'gold', 'blade', 'frost', 'neon', 'ember', 'ink', 'leaf', 'pulse', 'spectrum', 'eq', 'lofi', 'sunrise', 'starlight'] as const;
export type ScrubberSkin = typeof SCRUBBER_SKINS[number];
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
    '--canvas': skin.canvas, '--surface': skin.surface, '--surface-raised': skin.surface,
    '--surface-subtle': skin.canvas, '--header-bg': skin.surface,
    '--ink': skin.ink, '--body': '#e2e8f0', '--muted': `color-mix(in srgb, ${skin.muted} 88%, ${skin.ink})`,
    '--purple': skin.accent, '--purple-hover': skin.secondary,
    '--line': `color-mix(in srgb, ${skin.accent} 25%, ${skin.surface})`,
    '--line-strong': `color-mix(in srgb, ${skin.accent} 55%, ${skin.surface})`,
    '--lavender': skin.canvas, '--tab-track': skin.canvas,
    '--highlight-bg': skin.canvas, '--code-inline-bg': skin.canvas,
    '--code-inline-border': skin.secondary, '--code-inline-ink': skin.accent,
    '--code-bg': skin.canvas, '--code-bar': skin.surface, '--code-ink': skin.ink,
    '--term-bg': skin.canvas, '--term-border': skin.secondary,
    '--skin-accent': skin.accent, '--skin-secondary': skin.secondary,
    '--skin-on-accent': skin.canvas,
    '--skin-spectrum': skin.id === 'dark-prism'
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
  if (!skin) { delete root.dataset.skin; return; }
  root.dataset.skin = skin.id;
  const look = SKIN_APPEARANCE[skin.id];
  root.dataset.scrubber = look.scrubber;
  if (look.texture) root.dataset.texture = look.texture;
  // Keep existing dark-mode component treatments while changing their semantic tokens.
  root.dataset.theme = 'dark';
  for (const [name, value] of Object.entries(skinTokens(skin))) root.style.setProperty(name, value);
}
