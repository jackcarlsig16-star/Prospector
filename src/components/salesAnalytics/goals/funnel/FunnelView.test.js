import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import FunnelView from './FunnelView';
import FunnelModelSettings from '../FunnelModelSettings';
import { copyText, ACCOUNT_CSV, ruleText } from './funnelText';
import { goalsApi } from '../goalsApi';
import { exportWidgetCsv } from '../../exportCsv';

// audience-funnel-v1 Stage 2 - the Funnel tab over a fixture of the route's body: the cohort control re-reads the one
// route, the employer audience and the partner reach are separate with their unknown counts, no distinct-visitor number
// is shown (AUDIT R5), no likelihood is shown until one is typed, gaps act through the existing routes, a Viewer gets no
// button, 390 = cards; Settings › Funnel model: the owner types, everyone else reads. Invented companies.
let mockNarrow = false;
jest.mock('../../../../utils/useMediaQuery', () => () => mockNarrow);
jest.mock('../../exportCsv', () => ({ exportWidgetCsv: jest.fn() }));
jest.mock('../priorities/ComposePanel', () => ({ row }) => <div data-compose>{row.name}</div>);
jest.mock('../goalsApi', () => ({
  OPEN_PIPELINE_RECORD: 'prospector:open-pipeline-record',
  goalsApi: { accountFunnel: jest.fn(), saveFunnelTier: jest.fn(), deleteFunnelTier: jest.fn(), editCompanyFields: jest.fn(), headcountFill: jest.fn(), createTarget: jest.fn(), addToPipeline: jest.fn(), createWeekGoal: jest.fn() },
}));

