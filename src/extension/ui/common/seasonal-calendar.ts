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
}
export function resolveSkin(prefs: SeasonalSelection, date = new Date()): SkinId | null {
  if (!prefs.seasonal || (prefs.seasonalPinned && prefs.skin)) return prefs.skin;
  return seasonalTheme(date, prefs.seasonalSkip).skin;
}
