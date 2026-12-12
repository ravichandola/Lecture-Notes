import { confirmDialog } from '/dialog.js';
import { SEARCH_MAX, createSearch, resultLabel } from '/search.js';

const root = document.querySelector('#app');
const notice = document.querySelector('#notice');
const state = { account: null, catalog: [], view: 'account', search: '', kind: '', offset: 0, config: {}, detailTab: 'access', openGroups: new Set(), activityFilter: 'All' };
let authEmail = '';
let invite = new URLSearchParams(location.hash.slice(1)).get('invite');
const subscribeEntry = location.hash === '#subscribe';
if (invite) sessionStorage.setItem('ns-invite', invite);
invite ||= sessionStorage.getItem('ns-invite');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const dateLabel = value => value ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)) : '—';
const dateField = value => (value || '').slice(0, 10);
const titleCase = value => String(value || '').replace(/^./, letter => letter.toUpperCase());
const brand = `<div class="brand"><img src="/brand.png" width="34" height="34" alt=""><span>NoteStream</span></div>`;
const action = (text, id, extra = '') => `<button type="button" class="ns-button ${extra.split(' ').filter(Boolean).map(tone => tone === 'primary' ? tone : `ns-button--${tone}`).join(' ')}" data-action="${id}">${text}</button>`;
const pill = (label, tone = '') => `<span class="pill ns-badge ${tone}">${escapeHtml(label)}</span>`;
const field = (label, control) => `<label class="ns-field"><span>${label}</span>${control}</label>`;
const textInput = (name, value = '', extra = '') => `<input class="ns-input" name="${name}" value="${escapeHtml(value)}" ${extra}>`;

function showNotice(message, error = false) {
  notice.textContent = message;
  notice.className = error ? 'error' : 'success';
  notice.hidden = false;
  clearTimeout(showNotice.timer);
  showNotice.timer = setTimeout(() => { notice.hidden = true; }, error ? 9500 : 4500);
}

let pendingRefresh;
async function api(path, data = {}, retry = true) {
  const response = await fetch(`/api/${path}`, {
    method: path === 'config' ? 'GET' : 'POST',
    ...(path === 'config' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }),
  });
  if (response.status === 401 && retry && !path.startsWith('auth/')) {
    pendingRefresh ||= api('auth/refresh', {}, false).finally(() => { pendingRefresh = null; });
    await pendingRefresh;
    return api(path, data, false);
  }
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

async function loadAccount() {
  try { state.account = await api('account'); }
  catch (error) { if (error.status === 401 || error.status === 400) state.account = null; else throw error; }
  if (state.account) {
    if (subscribeEntry && !state.account.workspaces.some(item => item.kind === 'personal')) {
      const { id } = await api('account/personal');
      sessionStorage.setItem('ns-workspace', id);
      state.account = await api('account');
    }
    state.catalog = await api('catalog');
    const preferred = sessionStorage.getItem('ns-workspace');
    state.active = state.account.workspaces.find(item => item.id === preferred) || state.account.workspaces[0];
  }
}

async function directory() {
  state.directory = await api('admin/directory', { search: state.search, kind: state.kind, offset: state.offset });
  state.view = 'directory';
}

async function workspace(id) {
  const detail = await api('workspace', { id });
  if (!detail) throw new Error('This workspace is unavailable.');
  if (state.detail?.id !== id) state.memberId = detail.members[0]?.id;
  state.detail = detail;
  state.view = 'detail';
}

function authScreen() {
  const available = state.config.configured;
  return `<main class="sign-in"><section class="sign-brand">${brand}<div class="sign-art" aria-hidden="true"><span></span><span></span><span></span></div><div class="sign-copy"><h1>Your NoteStream workspace</h1><p>Manage your products, members and subscription in one place.</p></div></section>
    <section class="sign-form"><div><h2>${invite ? 'Accept your invitation' : subscribeEntry ? 'Get NoteStream Pro' : 'Sign in'}</h2>
    <p class="muted">${available ? (authEmail ? `Enter the six-digit code sent to <strong>${escapeHtml(authEmail)}</strong>.` : 'We’ll send a code to your email address.') : 'Connect Supabase to enable account access.'}</p>
    ${available ? authEmail ? `<form data-form="verify">${field('Verification code', textInput('code', '', 'required pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" maxlength="6"'))}<button class="ns-button primary">Verify and sign in</button></form>${action('Use another email', 'change-email', 'quiet')}`
      : `<form data-form="email">${field('Email address', textInput('email', '', 'required type="email" autocomplete="email" placeholder="you@company.com" maxlength="254"'))}<button class="ns-button primary">Send code</button></form>` : ''}</div></section></main>`;
}

function heading(name, description = '', controls = '') {
  return `<header class="page-heading"><div><h1 tabindex="-1">${name}</h1>${description ? `<p>${description}</p>` : ''}</div>${controls}</header>`;
}

function sidebar() {
  const nav = (label, id, current, icon) => `<button class="nav-item ${current ? 'selected' : ''}" data-action="${id}" ${current ? 'aria-current="page"' : ''}><span aria-hidden="true">${icon}</span>${label}</button>`;
  const { operator } = state.account;
  return `<aside class="sidebar">${brand}<div class="console-label">${operator ? 'Admin console' : 'Account portal'}</div><nav class="side-nav" aria-label="Main navigation"><div class="nav-label">Account</div>
    ${nav('My workspace', 'account', state.view === 'account' || (state.view === 'detail' && !operator), '▦')}
    ${operator ? `<div class="nav-label">Platform</div>${nav('Workspaces', 'directory', ['directory', 'detail', 'create'].includes(state.view), '▤')}${nav('Product catalog', 'catalog', state.view === 'catalog', '◈')}${nav('Platform activity', 'activity', state.view === 'activity', '◷')}` : ''}
    </nav><div class="side-footer"><div class="avatar">${escapeHtml(state.account.email.slice(0, 1).toUpperCase())}</div><div class="identity"><strong>${escapeHtml(state.account.email)}</strong><button type="button" data-action="logout">Sign out</button></div></div></aside>`;
}

