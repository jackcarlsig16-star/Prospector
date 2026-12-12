import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import AttentionDrawer, { withPageLoad } from './AttentionDrawer';
import { goalsApi, OPEN_TASKS, OPEN_CONNECTIONS } from './goalsApi';
import { OPEN_COMPANIES_LIST } from './companiesModel';
import { triggerSync } from '../salesApi';

// facade-v1 Stage 1 (Board 1, N1-N13) - the Needs attention button + fixture. Made-up data; no emails or phones.
jest.mock('./goalsApi', () => ({
  ...jest.requireActual('./goalsApi'),
  goalsApi: { attention: jest.fn(), visitPull: jest.fn(), visitPeoplePull: jest.fn(), headcountFill: jest.fn(), runTidy: jest.fn(), teamEmailSendNow: jest.fn() },
}));
jest.mock('../salesApi', () => ({ triggerSync: jest.fn() }));
jest.mock('./today/NoteReview', () => ({ noteId, onClose }) => <div role="dialog" data-review-stub>{noteId}<button type="button" onClick={onClose}>stub close</button></div>);
jest.mock('../../scout/scoutApi', () => ({ scoutApi: { plan: jest.fn(), act: jest.fn(), undo: jest.fn() } }));

const src = (id, label, status, extra = {}) => ({ id, label, status, last_at: '2026-10-22T16:00:00Z', error: null, verb: null, ...extra });
const SOURCES = [
  src('apollo', 'Apollo sync', 'ok', { verb: 'Sync now' }),
  src('outlook', 'Outlook sync', 'ok', { verb: 'Sync Outlook' }),
  src('visitors', 'Site visitors', 'stale', { verb: 'Pull now' }),
  src('visitor_people', 'Visitor people', 'ok', { verb: 'Pull people' }),
  src('headcount', 'Headcounts', 'ok', { spend: { month: 312, cap: 500 } }),
  src('tidy', 'Tidy', 'stale', { verb: 'Tidy now' }),
  src('research', 'Research', 'failed', { error: 'model timeout after 90 s' }),
  src('visitor_email', 'Visitor email', 'ok'),
  src('call_notes', 'Call notes', 'ok'),
];
const COUNTS = { overdue_todos: 51, overdue_waiting: 0, held_apollo: 2, held_outlook: 0, campaign_sends: 0, campaign_replies: 0, funnel_gaps: 0, context_proposals: 1 };
const PLAN = { run: [{ id: 'visitors', label: 'Site visitors' }, { id: 'tidy', label: 'Tidy' }], skip: [{ id: 'research', label: 'Research', why: 'no control' }] };
const FIXES = { n: 2, today: '2026-10-22', items: [
  { id: 'reviews', n: 10, title: '10 calls to review', note: 'Recorded calls whose notes are stored and waiting.', action: { label: 'Review', review: 'note-9' } },
  { id: 'visited_never', n: 61, title: '61 visited in 7 days, never approached', note: 'Companies with a record that came to the site.', action: { label: 'Open list ▸', href: '/x', open: { tab: 'pipeline', view: 'companies', attention: 'visited_never' } } },
] };
const DATA = { today: '2026-10-22', role: 'member', sources: SOURCES, counts: COUNTS, n: 53, mine: 51, feeds_counted: 2, sync_all: PLAN };
const answer = (over = {}) => goalsApi.attention.mockImplementation((id, { fixes } = {}) => Promise.resolve({ ...DATA, ...over, ...(fixes ? { fixes: over.fixes || FIXES } : {}) }));
beforeEach(() => { jest.clearAllMocks(); answer(); });
const drawer = () => document.querySelector('[data-ui-fixture="attention"]');
async function openDrawer(props = {}) {
  const onNav = jest.fn();
  render(<AttentionDrawer businessId="b1" canEdit onNav={onNav} {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: /^(Needs attention\s?\d|✓ All clear)/ }));
  await waitFor(() => expect(drawer().querySelector('[data-attention-summary], .na p')).not.toBeNull());
  return { onNav, d: drawer() };
}

