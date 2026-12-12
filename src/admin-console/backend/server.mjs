import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHmac, timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import themeCatalog from '../../shared/theme-catalog.json' with {type: 'json'};

const PORT = Number(process.env.PORT || 8787);
const PUBLIC_ORIGIN = new URL(process.env.NOTESTREAM_PUBLIC_ORIGIN || `http://localhost:${PORT}`).origin;
const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID;
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
const plans = {monthly: process.env.RAZORPAY_MONTHLY_PLAN_ID, yearly: process.env.RAZORPAY_YEARLY_PLAN_ID};
// Razorpay subscriptions need a fixed cycle count: ten years of either interval.
const cycles = {monthly: 120, yearly: 10};
// Razorpay status to the status the database understands. Only `active` grants Pro.
const statuses = {
  created: 'incomplete',
  authenticated: 'incomplete',
  active: 'active',
  pending: 'past_due',
  halted: 'unpaid',
  paused: 'paused',
  cancelled: 'canceled',
  completed: 'canceled',
  expired: 'incomplete_expired',
};
const billingEnabled = Boolean(
  SERVICE_KEY && RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET && RAZORPAY_WEBHOOK_SECRET && plans.monthly && plans.yearly,
);
const extensionOrigins = new Set(
  (process.env.NOTESTREAM_EXTENSION_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean),
);
const secure = PUBLIC_ORIGIN.startsWith('https:');
const accessCookie = secure ? '__Host-ns-access' : 'ns-access';
const refreshCookie = secure ? '__Host-ns-refresh' : 'ns-refresh';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Must match the check constraint on notestream.theme_assignments.
const themeSkins = new Set([
  'scholar-ascent',
  'sunrise-sprint',
  'cosmic-desk',
  'gotham-noir',
  'web-verse',
  'wizarding-hall',
  'galactic-saber',
  'winterfell-frost',
  'neon-edgerunner',
  'nichirin-ember',
  'cursed-indigo',
  'matcha-sanctuary',
  'dualsense-pulse',
  'erdtree-gold',
  'leviathan-frost',
  'vice-horizon',
  'sunset-heist',
  'dark-prism',
  'heavy-chrome',
  'midnight-lofi',
]);
// Franchise-themed skins are neither listed nor assignable unless the server opts in.
const offeredThemes =
  process.env.NOTESTREAM_FRANCHISE_THEMES === '1' ? themeCatalog : themeCatalog.filter(theme => !theme.franchise);
for (const theme of themeCatalog) if (!offeredThemes.includes(theme)) themeSkins.delete(theme.id);

// Franchise themes are never sold or granted. The database enforces the same rule on notestream.themes.
const franchiseThemes = new Set(['gotham-noir', 'web-verse', 'leviathan-frost', 'dark-prism']);

function sellableThemeOf(value) {
  if (!themeSkins.has(value) || franchiseThemes.has(value))
    throw new RequestError(400, 'Choose a theme that can be sold.');
  return value;
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const assets = new Map([
  ['/', ['src/admin-console/ui/index.html', 'text/html; charset=utf-8']],
  ['/foundation.css', ['src/shared/design-system/foundation.css', 'text/css; charset=utf-8']],
  ['/dialog.js', ['src/shared/design-system/dialog.js', 'text/javascript; charset=utf-8']],
  ['/search.js', ['src/shared/design-system/search.js', 'text/javascript; charset=utf-8']],
  ['/select.css', ['src/shared/design-system/select.css', 'text/css; charset=utf-8']],
  ['/select.js', ['src/shared/design-system/select.js', 'text/javascript; charset=utf-8']],
  ['/chart.js', ['src/shared/design-system/chart.js', 'text/javascript; charset=utf-8']],
  ['/themes.css', ['src/shared/design-system/themes.css', 'text/css; charset=utf-8']],
  ['/theme.js', ['src/admin-console/ui/js/theme.js', 'text/javascript; charset=utf-8']],
  ['/app.css', ['src/admin-console/ui/css/app.css', 'text/css; charset=utf-8']],
  ['/app.js', ['src/admin-console/ui/js/app.js', 'text/javascript; charset=utf-8']],
  ['/brand.png', ['src/shared/icons/notestream-128.png', 'image/png']],
]);

async function upstream(url, {headers, body, method = 'POST'}) {
  const response = await fetch(url, {method, headers, body, signal: AbortSignal.timeout(12000)});
  const text = await response.text();
  let result;
  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    throw new RequestError(502, 'The upstream service returned an invalid response.');
  }
  return {response, result};
}

