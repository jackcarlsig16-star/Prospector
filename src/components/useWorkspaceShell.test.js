import { renderHook, act } from '@testing-library/react';
import { useWorkspaceShell } from './useWorkspaceShell';
import { scoutApi } from './scout/scoutApi';
import { goalsApi } from './salesAnalytics/goals/goalsApi';
import { SALES_NAV } from './salesAnalytics/salesNav';
import { readThread } from './scout/scoutModel';
import { FOCUS_FIELD } from '../shell/ShellSearch';

// app-shell-v2 Stage 3 (W1 / W2) - where an ask from the header's one field goes: a short answer stays in the panel, a
// list or a command opens the Scout WINDOW over the page (no navigation), and on the Scout page every ask is that
// page's own (the field is its composer). Invented names; 0 server.
jest.mock('./scout/scoutApi', () => ({ scoutApi: { quick: jest.fn(), ask: jest.fn(), pills: jest.fn() } }));
jest.mock('./salesAnalytics/goals/goalsApi', () => ({ TODOS_CHANGED: 'test:todos', PAGE_LOAD_FAILURES: 'test:failures', goalsApi: { today: jest.fn(), members: jest.fn(), pageOpen: jest.fn() } }));
jest.mock('./salesAnalytics/goals/AttentionDrawer', () => () => null);
jest.mock('../utils/authSession', () => ({ signOut: jest.fn() }));

const B1 = { id: 'b1', name: 'Northwind', color: '#E2418A', features: { goals_sales: true } };
const me = { profile: { id: 'u1' }, memberships: [{ business_id: 'b1', role: 'member' }] };
const row = i => ({ entity: 'todos', id: `t${i}`, title: `To-do ${i}`, open: { page: 'sales', params: { open: `todo:t${i}` } } });
const reply = rows => ({ answer_md: 'Said.', summary: 'Said.', sections: [{ title: 'Rows', rows }], items: rows, usage: null, cap: { used: 1, max: 40 }, context_stats: { reads: [], rows_by_entity: { todos: rows.length } } });
const mount = (over = {}) => {
  const nav = { setPage: jest.fn(), setBusinessPage: jest.fn() };
  const props = { me, activeUser: { name: 'Ana Member' }, page: 'business-detail', businessPage: 'sales-analytics', activeBusiness: B1, businesses: [B1], compact: false, showAdmin: false, showUiKit: false, ideasBadge: 0, openScoutItem: jest.fn(), onSelectBusiness: jest.fn(), onAllWorkspaces: jest.fn(), onOpenDigest: jest.fn(), onOpenBugReport: jest.fn(), onOpenProfile: jest.fn(), legacyScout: null, ...nav, ...over };
  const hook = renderHook(p => useWorkspaceShell(p), { initialProps: props });
  const field = () => hook.result.current.shell.search({}).props;
  return { ...hook, props, nav, field };
};
beforeEach(() => { localStorage.clear(); scoutApi.ask.mockReset(); scoutApi.pills.mockReset().mockResolvedValue({ pills: ['who visited this week', 'what should I do today'] }); goalsApi.pageOpen.mockReset().mockResolvedValue({ ok: true }); goalsApi.members.mockReset().mockResolvedValue([{ user_id: 'u1', name: 'Ana Member', color: '#6F8CF0' }]); goalsApi.today.mockReset().mockResolvedValue({ badge: 3 }); });

