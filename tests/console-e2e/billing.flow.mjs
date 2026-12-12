// Razorpay subscriptions end to end: checkout, webhooks, cancellation and the account page.
import {
  BASE,
  cancels,
  consoleUser,
  created,
  expect,
  finish,
  login,
  mail,
  otp,
  realFetch,
  setSubscription,
  step,
  run,
  webhook,
  acceptDialog,
} from './harness.mjs';

const email = mail('billing');
let cookie = '';
async function api(path, data = {}) {
  const r = await realFetch(`${BASE}/api/${path}`, {
    method: 'POST',
    headers: {origin: BASE, cookie, 'content-type': 'application/json'},
    body: JSON.stringify(data),
  });
  const set = r.headers.getSetCookie();
  if (set.length) cookie = set.map(c => c.split(';')[0]).join('; ');
  return {status: r.status, body: await r.json()};
}
await api('auth/start', {email});
const code = await otp(email);
await api('auth/verify', {email, code});
const workspace = (await api('account/personal')).body.id;
const me = async () => (await api('account')).body.workspaces.find(w => w.id === workspace);
const set = setSubscription,
  hook = webhook;
const ev = n => `evt_${n}_${run}`;
const buy = (interval = 'monthly') => api('billing/checkout', {id: workspace, interval});
let S1;
await step('starts on Free', async () => expect((await me()).plan === 'free', (await me()).plan));
await step('nothing to cancel before subscribing', async () =>
  expect((await api('billing/cancel', {id: workspace})).status === 409, 'cancel allowed'),
);
await step('two clicks open one subscription', async () => {
  const a = await buy(),
    b = await buy();
  expect(a.status === 200 && a.body.url === b.body.url && created.length === 1, JSON.stringify([a, b, created.length]));
  S1 = created[0].subscription.id;
  const d = created[0].data;
  expect(d.total_count === 120 && d.expire_by > Date.now() / 1000 + 86000, JSON.stringify(d));
  expect((await buy('yearly')).status === 400, 'interval switch mid-checkout');
});
await step('badly signed webhook is refused', async () => {
  set(0, 'active');
  expect((await hook(ev('bad'), S1, undefined, 'wrong')) === 400, 'accepted');
  expect((await me()).plan === 'free', 'plan changed');
});
await step('authenticated before first charge grants nothing', async () => {
  Object.assign(created[0].subscription, {status: 'authenticated', current_end: null});
  expect((await hook(ev(0), S1, 'subscription.authenticated')) === 200, 'failed');
  expect((await me()).plan === 'free', 'Pro early');
});
await step('first charge grants Pro', async () => {
  set(0, 'active');
  expect((await hook(ev(1), S1)) === 200, 'failed');
  const w = await me();
  expect(w.plan === 'pro' && w.features.includes('exams') && w.hasBilling, JSON.stringify(w));
});
await step('redelivery is harmless', async () => {
  await hook(ev(1), S1);
  expect((await me()).plan === 'pro', 'lost Pro');
});
await step('second checkout while subscribed is refused', async () => {
  const r = await buy();
  expect(r.status === 400, r.status);
  return r.body.error;
});
await step('failed charge (pending) removes Pro, retry restores it', async () => {
  set(0, 'pending');
  await hook(ev(2), S1, 'subscription.pending');
  expect((await me()).plan === 'free', 'still Pro');
  set(0, 'active');
  await hook(ev(3), S1);
  expect((await me()).plan === 'pro', 'not restored');
});
await step('cancel keeps Pro to period end, and a later event keeps the flag', async () => {
  expect((await api('billing/cancel', {id: workspace})).status === 200 && cancels.at(-1) === true, 'cancel call');
  await hook(ev(4), S1);
  const w = await me();
  expect(w.plan === 'pro' && w.cancelAtPeriodEnd, JSON.stringify(w));
});
await step('cancelled event falls back to Free, late event cannot revive', async () => {
  set(0, 'cancelled');
  await hook(ev(5), S1, 'subscription.cancelled');
  expect((await me()).plan === 'free', 'still Pro');
  set(0, 'active');
  await hook(ev(6), S1);
  expect((await me()).plan === 'free', 'revived');
});
await step('can subscribe again', async () => {
  const r = await buy('yearly');
  expect(r.status === 200 && created.length === 2 && created[1].data.total_count === 10, JSON.stringify(r.body));
  set(1, 'active');
  await hook(ev(7), created[1].subscription.id);
  const w = await me();
  expect(w.plan === 'pro' && !w.cancelAtPeriodEnd, JSON.stringify(w));
});
await step('halted subscription can be cancelled at once and replaced', async () => {
  set(1, 'halted');
  await hook(ev(8), created[1].subscription.id, 'subscription.halted');
  expect((await api('billing/cancel', {id: workspace})).status === 200 && cancels.at(-1) === false, 'cancel');
  expect((await buy()).status === 200 && created.length === 3, 'no new checkout');
});
await step('Razorpay failure answers an error so it retries', async () => {
  const s = await hook(ev(9), 'sub_missing');
  expect(s >= 400, s);
  return 'status ' + s;
});
await step('console UI: payment link, Pro appears by itself, cancel', async () => {
  const page = await consoleUser('billing');
  await login(page, mail('billing-ui'));
  await page.getByRole('button', {name: 'Create personal workspace'}).first().click();
  await page.getByRole('button', {name: 'Choose monthly Pro'}).click();
  const link = page.getByRole('link', {name: /Complete your payment/});
  await link.waitFor();
  await page.screenshot({path: '/private/tmp/claude-501/s/564550897824' + '/12-pay.png', fullPage: true});
  const index = created.length - 1;
  set(index, 'active');
  await hook(ev('ui'), created[index].subscription.id);
  await page.getByText('Your Pro subscription is active.').waitFor();
  expect((await link.count()) === 0, 'payment link still shown');
  await page.getByRole('button', {name: 'Cancel subscription'}).click();
  await acceptDialog(page);
  await page.getByText('Subscription cancelled.').waitFor();
  await page.getByText(/Access ends/).waitFor();
  expect((await page.getByRole('button', {name: 'Cancel subscription'}).count()) === 0, 'cancel still shown');
  await page.screenshot({path: '/private/tmp/claude-501/s/564550897824' + '/13-cancelled.png', fullPage: true});
});
await finish();
