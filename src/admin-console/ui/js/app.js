import {confirmDialog} from '/dialog.js';
import {SEARCH_MAX, createSearch, resultLabel} from '/search.js';
import {columnChart, sizeCharts} from '/chart.js';

const root = document.querySelector('#app');
const notice = document.querySelector('#notice');
const state = {
  account: null,
  catalog: [],
  view: 'account',
  search: '',
  kind: '',
  offset: 0,
  config: {},
  detailTab: 'access',
  openGroups: new Set(),
  activityFilter: 'All',
  activityLimit: 10,
  activityOffset: 0,
  feed: null,
  series: null,
  activityMetric: 'changes',
  activityRange: 30,
  activityDay: '',
  chartView: 'chart',
  chartExpanded: false,
  activityEvent: null,
};
let authEmail = '';
let invite = new URLSearchParams(location.hash.slice(1)).get('invite');
const subscribeEntry = location.hash === '#subscribe';
if (invite) sessionStorage.setItem('ns-invite', invite);
invite ||= sessionStorage.getItem('ns-invite');
const escapeHtml = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char],
  );
const dateLabel = value =>
  value ? new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeZone: 'UTC'}).format(new Date(value)) : '—';
const dateField = value => (value || '').slice(0, 10);
const titleCase = value => String(value || '').replace(/^./, letter => letter.toUpperCase());
const brand = `<div class="brand"><img src="/brand.png" width="34" height="34" alt=""><span>NoteStream</span></div>`;
const action = (text, id, extra = '') =>
  `<button type="button" class="ns-button ${extra
    .split(' ')
    .filter(Boolean)
    .map(tone => (tone === 'primary' ? tone : `ns-button--${tone}`))
    .join(' ')}" data-action="${id}">${text}</button>`;
// The theme choice is kept by /theme.js (saved in this browser, applied before paint). The colours are in themes.css.
const THEME_ICONS = {
  light:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>',
  ember:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.2 1.4.9 2.2 1.7 2.7C10.3 8.6 10.6 5.6 12 3z"/></svg>',
};
const THEME_LABELS = {light: 'Light', dark: 'Dark', ember: 'Ember'};
const THEME_ORDER = Object.keys(THEME_LABELS);
// One button: each press moves to the next theme and the icon turns into the next one. "System" still applies until a theme is picked.
const themeNext = current => THEME_ORDER[(Math.max(0, THEME_ORDER.indexOf(current)) + 1) % THEME_ORDER.length];
const themeToggle = () => {
  const current = document.documentElement.dataset.theme;
  return `<button type="button" class="theme-toggle" data-pos="${Math.max(0, THEME_ORDER.indexOf(current))}" aria-label="Theme: ${THEME_LABELS[current] || 'Light'}. Switch to ${THEME_LABELS[themeNext(current)]}" title="Theme: ${THEME_LABELS[current] || 'Light'} · click for ${THEME_LABELS[themeNext(current)]}">${THEME_ORDER.map(choice => `<span class="theme-icon" data-icon="${choice}">${THEME_ICONS[choice]}</span>`).join('')}</button>`;
};
function syncThemeToggle() {
  const current = document.documentElement.dataset.theme;
  document.querySelectorAll('.theme-toggle').forEach(toggle => {
    toggle.dataset.pos = Math.max(0, THEME_ORDER.indexOf(current));
    toggle.setAttribute('aria-label', `Theme: ${THEME_LABELS[current]}. Switch to ${THEME_LABELS[themeNext(current)]}`);
    toggle.title = `Theme: ${THEME_LABELS[current]} · click for ${THEME_LABELS[themeNext(current)]}`;
  });
}
const pill = (label, tone = '') => `<span class="pill ns-badge ${tone}">${escapeHtml(label)}</span>`;
const field = (label, control) => `<label class="ns-field"><span>${label}</span>${control}</label>`;
const textInput = (name, value = '', extra = '') =>
  `<input class="ns-input" name="${name}" value="${escapeHtml(value)}" ${extra}>`;

function showNotice(message, error = false) {
  notice.textContent = message;
  notice.className = error ? 'error' : 'success';
  notice.hidden = false;
  clearTimeout(showNotice.timer);
  showNotice.timer = setTimeout(
    () => {
      notice.hidden = true;
    },
    error ? 9500 : 4500,
  );
}

let pendingRefresh;
async function api(path, data = {}, retry = true) {
  const response = await fetch(`/api/${path}`, {
    method: path === 'config' ? 'GET' : 'POST',
    ...(path === 'config' ? {} : {headers: {'content-type': 'application/json'}, body: JSON.stringify(data)}),
  });
  if (response.status === 401 && retry && !path.startsWith('auth/')) {
    pendingRefresh ||= api('auth/refresh', {}, false).finally(() => {
      pendingRefresh = null;
    });
    await pendingRefresh;
    return api(path, data, false);
  }
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), {status: response.status});
  return result;
}

async function loadAccount() {
  try {
    state.account = await api('account');
  } catch (error) {
    if (error.status === 401 || error.status === 400) state.account = null;
    else throw error;
  }
  if (state.account) {
    if (subscribeEntry && !state.account.workspaces.some(item => item.kind === 'personal')) {
      const {id} = await api('account/personal');
      sessionStorage.setItem('ns-workspace', id);
      state.account = await api('account');
    }
    state.catalog = await api('catalog');
    const preferred = sessionStorage.getItem('ns-workspace');
    state.active = state.account.workspaces.find(item => item.id === preferred) || state.account.workspaces[0];
  }
}

async function activitySeries() {
  state.series = await api('admin/activity', {days: state.activityRange});
}

// One page of the feed for the current filter and page size. The server counts and slices, so the page stays small.
async function activityFeed() {
  const kind = state.activityFilter === 'All' ? '' : state.activityFilter;
  await loadThemeList().catch(() => {});
  state.feed = await api('admin/activity-feed', {
    kind,
    day: state.activityDay,
    limit: state.activityLimit,
    offset: state.activityOffset,
  });
}

async function directory() {
  state.directory = await api('admin/directory', {search: state.search, kind: state.kind, offset: state.offset});
  state.view = 'directory';
}

// The extension themes a company admin can hand out. The list is the same file the extension reads; fetched once.
let themeList;
async function loadThemeList() {
  themeList ||= fetch('/theme-catalog.json')
    .then(response => {
      if (!response.ok) throw new Error('The theme list is unavailable.');
      return response.json();
    })
    .catch(error => {
      themeList = undefined;
      throw error;
    });
  state.themeCatalog = await themeList;
}

async function loadThemes(id) {
  const [, assignments, access] = await Promise.all([
    loadThemeList(),
    api('admin/themes', {workspace: id}),
    api('account/themes', {workspace: id}),
  ]);
  // A stored assignment can name a theme this server no longer offers; show it as unset.
  const offered = row => state.themeCatalog.some(theme => theme.id === row?.skin);
  state.themes = {
    workspace: id,
    default: offered(assignments?.default) ? assignments.default : null,
    members: (assignments?.members || []).filter(offered),
    locked: new Set(access.locked),
    usable: new Set(access.themes),
    overrides: access.overrides || {},
  };
}

// The product catalog page: features, and the themes on sale.
async function productCatalog() {
  [state.catalog, state.themeSales] = await Promise.all([api('catalog'), api('admin/theme-catalog'), loadThemeList()]);
  state.view = 'catalog';
}

const workspaceRole = id => state.account.workspaces.find(item => item.id === id)?.role;
// Themes are for company workspaces, set by an operator or the workspace's owner or admin. The server checks this too.
const canTheme = detail =>
  detail.kind === 'company' && (state.account.operator || ['owner', 'admin'].includes(workspaceRole(detail.id)));

async function workspace(id) {
  const detail = await api('workspace', {id});
  if (!detail) throw new Error('This workspace is unavailable.');
  if (state.detail?.id !== id) state.memberId = detail.members[0]?.id;
  if (detail.audit?.some(entry => entry.action.startsWith('theme.'))) await loadThemeList().catch(() => {});
  state.detail = detail;
  state.view = 'detail';
}

function authScreen(entering = false) {
  const available = state.config.configured;
  return `<main class="sign-in${entering ? ' ns-auth-enter' : ''}"><div class="auth-theme">${themeToggle()}</div><section class="sign-brand">${brand}<div class="sign-art" aria-hidden="true"><span></span><span></span><span></span></div><div class="sign-copy"><h1>Your NoteStream workspace</h1><p>Manage your products, members and subscription in one place.</p></div></section>
    <section class="sign-form"><div><h2>${invite ? 'Accept your invitation' : subscribeEntry ? 'Get NoteStream Pro' : 'Sign in'}</h2>
    <p class="muted">${available ? (authEmail ? `Enter the six-digit code sent to <strong>${escapeHtml(authEmail)}</strong>.` : 'We’ll send a code to your email address.') : 'Connect Supabase to enable account access.'}</p>
    ${
      available
        ? authEmail
          ? `<form data-form="verify">${field('Verification code', textInput('code', '', 'required pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" maxlength="6"'))}<button class="ns-button primary">Verify and sign in</button></form>${action('Use another email', 'change-email', 'quiet')}`
          : `<form data-form="email">${field('Email address', textInput('email', '', 'required type="email" autocomplete="email" placeholder="you@company.com" maxlength="254"'))}<button class="ns-button primary">Send code</button></form>`
        : ''
    }</div></section></main>`;
}

// The page title lives in the header bar (next to the sidebar toggle). Here: the one-line intro and any page-level controls.
let pageTitle = '';
function heading(name, description = '', controls = '') {
  pageTitle = name;
  if (!description && !controls) return '';
  return `<header class="ns-page-heading page-heading"><div>${description ? `<p>${description}</p>` : ''}</div>${controls}</header>`;
}

// Summary card that opens a page: a mark, what this page is, and the few chips or buttons that matter.
const pageHero = ({mark, title, sub, chips = '', side = ''}) =>
  `<section class="ns-hero ns-surface"><span class="ns-hero-mark" aria-hidden="true">${mark}</span><div class="ns-hero-meta"><strong>${title}</strong><span>${sub}</span></div><div class="ns-hero-side">${chips}${side}</div></section>`;