async function supabase(path, {token, data, method = 'POST', service = false} = {}) {
  const key = service ? SERVICE_KEY : SUPABASE_KEY;
  if (!SUPABASE_URL || !key) throw new RequestError(503, 'Supabase is not configured.');
  const headers = {apikey: key, 'content-type': 'application/json'};
  if (token || (service && !key.startsWith('sb_secret_'))) headers.authorization = `Bearer ${token || key}`;
  const {response, result} = await upstream(`${SUPABASE_URL}${path}`, {method, headers, body: JSON.stringify(data)});
  if (!response.ok) {
    console.error(
      'Supabase request failed',
      path.split('?')[0],
      response.status,
      result?.code || result?.error || result?.message || 'unknown',
    );
    if (result?.code === '42501') throw new RequestError(403, result.message);
    if (result?.code === '22023') throw new RequestError(400, result.message);
    if (['22P02', '22007', '23502', '23503', '23505', '23514'].includes(result?.code)) {
      throw new RequestError(400, 'Check the values and try again.');
    }
    if (response.status >= 500 || service) {
      console.error('Supabase error', path.split('?')[0], response.status, result?.code || '');
      throw new RequestError(502, 'Supabase could not complete this request.');
    }
    throw new RequestError(
      response.status,
      result?.msg || result?.message || result?.error_description || 'Account request failed.',
    );
  }
  return result;
}

function rpc(name, data, token, service = false) {
  return supabase(`/rest/v1/rpc/ns_${name}`, {data, token, service});
}

async function razorpay(path, data) {
  if (!billingEnabled) throw new RequestError(503, 'Online billing is not configured.');
  const headers = {
    authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64')}`,
  };
  if (data) headers['content-type'] = 'application/json';
  const {response, result} = await upstream(`https://api.razorpay.com/v1/${path}`, {
    method: data ? 'POST' : 'GET',
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok) {
    console.error('Razorpay error', response.status, result?.error?.code || '');
    throw new RequestError(502, 'The payment service could not complete this request.');
  }
  return result;
}

export function verifyRazorpaySignature(raw, signature, secret) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(signature || '')) return false;
  return timingSafeEqual(createHmac('sha256', secret).update(raw).digest(), Buffer.from(signature, 'hex'));
}

async function syncSubscription(subscription, event, observation, cancelling = false) {
  const attempt = subscription.notes?.notestream_attempt;
  const status = statuses[subscription.status];
  if (!uuid.test(attempt || '')) return;
  if (!status || !subscription.plan_id) throw new RequestError(422, 'Subscription is missing billing state.');
  // Nothing has been charged yet, so there is no paid period to record.
  if (status === 'incomplete' && !subscription.current_end) return;
  const periodEnd = subscription.current_end || subscription.ended_at || Math.floor(Date.now() / 1000);
  await rpc(
    'sync_subscription',
    {
      p_event: event,
      p_attempt: attempt,
      p_price: subscription.plan_id,
      p_subscription: subscription.id,
      p_customer: subscription.customer_id || '',
      p_status: status,
      p_period_end: new Date(periodEnd * 1000).toISOString(),
      p_cancel: cancelling,
      p_observation: observation,
    },
    undefined,
    true,
  );
}

async function webhook(req) {
  const raw = await readBody(req, 1024 * 1024);
  if (!verifyRazorpaySignature(raw, req.headers['x-razorpay-signature'], RAZORPAY_WEBHOOK_SECRET)) {
    throw new RequestError(400, 'Invalid webhook signature.');
  }
  const event = decodeJson(raw);
  const eventId = req.headers['x-razorpay-event-id'];
  const subscriptionId = event.payload?.subscription?.entity?.id;
  if (!eventId || !event.event?.startsWith('subscription.') || !/^sub_\w+$/.test(subscriptionId || ''))
    return {received: true};
  const observation = await rpc('billing_observation', {}, undefined, true);
  // Webhooks can arrive out of order, so the current state is read from Razorpay.
  await syncSubscription(await razorpay(`subscriptions/${subscriptionId}`), eventId, observation);
  return {received: true};
}