test('N1: the button, the drawer title and the server carry the same n; over 99 reads 99+; nothing is recounted in the browser', async () => {
  const { d } = await openDrawer();
  expect(document.querySelector('[data-attention-button] button')).toHaveTextContent('Needs attention53');
  expect(d.querySelector('[data-attention-n]')).toHaveTextContent('53');
  expect(d.querySelector('[data-attention-summary]')).toHaveTextContent('Yours 51 · team clean-up 2 kinds · feeds 2 stale, 1 failed');
});

test('99+ on the button; "✓ All clear" at 0 still opens; "Checking…" while the first read is in flight', async () => {
  let settle;
  goalsApi.attention.mockReturnValueOnce(new Promise(r => { settle = r; }));
  const { unmount } = render(<AttentionDrawer businessId="b1" canEdit onNav={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
  await act(async () => settle({ ...DATA, n: 140 }));
  expect(screen.getByRole('button', { name: /^Needs attention/ })).toHaveTextContent('99+');
  unmount();
  answer({ n: 0, mine: 0, sources: SOURCES.map(s => ({ ...s, status: 'ok' })), counts: { ...COUNTS, overdue_todos: 0, held_apollo: 0, context_proposals: 0 }, fixes: { n: 0, items: [] } });
  render(<AttentionDrawer businessId="b1" canEdit onNav={jest.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '✓ All clear' }));
  expect(await within(drawer()).findByText('Nothing needs you, every feed is fresh and there is nothing to clean up.')).toBeInTheDocument();
  expect(drawer()).toHaveTextContent('9 feeds OK · last sync');
});

test('opening reads once with fixes=1 and never fresh; order Needs you → Feeds → Fix the list; no zero rows; healthy feeds = one mono line; Quick add gone', async () => {
  const { d } = await openDrawer();
  expect(goalsApi.attention).toHaveBeenLastCalledWith('b1', { fresh: false, fixes: true });
  expect(goalsApi.attention.mock.calls.every(([, o = {}]) => !o.fresh)).toBe(true);
  const order = [...d.querySelectorAll('section')].map(s => s.getAttribute('aria-label'));
  expect(order).toEqual(['Needs you', 'Feeds', 'Fix the list']);
  expect([...d.querySelectorAll('[data-count]')].map(r => r.getAttribute('data-count'))).toEqual(['overdue_todos', 'held_apollo', 'context_proposals']);
  expect(d.querySelector('[data-count="overdue_todos"]')).toHaveTextContent('You51 overdue to-dosOpen ▸');
  expect([...d.querySelectorAll('[data-source]')].map(r => r.getAttribute('data-source'))).toEqual(['visitors', 'tidy', 'research']);
  expect(d.querySelector('[data-feeds-ok]')).toHaveTextContent('Apollo sync · Outlook sync · Visitor people · Headcounts · Visitor email · Call notes — OK');
  expect(within(d).queryByText(/Quick add|Paste call notes/)).toBeNull();
  // Research has no control: the error sits behind ⓘ (the built Popover)
  const research = d.querySelector('[data-source="research"]');
  expect(within(research).queryByRole('button', { name: /Sync|Pull|Tidy/ })).toBeNull();
  fireEvent.click(within(research).getByRole('button', { name: 'Research: what failed' }));
  expect(document.querySelector('[data-info-note]')).toHaveTextContent('model timeout after 90 s');
});

test('a line verb runs its own route and re-reads fresh', async () => {
  goalsApi.runTidy.mockResolvedValue({ ok: true });
  const { d } = await openDrawer();
  fireEvent.click(within(d.querySelector('[data-source="tidy"]')).getByRole('button', { name: 'Tidy now' }));
  await waitFor(() => expect(goalsApi.runTidy).toHaveBeenCalledWith('b1', { force: true }));
  await waitFor(() => expect(goalsApi.attention).toHaveBeenLastCalledWith('b1', { fresh: true, fixes: true }));
  expect(within(d).getByText('Tidy: done')).toBeInTheDocument();
});

test('N6 / N13: Sync all stale names what it runs and skips first, runs only those, says what it ran and skipped after, then reads fresh; Outlook on a broken grant is skipped', async () => {
  answer({ sources: SOURCES.map(s => (s.id === 'outlook' ? { ...s, status: 'failed', grant_broken: true, verb: 'Connect' } : s)), sync_all: { run: PLAN.run, skip: [{ id: 'outlook', label: 'Outlook sync', why: 'only yours, and the grant is broken' }, ...PLAN.skip] } });
  goalsApi.visitPull.mockResolvedValue({ ran: true });
  goalsApi.runTidy.mockResolvedValue({ ok: true });
  const { d } = await openDrawer();
  expect(d.querySelector('[data-source="outlook"]')).toHaveTextContent('the grant needs reconnecting');
  expect(d.querySelector('[data-sync-plan]')).toHaveTextContent('runs Site visitors · Tidy · skips Outlook sync (only yours, and the grant is broken) · Research (no control)');
  expect(d.querySelector('[data-headcount-optin]')).toBeNull();
  fireEvent.click(within(d).getByRole('button', { name: 'Sync all stale' }));
  await waitFor(() => expect(d.querySelector('[data-sync-done]')).toHaveTextContent('Ran 2: Site visitors · Tidy · Skipped 2: Outlook sync — only yours, and the grant is broken · Research — no control'));
  expect(goalsApi.visitPull).toHaveBeenCalledWith('b1', { force: true });
  expect(goalsApi.runTidy).toHaveBeenCalledWith('b1', { force: true });
  expect(triggerSync).not.toHaveBeenCalled();
  expect(goalsApi.headcountFill).not.toHaveBeenCalled();
  expect(goalsApi.teamEmailSendNow).not.toHaveBeenCalled();
  await waitFor(() => expect(goalsApi.attention).toHaveBeenLastCalledWith('b1', { fresh: true, fixes: true }));
  // the broken grant's verb sends you to Connections
  const seen = jest.fn();
  window.addEventListener(OPEN_CONNECTIONS, seen);
  fireEvent.click(within(d.querySelector('[data-source="outlook"]')).getByRole('button', { name: 'Connect ▸' }));
  expect(seen).toHaveBeenCalled();
  window.removeEventListener(OPEN_CONNECTIONS, seen);
});

test('N7: headcounts are an Admin-only box, off by default, with the credit line from usage; ticked adds Fill headcounts to the run', async () => {
  goalsApi.visitPull.mockResolvedValue({ ran: true });
  goalsApi.runTidy.mockResolvedValue({ ok: true });
  goalsApi.headcountFill.mockResolvedValue({ ran: true, line: '3 filled', credits: 2 });
  const { d } = await openDrawer({ isAdmin: true });
  const box = d.querySelector('[data-headcount-optin]');
  expect(box).not.toBeChecked();
  expect(box.closest('label')).toHaveTextContent('Also fill headcounts · uses Apollo credits: 312 of 500 this month');
  fireEvent.click(box);
  expect(d.querySelector('[data-sync-plan]')).toHaveTextContent('runs Site visitors · Tidy · Headcounts');
  fireEvent.click(within(d).getByRole('button', { name: 'Sync all stale' }));
  await waitFor(() => expect(goalsApi.headcountFill).toHaveBeenCalledTimes(1));
});

test('N8: Send now (Admin, missed day) goes through the confirm card naming the recipient count, never an address', async () => {
  answer({ sources: SOURCES.map(s => (s.id === 'visitor_email' ? { ...s, status: 'failed', error: 'Visitor email: missed Thu', send_now: true, recipients: 4, verb: 'Send now' } : s)) });
  goalsApi.teamEmailSendNow.mockResolvedValue({ status: 'sent', recipients: 4 });
  const { d } = await openDrawer({ isAdmin: true });
  fireEvent.click(within(d.querySelector('[data-source="visitor_email"]')).getByRole('button', { name: 'Send now' }));
  expect(goalsApi.teamEmailSendNow).not.toHaveBeenCalled();
  const card = d.querySelector('[data-send-now-card]');
  expect(card).toHaveTextContent('Send the visitor email to 4 recipients');
  expect(card.textContent).not.toMatch(/@/);
  fireEvent.click(card.querySelector('[data-scout-confirm]'));
  await waitFor(() => expect(goalsApi.teamEmailSendNow).toHaveBeenCalledWith('b1'));
});

test('Needs you: each "Open ▸" opens the list it counted; Fix the list: Review opens the Review modal here, Open list ▸ moves in the app', async () => {
  const { onNav, d } = await openDrawer();
  fireEvent.click(within(d.querySelector('[data-count="context_proposals"]')).getByRole('button', { name: 'Open ▸' }));
  expect(onNav).toHaveBeenCalledWith('settings', 'company-context');
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention\s?\d/ }));
  await waitFor(() => expect(d.querySelector('[data-today-fix="reviews"]')).not.toBeNull());
  fireEvent.click(within(d.querySelector('[data-today-fix="reviews"]')).getByRole('button', { name: 'Review' }));
  expect(document.querySelector('[data-review-stub]')).toHaveTextContent('note-9');
  fireEvent.click(screen.getByRole('button', { name: 'stub close' }));
  const listed = jest.fn();
  window.addEventListener(OPEN_COMPANIES_LIST, listed);
  fireEvent.click(within(d.querySelector('[data-today-fix="visited_never"]')).getByRole('button', { name: 'Open list ▸' }));
  expect(onNav).toHaveBeenLastCalledWith('pipeline', 'companies');
  expect(listed.mock.calls[0][0].detail).toEqual({ attention: 'visited_never' });
  expect(new URL(window.location.href).searchParams.get('attention')).toBe('visited_never');
  window.removeEventListener(OPEN_COMPANIES_LIST, listed);
  // the overdue to-dos open the Tasks fixture on Mine (it closes this one)
  fireEvent.click(await screen.findByRole('button', { name: /^Needs attention\s?\d/ }));
  const tasks = jest.fn();
  window.addEventListener(OPEN_TASKS, tasks);
  await waitFor(() => expect(d.querySelector('[data-count="overdue_todos"]')).not.toBeNull());
  fireEvent.click(within(d.querySelector('[data-count="overdue_todos"]')).getByRole('button', { name: 'Open ▸' }));
  expect(tasks.mock.calls[0][0].detail).toMatchObject({ filter: 'me' });
  window.removeEventListener(OPEN_TASKS, tasks);
});

