// Workspace-assigned themes: precedence against the user's own choice and seasonal auto, validation, and the cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import {manualSkin, resolveActiveSkin} from '../../src/extension/ui/common/seasonal-calendar.ts';
import {normalizePrefs, parseThemeAssignment} from '../../src/extension/ui/common/reading-prefs.ts';
import {
  THEME_ASSIGNMENT_KEY,
  cachedAssignmentFor,
  themeAssignmentEntry,
} from '../../src/extension/backend/platform/cloud/theme-assignment.ts';

const december = new Date(2026, 11, 12); // Seasonal auto picks cosmic-desk.
const ASSIGNED = 'erdtree-gold';
const MANUAL = 'heavy-chrome';

test('precedence: locked > manual choice > unlocked assignment > seasonal auto', () => {
  const assignments = {locked: {skin: ASSIGNED, locked: true}, unlocked: {skin: ASSIGNED, locked: false}, none: null};
  // Manual choice comes from Apply (seasonal off) or Pin (seasonal on, pinned).
  const prefsFor = (manual, seasonal) =>
    normalizePrefs(manual ? {skin: MANUAL, seasonal, seasonalPinned: seasonal} : {skin: null, seasonal});
  const expected = {
    'locked/manual/on': ASSIGNED,
    'locked/manual/off': ASSIGNED,
    'locked/none/on': ASSIGNED,
    'locked/none/off': ASSIGNED,
    'unlocked/manual/on': MANUAL,
    'unlocked/manual/off': MANUAL,
    'unlocked/none/on': ASSIGNED,
    'unlocked/none/off': ASSIGNED,
    'none/manual/on': MANUAL,
    'none/manual/off': MANUAL,
    'none/none/on': 'cosmic-desk',
    'none/none/off': null,
  };
  for (const [kind, assignment] of Object.entries(assignments)) {
    for (const manual of [true, false]) {
      for (const seasonal of [true, false]) {
        const label = `${kind}/${manual ? 'manual' : 'none'}/${seasonal ? 'on' : 'off'}`;
        assert.equal(resolveActiveSkin(prefsFor(manual, seasonal), assignment, december), expected[label], label);
      }
    }
  }
});

test('a skin left behind by seasonal auto (not pinned) is not a manual choice', () => {
  const prefs = normalizePrefs({skin: MANUAL, seasonal: true, seasonalPinned: false});
  assert.equal(manualSkin(prefs), null);
  assert.equal(resolveActiveSkin(prefs, {skin: ASSIGNED, locked: false}, december), ASSIGNED);
});

test('unknown or malformed skins from the server are ignored', () => {
  assert.equal(parseThemeAssignment({skin: 'not-a-skin', locked: true}), null);
  assert.equal(parseThemeAssignment(null), null);
  assert.deepEqual(parseThemeAssignment({skin: ASSIGNED, locked: 'yes'}), {skin: ASSIGNED, locked: false});
  assert.equal(themeAssignmentEntry('w1', {skin: 'not-a-skin', locked: true}), null);
  assert.equal(themeAssignmentEntry('w1', null), null);
  assert.deepEqual(themeAssignmentEntry('w1', {skin: ASSIGNED, locked: true}), {
    workspaceId: 'w1',
    skin: ASSIGNED,
    locked: true,
  });
  const prefs = normalizePrefs({seasonal: true});
  assert.equal(resolveActiveSkin(prefs, parseThemeAssignment({skin: 'nope', locked: true}), december), 'cosmic-desk');
});

test('the cached assignment belongs to one company workspace only', () => {
  const entry = {workspaceId: 'w1', skin: ASSIGNED, locked: true};
  assert.deepEqual(cachedAssignmentFor(entry, {id: 'w1', kind: 'company'}), entry);
  assert.equal(cachedAssignmentFor(entry, {id: 'w2', kind: 'company'}), null, 'another workspace');
  assert.equal(
    cachedAssignmentFor({...entry, workspaceId: 'p1'}, {id: 'p1', kind: 'personal'}),
    null,
    'personal workspace',
  );
  assert.equal(cachedAssignmentFor(entry, undefined), null, 'signed out');
});