const NAV_KEY = 'notestream-console-nav';
let navCollapsed = (() => {
  try {
    return localStorage.getItem(NAV_KEY) === 'collapsed';
  } catch {
    return false;
  }
})();
const topbar = () =>
  `<header class="topbar"><button type="button" class="nav-toggle" data-ui="nav" aria-controls="side-panel" aria-expanded="${!navCollapsed}" aria-label="${navCollapsed ? 'Show' : 'Hide'} sidebar"><span class="burger" aria-hidden="true"><i></i><i></i><i></i></span></button><h1 class="topbar-title" tabindex="-1">${pageTitle}</h1><div class="topbar-spacer"></div>${themeToggle()}</header>`;

function sidebar() {
  const nav = (label, id, current, icon) =>
    `<button class="nav-item ${current ? 'selected' : ''}" data-action="${id}" ${current ? 'aria-current="page"' : ''}><span aria-hidden="true">${icon}</span>${label}</button>`;
  const {operator} = state.account;
  return `<aside class="sidebar" id="side-panel">${brand}<div class="console-label">${operator ? 'Admin console' : 'Account portal'}</div><nav class="side-nav" aria-label="Main navigation"><div class="nav-label">Account</div>
    ${nav('My workspace', 'account', state.view === 'account' || (state.view === 'detail' && !operator), '▦')}
    ${operator ? `<div class="nav-label">Platform</div>${nav('Workspaces', 'directory', ['directory', 'detail', 'create'].includes(state.view), '▤')}${nav('Product catalog', 'catalog', state.view === 'catalog', '◈')}${nav('Platform activity', 'activity', state.view === 'activity', '◷')}` : ''}
    </nav><div class="side-footer"><div class="avatar">${escapeHtml(state.account.email.slice(0, 1).toUpperCase())}</div><div class="identity"><strong>${escapeHtml(state.account.email)}</strong><button type="button" data-action="logout">Sign out</button></div></div></aside>`;
}

