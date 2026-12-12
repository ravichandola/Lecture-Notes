// The theme a company workspace's admin assigned, as last answered by the account service.
// Kept free of side effects so the early theme bootstrap can import the keys without the workspace module.
import catalog from '../../../../shared/theme-catalog.json' with { type: 'json' };

/** chrome.storage.local entry: the last assignment, tagged with the workspace it belongs to. */
export const THEME_ASSIGNMENT_KEY = 'notestreamThemeAssignment';
/** Synchronous localStorage copy of the same entry, read by theme-init before first paint. */
export const THEME_ASSIGNMENT_MIRROR_KEY = 'notestream-theme-assignment';

export type CachedThemeAssignment = { workspaceId: string; skin: string; locked: boolean };

const knownSkins = new Set(catalog.map(row => row.id));

/** Shapes a server answer ({skin, locked} or null) into a cache entry for `workspaceId`; unknown skins give null. */
export function themeAssignmentEntry(workspaceId: string, answer: unknown): CachedThemeAssignment | null {
  if (!answer || typeof answer !== 'object') return null;
  const { skin, locked } = answer as { skin?: unknown; locked?: unknown };
  if (typeof skin !== 'string' || !knownSkins.has(skin)) return null;
  return { workspaceId, skin, locked: locked === true };
}

/** The cached entry, only while it belongs to the given company workspace. Anything else (sign-out, personal, switch) clears it. */
export function cachedAssignmentFor(cached: unknown, workspace: { id: string; kind: string } | undefined): CachedThemeAssignment | null {
  if (!workspace || workspace.kind !== 'company' || !cached || typeof cached !== 'object') return null;
  const entry = cached as CachedThemeAssignment;
  return entry.workspaceId === workspace.id ? themeAssignmentEntry(workspace.id, entry) : null;
}
