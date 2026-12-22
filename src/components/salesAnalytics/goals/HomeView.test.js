import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import HomeView, { topInsights, TILES, goalsLine } from './HomeView';
import { tileValue, deltaOf } from './PulseTiles';
import { goalsApi } from './goalsApi';
import { fetchInsights } from '../salesApi';
import { FUNNEL } from './funnelFixture';

jest.mock('./goalsApi', () => ({ goalsApi: { pulse: jest.fn(), funnel: jest.fn(), planPulse: jest.fn(() => Promise.resolve(null)), mondayReport: jest.fn(), memory: jest.fn() } }));
jest.mock('../salesApi', () => ({ fetchInsights: jest.fn() }));
// The Explorer has its own suite (ExplorerView.test.js); here it is a stand-in that reports what Home hands it.
jest.mock('./TargetsStrip', () => ({ __esModule: true, default: ({ monday, error }) => <section aria-label="2027 targets" data-targets-strip={monday ? monday.this_week.week_start : error || 'loading'} /> }));
jest.mock('./MondayPanel', () => ({ __esModule: true, default: ({ monday, error, onOpenGoals }) => <section aria-label="This week vs target" data-monday-panel={monday ? monday.week_start : error || 'loading'} onClick={onOpenGoals} /> }));
jest.mock('./TopVisiting', () => ({ __esModule: true, default: ({ data, canEdit }) => <section aria-label="Visiting companies this week" data-top-visiting={data ? data.week_start : 'loading'} data-can-edit={String(!!canEdit)} /> }));
jest.mock('./ExplorerView', () => ({ __esModule: true, default: ({ canEdit, context }) => <section aria-label="Explorer" data-explorer={context} data-can-edit={String(!!canEdit)} /> }));
// The small cards have their own suite (HomeCards.test.js); here a stand-in reports what Home hands them.
jest.mock('./HomeCards', () => ({ __esModule: true, default: ({ owner }) => <section aria-label="Small cards" data-home-cards-owner={owner || 'team'} /> }));

// dashboard-v3 Stage 2 - Home over an invented pulse: every tile = the route's digit, deltas by direction, the top three
// insights by severity with one action each, "Nothing to flag", the Explorer mounted with Home's context, the small cards
// (Stage 5) handed the person filter, a Viewer sees no write control.
const m = (value, prev, series, extra = {}) => ({ value, prev, delta: value == null || prev == null ? null : value - prev, delta_pct: extra.kind === 'rate' || prev == null || prev === 0 || value == null ? null : (value - prev) / prev, series, kind: 'count', better: 'up', source: 'src', ...extra });
const PULSE = {
  period: 'this_week', label: 'This week', today: '2026-11-05', owner: null, from: '2026-11-02', to: '2026-11-05', prev: { from: '2026-10-26', to: '2026-11-01' },
  synced_at: new Date(Date.now() - 3 * 3600e3).toISOString(), apollo_calls: 21, credits: { used: 0, cap: 500, month: '2026-11' },
  metrics: {
    sent: m(229, 292, [479, 499, 494, 292, 229], { source: 'Apollo · by send date' }),
    delivered_rate: m(0.987, 0.974, [0.98, 0.96, 0.97, 0.974, 0.987], { kind: 'rate', delivered: 226, sent: 229, source: 'delivered ÷ sent' }),
    human_open_rate: m(0.027, 0.066, [0.07, 0.046, 0.021, 0.066, 0.027], { kind: 'rate', apollo_open_rate: 0.026, human_share: 1, source: 'tracked, bots hidden' }),
    reply_rate: m(0, 0, [0, 0.002, 0, 0, 0], { kind: 'rate', replied: 0, delivered: 229, ever: 5, source: 'replies ÷ delivered' }),
    meetings: m(2, 1, [3, 0, 3, 1, 2], { upcoming: 18, next_at: '2026-11-09T20:30:00Z', source: 'Outlook events with an external domain', scope: 'team' }),
    visitors: m(64, 22, [null, null, 88, 22, 64], { pulled_days: 4, source: 'companies seen · pulls look back 7 d', scope: 'team' }),
    first_touched: m(8, 8, [17, 7, 3, 8, 8], { goal: 100, unit: 'people', carried: false, weeks_in: 3, source: 'people first-touched · month goal' }),
  },
};
const INS = {
  insights: [
    { id: 'R1', scope_key: 's1', severity: 'bad', title: 'Fitness: likely bad or outdated contact data', evidence: 'Hard bounce 8.6% (38 / 441 sent)', cause: 'Likely bad or outdated contact data in this list.', action: 'x', affected: [{ type: 'sequence', id: 's1', label: 'Fitness Employers' }] },
    { id: 'R5', scope_key: 'week:2026-10-26', severity: 'bad', title: 'Sends may have stalled', evidence: '292 sent vs 494', cause: 'A mailbox at its cap.', action: 'x', affected: [] },
    { id: 'R4', scope_key: '', severity: 'warn', title: 'No replies in the last 14 days', evidence: '0 replies on 711 sent', cause: 'Copy.', action: 'x', affected: [{ type: 'sequence', id: 's9', label: 'Best: Fitness' }] },
    { id: 'R9', scope_key: '', severity: 'warn', title: 'Open rate is inflated by automated opens', evidence: 'e', cause: 'c', action: 'x', affected: [] },
    { id: 'R10', scope_key: 'reply', severity: 'info', title: 'Replies are back in the green', evidence: 'e', cause: 'c', action: 'x', affected: [] },
  ],
  dismissed: [], not_enough_data: ['R2 x'], computed_at: '2026-11-05T17:00:00Z',
};
const openDiagnostics = async () => fireEvent.click(await screen.findByRole('button', { name: /Diagnostics/ }));
beforeEach(() => {
  localStorage.clear();
  goalsApi.planPulse.mockResolvedValue(null);
  goalsApi.memory.mockResolvedValue({ can_edit: false, run: null, render_memory_mb: null, heap_limit: 2240, old_space: null, old_space_asked: null });
  goalsApi.mondayReport.mockReset().mockResolvedValue({ week_start: '2026-11-30', this_week: { week_start: '2026-12-07' }, top_visiting: { week_start: '2026-12-07', n: 0, rows: [], last_pull: null } });
  goalsApi.pulse.mockResolvedValue(PULSE);
  goalsApi.funnel.mockResolvedValue({ ready: false });
  fetchInsights.mockResolvedValue(INS);
});
afterEach(() => jest.clearAllMocks());

