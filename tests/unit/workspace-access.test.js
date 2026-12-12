// What each kind of user may open, driven through the real account module with a stubbed browser and server.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const KEY = 'notestreamWorkspaceSession';
const settle = () => new Promise(resolve => setImmediate(resolve));

test('a build without an account service keeps every feature', async () => {
  const access = await import('../../src/extension/backend/platform/cloud/workspace.ts?local');
  for (const feature of ['capture', 'exams', 'hindi-audio', 'export-packages']) {
    assert.equal(access.hasProductAccess(feature), true, feature);
  }
});

test('account builds give signed-out users the Free plan only', async () => {
  const stored = {};
  let policy = {};
  let features = ['capture', 'studio', 'hindi-audio'];
  const listeners = [];
  const emit = (changes, area) => {
    for (const listener of listeners) listener(changes, area);
  };
  globalThis.__NOTESTREAM_ACCOUNT_ORIGIN__ = 'http://localhost:8787';
  globalThis.window = {addEventListener() {}, removeEventListener() {}};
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
      managed: {get: async () => policy},
      onChanged: {addListener: listener => listeners.push(listener), removeListener() {}},
    },
  };
  const realFetch = globalThis.fetch;
  let fault;
  globalThis.fetch = async url => {
    if (url.endsWith('/api/plans/free')) {
      if (!free || fault) throw new TypeError('Failed to fetch');
      return {ok: true, json: async () => ({features: free})};
    }
    if (fault === 'network') throw new TypeError('Failed to fetch');
    if (fault) return {ok: false, status: fault, json: async () => ({error: 'refused'})};
    return {ok: true, json: async () => ({email: 'a@example.com', workspaces: [{id: 'w1', features}]})};
  };
  const realNow = Date.now;
  let free = null;
  // Interval refresh would keep the test process alive.
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  try {
    const access = await import('../../src/extension/backend/platform/cloud/workspace.ts?account');
    const unsubscribe = access.subscribeWorkspace(() => {});
    await settle();
    assert.equal(access.hasProductAccess('studio'), true, 'signed out: free feature');
    assert.equal(access.hasProductAccess('hindi-audio'), false, 'signed out: paid feature');

    free = ['capture', 'studio', 'hindi-audio'];
    await access.refreshWorkspace();
    assert.equal(access.hasProductAccess('hindi-audio'), true, 'the operator can add to the Free plan');
    assert.equal(access.hasProductAccess('player'), false, 'and can take away from it');
    free = null;
    await access.refreshWorkspace();
    assert.equal(access.hasProductAccess('hindi-audio'), true, 'the last answer is kept while offline');
    free = ['capture', 'studio'];
    await access.refreshWorkspace();

    await chrome.storage.local.set({[KEY]: {tokens: {accessToken: 'a', refreshToken: 'r'}}});
    assert.equal(access.getWorkspaceSnapshot().status, 'loading');
    assert.equal(access.hasProductAccess('studio'), true, 'open page stays mounted while verifying');
    assert.equal(access.hasProductAccess('hindi-audio'), false, 'no paid access before verification');
    await settle();
    assert.equal(access.hasProductAccess('hindi-audio'), true, 'workspace grant applies');
    assert.equal(access.hasProductAccess('player'), false, 'workspace limits apply to free features too');

    for (fault of ['network', 502]) {
      await access.refreshWorkspace();
      assert.equal(access.hasProductAccess('hindi-audio'), true, `outage keeps verified access: ${fault}`);
    }
    Date.now = () => realNow() + 16 * 60000;
    await access.refreshWorkspace();
    assert.equal(access.hasProductAccess('capture'), false, 'a long outage ends the grace period');
    Date.now = realNow;
    fault = undefined;
    await access.refreshWorkspace();
    assert.equal(access.hasProductAccess('capture'), true, 'access returns with the service');
    fault = 403;
    await access.refreshWorkspace();
    assert.equal(access.hasProductAccess('capture'), false, 'a refusal revokes at once');
    fault = undefined;

    features = [];
    await access.refreshWorkspace();
    assert.equal(access.hasProductAccess('capture'), false, 'suspended workspace');

    policy = {companyWorkspaceId: '00000000-0000-0000-0000-000000000000'};
    delete stored[KEY];
    await access.refreshWorkspace();
    assert.equal(access.hasProductAccess('capture'), false, 'managed device needs the company sign-in');
    unsubscribe();
  } finally {
    Date.now = realNow;
    globalThis.fetch = realFetch;
    globalThis.setInterval = realInterval;
    delete globalThis.__NOTESTREAM_ACCOUNT_ORIGIN__;
    delete globalThis.window;
    delete globalThis.chrome;
  }
});
