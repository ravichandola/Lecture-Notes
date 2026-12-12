import type {SkinId} from './theme-skins.ts';

export const SEASONAL_CALENDAR: readonly {skin: SkinId; spirit: string}[] = [
  {skin: 'dualsense-pulse', spirit: 'New Year Sprint'},
  {skin: 'midnight-lofi', spirit: 'Calm Late-Night Study'},
  {skin: 'matcha-sanctuary', spirit: 'Spring Focus Bloom'},
  {skin: 'web-verse', spirit: 'Build Momentum'},
  {skin: 'galactic-saber', spirit: 'May the Force guide your focus'},
  {skin: 'vice-horizon', spirit: 'Summer Study Sessions'},
  {skin: 'neon-edgerunner', spirit: 'Electric Summer Focus'},
  {skin: 'scholar-ascent', spirit: 'Exam / Quest Prep'},
  {skin: 'wizarding-hall', spirit: 'Back to Semester'},
  {skin: 'gotham-noir', spirit: 'Night Owl Study Sessions'},
  {skin: 'winterfell-frost', spirit: 'Winter Is Coming · Deep Focus'},
  {skin: 'cosmic-desk', spirit: 'Year-End Mastery'},
];
export function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
export function seasonalTheme(date = new Date(), skippedMonth: string | null = null) {
  const offset = skippedMonth === monthKey(date) ? 1 : 0;
  return SEASONAL_CALENDAR[(date.getMonth() + offset) % 12];
}
export interface SeasonalSelection {
  skin: SkinId | null;
  seasonal: boolean;
  seasonalPinned: boolean;
  seasonalSkip: string | null;
  classic?: boolean;
}
export function resolveSkin(prefs: SeasonalSelection, date = new Date()): SkinId | null {
  if (!prefs.seasonal || (prefs.seasonalPinned && prefs.skin)) return prefs.skin;
  return seasonalTheme(date, prefs.seasonalSkip).skin;
}

/** A theme a company workspace's admin assigned. Locked means the member cannot change it. */
export interface ThemeAssignment {
  skin: SkinId;
  locked: boolean;
}
/**
 * The skin the user explicitly chose in Theme Studio, or null. A manual choice is a stored skin that
 * seasonal auto does not override: Apply (skin set, seasonal off) or Pin (skin set, seasonal pinned).
 * A Classic appearance is also the user's own choice; `prefs.classic` records it.
 */
export function manualSkin(prefs: SeasonalSelection): SkinId | null {
  return prefs.skin && (!prefs.seasonal || prefs.seasonalPinned) ? prefs.skin : null;
}
/**
 * The active skin. Precedence: locked assignment > manual choice (a skin or a Classic appearance) > unlocked assignment > seasonal auto.
 * Used by the early bootstrap and the React pipeline alike, so the two never disagree.
 */
export function resolveActiveSkin(prefs: SeasonalSelection, assignment: ThemeAssignment | null = null, date = new Date()): SkinId | null {
  if (assignment?.locked) return assignment.skin;
  const manual = manualSkin(prefs);
  if (manual) return manual;
  if (prefs.classic) return null;
  if (assignment) return assignment.skin;
  return resolveSkin(prefs, date);
}