function accountView() {
  const active = state.active;
  const personal = state.account.workspaces.find(item => item.kind === 'personal');
  const access = active ? state.catalog.filter(feature => active.features.includes(feature.key)) : [];
  return `${heading('My workspace', 'View product access and manage your account.')}
    ${state.account.operatorMfaNeeded ? `<section class="callout ns-surface"><div><strong>Platform access</strong><p>Verify with your authenticator to open the operator console.</p></div>${action('Verify MFA', 'mfa', 'primary')}</section>` : ''}
    ${invite ? `<section class="callout ns-surface"><div><strong>Workspace invitation</strong><p>Accept with the email address specified in your invitation.</p></div>${action('Accept invitation', 'accept', 'primary')}</section>` : ''}
    ${active ? `<section class="card ns-surface"><div class="card-head"><div><h2>Active workspace</h2><p>Product access follows this workspace.</p></div>${pill(titleCase(active.plan), 'mint')}</div>
    ${field('Workspace', `<select class="ns-input" data-change="switch">${state.account.workspaces.map(item => `<option value="${item.id}" ${item.id === active.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select>`)}
    ${active.kind === 'company' && ['owner', 'admin'].includes(active.role) && active.status === 'active' ? action('Manage members', `workspace:${active.id}`, 'secondary') : ''}
    <h3 class="section-label">Available features</h3>${access.length ? `<div class="access-grid ns-stagger">${[...new Set(access.map(item => item.module))].map(module => `<div class="access-card ns-lift"><h4>${escapeHtml(module)}</h4><ul>${access.filter(item => item.module === module).map(item => `<li>${escapeHtml(item.label)}</li>`).join('')}</ul></div>`).join('')}</div>` : '<p class="muted">There are no active product entitlements in this workspace.</p>'}</section>`
    : `<section class="card ns-surface empty"><h2>Get started with NoteStream</h2><p>Create a personal workspace or accept your company invitation.</p>${action('Create personal workspace', 'personal', 'primary')}</section>`}
    ${active && !personal ? `<section class="card ns-surface"><h2>Personal access</h2><p>Use NoteStream independently of your company workspace.</p>${action('Create personal workspace', 'personal', 'secondary')}</section>` : ''}
    ${personal ? `<section class="card ns-surface"><div class="card-head"><div><h2>Personal subscription</h2><p>${personal.plan === 'pro' ? `${personal.cancelAtPeriodEnd ? 'Access ends' : 'Current period ends'} ${dateLabel(personal.periodEnd)}.` : 'Pro includes Exam Planner, Hindi audio and advanced export packages.'}</p></div>${pill(titleCase(personal.plan), 'mint')}</div>
    ${state.config.billingEnabled ? `<div class="button-row">${personal.plan === 'free' ? `${action('Choose monthly Pro', `checkout:monthly:${personal.id}`, 'primary')}${action('Choose annual Pro', `checkout:yearly:${personal.id}`, 'secondary')}` : ''}${personal.hasBilling && !personal.cancelAtPeriodEnd ? action('Cancel subscription', `cancel:${personal.id}`, 'quiet danger') : ''}</div>${state.checkoutUrl ? `<p><a href="${escapeHtml(state.checkoutUrl)}" target="_blank" rel="noopener">Complete your payment on Razorpay ↗</a> This page updates when the payment is confirmed.</p>` : ''}` : '<p class="muted">Online billing is unavailable.</p>'}</section>` : ''}`;
}

const avatar = name => `<span class="ns-avatar" aria-hidden="true">${escapeHtml(String(name || '?').slice(0, 1).toUpperCase())}</span>`;
const metricCards = (metrics, tone = '') => `<div class="metrics ns-stagger ${tone}">${metrics.map(([label, value]) => `<div class="metric ns-surface ns-lift"><span>${escapeHtml(label)}</span><strong>${escapeHtml(typeof value === 'number' ? new Intl.NumberFormat().format(value) : value)}</strong></div>`).join('')}</div>`;

// Features grouped by product, as collapsible sections. The catalog and workspace access share it.
function moduleGroups(scope, summary, body) {
  const groups = new Map();
  for (const feature of state.catalog) {
    const module = feature.module || 'Other features';
    if (!groups.has(module)) groups.set(module, []);
    groups.get(module).push(feature);
  }
  return [...groups].map(([module, features]) => {
    const key = `${scope}:${module}`;
    return `<details class="ns-surface ns-accordion catalog-group" data-group="${escapeHtml(key)}" ${state.openGroups.has(key) ? 'open' : ''}><summary><h3>${escapeHtml(module)}</h3>${summary(features)}</summary>${body(features)}</details>`;
  }).join('');
}

// Says at once whether the search matched anything, and how much.
function resultCount() {
  const { total = state.directory.workspaces.length } = state.directory;
  return resultLabel(total, 'workspace', state.search || state.kind);
}

function directoryView() {
  const { counts } = state.directory;
  const metrics = [['Company workspaces', counts.companies], ['Personal workspaces', counts.personal], ['Active Pro subscriptions', counts.pro], ['Suspended workspaces', counts.suspended]];
  return `${heading('Workspaces', 'Manage company contracts, personal accounts and product access.', action('+ New company', 'create', 'primary'))}
  ${metricCards(metrics, 'directory-metrics')}
  <section class="card ns-surface directory"><div class="card-head"><div><h2>Workspace directory</h2><p>Search by workspace, owner email or contract reference.</p></div></div>
  <div class="ns-segmented kind-filter" role="group" aria-label="Workspace type">${[['', 'All types'], ['company', 'Company'], ['personal', 'Personal']].map(([kind, label]) => `<button type="button" aria-pressed="${state.kind === kind}" data-action="kind-switch:${kind}">${label}</button>`).join('')}</div>
  <form class="filters" data-form="search"><input class="ns-input" aria-label="Search workspaces" name="search" placeholder="Search workspaces" autocomplete="off" maxlength="${SEARCH_MAX}" value="${escapeHtml(state.search)}"></form>
  <p class="result-count" role="status">${resultCount()}</p>
  <div id="directory-results">${directoryResults()}</div></section>`;
}

// Redrawn on its own while typing, so the search box keeps focus and the cursor stays put.
function directoryResults() {
  const { workspaces, total = workspaces.length } = state.directory;
  return `<div class="table-scroll"><table><caption class="sr-only">Workspace directory</caption><thead><tr><th>Workspace</th><th>Plan</th><th>Seats</th><th>Created</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>
  ${workspaces.slice(0, 25).map(item => `<tr><td><div class="ns-identity">${avatar(item.name)}<div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.owner_email || titleCase(item.kind))}</small></div></div></td><td>${pill(titleCase(item.plan), ['pro', 'company'].includes(item.plan) ? 'mint' : item.plan === 'suspended' ? 'rose' : '')}</td><td>${item.members}${item.seats ? ` / ${item.seats}` : ''}</td><td>${dateLabel(item.created_at)}</td><td>${action('Open', `workspace:${item.id}`, 'quiet')}</td></tr>`).join('') || `<tr><td colspan="5" class="empty"><h3>${state.search || state.kind ? 'No matching workspaces' : 'No workspaces yet'}</h3><p>${state.search || state.kind ? 'Try a different name, owner email or contract reference.' : 'Create your first company workspace to get started.'}</p>${state.search || state.kind ? action('Clear filters', 'clear-search', 'secondary') : action('Create a company', 'create', 'primary')}</td></tr>`}</tbody></table></div>
  <div class="directory-footer"><small>${workspaces.length ? `Showing ${state.offset + 1}–${state.offset + Math.min(workspaces.length, 25)} of ${total}` : '0 results'}</small>${state.search || state.kind ? action('Clear filters', 'clear-search', 'quiet') : ''}${state.offset || workspaces.length > 25 ? `<div class="pagination">${state.offset ? action('Previous', 'previous', 'secondary') : ''}${workspaces.length > 25 ? action('Next', 'next', 'secondary') : ''}</div>` : ''}</div>`;
}

function contractInputs(contract = { grants: [] }) {
  return `<div class="form-grid">${field('Contract reference', textInput('reference', contract.reference, 'required maxlength="120"'))}
    ${field('Seat limit', textInput('seats', contract.seats || 5, 'required type="number" min="1" max="100000"'))}
    ${field('Amount in minor units', textInput('amount_minor', contract.amount_minor, 'required type="number" min="0" max="999999999999" aria-describedby="amount-help"') + '<small id="amount-help">For INR, enter 1250000 for ₹12,500.</small>')}
    ${field('Currency code', textInput('currency', contract.currency, 'required placeholder="INR" pattern="[A-Za-z]{3}" maxlength="3"'))}
    ${field('Billing interval', `<select class="ns-input" name="cadence">${[['year', 'Yearly'], ['month', 'Monthly'], ['custom', 'Custom']].map(([value, label]) => `<option value="${value}" ${value === contract.cadence ? 'selected' : ''}>${label}</option>`).join('')}</select>`)}
    ${field('Start date (UTC)', textInput('starts_at', dateField(contract.starts_at), 'required type="date"'))}
    ${field('Access ends at start of (UTC)', textInput('ends_at', dateField(contract.ends_at), 'required type="date"'))}</div>
    <fieldset><legend>Contract features</legend><div class="check-grid">${state.catalog.map(feature => `<label class="ns-setting-row grant-row"><span><strong>${escapeHtml(feature.label)}</strong></span><span class="ns-switch"><input name="grants" type="checkbox" value="${feature.key}" ${contract.grants.includes(feature.key) ? 'checked' : ''}><span class="ns-switch-track" aria-hidden="true"><span class="ns-switch-thumb"></span></span></span></label>`).join('')}</div></fieldset>`;
}

function createView() {
  return `${heading('New company', 'Set up a workspace, record the agreement and issue the owner invitation.', action('Back to workspaces', 'directory', 'secondary'))}
    <section class="card ns-surface"><form data-form="company"><h2 class="form-section-title">Company details</h2><p class="form-hint">The owner will receive access through an invitation link you can copy after creation.</p><div class="form-grid">${field('Company name', textInput('name', '', 'required minlength="2" maxlength="100"'))}${field('Owner email', textInput('email', '', 'required type="email" maxlength="254"'))}</div><h2 class="form-section-title">Contract and access</h2><p class="form-hint">All fields are required. Pending invitations count towards the seat limit.</p>${contractInputs()}<button class="ns-button primary">Create company</button></form></section>`;
}

function featureRows(features, overrides, target = '') {
  const rows = items => `<div class="feature-list">${items.map(feature => {
    const value = typeof overrides[feature.key] === 'boolean' ? String(overrides[feature.key]) : 'inherit';
    const active = features.includes(feature.key);
    const needs = !active && feature.requires && !features.includes(feature.requires) && state.catalog.find(item => item.key === feature.requires);
    return `<div class="feature-row"><div><strong>${escapeHtml(feature.label)}</strong>${needs ? `<small>${escapeHtml(`Needs ${needs.label}`)}</small>` : ''}</div>${pill(active ? 'Available' : 'Off', active ? 'mint' : '')}
      <select class="ns-input" aria-label="${escapeHtml(feature.label)} override" data-change="feature" data-feature="${escapeHtml(feature.key)}" data-target="${escapeHtml(target)}">${[['inherit', 'Inherit'], ['true', target ? 'Use workspace access' : 'Enable'], ['false', 'Disable']].map(([option, label]) => `<option value="${option}" ${value === option ? 'selected' : ''}>${label}</option>`).join('')}</select></div>`;
  }).join('')}</div>`;
  return `<div class="catalog-groups">${moduleGroups(`access:${target}`, items => {
    const on = items.filter(feature => features.includes(feature.key)).length;
    return pill(`${on} of ${items.length} available`, on ? 'mint' : '');
  }, rows)}</div>`;
}

function teamSection(detail) {
  const person = detail.members.find(member => member.id === state.memberId);
  const workspaceRole = state.active?.id === detail.id ? state.active.role : state.account.workspaces.find(item => item.id === detail.id)?.role;
  return `<section class="card ns-surface"><div class="card-head"><div><h2>Members and invitations</h2><p>${detail.members.length} assigned · ${detail.invites.length} ${detail.invites.length === 1 ? 'invitation' : 'invitations'}${detail.contract ? ` · ${detail.contract.seats} contracted seats` : ''}</p></div></div>
    ${detail.kind === 'company' && detail.status === 'active' ? `<form class="filters" data-form="invite"><input class="ns-input" name="email" type="email" required aria-label="Invite email address" placeholder="name@company.com" maxlength="254"><select class="ns-input" name="role" aria-label="Invite role"><option value="member">Member</option><option value="admin">Admin</option>${state.account.operator && !detail.members.some(member => member.role === 'owner') ? '<option value="owner">Owner</option>' : ''}</select><button class="ns-button primary">Create invitation</button></form>` : ''}
    <div class="feature-list">${detail.members.map(member => `<div class="feature-row"><div class="ns-identity">${avatar(member.email)}<strong>${escapeHtml(member.email)}</strong></div>${pill(titleCase(member.role))}${member.role !== 'owner' && (member.role === 'member' || state.account.operator || workspaceRole === 'owner') ? action('Remove', `remove:${member.id}`, 'quiet danger') : ''}</div>`).join('')}
    ${detail.invites.map(item => `<div class="feature-row"><div class="ns-identity">${avatar(item.email)}<div><strong>${escapeHtml(item.email)}</strong><small>Expires ${dateLabel(item.expires_at)}</small></div></div>${pill(`Invited · ${item.role}`)}${item.role !== 'owner' || state.account.operator ? action('Revoke', `revoke:${item.id}`, 'quiet danger') : ''}</div>`).join('') || (detail.members.length ? '' : '<p class="muted">No members or pending invites.</p>')}</div></section>
    ${state.account.operator && detail.members.length ? `<section class="card ns-surface"><h2>Member feature access</h2><p>Member settings apply within the workspace’s available features.</p>
    ${field('Member', `<select class="ns-input" data-change="member">${detail.members.map(item => `<option value="${item.id}" ${person?.id === item.id ? 'selected' : ''}>${escapeHtml(item.email)}</option>`).join('')}</select>`)}${person ? featureRows(person.features, person.overrides, person.id) : ''}</section>` : ''}`;
}

// One audit entry as a sentence: what changed, what kind of change it was, and whether it gave or took away.
function describeActivity({ action, details = {} }) {
  const feature = state.catalog.find(item => item.key === details.feature)?.label || details.feature;
  const toggled = (value, on, off) => value === true ? [on, 'mint'] : value === false ? [off, 'rose'] : ['reset to inherit', ''];
  const result = (kind, title, tone = '', note = '') => ({ kind, title, tone, note });
  switch (action) {
    case 'catalog.changed': {
      const plan = 'free' in details;
      const [text, tone] = plan ? toggled(details.free, 'added to the Free plan', 'moved to Pro only') : toggled(details.available, 'enabled', 'disabled');
      return result(plan ? 'Free plan' : 'Availability', `${feature} ${text}`, tone);
    }
    case 'workspace-feature':
    case 'member-feature': {
      const [text, tone] = toggled(details.enabled, 'enabled', 'disabled');
      return result('Access', `${feature} ${text}`, tone, action === 'member-feature' ? 'One member' : 'Whole workspace');
    }
    case 'status': return details.status === 'suspended' ? result('Workspace', 'Workspace suspended', 'rose') : result('Workspace', 'Workspace reactivated', 'mint');
    case 'workspace.created': return result('Workspace', 'Workspace created', 'mint', details.name);
    case 'contract.saved': return result('Contract', 'Contract saved', '', details.after?.reference);
    case 'subscription.updated': return result('Billing', 'Subscription updated', '', details.status);
    case 'invite.issued': return result('Members', 'Invitation created', '', details.email);
    case 'invite.accepted': return result('Members', 'Invitation accepted', 'mint', details.role);
    case 'revoke-invite': return result('Members', 'Invitation revoked', 'rose');
    case 'remove-member': return result('Members', 'Member removed', 'rose');
    default: return result('Other', action);
  }
}

function auditList(entries) {
  if (!entries.length) return '<div class="ns-surface card empty"><h2>No activity yet</h2><p>Changes will appear here as they happen.</p></div>';
  const days = new Map();
  const dayName = date => {
    const age = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 864e5);
    return age === 0 ? 'Today' : age === 1 ? 'Yesterday' : new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(date);
  };
  for (const entry of entries) {
    const day = dayName(new Date(entry.occurred_at));
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(entry);
  }
  const time = new Intl.DateTimeFormat('en', { timeStyle: 'short' });
  return [...days].map(([day, items]) => `<section class="activity-day" aria-label="${escapeHtml(day)}"><h2>${escapeHtml(day)}</h2><ol class="ns-surface ns-timeline">${items.map(entry => {
    const { kind, title, tone, note } = describeActivity(entry);
    return `<li data-tone="${tone}"><div><strong>${escapeHtml(title)}</strong><small>${escapeHtml(entry.actor || 'System')}${note ? ` · ${escapeHtml(note)}` : ''}</small></div>${pill(kind)}<time datetime="${escapeHtml(entry.occurred_at)}">${time.format(new Date(entry.occurred_at))}</time></li>`;
  }).join('')}</ol></section>`).join('');
}

function activityView() {
  const entries = state.directory.audit;
  const filters = ['All', 'Availability', 'Free plan'];
  const shown = state.activityFilter === 'All' ? entries : entries.filter(entry => describeActivity(entry).kind === state.activityFilter);
  const count = name => name === 'All' ? entries.length : entries.filter(entry => describeActivity(entry).kind === name).length;
  return `${heading('Platform activity', 'The latest 30 changes to the product catalog.')}
    <div class="ns-segmented" role="group" aria-label="Filter activity">${filters.map(name => `<button type="button" aria-pressed="${state.activityFilter === name}" data-action="activity-filter:${name}">${name} <span>${count(name)}</span></button>`).join('')}</div>
    ${auditList(shown)}`;
}

function detailView() {
  const detail = state.detail;
  const operator = state.account.operator;
  const tabs = operator ? [['access', 'Feature access'], ['team', 'Members'], ['contract', detail.kind === 'company' ? 'Contract' : 'Subscription'], ['audit', 'Activity']] : [['team', 'Members']];
  const current = tabs.some(([key]) => key === state.detailTab) ? state.detailTab : tabs[0][0];
  return `${heading(escapeHtml(detail.name), `${titleCase(detail.kind)} workspace · ${titleCase(detail.plan)}`, action(operator ? 'Back to workspaces' : 'Back to account', operator ? 'directory' : 'account', 'secondary'))}
    ${metricCards([['Plan', titleCase(detail.plan)], ['Status', titleCase(detail.status)], [detail.contract ? 'Members / seats' : 'Members', detail.contract ? `${detail.members.length} / ${detail.contract.seats}` : detail.members.length], ['Features available', `${detail.features.length} of ${state.catalog.length}`]])}
    <nav class="ns-segmented section-tabs" aria-label="Workspace sections">${tabs.map(([key, label]) => `<button type="button" aria-pressed="${current === key}" data-action="tab:${key}">${label}</button>`).join('')}</nav>
    ${current === 'access' ? `<section class="card ns-surface"><div class="card-head"><div><h2>Workspace features</h2><p>Overrides apply to the active plan. Global availability still applies.</p></div>${action(detail.status === 'suspended' ? 'Reactivate workspace' : 'Suspend workspace', `status:${detail.status}`, detail.status === 'suspended' ? 'secondary' : 'secondary danger')}</div>${detail.kind === 'company' ? `<div class="workspace-id"><div><small>Workspace ID</small><code>${detail.id}</code></div>${action('Copy ID', 'copy-workspace-id', 'quiet')}</div>` : ''}${featureRows(detail.features, detail.overrides)}</section>` : ''}
    ${current === 'team' ? teamSection(detail) : ''}
    ${current === 'contract' ? `<section class="card ns-surface">${detail.contract ? `<h2>Commercial agreement</h2><form data-form="contract">${contractInputs(detail.contract)}<button class="ns-button primary">Save agreement</button></form>` : `<h2>Subscription</h2><p>${detail.subscription ? `${escapeHtml(titleCase(detail.subscription.status))} · Current period ends ${dateLabel(detail.subscription.periodEnd)}` : 'No paid subscription.'}</p>`}</section>` : ''}
    ${current === 'audit' ? auditList(detail.audit) : ''}`;
}

function catalogView() {
  // A feature that needs another one is off whenever that one is off.
  const parent = feature => state.catalog.find(item => item.key === feature.requires);
  const live = feature => feature.available && (!parent(feature) || live(parent(feature)));
  const inFree = feature => live(feature) && feature.free && (!parent(feature) || inFree(parent(feature)));
  const enabled = state.catalog.filter(live).length;
  const toggle = (feature, kind, label, checked, description, blocked) => `<label class="ns-setting-row"><span><strong>${label}</strong><small>${escapeHtml(description)}</small></span><span class="ns-switch"><input type="checkbox" aria-label="${escapeHtml(feature.label)} ${kind === 'plan' ? 'in Free plan' : 'availability'}" data-change="${kind}" data-feature="${escapeHtml(feature.key)}" ${checked && !blocked ? 'checked' : ''} ${blocked ? 'disabled' : ''}><span class="ns-switch-track" aria-hidden="true"><span class="ns-switch-thumb"></span></span></span></label>`;
  const card = feature => {
    const needs = parent(feature);
    const off = needs && !live(needs);
    const proOnlyParent = needs && !off && !inFree(needs);
    const access = off ? `Off because ${needs.label} is disabled.`
      : !feature.available ? 'Unavailable in every workspace until enabled.'
      : inFree(feature) ? 'Included in Free and Pro plans.' : 'Available through Pro or company access.';
    return `<article class="ns-surface catalog-card"><header><h3>${escapeHtml(feature.label)}</h3>${pill(live(feature) ? 'Enabled' : 'Disabled', live(feature) ? 'mint' : 'rose')}</header>${needs ? `<p class="catalog-needs">Needs ${escapeHtml(needs.label)}</p>` : ''}<p class="catalog-access">${escapeHtml(access)}</p><div class="catalog-settings">${toggle(feature, 'catalog', 'Feature availability', feature.available, off ? `Turn on ${needs.label} first` : 'Allow this feature across NoteStream', off)}${toggle(feature, 'plan', 'Include in Free', feature.free, off ? `Turn on ${needs.label} first` : proOnlyParent ? `${needs.label} is not in Free` : feature.available ? 'Also available to signed-out users' : 'Saved preference; applies when enabled', off || proOnlyParent)}</div></article>`;
  };
  return `${heading('Product catalog', 'Manage feature availability and Free plan access across NoteStream.')}
    <div class="catalog-summary ns-surface"><div><strong>${enabled} of ${state.catalog.length} features enabled</strong><p>Changes save immediately and apply across all workspaces.</p></div>${pill(`${state.catalog.length - enabled} disabled`, state.catalog.length === enabled ? '' : 'rose')}</div>
    <div class="catalog-groups">${moduleGroups('catalog', features => {
      const off = features.filter(feature => !live(feature)).length;
      return `<span class="ns-badge">${features.length} ${features.length === 1 ? 'feature' : 'features'}</span>${off ? pill(`${off} disabled`, 'rose') : ''}`;
    }, features => `<div class="catalog-grid">${features.map(card).join('')}</div>`) || '<section class="card ns-surface empty"><h2>No features available</h2><p>The product catalog is currently empty.</p></section>'}</div>`;
}

function mfaView() {
  const mfa = state.mfa;
  return `${heading('Operator verification', 'Use your authenticator app to verify your platform access.')}
    <section class="card ns-surface compact"><form data-form="mfa">
    ${mfa.status === 'verified' ? '<p>Your NoteStream authenticator is already enrolled. Enter the current six-digit code.</p>' : mfa.totp ? `<p>Scan the QR code in your authenticator or enter the setup key.</p><img class="qr" alt="Authenticator enrollment QR code" src="${escapeHtml(mfa.totp.qr_code)}"><code>${escapeHtml(mfa.totp.secret)}</code>` : ''}
    ${field('Authenticator code', textInput('code', '', 'required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"'))}<button class="ns-button primary">Verify authenticator</button></form></section>`;
}

// Every page has its own address (#/catalog, #/workspaces/<id>/members), so Back, Forward,
// refresh and shared links work. Other hashes (#invite, #subscribe) are left for their own use.
const tabPaths = { access: 'features', team: 'members', contract: 'contract', audit: 'activity' };
function routePath() {
  switch (state.view) {
    case 'directory': return '#/workspaces';
    case 'create': return '#/workspaces/new';
    case 'detail': return `#/workspaces/${state.detail.id}/${tabPaths[state.detailTab] || 'features'}`;
    case 'catalog': return '#/catalog';
    case 'activity': return '#/activity';
    case 'mfa': return '#/verify';
    default: return '#/account';
  }
}
function syncAddress() {
  const path = routePath();
  if (location.hash === path) return;
  history[location.hash.startsWith('#/') ? 'pushState' : 'replaceState'](null, '', path);
}

// Loads whatever the address names. The server still decides what this account may see.
async function openRoute() {
  const [page, id, tab] = location.hash.slice(2).split('/');
  const operator = state.account?.operator;
  if (!state.account) return;
  if (page === 'workspaces' && id && id !== 'new') {
    await workspace(id);
    state.detailTab = Object.keys(tabPaths).find(key => tabPaths[key] === tab) || (operator ? 'access' : 'team');
  } else if (page === 'workspaces' && operator) {
    if (id === 'new') state.view = 'create'; else await directory();
  } else if (page === 'catalog' && operator) {
    state.catalog = await api('catalog'); state.view = 'catalog';
  } else if (page === 'activity' && operator) {
    await directory(); state.view = 'activity';
  } else if (page === 'verify') {
    state.mfa = await api('auth/mfa/factors'); state.view = 'mfa';
  } else state.view = 'account';
}

let shownScreen = '';
function render() {
  if (!state.account) { root.innerHTML = authScreen(); return; }
  const views = { account: accountView, directory: directoryView, detail: detailView, create: createView, catalog: catalogView, mfa: mfaView,
    activity: activityView };
  syncAddress();
  const screen = `${state.view}:${state.detailTab}:${state.detail?.id || ''}`;
  const entering = screen !== shownScreen;
  shownScreen = screen;
  root.innerHTML = `<a class="skip-link" href="#main-content">Skip to content</a><div class="shell">${sidebar()}<main class="workspace${entering ? ' ns-enter' : ''}" id="main-content">${views[state.view]()}${state.inviteUrl ? `<section class="callout ns-surface invite-url"><div><strong>Invitation ready</strong><p>Share this link securely with the invited person.</p><input class="ns-input" readonly aria-label="Invitation link" value="${escapeHtml(state.inviteUrl)}"></div>${action('Copy link', 'copy-invite', 'primary')}${action('Dismiss', 'dismiss-invite', 'quiet')}</section>` : ''}</main></div>`;
  const nav = root.querySelector('.side-nav');
  const selected = nav?.querySelector('.selected');
  if (selected && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, selected.offsetLeft - 12);
}

function contractValues(data) {
  const keys = ['reference', 'amount_minor', 'currency', 'cadence', 'seats', 'starts_at', 'ends_at'];
  return { ...Object.fromEntries(keys.map(key => [key, data.get(key)])), grants: data.getAll('grants') };
}

async function updateWorkspace(action, values) {
  await api('workspace/action', { id: state.detail.id, action, values });
  await workspace(state.detail.id);
  showNotice('Workspace updated.');
}

async function handleAction(input) {
  const [id, arg, extra] = input.split(':');
  if (id !== 'copy-invite') state.inviteUrl = undefined;
  switch (id) {
    case 'change-email': authEmail = ''; break;
    case 'logout': await api('auth/logout'); history.replaceState(null, '', location.pathname); state.account = null; state.view = 'account'; authEmail = ''; break;
    case 'account': state.view = 'account'; await loadAccount(); break;
    case 'directory': state.offset = 0; await directory(); break;
    case 'catalog': state.catalog = await api('catalog'); state.view = 'catalog'; break;
    case 'activity-filter': state.activityFilter = arg; break;
    case 'activity': await directory(); state.view = 'activity'; break;
    case 'clear-search': state.search = ''; state.kind = ''; state.offset = 0; await directory(); break;
    case 'previous': state.offset = Math.max(0, state.offset - 25); await directory(); break;
    case 'next': state.offset += 25; await directory(); break;
    case 'create': state.view = 'create'; break;
    case 'workspace': state.detailTab = state.account.operator ? 'access' : 'team'; await workspace(arg); break;
    case 'kind-switch':
      // Filter at once, and keep whatever is already typed in the search box.
      state.search = root.querySelector('[data-form=search] [name=search]').value;
      state.kind = arg; state.offset = 0; await directory(); break;
    case 'tab': state.detailTab = arg; break;
    case 'personal': {
      const { id: workspaceId } = await api('account/personal');
      sessionStorage.setItem('ns-workspace', workspaceId); await loadAccount(); break;
    }
    case 'accept': {
      const result = await api('invite/accept', { token: invite });
      invite = null; sessionStorage.removeItem('ns-invite'); history.replaceState(null, '', '/#account');
      sessionStorage.setItem('ns-workspace', result.id); await loadAccount(); showNotice('Invitation accepted.'); break;
    }
    case 'checkout':
      state.checkoutUrl = (await api('billing/checkout', { interval: arg, id: extra })).url;
      sessionStorage.setItem('ns-checkout', '1'); void checkPayment(); break;
    case 'cancel':
      if (!await confirmDialog({ title: 'Cancel your Pro subscription?', message: 'A paid period stays active until it ends.', confirmLabel: 'Cancel subscription', cancelLabel: 'Keep Pro', danger: true })) break;
      await api('billing/cancel', { id: arg }); state.checkoutUrl = undefined; await loadAccount(); showNotice('Subscription cancelled.'); break;
    case 'status': {
      const status = arg === 'suspended' ? 'active' : 'suspended';
      if (await confirmDialog(status === 'suspended'
        ? { title: 'Suspend this workspace?', message: 'Its members lose product access until you reactivate it.', confirmLabel: 'Suspend', danger: true }
        : { title: 'Reactivate this workspace?', message: 'Its members get product access again.', confirmLabel: 'Reactivate' })) await updateWorkspace('status', { status });
      break;
    }
    case 'remove': if (await confirmDialog({ title: 'Remove this member?', message: 'They lose access through this workspace.', confirmLabel: 'Remove', danger: true })) await updateWorkspace('remove-member', { user: arg }); break;
    case 'revoke': if (await confirmDialog({ title: 'Revoke this invitation?', message: 'The invitation link stops working.', confirmLabel: 'Revoke', danger: true })) await updateWorkspace('revoke-invite', { id: arg }); break;
    case 'mfa': {
      state.mfa = await api('auth/mfa/factors');
      state.view = 'mfa'; break;
    }
    case 'copy-workspace-id': await navigator.clipboard.writeText(state.detail.id); showNotice('Workspace ID copied.'); break;
    case 'copy-invite': await navigator.clipboard.writeText(state.inviteUrl); showNotice('Invitation link copied.'); break;
    case 'dismiss-invite': break;
  }
  render();
}

async function handleForm(form) {
  const data = new FormData(form);
  switch (form.dataset.form) {
    case 'email': await api('auth/start', { email: data.get('email') }); authEmail = data.get('email'); break;
    case 'verify':
      await api('auth/verify', { email: authEmail, code: data.get('code') });
      authEmail = ''; state.view = 'account'; await loadAccount();
      if (state.account.operator && !invite && !subscribeEntry) await directory();
      break;
    case 'mfa': await api('auth/mfa/verify', { id: state.mfa.id, code: data.get('code') }); await loadAccount(); await directory(); break;
    case 'company': {
      const result = await api('admin/company', { name: data.get('name'), email: data.get('email'), contract: contractValues(data) });
      await workspace(result.id); state.detailTab = 'team'; state.inviteUrl = result.inviteUrl; showNotice('Company workspace created.'); break;
    }
    case 'contract': await updateWorkspace('contract', contractValues(data)); break;
    case 'invite': {
      const result = await api('invite', { id: state.detail.id, email: data.get('email'), role: data.get('role') });
      await workspace(state.detail.id); state.inviteUrl = result.inviteUrl; showNotice('Invitation created.'); break;
    }
  }
  render();
  if (state.inviteUrl) root.querySelector('.invite-url input')?.focus();
}

// Features that stop working together with this one.
function alsoOff(key) {
  const names = state.catalog.filter(item => item.requires === key).map(item => item.label);
  return names.length ? ` ${names.join(', ')} will turn off too.` : '';
}

async function handleChange(target) {
  switch (target.dataset.change) {
    case 'switch': sessionStorage.setItem('ns-workspace', target.value); await loadAccount(); break;
    case 'member': state.memberId = target.value; break;
    case 'feature': {
      const user = target.dataset.target || undefined;
      await updateWorkspace(user ? 'member-feature' : 'workspace-feature', {
        user, feature: target.dataset.feature, enabled: target.value === 'inherit' ? null : target.value === 'true',
      }); break;
    }
    case 'plan': {
      const free = target.checked;
      if (!free && !await confirmDialog({ title: 'Move this feature to Pro only?', message: `Free and signed-out users lose it.${alsoOff(target.dataset.feature)}`, confirmLabel: 'Make Pro only', danger: true })) break;
      await api('admin/plan', { feature: target.dataset.feature, free });
      state.catalog = await api('catalog'); showNotice('Product catalog updated.'); break;
    }
    case 'catalog': {
      const enabled = target.checked;
      if (!enabled && !await confirmDialog({ title: 'Disable this feature?', message: `It becomes unavailable in every workspace until you enable it again.${alsoOff(target.dataset.feature)}`, confirmLabel: 'Disable', danger: true })) break;
      await api('admin/catalog', { feature: target.dataset.feature, enabled });
      state.catalog = await api('catalog'); showNotice('Product catalog updated.'); break;
    }
  }
  render();
}

let busy = false;
async function run(control, operation, restore) {
  if (busy) return;
  busy = true;
  const previousView = `${state.view}:${state.detailTab}`;
  const focusKey = control && ['action', 'change', 'feature', 'target'].filter(key => control.dataset[key] !== undefined)
    .map(key => `[data-${key}="${CSS.escape(control.dataset[key])}"]`).join('');
  const previousText = control?.textContent;
  root.setAttribute('aria-busy', 'true');
  if (control) {
    control.disabled = true;
    if (control.tagName === 'BUTTON') control.textContent = 'Please wait…';
  }
  try { await operation(); }
  catch (error) { showNotice(error.message, true); if (restore) render(); }
  finally {
    busy = false;
    root.removeAttribute('aria-busy');
    if (control?.isConnected) {
      control.disabled = false;
      if (control.tagName === 'BUTTON') control.textContent = previousText;
      // A dialog cannot hand focus back to a control that was disabled while it was open.
      if (document.activeElement === document.body) control.focus({ preventScroll: true });
    } else if (!root.querySelector('.invite-url input:focus')) {
      const changedView = previousView !== `${state.view}:${state.detailTab}`;
      const target = changedView ? root.querySelector('h1') : focusKey ? root.querySelector(focusKey) : null;
      (target || root.querySelector('form input, h1'))?.focus({ preventScroll: !changedView });
    }
  }
}

root.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control) run(control, () => handleAction(control.dataset.action));
});
root.addEventListener('submit', event => {
  event.preventDefault();
  // Enter searches at once, even while another request is still running.
  if (event.target.dataset.form === 'search') return directorySearch.now(event.target.elements.search.value);
  run(event.submitter, () => handleForm(event.target));
});
// "toggle" does not bubble. Remembering open groups keeps them open across re-renders.
root.addEventListener('toggle', ({ target }) => {
  if (target.dataset.group) state.openGroups[target.open ? 'add' : 'delete'](target.dataset.group);
}, true);
// Search while typing. Only the results are redrawn, so the box keeps focus.
const directorySearch = createSearch(async (search, isLatest) => {
  try {
    const directory = await api('admin/directory', { search, kind: state.kind, offset: 0 });
    const results = root.querySelector('#directory-results');
    if (!isLatest() || !results) return;
    Object.assign(state, { directory, search, offset: 0 });
    results.innerHTML = directoryResults();
    root.querySelector('.result-count').textContent = resultCount();
  } catch (error) { showNotice(error.message, true); }
});
root.addEventListener('input', ({ target }) => {
  if (target.closest('[data-form=search]')) directorySearch.type(target.value);
});
root.addEventListener('change', event => {
  if (event.target.dataset.change) run(event.target, () => handleChange(event.target), true);
});
// Back and Forward, or an address typed by hand. A request in flight finishes first.
function followAddress() {
  if (!state.account || !location.hash.startsWith('#/') || location.hash === routePath()) return;
  if (busy) return void setTimeout(followAddress, 100);
  void run(null, async () => {
    try { await openRoute(); }
    finally { render(); }
  });
}
addEventListener('popstate', followAddress);
addEventListener('hashchange', followAddress);

// Razorpay's payment page opens in its own tab and does not send the buyer back, so the account is polled.
let checkingPayment = false;
async function checkPayment() {
  if (checkingPayment) return;
  checkingPayment = true;
  for (let attempt = 0; attempt < 90 && state.account; attempt++) {
    if (state.account.workspaces.some(item => item.kind === 'personal' && item.plan === 'pro')) {
      sessionStorage.removeItem('ns-checkout');
      state.checkoutUrl = undefined;
      if (state.view === 'account') render();
      showNotice('Your Pro subscription is active.');
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 4000));
    try { await loadAccount(); }
    catch { break; }
  }
  checkingPayment = false;
}

try {
  state.config = await api('config');
  if (state.config.configured) await loadAccount();
  if (location.hash.startsWith('#/')) await openRoute();
  else if (state.account?.operator && !invite && !location.hash) await directory();
  render();
  if (state.account && sessionStorage.getItem('ns-checkout')) void checkPayment();
} catch (error) {
  render();
  showNotice(error.message, true);
}
