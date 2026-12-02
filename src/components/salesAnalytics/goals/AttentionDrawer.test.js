import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AttentionDrawer, { withPageLoad, attentionN, windowText, peoplePullText, feedsFirst } from './AttentionDrawer';
import { goalsApi, OPEN_TASKS, OPEN_ATTENTION, OPEN_CONNECTIONS } from './goalsApi';
import { triggerSync } from '../salesApi';

// actions-home-attention-v1 Stage 2 - the Needs attention button + drawer. Made-up data; no emails or phones.
jest.mock('./goalsApi', () => ({
  ...jest.requireActual('./goalsApi'),
  goalsApi: { attention: jest.fn(), todayFixes: jest.fn(), visitPull: jest.fn(), visitPeoplePull: jest.fn(), headcountFill: jest.fn(), runTidy: jest.fn() },
}));
jest.mock('../salesApi', () => ({ triggerSync: jest.fn() }));

const src = (id, label, status, extra = {}) => ({ id, label, status, last_at: '2026-10-22T16:00:00Z', error: null, ...extra });
const SOURCES = [
  src('apollo', 'Apollo (sequences, opens, replies)', 'stale', { last_at: '2026-10-15T18:05:00Z' }),
  src('outlook', 'Outlook (mail + calendar)', 'ok'),
  src('visitors', 'Website visitors', 'ok'),
  src('tidy', 'Tidy', 'failed', { error: 'x'.repeat(120) }),
  src('research', 'Research', 'ok'),
];
const COUNTS = { overdue_todos: 2, overdue_waiting: 0, held_apollo: 1, held_outlook: 0, campaign_sends: 3, campaign_replies: 0 };
const DATA = { today: '2026-10-22', sources: SOURCES, counts: COUNTS, n: 5 };
beforeEach(() => { jest.clearAllMocks(); goalsApi.attention.mockResolvedValue(DATA); goalsApi.todayFixes.mockResolvedValue({ n: 0, items: [], feeds: [], today: '2026-10-22' }); });

test('model: a page-load failure shows as Failed until the source is OK again; n = stale/failed lines + non-zero counts', () => {
  const out = withPageLoad([src('visitors', 'Website visitors', 'stale'), src('tidy', 'Tidy', 'ok')], { visits: 'Apollo 500', tidy: 'boom' });
  expect(out.map(s => [s.status, s.error])).toEqual([['failed', 'on page load: Apollo 500'], ['ok', null]]);
  expect(attentionN(SOURCES, COUNTS)).toBe(5);
  expect(attentionN([src('a', 'A', 'running'), src('b', 'B', 'not_connected')], { x: 0 })).toBe(0);
});

test('Member: "Needs attention n" opens the drawer (fresh read), statuses in words, Sync now re-reads; counts open their lists', async () => {
  triggerSync.mockResolvedValue({ id: 'r1' });
  const onNav = jest.fn();
  const opened = jest.fn();
  window.addEventListener(OPEN_ATTENTION, opened);
  render(<AttentionDrawer businessId="b1" canEdit compact={false} pageLoadFailures={{}} onNav={onNav} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Needs attention 5' }));
  expect(opened).toHaveBeenCalled();
  await waitFor(() => expect(goalsApi.attention).toHaveBeenLastCalledWith('b1', { fresh: true }));
  const drawer = screen.getByRole('dialog', { name: 'Needs attention · 5' });
  const apollo = drawer.querySelector('[data-source="apollo"]');
  expect(apollo).toHaveTextContent('Stale');
  const tidy = drawer.querySelector('[data-source="tidy"]');
  expect(tidy).toHaveTextContent('Failed');
  expect(within(tidy).getByRole('note')).toHaveTextContent(/x…/);
  fireEvent.click(within(tidy).getByRole('button', { name: 'more' }));
  expect(within(tidy).getByRole('note').textContent.length).toBeGreaterThan(120);
  expect(drawer.querySelector('[data-source="research"]').querySelector('button')).toBeNull();
  fireEvent.click(within(apollo).getByRole('button', { name: 'Sync now' }));
  await waitFor(() => expect(triggerSync).toHaveBeenCalledWith('b1'));
  await waitFor(() => expect(goalsApi.attention).toHaveBeenCalledTimes(3));
  expect(await within(drawer).findByRole('status')).toHaveTextContent('Apollo (sequences, opens, replies): done');

  const tasks = jest.fn();
  window.addEventListener(OPEN_TASKS, tasks);
  fireEvent.click(within(drawer.querySelector('[data-count="overdue_todos"]')).getByRole('button', { name: 'Your overdue to-dos: 2 - open' }));
  expect(tasks.mock.calls[0][0].detail).toMatchObject({ filter: 'me' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Needs attention 5' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Your campaign sends due: 3 - open' }));
  expect(onNav).toHaveBeenCalledWith('pipeline', 'campaigns');
  fireEvent.click(screen.getByRole('button', { name: 'Needs attention 5' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '📝 Paste call notes' }));
  expect(tasks.mock.calls[1][0].detail).toMatchObject({ paste: true });
  window.removeEventListener(OPEN_TASKS, tasks);
  window.removeEventListener(OPEN_ATTENTION, opened);
});