function accountView() {
  const active = state.active;
  const personal = state.account.workspaces.find(item => item.kind === 'personal');
  const access = active ? state.catalog.filter(feature => active.features.includes(feature.key)) : [];
  return `${heading('My workspace')}
    ${state.account.operatorMfaNeeded ? `<section class="callout ns-surface"><div><strong>Platform access</strong><p>Verify with your authenticator to open the operator console.</p></div>${action('Verify MFA', 'mfa', 'primary')}</section>` : ''}
    ${invite ? `<section class="callout ns-surface"><div><strong>Workspace invitation</strong><p>Accept with the email address specified in your invitation.</p></div>${action('Accept invitation', 'accept', 'primary')}</section>` : ''}
    ${accountHero(active, access)}
    <div class="account-grid"><div class="account-main">
    ${
      active
        ? `<section class="card ns-surface"><div class="card-head"><div><h2>Active workspace</h2><p>Product access follows this workspace.</p></div>${pill(titleCase(active.plan), 'mint')}</div>
    ${field('Workspace', `<select class="ns-input" data-change="switch">${state.account.workspaces.map(item => `<option value="${item.id}" ${item.id === active.id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select>`)}
    ${active.kind === 'company' && ['owner', 'admin'].includes(active.role) && active.status === 'active' ? action('Manage members', `workspace:${active.id}`, 'secondary') : ''}
    <h3 class="section-label">Available features</h3>${
      access.length
        ? `<div class="access-grid ns-stagger">${[...new Set(access.map(item => item.module))]
            .map(
              module =>
                `<div class="access-card ns-lift"><h4>${escapeHtml(module)}</h4><ul>${access
                  .filter(item => item.module === module)
                  .map(item => `<li>${escapeHtml(item.label)}</li>`)
                  .join('')}</ul></div>`,
            )
            .join('')}</div>`
        : '<p class="muted">There are no active product entitlements in this workspace.</p>'
    }</section>`
        : `<section class="card ns-surface empty"><h2>Get started with NoteStream</h2><p>Create a personal workspace or accept your company invitation.</p>${action('Create personal workspace', 'personal', 'primary')}</section>`
    }
    </div><div class="account-side">
    ${active && !personal ? `<section class="card ns-surface"><h2>Personal access</h2><p>Use NoteStream independently of your company workspace.</p>${action('Create personal workspace', 'personal', 'secondary')}</section>` : ''}
    ${
      personal
        ? `<section class="card ns-surface"><div class="card-head"><div><h2>Personal subscription</h2><p>${personal.plan === 'pro' ? `${personal.cancelAtPeriodEnd ? 'Access ends' : 'Current period ends'} ${dateLabel(personal.periodEnd)}.` : 'Pro includes Exam Planner, Hindi audio and advanced export packages.'}</p></div>${pill(titleCase(personal.plan), 'mint')}</div>
    ${state.config.billingEnabled ? `<div class="button-row">${personal.plan === 'free' ? `${action('Choose monthly Pro', `checkout:monthly:${personal.id}`, 'primary')}${action('Choose annual Pro', `checkout:yearly:${personal.id}`, 'secondary')}` : ''}${personal.hasBilling && !personal.cancelAtPeriodEnd ? action('Cancel subscription', `cancel:${personal.id}`, 'quiet danger') : ''}</div>${state.checkoutUrl ? `<p><a href="${escapeHtml(state.checkoutUrl)}" target="_blank" rel="noopener">Complete your payment on Razorpay ↗</a> This page updates when the payment is confirmed.</p>` : ''}` : '<p class="muted">Online billing is unavailable.</p>'}</section>`
        : ''
    }
    </div></div>`;
}

// Who is signed in, which workspace is active, and the numbers that matter, before any forms.
function accountHero(active, access) {
  const email = state.account.email;
  const role = state.account.operator ? 'Platform operator' : active ? titleCase(active.role) : 'No workspace yet';
  return `${pageHero({mark: escapeHtml(email.slice(0, 1).toUpperCase()), title: escapeHtml(email), sub: active ? `${escapeHtml(active.name)} · ${titleCase(active.kind)} workspace` : 'Create or join a workspace to get started', chips: `${pill(role)}${active ? pill(`${titleCase(active.plan)} plan`, 'mint') : ''}`})}
    ${
      active
        ? metricCards([
            ['Plan', titleCase(active.plan)],
            ['Features', access.length],
            ['Workspaces', state.account.workspaces.length],
            ['Your role', titleCase(active.role)],
          ])
        : ''
    }`;
}

const avatar = name =>
  `<span class="ns-avatar" aria-hidden="true">${escapeHtml(
    String(name || '?')
      .slice(0, 1)
      .toUpperCase(),
  )}</span>`;
const metricCards = (metrics, tone = '') =>
  `<div class="metrics ns-stagger ${tone}">${metrics.map(([label, value]) => `<div class="metric ns-surface ns-lift"><span>${escapeHtml(label)}</span><strong>${escapeHtml(typeof value === 'number' ? new Intl.NumberFormat().format(value) : value)}</strong></div>`).join('')}</div>`;

// Features grouped by product, as collapsible sections. The catalog and workspace access share it.
function moduleGroups(scope, summary, body) {
  const groups = new Map();
  for (const feature of state.catalog) {
    const module = feature.module || 'Other features';
    if (!groups.has(module)) groups.set(module, []);
    groups.get(module).push(feature);
  }
  return [...groups]
    .map(([module, features]) => {
      return drawer(`${scope}:${module}`, module, summary(features), body(features));
    })
    .join('');
}

// A collapsible section that stays open across re-renders. Summary and body are trusted markup.
const drawer = (key, title, summary, body, extra = '') =>
  `<details class="ns-surface ns-accordion catalog-group ${extra}" data-group="${escapeHtml(key)}" ${state.openGroups.has(key) ? 'open' : ''}><summary><h3>${escapeHtml(title)}</h3>${summary}</summary>${body}</details>`;
// Themes as one product section, like a feature module: a drawer holding a grid of cards.
const themeGroup = ({key, title, themes, marks, card, extra}) =>
  drawer(
    key,
    title,
    `<span class="ns-badge">${themes.length} ${themes.length === 1 ? 'theme' : 'themes'}</span>${marks}`,
    `<div class="catalog-grid">${themes.map(card).join('')}</div>`,
    extra,
  );
const themeCardHead = (theme, badge) =>
  `<header><div class="theme-card-title">${themeSwatch(theme)}<div><h3>${escapeHtml(theme.name)}</h3><small>${escapeHtml(theme.category)}</small></div></div>${badge}</header>`;

// Says at once whether the search matched anything, and how much.
function resultCount() {
  const {total = state.directory.workspaces.length} = state.directory;
  return resultLabel(total, 'workspace', state.search || state.kind);
}

function directoryView() {
  const {counts} = state.directory;
  const metrics = [
    ['Company workspaces', counts.companies],
    ['Personal workspaces', counts.personal],
    ['Active Pro subscriptions', counts.pro],
    ['Suspended workspaces', counts.suspended],
  ];
  const total = counts.companies + counts.personal;
  return `${heading('Workspaces')}
  ${pageHero({mark: '▤', title: `${new Intl.NumberFormat().format(total)} ${total === 1 ? 'workspace' : 'workspaces'}`, sub: 'Manage company contracts, personal accounts and product access.', side: action('+ New company', 'create', 'primary')})}
  ${metricCards(metrics, 'directory-metrics')}
  <section class="card ns-surface directory"><div class="card-head"><div><h2>Workspace directory</h2><p>Search by workspace, owner email or contract reference.</p></div></div>
  <div class="ns-segmented kind-filter" role="group" aria-label="Workspace type">${[
    ['', 'All types'],
    ['company', 'Company'],
    ['personal', 'Personal'],
  ]
    .map(
      ([kind, label]) =>
        `<button type="button" aria-pressed="${state.kind === kind}" data-action="kind-switch:${kind}">${label}</button>`,
    )
    .join('')}</div>
  <form class="filters" data-form="search"><input class="ns-input" aria-label="Search workspaces" name="search" placeholder="Search workspaces" autocomplete="off" maxlength="${SEARCH_MAX}" value="${escapeHtml(state.search)}"></form>
  <p class="result-count" role="status">${resultCount()}</p>
  <div id="directory-results">${directoryResults()}</div></section>`;
}

// Redrawn on its own while typing, so the search box keeps focus and the cursor stays put.
function directoryResults() {
  const {workspaces, total = workspaces.length} = state.directory;
  return `<div class="table-scroll"><table><caption class="sr-only">Workspace directory</caption><thead><tr><th>Workspace</th><th>Plan</th><th>Seats</th><th>Created</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>
  ${
    workspaces
      .slice(0, 25)
      .map(
        item =>
          `<tr><td><div class="ns-identity">${avatar(item.name)}<div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.owner_email || titleCase(item.kind))}</small></div></div></td><td>${pill(titleCase(item.plan), ['pro', 'company'].includes(item.plan) ? 'mint' : item.plan === 'suspended' ? 'rose' : '')}</td><td>${item.members}${item.seats ? ` / ${item.seats}` : ''}</td><td>${dateLabel(item.created_at)}</td><td>${action('Open', `workspace:${item.id}`, 'quiet')}</td></tr>`,
      )
      .join('') ||
    `<tr><td colspan="5" class="empty"><h3>${state.search || state.kind ? 'No matching workspaces' : 'No workspaces yet'}</h3><p>${state.search || state.kind ? 'Try a different name, owner email or contract reference.' : 'Create your first company workspace to get started.'}</p>${state.search || state.kind ? action('Clear filters', 'clear-search', 'secondary') : action('Create a company', 'create', 'primary')}</td></tr>`
  }</tbody></table></div>
  <div class="directory-footer"><small>${workspaces.length ? `Showing ${state.offset + 1}–${state.offset + Math.min(workspaces.length, 25)} of ${total}` : '0 results'}</small>${state.search || state.kind ? action('Clear filters', 'clear-search', 'quiet') : ''}${state.offset || workspaces.length > 25 ? `<div class="pagination">${state.offset ? action('Previous', 'previous', 'secondary') : ''}${workspaces.length > 25 ? action('Next', 'next', 'secondary') : ''}</div>` : ''}</div>`;
}

function contractInputs(contract = {grants: []}) {
  return `<div class="form-grid">${field('Contract reference', textInput('reference', contract.reference, 'required maxlength="120"'))}
    ${field('Seat limit', textInput('seats', contract.seats || 5, 'required type="number" min="1" max="100000"'))}
    ${field('Amount in minor units', textInput('amount_minor', contract.amount_minor, 'required type="number" min="0" max="999999999999" aria-describedby="amount-help"') + '<small id="amount-help">For INR, enter 1250000 for ₹12,500.</small>')}
    ${field('Currency code', textInput('currency', contract.currency, 'required placeholder="INR" pattern="[A-Za-z]{3}" maxlength="3"'))}
    ${field(
      'Billing interval',
      `<select class="ns-input" name="cadence">${[
        ['year', 'Yearly'],
        ['month', 'Monthly'],
        ['custom', 'Custom'],
      ]
        .map(
          ([value, label]) =>
            `<option value="${value}" ${value === contract.cadence ? 'selected' : ''}>${label}</option>`,
        )
        .join('')}</select>`,
    )}
    ${field('Start date (UTC)', textInput('starts_at', dateField(contract.starts_at), 'required type="date"'))}
    ${field('Access ends at start of (UTC)', textInput('ends_at', dateField(contract.ends_at), 'required type="date"'))}</div>
    <fieldset><legend>Contract features</legend><div class="check-grid">${state.catalog.map(feature => `<label class="ns-setting-row grant-row"><span><strong>${escapeHtml(feature.label)}</strong></span><span class="ns-switch"><input name="grants" type="checkbox" value="${feature.key}" ${contract.grants.includes(feature.key) ? 'checked' : ''}><span class="ns-switch-track" aria-hidden="true"><span class="ns-switch-thumb"></span></span></span></label>`).join('')}</div></fieldset>`;
}

function createView() {
  return `${heading('New company', 'Set up a workspace, record the agreement and issue the owner invitation.', action('Back to workspaces', 'directory', 'secondary'))}
    <section class="card ns-surface"><form data-form="company"><h2 class="form-section-title">Company details</h2><p class="form-hint">The owner will receive access through an invitation link you can copy after creation.</p><div class="form-grid">${field('Company name', textInput('name', '', 'required minlength="2" maxlength="100"'))}${field('Owner email', textInput('email', '', 'required type="email" maxlength="254"'))}</div><h2 class="form-section-title">Contract and access</h2><p class="form-hint">All fields are required. Pending invitations count towards the seat limit.</p>${contractInputs()}<button class="ns-button primary">Create company</button></form></section>`;
}

function featureRows(features, overrides, target = '') {
  const rows = items =>
    `<div class="feature-list">${items
      .map(feature => {
        const value = typeof overrides[feature.key] === 'boolean' ? String(overrides[feature.key]) : 'inherit';
        const active = features.includes(feature.key);
        const needs =
          !active &&
          feature.requires &&
          !features.includes(feature.requires) &&
          state.catalog.find(item => item.key === feature.requires);
        return `<div class="feature-row"><div><strong>${escapeHtml(feature.label)}</strong>${needs ? `<small>${escapeHtml(`Needs ${needs.label}`)}</small>` : ''}</div>${pill(active ? 'Available' : 'Off', active ? 'mint' : '')}
      <select class="ns-input" aria-label="${escapeHtml(feature.label)} override" data-change="feature" data-feature="${escapeHtml(feature.key)}" data-target="${escapeHtml(target)}">${[
        ['inherit', 'Inherit'],
        ['true', target ? 'Use workspace access' : 'Enable'],
        ['false', 'Disable'],
      ]
        .map(([option, label]) => `<option value="${option}" ${value === option ? 'selected' : ''}>${label}</option>`)
        .join('')}</select></div>`;
      })
      .join('')}</div>`;
  return `<div class="catalog-groups">${moduleGroups(
    `access:${target}`,
    items => {
      const on = items.filter(feature => features.includes(feature.key)).length;
      return pill(`${on} of ${items.length} available`, on ? 'mint' : '');
    },
    rows,
  )}</div>`;
}

function teamSection(detail) {
  const person = detail.members.find(member => member.id === state.memberId);
  const workspaceRole =
    state.active?.id === detail.id
      ? state.active.role
      : state.account.workspaces.find(item => item.id === detail.id)?.role;
  return `<section class="card ns-surface"><div class="card-head"><div><h2>Members and invitations</h2><p>${detail.members.length} assigned · ${detail.invites.length} ${detail.invites.length === 1 ? 'invitation' : 'invitations'}${detail.contract ? ` · ${detail.contract.seats} contracted seats` : ''}</p></div></div>
    ${detail.kind === 'company' && detail.status === 'active' ? `<form class="filters" data-form="invite"><input class="ns-input" name="email" type="email" required aria-label="Invite email address" placeholder="name@company.com" maxlength="254"><select class="ns-input" name="role" aria-label="Invite role"><option value="member">Member</option><option value="admin">Admin</option>${state.account.operator && !detail.members.some(member => member.role === 'owner') ? '<option value="owner">Owner</option>' : ''}</select><button class="ns-button primary">Create invitation</button></form>` : ''}
    <div class="feature-list">${detail.members.map(member => `<div class="feature-row"><div class="ns-identity">${avatar(member.email)}<strong>${escapeHtml(member.email)}</strong></div>${pill(titleCase(member.role))}${member.role !== 'owner' && (member.role === 'member' || state.account.operator || workspaceRole === 'owner') ? action('Remove', `remove:${member.id}`, 'quiet danger') : ''}</div>`).join('')}
    ${detail.invites.map(item => `<div class="feature-row"><div class="ns-identity">${avatar(item.email)}<div><strong>${escapeHtml(item.email)}</strong><small>Expires ${dateLabel(item.expires_at)}</small></div></div>${pill(`Invited · ${item.role}`)}${item.role !== 'owner' || state.account.operator ? action('Revoke', `revoke:${item.id}`, 'quiet danger') : ''}</div>`).join('') || (detail.members.length ? '' : '<p class="muted">No members or pending invites.</p>')}</div></section>
    ${
      state.account.operator && detail.members.length
        ? `<section class="card ns-surface"><h2>Member feature access</h2><p>Member settings apply within the workspace’s available features.</p>
    ${field('Member', `<select class="ns-input" data-change="member">${detail.members.map(item => `<option value="${item.id}" ${person?.id === item.id ? 'selected' : ''}>${escapeHtml(item.email)}</option>`).join('')}</select>`)}${person ? featureRows(person.features, person.overrides, person.id) : ''}</section>`
        : ''
    }`;
}

// A small two-tone chip: the theme's page colour with its accent. The page's CSP forbids inline styles, so the colours
// are SVG fill attributes, and only plain hex values get through.
const hex = value => (/^#[0-9a-f]{3,8}$/i.test(value || '') ? value : 'none');
const themeSwatch = theme =>
  theme
    ? `<svg class="theme-swatch" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" fill="${hex(theme.canvas)}"/><path d="M28 9V28H9Z" fill="${hex(theme.accent)}"/></svg>`
    : '<span class="theme-swatch theme-swatch--none" aria-hidden="true"></span>';
const themeOptions = (selected, locked) => {
  const groups = new Map();
  for (const theme of state.themeCatalog) {
    if (!groups.has(theme.category)) groups.set(theme.category, []);
    groups.get(theme.category).push(theme);
  }
  return [...groups]
    .map(
      ([category, themes]) =>
        `<optgroup label="${escapeHtml(category)}">${themes.map(theme => `<option value="${escapeHtml(theme.id)}" ${theme.id === selected ? 'selected' : ''} ${locked.has(theme.id) ? 'disabled' : ''}>${escapeHtml(theme.name)}${theme.franchise ? ' · Franchise' : ''}${locked.has(theme.id) ? ' · Locked' : ''}</option>`).join('')}</optgroup>`,
    )
    .join('');
};

function themeSection(detail) {
  if (state.themes?.workspace !== detail.id)
    return '<section class="card ns-surface"><p class="muted">Loading themes…</p></section>';
  const themeOf = id => state.themeCatalog.find(theme => theme.id === id);
  const base = state.themes.default;
  const {locked} = state.themes;
  const rows = new Map(state.themes.members.map(row => [row.userId, row]));
  const option = (value, name, note, theme) =>
    `<label class="theme-option${locked.has(value) ? ' theme-option--locked' : ''}"><input type="radio" name="theme-default" value="${escapeHtml(value)}" data-change="theme-default" data-target="${escapeHtml(value || 'none')}" ${(base?.skin || '') === value ? 'checked' : ''} ${locked.has(value) ? 'disabled' : ''}>${themeSwatch(theme)}<span class="theme-option-text"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(note)}</small></span>${theme?.franchise ? pill('Franchise') : ''}${locked.has(value) ? pill('Locked', 'rose') : ''}</label>`;
  // A theme can stay assigned after the workspace loses it. It cannot be saved again, so its lock switch is off too.
  const baseLocked = locked.has(base?.skin);
  return `${state.account.operator ? themeAddons() : ''}<section class="card ns-surface"><div class="card-head"><div><h2>Workspace default</h2><p>Every member gets this theme in the extension unless they have their own theme below.</p></div>${base ? pill(themeOf(base.skin)?.name || base.skin, 'mint') : pill('No default')}</div>
    <fieldset class="theme-picker"><legend class="sr-only">Workspace default theme</legend><div class="theme-grid">
    ${option('', 'No default', 'Members pick their own', null)}${state.themeCatalog.map(theme => option(theme.id, theme.name, theme.description, theme)).join('')}</div></fieldset>
    <label class="ns-setting-row theme-lock-row"><span><strong>Lock for everyone</strong><small>${baseLocked ? 'This theme is locked for this workspace. Choose another one.' : base ? 'Members without their own theme cannot change it in the extension.' : 'Choose a default theme first.'}</small></span><span class="ns-switch"><input type="checkbox" aria-label="Lock the workspace default for everyone" data-change="theme-default-lock" ${base?.locked ? 'checked' : ''} ${base && !baseLocked ? '' : 'disabled'}><span class="ns-switch-track" aria-hidden="true"><span class="ns-switch-thumb"></span></span></span></label></section>
    <section class="card ns-surface"><div class="card-head"><div><h2>Member themes</h2><p>A member’s own theme beats the workspace default. Lock stops the member changing it in the extension.</p></div></div>
    ${
      detail.members.length
        ? `<div class="table-scroll"><table class="theme-table"><caption class="sr-only">Member themes</caption><thead><tr><th>Member</th><th>Theme</th><th>Lock</th></tr></thead><tbody>
    ${detail.members
      .map(member => {
        const row = rows.get(member.id);
        const shown = themeOf(row ? row.skin : base?.skin);
        return `<tr><td><div class="ns-identity">${avatar(member.email)}<div><strong>${escapeHtml(member.email)}</strong><small>${escapeHtml(titleCase(member.role))}</small></div></div></td>
        <td><div class="theme-choice">${themeSwatch(shown)}<select class="ns-input" aria-label="Theme for ${escapeHtml(member.email)}" data-change="theme-member" data-target="${escapeHtml(member.id)}"><option value="" ${row ? '' : 'selected'}>Workspace default</option>${themeOptions(row?.skin, locked)}</select>${locked.has(row?.skin) ? pill('Locked', 'rose') : ''}</div></td>
        <td><span class="ns-switch"><input type="checkbox" aria-label="Lock theme for ${escapeHtml(member.email)}" data-change="theme-lock" data-target="${escapeHtml(member.id)}" ${row?.locked ? 'checked' : ''} ${row && !locked.has(row.skin) ? '' : 'disabled'}><span class="ns-switch-track" aria-hidden="true"><span class="ns-switch-thumb"></span></span></span></td></tr>`;
      })
      .join('')}</tbody></table></div>`
        : '<p class="muted">No members yet. Invite people from the Members tab.</p>'
    }</section>`;
}

// Operators sell single themes to a workspace here. "Plan default" removes the override.
function themeAddons() {
  const {usable, overrides} = state.themes;
  const themes = state.themeCatalog.filter(theme => usable.has(theme.id) || state.themes.locked.has(theme.id));
  const locked = themes.filter(theme => !usable.has(theme.id)).length;
  return `<div class="catalog-groups theme-addons-groups">${themeGroup({
    key: 'themes:addons',
    title: 'Add-on themes',
    extra: 'theme-addons',
    themes,
    marks: locked ? pill(`${locked} locked`, 'rose') : '',
    card: theme => {
      const value = typeof overrides[theme.id] === 'boolean' ? String(overrides[theme.id]) : 'default';
      const has = usable.has(theme.id);
      return `<article class="ns-surface catalog-card theme-card">${themeCardHead(theme, has ? pill('Has it', 'mint') : pill('Locked', 'rose'))}
        <p class="catalog-access">${has ? 'This workspace can use this theme.' : 'Members cannot use this theme.'} Plan default follows the Product catalog.</p>
        <div class="catalog-settings"><label class="theme-card-field"><span>Access</span><select class="ns-input" aria-label="Add-on access for ${escapeHtml(theme.name)}" data-change="theme-grant" data-target="${escapeHtml(theme.id)}">${[
          ['default', 'Plan default'],
          ['true', 'Granted'],
          ['false', 'Withheld'],
        ]
          .map(([option, label]) => `<option value="${option}" ${value === option ? 'selected' : ''}>${label}</option>`)
          .join('')}</select></label></div></article>`;
    },
  })}</div>`;
}

const THEME_FLAGS = [
  ['available', 'Theme availability', 'available', 'Offer this theme anywhere'],
  ['free', 'Include in Free', 'in Free', 'Free and signed-out users'],
  ['pro', 'Include in Pro', 'in Pro', 'Pro and company workspaces'],
];
// What to ask before a flag is turned off.
const THEME_OFF = {
  available: {
    title: 'Disable this theme?',
    message: 'No workspace can use it until you make it available again, including those it was granted to.',
    confirmLabel: 'Disable',
  },
  free: {
    title: 'Remove this theme from Free?',
    message: 'Free and signed-out users lose it.',
    confirmLabel: 'Remove from Free',
  },
  pro: {
    title: 'Remove this theme from Pro?',
    message: 'Pro and company workspaces lose it unless it was granted to them.',
    confirmLabel: 'Remove from Pro',
  },
};

function themeSales() {
  const rows = new Map(state.themeSales.map(row => [row.id, row]));
  const themes = state.themeCatalog.filter(theme => rows.has(theme.id));
  const status = row =>
    !row.available
      ? ['Disabled', 'rose', 'No workspace can use it.']
      : row.free
        ? ['Free', 'mint', 'Included in Free and Pro plans.']
        : row.pro
          ? ['Pro-only', 'mint', 'Pro and company workspaces only.']
          : ['Granted only', '', 'Only workspaces it is granted to.'];
  const off = themes.filter(theme => !rows.get(theme.id).available).length;
  const proOnly = themes.filter(theme => status(rows.get(theme.id))[0] === 'Pro-only').length;
  return themeGroup({
    key: 'catalog:Themes',
    title: 'Themes',
    extra: 'theme-catalog',
    themes,
    marks: (proOnly ? pill(`${proOnly} Pro-only`, 'mint') : '') + (off ? pill(`${off} disabled`, 'rose') : ''),
    card: theme => {
      const row = rows.get(theme.id);
      const [label, tone, access] = status(row);
      return `<article class="ns-surface catalog-card theme-card" data-theme-id="${escapeHtml(theme.id)}">${themeCardHead(theme, pill(label, tone))}
        <p class="catalog-access">${access}</p><div class="catalog-settings">${THEME_FLAGS.map(([flag, title, spoken, hint]) => `<label class="ns-setting-row"><span><strong>${title}</strong><small>${hint}</small></span><span class="ns-switch"><input type="checkbox" aria-label="${escapeHtml(theme.name)} ${spoken}" data-change="theme-flag" data-feature="${flag}" data-target="${escapeHtml(theme.id)}" ${row[flag] ? 'checked' : ''}><span class="ns-switch-track" aria-hidden="true"><span class="ns-switch-thumb"></span></span></span></label>`).join('')}</div></article>`;
    },
  });
}

async function saveTheme(user, skin, locked) {
  const id = state.detail.id;
  await api('admin/theme', {workspace: id, user, skin, locked});
  await loadThemes(id);
  showNotice(user ? 'Member theme saved.' : 'Workspace default saved.');
}

const themeName = id => state.themeCatalog?.find(theme => theme.id === id)?.name || id;

// One audit entry as a sentence: what changed, what kind of change it was, and whether it gave or took away.
function describeActivity({action, details = {}}) {
  const feature = state.catalog.find(item => item.key === details.feature)?.label || details.feature;
  const toggled = (value, on, off) =>
    value === true ? [on, 'mint'] : value === false ? [off, 'rose'] : ['reset to inherit', ''];
  const result = (kind, title, tone = '', note = '') => ({kind, title, tone, note});
  switch (action) {
    case 'catalog.changed': {
      const plan = 'free' in details;
      const [text, tone] = plan
        ? toggled(details.free, 'added to the Free plan', 'moved to Pro only')
        : toggled(details.available, 'enabled', 'disabled');
      return result(plan ? 'Free plan' : 'Availability', `${feature} ${text}`, tone);
    }
    case 'workspace-feature':
    case 'member-feature': {
      const [text, tone] = toggled(details.enabled, 'enabled', 'disabled');
      return result(
        'Access',
        `${feature} ${text}`,
        tone,
        action === 'member-feature' ? 'One member' : 'Whole workspace',
      );
    }
    case 'status':
      return details.status === 'suspended'
        ? result('Workspace', 'Workspace suspended', 'rose')
        : result('Workspace', 'Workspace reactivated', 'mint');
    case 'workspace.created':
      return result('Workspace', 'Workspace created', 'mint', details.name);
    case 'contract.saved':
      return result('Contract', 'Contract saved', '', details.after?.reference);
    case 'subscription.updated':
      return result('Billing', 'Subscription updated', '', details.status);
    case 'invite.issued':
      return result('Members', 'Invitation created', '', details.email);
    case 'invite.accepted':
      return result('Members', 'Invitation accepted', 'mint', details.role);
    case 'revoke-invite':
      return result('Members', 'Invitation revoked', 'rose');
    case 'remove-member':
      return result('Members', 'Member removed', 'rose');
    case 'theme.assigned': {
      const name = themeName(details.skin);
      return result(
        'Other',
        details.skin ? `Theme set to ${name}${details.locked ? ' (locked)' : ''}` : 'Theme cleared',
        '',
        details.user ? 'One member' : 'Workspace default',
      );
    }
    case 'theme.catalog': {
      const {available, free, pro} = details;
      const [text, tone] = !available
        ? ['made unavailable', 'rose']
        : free && pro
          ? ['offered in Free and Pro', 'mint']
          : pro
            ? ['set to Pro only', '']
            : free
              ? ['offered in Free only', '']
              : ['removed from Free and Pro', 'rose'];
      return result('Other', `${themeName(details.theme)} theme ${text}`, tone);
    }
    case 'theme.granted': {
      const [text, tone] =
        details.granted === true
          ? ['granted', 'mint']
          : details.granted === false
            ? ['withheld', 'rose']
            : ['reset to plan default', ''];
      return result('Other', `${themeName(details.theme)} theme ${text}`, tone, 'Whole workspace');
    }
    default:
      return result('Other', action);
  }
}

function auditList(entries) {
  if (!entries.length)
    return '<div class="ns-surface card empty"><h2>No activity yet</h2><p>Changes will appear here as they happen.</p></div>';
  const days = new Map();
  const dayName = date => {
    const age = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 864e5);
    return age === 0
      ? 'Today'
      : age === 1
        ? 'Yesterday'
        : new Intl.DateTimeFormat('en', {dateStyle: 'medium'}).format(date);
  };
  for (const entry of entries) {
    const day = dayName(new Date(entry.occurred_at));
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(entry);
  }
  const time = new Intl.DateTimeFormat('en', {timeStyle: 'short'});
  return [...days]
    .map(
      ([day, items]) =>
        `<section class="activity-day" aria-label="${escapeHtml(day)}"><h2>${escapeHtml(day)}</h2><ol class="ns-surface ns-timeline">${items
          .map(entry => {
            const {kind, title, tone, note} = describeActivity(entry);
            return `<li data-tone="${tone}"><div><strong>${escapeHtml(title)}</strong><small>${escapeHtml(entry.actor || 'System')}${note ? ` · ${escapeHtml(note)}` : ''}</small></div>${pill(kind)}<time datetime="${escapeHtml(entry.occurred_at)}">${time.format(new Date(entry.occurred_at))}</time></li>`;
          })
          .join('')}</ol></section>`,
    )
    .join('');
}

// Platform activity: an overview first. KPIs pick the chart, a bar picks a day, a category narrows the chart and
// the log, and a row opens its details in a drawer.
const KIND_ORDER = ['Availability', 'Free plan', 'Access', 'Workspace', 'Members', 'Contract', 'Billing', 'Other'];
const RANGES = [7, 30, 90];
const PRO_NOTE =
  "Counted from each subscription's checkout date. Changes made before this graph existed are not recorded, so the earliest days are approximate.";
const fmtNumber = value => new Intl.NumberFormat().format(value);
const shortDate = day =>
  new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'}).format(
    new Date(`${day}T00:00:00Z`),
  );
const eventsOn = (day, kind) =>
  kind === 'All' ? Object.values(day.events).reduce((sum, n) => sum + n, 0) : day.events[kind] || 0;

const METRIC_UNITS = {
  changes: ['change', 'changes'],
  new: ['new workspace', 'new workspaces'],
  pro: ['Pro workspace', 'Pro workspaces'],
  total: ['workspace', 'workspaces'],
};

function metricParts(metric, kind) {
  if (metric === 'new') return day => [{kind: 'workspaces', n: day.created}];
  if (metric === 'pro') return day => [{kind: 'pro', n: day.pro || 0}];
  if (metric === 'total') return day => [{kind: 'total', n: day.total}];
  return day =>
    KIND_ORDER.filter(name => kind === 'All' || name === kind).map(name => ({kind: name, n: day.events[name] || 0}));
}

// Headline numbers and one summary line for the chart, for the current range and category.
function activityNumbers(days, kind) {
  const changes = days.reduce((sum, day) => sum + eventsOn(day, kind), 0);
  const created = days.reduce((sum, day) => sum + day.created, 0);
  const busiest = days.reduce((best, day) => (eventsOn(day, kind) > eventsOn(best, kind) ? day : best), days[0]);
  const startPro = days[0]?.pro ?? 0;
  const pro = state.series.pro;
  const total = days.at(-1)?.total ?? state.series.workspaces;
  return {changes, created, busiest, startPro, pro, total, range: days.length, start: days[0]?.day};
}

function metricSummary(metric, numbers, kind) {
  const {changes, created, busiest, startPro, pro, total, range, start} = numbers;
  if (metric === 'new') return `${fmtNumber(created)} new in ${range} days`;
  if (metric === 'pro') return `${fmtNumber(pro)} active now · ${fmtNumber(startPro)} on ${shortDate(start)}`;
  if (metric === 'total') return `${fmtNumber(total)} workspaces now`;
  const scope = kind === 'All' ? '' : `${kind} `;
  if (!changes) return `No ${scope}changes in ${range} days`;
  return `${fmtNumber(changes)} ${scope}${changes === 1 ? 'change' : 'changes'} · busiest ${shortDate(busiest.day)} (${fmtNumber(eventsOn(busiest, kind))})`;
}

const infoTip = text =>
  `<span class="info"><button type="button" class="info-btn" aria-label="${escapeHtml(text)}">i</button><span class="info-bubble" role="tooltip">${escapeHtml(text)}</span></span>`;

function activityKpis(numbers, kind) {
  const tile = (
    id,
    label,
    value,
    sub,
  ) => `<button type="button" class="kpi" data-metric="${id}" aria-pressed="${state.activityMetric === id}" data-action="metric:${id}">
      <span class="kpi-label">${label}</span><strong class="kpi-value" data-count="${value}">${fmtNumber(value)}</strong><span class="kpi-sub">${sub}</span></button>`;
  const changeSub = kind === 'All' ? `last ${numbers.range} days` : `${kind} · last ${numbers.range} days`;
  const proDelta = numbers.pro - numbers.startPro;
  return `<div class="kpis" role="group" aria-label="Choose what the chart shows">
    ${tile('changes', 'Changes', numbers.changes, changeSub)}
    ${tile('new', 'New workspaces', numbers.created, `last ${numbers.range} days`)}
    ${tile('pro', 'Active Pro now', numbers.pro, `${proDelta >= 0 ? '+' : ''}${fmtNumber(proDelta)} in ${numbers.range} days`)}
    ${tile('total', 'Total workspaces', numbers.total, 'all time')}
  </div>`;
}

function dailyTable(days) {
  const rows = [...days]
    .reverse()
    .map(
      day =>
        `<tr data-day="${day.day}"><th scope="row">${shortDate(day.day)}</th><td>${fmtNumber(eventsOn(day, 'All'))}</td><td>${fmtNumber(day.created)}</td><td>${fmtNumber(day.total)}</td><td>${fmtNumber(day.pro || 0)}</td></tr>`,
    )
    .join('');
  return `<div class="table-scroll daily-table"><table><caption class="sr-only">Daily numbers, newest first</caption>
    <thead><tr><th>Day</th><th>Changes</th><th>New</th><th>Total</th><th>Pro</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function mainChart(days, numbers) {
  const metric = state.activityMetric;
  const kind = state.activityFilter;
  const title = METRICS_TITLE[metric];
  const info = metric === 'pro' ? infoTip(PRO_NOTE) : '';
  // Bars grow only when the chart is new: another metric, range or category, not a day pick or a drawer.
  pendingChartKey = `${metric}|${state.activityRange}|${kind}|${state.chartView}`;
  const animate = pendingChartKey !== shownChartKey;
  const body =
    state.chartView === 'table'
      ? dailyTable(days)
      : `${columnChart({
          days,
          parts: metricParts(metric, kind),
          unit: METRIC_UNITS[metric],
          label: `${title}, last ${days.length} days`,
          selected: state.activityDay,
          action: day => `select-day:${day}`,
          animate,
        })}${metric === 'changes' && kind === 'All' ? legend(days) : ''}`;
  return `<section class="card ns-surface main-chart${state.chartExpanded ? ' expanded' : ''}" aria-labelledby="chart-title">
    <div class="chart-head">
      <div><h2 id="chart-title">${title}${info}</h2><p class="chart-summary">${metricSummary(metric, numbers, kind)}</p></div>
      <div class="chart-tools">
        <div class="ns-segmented" role="group" aria-label="Show as">${[
          ['chart', 'Chart'],
          ['table', 'Daily numbers'],
        ]
          .map(
            ([view, label]) =>
              `<button type="button" aria-pressed="${state.chartView === view}" data-action="chart-view:${view}">${label}</button>`,
          )
          .join('')}</div>
        <button type="button" class="ns-button ns-button--secondary" aria-expanded="${state.chartExpanded}" data-action="${state.chartExpanded ? 'collapse-chart' : 'expand-chart'}">${state.chartExpanded ? 'Close' : 'Expand'}</button>
      </div>
    </div>
    ${body}
  </section>`;
}

const METRICS_TITLE = {
  changes: 'Changes per day',
  new: 'New workspaces per day',
  pro: 'Active Pro workspaces',
  total: 'Total workspaces',
};

function legend(days) {
  const totals = Object.fromEntries(
    KIND_ORDER.map(kind => [kind, days.reduce((sum, day) => sum + (day.events[kind] || 0), 0)]),
  );
  const present = KIND_ORDER.filter(kind => totals[kind] > 0);
  return present.length
    ? `<ul class="ns-chart-legend">${present.map(kind => `<li data-kind="${kind}"><i></i>${kind} <b>${fmtNumber(totals[kind])}</b></li>`).join('')}</ul>`
    : '';
}

function activityGroups(entries) {
  if (!entries.length)
    return `<div class="feed-empty"><strong>No changes here</strong><p>Try another category or day, or wait for the next change.</p></div>`;
  const days = new Map();
  const dayName = date => {
    const age = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 864e5);
    return age === 0
      ? 'Today'
      : age === 1
        ? 'Yesterday'
        : new Intl.DateTimeFormat('en', {dateStyle: 'medium'}).format(date);
  };
  for (const entry of entries) {
    const day = dayName(new Date(entry.occurred_at));
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(entry);
  }
  const time = new Intl.DateTimeFormat('en', {timeStyle: 'short'});
  return [...days]
    .map(
      ([day, items]) =>
        `<section class="activity-day" aria-label="${escapeHtml(day)}"><h3>${escapeHtml(day)}</h3><ol class="ns-timeline">${items
          .map(entry => {
            const {kind, title, tone, note} = describeActivity(entry);
            const where = [entry.actor || 'System', entry.workspace_name, note]
              .filter(Boolean)
              .map(escapeHtml)
              .join(' · ');
            return `<li data-tone="${tone}" class="feed-row" role="button" tabindex="0" data-action="open-event:${entry.id}"><div><strong>${escapeHtml(title)}</strong><small>${where}</small></div>${pill(kind)}<time datetime="${escapeHtml(entry.occurred_at)}">${time.format(new Date(entry.occurred_at))}</time></li>`;
          })
          .join('')}</ol></section>`,
    )
    .join('');
}

function eventDrawer() {
  const entry = state.feed?.rows.find(row => String(row.id) === String(state.activityEvent));
  if (!entry) return '';
  const {kind, title} = describeActivity(entry);
  const when = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(entry.occurred_at));
  const details = Object.entries(entry.details || {})
    .map(
      ([key, value]) =>
        `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(typeof value === 'object' ? JSON.stringify(value) : String(value))}</dd></div>`,
    )
    .join('');
  return `<div class="drawer-backdrop" data-action="close-event"></div>
    <aside class="event-drawer" role="dialog" aria-modal="true" aria-labelledby="event-title">
      <header><div>${pill(kind)}<h2 id="event-title">${escapeHtml(title)}</h2></div><button type="button" class="ns-button ns-button--secondary" data-action="close-event">Close</button></header>
      <dl class="event-facts"><div><dt>When</dt><dd>${escapeHtml(when)} IST</dd></div><div><dt>Who</dt><dd>${escapeHtml(entry.actor || 'System')}</dd></div><div><dt>Workspace</dt><dd>${escapeHtml(entry.workspace_name || 'Platform')}</dd></div><div><dt>Type</dt><dd><code>${escapeHtml(entry.action)}</code></dd></div></dl>
      ${details ? `<h3>Details</h3><dl class="event-details">${details}</dl>` : ''}
    </aside>`;
}

function activityView() {
  const feed = state.feed || {total: 0, counts: {}, rows: []};
  const days = state.series ? state.series.days : [];
  const numbers = state.series ? activityNumbers(days, state.activityFilter) : null;
  const filters = ['All', ...KIND_ORDER.filter(kind => feed.counts[kind])];
  const from = feed.total ? state.activityOffset + 1 : 0;
  const to = Math.min(state.activityOffset + state.activityLimit, feed.total);
  const pageSizes = [5, 10, 20, 30, 50];
  const dayChip = state.activityDay
    ? `<span class="day-chip">${shortDate(state.activityDay)} <button type="button" class="ns-button ns-button--quiet" data-action="select-day:${state.activityDay}" aria-label="Clear day filter">Clear</button></span>`
    : '';
  const range = `<div class="ns-segmented" role="group" aria-label="Date range">${RANGES.map(n => `<button type="button" aria-pressed="${state.activityRange === n}" data-action="range:${n}">${n} days</button>`).join('')}</div>`;
  return `<div class="activity-page">
    ${heading('Platform activity', 'Health, change and recent events on one screen.', range)}
    ${numbers ? activityKpis(numbers, state.activityFilter) : ''}
    ${numbers ? mainChart(days, numbers) : ''}
    <section class="card ns-surface feed" aria-label="Change history">
      <div class="feed-toolbar">
        <div class="ns-segmented" role="group" aria-label="Filter activity">${filters.map(name => `<button type="button" aria-pressed="${state.activityFilter === name}" data-action="activity-filter:${name}">${name} <span>${name === 'All' ? feed.total : feed.counts[name] || 0}</span></button>`).join('')}</div>
        ${dayChip}
      </div>
      ${activityGroups(feed.rows)}
      <div class="feed-footer">
        <small role="status">${feed.total ? `Showing ${from}–${to} of ${feed.total}` : 'No changes match these filters'}</small>
        <div class="feed-pager">
          <label class="feed-size"><span>Rows per page</span><select class="ns-input" data-change="activity-size">${pageSizes.map(n => `<option value="${n}" ${n === state.activityLimit ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <button type="button" class="ns-button ns-button--secondary" data-action="activity-previous" ${state.activityOffset ? '' : 'disabled'}>Previous</button>
          <button type="button" class="ns-button ns-button--secondary" data-action="activity-next" ${to < feed.total ? '' : 'disabled'}>Next</button>
        </div>
      </div>
    </section>
    ${eventDrawer()}
    ${state.chartExpanded ? '<div class="expand-backdrop" data-action="collapse-chart"></div>' : ''}
  </div>`;
}

function detailView() {
  const detail = state.detail;
  const operator = state.account.operator;
  const themes = canTheme(detail) ? [['themes', 'Themes']] : [];
  const tabs = operator
    ? [
        ['access', 'Feature access'],
        ['team', 'Members'],
        ...themes,
        ['contract', detail.kind === 'company' ? 'Contract' : 'Subscription'],
        ['audit', 'Activity'],
      ]
    : [['team', 'Members'], ...themes];
  const current = tabs.some(([key]) => key === state.detailTab) ? state.detailTab : tabs[0][0];
  return `${heading(escapeHtml(detail.name), `${titleCase(detail.kind)} workspace · ${titleCase(detail.plan)}`, action(operator ? 'Back to workspaces' : 'Back to account', operator ? 'directory' : 'account', 'secondary'))}
    ${metricCards([
      ['Plan', titleCase(detail.plan)],
      ['Status', titleCase(detail.status)],
      [
        detail.contract ? 'Members / seats' : 'Members',
        detail.contract ? `${detail.members.length} / ${detail.contract.seats}` : detail.members.length,
      ],
      ['Features available', `${detail.features.length} of ${state.catalog.length}`],
    ])}
    <nav class="ns-segmented section-tabs" aria-label="Workspace sections">${tabs.map(([key, label]) => `<button type="button" aria-pressed="${current === key}" data-action="tab:${key}">${label}</button>`).join('')}</nav>
    ${current === 'access' ? `<section class="card ns-surface"><div class="card-head"><div><h2>Workspace features</h2><p>Overrides apply to the active plan. Global availability still applies.</p></div>${action(detail.status === 'suspended' ? 'Reactivate workspace' : 'Suspend workspace', `status:${detail.status}`, detail.status === 'suspended' ? 'secondary' : 'secondary danger')}</div>${detail.kind === 'company' ? `<div class="workspace-id"><div><small>Workspace ID</small><code>${detail.id}</code></div>${action('Copy ID', 'copy-workspace-id', 'quiet')}</div>` : ''}${featureRows(detail.features, detail.overrides)}</section>` : ''}
    ${current === 'team' ? teamSection(detail) : ''}
    ${current === 'themes' ? themeSection(detail) : ''}
    ${current === 'contract' ? `<section class="card ns-surface">${detail.contract ? `<h2>Commercial agreement</h2><form data-form="contract">${contractInputs(detail.contract)}<button class="ns-button primary">Save agreement</button></form>` : `<h2>Subscription</h2><p>${detail.subscription ? `${escapeHtml(titleCase(detail.subscription.status))} · Current period ends ${dateLabel(detail.subscription.periodEnd)}` : 'No paid subscription.'}</p>`}</section>` : ''}
    ${current === 'audit' ? auditList(detail.audit) : ''}`;
}

function catalogView() {
  // A feature that needs another one is off whenever that one is off.
  const parent = feature => state.catalog.find(item => item.key === feature.requires);
  const live = feature => feature.available && (!parent(feature) || live(parent(feature)));
  const inFree = feature => live(feature) && feature.free && (!parent(feature) || inFree(parent(feature)));
  const enabled = state.catalog.filter(live).length;
  const toggle = (feature, kind, label, checked, description, blocked) =>
    `<label class="ns-setting-row"><span><strong>${label}</strong><small>${escapeHtml(description)}</small></span><span class="ns-switch"><input type="checkbox" aria-label="${escapeHtml(feature.label)} ${kind === 'plan' ? 'in Free plan' : 'availability'}" data-change="${kind}" data-feature="${escapeHtml(feature.key)}" ${checked && !blocked ? 'checked' : ''} ${blocked ? 'disabled' : ''}><span class="ns-switch-track" aria-hidden="true"><span class="ns-switch-thumb"></span></span></span></label>`;
  const card = feature => {
    const needs = parent(feature);
    const off = needs && !live(needs);
    const proOnlyParent = needs && !off && !inFree(needs);
    const access = off
      ? `Off because ${needs.label} is disabled.`
      : !feature.available
        ? 'Unavailable in every workspace until enabled.'
        : inFree(feature)
          ? 'Included in Free and Pro plans.'
          : 'Available through Pro or company access.';
    return `<article class="ns-surface catalog-card"><header><h3>${escapeHtml(feature.label)}</h3>${pill(live(feature) ? 'Enabled' : 'Disabled', live(feature) ? 'mint' : 'rose')}</header>${needs ? `<p class="catalog-needs">Needs ${escapeHtml(needs.label)}</p>` : ''}<p class="catalog-access">${escapeHtml(access)}</p><div class="catalog-settings">${toggle(feature, 'catalog', 'Feature availability', feature.available, off ? `Turn on ${needs.label} first` : 'Allow this feature across NoteStream', off)}${toggle(feature, 'plan', 'Include in Free', feature.free, off ? `Turn on ${needs.label} first` : proOnlyParent ? `${needs.label} is not in Free` : feature.available ? 'Also available to signed-out users' : 'Saved preference; applies when enabled', off || proOnlyParent)}</div></article>`;
  };
  return `${heading('Product catalog')}
    ${pageHero({mark: '◈', title: `${enabled} of ${state.catalog.length} features enabled`, sub: 'Changes save immediately and apply across all workspaces.', chips: pill(`${state.catalog.length - enabled} disabled`, state.catalog.length - enabled ? 'rose' : 'mint')})}
    ${metricCards([
      ['Features', state.catalog.length],
      ['Enabled', enabled],
      ['Disabled', state.catalog.length - enabled],
      ['In Free plan', state.catalog.filter(inFree).length],
    ])}
    <div class="catalog-groups">${
      moduleGroups(
        'catalog',
        features => {
          const off = features.filter(feature => !live(feature)).length;
          return `<span class="ns-badge">${features.length} ${features.length === 1 ? 'feature' : 'features'}</span>${off ? pill(`${off} disabled`, 'rose') : ''}`;
        },
        features => `<div class="catalog-grid">${features.map(card).join('')}</div>`,
      ) ||
      '<section class="card ns-surface empty"><h2>No features available</h2><p>The product catalog is currently empty.</p></section>'
    }${themeSales()}</div>`;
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
const tabPaths = {access: 'features', team: 'members', themes: 'themes', contract: 'contract', audit: 'activity'};
function routePath() {
  switch (state.view) {
    case 'directory':
      return '#/workspaces';
    case 'create':
      return '#/workspaces/new';
    case 'detail':
      return `#/workspaces/${state.detail.id}/${tabPaths[state.detailTab] || 'features'}`;
    case 'catalog':
      return '#/catalog';
    case 'activity':
      return '#/activity';
    case 'mfa':
      return '#/verify';
    default:
      return '#/account';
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
    if (state.detailTab === 'themes') {
      if (canTheme(state.detail)) await loadThemes(id);
      else state.detailTab = operator ? 'access' : 'team';
    }
  } else if (page === 'workspaces' && operator) {
    if (id === 'new') state.view = 'create';
    else await directory();
  } else if (page === 'catalog' && operator) {
    await productCatalog();
  } else if (page === 'activity' && operator) {
    await Promise.all([activitySeries(), activityFeed()]);
    state.view = 'activity';
  } else if (page === 'verify') {
    state.mfa = await api('auth/mfa/factors');
    state.view = 'mfa';
  } else state.view = 'account';
}

let shownScreen = '';
// KPI numbers count up from zero when they first appear or their data changes. The real value is already in the
// page, so a missed frame, a screen reader or reduced motion all still show the right number.
function countUp(scope) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of scope.querySelectorAll('[data-count]')) {
    const target = Number(el.dataset.count);
    if (!Number.isFinite(target) || target === 0) continue;
    const start = performance.now();
    const duration = 700;
    const tick = now => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      el.textContent = fmtNumber(Math.round(target * eased));
      if (t < 1 && el.isConnected) requestAnimationFrame(tick);
      else el.textContent = fmtNumber(target);
    };
    requestAnimationFrame(tick);
  }
}