test('tileValue / deltaOf: the route\'s digits, direction from the delta\'s sign (up = better for every tile), rates in points, the goal and calendar lines', () => {
  expect(tileValue('sent', PULSE.metrics.sent)).toEqual({ main: '229', unit: '' });
  expect(tileValue('delivered_rate', PULSE.metrics.delivered_rate)).toEqual({ main: '98.7', unit: '%' });
  expect(tileValue('first_touched', PULSE.metrics.first_touched)).toEqual({ main: '8', unit: '/100' });
  expect(tileValue('visitors', { ...PULSE.metrics.visitors, value: null })).toEqual({ main: '—', unit: '' });
  expect(deltaOf('sent', PULSE.metrics.sent, 'this_week')).toEqual({ dir: 'bad', text: '−63 (−22%) vs last wk' });
  expect(deltaOf('delivered_rate', PULSE.metrics.delivered_rate, 'this_week')).toEqual({ dir: 'good', text: '+1.3 pts vs last wk' });
  expect(deltaOf('human_open_rate', PULSE.metrics.human_open_rate, 'month')).toEqual({ dir: 'bad', text: '−3.9 pts vs last month' });
  expect(deltaOf('reply_rate', PULSE.metrics.reply_rate, 'this_week')).toEqual({ dir: 'flat', text: '0.0 pts vs last wk' });
  expect(deltaOf('visitors', PULSE.metrics.visitors, '4_weeks')).toEqual({ dir: 'good', text: '+42 (+191%) vs prior 4 wks' });
  expect(deltaOf('visitors', m(null, null, [null, null, null, null, null]), 'this_week')).toEqual({ dir: 'none', text: 'no pull in this window' });
  expect(deltaOf('meetings', PULSE.metrics.meetings, 'this_week')).toEqual({ dir: 'flat', text: '18 on the calendar · next Nov 9' });
  expect(deltaOf('first_touched', PULSE.metrics.first_touched, 'this_week')).toEqual({ dir: 'flat', text: '8% of goal · 3 wks in' });
  expect(deltaOf('first_touched', { ...PULSE.metrics.first_touched, goal: null }, 'this_week')).toEqual({ dir: 'flat', text: '0 vs last wk' });
  expect(deltaOf('sent', { ...PULSE.metrics.sent, better: 'down' }, 'this_week').dir).toBe('good');
  // weekly-funnel-v1 W4: the route says the delta is against the same point last week - the words follow it
  expect(deltaOf('sent', { ...PULSE.metrics.sent, same_point: true }, 'this_week')).toEqual({ dir: 'bad', text: '−63 (−22%) vs same point last wk' });
  expect(deltaOf('delivered_rate', { ...PULSE.metrics.delivered_rate, same_point: true }, 'this_week').text).toBe('+1.3 pts vs same point last wk');
});