test('Viewer (state C): "View only", no Needs you, no verb, no Sync all stale; the links that only navigate stay', async () => {
  answer({ role: 'viewer', mine: 0, sync_all: null, sources: SOURCES.map(s => ({ ...s, verb: null })), counts: { ...COUNTS, overdue_todos: 0 } });
  const { d } = await openDrawer({ canEdit: false });
  expect(d.querySelector('[data-attention-summary]')).toHaveTextContent('View only · the buttons are your team’s');
  expect(d.querySelector('[data-attention-needs]')).toBeNull();
  expect(within(d).queryByRole('button', { name: /Sync all stale|Pull now|Tidy now|Review/ })).toBeNull();
  expect(within(d).getByRole('button', { name: 'All feeds ▸' })).toBeInTheDocument();
  expect(within(d.querySelector('[data-today-fix="visited_never"]')).getByRole('button', { name: 'Open list ▸' })).toBeInTheDocument();
});

test('the fixture: 440 px under the header (a full sheet with Back when compact), Esc closes; the Tasks fixture opening closes it', async () => {
  const { d } = await openDrawer();
  expect(d.getAttribute('data-fixture-shape')).toBe('drawer');
  expect(d.style.width).toBe('440px');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(d).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Needs attention\s?\d/ }));
  act(() => { window.dispatchEvent(new CustomEvent(OPEN_TASKS, { detail: {} })); });
  expect(d).not.toBeVisible();
});

