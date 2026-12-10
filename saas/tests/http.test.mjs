import { strict as assert } from 'node:assert';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { server, verifyStripeSignature } from '../server.mjs';

const secret = 'whsec_notestream_test';
const received = 1_800_000_000_000;
const body = Buffer.from('{"id":"evt_notestream"}');
const timestamp = received / 1000;
const signed = `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')}`;

test('Stripe verification authenticates the original bytes within its delivery window', () => {
  assert.equal(verifyStripeSignature(body, signed, secret, received), true);
  assert.equal(verifyStripeSignature(body, `${signed},v1=invalid`, secret, received), true);
  assert.equal(verifyStripeSignature(Buffer.concat([body, Buffer.from(' ')]), signed, secret, received), false);
  assert.equal(verifyStripeSignature(body, signed, secret, received + 301000), false);
  assert.equal(verifyStripeSignature(body, `t=${timestamp},v1=no`, secret, received), false);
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
  assert.equal((await fetch(`${origin}/saas/server.mjs`)).status, 404);
  assert.equal((await fetch(`${origin}/api/admin/company`, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await fetch(`${origin}/api/account`, {
    method: 'POST', headers: { origin: process.env.NOTESTREAM_PUBLIC_ORIGIN || `http://localhost:${process.env.PORT || 8787}` }, body: '{}',
  })).status, 401);
  assert.equal((await fetch(`${origin}/api/billing/webhook`, { method: 'POST', body: '{}' })).status, 400);
});
