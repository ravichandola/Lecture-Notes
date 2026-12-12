import {FRANCHISE_THEMES, getThemeSkin, themeSkinsFor} from './theme-skins.ts';
import type {SkinId} from './theme-skins.ts';

type SeasonalMonth = {skin: SkinId; spirit: string};
/** `fallback` stands in for a franchise skin in builds that hide them. */
export const SEASONAL_CALENDAR: readonly (SeasonalMonth & {fallback?: SeasonalMonth})[] = [
  {skin: 'dualsense-pulse', spirit: 'New Year Sprint'},
  {skin: 'midnight-lofi', spirit: 'Calm Late-Night Study'},
  {skin: 'matcha-sanctuary', spirit: 'Spring Focus Bloom'},
  {skin: 'web-verse', spirit: 'Build Momentum', fallback: {skin: 'sunrise-sprint', spirit: 'Build Momentum'}},
  {skin: 'galactic-saber', spirit: 'Chart a Steady Course'},
  {skin: 'vice-horizon', spirit: 'Summer Study Sessions'},
  {skin: 'neon-edgerunner', spirit: 'Electric Summer Focus'},
  {skin: 'scholar-ascent', spirit: 'Exam / Quest Prep'},
  {skin: 'wizarding-hall', spirit: 'Back to Semester'},
  {
    skin: 'gotham-noir',
    spirit: 'Night Owl Study Sessions',
    fallback: {skin: 'cursed-indigo', spirit: 'Night Owl Study Sessions'},
  },
  {skin: 'winterfell-frost', spirit: 'Winter Watch · Deep Focus'},
  {skin: 'cosmic-desk', spirit: 'Year-End Mastery'},
];
export function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
export function seasonalTheme(
  date = new Date(),
  skippedMonth: string | null = null,
  franchise = FRANCHISE_THEMES,
): SeasonalMonth {
  const offset = skippedMonth === monthKey(date) ? 1 : 0;
  const month = SEASONAL_CALENDAR[(date.getMonth() + offset) % 12];
  return month.fallback && !getThemeSkin(month.skin, franchise) ? month.fallback : month;
}
export interface SeasonalSelection {
  skin: SkinId | null;
  seasonal: boolean;
  seasonalPinned: boolean;
  seasonalSkip: string | null;
  classic?: boolean;
}
/** Theme ids the user has not bought. Those are never applied. */
export type LockedThemes = readonly string[];
/** The skin if this build offers it and it is not locked, else null. */
export function usableSkin(id: unknown, locked: LockedThemes = [], franchise = FRANCHISE_THEMES): SkinId | null {
  const skin = getThemeSkin(id, franchise)?.id;
  return skin && !locked.includes(skin) ? skin : null;
}
/** This month's skin; if locked, the next unlocked month's, then any unlocked skin. */
function unlockedSeasonalSkin(
  date: Date,
  skippedMonth: string | null,
  franchise: boolean,
  locked: LockedThemes,
): SkinId | null {
  const month = seasonalTheme(date, skippedMonth, franchise).skin;
  const start = date.getMonth() + (skippedMonth === monthKey(date) ? 1 : 0);
  const later = SEASONAL_CALENDAR.map(
    (_, step) => seasonalTheme(new Date(date.getFullYear(), (start + step) % 12, 1), null, franchise).skin,
  );
  return [month, ...later, ...themeSkinsFor({franchise}).map(skin => skin.id)].find(id => !locked.includes(id)) ?? null;
}
export function resolveSkin(
  prefs: SeasonalSelection,
  date = new Date(),
  franchise = FRANCHISE_THEMES,
  locked: LockedThemes = [],
): SkinId | null {
  // A stored skin this build hides or the user has not bought is ignored, not erased, so the choice can come back.
  const stored = usableSkin(prefs.skin, locked, franchise);
  if (!prefs.seasonal || (prefs.seasonalPinned && stored)) return stored;
  return unlockedSeasonalSkin(date, prefs.seasonalSkip, franchise, locked);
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
export function manualSkin(
  prefs: SeasonalSelection,
  franchise = FRANCHISE_THEMES,
  locked: LockedThemes = [],
): SkinId | null {
  return !prefs.seasonal || prefs.seasonalPinned ? usableSkin(prefs.skin, locked, franchise) : null;
}
/**
 * The active skin. Precedence: locked assignment > manual choice (a skin or a Classic appearance) > unlocked assignment > seasonal auto.
 * A theme in `locked` (not bought) is skipped at every step.
 * Used by the early bootstrap and the React pipeline alike, so the two never disagree.
 */
export function resolveActiveSkin(
  prefs: SeasonalSelection,
  assignment: ThemeAssignment | null = null,
  date = new Date(),
  franchise = FRANCHISE_THEMES,
  locked: LockedThemes = [],
): SkinId | null {
  const assigned = assignment && usableSkin(assignment.skin, locked, franchise) ? assignment : null;
  if (assigned?.locked) return assigned.skin;
  const manual = manualSkin(prefs, franchise, locked);
  if (manual) return manual;
  if (prefs.classic) return null;
  if (assigned) return assigned.skin;
  return resolveSkin(prefs, date, franchise, locked);
}