test('a short answer stays in the panel; a list opens the Scout window on the thread; a command is planned in the window only with rows on screen (B4) - none of them changes the page', async () => {
  const h = mount();
  await act(async () => {});
  // B5: the empty field's pills are the server's, read once for the workspace
  expect(scoutApi.pills).toHaveBeenCalledTimes(1);
  expect(scoutApi.pills).toHaveBeenCalledWith('b1');
  expect(h.field().pills).toEqual(['who visited this week', 'what should I do today']);
  expect(h.result.current.scout).toEqual(expect.objectContaining({ open: false, seed: null, pageSeed: null }));
  scoutApi.ask.mockResolvedValueOnce(reply([row(1)]));
  let out;
  await act(async () => { out = await h.field().onAsk('who owns metro life'); });
  expect(out).toEqual(expect.objectContaining({ summary: 'Said.', row: expect.objectContaining({ id: 't1' }) }));
  expect(h.result.current.scout.open).toBe(false);
  scoutApi.ask.mockResolvedValueOnce(reply([row(1), row(2), row(3)]));
  await act(async () => { out = await h.field().onAsk('my overdue to-dos'); });
  expect(out).toEqual({ page: true });
  expect(h.result.current.scout).toEqual(expect.objectContaining({ open: true, seed: expect.objectContaining({ openLast: true }), pageSeed: null }));
  expect(readThread('u1').map(t => t.q)).toEqual(['who owns metro life', 'my overdue to-dos']);
  const heard = jest.fn();
  window.addEventListener(FOCUS_FIELD, heard);
  jest.useFakeTimers();
  act(() => { h.result.current.scout.close(true); jest.runAllTimers(); });
  jest.useRealTimers();
  expect(h.result.current.scout.open).toBe(false);
  expect(h.result.current.scout.seed).toBeTruthy();
  expect(heard).toHaveBeenCalledTimes(1);
  act(() => { h.result.current.scout.close(false); });
  expect(heard).toHaveBeenCalledTimes(1);
  window.removeEventListener(FOCUS_FIELD, heard);
  // B4: the window is shut, so no row is on screen - a verb line is an ask; a refusal word still goes to the window
  scoutApi.ask.mockResolvedValueOnce(reply([row(1)]));
  await act(async () => { out = await h.field().onAsk('write a follow-up to the Cloudflare person who clicked twice'); });
  expect(out).toEqual(expect.objectContaining({ summary: 'Said.' }));
  expect(scoutApi.ask).toHaveBeenCalledTimes(3);
  expect(h.result.current.scout.open).toBe(false);
  await act(async () => { out = await h.field().onAsk('send them an email'); });
  expect(out).toEqual({ page: true });
  expect(h.result.current.scout).toEqual(expect.objectContaining({ open: true, seed: expect.objectContaining({ q: 'send them an email' }) }));
  // the window is open on an answer with a row: a verb's shape is a command
  await act(async () => { out = await h.field().onAsk('assign metro life to ana'); });
  expect(out).toEqual({ page: true });
  expect(scoutApi.ask).toHaveBeenCalledTimes(3);
  expect(h.result.current.scout).toEqual(expect.objectContaining({ open: true, seed: expect.objectContaining({ q: 'assign metro life to ana' }) }));
  act(() => { h.field().onOpenScout(); });
  expect(h.result.current.scout.seed).toEqual(expect.objectContaining({ openLast: true }));
  expect(h.nav.setPage).not.toHaveBeenCalled();
  expect(h.nav.setBusinessPage).not.toHaveBeenCalled();
});

test('on the Scout page the field is the page\'s composer: the window shuts, every ask is handed to the page unasked here, and leaving the page drops the line', async () => {
  const h = mount();
  scoutApi.ask.mockResolvedValueOnce(reply([row(1), row(2)]));
  await act(async () => { await h.field().onAsk('my overdue to-dos'); });
  expect(h.result.current.scout.open).toBe(true);
  h.rerender({ ...h.props, businessPage: 'scout' });
  expect(h.result.current.scout.open).toBe(false);
  let out;
  await act(async () => { out = await h.field().onAsk('who owns metro life'); });
  expect(out).toEqual({ page: true });
  expect(scoutApi.ask).toHaveBeenCalledTimes(1);
  expect(h.result.current.scout).toEqual(expect.objectContaining({ open: false, pageSeed: expect.objectContaining({ q: 'who owns metro life' }) }));
  h.rerender({ ...h.props, businessPage: 'sales-analytics' });
  expect(h.result.current.scout.pageSeed).toBeNull();
  h.rerender({ ...h.props, activeBusiness: { ...B1, id: 'b2' }, businesses: [{ ...B1, id: 'b2' }] });
  expect(h.result.current.scout).toEqual(expect.objectContaining({ open: false, seed: null }));
});

// facade-v1 Stage 0 (P1, P3, J-4)
const sales = (h, tab, view = null) => act(() => { window.dispatchEvent(new CustomEvent(SALES_NAV, { detail: { tab, view } })); });
test('P1: the nav is Home · Today · Pipeline with Settings below; Home is active on every dashboard view; the Scout page marks none', async () => {
  const h = mount();
  await act(async () => {});
  const nav = () => h.result.current.shell.nav;
  // owners-and-verticals-v1 (rulings Q5): the hub is the second item, under the member's own first name
  expect(nav().items.map(i => i.label)).toEqual(['Home', 'Ana', 'Today', 'Pipeline']);
  sales(h, 'mine'); expect(nav().active).toBe('mine');
  expect(nav().footer.map(i => i.label)).toEqual(['Settings']);
  expect(nav().phoneTabs).toEqual(['today', 'pipeline', 'home']);
  for (const view of ['overview', 'analytics', 'funnel', 'plan']) { sales(h, 'dashboard', view); expect([view, nav().active]).toEqual([view, 'home']); }
  sales(h, 'actions'); expect(nav().active).toBe('today');
  sales(h, 'pipeline', 'companies'); expect(nav().active).toBe('pipeline');
  sales(h, 'settings', 'plan');
  expect(nav().active).toBe('settings');
  expect(h.result.current.settings.active).toBe('plan');
  // Owners is the workspace owner's page: a member's Settings list does not hold it
  sales(h, 'settings', 'owners');
  expect(h.result.current.settings.groups[1].items.map(p => p.id)).not.toContain('owners');
  sales(h, 'settings', 'verticals');
  expect(h.result.current.settings.active).toBe('verticals');
  sales(h, 'settings', 'plan');
  expect(h.result.current.settings.groups[0].items.map(p => p.label)).toEqual(['Team emails', 'Funnel model', 'Company context', 'Plan', 'Verticals', 'Connections', 'Voice profile']);
  h.rerender({ ...h.props, businessPage: 'scout' });
  expect(nav().active).toBeNull();
});

