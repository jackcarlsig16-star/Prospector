import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import FeedsPage from './FeedsPage';
import { goalsApi } from '../salesAnalytics/goals/goalsApi';

// facade-v1 Stage 1 (Board 1 "Connections", N9 / N10 / N12) - the feeds page by role. Made-up data; the only address
// in the fixtures is the caller's own grant domain, and a member's page must never show another member's.
jest.mock('../salesAnalytics/goals/goalsApi', () => ({ ...jest.requireActual('../salesAnalytics/goals/goalsApi'), goalsApi: { attention: jest.fn(), visitPull: jest.fn(), runTidy: jest.fn(), headcountFill: jest.fn(), visitPeoplePull: jest.fn(), teamEmailSendNow: jest.fn() } }));
jest.mock('../salesAnalytics/salesApi', () => ({ triggerSync: jest.fn() }));

const B = { id: 'b1', name: 'Alder Co', color: '#E2418A' };
const src = (id, label, status, extra = {}) => ({ id, label, status, last_at: '2026-12-01T14:31:00Z', error: null, verb: null, ...extra });
const sources = role => {
  const m = role !== 'viewer', a = role === 'admin';
  return [
    src('apollo', 'Apollo sync', 'ok', { verb: m ? 'Sync now' : null }),
    src('outlook', 'Outlook sync', role === 'member' ? 'not_connected' : 'ok', { verb: m ? (role === 'member' ? 'Connect' : 'Sync Outlook') : null }),
    src('visitors', 'Site visitors', 'stale', { verb: m ? 'Pull now' : null, window: { window_start: '2026-11-24', window_end: '2026-12-01', companies: 138 } }),
    src('visitor_people', 'Visitor people', 'ok', { verb: m ? 'Pull people' : null, people_pull: { counts: { contacts: 66 } } }),
    src('headcount', 'Headcounts', 'ok', { verb: a ? 'Fill headcounts' : null, spend: { month: 312, cap: 500 } }),
    src('tidy', 'Tidy', 'stale', { verb: m ? 'Tidy now' : null }),
    src('research', 'Research', 'failed', { error: 'model timeout' }),
    src('visitor_email', 'Visitor email', 'ok', { line: 'Sent Tue to 4 recipients' }),
    src('call_notes', 'Call notes', 'ok', { stored: 10 }),
  ];
};
const ATT = role => ({ role, sources: sources(role), counts: {}, n: 2, mine: 0, sync_all: role === 'viewer' ? null : { run: [{ id: 'visitors', label: 'Site visitors' }, { id: 'tidy', label: 'Tidy' }], skip: [{ id: 'research', label: 'Research', why: 'no control' }] } });
const json = body => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const ME = 'u-cy', JACK = 'u-jack';
function serve({ owner = false } = {}) {
  global.fetch = jest.fn(url => {
    if (url === '/api/microsoft/status') return json({ configured: true, connected: false, scopes: [], error: null, problem: null, is_owner: owner });
    if (url.endsWith('/connections/accounts')) return json({ me: ME, members: [{ user_id: ME, first: 'Cyrus', me: true, microsoft: 'not_connected', fathom: 'not_connected' }, { user_id: JACK, first: 'Jack', me: false, microsoft: 'connected', fathom: 'connected' }] });
    if (url.endsWith('/fathom')) return json({ me: ME, owner, members: [{ user_id: JACK, name: 'Jack', connected: true, stored: 10, last_recording: '2026-12-01', webhook: true, webhook_id_tail: 'cqiz', pull: { finished: true } }], others: [], extracts: { used: 0, cap: 10 } });
    if (url.endsWith('/entities')) return json({ mailboxes: [{ id: 'm1', email: 'jack@alder.example', active: true, last_synced_at: '2026-12-01T23:11:00Z' }] });
    if (url.includes('/runs?limit=1')) return json({ runs: [{ counts: { apollo_calls: 34 } }] });
    return json({});
  });
}
afterEach(() => { delete global.fetch; });

