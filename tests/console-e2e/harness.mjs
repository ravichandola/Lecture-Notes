// Shared setup for the browser flows. The console server runs in this process against the local Supabase stack,
// with only api.razorpay.com faked, so the Docker console and the secrets in .env.saas stay untouched.
import {execFileSync} from 'node:child_process';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

export const PORT = 8799;
export const BASE = `http://localhost:${PORT}`;
export const WEBHOOK_SECRET = 'whsec_local_fake';
const root = fileURLToPath(new URL('../..', import.meta.url));
const extensionDir = process.env.NS_E2E_EXTENSION;
if (!extensionDir) throw new Error('Run these flows with: npm run test:saas:e2e');
export const shots = await mkdtemp(join(tmpdir(), 'notestream-saas-'));
export const run = Date.now().toString(36);
export const mail = who => `flow-${who}-${run}@example.test`;
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const day = offset => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
export const expect = (ok, message) => {
  if (!ok) throw new Error(message);
};
export const sql = query =>
  execFileSync('docker', ['exec', 'supabase_db_notestream', 'psql', '-U', 'postgres', '-d', 'postgres', '-Atc', query])
    .toString()
    .trim();

// Faked Razorpay: just the subscription calls the console makes.
export const created = [];
export const cancels = [];
const subscriptions = new Map();
const nowSeconds = () => Math.floor(Date.now() / 1000);
export const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const target = new URL(url);
  if (target.hostname !== 'api.razorpay.com') return realFetch(url, options);
  const data = options.body ? JSON.parse(options.body) : null;
  const reply = body => new Response(JSON.stringify(body), {status: 200});
  const [, , , id, action] = target.pathname.split('/');
  if (!id) {
    const subscription = {
      id: `sub_${run}${created.length}`,
      status: 'created',
      plan_id: data.plan_id,
      notes: data.notes,
      current_end: null,
      short_url: `https://rzp.example/${created.length}`,
    };
    created.push({data, subscription});
    subscriptions.set(subscription.id, subscription);
    return reply(subscription);
  }
  const subscription = subscriptions.get(id);
  if (!subscription) return new Response('{"error":{"code":"BAD_REQUEST_ERROR"}}', {status: 400});
  if (action === 'cancel') {
    cancels.push(data.cancel_at_cycle_end);
    if (!data.cancel_at_cycle_end) subscription.status = 'cancelled';
  }
  return reply(subscription);
};
export const setSubscription = (index, status) =>
  Object.assign(created[index].subscription, {status, current_end: nowSeconds() + 30 * 86400});

export async function webhook(eventId, subscriptionId, type = 'subscription.charged', secret = WEBHOOK_SECRET) {
  const body = JSON.stringify({event: type, payload: {subscription: {entity: {id: subscriptionId}}}});
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  const response = await realFetch(`${BASE}/api/billing/webhook`, {
    method: 'POST',
    headers: {'x-razorpay-signature': signature, 'x-razorpay-event-id': eventId},
    body,
  });
  return response.status;
}

const extensionArgs = [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`];
export async function launchExtension(managedWorkspace) {
  const context = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), 'notestream-profile-')), {
    channel: 'chromium',
    headless: true,
    viewport: {width: 420, height: 800},
    args: extensionArgs,
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  // A real managed policy needs an OS-level profile, so the policy read is stubbed in the page.
  if (managedWorkspace) {
    await context.addInitScript(id => {
      if (globalThis.chrome?.storage?.managed) chrome.storage.managed.get = async () => ({companyWorkspaceId: id});
    }, managedWorkspace);
  }
  return {context, origin: `chrome-extension://${new URL(worker.url()).host}`};
}

// The server reads its configuration on import, and it must allow the extension's origin.
const probe = await launchExtension();
export const EXT = probe.origin;
await probe.context.close();
process.loadEnvFile(join(root, '.env.saas'));
Object.assign(process.env, {
  NOTESTREAM_PUBLIC_ORIGIN: BASE,
  NOTESTREAM_EXTENSION_ORIGINS: EXT,
  SUPABASE_URL: 'http://127.0.0.1:55321',
  RAZORPAY_KEY_ID: 'rzp_test_fake',
  RAZORPAY_KEY_SECRET: 'fake',
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  RAZORPAY_MONTHLY_PLAN_ID: 'plan_monthly_fake',
  RAZORPAY_YEARLY_PLAN_ID: 'plan_yearly_fake',
});
const {server} = await import('../../src/admin-console/backend/server.mjs');
server.listen(PORT);
await once(server, 'listening');
export const browser = await chromium.launch({channel: 'chromium'});

let failed = 0;
const problems = [];
export async function step(name, action) {
  try {
    const note = await action();
    console.log('PASS', name, note ? `— ${note}` : '');
  } catch (error) {
    failed++;
    console.log('FAIL', name, '—', error.message.split('\n')[0]);
  }
}
export function watch(page, label) {
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => problems.push(`${label}: ${error.message}`));
}
export async function finish() {
  await browser.close();
  server.close();
  if (problems.length) console.log(problems.join('\n'));
  console.log('failed:', failed, '· screenshots:', shots);
  process.exit(failed || problems.length ? 1 : 0);
}