test('This week on pace (weekly-funnel-v1 W4): a count tile carries the route\'s projection labelled pace and reads against the same point last week; a rate tile is never projected', async () => {
  const paced = Object.fromEntries(Object.entries(PULSE.metrics).map(([k, v]) => [k, { ...v, same_point: true, pace: v.kind === 'rate' ? null : Math.round(v.value / (4 / 7)) }]));
  goalsApi.pulse.mockResolvedValue({ ...PULSE, prev: { from: '2026-10-26', to: '2026-10-29' }, metrics: paced });
  render(<HomeView businessId="b1" period="this_week" owner={null} canEdit onOpenEmail={() => {}} />);
  await openDiagnostics();
  await screen.findByText('229');
  const tile = k => document.querySelector(`[data-pulse-tile="${k}"]`);
  expect(tile('sent').querySelector('[data-pace]')).toHaveTextContent('paceon pace for ~401');
  expect(tile('sent').querySelector('[data-delta]')).toHaveTextContent('−63 (−22%) vs same point last wk');
  expect(tile('visitors').querySelector('[data-pace]')).toHaveTextContent('on pace for ~112');
  expect(tile('meetings').querySelector('[data-pace]')).toHaveTextContent('on pace for ~4');
  expect(tile('delivered_rate').querySelector('[data-delta]')).toHaveTextContent('+1.3 pts vs same point last wk');
  for (const k of ['delivered_rate', 'human_open_rate', 'reply_rate']) expect(tile(k).querySelector('[data-pace]')).toBeNull();
});

test('top three by the route\'s order (severity)', () => {
  expect(topInsights(INS.insights).map(i => i.id)).toEqual(['R1', 'R5', 'R4']);
});