test('every feed, OK included, with the drawer\'s names and status words; header scope line; Sync all stale on the header', async () => {
  goalsApi.attention.mockResolvedValue(ATT('admin'));
  serve({ owner: true });
  render(<FeedsPage business={B} onNav={jest.fn()} />);
  await waitFor(() => expect(document.querySelectorAll('[data-feed-row]').length).toBe(9));
  expect([...document.querySelectorAll('[data-feed-row] .cx-name')].map(td => td.textContent)).toEqual(['Apollo sync', 'Outlook sync · yours', 'Site visitors', 'Visitor people', 'Headcounts', 'Tidy', 'Research', 'Visitor email', 'Call notes']);
  expect(document.querySelector('[data-connections-scope]')).toHaveTextContent('9 feeds · 6 OK · 2 stale · 1 failed · 3 accounts · last sync');
  expect(screen.getByRole('button', { name: 'Sync all stale' })).toBeInTheDocument();
  const row = id => document.querySelector(`[data-feed-row="${id}"]`);
  expect(row('apollo')).toHaveTextContent('34 Apollo calls last run');
  expect(row('visitors')).toHaveTextContent('window Nov 24–Dec 1 · 138 companies');
  expect(within(row('visitors')).getByRole('button', { name: 'Backfill 14 d' })).toBeInTheDocument();
  expect(row('headcount')).toHaveTextContent('uses credits: 312 of 500 this month');
  expect(within(row('headcount')).getByRole('button', { name: 'Fill headcounts' })).toBeInTheDocument();
  expect(row('research')).toHaveTextContent('no control');
  expect(row('call_notes')).toHaveTextContent('arrives by itself');
  expect(row('visitor_email')).toHaveTextContent('sent today');
  expect(screen.queryByText(/^Site visitors$/, { selector: 'h2,h3' })).toBeNull();
  // the Fathom cap stays here until Stage 5 (N12)
  await waitFor(() => expect(document.querySelector('[data-fathom-cap]')).toHaveTextContent('moves to Settings › Workspace in Stage 5'));
});

test('Member (N9): the feed verbs + their own Connect; no Backfill, no Fill headcounts; others by first name + status only, never an address', async () => {
  goalsApi.attention.mockResolvedValue(ATT('member'));
  serve();
  render(<FeedsPage business={B} onNav={jest.fn()} />);
  await waitFor(() => expect(document.querySelectorAll('[data-member-row]').length).toBeGreaterThan(0));
  const row = id => document.querySelector(`[data-feed-row="${id}"]`);
  expect(within(row('visitors')).queryByRole('button', { name: /Backfill/ })).toBeNull();
  expect(row('headcount')).toHaveTextContent('Admin only');
  expect(within(row('outlook')).getByRole('button', { name: 'Connect ▸' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Connect your Outlook' })).toBeInTheDocument();
  const ms = document.querySelector('[data-account="microsoft"]');
  expect(ms.querySelector('[data-member-row="Jack"]')).toHaveTextContent('JackConnected');
  const fathom = document.querySelector('[data-account="fathom"]');
  await waitFor(() => expect(fathom.textContent).toMatch(/Jack/));
  expect(fathom.textContent).not.toMatch(/cqiz|10 stored/);
  expect(fathom.querySelector('[data-fathom-cap]')).toHaveTextContent('cap: Owner / Admin');
  await waitFor(() => expect(document.querySelectorAll('[data-mailbox-row]').length).toBe(1));
  expect(document.body.textContent).not.toMatch(/[\w.+-]+@[\w-]+\.\w+/);
});

test('Viewer: no buttons anywhere on the page; Fathom\'s own Connect opens the built Popover for a member', async () => {
  goalsApi.attention.mockResolvedValue(ATT('viewer'));
  serve();
  const { unmount } = render(<FeedsPage business={B} onNav={jest.fn()} />);
  await waitFor(() => expect(document.querySelectorAll('[data-feed-row]').length).toBe(9));
  await waitFor(() => expect(document.querySelector('[data-fathom-cap]')).not.toBeNull());
  const buttons = within(document.querySelector('[data-connections="feeds"]')).queryAllByRole('button').map(b => b.textContent);
  expect(buttons.filter(t => !/Team emails ▸|^i$/.test(t))).toEqual([]);
  unmount();
  goalsApi.attention.mockResolvedValue(ATT('member'));
  serve();
  render(<FeedsPage business={B} onNav={jest.fn()} />);
  const connect = await waitFor(() => within(document.querySelector('[data-account="fathom"]')).getByRole('button', { name: 'Connect' }));
  fireEvent.click(connect);
  expect(document.querySelector('[data-ui-popover]')).toBeInTheDocument();
  expect(document.querySelector('[data-ui-popover] input')).toHaveAttribute('type', 'password');
});

test('Sync all stale from the page runs the plan and prints what ran and what it skipped', async () => {
  goalsApi.attention.mockResolvedValue(ATT('member'));
  goalsApi.visitPull.mockResolvedValue({ ran: true });
  goalsApi.runTidy.mockResolvedValue({});
  serve();
  render(<FeedsPage business={B} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sync all stale' }));
  await waitFor(() => expect(document.querySelector('[data-sync-done]')).toHaveTextContent('Ran 2: Site visitors · Tidy · Skipped 1: Research — no control'));
  expect(goalsApi.headcountFill).not.toHaveBeenCalled();
  expect(goalsApi.attention).toHaveBeenLastCalledWith('b1', { fresh: true });
});
