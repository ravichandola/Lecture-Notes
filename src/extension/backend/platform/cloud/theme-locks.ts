// The themes the current user may not use, as last answered by the account service.
// Kept free of side effects so the early theme bootstrap can import the keys without the workspace module.
import catalog from '../../../../shared/theme-catalog.json' with { type: 'json' };

/** chrome.storage.local entry: the lock list in force, tagged with who it was answered for. */
export const THEME_LOCKS_KEY = 'notestreamThemeLocks';
/** Synchronous localStorage copy of the same entry, read by theme-init before first paint. */
export const THEME_LOCKS_MIRROR_KEY = 'notestream-theme-locks';
/** chrome.storage.local entry: the themes free for signed-out users, kept across sign-ins. */
export const FREE_THEMES_KEY = 'notestreamFreeThemes';

/** `workspaceId` is null for the signed-out answer. */
export type CachedThemeLocks = { workspaceId: string | null; locked: string[] };

// Only non-franchise themes are sold, so nothing else can be locked.
const sellable = catalog.filter(row => !row.franchise).map(row => row.id);
const sellableOnly = (ids: unknown[]) => sellable.filter(id => ids.includes(id));

/** Signed out: every sellable theme missing from the free list is locked. No list, no answer: null. */
export function freeThemeLocks(free: unknown): CachedThemeLocks | null {
  return Array.isArray(free) ? { workspaceId: null, locked: sellable.filter(id => !free.includes(id)) } : null;
}

/** Shapes a server answer ({themes, locked}) into a cache entry for `workspaceId`; anything else gives null. */
export function workspaceThemeLocks(workspaceId: string, answer: unknown): CachedThemeLocks | null {
  const locked = (answer as { locked?: unknown } | null | undefined)?.locked;
  return Array.isArray(locked) ? { workspaceId, locked: sellableOnly(locked) } : null;
}

/** The cached entry, only while it belongs to the given workspace. */
export function cachedLocksFor(cached: unknown, workspace: { id: string } | undefined): CachedThemeLocks | null {
  const entry = cached as CachedThemeLocks | null | undefined;
  return workspace && entry?.workspaceId === workspace.id ? workspaceThemeLocks(workspace.id, entry) : null;
}

/** The locked ids in a cache entry; no entry or a malformed one locks nothing. */
export function lockedThemesIn(entry: unknown): string[] {
  const locked = (entry as { locked?: unknown } | null | undefined)?.locked;
  return Array.isArray(locked) ? sellableOnly(locked) : [];
}