test('Home: the title line, seven tiles = the route\'s digits with their direction, the insights card (3 of 5, "All 5 in Email"), the Explorer mounted for Home', async () => {
  const onOpenEmail = jest.fn();
  render(<HomeView businessId="b1" period="this_week" owner={null} canEdit onOpenEmail={onOpenEmail} />);
  await openDiagnostics();
  await screen.findByText('229');
  expect(goalsApi.pulse).toHaveBeenCalledWith('b1', { period: 'this_week', owner: null });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This week');
  expect(document.querySelector('[data-home-meta]')).toHaveTextContent('Nov 2 – Nov 5 · synced 3 h ago · 21 Apollo calls · 0 of 500 credits');
  expect(document.querySelectorAll('[data-pulse-tile]')).toHaveLength(7);
  const tile = k => document.querySelector(`[data-pulse-tile="${k}"]`);
  const value = k => tile(k).querySelector('[data-value]').textContent;
  expect(TILES.map(t => value(t.key))).toEqual(['229', '98.7%', '2.7%', '0.0%', '2', '64', '8/100']);
  expect(tile('sent').querySelector('[data-delta]')).toHaveAttribute('data-delta', 'bad');
  expect(tile('delivered_rate').querySelector('[data-delta]')).toHaveAttribute('data-delta', 'good');
  expect(tile('reply_rate').querySelector('[data-delta]')).toHaveAttribute('data-delta', 'flat');
  expect(tile('human_open_rate')).toHaveTextContent('tracked, bots hidden · Apollo says 2.6%');
  expect(tile('reply_rate')).toHaveTextContent('0 of 229 · 5 ever');
  expect(tile('meetings')).toHaveTextContent('18 on the calendar · next Nov 9');
  expect(tile('visitors')).toHaveTextContent('team-wide');
  expect(tile('first_touched')).toHaveTextContent('8% of goal · 3 wks in');
  expect(tile('sent').querySelectorAll('svg path').length).toBeGreaterThan(0);
  expect(document.querySelectorAll('[data-pace]')).toHaveLength(0);
  const card = screen.getByRole('region', { name: /Insights/ });
  expect(card).toHaveTextContent('✦ generated · 10 rules · updated 3 h ago');
  expect(within(card).getAllByRole('img').map(e => e.getAttribute('aria-label'))).toEqual(['Problem', 'Problem', 'Watch']);
  expect(document.querySelectorAll('[data-insight]')).toHaveLength(3);
  expect(within(card).getByText('Fitness Employers')).toBeInTheDocument();
  expect(within(card).getByText('Cause: A mailbox at its cap. · Rule R5')).toBeInTheDocument();
  expect(within(card).getByRole('link', { name: 'Pause sequence ↗' })).toHaveAttribute('href', 'https://app.apollo.io/#/sequences/s1');
  expect(within(card).getByRole('link', { name: 'Open mailboxes ↗' })).toBeInTheDocument();
  fireEvent.click(within(card).getByRole('button', { name: 'Open Email' }));
  fireEvent.click(within(card).getByRole('button', { name: 'All 5 in Email →' }));
  expect(onOpenEmail).toHaveBeenCalledTimes(2);
  const explorer = screen.getByRole('region', { name: 'Explorer' });
  expect(explorer).toHaveAttribute('data-explorer', 'home');
  expect(explorer).toHaveAttribute('data-can-edit', 'true');
  expect(screen.getByRole('region', { name: 'Small cards' })).toHaveAttribute('data-home-cards-owner', 'team');
  expect(screen.queryByRole('button', { name: /Dismiss/ })).toBeNull();
});

test('a period change re-reads the pulse with that period and the person; "Nothing to flag" when no rule fired; no write controls (a Viewer sees the same)', async () => {
  fetchInsights.mockResolvedValue({ insights: [], dismissed: [], not_enough_data: ['R1 x', 'R2 y'], computed_at: '2026-11-05T17:00:00Z' });
  const { rerender } = render(<HomeView businessId="b1" period="this_week" owner={null} canEdit={false} onOpenEmail={jest.fn()} />);
  await screen.findByText('Nov 2 – Nov 5', { exact: false });
  expect(await screen.findByText('Nothing to flag')).toBeInTheDocument();
  expect(screen.getByText('10 rules ran on the synced data · 2 waiting for more data')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /in Email/ })).toBeNull();
  goalsApi.pulse.mockResolvedValue({ ...PULSE, period: 'month', label: 'This month', from: '2026-11-01' });
  rerender(<HomeView businessId="b1" period="month" owner="u-jack" canEdit={false} onOpenEmail={jest.fn()} />);
  await waitFor(() => expect(goalsApi.pulse).toHaveBeenLastCalledWith('b1', { period: 'month', owner: 'u-jack' }));
  await screen.findByText('Nov 1 – Nov 5', { exact: false });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This month');
  // Every control on Home reads: the only buttons are the two Email links (none here) and the Diagnostics toggle - nothing posts.
  expect(screen.queryAllByRole('button').map(b => b.textContent)).toEqual(['Diagnostics · 7 reads ▸']);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByRole('region', { name: 'Explorer' })).toHaveAttribute('data-can-edit', 'false');
  expect(screen.getByRole('region', { name: 'Small cards' })).toHaveAttribute('data-home-cards-owner', 'u-jack');
});