test('All clear when nothing needs you; Esc closes; the Tasks drawer opening closes it; Outlook not connected links to Connections', async () => {
  goalsApi.attention.mockResolvedValue({ ...DATA, sources: SOURCES.map(s => ({ ...s, status: s.id === 'outlook' ? 'not_connected' : 'ok', error: null })), counts: Object.fromEntries(Object.keys(COUNTS).map(k => [k, 0])) });
  const conn = jest.fn();
  window.addEventListener(OPEN_CONNECTIONS, conn);
  render(<AttentionDrawer businessId="b1" canEdit compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'All clear' }));
  const drawer = screen.getByRole('dialog', { name: 'All clear' });
  const outlook = drawer.querySelector('[data-source="outlook"]');
  expect(outlook).toHaveTextContent('Not connected');
  expect(within(outlook).queryByRole('button', { name: 'Sync Outlook' })).toBeNull();
  fireEvent.click(within(outlook).getByRole('button', { name: 'Connections' }));
  expect(conn).toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All clear' }));
  window.dispatchEvent(new CustomEvent(OPEN_TASKS, { detail: {} }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  window.removeEventListener(OPEN_CONNECTIONS, conn);
});

test('Viewer: statuses and counts, no manual buttons, no Quick add', async () => {
  render(<AttentionDrawer businessId="b1" canEdit={false} compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Needs attention 5' }));
  const drawer = screen.getByRole('dialog');
  expect(drawer).toHaveTextContent('read-only');
  for (const name of ['Sync now', 'Sync Outlook', 'Pull now', 'Tidy now', '📝 Paste call notes']) expect(within(drawer).queryByRole('button', { name })).toBeNull();
  expect(drawer.querySelector('[data-source="tidy"]')).toHaveTextContent('Failed');
});

// FIX people-apollo-visibility-v1 F3c - a run that left a backlog says so, with Sync again (Members only).
test('Apollo backlog: "13 messages left — Sync again" runs the sync; Viewers see the count without the button', async () => {
  triggerSync.mockResolvedValue({ id: 'r2' });
  goalsApi.attention.mockResolvedValue({ ...DATA, sources: [src('apollo', 'Apollo (sequences, opens, replies)', 'ok', { left: 13 }), ...SOURCES.slice(1)] });
  const { unmount } = render(<AttentionDrawer businessId="b1" canEdit compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const line = await screen.findByText('13 messages left');
  const row = line.closest('li');
  fireEvent.click(within(row).getByRole('button', { name: 'Sync again' }));
  await waitFor(() => expect(triggerSync).toHaveBeenCalledWith('b1'));
  unmount();
  render(<AttentionDrawer businessId="b1" canEdit={false} compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const vrow = (await screen.findByText('13 messages left')).closest('li');
  expect(within(vrow).queryByRole('button', { name: 'Sync again' })).toBeNull();
});

// FIX visit-window-v1 W6 / W2 - the visitors line shows the last ok window and a gap warning; owners/admins get Backfill 14 days.
test('visitors window: "Window Oct 13–Oct 27 · 138 companies", a gap warning, Backfill 14 days (admin only) posts backfill_days 14 and reports the result', async () => {
  const window = { window_start: '2026-10-13', window_end: '2026-10-20', lookback_days: 1, kind: 'daily', companies: 138, last_ok_at: '2026-10-20T16:00:00Z', gap: true };
  expect(windowText(window)).toMatch(/^Window Oct 13–Oct 20 · 138 companies · last ok /);
  expect(windowText({ window_end: null })).toBe('No completed pull yet');
  goalsApi.attention.mockResolvedValue({ ...DATA, sources: SOURCES.map(s => (s.id === 'visitors' ? { ...s, status: 'stale', window } : s)) });
  goalsApi.visitPull.mockResolvedValue({ ran: true, window: { kind: 'backfill', window_start: '2026-10-08', window_end: '2026-10-22', lookback_days: 14 }, counts: { companies: 141, signals: 3 } });
  const { unmount } = render(<AttentionDrawer businessId="b1" canEdit isAdmin compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const row = screen.getByRole('dialog').querySelector('[data-source="visitors"]');
  expect(row.querySelector('[data-visit-window]')).toHaveTextContent(/Window Oct 13–Oct 20 · 138 companies/);
  expect(row.querySelector('[data-visit-gap]')).toHaveTextContent('Gap: nothing pulled since Oct 20');
  fireEvent.click(within(row).getByRole('button', { name: 'Backfill 14 days' }));
  await waitFor(() => expect(goalsApi.visitPull).toHaveBeenCalledWith('b1', { backfillDays: 14 }));
  expect(await screen.findByRole('status')).toHaveTextContent('Backfilled Oct 8–Oct 22: 141 companies · 3 new signals');
  unmount();
  render(<AttentionDrawer businessId="b1" canEdit isAdmin={false} compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const mrow = screen.getByRole('dialog').querySelector('[data-source="visitors"]');
  expect(mrow.querySelector('[data-visit-window]')).toHaveTextContent('138 companies');
  expect(within(mrow).queryByRole('button', { name: 'Backfill 14 days' })).toBeNull();
  expect(within(mrow).getByRole('button', { name: 'Pull now' })).toBeInTheDocument();
});

// visitor-to-record-v1 V2a - the visitor PEOPLE pull line under the window + "Pull visitor people now" (Members).
test('visitor people: the line reads the last pull, Pull visitor people now posts force and reports counts; Viewers see the line without the button', async () => {
  expect(peoplePullText(null)).toBeNull();
  expect(peoplePullText({ last_on: null, error: null })).toBe('Visitor people: not pulled yet');
  expect(peoplePullText({ last_on: null, error: 'Apollo has no contacts list named "x"' })).toBe('Visitor people: Apollo has no contacts list named "x"');
  const pp = { last_on: '2026-10-21', counts: { contacts: 66, people_added: 12, people_linked: 5, no_record: 6, reasons: { no_visit_row: 4, size_unknown: 2 }, created: 1 }, list: 'Prospector · Website visitors (export)', error: null };
  expect(peoplePullText(pp)).toBe('Visitor people pulled Oct 21 · 66 contacts on the list · 12 people filed · 5 linked to records · 6 companies left without a record (4 no visit row, 2 size unknown) · 1 company created');
  expect(peoplePullText({ ...pp, no_record: 7 })).toBe('Visitor people pulled Oct 21 · 66 contacts on the list · 12 people filed · 5 linked to records · 6 companies left without a record (4 no visit row, 2 size unknown) · 1 company created · 7 people in all without a company record');
  expect(peoplePullText({ last_on: null, error: null, no_record: 2 })).toBe('Visitor people: not pulled yet · 2 people in all without a company record');
  goalsApi.attention.mockResolvedValue({ ...DATA, sources: SOURCES.map(s => (s.id === 'visitors' ? { ...s, people_pull: pp } : s)) });
  goalsApi.visitPeoplePull.mockResolvedValue({ ran: true, counts: { contacts: 66, people_added: 12, people_linked: 5, no_record: 6, reasons: { no_visit_row: 6 }, already_in: 54, matched: 40, created: 0 } });
  const { unmount } = render(<AttentionDrawer businessId="b1" canEdit compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const row = screen.getByRole('dialog').querySelector('[data-source="visitors"]');
  expect(row.querySelector('[data-people-pull]')).toHaveTextContent('Visitor people pulled Oct 21 · 66 contacts on the list · 12 people filed · 5 linked to records · 6 companies left without a record (4 no visit row, 2 size unknown) · 1 company created');
  expect(within(row).getByRole('button', { name: 'Pull now' })).toBeInTheDocument();
  fireEvent.click(within(row).getByRole('button', { name: 'Pull visitor people now' }));
  await waitFor(() => expect(goalsApi.visitPeoplePull).toHaveBeenCalledWith('b1', { force: true }));
  expect(await screen.findByRole('status')).toHaveTextContent('Visitor people: 66 contacts on the list · 12 people filed · 5 linked to records · 6 companies left without a record (6 no visit row) · 54 already on file · 0 companies created');
  unmount();
  render(<AttentionDrawer businessId="b1" canEdit={false} compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const vrow = screen.getByRole('dialog').querySelector('[data-source="visitors"]');
  expect(vrow.querySelector('[data-people-pull]')).toHaveTextContent('66 contacts');
  expect(within(vrow).queryByRole('button', { name: 'Pull visitor people now' })).toBeNull();
});

// FIX headcount-auto-v1 REV2 H5 / H6 - the Headcounts line: result line + month spend; "Fill headcounts" for owners / admins only.
test('headcounts: the line shows the last fill and the month-to-date spend; Fill headcounts (admin) posts and reports; a Member sees the line without the button', async () => {
  const hc = { id: 'headcount', label: 'Headcounts (Apollo)', status: 'ok', last_at: '2026-10-22T16:00:00Z', error: null, line: '3 domains found · 5 headcounts filled (4 via Apollo) · 12 still unknown · 1 name ambiguous', spend: { month: 0, cap: 500, daily_cap: 25, today: { day: '2026-10-22', lookups: 4, name_searches: 9 } } };
  goalsApi.attention.mockResolvedValue({ ...DATA, sources: [...SOURCES.slice(0, 3), hc, ...SOURCES.slice(3)] });
  goalsApi.headcountFill.mockResolvedValue({ ran: true, line: '1 domain found · 2 headcounts filled (2 via Apollo) · 10 still unknown · 0 names ambiguous', credits: 0 });
  const { unmount } = render(<AttentionDrawer businessId="b1" canEdit isAdmin compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const row = screen.getByRole('dialog').querySelector('[data-source="headcount"]');
  expect(row.querySelector('[data-headcount-line]')).toHaveTextContent('5 headcounts filled (4 via Apollo)');
  expect(row.querySelector('[data-headcount-line]')).toHaveTextContent('Apollo this month: 0 of 500 credits · today 4 of 25 lookups');
  fireEvent.click(within(row).getByRole('button', { name: 'Fill headcounts' }));
  await waitFor(() => expect(goalsApi.headcountFill).toHaveBeenCalledWith('b1', {}));
  expect(await screen.findByRole('status')).toHaveTextContent('Headcounts: 1 domain found · 2 headcounts filled (2 via Apollo) · 10 still unknown · 0 names ambiguous · 0 credits');
  unmount();
  render(<AttentionDrawer businessId="b1" canEdit isAdmin={false} compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  const mrow = screen.getByRole('dialog').querySelector('[data-source="headcount"]');
  expect(mrow.querySelector('[data-headcount-line]')).toHaveTextContent('5 headcounts filled');
  expect(within(mrow).queryByRole('button', { name: 'Fill headcounts' })).toBeNull();
});

// FIX visitor-email-top10-v1 V3b (+ follow-up): the Visitor email line - sent = the words, no button; missed OR failed =
// Send now for an admin (the server's send_now flag), which posts and reports; a Member never gets the button.
test('visitor email line: sent shows the words; missed and failed both offer Send now to an admin; a Member sees no button', async () => {
  goalsApi.teamEmailSendNow = jest.fn().mockResolvedValue({ status: 'sent', recipients: 4, rows: 10 });
  const ve = extra => src('visitor_email', 'Visitor email (weekdays 7:00 AM)', 'ok', extra);
  const sent = ve({ line: 'Sent Thu to 4 recipients' });
  const missed = ve({ status: 'failed', error: 'Visitor email: missed Thu — no scheduler tick', send_now: true });
  const failed = ve({ status: 'failed', error: 'Visitor email: needs_reconnect Thu', send_now: true });
  const open = async (line, props = {}) => {
    goalsApi.attention.mockResolvedValue({ ...DATA, sources: [...SOURCES, line] });
    const r = render(<AttentionDrawer businessId="b1" canEdit isAdmin compact={false} pageLoadFailures={{}} onNav={jest.fn()} {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
    return { ...r, row: screen.getByRole('dialog').querySelector('[data-source="visitor_email"]') };
  };
  let o = await open(sent);
  expect(o.row.querySelector('[data-visitor-email-line]')).toHaveTextContent('Sent Thu to 4 recipients');
  expect(within(o.row).queryByRole('button', { name: 'Send now' })).toBeNull();
  o.unmount();
  o = await open(missed);
  expect(o.row).toHaveTextContent('Visitor email: missed Thu');
  fireEvent.click(within(o.row).getByRole('button', { name: 'Send now' }));
  await waitFor(() => expect(goalsApi.teamEmailSendNow).toHaveBeenCalledWith('b1'));
  expect(await screen.findByRole('status')).toHaveTextContent('Visitor email: sent to 4 recipients');
  o.unmount();
  o = await open(failed);
  expect(within(o.row).getByRole('button', { name: 'Send now' })).toBeTruthy();
  o.unmount();
  o = await open(missed, { isAdmin: false });
  expect(within(o.row).queryByRole('button', { name: 'Send now' })).toBeNull();
});

// actions-v2 Stage 3 (P1 / P2)
test('P1 / P2: a 440 px drawer over the page (a full-width sheet when compact), Esc closes it; "Data feeds" sits under the fixes with every feed and its last run - a failed feed first, in red, counted once', async () => {
  goalsApi.attention.mockResolvedValue({ ...DATA, sources: [src('outlook', 'Outlook (mail + calendar)', 'ok'), src('visitors', 'Site visitors', 'ok'), src('apollo', 'Apollo sync', 'failed', { error: 'Apollo answered 500' })], counts: { ...COUNTS, overdue_todos: 0, held_apollo: 0, campaign_sends: 0 } });
  goalsApi.todayFixes.mockResolvedValue({ n: 2, today: '2026-10-22', items: [{ id: 'feed:apollo', n: 1, title: 'Apollo sync failed', note: 'Apollo answered 500', action: null }, { id: 'replies', n: 4, title: '4 replies have no to-do', note: 'People wrote back.', action: null }],
    feeds: [{ id: 'apollo', label: 'Apollo sync', status: 'failed', failed: true, line: 'Apollo answered 500' }, { id: 'visitors', label: 'Site visitors', status: 'ok', failed: false, line: 'Last ran today' }, { id: 'call_notes', label: 'Call-note intake', status: 'ok', failed: false, line: 'Last note 2026-10-21 · 3 to-dos made' }] });
  expect(feedsFirst([{ id: 'a', status: 'ok' }, { id: 'b', status: 'stale' }, { id: 'c', status: 'failed' }]).map(s => s.id)).toEqual(['c', 'b', 'a']);
  const r = render(<AttentionDrawer businessId="b1" canEdit compact={false} pageLoadFailures={{}} onNav={jest.fn()} />);
  // the failed feed is one of the fixes AND a failed source: it counts once (1 failed feed + 1 other fix)
  fireEvent.click(await screen.findByRole('button', { name: 'Needs attention 2' }));
  const drawer = await screen.findByRole('dialog', { name: 'Needs attention · 2' });
  expect(drawer.style.width).toBe('440px');
  expect(drawer).not.toHaveAttribute('aria-modal');
  await waitFor(() => expect(drawer.querySelector('[data-today-fix="feed:apollo"] b')).toHaveClass('td-bad'));
  const feeds = drawer.querySelector('[data-attention-feeds]');
  expect(within(feeds).getByRole('heading', { name: 'Data feeds' })).toBeInTheDocument();
  await waitFor(() => expect([...feeds.querySelectorAll('[data-source]')].map(x => x.getAttribute('data-source'))).toEqual(['apollo', 'outlook', 'visitors', 'call_notes']));
  expect(feeds.querySelector('[data-source="apollo"]')).toHaveTextContent('Failed');
  expect(feeds.querySelector('[data-source="call_notes"]')).toHaveTextContent('Call-note intakeOKLast note 2026-10-21 · 3 to-dos made');
  expect(drawer.compareDocumentPosition(feeds) & Node.DOCUMENT_POSITION_CONTAINED_BY).toBeTruthy();
  expect(drawer.querySelector('[data-today-fixes]').compareDocumentPosition(feeds) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  r.unmount();
  render(<AttentionDrawer businessId="b1" canEdit compact pageLoadFailures={{}} onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Needs attention 2' }));
  const sheet = await screen.findByRole('dialog');
  expect(sheet.style.width).toBe('100vw');
  expect(sheet).toHaveAttribute('aria-modal', 'true');
});

test('company-context-v1: "Context proposals to accept" opens Settings › Company context', async () => {
  goalsApi.attention.mockResolvedValue({ ...DATA, counts: { ...COUNTS, context_proposals: 24 } });
  const onNav = jest.fn();
  render(<AttentionDrawer businessId="b1" canEdit isAdmin compact={false} pageLoadFailures={{}} onNav={onNav} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Context proposals to accept: 24 - open' }));
  expect(onNav).toHaveBeenCalledWith('settings', 'company-context');
});