test('a page-load failure adds its words to the line, never changes its status (the count stays the server\'s)', () => {
  const out = withPageLoad([src('visitors', 'Site visitors', 'stale'), src('tidy', 'Tidy', 'ok')], { visits: 'Apollo 500', tidy: 'boom' });
  expect(out.map(s => [s.status, s.error])).toEqual([['stale', 'on page load: Apollo 500'], ['ok', null]]);
});

test('scorecard-2027 S5: a gauge red two weeks is one named team row; "Name a fix" opens Quick capture with the gauge named', async () => {
  const RED = [{ key: 'G3', label: 'Emails delivered this week', weeks: 2, line: 'G3 red two weeks: name a fix', task: 'Fix for G3 Emails delivered (red two weeks running): ' }];
  answer({ scorecard_red: RED });
  const heard = [];
  const listen = e => heard.push(e.detail);
  window.addEventListener('prospector:scout-capture', listen);
  const { d } = await openDrawer();
  const row = d.querySelector('[data-scorecard-red="G3"]');
  expect(row).toHaveTextContent('TeamG3 red two weeks: name a fixEmails delivered this week');
  expect(document.querySelector('[data-attention-button] button')).toHaveTextContent('Needs attention53');
  fireEvent.click(within(row).getByRole('button', { name: 'Name a fix ▸' }));
  window.removeEventListener('prospector:scout-capture', listen);
  expect(heard).toEqual([{ businessId: 'b1', origin: 'card', text: 'Fix for G3 Emails delivered (red two weeks running): ' }]);
});

