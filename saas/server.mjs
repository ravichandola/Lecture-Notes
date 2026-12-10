import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const PORT = Number(process.env.PORT || 8787);
const PUBLIC_ORIGIN = new URL(process.env.NOTESTREAM_PUBLIC_ORIGIN || `http://localhost:${PORT}`).origin;
const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const STRIPE_KEY = process.env.STRIPE_SECRET_KEY;
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const prices = { monthly: process.env.STRIPE_MONTHLY_PRICE_ID, yearly: process.env.STRIPE_YEARLY_PRICE_ID };
const billingEnabled = Boolean(SERVICE_KEY && STRIPE_KEY && STRIPE_WEBHOOK_SECRET && prices.monthly && prices.yearly);
const extensionOrigins = new Set((process.env.NOTESTREAM_EXTENSION_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean));
const secure = PUBLIC_ORIGIN.startsWith('https:');
const accessCookie = secure ? '__Host-ns-access' : 'ns-access';
const refreshCookie = secure ? '__Host-ns-refresh' : 'ns-refresh';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/foundation.css', ['../../shared/design-system/foundation.css', 'text/css; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/brand.png', ['../../icons/notestream-128.png', 'image/png']],
]);

async function upstream(url, { headers, body, method = 'POST' }) {
  const response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(12000) });
  const text = await response.text();
  let result;
  try { result = text ? JSON.parse(text) : null; }
  catch { throw new RequestError(502, 'The upstream service returned an invalid response.'); }
  return { response, result };
}

async function supabase(path, { token, data, method = 'POST', service = false } = {}) {
  const key = service ? SERVICE_KEY : SUPABASE_KEY;
  if (!SUPABASE_URL || !key) throw new RequestError(503, 'Supabase is not configured.');
  const headers = { apikey: key, 'content-type': 'application/json' };
  if (token || (service && !key.startsWith('sb_secret_'))) headers.authorization = `Bearer ${token || key}`;
  const { response, result } = await upstream(`${SUPABASE_URL}${path}`, { method, headers, body: JSON.stringify(data) });
  if (!response.ok) {
    console.error('Supabase request failed', path.split('?')[0], response.status, result?.code || result?.error || result?.message || 'unknown');
    if (result?.code === '42501') throw new RequestError(403, result.message);
    if (result?.code === '22023') throw new RequestError(400, result.message);
    if (['22P02', '22007', '23502', '23503', '23505', '23514'].includes(result?.code)) {
      throw new RequestError(400, 'Check the values and try again.');
    }
    if (response.status >= 500 || service) {
      console.error('Supabase error', path.split('?')[0], response.status, result?.code || '');
      throw new RequestError(502, 'Supabase could not complete this request.');
    }
    throw new RequestError(response.status, result?.msg || result?.message || result?.error_description || 'Account request failed.');
  }
  return result;
}

function rpc(name, data, token, service = false) {
  return supabase(`/rest/v1/rpc/ns_${name}`, { data, token, service });
}

async function stripe(path, params, idempotencyKey) {
  if (!billingEnabled) throw new RequestError(503, 'Online billing is not configured.');
  const headers = { authorization: `Bearer ${STRIPE_KEY}`, 'stripe-version': '2025-04-30.basil' };
  if (params) headers['content-type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  const { response, result } = await upstream(`https://api.stripe.com/v1/${path}`, {
    method: params ? 'POST' : 'GET', headers, body: params ? new URLSearchParams(params) : undefined,
  });
  if (!response.ok) {
    console.error('Stripe error', response.status, result?.error?.code || result?.error?.type || '');
    throw new RequestError(502, 'The billing provider could not complete this request.');
  }
  return result;
}

