import {
  THEME_ASSIGNMENT_KEY,
  THEME_ASSIGNMENT_MIRROR_KEY,
  cachedAssignmentFor,
  themeAssignmentEntry,
} from './theme-assignment.ts';
import type {CachedThemeAssignment} from './theme-assignment.ts';
import {
  FREE_THEMES_KEY,
  THEME_LOCKS_KEY,
  THEME_LOCKS_MIRROR_KEY,
  cachedLocksFor,
  freeThemeLocks,
  workspaceThemeLocks,
} from './theme-locks.ts';
import type {CachedThemeLocks} from './theme-locks.ts';

declare const __NOTESTREAM_ACCOUNT_ORIGIN__: string;

export const accountOrigin = typeof __NOTESTREAM_ACCOUNT_ORIGIN__ === 'string' ? __NOTESTREAM_ACCOUNT_ORIGIN__ : '';
export type ProductFeature =
  | 'capture'
  | 'screenshots'
  | 'studio'
  | 'ask'
  | 'practice'
  | 'flashcards'
  | 'exams'
  | 'player'
  | 'hindi-audio'
  | 'exports'
  | 'export-packages';

// The account catalog decides the Free plan. This copy of its seed applies until the first answer arrives;
// tests/unit/feature-catalog.test.js keeps the two equal.
const FREE_FEATURES: ProductFeature[] = [
  'capture',
  'screenshots',
  'studio',
  'ask',
  'practice',
  'flashcards',
  'player',
  'exports',
];

type Workspace = {id: string; name: string; plan: string; kind: 'company' | 'personal'; features: ProductFeature[]};
type Account = {email: string; workspaces: Workspace[]};
type Tokens = {accessToken: string; refreshToken: string};
type LocalSession = {tokens: Tokens; workspaceId?: string};
type Snapshot = {
  status: 'loading' | 'local' | 'signed-in' | 'unavailable';
  account?: Account;
  workspace?: Workspace;
  managed?: boolean;
};

const key = 'notestreamWorkspaceSession';
const freeKey = 'notestreamFreePlan';
let freeFeatures: ProductFeature[] = FREE_FEATURES;
let snapshot: Snapshot = {status: accountOrigin ? 'loading' : 'local'};
const listeners = new Set<() => void>();
let latestRefresh = 0;
let latestVerified = 0;
// How long an open page keeps its verified access while the account service cannot be reached.
const OUTAGE_GRACE_MS = 15 * 60000;
let refreshJob: Promise<void> | undefined;
let repeatRefresh = false;

export function getWorkspaceSnapshot() {
  return snapshot;
}
export function hasProductAccess(feature: ProductFeature) {
  // Builds without an account service have nothing to sell, so everything stays on.
  if (!accountOrigin) return true;
  if (snapshot.workspace) return snapshot.workspace.features.includes(feature);
  // Without a workspace (signed out, or still checking) unmanaged browsers keep the Free plan.
  // That also keeps the open page mounted while a sign-in or workspace switch is being verified.
  return snapshot.status !== 'unavailable' && snapshot.managed === false && freeFeatures.includes(feature);
}

function publish(value: Snapshot) {
  snapshot = value;
  for (const listener of listeners) listener();
}

async function readSession(): Promise<LocalSession | undefined> {
  return (await chrome.storage.local.get(key))[key];
}

