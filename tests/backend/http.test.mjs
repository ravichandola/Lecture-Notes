import { strict as assert } from 'node:assert';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { server, verifyRazorpaySignature } from '../../src/admin-console/backend/server.mjs';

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
  assert.equal((await fetch(`${origin}/src/admin-console/backend/server.mjs`)).status, 404);
  assert.equal((await fetch(`${origin}/api/admin/company`, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await fetch(`${origin}/api/account`, {
    method: 'POST', headers: { origin: process.env.NOTESTREAM_PUBLIC_ORIGIN || `http://localhost:${process.env.PORT || 8787}` }, body: '{}',
  })).status, 401);
  assert.equal((await fetch(`${origin}/api/billing/webhook`, { method: 'POST', body: '{}' })).status, 400);
});