const mailbox = email => `http://localhost:55324/api/v1/search?query=${encodeURIComponent('to:' + email)}`;
/** Drop older messages for an address, so a stale code is never read. */
export const clearMail = email => realFetch(mailbox(email), {method: 'DELETE'});
export async function otp(email) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const list = await (await realFetch(mailbox(email))).json();
    if (list.messages?.length) {
      const message = await (await realFetch(`http://localhost:55324/api/v1/message/${list.messages[0].ID}`)).json();
      const code = message.Text.match(/\b\d{6}\b/)?.[0];
      if (code) return code;
    }
    await sleep(500);
  }
  throw new Error(`no code email for ${email}`);
}

function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret.replace(/=+$/, '').toUpperCase()]
    .map(char => alphabet.indexOf(char).toString(2).padStart(5, '0'))
    .join('');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hmac = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2))))
    .update(counter)
    .digest();
  return String((hmac.readUInt32BE(hmac.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}

export async function consoleUser(label, url = BASE) {
  const page = await (await browser.newContext({viewport: {width: 1280, height: 900}})).newPage();
  watch(page, label);
  await page.goto(url);
  return page;
}
export async function login(page, email) {
  await page.getByLabel('Email address').fill(email);
  await clearMail(email);
  await page.getByRole('button', {name: 'Send code'}).click();
  await page.getByLabel('Verification code').waitFor();
  await page.getByLabel('Verification code').fill(await otp(email));
  await page.getByRole('button', {name: 'Verify and sign in'}).click();
  await page.locator('.shell').waitFor();
}
/** Sign in, enroll this user as a platform operator and pass MFA. */
export async function operator() {
  const page = await consoleUser('operator');
  await login(page, mail('op'));
  sql(`insert into notestream.operators(user_id) select id from auth.users where email='${mail('op')}'`);
  await page.reload();
  await page.getByRole('button', {name: 'Verify MFA'}).click();
  const secret = (await page.locator('.card code').first().innerText()).trim();
  await page.getByLabel('Authenticator code').fill(totp(secret));
  await page.getByRole('button', {name: 'Verify authenticator'}).click();
  await page.getByRole('button', {name: 'Workspaces', exact: true}).click();
  return page;
}
export async function createCompany(page, name, seats) {
  await page.getByRole('button', {name: '+ New company'}).click();
  await page.getByLabel('Company name').fill(name);
  await page.getByLabel('Owner email').fill(mail('owner'));
  await page.getByLabel('Contract reference').fill(name);
  await page.getByLabel('Seat limit').fill(String(seats));
  await page.getByLabel('Amount in minor units').fill('1250000');
  await page.getByLabel('Currency code').fill('INR');
  await page.getByLabel('Start date (UTC)').fill(day(-1));
  await page.getByLabel('Access ends at start of (UTC)').fill(day(365));
  for (const box of await page.locator('input[name=grants]').all()) await box.check();
  await page.getByRole('button', {name: 'Create company'}).click();
  return page.getByLabel('Invitation link').inputValue();
}
export async function openWorkspace(page, name, tab) {
  await page.getByRole('button', {name: 'Workspaces', exact: true}).click();
  await page.getByLabel('Search workspaces').fill(name);
  await page
    .getByRole('row', {name: new RegExp(name)})
    .getByRole('button')
    .click();
  if (tab) await page.getByRole('button', {name: tab, exact: true}).click();
}

export const acceptDialog = page => page.locator('dialog.ns-dialog button[value=ok]').click();
export async function openAccessGroup(page, label) {
  const group = page.locator('details.catalog-group', {has: page.locator(`select[aria-label="${label} override"]`)});
  await group.waitFor();
  if (!(await group.evaluate(el => el.open))) await group.locator('summary').click();
}
export async function setOverride(page, label, value) {
  await openAccessGroup(page, label);
  await page.getByLabel(`${label} override`).selectOption(value);
}
export async function openCatalogGroup(page, label) {
  await page.getByRole('button', {name: 'Product catalog'}).click();
  const group = page.locator('details.catalog-group', {has: page.locator('h3', {hasText: label})});
  if (!(await group.evaluate(el => el.open))) await group.locator('summary').click();
}

/** Open the side panel and sign in, from Settings or from the blocked-access screen. */
export async function panelSignIn(page, email, gated = false) {
  if (!gated) {
    await page.locator('#settings > summary').click();
    await page.getByText('NoteStream account', {exact: true}).click();
  }
  await page.getByLabel('Email address').fill(email);
  await clearMail(email);
  await page.getByRole('button', {name: 'Send sign-in code'}).click();
  await page.getByLabel(/Code sent to/).fill(await otp(email));
  await page.getByRole('button', {name: 'Verify and sign in'}).click();
  await sleep(3000);
  if (!gated)
    expect(await page.evaluate(() => document.querySelector('#settings').open), 'settings menu closed after sign-in');
  // Signed-out users also see the Free product, so prove the account is really signed in.
  await page.getByText(email, {exact: true}).first().waitFor({state: 'attached'});
}