// email-funnel-v1 F6: ONE more tile, from the funnel route - the 30-day company rate with its fraction; absent until
// the route says ready; the seven pulse tiles are untouched.
test('F6 tile = route: "Email → site (30 d)" shows the 30-day company rate and "n of d companies" from GET goals/funnel; absent while not ready', async () => {
  goalsApi.funnel.mockResolvedValue(FUNNEL);
  const { unmount } = render(<HomeView businessId="b1" period="this_week" owner={null} canEdit lookup={{}} />);
  await openDiagnostics();
  expect(screen.getByRole('button', { name: /Diagnostics/ }).textContent).toBe('Diagnostics · 8 reads ▾');
  const tile = await waitFor(() => { const t = document.querySelector('[data-pulse-tile="email_site"]'); expect(t).not.toBeNull(); return t; });
  expect(goalsApi.funnel).toHaveBeenCalledWith('b1', { windows: '30d', days: 30 });
  const r = FUNNEL.windows['30d'].company_rate;
  expect(tile.textContent).toContain('Email → site (30 d)');
  expect(tile.querySelector('[data-value]').textContent).toBe(`${(r.rate * 100).toFixed(1)}%`);
  expect(tile.querySelector('[data-delta]').textContent).toBe(`${r.n} of ${r.d} companies`);
  expect(document.querySelectorAll('[data-pulse-tile]')).toHaveLength(8);
  unmount();
  goalsApi.funnel.mockResolvedValue({ ...FUNNEL, ready: false });
  render(<HomeView businessId="b1" period="this_week" owner={null} canEdit lookup={{}} />);
  await waitFor(() => expect(document.querySelectorAll('[data-pulse-tile]')).toHaveLength(7));
  await waitFor(() => expect(screen.getByRole('button', { name: /Diagnostics/ }).textContent).toBe('Diagnostics · 7 reads ▾'));
  expect(document.querySelector('[data-pulse-tile="email_site"]')).toBeNull();
});

test('3b one heavy read: the strip and the panel share GET goals/weekly-targets/monday; the panel opens Goals; a failure reaches both', async () => {
  goalsApi.mondayReport.mockResolvedValueOnce({ week_start: '2026-11-30', this_week: { week_start: '2026-12-07' } }).mockResolvedValueOnce({ week_start: '2026-11-30', this_week: { week_start: '2026-12-07' }, decision: { text: 'x' } }).mockRejectedValue(new Error('boom'));
  const openGoals = jest.fn();
  const { rerender } = render(<HomeView businessId="b1" period="this_week" owner={null} onOpenGoals={openGoals} />);
  await waitFor(() => expect(document.querySelector('[data-targets-strip="2026-12-07"]')).toBeTruthy());
  expect(document.querySelector('[data-monday-panel="2026-11-30"]')).toBeTruthy();
  expect(goalsApi.mondayReport).toHaveBeenCalledTimes(1);
  expect(goalsApi.mondayReport).toHaveBeenCalledWith('b1');
  fireEvent.click(document.querySelector('[data-monday-panel]'));
  expect(openGoals).toHaveBeenCalledTimes(1);
  rerender(<HomeView businessId="b1" period="last_week" owner={null} />);
  await waitFor(() => expect(goalsApi.pulse).toHaveBeenCalledWith('b1', { period: 'last_week', owner: null }));
  expect(goalsApi.mondayReport).toHaveBeenCalledTimes(1);
  goalsApi.mondayReport.mockReset().mockRejectedValue(new Error('boom'));
  rerender(<HomeView businessId="b2" period="last_week" owner={null} />);
  await waitFor(() => expect(document.querySelector('[data-targets-strip="boom"]')).toBeTruthy());
  expect(document.querySelector('[data-monday-panel="boom"]')).toBeTruthy();
  expect(goalsApi.mondayReport).toHaveBeenCalledTimes(1);
});

