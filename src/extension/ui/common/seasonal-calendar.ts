import {FRANCHISE_THEMES, getThemeSkin} from './theme-skins.ts';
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
  {skin: 'gotham-noir', spirit: 'Night Owl Study Sessions', fallback: {skin: 'cursed-indigo', spirit: 'Night Owl Study Sessions'}},
  {skin: 'winterfell-frost', spirit: 'Winter Watch · Deep Focus'},
  {skin: 'cosmic-desk', spirit: 'Year-End Mastery'},
];
export function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
export function seasonalTheme(date = new Date(), skippedMonth: string | null = null, franchise = FRANCHISE_THEMES): SeasonalMonth {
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
export function resolveSkin(prefs: SeasonalSelection, date = new Date(), franchise = FRANCHISE_THEMES): SkinId | null {
  // A stored skin this build hides is ignored, not erased: a build that offers it restores the choice.
  const stored = getThemeSkin(prefs.skin, franchise)?.id ?? null;
  if (!prefs.seasonal || (prefs.seasonalPinned && stored)) return stored;
  return seasonalTheme(date, prefs.seasonalSkip, franchise).skin;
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
export function manualSkin(prefs: SeasonalSelection, franchise = FRANCHISE_THEMES): SkinId | null {
  return !prefs.seasonal || prefs.seasonalPinned ? getThemeSkin(prefs.skin, franchise)?.id ?? null : null;
}
/**
 * The active skin. Precedence: locked assignment > manual choice (a skin or a Classic appearance) > unlocked assignment > seasonal auto.
 * Used by the early bootstrap and the React pipeline alike, so the two never disagree.
 */
export function resolveActiveSkin(prefs: SeasonalSelection, assignment: ThemeAssignment | null = null, date = new Date(), franchise = FRANCHISE_THEMES): SkinId | null {
  const assigned = assignment && getThemeSkin(assignment.skin, franchise) ? assignment : null;
  if (assigned?.locked) return assigned.skin;
  const manual = manualSkin(prefs, franchise);
  if (manual) return manual;
  if (prefs.classic) return null;
  if (assigned) return assigned.skin;
  return resolveSkin(prefs, date, franchise);
}