function cookie(name, value, age) {
  return `${name}=${value}; Max-Age=${age}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

function sessionResult(res, session, isExtension) {
  if (isExtension) return {accessToken: session.access_token, refreshToken: session.refresh_token};
  res.setHeader('Set-Cookie', [
    cookie(accessCookie, session.access_token, Math.min(3600, session.expires_in || 3600)),
    cookie(refreshCookie, session.refresh_token, 30 * 86400),
  ]);
  return {signedIn: true};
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
  } catch {
    /* The request error below covers malformed input. */
  }
  throw new RequestError(400, 'A JSON object is required.');
}

function uuidOf(value, message) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new RequestError(400, message);
  return value;
}

function inviteLink(token) {
  return `${PUBLIC_ORIGIN}/#invite=${token}`;
}

const consoleOperations = {
  '/api/workspace': ['workspace', data => ({p_workspace: data.id})],
  '/api/workspace/action': [
    'workspace_action',
    data => ({p_workspace: data.id, p_action: data.action, p_data: data.values}),
  ],
  '/api/admin/directory': ['directory', data => ({p_search: data.search, p_kind: data.kind, p_offset: data.offset})],
  '/api/admin/activity': ['activity_series', data => ({p_days: data.days || 30})],
  '/api/admin/activity-feed': [
    'activity',
    data => ({p_kind: data.kind, p_day: data.day || '', p_limit: data.limit, p_offset: data.offset}),
  ],
  '/api/admin/catalog': ['catalog_toggle', data => ({p_feature: data.feature, p_enabled: data.enabled})],
  '/api/admin/plan': ['catalog_plan', data => ({p_feature: data.feature, p_free: data.free})],
};

async function billingAction(path, data, token) {
  if (!billingEnabled) throw new RequestError(503, 'Online billing is not configured.');
  const account = await rpc('account', {}, token);
  const workspace = account.workspaces.find(
    item => item.id === data.id && item.kind === 'personal' && item.role === 'owner',
  );
  if (!workspace) throw new RequestError(403, 'Personal workspace ownership required.');
  if (path === '/api/billing/cancel') {
    const current = await rpc(
      'billing_subscription',
      {p_workspace: workspace.id, p_user: account.userId},
      undefined,
      true,
    );
    if (!current || ['canceled', 'incomplete_expired'].includes(current.status)) {
      throw new RequestError(409, 'There is no subscription to cancel.');
    }
    const observation = await rpc('billing_observation', {}, undefined, true);
    // A paid cycle runs to its end. Without one (failed or paused payments) the subscription ends now.
    const subscription = await razorpay(`subscriptions/${current.id}/cancel`, {
      cancel_at_cycle_end: current.status === 'active',
    });
    await syncSubscription(subscription, `cancel_${current.id}_${observation}`, observation, true);
    return {cancelled: true};
  }
  const price = Object.hasOwn(plans, data.interval) && plans[data.interval];
  if (!price) throw new RequestError(400, 'Choose monthly or annual billing.');
  let attempt = await rpc(
    'checkout_attempt',
    {
      p_workspace: workspace.id,
      p_user: account.userId,
      p_price: price,
    },
    undefined,
    true,
  );
  if (!attempt.checkout_url) {
    const subscription = await razorpay('subscriptions', {
      plan_id: attempt.price_id,
      total_count: cycles[data.interval],
      notes: {notestream_attempt: attempt.id},
      // The payment page stops working when the attempt does, so an old tab cannot start a second subscription.
      expire_by: Math.floor(Date.parse(attempt.expires_at) / 1000),
    });
    if (!subscription.short_url) throw new RequestError(502, 'The payment service did not return a payment page.');
    attempt = await rpc(
      'checkout_link',
      {
        p_attempt: attempt.id,
        p_subscription: subscription.id,
        p_url: subscription.short_url,
      },
      undefined,
      true,
    );
  }
  return {url: attempt.checkout_url};
}

