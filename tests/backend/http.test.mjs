import {strict as assert} from 'node:assert';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {test} from 'node:test';
import {server, verifyRazorpaySignature} from '../../src/admin-console/backend/server.mjs';

const secret = 'notestream_webhook_test';
const body = Buffer.from('{"event":"subscription.charged"}');
const signed = createHmac('sha256', secret).update(body).digest('hex');

test('Razorpay verification authenticates the original bytes', () => {
  assert.equal(verifyRazorpaySignature(body, signed, secret), true);
  assert.equal(verifyRazorpaySignature(Buffer.concat([body, Buffer.from(' ')]), signed, secret), false);
  assert.equal(verifyRazorpaySignature(body, signed, 'another_secret'), false);
  assert.equal(verifyRazorpaySignature(body, 'no', secret), false);
  assert.equal(verifyRazorpaySignature(body, undefined, secret), false);
});

test('the console serves static assets and guards its mutation endpoints', async t => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const index = await fetch(origin);
  assert.equal(index.status, 200);
  const html = await index.text();
  assert.match(html, /NoteStream Console/);
  assert.match(html, /href="\/foundation\.css"/);
  const foundation = await fetch(`${origin}/foundation.css`);
  assert.equal(foundation.status, 200);
  assert.match(foundation.headers.get('content-type'), /text\/css/);
  assert.match(await foundation.text(), /--canvas:/);
  assert.match(index.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await fetch(`${origin}/brand.png`)).status, 200);
  const themes = await fetch(`${origin}/theme-catalog.json`);
  assert.equal(themes.status, 200);
  assert.match(themes.headers.get('content-type'), /application\/json/);
  const listed = await themes.json();
  assert.equal(listed.length, 16);
  assert.ok(
    listed.every(theme => !theme.franchise),
    'franchise themes are off by default',
  );
  assert.equal((await fetch(`${origin}/src/admin-console/backend/server.mjs`)).status, 404);
  assert.equal((await fetch(`${origin}/api/admin/company`, {method: 'POST', body: '{}'})).status, 403);
  assert.equal(
    (
      await fetch(`${origin}/api/account`, {
        method: 'POST',
        headers: {origin: process.env.NOTESTREAM_PUBLIC_ORIGIN || `http://localhost:${process.env.PORT || 8787}`},
        body: '{}',
      })
    ).status,
    401,
  );
  assert.equal((await fetch(`${origin}/api/billing/webhook`, {method: 'POST', body: '{}'})).status, 400);
});

test('theme routes require sign-in and validate skins, workspaces and locks before reaching the database', async t => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const publicOrigin = process.env.NOTESTREAM_PUBLIC_ORIGIN || `http://localhost:${process.env.PORT || 8787}`;
  const workspace = '3f1c2b7e-8a4d-4c1e-9b8f-2d6a7e5c9b10';
  const post = (path, body, {signedIn = false, originHeader = publicOrigin} = {}) =>
    fetch(`${origin}${path}`, {
      method: 'POST',
      headers: {
        origin: originHeader,
        'content-type': 'application/json',
        ...(signedIn ? {cookie: 'ns-access=test-token'} : {}),
      },
      body: JSON.stringify(body),
    });
  const valid = {workspace, user: null, skin: 'midnight-lofi', locked: false};

  assert.equal((await fetch(`${origin}/api/admin/theme`, {method: 'POST', body: JSON.stringify(valid)})).status, 403);
  assert.equal((await post('/api/admin/theme', valid)).status, 401);
  assert.equal((await post('/api/admin/themes', {workspace})).status, 401);
  assert.equal((await post('/api/account/theme', {workspace})).status, 401);

  const badSkin = await post('/api/admin/theme', {...valid, skin: 'not-a-theme'}, {signedIn: true});
  assert.equal(badSkin.status, 400);
  for (const skin of ['gotham-noir', 'web-verse', 'leviathan-frost', 'dark-prism']) {
    assert.equal((await post('/api/admin/theme', {...valid, skin}, {signedIn: true})).status, 400, skin);
  }
  assert.equal((await post('/api/admin/theme', {...valid, skin: undefined}, {signedIn: true})).status, 400);
  assert.equal((await post('/api/admin/theme', {...valid, skin: 'Midnight-Lofi'}, {signedIn: true})).status, 400);
  assert.equal((await post('/api/admin/theme', {...valid, workspace: 'not-a-uuid'}, {signedIn: true})).status, 400);
  assert.equal((await post('/api/admin/theme', {...valid, user: 'not-a-uuid'}, {signedIn: true})).status, 400);
  assert.equal((await post('/api/admin/theme', {...valid, locked: 'yes'}, {signedIn: true})).status, 400);
  assert.equal((await post('/api/admin/themes', {workspace: ''}, {signedIn: true})).status, 400);
  assert.equal((await post('/api/account/theme', {workspace: 'nope'}, {signedIn: true})).status, 400);
});

test('theme sale routes require sign-in and never accept franchise or unknown themes', async t => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const publicOrigin = process.env.NOTESTREAM_PUBLIC_ORIGIN || `http://localhost:${process.env.PORT || 8787}`;
  const workspace = '3f1c2b7e-8a4d-4c1e-9b8f-2d6a7e5c9b10';
  const post = (path, body, signedIn = true) =>
    fetch(`${origin}${path}`, {
      method: 'POST',
      headers: {
        origin: publicOrigin,
        'content-type': 'application/json',
        ...(signedIn ? {cookie: 'ns-access=test-token'} : {}),
      },
      body: JSON.stringify(body),
    });
  const plan = {theme: 'midnight-lofi', available: true, free: false, pro: true};
  const grant = {workspace, theme: 'midnight-lofi', granted: null};

  for (const [path, body] of [
    ['/api/admin/theme-catalog', {}],
    ['/api/admin/theme-plan', plan],
    ['/api/admin/theme-grant', grant],
    ['/api/account/themes', {workspace}],
  ]) {
    assert.equal((await post(path, body, false)).status, 401, path);
    assert.equal((await fetch(`${origin}${path}`, {method: 'POST', body: JSON.stringify(body)})).status, 403, path);
  }
  for (const theme of [
    'gotham-noir',
    'web-verse',
    'leviathan-frost',
    'dark-prism',
    'not-a-theme',
    null,
    ['midnight-lofi'],
  ]) {
    assert.equal((await post('/api/admin/theme-plan', {...plan, theme})).status, 400, `plan ${theme}`);
    assert.equal((await post('/api/admin/theme-grant', {...grant, theme})).status, 400, `grant ${theme}`);
  }
  for (const flag of ['available', 'free', 'pro']) {
    assert.equal((await post('/api/admin/theme-plan', {...plan, [flag]: 'yes'})).status, 400, flag);
    assert.equal((await post('/api/admin/theme-plan', {...plan, [flag]: undefined})).status, 400, flag);
  }
  assert.equal((await post('/api/admin/theme-grant', {...grant, granted: 'true'})).status, 400);
  assert.equal((await post('/api/admin/theme-grant', {...grant, granted: undefined})).status, 400);
  assert.equal((await post('/api/admin/theme-grant', {...grant, workspace: 'nope'})).status, 400);
  assert.equal((await post('/api/account/themes', {workspace: 'nope'})).status, 400);
});