// Entrance motion plays when a screen first appears, not on every re-render: sign in per step, the shell once per
// session, the chart bars and KPI numbers when their data changes.
let shownAuth = '';
let shellShown = false;
let shownChartKey = '';
let pendingChartKey = '';

function render() {
  if (!state.account) {
    shellShown = false;
    shownChartKey = '';
    const step = `${invite ? 'invite' : subscribeEntry ? 'subscribe' : 'sign-in'}:${authEmail ? 'code' : 'email'}`;
    const firstAuth = step !== shownAuth;
    shownAuth = step;
    root.innerHTML = authScreen(firstAuth);
    return;
  }
  shownAuth = '';
  const firstShell = !shellShown;
  shellShown = true;
  const views = {
    account: accountView,
    directory: directoryView,
    detail: detailView,
    create: createView,
    catalog: catalogView,
    mfa: mfaView,
    activity: activityView,
  };
  syncAddress();
  const screen = `${state.view}:${state.detailTab}:${state.detail?.id || ''}`;
  const entering = screen !== shownScreen;
  shownScreen = screen;
  const body = views[state.view]();
  root.innerHTML = `<a class="skip-link" href="#main-content">Skip to content</a><div class="shell${firstShell ? ' shell-enter' : ''}${navCollapsed ? ' nav-collapsed' : ''}">${sidebar()}<div class="stage">${topbar()}<main class="workspace${entering ? ' ns-enter' : ''}" id="main-content">${body}${state.inviteUrl ? `<section class="callout ns-surface invite-url"><div><strong>Invitation ready</strong><p>Share this link securely with the invited person.</p><input class="ns-input" readonly aria-label="Invitation link" value="${escapeHtml(state.inviteUrl)}"></div>${action('Copy link', 'copy-invite', 'primary')}${action('Dismiss', 'dismiss-invite', 'quiet')}</section>` : ''}</main></div></div>`;
  sizeCharts(root);
  if (state.view === 'activity') {
    if (pendingChartKey !== shownChartKey) countUp(root);
    shownChartKey = pendingChartKey;
  } else shownChartKey = '';
  const nav = root.querySelector('.side-nav');
  const selected = nav?.querySelector('.selected');
  if (selected && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, selected.offsetLeft - 12);
}