async function api(req, res, path, isExtension) {
  if (req.method === 'GET' && path === '/api/config') {
    return {configured: Boolean(SUPABASE_URL && SUPABASE_KEY), billingEnabled};
  }
  if (req.method !== 'POST') throw new RequestError(405, 'Method not allowed.');
  const data = decodeJson(await readBody(req));
  const token = accessOf(req, isExtension);
  if (path === '/api/auth/start') {
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      throw new RequestError(400, 'Enter a valid email address.');
    await supabase('/auth/v1/otp', {data: {email, create_user: true}});
    return {sent: true};
  }
  if (path === '/api/auth/verify') {
    if (!/^\d{6}$/.test(data.code || '') || typeof data.email !== 'string')
      throw new RequestError(400, 'Enter the six-digit code.');
    const session = await supabase('/auth/v1/verify', {
      data: {email: data.email.trim().toLowerCase(), token: data.code, type: 'email'},
    });
    return sessionResult(res, session, isExtension);
  }
  if (path === '/api/auth/refresh') {
    const refresh = isExtension ? data.refreshToken : cookiesOf(req)[refreshCookie];
    if (!refresh) throw new RequestError(401, 'Sign in to continue.');
    const session = await supabase('/auth/v1/token?grant_type=refresh_token', {data: {refresh_token: refresh}});
    return sessionResult(res, session, isExtension);
  }
  if (path === '/api/auth/logout') {
    if (!isExtension) clearSession(res);
    if (token) {
      try {
        await supabase('/auth/v1/logout?scope=local', {token});
      } catch (error) {
        if (error.status !== 401 && error.status !== 403) throw error;
      }
    }
    return {signedOut: true};
  }
  if (!token) throw new RequestError(401, 'Sign in to continue.');
  if (path === '/api/account') return rpc('account', {}, token);
  if (path === '/api/account/personal') return {id: await rpc('personal_workspace', {}, token)};
  if (path === '/api/account/theme') {
    const workspace = uuidOf(data.workspace, 'Choose a valid workspace.');
    return rpc('assigned_theme', {p_workspace: workspace}, token);
  }
  if (path === '/api/account/themes') {
    return rpc('workspace_themes', {p_workspace: uuidOf(data.workspace, 'Choose a valid workspace.')}, token);
  }
  if (isExtension) throw new RequestError(404, 'Endpoint not found.');
  if (path === '/api/auth/mfa/factors') {
    const user = await supabase('/auth/v1/user', {token, method: 'GET'});
    const existing = Array.isArray(user.factors)
      ? user.factors.find(item => item.factor_type === 'totp' && item.friendly_name === 'NoteStream')
      : undefined;
    if (existing?.status === 'verified') return existing;
    if (existing?.id) {
      await supabase(`/auth/v1/factors/${existing.id}`, {token, method: 'DELETE'});
    }
    const factor = await supabase('/auth/v1/factors', {
      token,
      data: {factor_type: 'totp', friendly_name: 'NoteStream'},
    });
    const svg = factor.totp?.qr_code;
    if (typeof svg === 'string' && svg.trimStart().startsWith('<')) {
      factor.totp.qr_code = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    }
    return factor;
  }
  if (path === '/api/auth/mfa/user') return supabase('/auth/v1/user', {token, method: 'GET'});
  if (path === '/api/auth/mfa/verify') {
    if (!uuid.test(data.id || '') || !/^\d{6}$/.test(data.code || ''))
      throw new RequestError(400, 'Enter a valid authenticator code.');
    const challenge = await supabase(`/auth/v1/factors/${data.id}/challenge`, {token, data: {}});
    const session = await supabase(`/auth/v1/factors/${data.id}/verify`, {
      token,
      data: {challenge_id: challenge.id, code: data.code},
    });
    return sessionResult(res, session, false);
  }
  if (path === '/api/catalog') return rpc('catalog', {}, token);
  if (path === '/api/invite/accept') {
    if (!/^[a-f0-9]{64}$/.test(data.token || '')) throw new RequestError(400, 'This invitation link is invalid.');
    return {id: await rpc('accept_invite', {p_token: data.token}, token)};
  }
  if (path === '/api/invite') {
    const invite = await rpc('issue_invite', {p_workspace: data.id, p_email: data.email, p_role: data.role}, token);
    return {inviteUrl: inviteLink(invite)};
  }
  if (path === '/api/admin/company') {
    const result = await rpc(
      'create_company',
      {p_name: data.name, p_email: data.email, p_contract: data.contract},
      token,
    );
    return {id: result.id, inviteUrl: inviteLink(result.token)};
  }
  if (path === '/api/admin/theme') {
    const workspace = uuidOf(data.workspace, 'Choose a valid workspace.');
    // A null user sets the workspace default. A null skin clears the row it targets.
    const user = data.user === null ? null : uuidOf(data.user, 'Choose a valid member.');
    if (data.skin !== null && !themeSkins.has(data.skin)) throw new RequestError(400, 'Choose a valid theme.');
    const locked = data.locked ?? false;
    if (typeof locked !== 'boolean') throw new RequestError(400, 'Locked must be true or false.');
    await rpc('theme_assign', {p_workspace: workspace, p_user: user, p_skin: data.skin, p_locked: locked}, token);
    return {saved: true};
  }
  if (path === '/api/admin/theme-catalog') return rpc('theme_catalog', {}, token);
  if (path === '/api/admin/theme-plan') {
    const theme = sellableThemeOf(data.theme);
    const {available, free, pro} = data;
    if ([available, free, pro].some(flag => typeof flag !== 'boolean')) {
      throw new RequestError(400, 'Available, Free and Pro must be true or false.');
    }
    await rpc('theme_plan', {p_theme: theme, p_available: available, p_free: free, p_pro: pro}, token);
    return {saved: true};
  }
  if (path === '/api/admin/theme-grant') {
    const workspace = uuidOf(data.workspace, 'Choose a valid workspace.');
    const theme = sellableThemeOf(data.theme);
    // Null removes the override, so the workspace follows its plan again.
    if (data.granted !== null && typeof data.granted !== 'boolean')
      throw new RequestError(400, 'Granted must be true, false or null.');
    await rpc('theme_grant', {p_workspace: workspace, p_theme: theme, p_granted: data.granted}, token);
    return {saved: true};
  }
  if (path === '/api/admin/themes') {
    return rpc('theme_assignments', {p_workspace: uuidOf(data.workspace, 'Choose a valid workspace.')}, token);
  }
  if (Object.hasOwn(consoleOperations, path)) {
    const [name, toParams] = consoleOperations[path];
    return rpc(name, toParams(data), token);
  }
  if (path === '/api/billing/checkout' || path === '/api/billing/cancel') return billingAction(path, data, token);
  throw new RequestError(404, 'Endpoint not found.');
}