const aud = (sum, known, unknown) => ({ sum, companies: known + unknown, known, unknown });
const part = (n, d) => ({ n, d });
const co = (name, over = {}) => ({
  key: `employer:${name}`, type: 'employer', id: `id-${name}`, name, folded: 0, constituency: 'Employer', tier_likelihood_pct: null, first_touch: '2026-11-02', first_touch_kind: 'email', last_touch: '2026-11-10', touches: 3, cohort_month: '2026-11',
  partial_history: false, touch_by_id: true, people_emailed: 4, employees: 1000, employees_source: 'apollo', partner_reach: null, visited_after_touch: false, visit_days: 0, visit_weeks: 0, returned: false,
  inconsistent: false, inbound_before: false, last_visit: null, people_identified: 0, replied: false, replied_any: false, meeting: false, meeting_sources: [], stage: 'contacted', client: false, client_status: null, tier: null, ...over,
});
const stepRow = (key, label, n, of_prev, audience, reach) => ({ key, label, n, of_previous: of_prev, of_approached: part(n, 4), audience, partner_reach: reach });
const stepsOf = () => [
  stepRow('visited', 'Visited after we reached out', 2, part(2, 4), aud(183000, 2, 0), aud(0, 0, 0)),
  stepRow('returned', 'Came back (2+ weeks)', 1, part(1, 2), aud(182000, 1, 0), aud(0, 0, 0)),
  stepRow('identified', 'A person identified on the site', 1, part(0, 1), aud(1000, 1, 0), aud(0, 0, 0)),
  stepRow('replied', 'Replied', 0, part(0, 1), aud(0, 0, 0), aud(0, 0, 0)),
  stepRow('meeting', 'Meeting', 1, part(0, 0), aud(0, 0, 0), aud(5000, 1, 0)),
  stepRow('client', 'Client', 0, part(0, 1), aud(0, 0, 0), aud(0, 0, 0)),
];
const body = (over = {}) => ({
  today: '2026-11-30', cohort: 'all', cohorts: ['2026-10', '2026-11'], since: '2026-10-26', visits_since: '2026-10-20',
  rollup: {
    approached: 4, audience: aud(183000, 2, 1), partner_reach: aud(5000, 1, 0), people_emailed: 14, people_identified: 1, steps: stepsOf(),
    constituencies: [
      { constituency: 'Employer', approached: 2, audience: aud(183000, 2, 0), partner_reach: aud(0, 0, 0), people_emailed: 8, people_identified: 1, steps: stepsOf() },
      { constituency: 'Mid-Market Benefits Brokers', approached: 1, audience: aud(0, 0, 0), partner_reach: aud(5000, 1, 0), people_emailed: 4, people_identified: 0, steps: stepsOf().map(s => ({ ...s, n: s.key === 'meeting' ? 1 : 0 })) },
      { constituency: 'Unclassified', approached: 1, audience: aud(0, 0, 1), partner_reach: aud(0, 0, 0), people_emailed: 2, people_identified: 0, steps: stepsOf().map(s => ({ ...s, n: 0 })) },
    ],
    months: [{ month: '2026-10', approached: 1, audience: aud(182000, 1, 0), partner_reach: aud(0, 0, 0), steps: stepsOf() }, { month: '2026-11', approached: 3, audience: aud(1000, 1, 1), partner_reach: aud(5000, 1, 0), steps: stepsOf() }],
    returned_of_visited: part(1, 2), inbound_before: { companies: 1, also_after: 1, only_before: 0 },
    replied_any: 0, meeting_sources: { calendar: 0, logged: 1, stage: 0 }, gaps: {}, partial_history: { note: 'Touch history before Oct 26 is partial: only emails that were opened, clicked or answered were kept.', companies: 1 },
  },
  tiers: { rows: [], untiered: 4, model: null },
  suggested_tiers: [{ tier: 'Visited once', rule: { all: [{ field: 'visited_after_touch', op: 'is', value: true }] }, sort: 2, likelihood_pct: null, enabled: true }, { tier: 'Visited in 2+ weeks', rule: { all: [{ field: 'visit_weeks', op: 'gte', value: 2 }] }, sort: 3, likelihood_pct: null, enabled: true }],
  companies: [
    co('Hilton', { employees: 182000, first_touch: '2026-10-21', first_touch_kind: 'call', cohort_month: '2026-10', visited_after_touch: true, visit_days: 15, visit_weeks: 5, returned: true, inconsistent: true, inbound_before: true }),
    co('Acme', { visited_after_touch: true, visit_days: 1, visit_weeks: 1, people_identified: 1 }),
    co('Zeta Corp', { key: 'name:zeta', type: 'name', id: null, constituency: 'Unclassified', employees: null, employees_source: null, touch_by_id: false, stage: null }),
    co('Broker Co', { key: 'partner:b', type: 'partner', id: 'id-b', constituency: 'Mid-Market Benefits Brokers', employees: 40, partner_reach: 5000, meeting: true, meeting_sources: ['logged'], stage: null }),
  ],
  gaps: {
    since: '2026-10-26', total: 5, email_rows_no_record: 2, visited_untouched_noise: 0,
    counts: { audience_unknown: 1, touch_unknown: 1, visited_untouched: 2, people_no_company: 1, inconsistent: 0 },
    lists: {
      audience_unknown: [{ key: 'target:t1', type: 'target', id: 't1', name: 'Beta Co', first_touch: '2026-11-05', people_emailed: 1, partner: false }],
      touch_unknown: [{ key: 'name:zeta', type: 'name', id: null, name: 'Zeta Corp', first_touch: '2026-11-12', people_emailed: 2 }],
      visited_untouched: [{ company_key: 'delta', name: 'Delta', type: 'employer', id: 'o2', visit_id: 'v5', last_visit: '2026-11-06', visit_weeks: 1, noise: false }, { company_key: 'gamma', name: 'Gamma', type: null, id: null, visit_id: 'v6', last_visit: '2026-11-07', visit_weeks: 2, noise: false }],
      people_no_company: [{ key: 'name:zeta', type: 'name', id: null, name: 'Zeta Corp', first_touch: '2026-11-12', people_emailed: 2 }],
      inconsistent: [],
    },
  },
  gap_words: { audience_unknown: 'Audience unknown', touch_unknown: 'Touch unknown', visited_untouched: 'Visited, never touched', people_no_company: 'People without a company', inconsistent: 'Inconsistent visits' },
  step_words: { approached: 'Companies approached' }, rule_fields: { visited_after_touch: 'flag', visit_weeks: 'count', stage: 'stage' }, min_observed_base: 20,
  wording: { visitors_review: 'Distinct visitors under review', visitors_review_note: 'The stored visitor count is a running total.', visitors_pending: 'Distinct-visitor rules are off until the visitor counts are reconciled' },
  last_snapshot: null, ...over,
});
const tierRow = (over = {}) => ({ id: 't-1', tier: 'Visited once', rule: { all: [{ field: 'visited_after_touch', op: 'is', value: true }] }, sort: 2, note: null, enabled: true, pending: null, companies: 2, typed: { likelihood_pct: null, label: 'typed' }, observed: { clients: 0, base: 2, too_few: true, label: 'observed' }, model: null, ...over });
const view = (props = {}) => render(<FunnelView businessId="b1" canEdit isAdmin isOwner meId="u1" {...props} />);
const text = sel => document.querySelector(sel).textContent;