test('the workspace module caches the assignment and clears it on switch and sign-out', async () => {
  const SESSION = 'notestreamWorkspaceSession';
  const stored = {};
  const mirror = new Map();
  const listeners = [];
  const emit = (changes, area) => {
    for (const listener of listeners) listener(changes, area);
  };
  globalThis.__NOTESTREAM_ACCOUNT_ORIGIN__ = 'http://localhost:8787';
  globalThis.window = {addEventListener() {}, removeEventListener() {}};
  const realLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => mirror.get(key) ?? null,
      setItem: (key, value) => mirror.set(key, value),
      removeItem: key => mirror.delete(key),
    },
  });
  globalThis.chrome = {
    storage: {
      local: {
        get: async key => ({[key]: stored[key]}),
        set: async values => {
          for (const [key, value] of Object.entries(values)) {
            const oldValue = stored[key];
            stored[key] = value;
            emit({[key]: {oldValue, newValue: value}}, 'local');
          }
        },
        remove: async key => {
          const oldValue = stored[key];
          delete stored[key];
          emit({[key]: {oldValue}}, 'local');
        },
      },
      managed: {get: async () => ({})},
      onChanged: {addListener: listener => listeners.push(listener), removeListener() {}},
    },
  };
  const workspaces = [
    {id: 'w1', name: 'Acme', plan: 'team', kind: 'company', features: ['capture']},
    {id: 'p1', name: 'Me', plan: 'free', kind: 'personal', features: ['capture']},
  ];
  let theme = {skin: ASSIGNED, locked: true};
  let offline = false;
  const themeRequests = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (url.endsWith('/api/plans/free')) return {ok: true, json: async () => ({features: ['capture']})};
    if (url.endsWith('/api/account/theme')) {
      themeRequests.push(JSON.parse(init.body));
      if (offline) throw new TypeError('Failed to fetch');
      return {ok: true, json: async () => theme};
    }
    if (url.endsWith('/api/account')) return {ok: true, json: async () => ({email: 'a@example.com', workspaces})};
    return {ok: true, json: async () => ({})};
  };
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  // Web Locks exist in the browser and in Node 24+, but not in Node 22 (CI). Tests run one caller at a time.
  const hadLocks = 'locks' in navigator;
  if (!hadLocks)
    Object.defineProperty(navigator, 'locks', {configurable: true, value: {request: async (_name, run) => run()}});
  try {
    const access = await import('../../src/extension/backend/platform/cloud/workspace.ts?theme');
    const unsubscribe = access.subscribeWorkspace(() => {});
    await access.refreshWorkspace();
    assert.equal(stored[THEME_ASSIGNMENT_KEY], undefined, 'signed out: nothing cached');

    await chrome.storage.local.set({[SESSION]: {tokens: {accessToken: 'a', refreshToken: 'r'}, workspaceId: 'w1'}});
    await access.refreshWorkspace();
    assert.deepEqual(themeRequests.at(-1), {workspace: 'w1'});
    assert.deepEqual(stored[THEME_ASSIGNMENT_KEY], {workspaceId: 'w1', skin: ASSIGNED, locked: true});
    assert.deepEqual(
      JSON.parse(mirror.get('notestream-theme-assignment')),
      stored[THEME_ASSIGNMENT_KEY],
      'first-paint copy',
    );

    offline = true;
    await access.refreshWorkspace();
    assert.equal(stored[THEME_ASSIGNMENT_KEY]?.skin, ASSIGNED, 'offline keeps the last answer');
    offline = false;

    theme = {skin: 'not-a-skin', locked: true};
    await access.refreshWorkspace();
    assert.equal(stored[THEME_ASSIGNMENT_KEY], undefined, 'unknown skins are not cached');
    theme = {skin: ASSIGNED, locked: false};
    await access.refreshWorkspace();
    assert.equal(stored[THEME_ASSIGNMENT_KEY]?.locked, false);

    const requestsBefore = themeRequests.length;
    await access.selectWorkspace('p1');
    await access.refreshWorkspace();
    assert.equal(stored[THEME_ASSIGNMENT_KEY], undefined, 'switching workspace clears it');
    assert.equal(mirror.has('notestream-theme-assignment'), false);
    assert.equal(themeRequests.length, requestsBefore, 'personal workspaces are never asked');

    await access.selectWorkspace('w1');
    await access.refreshWorkspace();
    assert.equal(stored[THEME_ASSIGNMENT_KEY]?.workspaceId, 'w1');
    await access.signOutOfWorkspace();
    assert.equal(stored[THEME_ASSIGNMENT_KEY], undefined, 'sign-out clears it');
    assert.equal(mirror.has('notestream-theme-assignment'), false);
    unsubscribe();
  } finally {
    globalThis.fetch = realFetch;
    if (!hadLocks) delete navigator.locks;
    globalThis.setInterval = realInterval;
    if (realLocalStorage) Object.defineProperty(globalThis, 'localStorage', realLocalStorage);
    else delete globalThis.localStorage;
    delete globalThis.chrome;
    delete globalThis.window;
    delete globalThis.__NOTESTREAM_ACCOUNT_ORIGIN__;
  }
});

test('a Classic appearance outranks an unlocked assignment, but not a locked one', () => {
  const classic = normalizePrefs({classic: true, theme: 'light'});
  assert.equal(resolveActiveSkin(classic, {skin: 'cosmic-desk', locked: false}), null);
  assert.equal(resolveActiveSkin(classic, {skin: 'cosmic-desk', locked: true}), 'cosmic-desk');
  assert.equal(
    normalizePrefs({classic: true, skin: 'cosmic-desk'}).classic,
    false,
    'applying a skin ends the Classic choice',
  );
});
