// sales-ia-v2 N1 - the Sales & Marketing tabs (Dashboard · Pipeline ·
// Actions), their sub-views, and where the selection lives: ?tab= / ?view= in
// the URL, mirrored to localStorage as a per-viewer convenience. Every older
// home (sales-ia-v1 tabs, ?gview=, prospector_goals_view) maps to its new one.
// dashboard-v3 (A2): the Dashboard sub-views keep their ids and change their words - overview = Home, analytics = Email,
// scorecard (Seif's weekly view, its own sub-view again), sources; Sequenced is gone (an old link to it lands on Email,
// a stored 'sequenced' falls back to Home). Sources (lead-source-v1 B4) = who brought each lead, by partner / rep / office.
// Calls (fathom-notes-v1 REV 2 F11) = the log of every call note, from Fathom or pasted.
// Funnel (audience-funnel-v1 T4) = the account funnel: every approached company, its audience, what came back.
// Plan (company-plan-v1 P1) = the year's goals down to this week, each read from the Funnel or the Scorecard.
// Goals (category-scorecard-v1 D13) = the scorecard by category: one row per vertical, its companies in a drawer.
// Company context (company-context-v1 X2) = what the workspace knows about itself, read by every draft.
// homelover-team-emails-v1: Settings = workspace settings (owner edits, everyone else reads); Team emails first.
// owners-and-verticals-v1 V3: Mine = the member's hub (?tab=mine; the nav shows it under the member's first name);
// Settings gains Verticals (the list every screen reads) and Owners (the workspace owner's board).
export const TABS = [['dashboard', 'Home'], ['mine', 'Mine'], ['pipeline', 'Pipeline'], ['actions', 'Actions'], ['settings', 'Settings']];
export const SUB_VIEWS = {
  pipeline: [['top-targets', 'Top targets'], ['companies', 'Companies'], ['clients', 'Clients'], ['priorities', 'Map'], ['people', 'People'], ['partners', 'Partner workflow'], ['campaigns', 'Campaigns']],
  dashboard: [['overview', 'Overview'], ['goals', 'Goals'], ['analytics', 'Email'], ['scorecard', 'Scorecard'], ['sources', 'Sources'], ['calls', 'Calls'], ['funnel', 'Funnel'], ['plan', 'Plan']],
  settings: [['team-emails', 'Team emails'], ['funnel-model', 'Funnel model'], ['company-context', 'Company context'], ['plan', 'Plan'], ['verticals', 'Verticals'], ['owners', 'Owners']],
};
export const DEFAULT_TAB = 'actions';
export const SALES_NAV = 'prospector:sales-nav';
// facade-v1 P1: Home is the dashboard tab - every one of its views, Overview first, carries the sub-tab bar, so there
// is always a way back. Settings shows none: the shell's Settings list is its one navigation.
export const subViewsFor = tab => (tab === 'settings' ? null : SUB_VIEWS[tab] || null);
export const DEFAULT_VIEW = { pipeline: 'companies', dashboard: 'overview', settings: 'team-emails' };
// The Website visitors report moved into Pipeline as a channel (?channel=).
export const VISITOR_CHANNEL = 'website_visit';

// The v1 Weekly report is gone (dashboard-v3): its links open the Scorecard, Seif's weekly page; Sequenced -> Email.
const dashView = v => (v === 'weekly' ? 'scorecard' : v === 'sequenced' ? 'analytics' : v);
// Old tab -> [tab, view (null = keep / default), channel?]
const OLD_TABS = {
  today: () => ['actions'],
  huddle: () => ['pipeline', 'people'],
  reports: v => (v === 'visitors' ? ['pipeline', 'companies', VISITOR_CHANNEL] : ['dashboard', dashView(v)]),
  dashboard: v => ['dashboard', dashView(v)],
  pipeline: v => ['pipeline', v === 'board' ? 'companies' : v],
};
const OLD_VIEWS = { sequenced: ['dashboard', 'analytics'] };
const LEGACY = { report: ['dashboard', 'scorecard'], week: ['actions'], partners: ['pipeline', 'partners'], companies: ['dashboard', 'analytics'], pipeline: ['pipeline', 'companies'] };

// localStorage keys: prospector_sales_tab + prospector_sales_view (written
// here); prospector_goals_view is read once for the mapping, never written.
const TAB_KEY = 'prospector_sales_tab';
const VIEW_KEY = 'prospector_sales_view';
const LEGACY_KEY = 'prospector_goals_view';
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };

function upgrade(tab, view) {
  if (tab === 'pipeline' && OLD_VIEWS[view]) return OLD_VIEWS[view];
  return OLD_TABS[tab] ? OLD_TABS[tab](view) : [tab, view];
}