beforeEach(() => { mockNarrow = false; jest.clearAllMocks(); goalsApi.accountFunnel.mockResolvedValue(body()); });

test('the roll-up: employer audience with its unknown count, the partner reach on its own line, every step, the months, and no distinct-visitor number', async () => {
  view();
  await screen.findByText('4 companies approached · all accounts · as of Nov 30');
  expect(goalsApi.accountFunnel).toHaveBeenCalledWith('b1', 'all');
  expect(text('[data-funnel-tile="Employer audience"]')).toBe('183,000Employer audienceemployees at 2 of 3 employers · 1 unknown');
  expect(text('[data-funnel-partner-reach]')).toBe('Partner reach (channel), kept apart from the employer audience: 5,000 over 1 of 1 partner · 0 unknown');
  const steps = within(document.querySelector('[data-funnel-steps]'));
  expect([...document.querySelectorAll('[data-funnel-steps] tr[data-step]')].map(r => r.dataset.step)).toEqual(['approached', 'visited', 'returned', 'identified', 'replied', 'meeting', 'client']);
  expect(document.querySelector('tr[data-step="approached"]').textContent).toContain('183,000 · 1 unknown');
  expect(document.querySelector('tr[data-step="visited"]').textContent).toBe('Visited after we reached out250.0%50.0%183,000—');
  expect(steps.getByText('Distinct visitors under review')).toBeTruthy();
  expect(document.querySelectorAll('[data-funnel-months] tr[data-month]').length).toBe(2);
  expect(screen.getByText(/Touch history before Oct 26 is partial/)).toBeTruthy();
  // no distinct-visitor number, chip or rule exists on the page (A2)
  expect(document.body.textContent).not.toMatch(/distinct_visitors|\d\+ visitors/);
  expect(screen.queryByRole('button', { name: /visitors/ })).toBeNull();
  expect([...document.querySelectorAll('[data-funnel-by-constituency] tr[data-constituency]')].map(r => r.textContent)).toEqual(['Employer2183,000 employees211010', 'Mid-Market Benefits Brokers15,000 reach000010', 'Unclassified10 employees · 1 unknown000000']);
});