async function request<T>(path: string, data: object = {}, tokens?: Tokens): Promise<T> {
  const headers: Record<string, string> = {'content-type': 'application/json'};
  if (tokens) headers.authorization = `Bearer ${tokens.accessToken}`;
  const response = await fetch(`${accountOrigin}/api/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), {status: response.status});
  return result;
}

async function signedRequest<T>(session: LocalSession, path: string, data: object = {}): Promise<T> {
  try {
    return await request<T>(path, data, session.tokens);
  } catch (error) {
    if ((error as {status?: number}).status !== 401) throw error;
  }
  return navigator.locks.request(key, async () => {
    const current = await readSession();
    if (!current) throw new Error('Sign in again to refresh workspace access.');
    if (current.tokens.accessToken === session.tokens.accessToken) {
      const tokens = await request<Tokens>('auth/refresh', {refreshToken: current.tokens.refreshToken});
      await chrome.storage.local.set({[key]: {...current, tokens}});
      return request<T>(path, data, tokens);
    }
    return request<T>(path, data, current.tokens);
  });
}

// Reads the operator's current Free plan. The last answer is kept for offline starts.
async function loadFreePlan() {
  try {
    const response = await fetch(`${accountOrigin}/api/plans/free`, {signal: AbortSignal.timeout(10000)});
    const {features} = await response.json();
    if (!response.ok || !Array.isArray(features)) return false;
    const changed = String(features) !== String(freeFeatures);
    freeFeatures = features;
    await chrome.storage.local.set({[freeKey]: features});
    return changed;
  } catch {
    return false;
  }
}

// Reads which themes are free for signed-out users. The last answer is kept, like the Free plan.
async function loadFreeThemes() {
  try {
    const response = await fetch(`${accountOrigin}/api/plans/themes`, {signal: AbortSignal.timeout(10000)});
    const {themes} = await response.json();
    if (response.ok && Array.isArray(themes)) await chrome.storage.local.set({[FREE_THEMES_KEY]: themes});
  } catch {
    /* Keep the last answer. */
  }
}

// The admin-assigned theme is cached like the Free plan: chrome.storage.local for every page,
// plus a localStorage copy the theme bootstrap reads before first paint.
async function writeThemeCache(storageKey: string, mirrorKey: string, entry: object | null) {
  try {
    if (entry) globalThis.localStorage?.setItem(mirrorKey, JSON.stringify(entry));
    else globalThis.localStorage?.removeItem(mirrorKey);
  } catch {
    /* Storage access can be blocked. */
  }
  const cached = (await chrome.storage.local.get(storageKey))[storageKey];
  if (JSON.stringify(cached ?? null) === JSON.stringify(entry)) return;
  if (entry) await chrome.storage.local.set({[storageKey]: entry});
  else await chrome.storage.local.remove(storageKey);
}
const writeThemeAssignment = (entry: CachedThemeAssignment | null) =>
  writeThemeCache(THEME_ASSIGNMENT_KEY, THEME_ASSIGNMENT_MIRROR_KEY, entry);
const writeThemeLocks = (entry: CachedThemeLocks | null) =>
  writeThemeCache(THEME_LOCKS_KEY, THEME_LOCKS_MIRROR_KEY, entry);
const writeFreeThemeLocks = async () =>
  writeThemeLocks(freeThemeLocks((await chrome.storage.local.get(FREE_THEMES_KEY))[FREE_THEMES_KEY]));

// Asks for this workspace's theme. Only company workspaces have one. A failed request keeps the
// cached answer for the same workspace, so an offline start still shows the assigned theme.
async function loadThemeAssignment(session: LocalSession, workspace: Workspace | undefined) {
  const cached = cachedAssignmentFor(
    (await chrome.storage.local.get(THEME_ASSIGNMENT_KEY))[THEME_ASSIGNMENT_KEY],
    workspace,
  );
  if (!workspace || workspace.kind !== 'company') return writeThemeAssignment(null);
  try {
    const answer = await signedRequest<unknown>(session, 'account/theme', {workspace: workspace.id});
    // A sign-out or switch while this was in flight starts another refresh; never cache the old answer.
    if (repeatRefresh) return;
    await writeThemeAssignment(themeAssignmentEntry(workspace.id, answer));
  } catch {
    if (!repeatRefresh) await writeThemeAssignment(cached);
  }
}

// Asks which themes this workspace may not use. A failed request keeps the cached answer for the same
// workspace; with no answer at all, nothing is locked.
async function loadThemeLocks(session: LocalSession, workspace: Workspace | undefined) {
  const cached = cachedLocksFor((await chrome.storage.local.get(THEME_LOCKS_KEY))[THEME_LOCKS_KEY], workspace);
  if (!workspace) return writeThemeLocks(null);
  let entry = cached;
  try {
    const answer = await signedRequest<unknown>(session, 'account/themes', {workspace: workspace.id});
    entry = workspaceThemeLocks(workspace.id, answer) ?? cached;
  } catch {
    /* Keep the last answer. */
  }
  if (!repeatRefresh) await writeThemeLocks(entry);
}

async function load() {
  const cached = (await chrome.storage.local.get(freeKey))[freeKey];
  if (Array.isArray(cached)) freeFeatures = cached;
  const policy = await chrome.storage.managed.get('companyWorkspaceId').catch(() => ({}) as Record<string, unknown>);
  const company = typeof policy.companyWorkspaceId === 'string' && policy.companyWorkspaceId.toLowerCase();
  const session = await readSession();
  if (!session) {
    // Show the cached plan at once, so a slow server never delays opening.
    publish({status: 'local', managed: Boolean(company)});
    await writeThemeAssignment(null);
    await writeFreeThemeLocks();
    const [changed] = await Promise.all([loadFreePlan(), loadFreeThemes()]);
    if (changed) publish({status: 'local', managed: Boolean(company)});
    if (!repeatRefresh) await writeFreeThemeLocks();
    return;
  }
  await Promise.all([loadFreePlan(), loadFreeThemes()]);
  const account = await signedRequest<Account>(session, 'account');
  const current = await readSession();
  if (!current || repeatRefresh) return;
  const workspace = company
    ? account.workspaces.find(item => item.kind === 'company' && item.id === company)
    : current.workspaceId
      ? account.workspaces.find(item => item.id === current.workspaceId)
      : account.workspaces[0];
  latestVerified = Date.now();
  publish({status: 'signed-in', account, workspace, managed: Boolean(company)});
  await Promise.all([loadThemeAssignment(current, workspace), loadThemeLocks(current, workspace)]);
}

export function refreshWorkspace() {
  if (!accountOrigin) return Promise.resolve();
  if (refreshJob) {
    repeatRefresh = true;
    return refreshJob;
  }
  refreshJob = (async () => {
    do {
      repeatRefresh = false;
      try {
        await load();
      } catch (error) {
        // A network or server fault is not a refusal. A sign-in, sign-out or switch is already 'loading' here.
        const status = (error as {status?: number}).status;
        const outage = status === undefined || status >= 500;
        if (!(outage && snapshot.status === 'signed-in' && Date.now() - latestVerified < OUTAGE_GRACE_MS)) {
          publish({status: 'unavailable'});
        }
      }
    } while (repeatRefresh);
    latestRefresh = Date.now();
  })().finally(() => {
    refreshJob = undefined;
  });
  return refreshJob;
}

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === 'managed' && Object.hasOwn(changes, 'companyWorkspaceId')) {
    publish({status: 'loading', managed: snapshot.managed});
    void writeThemeAssignment(null);
    void writeThemeLocks(null);
    void refreshWorkspace();
    return;
  }
  if (area !== 'local' || !Object.hasOwn(changes, key)) return;
  // Clear previously granted access immediately when the workspace or account changes.
  const oldSession = changes[key].oldValue as LocalSession | undefined;
  const nextSession = changes[key].newValue as LocalSession | undefined;
  if (Boolean(oldSession) !== Boolean(nextSession) || oldSession?.workspaceId !== nextSession?.workspaceId) {
    publish({status: 'loading', managed: snapshot.managed});
    void writeThemeAssignment(null);
    void writeThemeLocks(null);
  }
  void refreshWorkspace();
}

function onFocus() {
  if (Date.now() - latestRefresh > 15000) void refreshWorkspace();
}

export function subscribeWorkspace(listener: () => void) {
  if (!accountOrigin) return () => {};
  listeners.add(listener);
  if (listeners.size === 1) {
    chrome.storage.onChanged.addListener(onStorageChanged);
    window.addEventListener('focus', onFocus);
    void refreshWorkspace();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      window.removeEventListener('focus', onFocus);
    }
  };
}

if (accountOrigin)
  setInterval(() => {
    if (listeners.size && (snapshot.status !== 'local' || snapshot.managed)) void refreshWorkspace();
  }, 60000);

export async function sendAccountCode(email: string) {
  const origin = new URL(accountOrigin);
  const granted = await chrome.permissions.request({origins: [`${origin.protocol}//${origin.hostname}/*`]});
  if (!granted) throw new Error('Allow NoteStream account access to continue.');
  await request('auth/start', {email});
}

export async function signInToWorkspace(email: string, code: string) {
  const tokens = await request<Tokens>('auth/verify', {email, code});
  await chrome.storage.local.set({[key]: {tokens}});
  await refreshWorkspace();
}

export async function selectWorkspace(workspaceId: string) {
  await navigator.locks.request(key, async () => {
    const session = await readSession();
    if (session) await chrome.storage.local.set({[key]: {...session, workspaceId}});
  });
  await refreshWorkspace();
}

export async function createPersonalWorkspace() {
  const session = await readSession();
  if (!session) return;
  const {id} = await signedRequest<{id: string}>(session, 'account/personal');
  await selectWorkspace(id);
}

export async function signOutOfWorkspace() {
  await navigator.locks.request(key, async () => {
    const session = await readSession();
    await chrome.storage.local.remove(key);
    publish({status: 'local', managed: snapshot.managed});
    await writeThemeAssignment(null);
    await writeFreeThemeLocks();
    if (session) await request('auth/logout', {}, session.tokens).catch(() => undefined);
  });
}