function json(res, status, result) {
  res.writeHead(status, {'content-type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify(result));
}

const server = createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('cache-control', 'no-store');
  res.setHeader(
    'content-security-policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  );
  const origin = req.headers.origin;
  const isExtension = extensionOrigins.has(origin);
  try {
    const path = new URL(req.url, PUBLIC_ORIGIN).pathname;
    if (path === '/healthz') return json(res, 200, {ok: true});
    // Signed-out extensions read this before they have any host permission, so any origin may. It carries no user data.
    if (path === '/api/plans/free' && req.method === 'GET') {
      res.setHeader('access-control-allow-origin', '*');
      return json(res, 200, {features: await rpc('free_features', {})});
    }
    if (path === '/api/plans/themes' && req.method === 'GET') {
      res.setHeader('access-control-allow-origin', '*');
      return json(res, 200, {themes: await rpc('free_themes', {})});
    }
    if (path === '/api/billing/webhook' && req.method === 'POST') return json(res, 200, await webhook(req));
    if (path.startsWith('/api/')) {
      if (isExtension) {
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'Origin');
        res.setHeader('access-control-allow-headers', 'content-type, authorization');
        res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
      }
      if (req.method === 'OPTIONS' && isExtension) {
        res.writeHead(204);
        return res.end();
      }
      if (req.method === 'POST' && origin !== PUBLIC_ORIGIN && !isExtension)
        throw new RequestError(403, 'Origin not authorized.');
      return json(res, 200, await api(req, res, path, isExtension));
    }
    if (path === '/theme-catalog.json' && req.method === 'GET') return json(res, 200, offeredThemes);
    const asset = assets.get(path);
    if (!asset || req.method !== 'GET') throw new RequestError(404, 'Page not found.');
    const content = await readFile(new URL(`../../../${asset[0]}`, import.meta.url));
    res.writeHead(200, {'content-type': asset[1]});
    res.end(content);
  } catch (error) {
    if (!error.status) console.error(error.name, error.code || error.cause?.code || '');
    if (!res.destroyed)
      json(res, error.status || 500, {
        error: error.status ? error.message : 'The server could not complete this request.',
      });
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(PORT, '0.0.0.0', () => console.log(`NoteStream Console listens on :${PORT}`));
}

export {server};
