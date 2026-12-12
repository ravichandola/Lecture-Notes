// Themes the user has not bought: the lock list cache and how the resolver skips locked themes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {manualSkin, resolveActiveSkin} from '../../src/extension/ui/common/seasonal-calendar.ts';
import {normalizePrefs} from '../../src/extension/ui/common/reading-prefs.ts';
import {
  FREE_THEMES_KEY,
  THEME_LOCKS_KEY,
  cachedLocksFor,
  freeThemeLocks,
  lockedThemesIn,
  workspaceThemeLocks,
} from '../../src/extension/backend/platform/cloud/theme-locks.ts';

const december = new Date(2026, 11, 12); // Seasonal auto picks cosmic-desk, then dualsense-pulse (January).
const resolve = (prefs, assignment, locked) =>
  resolveActiveSkin(normalizePrefs(prefs), assignment, december, false, locked);

test('a locked stored preference is skipped, and returns once unlocked', () => {
  const applied = {skin: 'heavy-chrome'};
  assert.equal(resolve(applied, null, ['heavy-chrome']), null);
  assert.equal(manualSkin(normalizePrefs(applied), false, ['heavy-chrome']), null);
  assert.equal(
    resolve(applied, {skin: 'erdtree-gold', locked: false}, ['heavy-chrome']),
    'erdtree-gold',
    'the suggestion applies instead',
  );
  assert.equal(
    resolve({skin: 'heavy-chrome', seasonal: true, seasonalPinned: true}, null, ['heavy-chrome']),
    'cosmic-desk',
  );
  assert.equal(resolve(applied, null, []), 'heavy-chrome');
});

test('a locked workspace assignment is ignored', () => {
  for (const locked of [true, false]) {
    const assignment = {skin: 'erdtree-gold', locked};
    assert.equal(resolve({skin: 'heavy-chrome'}, assignment, ['erdtree-gold']), 'heavy-chrome');
    assert.equal(resolve({seasonal: true}, assignment, ['erdtree-gold']), 'cosmic-desk');
  }
});

test('seasonal auto falls back to an unlocked theme', () => {
  const seasonal = {seasonal: true};
  assert.equal(resolve(seasonal, null, ['cosmic-desk']), 'dualsense-pulse');
  assert.equal(resolve(seasonal, null, ['cosmic-desk', 'dualsense-pulse']), 'midnight-lofi');
  const everyButOne = freeThemeLocks(['nichirin-ember']).locked;
  assert.equal(resolve(seasonal, null, everyButOne), 'nichirin-ember', 'a skin outside the calendar');
  assert.equal(resolve(seasonal, null, freeThemeLocks([]).locked), null, 'nothing unlocked: Classic');
});

test('only sellable themes are locked, and no answer locks nothing', () => {
  const free = freeThemeLocks(['cosmic-desk']);
  assert.equal(free.workspaceId, null);
  assert.equal(free.locked.length, 15);
  assert.ok(!free.locked.includes('cosmic-desk') && !free.locked.includes('gotham-noir'));
  assert.equal(freeThemeLocks(undefined), null);
  assert.equal(workspaceThemeLocks('w1', {}), null);
  assert.deepEqual(workspaceThemeLocks('w1', {themes: [], locked: ['heavy-chrome', 'web-verse', 'nope']}), {
    workspaceId: 'w1',
    locked: ['heavy-chrome'],
  });
  assert.deepEqual(lockedThemesIn(null), []);
  assert.deepEqual(lockedThemesIn({locked: 'heavy-chrome'}), []);
  const entry = {workspaceId: 'w1', locked: ['heavy-chrome']};
  assert.deepEqual(cachedLocksFor(entry, {id: 'w1'}), entry);
  assert.equal(cachedLocksFor(entry, {id: 'w2'}), null);
  assert.equal(cachedLocksFor(entry, undefined), null);
});

test('the workspace module caches the lock list, keeps it offline and clears it on switch and sign-out', async () => {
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
    {id: 'w1', name: 'Acme', plan: 'team', kind: 'company', features: []},
    {id: 'p1', name: 'Me', plan: 'free', kind: 'personal', features: []},
  ];
  let online = false;
  let accountThemes = true;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!online) throw new TypeError('Failed to fetch');
    const answer = body => ({ok: true, json: async () => body});
    if (url.endsWith('/api/plans/free')) return answer({features: []});
    if (url.endsWith('/api/plans/themes')) return answer({themes: ['cosmic-desk']});
    if (url.endsWith('/api/account/themes')) {
      if (!accountThemes) throw new TypeError('Failed to fetch');
      return answer({themes: [], locked: [JSON.parse(init.body).workspace === 'w1' ? 'heavy-chrome' : 'erdtree-gold']});
    }
    if (url.endsWith('/api/account')) return answer({email: 'a@example.com', workspaces});
    return answer(null);
  };
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  // Web Locks exist in the browser and in Node 24+, but not in Node 22 (CI). Tests run one caller at a time.
  const hadLocks = 'locks' in navigator;
  if (!hadLocks)
    Object.defineProperty(navigator, 'locks', {configurable: true, value: {request: async (_name, run) => run()}});
  try {
    const access = await import('../../src/extension/backend/platform/cloud/workspace.ts?locks');
    const unsubscribe = access.subscribeWorkspace(() => {});
    await access.refreshWorkspace();
    assert.equal(stored[THEME_LOCKS_KEY], undefined, 'offline first run locks nothing');

    online = true;
    await access.refreshWorkspace();
    assert.equal(stored[THEME_LOCKS_KEY].workspaceId, null);
    assert.equal(stored[THEME_LOCKS_KEY].locked.length, 15);
    assert.deepEqual(stored[FREE_THEMES_KEY], ['cosmic-desk']);

    await chrome.storage.local.set({[SESSION]: {tokens: {accessToken: 'a', refreshToken: 'r'}, workspaceId: 'w1'}});
    await access.refreshWorkspace();
    const bought = {workspaceId: 'w1', locked: ['heavy-chrome']};
    assert.deepEqual(stored[THEME_LOCKS_KEY], bought);
    assert.deepEqual(JSON.parse(mirror.get('notestream-theme-locks')), bought, 'first-paint copy');

    accountThemes = false;
    await access.refreshWorkspace();
    assert.deepEqual(stored[THEME_LOCKS_KEY], bought, 'a failed request keeps the last answer');
    await access.selectWorkspace('p1');
    await access.refreshWorkspace();
    assert.equal(stored[THEME_LOCKS_KEY], undefined, "switching clears the other workspace's list");
    accountThemes = true;
    await access.refreshWorkspace();
    assert.deepEqual(
      stored[THEME_LOCKS_KEY],
      {workspaceId: 'p1', locked: ['erdtree-gold']},
      'personal workspaces are asked too',
    );

    online = false;
    await access.signOutOfWorkspace();
    await access.refreshWorkspace();
    assert.equal(stored[THEME_LOCKS_KEY].workspaceId, null, 'sign-out falls back to the cached free list');
    assert.equal(stored[THEME_LOCKS_KEY].locked.length, 15);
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