test('P1: in a workspace with a shell entry the account menu is Voice profile · Connections · Sign out (the shell adds Keyboard shortcuts); elsewhere the older entries stay, Week ahead gone', async () => {
  const h = mount({ showAdmin: true, showUiKit: true });
  await act(async () => {});
  const labels = () => h.result.current.shell.menu.filter(m => m !== 'sep').map(m => m.label);
  expect(labels()).toEqual(['Voice profile', 'Connections', 'Sign out']);
  h.rerender({ ...h.props, showAdmin: true, showUiKit: true, page: 'businesses-home', activeBusiness: null });
  expect(labels()).toEqual(['Voice profile', 'Connections', 'Daily digest', 'Report a bug', 'Profile & badges', 'Admin', 'UI kit', 'Sign out']);
});

test('P3: the shell reads members and the Today badge once and hands them down with me; no entry, nothing handed', async () => {
  const h = mount();
  await act(async () => {});
  expect(goalsApi.members).toHaveBeenCalledTimes(1);
  expect(goalsApi.today).toHaveBeenCalledTimes(1);
  expect(h.result.current.reads).toEqual({ businessId: 'b1', me, members: [{ user_id: 'u1', name: 'Ana Member', color: '#6F8CF0' }], todayBadge: 3 });
  sales(h, 'pipeline', 'companies');
  sales(h, 'dashboard', 'overview');
  expect(goalsApi.members).toHaveBeenCalledTimes(1);
  expect(goalsApi.today).toHaveBeenCalledTimes(1);
  h.rerender({ ...h.props, activeBusiness: { id: 'b2', name: 'Plain', features: {} } });
  await act(async () => {});
  expect(h.result.current.reads).toBeNull();
});

test('J-4: a nav click files one page_open with the nav ids only; a Viewer files none; Scout\'s History opens the Scout page and shuts the window', async () => {
  const h = mount();
  await act(async () => {});
  const item = id => [...h.result.current.shell.nav.items, ...h.result.current.shell.nav.footer].find(i => i.id === id);
  act(() => h.result.current.shell.onGo(item('home')));
  expect(goalsApi.pageOpen).toHaveBeenLastCalledWith('b1', { tab: 'dashboard', view: 'overview' });
  act(() => h.result.current.shell.onGo(item('pipeline')));
  expect(goalsApi.pageOpen).toHaveBeenLastCalledWith('b1', { tab: 'pipeline', view: null });
  expect(h.props.openScoutItem).toHaveBeenLastCalledWith({ workspace_id: 'b1', open: { page: 'sales', params: { tab: 'pipeline' } } });
  sales(h, 'settings', 'team-emails');
  act(() => h.result.current.settings.onGo({ id: 'voice-profile', to: { page: 'voice-profile' } }));
  expect(goalsApi.pageOpen).toHaveBeenLastCalledWith('b1', { tab: 'voice-profile', view: null });
  expect(goalsApi.pageOpen).toHaveBeenCalledTimes(3);
  act(() => h.result.current.scout.history());
  expect(goalsApi.pageOpen).toHaveBeenLastCalledWith('b1', { tab: 'scout', view: null });
  expect(h.nav.setBusinessPage).toHaveBeenLastCalledWith('scout');
  expect(h.result.current.scout.open).toBe(false);
  goalsApi.pageOpen.mockClear();
  const viewer = mount({ me: { profile: { id: 'u2' }, memberships: [{ business_id: 'b1', role: 'viewer' }] } });
  await act(async () => {});
  act(() => viewer.result.current.shell.onGo(viewer.result.current.shell.nav.items[0]));
  expect(goalsApi.pageOpen).not.toHaveBeenCalled();
});