function contractValues(data) {
  const keys = ['reference', 'amount_minor', 'currency', 'cadence', 'seats', 'starts_at', 'ends_at'];
  return {...Object.fromEntries(keys.map(key => [key, data.get(key)])), grants: data.getAll('grants')};
}

async function updateWorkspace(action, values) {
  await api('workspace/action', {id: state.detail.id, action, values});
  await workspace(state.detail.id);
  showNotice('Workspace updated.');
}

async function handleAction(input) {
  const [id, arg, extra] = input.split(':');
  if (id !== 'copy-invite') state.inviteUrl = undefined;
  switch (id) {
    case 'change-email':
      authEmail = '';
      break;
    case 'logout':
      await api('auth/logout');
      history.replaceState(null, '', location.pathname);
      state.account = null;
      state.view = 'account';
      authEmail = '';
      break;
    case 'account':
      state.view = 'account';
      await loadAccount();
      break;
    case 'directory':
      state.offset = 0;
      await directory();
      break;
    case 'catalog':
      await productCatalog();
      break;
    case 'activity-filter':
      state.activityFilter = arg;
      state.activityOffset = 0;
      await activityFeed();
      break;
    case 'metric':
      state.activityMetric = arg;
      break;
    case 'range':
      state.activityRange = Number(arg);
      await activitySeries();
      break;
    case 'select-day':
      state.activityDay = state.activityDay === arg ? '' : arg;
      state.activityOffset = 0;
      await activityFeed();
      break;
    case 'clear-day':
      state.activityDay = '';
      state.activityOffset = 0;
      await activityFeed();
      break;
    case 'chart-view':
      state.chartView = arg;
      break;
    case 'expand-chart':
      state.chartExpanded = true;
      break;
    case 'collapse-chart':
      state.chartExpanded = false;
      break;
    case 'open-event':
      state.activityEvent = arg;
      break;
    case 'close-event':
      state.activityEvent = null;
      break;
    case 'activity-previous':
      state.activityOffset = Math.max(0, state.activityOffset - state.activityLimit);
      await activityFeed();
      break;
    case 'activity-next':
      state.activityOffset += state.activityLimit;
      await activityFeed();
      break;
    case 'activity':
      await Promise.all([activitySeries(), activityFeed()]);
      state.view = 'activity';
      break;
    case 'clear-search':
      state.search = '';
      state.kind = '';
      state.offset = 0;
      await directory();
      break;
    case 'previous':
      state.offset = Math.max(0, state.offset - 25);
      await directory();
      break;
    case 'next':
      state.offset += 25;
      await directory();
      break;
    case 'create':
      state.view = 'create';
      break;
    case 'workspace':
      state.detailTab = state.account.operator ? 'access' : 'team';
      await workspace(arg);
      break;
    case 'kind-switch':
      // Filter at once, and keep whatever is already typed in the search box.
      state.search = root.querySelector('[data-form=search] [name=search]').value;
      state.kind = arg;
      state.offset = 0;
      await directory();
      break;
    case 'tab':
      if (arg === 'themes') await loadThemes(state.detail.id);
      state.detailTab = arg;
      break;
    case 'personal': {
      const {id: workspaceId} = await api('account/personal');
      sessionStorage.setItem('ns-workspace', workspaceId);
      await loadAccount();
      break;
    }
    case 'accept': {
      const result = await api('invite/accept', {token: invite});
      invite = null;
      sessionStorage.removeItem('ns-invite');
      history.replaceState(null, '', '/#account');
      sessionStorage.setItem('ns-workspace', result.id);
      await loadAccount();
      showNotice('Invitation accepted.');
      break;
    }
    case 'checkout':
      state.checkoutUrl = (await api('billing/checkout', {interval: arg, id: extra})).url;
      sessionStorage.setItem('ns-checkout', '1');
      void checkPayment();
      break;
    case 'cancel':
      if (
        !(await confirmDialog({
          title: 'Cancel your Pro subscription?',
          message: 'A paid period stays active until it ends.',
          confirmLabel: 'Cancel subscription',
          cancelLabel: 'Keep Pro',
          danger: true,
        }))
      )
        break;
      await api('billing/cancel', {id: arg});
      state.checkoutUrl = undefined;
      await loadAccount();
      showNotice('Subscription cancelled.');
      break;
    case 'status': {
      const status = arg === 'suspended' ? 'active' : 'suspended';
      if (
        await confirmDialog(
          status === 'suspended'
            ? {
                title: 'Suspend this workspace?',
                message: 'Its members lose product access until you reactivate it.',
                confirmLabel: 'Suspend',
                danger: true,
              }
            : {
                title: 'Reactivate this workspace?',
                message: 'Its members get product access again.',
                confirmLabel: 'Reactivate',
              },
        )
      )
        await updateWorkspace('status', {status});
      break;
    }
    case 'remove':
      if (
        await confirmDialog({
          title: 'Remove this member?',
          message: 'They lose access through this workspace.',
          confirmLabel: 'Remove',
          danger: true,
        })
      )
        await updateWorkspace('remove-member', {user: arg});
      break;
    case 'revoke':
      if (
        await confirmDialog({
          title: 'Revoke this invitation?',
          message: 'The invitation link stops working.',
          confirmLabel: 'Revoke',
          danger: true,
        })
      )
        await updateWorkspace('revoke-invite', {id: arg});
      break;
    case 'mfa': {
      state.mfa = await api('auth/mfa/factors');
      state.view = 'mfa';
      break;
    }
    case 'copy-workspace-id':
      await navigator.clipboard.writeText(state.detail.id);
      showNotice('Workspace ID copied.');
      break;
    case 'copy-invite':
      await navigator.clipboard.writeText(state.inviteUrl);
      showNotice('Invitation link copied.');
      break;
    case 'dismiss-invite':
      break;
  }
  render();
}