export function normalizeNav(tab, view) {
  const [t0, v0, channel] = upgrade(tab, view);
  const t = TABS.some(([id]) => id === t0) ? t0 : DEFAULT_TAB;
  const ids = (SUB_VIEWS[t] || []).map(([id]) => id);
  const out = { tab: t, view: ids.includes(v0) ? v0 : DEFAULT_VIEW[t] || null };
  return channel ? { ...out, channel } : out;
}

// URL ?tab= wins, then an old ?gview=, then what this browser last showed
// (new keys first, the old Goals view only while no new key exists).
export function navFrom({ tab, view, gview, storedTab, storedView, storedLegacy }) {
  if (tab) return normalizeNav(tab, view);
  const legacy = LEGACY[gview] || (!storedTab && LEGACY[storedLegacy]);
  if (legacy) return normalizeNav(legacy[0], legacy[1]);
  // A browser that last showed Sequenced opens on the tab's default (Home), not on Email (A2).
  return normalizeNav(storedTab, storedView === 'sequenced' ? null : storedView);
}

export function readNav() {
  const p = new URLSearchParams(window.location.search);
  // A bare /?visitors=<company_key> (FIX touch-truth T3) is Pipeline > Companies.
  const visitor = !p.get('tab') && p.get('visitors') && p.get('visitors') !== '1';
  const nav = navFrom({ tab: visitor ? 'pipeline' : p.get('tab'), view: visitor ? 'companies' : p.get('view'), gview: p.get('gview'), storedTab: read(TAB_KEY), storedView: read(VIEW_KEY), storedLegacy: read(LEGACY_KEY) });
  if (nav.channel) {
    const url = new URL(window.location.href);
    url.searchParams.set('channel', nav.channel);
    window.history.replaceState(window.history.state, '', url);
  }
  return nav;
}

export function writeNav(tab, view) {
  try {
    localStorage.setItem(TAB_KEY, tab);
    if (view) localStorage.setItem(VIEW_KEY, view); else localStorage.removeItem(VIEW_KEY);
    localStorage.removeItem(LEGACY_KEY);
  } catch { /* private mode */ }
  const url = new URL(window.location.href);
  url.searchParams.set('tab', tab);
  if (view) url.searchParams.set('view', view); else url.searchParams.delete('view');
  url.searchParams.delete('gview');
  window.history.replaceState(window.history.state, '', url);
  // app-shell-v2: the shell's nav marks its active item from this (the page owns the selection, the shell follows).
  window.dispatchEvent(new CustomEvent(SALES_NAV, { detail: { tab, view: view || null } }));
}

// company-panel-v3 D2 "Copy link": Pipeline > Companies with that company's window open (?open=<type>-<id>).
export const companyWindowUrl = (row, href = window.location.href) => { const u = new URL(href); u.search = ''; u.searchParams.set('tab', 'pipeline'); u.searchParams.set('view', 'companies'); u.searchParams.set('open', `${row.type}-${row.id}`); return u.toString(); };
export const readOpenParam = (search = window.location.search) => { const v = new URLSearchParams(search).get('open') || ''; return /^(partner|employer|target)-[0-9a-f-]{36}$/i.test(v) ? v : null; };
export function clearOpenParam() { const u = new URL(window.location.href); if (!u.searchParams.has('open')) return; u.searchParams.delete('open'); window.history.replaceState(window.history.state, '', u); }

// company-panel-v2 - Pipeline > People filtered to one company: ?company=<partner|employer>:<id>&cname=<name>.
export function readPeopleCompany(search = window.location.search) {
  const p = new URLSearchParams(search);
  const [type, id] = (p.get('company') || '').split(':');
  return ['partner', 'employer'].includes(type) && id ? { type, id, name: p.get('cname') || '' } : null;
}
export function writePeopleCompany(company) {
  const url = new URL(window.location.href);
  if (company) { url.searchParams.set('company', `${company.type}:${company.id}`); url.searchParams.set('cname', company.name || ''); }
  else { url.searchParams.delete('company'); url.searchParams.delete('cname'); }
  window.history.replaceState(window.history.state, '', url);
}

// The ?owner= value: a member's first name, lower case (the Who filter's slug).
export const slugOf = name => name.split(' ')[0].toLowerCase();
// owners-and-verticals-v1 (rulings 1500 ii): a stage clicked on a member's hub lands on Pipeline › Companies with
// ?owner=<slug>&stage=<stage id> on the address.
export function writeStageFocus(name, stage) {
  const url = new URL(window.location.href);
  url.searchParams.set('owner', slugOf(name));
  url.searchParams.set('stage', stage);
  window.history.replaceState(window.history.state, '', url);
}