export function verifyStripeSignature(raw, header, secret, now = Date.now()) {
  if (!secret || typeof header !== 'string') return false;
  const parts = header.split(',').map(part => part.trim().split('='));
  const timestamp = parts.find(([key]) => key === 't')?.[1];
  if (!/^\d+$/.test(timestamp || '') || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const valid = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest();
  return parts.some(([key, value]) => key === 'v1' && /^[a-f0-9]{64}$/i.test(value || '') &&
    timingSafeEqual(valid, Buffer.from(value, 'hex')));
}

async function webhook(req) {
  const raw = await readBody(req, 1024 * 1024);
  if (!verifyStripeSignature(raw, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET)) {
    throw new RequestError(400, 'Invalid webhook signature.');
  }
  const event = decodeJson(raw);
  const subscriptionId = event.data?.object?.id;
  if (!event.type?.startsWith('customer.subscription.') || !/^sub_[\w]+$/.test(subscriptionId || '')) return { received: true };
  const observation = await rpc('billing_observation', {}, undefined, true);
  const subscription = await stripe(`subscriptions/${subscriptionId}`);
  const attempt = subscription.metadata?.notestream_attempt;
  if (!uuid.test(attempt || '')) return { received: true };
  const item = subscription.items?.data?.[0];
  if (!item?.price?.id || !Number.isFinite(item.current_period_end) || !subscription.customer || !subscription.status) {
    throw new RequestError(422, 'Subscription is missing billing state.');
  }
  const periodEnd = Math.min(item.current_period_end, subscription.cancel_at || Infinity);
  await rpc('sync_subscription', {
    p_event: event.id, p_attempt: attempt, p_price: item.price.id, p_subscription: subscriptionId,
    p_customer: subscription.customer, p_status: subscription.status,
    p_period_end: new Date(periodEnd * 1000).toISOString(),
    p_cancel: Boolean(subscription.cancel_at_period_end || subscription.cancel_at), p_observation: observation,
  }, undefined, true);
  return { received: true };
}

function cookie(name, value, age) {
  return `${name}=${value}; Max-Age=${age}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

function sessionResult(res, session, isExtension) {
  if (isExtension) return { accessToken: session.access_token, refreshToken: session.refresh_token };
  res.setHeader('Set-Cookie', [cookie(accessCookie, session.access_token, Math.min(3600, session.expires_in || 3600)),
    cookie(refreshCookie, session.refresh_token, 30 * 86400)]);
  return { signedIn: true };
}

function clearSession(res) {
  res.setHeader('Set-Cookie', [cookie(accessCookie, '', 0), cookie(refreshCookie, '', 0)]);
}

function cookiesOf(req) {
  return Object.fromEntries((req.headers.cookie || '').split(/;\s*/).map(entry => entry.split(/=(.*)/s).slice(0, 2)));
}

function accessOf(req, isExtension) {
  return isExtension ? req.headers.authorization?.match(/^Bearer ([^ ]+)$/)?.[1] : cookiesOf(req)[accessCookie];
}

async function readBody(req, limit = 32768) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw new RequestError(413, 'Request body is too large.');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function decodeJson(raw) {
  try {
    const data = JSON.parse(raw.length ? raw : '{}');
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* The request error below covers malformed input. */ }
  throw new RequestError(400, 'A JSON object is required.');
}

function inviteLink(token) {
  return `${PUBLIC_ORIGIN}/#invite=${token}`;
}

const consoleOperations = {
  '/api/workspace': ['workspace', data => ({ p_workspace: data.id })],
  '/api/workspace/action': ['workspace_action', data => ({ p_workspace: data.id, p_action: data.action, p_data: data.values })],
  '/api/admin/directory': ['directory', data => ({ p_search: data.search, p_kind: data.kind, p_offset: data.offset })],
  '/api/admin/catalog': ['catalog_toggle', data => ({ p_feature: data.feature, p_enabled: data.enabled })],
};

async function billingAction(path, data, token) {
  if (!billingEnabled) throw new RequestError(503, 'Online billing is not configured.');
  const account = await rpc('account', {}, token);
  const workspace = account.workspaces.find(item => item.id === data.id && item.kind === 'personal' && item.role === 'owner');
  if (!workspace) throw new RequestError(403, 'Personal workspace ownership required.');
  if (path === '/api/billing/portal') {
    const customer = await rpc('billing_customer', { p_workspace: workspace.id, p_user: account.userId }, undefined, true);
    if (!customer) throw new RequestError(409, 'This account does not have a billing profile yet.');
    const portal = await stripe('billing_portal/sessions', { customer, return_url: `${PUBLIC_ORIGIN}/#account` });
    return { url: portal.url };
  }
  const price = Object.hasOwn(prices, data.interval) && prices[data.interval];
  if (!price) throw new RequestError(400, 'Choose monthly or annual billing.');
  const attempt = await rpc('checkout_attempt', {
    p_workspace: workspace.id, p_user: account.userId, p_price: price,
  }, undefined, true);
  const checkout = await stripe('checkout/sessions', {
    mode: 'subscription', 'line_items[0][price]': attempt.price_id, 'line_items[0][quantity]': '1',
    'subscription_data[metadata][notestream_attempt]': attempt.id,
    client_reference_id: attempt.id, success_url: `${PUBLIC_ORIGIN}/#billing-return`, cancel_url: `${PUBLIC_ORIGIN}/#account`,
    ...(attempt.customer ? { customer: attempt.customer } : {}),
  }, `notestream-checkout-${attempt.id}`);
  if (!checkout.url) throw new RequestError(409, 'Checkout is being processed. Refresh your account shortly.');
  return { url: checkout.url };
}

async function api(req, res, path, isExtension) {
  if (req.method === 'GET' && path === '/api/config') {
    return { configured: Boolean(SUPABASE_URL && SUPABASE_KEY), billingEnabled };
  }
  if (req.method !== 'POST') throw new RequestError(405, 'Method not allowed.');
  const data = decodeJson(await readBody(req));
  const token = accessOf(req, isExtension);
  if (path === '/api/auth/start') {
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new RequestError(400, 'Enter a valid email address.');
    await supabase('/auth/v1/otp', { data: { email, create_user: true } });
    return { sent: true };
  }
  if (path === '/api/auth/verify') {
    if (!/^\d{6}$/.test(data.code || '') || typeof data.email !== 'string') throw new RequestError(400, 'Enter the six-digit code.');
    const session = await supabase('/auth/v1/verify', { data: { email: data.email.trim().toLowerCase(), token: data.code, type: 'email' } });
    return sessionResult(res, session, isExtension);
  }
  if (path === '/api/auth/refresh') {
    const refresh = isExtension ? data.refreshToken : cookiesOf(req)[refreshCookie];
    if (!refresh) throw new RequestError(401, 'Sign in to continue.');
    const session = await supabase('/auth/v1/token?grant_type=refresh_token', { data: { refresh_token: refresh } });
    return sessionResult(res, session, isExtension);
  }
  if (path === '/api/auth/logout') {
    if (!isExtension) clearSession(res);
    if (token) {
      try { await supabase('/auth/v1/logout?scope=local', { token }); }
      catch (error) { if (error.status !== 401 && error.status !== 403) throw error; }
    }
    return { signedOut: true };
  }
  if (!token) throw new RequestError(401, 'Sign in to continue.');
  if (path === '/api/account') return rpc('account', {}, token);
  if (path === '/api/account/personal') return { id: await rpc('personal_workspace', {}, token) };
  if (isExtension) throw new RequestError(404, 'Endpoint not found.');
  if (path === '/api/auth/mfa/factors') {
    const user = await supabase('/auth/v1/user', { token, method: 'GET' });
    const existing = Array.isArray(user.factors)
      ? user.factors.find(item => item.factor_type === 'totp' && item.friendly_name === 'NoteStream')
      : undefined;
    if (existing?.status === 'verified') return existing;
    if (existing?.id) {
      await supabase(`/auth/v1/factors/${existing.id}`, { token, method: 'DELETE' });
    }
    const factor = await supabase('/auth/v1/factors', { token, data: { factor_type: 'totp', friendly_name: 'NoteStream' } });
    const svg = factor.totp?.qr_code;
    if (typeof svg === 'string' && svg.trimStart().startsWith('<')) {
      factor.totp.qr_code = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    }
    return factor;
  }
  if (path === '/api/auth/mfa/user') return supabase('/auth/v1/user', { token, method: 'GET' });
  if (path === '/api/auth/mfa/verify') {
    if (!uuid.test(data.id || '') || !/^\d{6}$/.test(data.code || '')) throw new RequestError(400, 'Enter a valid authenticator code.');
    const challenge = await supabase(`/auth/v1/factors/${data.id}/challenge`, { token, data: {} });
    const session = await supabase(`/auth/v1/factors/${data.id}/verify`, { token, data: { challenge_id: challenge.id, code: data.code } });
    return sessionResult(res, session, false);
  }
  if (path === '/api/catalog') return rpc('catalog', {}, token);
  if (path === '/api/invite/accept') {
    if (!/^[a-f0-9]{64}$/.test(data.token || '')) throw new RequestError(400, 'This invitation link is invalid.');
    return { id: await rpc('accept_invite', { p_token: data.token }, token) };
  }
  if (path === '/api/invite') {
    const invite = await rpc('issue_invite', { p_workspace: data.id, p_email: data.email, p_role: data.role }, token);
    return { inviteUrl: inviteLink(invite) };
  }
  if (path === '/api/admin/company') {
    const result = await rpc('create_company', { p_name: data.name, p_email: data.email, p_contract: data.contract }, token);
    return { id: result.id, inviteUrl: inviteLink(result.token) };
  }
  if (Object.hasOwn(consoleOperations, path)) {
    const [name, toParams] = consoleOperations[path];
    return rpc(name, toParams(data), token);
  }
  if (path === '/api/billing/checkout' || path === '/api/billing/portal') return billingAction(path, data, token);
  throw new RequestError(404, 'Endpoint not found.');
}

function json(res, status, result) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(result));
}