test('the cohort control: a month and a range each re-read the one route', async () => {
  view();
  await screen.findByText(/4 companies approached/);
  fireEvent.click(screen.getByRole('button', { name: 'By month' }));
  await waitFor(() => expect(goalsApi.accountFunnel).toHaveBeenLastCalledWith('b1', '2026-11'));
  fireEvent.change(screen.getByLabelText('First-touch month'), { target: { value: '2026-10' } });
  await waitFor(() => expect(goalsApi.accountFunnel).toHaveBeenLastCalledWith('b1', '2026-10'));
  fireEvent.click(screen.getByRole('button', { name: 'Range' }));
  await waitFor(() => expect(goalsApi.accountFunnel).toHaveBeenLastCalledWith('b1', 'all'));
  expect(screen.getByRole('button', { name: 'Apply' }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('First touch from'), { target: { value: '2026-11-01' } });
  fireEvent.change(screen.getByLabelText('First touch to'), { target: { value: '2026-11-15' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(goalsApi.accountFunnel).toHaveBeenLastCalledWith('b1', '2026-11-01_2026-11-15'));
});

test('accounts: chips filter, the search narrows, a header sorts; a company with a record opens its window, a name-only one is plain text', async () => {
  view();
  await screen.findByText(/4 companies approached/);
  const names = () => [...document.querySelectorAll('[data-funnel-accounts] [data-account]')].map(r => r.dataset.account);
  expect(names()).toEqual(['Hilton', 'Broker Co', 'Acme', 'Zeta Corp']);
  expect(document.querySelector('[data-account="Zeta Corp"]').textContent).toContain('unknown');
  expect(document.querySelector('[data-account="Broker Co"]').textContent).toContain('5,000 reach');
  const chips = within(screen.getByRole('group', { name: 'Filter accounts' }));
  fireEvent.click(chips.getByRole('button', { name: /^Returned/ }));
  expect(names()).toEqual(['Hilton']);
  expect(text('[data-funnel-accounts-count]')).toBe('1 of 4');
  fireEvent.click(chips.getByRole('button', { name: /^Returned/ }));
  fireEvent.click(chips.getByRole('button', { name: /^Unknown headcount/ }));
  expect(names()).toEqual(['Zeta Corp']);
  fireEvent.click(chips.getByRole('button', { name: /^Unknown headcount/ }));
  fireEvent.change(screen.getByLabelText('Search accounts by company'), { target: { value: 'ac' } });
  expect(names()).toEqual(['Acme']);
  fireEvent.change(screen.getByLabelText('Search accounts by company'), { target: { value: '' } });
  fireEvent.click(within(document.querySelector('[data-funnel-accounts]')).getByRole('button', { name: /^Company/ }));
  expect(names()).toEqual(['Acme', 'Broker Co', 'Hilton', 'Zeta Corp']);
  const heard = jest.fn();
  window.addEventListener('prospector:open-pipeline-record', heard);
  fireEvent.click(within(document.querySelector('[data-account="Hilton"]')).getByRole('button', { name: 'Hilton' }));
  expect(heard.mock.calls[0][0].detail).toEqual({ key: 'employer-id-Hilton' });
  expect(within(document.querySelector('[data-account="Zeta Corp"]')).queryByRole('button')).toBeNull();
  window.removeEventListener('prospector:open-pipeline-record', heard);
});

test('constituency: its chips narrow the tiles, the steps and the accounts together; a typed tier adds the expected audience, labelled as the model', async () => {
  goalsApi.accountFunnel.mockResolvedValue(body({ tiers: { rows: [tierRow({ typed: { likelihood_pct: 10, label: 'typed' }, model: { clients: 0.2, audience: 18300, audience_unknown: 0, label: 'model (typed tiers)' } })], untiered: 2, model: { clients: 0.2, audience: 18300, audience_unknown: 0, tiers_typed: 1, label: 'model (typed tiers)' } } }));
  view();
  await screen.findByText(/4 companies approached/);
  expect(text('[data-funnel-tile="Expected audience won"]')).toBe('18,300Expected audience wonmodel (typed tiers) · beside approached 183,000, visited 183,000, came back 182,000');
  const chips = within(screen.getByRole('group', { name: 'Constituency' }));
  expect(chips.getAllByRole('button').map(b => b.textContent.replace(/\s*(\d+)$/, ' $1'))).toEqual(['All constituencies 4', 'Employer 2', 'Mid-Market Benefits Brokers 1', 'Unclassified 1']);
  fireEvent.click(chips.getByRole('button', { name: /^Mid-Market Benefits Brokers/ }));
  expect(text('[data-funnel-tile="Companies approached"]')).toMatch(/^1Companies approached/);
  expect(document.querySelector('[data-funnel-tile="Expected audience won"]')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Steps · Mid-Market Benefits Brokers' })).toBeTruthy();
  expect([...document.querySelectorAll('[data-funnel-accounts] [data-account]')].map(r => r.dataset.account)).toEqual(['Broker Co']);
  expect(text('[data-funnel-accounts-count]')).toBe('1 of 4 · Mid-Market Benefits Brokers');
  expect(text('[data-funnel-count]')).toMatch(/^4 companies approached/);
  fireEvent.click(chips.getByRole('button', { name: /^All constituencies/ }));
  expect(document.querySelectorAll('[data-funnel-accounts] [data-account]').length).toBe(4);
});

test('tiers: none typed shows no likelihood; a tier with no typed value says "not typed"; a typed one sits beside the observed rate and its base', async () => {
  view();
  await screen.findByText(/4 companies approached/);
  expect(text('[data-funnel-tiers-empty]')).toMatch(/^No tiers yet, so no likelihood is shown\./);
  expect(document.querySelector('[data-funnel-view]').textContent).not.toMatch(/likelihood \d|\d+% typed/);
  goalsApi.accountFunnel.mockResolvedValue(body({ tiers: { rows: [tierRow()], untiered: 2, model: null } }));
  document.body.innerHTML = '';
  view();
  await waitFor(() => expect(document.querySelector('[data-tier="Visited once"]')).toBeTruthy());
  expect(text('[data-tier="Visited once"] [data-tier-typed]')).toBe('not typed');
  expect(text('[data-tier="Visited once"] [data-tier-observed]')).toBe('0 of 2 · too few to rely on');
  expect(text('[data-funnel-tiers]')).toContain('No model is shown until a likelihood is typed.');
});

test('gaps: five lists with counts; Type it, Link, Add record and Add to-do go through the existing routes; Fill all is the free lookup only; each list exports', async () => {
  goalsApi.editCompanyFields.mockResolvedValue({}); goalsApi.createTarget.mockResolvedValue({ created: {} }); goalsApi.addToPipeline.mockResolvedValue({ already: true });
  goalsApi.createWeekGoal.mockResolvedValue({}); goalsApi.headcountFill.mockResolvedValue({ ran: true, line: 'free lookup: 1 domain' });
  view();
  await screen.findByText('5 gaps in the funnel’s inputs');
  const kinds = within(screen.getByRole('group', { name: 'Gap kind' }));
  expect(kinds.getAllByRole('button').map(b => b.textContent.replace(/\s*(\d+)$/, ' $1'))).toEqual(['Audience unknown 1', 'Touch unknown 1', 'Visited, never touched 2', 'People without a company 1', 'Inconsistent visits 0']);
  fireEvent.change(screen.getByLabelText('Employees at Beta Co'), { target: { value: '1200' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save headcount for Beta Co' }));
  await waitFor(() => expect(goalsApi.editCompanyFields).toHaveBeenCalledWith('b1', 'target', 't1', { employees: 1200 }));
  await screen.findByText('Beta Co: 1,200 saved.');
  fireEvent.click(screen.getByRole('button', { name: 'Fill all (free lookup)' }));
  await waitFor(() => expect(goalsApi.headcountFill).toHaveBeenCalledWith('b1', { max_lookups: 0 }));
  fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
  expect(exportWidgetCsv.mock.calls[0][0]).toBe('funnel_gap_audience_unknown');
  fireEvent.click(kinds.getByRole('button', { name: /^Touch unknown/ }));
  expect(screen.getByText(/2 email rows land on no record\./)).toBeTruthy();
  fireEvent.click(kinds.getByRole('button', { name: /^Visited, never touched/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Add a to-do for Delta' }));
  await waitFor(() => expect(goalsApi.createWeekGoal).toHaveBeenCalledWith('b1', expect.objectContaining({ kind: 'todo', link_type: 'employer', link_id: 'o2', owner_user_id: 'u1' })));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add Gamma as a record' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Add Gamma as a record' }));
  await waitFor(() => expect(goalsApi.addToPipeline).toHaveBeenCalledWith('b1', { type: 'visitor', id: 'v6' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Draft an email to Delta' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Draft an email to Delta' }));
  expect(text('[data-compose]')).toBe('Delta');
  fireEvent.click(kinds.getByRole('button', { name: /^People without a company/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Link Zeta Corp' }));
  await waitFor(() => expect(goalsApi.createTarget).toHaveBeenCalledWith('b1', { name: 'Zeta Corp' }));
  fireEvent.click(kinds.getByRole('button', { name: /^Inconsistent visits/ }));
  expect(text('[data-funnel-gap-empty]')).toBe('Nothing missing here.');
  expect(goalsApi.accountFunnel.mock.calls.length).toBeGreaterThan(4);
});

test('a Viewer reads everything and gets no gap button; the CSV and Copy for Claude carry names and counts, never an address or a visitor count', async () => {
  const writeText = jest.fn(() => Promise.resolve());
  Object.assign(navigator, { clipboard: { writeText } });
  view({ canEdit: false, isAdmin: false, isOwner: false });
  await screen.findByText(/4 companies approached/);
  const gaps = within(document.querySelector('[data-funnel-gaps]'));
  expect(gaps.queryByRole('button', { name: /Save headcount|Fill all|Link|Add/ })).toBeNull();
  expect(gaps.queryByLabelText('Employees at Beta Co')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Export accounts CSV' }));
  expect(exportWidgetCsv.mock.calls[0][0]).toBe('account_funnel_accounts');
  expect(exportWidgetCsv.mock.calls[0][2]).toBe(ACCOUNT_CSV);
  expect(ACCOUNT_CSV.map(c => c.label).join('|')).not.toMatch(/visitor/i);
  expect(ACCOUNT_CSV.map(c => c.label)).toEqual(expect.arrayContaining(['Constituency', 'Tier likelihood % (typed)', 'Expected audience (model, typed tiers)']));
  expect(ACCOUNT_CSV.find(c => c.label.startsWith('Expected audience')).value({ tier_likelihood_pct: 10, employees: 182000, type: 'employer' })).toBe(18200);
  fireEvent.click(screen.getByRole('button', { name: 'Export roll-up CSV' }));
  expect(exportWidgetCsv.mock.calls[1][1][0]).toEqual(expect.objectContaining({ row: 'Companies approached', n: 4 }));
  fireEvent.click(screen.getByRole('button', { name: 'Copy for Claude' }));
  await screen.findByText(/^Copied for Claude ✓/);
  const copied = writeText.mock.calls[0][0];
  expect(copied).toContain('Employer audience: 183,000 employees over 2 employers (1 with unknown headcount left out)');
  expect(copied).toContain('Partner reach (channel, kept apart): 5,000');
  expect(copied).toContain('No tiers typed yet; no likelihood is shown.');
  expect(copied).toContain('- Hilton · Employer · Employer · audience 182,000');
  expect(copied).toContain('- Mid-Market Benefits Brokers: approached 1 · 5,000 reach');
  expect(copied).not.toMatch(/@/);
  expect(copyText(body())).toBe(copied);
});

test('390: the steps, months, accounts and gaps are cards, not tables', async () => {
  mockNarrow = true;
  view();
  await screen.findByText(/4 companies approached/);
  expect(document.querySelector('[data-funnel-view] table')).toBeNull();
  expect(document.querySelectorAll('[data-funnel-steps] li[data-step]').length).toBe(6);
  expect(document.querySelectorAll('[data-funnel-accounts] li[data-account]').length).toBe(4);
  expect(document.querySelectorAll('[data-funnel-gaps] li[data-gap-row]').length).toBe(1);
});

test('an error from the route is said; nothing else renders', async () => {
  goalsApi.accountFunnel.mockRejectedValue(new Error('cohort must be all, YYYY-MM, or <from>_<to> as YYYY-MM-DD'));
  view();
  expect((await screen.findByRole('alert')).textContent).toMatch(/^cohort must be/);
  expect(document.querySelector('[data-funnel-steps]')).toBeNull();
});

test('Settings › Funnel model: empty shows the suggested shapes with no number; the owner adds them, types a likelihood, turns a tier off and deletes it; everyone else reads', async () => {
  goalsApi.saveFunnelTier.mockResolvedValue({}); goalsApi.deleteFunnelTier.mockResolvedValue({});
  const { unmount } = render(<FunnelModelSettings businessId="b1" isOwner />);
  await screen.findByRole('heading', { name: 'Funnel model' });
  expect(text('[data-funnel-model-empty]')).toContain('Visited once — visited after touch');
  expect(text('[data-funnel-model-empty]')).toContain('Visited in 2+ weeks — visit weeks ≥ 2');
  expect(text('[data-funnel-model]')).not.toMatch(/visitor/i);
  expect(text('[data-funnel-model]')).not.toMatch(/\d+\s*%/);
  fireEvent.click(screen.getByRole('button', { name: 'Add the suggested shapes' }));
  await waitFor(() => expect(goalsApi.saveFunnelTier).toHaveBeenCalledTimes(2));
  expect(goalsApi.saveFunnelTier.mock.calls[0][1]).toEqual({ tier: 'Visited once', rule: body().suggested_tiers[0].rule, sort: 2 });
  expect(Object.keys(goalsApi.saveFunnelTier.mock.calls[1][1])).not.toContain('likelihood_pct');
  unmount();

  goalsApi.accountFunnel.mockResolvedValue(body({ suggested_tiers: [], tiers: { rows: [tierRow()], untiered: 2, model: null } }));
  goalsApi.saveFunnelTier.mockClear();
  const owner = render(<FunnelModelSettings businessId="b1" isOwner />);
  const typed = await screen.findByLabelText('Typed likelihood for Visited once, percent');
  expect(typed.value).toBe('');
  expect(screen.getByRole('button', { name: 'Save tier Visited once' }).disabled).toBe(true);
  fireEvent.change(typed, { target: { value: '140' } });
  expect(screen.getByRole('button', { name: 'Save tier Visited once' }).disabled).toBe(true);
  fireEvent.change(typed, { target: { value: '12.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save tier Visited once' }));
  await waitFor(() => expect(goalsApi.saveFunnelTier).toHaveBeenCalledWith('b1', expect.objectContaining({ id: 't-1', tier: 'Visited once', likelihood_pct: 12.5, enabled: true })));
  await waitFor(() => expect(within(document.querySelectorAll('[data-tier-row]')[0]).getByRole('checkbox').disabled).toBe(false));
  fireEvent.click(within(document.querySelectorAll('[data-tier-row]')[0]).getByRole('checkbox'));
  await waitFor(() => expect(goalsApi.saveFunnelTier).toHaveBeenLastCalledWith('b1', expect.objectContaining({ id: 't-1', enabled: false })));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete tier Visited once' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Delete tier Visited once' }));
  await waitFor(() => expect(goalsApi.deleteFunnelTier).toHaveBeenCalledWith('b1', 't-1'));
  fireEvent.change(screen.getByLabelText('New tier name'), { target: { value: 'Came back twice' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add tier' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Add tier' }));
  await waitFor(() => expect(goalsApi.saveFunnelTier).toHaveBeenLastCalledWith('b1', { tier: 'Came back twice', rule: { all: [{ field: 'visit_weeks', op: 'gte', value: 2 }] }, sort: 3 }));
  owner.unmount();

  render(<FunnelModelSettings businessId="b1" isOwner={false} />);
  await screen.findByText(/The workspace owner sets this\./);
  expect(screen.queryByLabelText('New tier name')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(text('[data-tier-row="Visited once"] [data-tier-typed]')).toBe('not typed');
  expect(ruleText({ all: [] })).toBe('every approached company');
});