async function handleForm(form) {
  const data = new FormData(form);
  switch (form.dataset.form) {
    case 'email':
      await api('auth/start', {email: data.get('email')});
      authEmail = data.get('email');
      break;
    case 'verify':
      await api('auth/verify', {email: authEmail, code: data.get('code')});
      authEmail = '';
      state.view = 'account';
      await loadAccount();
      if (state.account.operator && !invite && !subscribeEntry) await directory();
      break;
    case 'mfa':
      await api('auth/mfa/verify', {id: state.mfa.id, code: data.get('code')});
      await loadAccount();
      await directory();
      break;
    case 'company': {
      const result = await api('admin/company', {
        name: data.get('name'),
        email: data.get('email'),
        contract: contractValues(data),
      });
      await workspace(result.id);
      state.detailTab = 'team';
      state.inviteUrl = result.inviteUrl;
      showNotice('Company workspace created.');
      break;
    }
    case 'contract':
      await updateWorkspace('contract', contractValues(data));
      break;
    case 'invite': {
      const result = await api('invite', {id: state.detail.id, email: data.get('email'), role: data.get('role')});
      await workspace(state.detail.id);
      state.inviteUrl = result.inviteUrl;
      showNotice('Invitation created.');
      break;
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
    case 'switch':
      sessionStorage.setItem('ns-workspace', target.value);
      await loadAccount();
      break;
    case 'member':
      state.memberId = target.value;
      break;
    case 'activity-size':
      state.activityLimit = Number(target.value);
      state.activityOffset = 0;
      await activityFeed();
      break;
    case 'feature': {
      const user = target.dataset.target || undefined;
      await updateWorkspace(user ? 'member-feature' : 'workspace-feature', {
        user,
        feature: target.dataset.feature,
        enabled: target.value === 'inherit' ? null : target.value === 'true',
      });
      break;
    }
    // Theme controls save at once. On an error, run() redraws from the unchanged state, so the control flips back.
    case 'theme-default':
      await saveTheme(null, target.value || null, Boolean(target.value && state.themes.default?.locked));
      break;
    case 'theme-default-lock':
      await saveTheme(null, state.themes.default.skin, target.checked);
      break;
    case 'theme-member': {
      const row = state.themes.members.find(item => item.userId === target.dataset.target);
      await saveTheme(target.dataset.target, target.value || null, Boolean(target.value && row?.locked));
      break;
    }
    case 'theme-lock': {
      const row = state.themes.members.find(item => item.userId === target.dataset.target);
      await saveTheme(target.dataset.target, row.skin, target.checked);
      break;
    }
    case 'theme-grant': {
      const id = state.detail.id;
      await api('admin/theme-grant', {
        workspace: id,
        theme: target.dataset.target,
        granted: target.value === 'default' ? null : target.value === 'true',
      });
      await loadThemes(id);
      showNotice('Theme access saved.');
      break;
    }
    case 'theme-flag': {
      const {target: theme, feature: flag} = target.dataset;
      const {available, free, pro} = state.themeSales.find(row => row.id === theme);
      if (!target.checked && !(await confirmDialog({...THEME_OFF[flag], danger: true}))) break;
      await api('admin/theme-plan', {theme, available, free, pro, [flag]: target.checked});
      state.themeSales = await api('admin/theme-catalog');
      showNotice('Product catalog updated.');
      break;
    }
    case 'plan': {
      const free = target.checked;
      if (
        !free &&
        !(await confirmDialog({
          title: 'Move this feature to Pro only?',
          message: `Free and signed-out users lose it.${alsoOff(target.dataset.feature)}`,
          confirmLabel: 'Make Pro only',
          danger: true,
        }))
      )
        break;
      await api('admin/plan', {feature: target.dataset.feature, free});
      state.catalog = await api('catalog');
      showNotice('Product catalog updated.');
      break;
    }
    case 'catalog': {
      const enabled = target.checked;
      if (
        !enabled &&
        !(await confirmDialog({
          title: 'Disable this feature?',
          message: `It becomes unavailable in every workspace until you enable it again.${alsoOff(target.dataset.feature)}`,
          confirmLabel: 'Disable',
          danger: true,
        }))
      )
        break;
      await api('admin/catalog', {feature: target.dataset.feature, enabled});
      state.catalog = await api('catalog');
      showNotice('Product catalog updated.');
      break;
    }
  }
  render();
}

let busy = false;
async function run(control, operation, restore) {
  if (busy) return;
  busy = true;
  const previousView = `${state.view}:${state.detailTab}`;
  const focusKey =
    control &&
    ['action', 'change', 'feature', 'target']
      .filter(key => control.dataset[key] !== undefined)
      .map(key => `[data-${key}="${CSS.escape(control.dataset[key])}"]`)
      .join('');
  const previousText = control?.textContent;
  root.setAttribute('aria-busy', 'true');
  if (control) {
    control.disabled = true;
    if (control.tagName === 'BUTTON') control.textContent = 'Please wait…';
  }
  try {
    await operation();
  } catch (error) {
    showNotice(error.message, true);
    if (restore) render();
  } finally {
    busy = false;
    root.removeAttribute('aria-busy');
    if (control?.isConnected) {
      control.disabled = false;
      if (control.tagName === 'BUTTON') control.textContent = previousText;
      // A dialog cannot hand focus back to a control that was disabled while it was open.
      if (document.activeElement === document.body) control.focus({preventScroll: true});
    } else if (!root.querySelector('.invite-url input:focus')) {
      const changedView = previousView !== `${state.view}:${state.detailTab}`;
      const target = changedView ? root.querySelector('h1') : focusKey ? root.querySelector(focusKey) : null;
      (target || root.querySelector('form input, h1'))?.focus({preventScroll: !changedView});
    }
  }
}

// Sidebar and theme controls change the page in place (no re-render), so their animations are not cut short.
root.addEventListener('click', event => {
  const theme = event.target.closest('.theme-toggle');
  if (theme) {
    window.nsTheme.set(themeNext(document.documentElement.dataset.theme));
    syncThemeToggle();
    return;
  }
  const nav = event.target.closest('[data-ui="nav"]');
  if (nav) {
    navCollapsed = !navCollapsed;
    try {
      localStorage.setItem(NAV_KEY, navCollapsed ? 'collapsed' : 'open');
    } catch {
      /* still works for this visit */
    }
    root.querySelector('.shell')?.classList.toggle('nav-collapsed', navCollapsed);
    nav.setAttribute('aria-expanded', String(!navCollapsed));
    nav.setAttribute('aria-label', `${navCollapsed ? 'Show' : 'Hide'} sidebar`);
    return;
  }
  const control = event.target.closest('[data-action]');
  if (control) run(control, () => handleAction(control.dataset.action));
});
// Rows and bars are buttons for keyboard users too; Escape closes the drawer or the expanded chart.
root.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[role=button][data-action]')) {
    event.preventDefault();
    event.target.click();
  }
  if (event.key === 'Escape' && state.account && (state.activityEvent || state.chartExpanded)) {
    state.activityEvent = null;
    state.chartExpanded = false;
    render();
  }
});
root.addEventListener('submit', event => {
  event.preventDefault();
  // Enter searches at once, even while another request is still running.
  if (event.target.dataset.form === 'search') return directorySearch.now(event.target.elements.search.value);
  run(event.submitter, () => handleForm(event.target));
});
// "toggle" does not bubble. Remembering open groups keeps them open across re-renders.
root.addEventListener(
  'toggle',
  ({target}) => {
    if (target.dataset.group) state.openGroups[target.open ? 'add' : 'delete'](target.dataset.group);
  },
  true,
);
// Search while typing. Only the results are redrawn, so the box keeps focus.
const directorySearch = createSearch(async (search, isLatest) => {
  try {
    const directory = await api('admin/directory', {search, kind: state.kind, offset: 0});
    const results = root.querySelector('#directory-results');
    if (!isLatest() || !results) return;
    Object.assign(state, {directory, search, offset: 0});
    results.innerHTML = directoryResults();
    root.querySelector('.result-count').textContent = resultCount();
  } catch (error) {
    showNotice(error.message, true);
  }
});
root.addEventListener('input', ({target}) => {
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
    try {
      await openRoute();
    } finally {
      render();
    }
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
    try {
      await loadAccount();
    } catch {
      break;
    }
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