const server = createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  const origin = req.headers.origin;
  const isExtension = extensionOrigins.has(origin);
  try {
    const path = new URL(req.url, PUBLIC_ORIGIN).pathname;
    if (path === '/healthz') return json(res, 200, { ok: true });
    if (path === '/api/billing/webhook' && req.method === 'POST') return json(res, 200, await webhook(req));
    if (path.startsWith('/api/')) {
      if (isExtension) {
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'Origin');
        res.setHeader('access-control-allow-headers', 'content-type, authorization');
        res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
      }
      if (req.method === 'OPTIONS' && isExtension) { res.writeHead(204); return res.end(); }
      if (req.method === 'POST' && origin !== PUBLIC_ORIGIN && !isExtension) throw new RequestError(403, 'Origin not authorized.');
      return json(res, 200, await api(req, res, path, isExtension));
    }
    const asset = assets.get(path);
    if (!asset || req.method !== 'GET') throw new RequestError(404, 'Page not found.');
    const content = await readFile(new URL(`./public/${asset[0]}`, import.meta.url));
    res.writeHead(200, { 'content-type': asset[1] });
    res.end(content);
  } catch (error) {
    if (!error.status) console.error(error.name, error.code || error.cause?.code || '');
    if (!res.destroyed) json(res, error.status || 500, { error: error.status ? error.message : 'The server could not complete this request.' });
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(PORT, '0.0.0.0', () => console.log(`NoteStream Console listens on :${PORT}`));
}

export { server };
