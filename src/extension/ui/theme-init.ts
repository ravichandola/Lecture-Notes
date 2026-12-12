import {
  normalizePrefs,
  readAssignmentMirror,
  readLocksMirror,
  resolveReadingAppearance,
  resolveTheme,
} from './common/reading-prefs.ts';

const root = document.documentElement;
try {
  const saved = localStorage.getItem('lecture-notes-comfort');
  const prefs = normalizePrefs(saved ? JSON.parse(saved) : null);
  root.dataset.theme = resolveTheme(prefs.theme, prefs.autoMethod);
  // The admin-assigned theme and the locked themes come from the copies the workspace module keeps for first paint.
  resolveReadingAppearance(prefs, root, readAssignmentMirror(), readLocksMirror());
} catch {
  root.dataset.theme = 'light';
}