// dashboard-rev-v1 D7: 2027 targets · This week vs target · Visiting companies · Insights · Diagnostics · Explorer · the lists.
test('D7 the order; Visiting companies is handed the Monday read whatever the period', async () => {
  render(<HomeView businessId="b1" period="90_days" owner={null} canEdit lookup={() => ({ first: 'Jack', color: '#6F8CF0' })} />);
  await waitFor(() => expect(document.querySelector('[data-top-visiting="2026-12-07"]')).toBeTruthy());
  await waitFor(() => expect(document.querySelector('[data-insights]')).toBeTruthy());
  const top = document.querySelector('[data-top-visiting]'), after = n => !!(top.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(after(document.querySelector('[data-insights]'))).toBe(true);
  expect(after(document.querySelector('[data-targets-strip]'))).toBe(false);
  expect(after(document.querySelector('[data-monday-panel]'))).toBe(false);
  expect(top.getAttribute('data-can-edit')).toBe('true');
  expect(goalsApi.mondayReport).toHaveBeenCalledTimes(1);
  const order = [...document.querySelectorAll('[data-home] > section')].map(s => s.getAttribute('aria-label') || s.getAttribute('aria-labelledby'));
  expect(order).toEqual(['2027 targets', 'This week vs target', 'Visiting companies this week', 'h-insights', 'Diagnostics', 'Explorer', 'Small cards']);
});

// dashboard-rev-v1 D4
test('D4 Diagnostics: collapsed by default with its count, opened in one click, remembered per member', async () => {
  const { unmount } = render(<HomeView businessId="b1" period="this_week" owner={null} meId="u-jack" />);
  await screen.findByText('Nov 2 – Nov 5', { exact: false });
  const toggle = screen.getByRole('button', { name: /Diagnostics/ });
  expect([toggle.textContent, toggle.getAttribute('aria-expanded')]).toEqual(['Diagnostics · 7 reads ▸', 'false']);
  expect(screen.getByRole('heading', { level: 2, name: /Diagnostics/ })).toBeTruthy();
  expect(document.querySelector('[data-diagnostics="closed"]')).toBeTruthy();
  expect(document.querySelector('[data-pulse]')).toBeNull();
  expect(localStorage.getItem('prospector_home_diagnostics_u-jack')).toBeNull();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(document.querySelectorAll('[data-diagnostics="open"] [data-pulse-tile]')).toHaveLength(7);
  expect(localStorage.getItem('prospector_home_diagnostics_u-jack')).toBe('1');
  unmount();
  const other = render(<HomeView businessId="b1" period="this_week" owner={null} meId="u-cyrus" />);
  await screen.findByText('Nov 2 – Nov 5', { exact: false });
  expect(document.querySelector('[data-pulse]')).toBeNull();
  other.unmount();
  render(<HomeView businessId="b1" period="this_week" owner={null} meId="u-jack" />);
  await waitFor(() => expect(document.querySelectorAll('[data-pulse-tile]')).toHaveLength(7));
  fireEvent.click(screen.getByRole('button', { name: /Diagnostics/ }));
  expect(document.querySelector('[data-pulse]')).toBeNull();
  expect(localStorage.getItem('prospector_home_diagnostics_u-jack')).toBeNull();
});

test('D4 storage refused: Diagnostics still opens for the visit', async () => {
  const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
  const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
  render(<HomeView businessId="b1" period="this_week" owner={null} meId="u-jack" />);
  await screen.findByText('Nov 2 – Nov 5', { exact: false });
  fireEvent.click(screen.getByRole('button', { name: /Diagnostics/ }));
  expect(document.querySelectorAll('[data-pulse-tile]')).toHaveLength(7);
  get.mockRestore(); set.mockRestore();
});

test('category-scorecard-v1 D13: one line under the dials - "Goals: n of m channels green ▸" opens Home › Goals; nothing when the read carries no categories', async () => {
  const base = { week_start: '2026-11-30', this_week: { week_start: '2026-12-07' } };
  goalsApi.mondayReport.mockResolvedValueOnce({ ...base, categories: { rows: [], summary: { green: 9, with_target: 9, categories: 9 }, now: { green: 3, with_target: 7, categories: 12 } } });
  const onOpenGoals = jest.fn();
  const { unmount } = render(<HomeView businessId="b1" period="this_week" owner={null} canEdit onOpenEmail={() => {}} onOpenGoals={onOpenGoals} />);
  const line = await screen.findByRole('button', { name: 'Goals: 3 of 7 channels green ▸' });
  expect(line.compareDocumentPosition(screen.getByLabelText('2027 targets')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  expect(line.compareDocumentPosition(screen.getByLabelText('This week vs target')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(line);
  expect(onOpenGoals).toHaveBeenCalledTimes(1);
  unmount();
  goalsApi.mondayReport.mockResolvedValueOnce({ ...base, categories: { error: 'not set up' } });
  render(<HomeView businessId="b2" period="this_week" owner={null} canEdit onOpenEmail={() => {}} />);
  await waitFor(() => expect(document.querySelector('[data-targets-strip="2026-12-07"]')).toBeTruthy());
  expect(document.querySelector('[data-home-goals]')).toBeNull();
  expect([goalsLine({ green: 0, with_target: 0 }), goalsLine({ green: 2, with_target: 5 })]).toEqual(['Goals: no channel has a target yet', 'Goals: 2 of 5 channels green']);
});