test('scorecard-2027 S5: the red row alone keeps the drawer from reading all clear', async () => {
  const RED = [{ key: 'G1', label: 'First meetings a week', weeks: 2, line: 'G1 red two weeks: name a fix', task: 'Fix for G1' }];
  const quiet = { scorecard_red: RED, n: 0, mine: 0, counts: Object.fromEntries(Object.keys(COUNTS).map(k => [k, 0])), sources: SOURCES.map(s => ({ ...s, status: 'ok' })), fixes: { n: 0, items: [] } };
  answer(quiet);
  const { d } = await openDrawer();
  expect(d.querySelector('[data-scorecard-red="G1"]')).not.toBeNull();
  expect(d).not.toHaveTextContent('Nothing needs you');
});

test('scorecard-2027 S5: a Viewer is shown no red row', async () => {
  answer({ role: 'viewer', scorecard_red: [{ key: 'G1', label: 'First meetings a week', weeks: 2, line: 'G1 red two weeks: name a fix', task: 'Fix for G1' }] });
  const { d } = await openDrawer({ canEdit: false });
  expect(d.querySelector('[data-scorecard-red]')).toBeNull();
});

test('scorecard-2027 3b: the writer\'s gap is one team line and keeps the drawer from reading all clear', async () => {
  const GAP = { week_start: '2026-12-07', line: 'Monday writer did not run for the week of Dec 7' };
  answer({ writer_gap: GAP, n: 0, mine: 0, counts: Object.fromEntries(Object.keys(COUNTS).map(k => [k, 0])), sources: SOURCES.map(s => ({ ...s, status: 'ok' })), fixes: { n: 0, items: [] } });
  const { d } = await openDrawer();
  expect(d.querySelector('[data-writer-gap="2026-12-07"]')).toHaveTextContent('TeamMonday writer did not run for the week of Dec 7');
  expect(d.querySelectorAll('[data-writer-gap]')).toHaveLength(1);
  expect(d).not.toHaveTextContent('Nothing needs you');
});

test('scorecard-2027 3b: a Viewer is shown no writer line', async () => {
  answer({ role: 'viewer', writer_gap: { week_start: '2026-12-07', line: 'Monday writer did not run for the week of Dec 7' } });
  const { d } = await openDrawer({ canEdit: false });
  expect(d.querySelector('[data-writer-gap]')).toBeNull();
});
