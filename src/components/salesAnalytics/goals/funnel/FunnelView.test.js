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
jest.mock('../compose/WriteEmail', () => ({ target: row }) => <div data-compose>{row.name}</div>);
jest.mock('../goalsApi', () => ({
  OPEN_PIPELINE_RECORD: 'prospector:open-pipeline-record',
  goalsApi: { meetingSources: jest.fn(() => Promise.resolve({ meetings: [], sources: [], source_words: {} })), accountFunnel: jest.fn(), funnelCheck: jest.fn(), funnelUndoCheck: jest.fn(), saveFunnelSettings: jest.fn(), saveFunnelTier: jest.fn(), deleteFunnelTier: jest.fn(), editCompanyFields: jest.fn(), headcountFill: jest.fn(), createTarget: jest.fn(), addToPipeline: jest.fn(), createWeekGoal: jest.fn(), campaignMeta: jest.fn(), saveCampaignThresholds: jest.fn() },
}));

const aud = (sum, known, unknown) => ({ sum, companies: known + unknown, known, unknown });
const part = (n, d) => ({ n, d });
const co = (name, over = {}) => ({
  key: `employer:${name}`, type: 'employer', id: `id-${name}`, name, folded: 0, kind: 'employer', vertical: null, constituency: 'Employer · unclassified', tier_likelihood_pct: null, first_touch: '2026-11-02', first_touch_kind: 'email', last_touch: '2026-11-10', touches: 3, cohort_month: '2026-11',
  partial_history: false, touch_by_id: true, people_emailed: 4, employees: 1000, employees_source: 'apollo', partner_reach: null, visited_after_touch: false, visit_days: 0, visit_weeks: 0, returned: false,
  inconsistent: false, inbound_before: false, last_visit: null, people_identified: 0, replied: false, replied_found: false, replied_any: false, meeting: false, meeting_found: false, meeting_sources: [],
  evidence: { visited: null, identified: null, replied: null, meeting: [] }, checks: {}, stage: 'contacted', client: false, verbal_yes: false, client_status: null, tier: null, ...over,
});
const stepRow = (key, label, n, of_prev, audience, reach) => ({ key, label, n, checked: 0, of_previous: of_prev, of_approached: part(n, 4), audience, partner_reach: reach });
const stepsOf = () => [
  stepRow('visited', 'Visited after we reached out', 2, part(2, 4), aud(183000, 2, 0), aud(0, 0, 0)),
  stepRow('returned', 'Came back (2+ weeks)', 1, part(1, 2), aud(182000, 1, 0), aud(0, 0, 0)),
  stepRow('identified', 'A person identified on the site', 1, part(0, 1), aud(1000, 1, 0), aud(0, 0, 0)),
  stepRow('replied', 'Replied', 0, part(0, 1), aud(0, 0, 0), aud(0, 0, 0)),
  stepRow('meeting', 'Meeting', 1, part(0, 0), aud(0, 0, 0), aud(5000, 1, 0)),
  stepRow('client', 'Client (signed)', 0, part(0, 1), aud(0, 0, 0), aud(0, 0, 0)),
];
const body = (over = {}) => ({
  today: '2026-11-30', cohort: 'all', cohorts: ['2026-10', '2026-11'], since: '2026-10-26', visits_since: '2026-10-20',
  rollup: {
    approached: 4, audience: aud(183000, 2, 1), partner_reach: aud(5000, 1, 0), people_emailed: 14, people_identified: 1, steps: stepsOf(),
    kinds: [{ kind: 'employer', label: 'Employer', approached: 2 }, { kind: 'partner', label: 'Partner', approached: 1 }, { kind: 'other', label: 'Other', approached: 1 }], verbal_yes: 0,
    constituencies: [
      { constituency: 'Brokers · consultants', approached: 1, audience: aud(0, 0, 0), partner_reach: aud(5000, 1, 0), people_emailed: 4, people_identified: 0, steps: stepsOf().map(s => ({ ...s, n: s.key === 'meeting' ? 1 : 0 })) },
      { constituency: 'Employer · unclassified', approached: 2, audience: aud(183000, 2, 0), partner_reach: aud(0, 0, 0), people_emailed: 8, people_identified: 1, steps: stepsOf() },
      { constituency: 'Other · no record', approached: 1, audience: aud(0, 0, 1), partner_reach: aud(0, 0, 0), people_emailed: 2, people_identified: 0, steps: stepsOf().map(s => ({ ...s, n: 0 })) },
    ],
    months: [{ month: '2026-10', approached: 1, audience: aud(182000, 1, 0), partner_reach: aud(0, 0, 0), steps: stepsOf() }, { month: '2026-11', approached: 3, audience: aud(1000, 1, 1), partner_reach: aud(5000, 1, 0), steps: stepsOf() }],
    returned_of_visited: part(1, 2), overlaps: { identified_returned: 0, meeting_visited: 0, replied_visited: 0 }, excluded: { meeting: 0, replied: 0 }, estimate: null, inbound_before: { companies: 1, also_after: 1, only_before: 0 },
    replied_any: 0, meeting_sources: { calendar: 0, logged: 1, stage: 0 }, gaps: {}, partial_history: { note: 'Touch history before Oct 26 is partial: only emails that were opened, clicked or answered were kept.', companies: 1 },
  },
  tiers: { rows: [], untiered: 4, model: null },
  suggested_tiers: [{ tier: 'Visited once', rule: { all: [{ field: 'visited_after_touch', op: 'is', value: true }] }, sort: 2, likelihood_pct: null, enabled: true }, { tier: 'Visited in 2+ weeks', rule: { all: [{ field: 'visit_weeks', op: 'gte', value: 2 }] }, sort: 3, likelihood_pct: null, enabled: true }],
  companies: [
    co('Hilton', { employees: 182000, first_touch: '2026-10-21', first_touch_kind: 'call', cohort_month: '2026-10', visited_after_touch: true, visit_days: 15, visit_weeks: 5, returned: true, inconsistent: true, inbound_before: true, evidence: { visited: { day: '2026-10-22' }, identified: null, replied: null, meeting: [] } }),
    co('Acme', { visited_after_touch: true, visit_days: 1, visit_weeks: 1, people_identified: 1 }),
    co('Zeta Corp', { key: 'name:zeta', type: 'name', id: null, kind: 'other', constituency: 'Other · no record', employees: null, employees_source: null, touch_by_id: false, stage: null }),
    co('Broker Co', { key: 'partner:b', type: 'partner', id: 'id-b', kind: 'partner', vertical: 'brokers_consultants', constituency: 'Brokers · consultants', employees: 40, partner_reach: 5000, meeting: true, meeting_found: true, meeting_sources: ['logged'], stage: null, evidence: { visited: null, identified: null, replied: null, meeting: [{ source: 'logged', day: '2026-11-10', line: 'A meeting touch logged by the team' }] } }),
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
  outside_clients: [], clients: { signed: 0, verbal_yes: 0, verbal_yes_outside: 0, signed_outside: 0, verbal_words: '' }, checkers: { u1: 'Jack' }, check_verdicts: {},
  model_settings: { range_rule: 'none', investor_estimate: false, investor_name_clients: false, rules: [{ id: 'none', label: 'No estimate' }, { id: 'quartiles', label: 'Quartiles of the known sizes' }, { id: 'apollo_bands', label: 'Apollo size bands' }] },
  gap_words: { audience_unknown: 'Audience unknown', touch_unknown: 'Touch unknown', visited_untouched: 'Visited, never touched', people_no_company: 'People without a company', inconsistent: 'Inconsistent visits' },
  step_words: { approached: 'Companies approached' }, rule_fields: { visited_after_touch: 'flag', visit_weeks: 'count', stage: 'stage' }, min_observed_base: 20,
  wording: { visitors_review: 'Distinct visitors under review', visitors_review_note: 'The stored visitor count is a running total.', visitors_pending: 'Distinct-visitor rules are off until the visitor counts are reconciled' },
  last_snapshot: null, ...over,
});
const tierRow = (over = {}) => ({ id: 't-1', tier: 'Visited once', rule: { all: [{ field: 'visited_after_touch', op: 'is', value: true }] }, sort: 2, note: null, enabled: true, pending: null, companies: 2, typed: { likelihood_pct: null, label: 'typed' }, observed: { clients: 0, base: 2, too_few: true, label: 'observed' }, model: null, ...over });
const view = (props = {}) => render(<FunnelView businessId="b1" canEdit isAdmin isOwner meId="u1" {...props} />);
const text = sel => document.querySelector(sel).textContent;

const META = (set = {}) => ({ filed: 3, thresholds: { live_days: 14, min_people: 50, quiet_days: 60, audience_pct: 50, ...set, set }, defaults: { live_days: 14, min_people: 50, quiet_days: 60, audience_pct: 50 }, ranges: { live_days: [1, 180], min_people: [1, 100000], quiet_days: [1, 730], audience_pct: [0, 100] } });
beforeEach(() => { mockNarrow = false; jest.clearAllMocks(); goalsApi.accountFunnel.mockResolvedValue(body()); goalsApi.campaignMeta.mockResolvedValue(META()); goalsApi.meetingSources.mockResolvedValue({ meetings: [], sources: [], source_words: {} }); });

test('the roll-up: employer audience with its unknown count, the partner reach on its own line, every step, the months, and no distinct-visitor number', async () => {
  view();
  await screen.findByText('4 companies approached · all accounts · as of Nov 30');
  expect(goalsApi.accountFunnel).toHaveBeenCalledWith('b1', 'all');
  expect(text('[data-funnel-tile="Employer audience"]')).toBe('183,000 known · the floorEmployer audience approachedemployees at 2 of 3 employers · 1 unknown');
  expect(document.querySelector('[data-funnel-estimate]')).toBeNull();
  expect(text('[data-funnel-partner-reach]')).toContain('Partner reach (channel) · a separate line, never added to the employer audience · 1 partner approached · bar scale 5,000');
  expect([...document.querySelectorAll('[data-partner-row]')].map(r => r.textContent)).toEqual(['Approached5,000 · over 1 partners', 'Meeting5,000 · 1 of 1 partner']);
  expect([...document.querySelectorAll('[data-funnel-steps] tr[data-step]')].map(r => r.dataset.step)).toEqual(['approached', 'visited', 'returned', 'identified', 'replied', 'meeting', 'client']);
  expect(document.querySelector('tr[data-step="approached"]').textContent).toBe('Approached4183,000 over 2 companies · ⚠ 1 of 3 unknown');
  expect(document.querySelector('tr[data-step="visited"]').textContent).toBe('Visited after we reached out2 of 4 50.0%183,000');
  expect(document.querySelector('[data-funnel-steps]').textContent).not.toMatch(/step before/);
  expect(within(document.querySelector('[data-funnel-missing]')).getByText('Distinct visitors under review')).toBeTruthy();
  expect([...document.querySelectorAll('[data-missing]')].map(c => c.textContent)).toEqual(['1 audience unknown', '1 touch unknown', '2 visited, never touched', '1 people without a company', '1 with partial history before Oct 26']);
  expect(text('[data-funnel-gaps-button]')).toBe('Gaps 4');
  expect(document.querySelectorAll('[data-funnel-months] tr[data-month]').length).toBe(2);
  expect(screen.getByText(/Touch history before Oct 26 is partial/)).toBeTruthy();
  // no distinct-visitor number, chip or rule exists on the page (A2)
  expect(document.body.textContent).not.toMatch(/distinct_visitors|\d\+ visitors/);
  expect(screen.queryByRole('button', { name: /visitors/ })).toBeNull();
  expect([...document.querySelectorAll('[data-funnel-by-constituency] tr[data-constituency]')].map(r => r.textContent)).toEqual(['Brokers · consultants15,000 reach000010', 'Employer · unclassified2183,000 employees211010', 'Other · no record10 employees · 1 unknown000000']);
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

test('opened from the plan: the Funnel lands on the plan year as a first-touch range, and says so when it is left', async () => {
  const onLeave = jest.fn();
  const { unmount } = view({ initialYear: 2027, onLeave });
  await waitFor(() => expect(goalsApi.accountFunnel).toHaveBeenCalledWith('b1', '2027-01-01_2027-12-31'));
  expect(goalsApi.accountFunnel).not.toHaveBeenCalledWith('b1', 'all');
  expect(screen.getByLabelText('First touch from')).toHaveValue('2027-01-01');
  expect(screen.getByLabelText('First touch to')).toHaveValue('2027-12-31');
  unmount();
  expect(onLeave).toHaveBeenCalledTimes(1);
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
  const chips = within(screen.getByRole('group', { name: 'Vertical' }));
  expect(chips.getAllByRole('button').map(b => b.textContent.replace(/\s*(\d+)$/, ' $1'))).toEqual(['All verticals 4', 'Brokers · consultants 1', 'Employer · unclassified 2', 'Other · no record 1']);
  expect(within(document.querySelector('[data-funnel-kinds]')).getAllByRole('button').map(b => b.textContent.replace(/\s*(\d+)$/, ' $1'))).toEqual(['Employer 2', 'Partner 1', 'Other 1']);
  fireEvent.click(chips.getByRole('button', { name: /^Brokers · consultants/ }));
  expect(text('[data-funnel-tile="Companies approached"]')).toMatch(/^1Companies approached/);
  expect(document.querySelector('[data-funnel-tile="Expected audience won"]')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Table view · Brokers · consultants' })).toBeTruthy();
  expect([...document.querySelectorAll('[data-funnel-accounts] [data-account]')].map(r => r.dataset.account)).toEqual(['Broker Co']);
  expect(text('[data-funnel-accounts-count]')).toBe('1 of 4 · Brokers · consultants');
  expect(text('[data-funnel-count]')).toMatch(/^4 companies approached/);
  fireEvent.click(chips.getByRole('button', { name: /^All verticals/ }));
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
  const kinds = within(document.querySelector('[data-funnel-gap-kinds]'));
  expect([...document.querySelectorAll('[data-gap-kind] > button[aria-expanded]')].map(b => b.getAttribute('aria-label'))).toEqual(['Audience unknown 1', 'Touch unknown 1', 'Visited, never touched 2', 'People without a company 1', 'Inconsistent visits 0']);
  expect([...document.querySelectorAll('[data-gap-affects]')].map(b => b.textContent)).toEqual(['Affects Employer audience · 183,000', 'Affects Companies approached · 4', 'Affects Companies approached · 4 (these are not in it yet)', 'Affects People emailed · 14', 'Affects Visited after we reached out · 2']);
  fireEvent.change(screen.getByLabelText('Employees at Beta Co'), { target: { value: '1200' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save headcount for Beta Co' }));
  await waitFor(() => expect(goalsApi.editCompanyFields).toHaveBeenCalledWith('b1', 'target', 't1', { employees: 1200 }));
  await screen.findByText('Beta Co: 1,200 saved.');
  fireEvent.click(screen.getByRole('button', { name: 'Fill all (free lookup)' }));
  await waitFor(() => expect(goalsApi.headcountFill).toHaveBeenCalledWith('b1', { max_lookups: 0 }));
  fireEvent.click(screen.getByRole('button', { name: 'Export Audience unknown as CSV' }));
  expect(exportWidgetCsv.mock.calls[0][0]).toBe('funnel_gap_audience_unknown');
  expect(screen.getByRole('button', { name: 'Export Inconsistent visits as CSV' }).disabled).toBe(true);
  fireEvent.click(kinds.getByRole('button', { name: /^Touch unknown/ }));
  expect(screen.getByText(/2 email rows land on no record\./)).toBeTruthy();
  fireEvent.click(kinds.getByRole('button', { name: /^Visited, never touched/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Add a to-do for Delta' }));
  await waitFor(() => expect(goalsApi.createWeekGoal).toHaveBeenCalledWith('b1', expect.objectContaining({ kind: 'todo', link_type: 'employer', link_id: 'o2', owner_user_id: 'u1' })));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add Gamma as a record' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Add Gamma as a record' }));
  await waitFor(() => expect(goalsApi.addToPipeline).toHaveBeenCalledWith('b1', { type: 'visitor', id: 'v6' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Draft an email to Delta, uses a Claude call' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Draft an email to Delta, uses a Claude call' }));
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
  expect(ACCOUNT_CSV.map(c => c.label)).toEqual(expect.arrayContaining(['Kind', 'Vertical', 'Client (signed)', 'Verbal yes', 'Tier likelihood % (typed)', 'Expected audience (model, typed tiers)']));
  expect(ACCOUNT_CSV.find(c => c.label.startsWith('Expected audience')).value({ tier_likelihood_pct: 10, employees: 182000, type: 'employer' })).toBe(18200);
  fireEvent.click(screen.getByRole('button', { name: 'Export roll-up CSV' }));
  expect(exportWidgetCsv.mock.calls[1][1][0]).toEqual(expect.objectContaining({ row: 'Companies approached', n: 4 }));
  fireEvent.click(screen.getByRole('button', { name: 'Copy for Claude' }));
  await screen.findByText(/^Copied for Claude ✓/);
  const copied = writeText.mock.calls[0][0];
  expect(copied).toContain('Employer audience: 183,000 employees over 2 employers (1 with unknown headcount left out)');
  expect(copied).toContain('Partner reach (channel, kept apart): 5,000');
  expect(copied).toContain('No tiers typed yet; no likelihood is shown.');
  expect(copied).toContain('- Hilton · Employer · Employer · unclassified · audience 182,000');
  expect(copied).toContain('- Brokers · consultants: approached 1 · 5,000 reach');
  expect(copied).not.toMatch(/@/);
  expect(copyText(body())).toBe(copied);
});

test('the flow: three nested nodes with both numbers, what did not go further in grey words, the unknown block, the partner flow apart; a node opens its companies', async () => {
  view();
  await screen.findByText(/4 companies approached/);
  const flow = document.querySelector('[data-funnel-flow]');
  expect([...flow.querySelectorAll('[data-flow-node]')].map(n => n.dataset.flowNode)).toEqual(['approached', 'visited', 'returned', 'p-approached', 'p-visited', 'p-returned']);
  expect(flow.querySelector('[data-flow-node="visited"] title').textContent).toBe('Visited after we reached out: 2 of 4 companies · 183,000 employees');
  expect(flow.textContent).toContain('2not on the site yet');
  expect(flow.textContent).toContain('1visited in one week only');
  expect(flow.querySelector('[data-flow-unknown]').textContent).toBe('1 company, size not knownnot in the 183,000 · not to scale');
  expect(flow.textContent).toContain('a separate flow · never added to the audience above');
  expect(flow.querySelectorAll('path').length).toBeGreaterThanOrEqual(3);
  fireEvent.click(flow.querySelector('[data-flow-node="visited"]'));
  const drill = document.querySelector('[data-funnel-drill="visited"]');
  expect(within(drill).getByRole('heading').textContent).toBe('Visited after we reached out · the 2 companies');
  expect([...drill.querySelectorAll('[data-drill-row]')].map(r => r.dataset.drillRow)).toEqual(['Hilton', 'Acme']);
  expect(drill.querySelector('[data-drill-row="Hilton"]').textContent).toContain('Oct 22');
});

test('audit: a tile opens why each company counts; Looks right and Not a meeting write one check each; a "not" verdict lists the company as not counted with Undo; a Viewer gets no button', async () => {
  goalsApi.funnelCheck.mockResolvedValue({}); goalsApi.funnelUndoCheck.mockResolvedValue({});
  view();
  await screen.findByText(/4 companies approached/);
  const tile = document.querySelector('[data-also="meeting"]');
  expect(tile.textContent).toBe('Meeting1 of 4 · 25.0%partner reach 5,000See the 1 ▸');
  fireEvent.click(tile);
  const drill = () => document.querySelector('[data-funnel-drill="meeting"]');
  expect(text('[data-drill-checked]')).toBe('0 of 1 checked');
  expect(drill().querySelector('[data-drill-row="Broker Co"]').textContent).toContain('LoggedNov 10A meeting touch logged by the team5,000');
  expect(drill().textContent).toContain('By source: calendar 0 · logged 1 · stage 0.');
  fireEvent.click(screen.getByRole('button', { name: 'Broker Co looks right' }));
  await waitFor(() => expect(goalsApi.funnelCheck).toHaveBeenCalledWith('b1', { type: 'partner', id: 'id-b', step: 'meeting', verdict: 'looks_right' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Not a meeting: Broker Co' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Not a meeting: Broker Co' }));
  await waitFor(() => expect(goalsApi.funnelCheck).toHaveBeenLastCalledWith('b1', { type: 'partner', id: 'id-b', step: 'meeting', verdict: 'not_meeting' }));
  fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
  expect(exportWidgetCsv.mock.calls[0][0]).toBe('funnel_meeting');

  // the next read: marked not a meeting by Jack - out of the count, still listed, Undo offered
  const marked = body();
  marked.companies[3] = { ...marked.companies[3], meeting: false, checks: { meeting: { id: 'ev-1', verdict: 'not_meeting', by: 'u1', at: '2026-11-30T20:00:00Z' } } };
  marked.rollup.steps[4] = { ...marked.rollup.steps[4], n: 0 }; marked.rollup.excluded.meeting = 1;
  marked.companies[0] = { ...marked.companies[0], checks: { visited: { id: 'ev-2', verdict: 'looks_right', by: 'u1', at: '2026-11-30T20:00:00Z' } } };
  goalsApi.accountFunnel.mockResolvedValue(marked);
  document.body.innerHTML = '';
  const v = view();
  await screen.findByText(/4 companies approached/);
  fireEvent.click(document.querySelector('[data-flow-node="visited"]'));
  expect(document.querySelector('[data-drill-row="Hilton"] [data-check="looks_right"]').textContent).toBe('✓ Checked · Jack, Nov 30 Undo');
  expect(text('[data-drill-checked]')).toBe('1 of 2 checked');
  v.unmount();
  goalsApi.accountFunnel.mockResolvedValue({ ...marked, rollup: { ...marked.rollup, steps: marked.rollup.steps.map(s => (s.key === 'meeting' ? { ...s, n: 1 } : s)) } });
  view();
  await screen.findByText(/4 companies approached/);
  fireEvent.click(document.querySelector('[data-also="meeting"]'));
  expect(document.querySelector('[data-drill-row="Broker Co"] [data-check="not_meeting"]').textContent).toBe('Not a meeting · Jack, Nov 30 Undo');
  expect(drill().textContent).toContain('1 company is marked “Not a meeting” and not counted.');
  fireEvent.click(screen.getByRole('button', { name: 'Undo "Not a meeting" on Broker Co' }));
  await waitFor(() => expect(goalsApi.funnelUndoCheck).toHaveBeenCalledWith('b1', 'ev-1'));
  document.body.innerHTML = '';
  view({ canEdit: false, isAdmin: false, isOwner: false });
  await screen.findByText(/4 companies approached/);
  fireEvent.click(document.querySelector('[data-also="meeting"]'));
  expect(within(drill()).queryByRole('button', { name: /looks right|Not a meeting|Undo/ })).toBeNull();
  expect(drill().querySelector('[data-check="not_meeting"]').textContent).toBe('Not a meeting · Jack, Nov 30');
});

test('the client and the estimate: a client outside the funnel sits beside the count, red only when its employee count is missing and typed in the row; the toggle adds it, labelled; the estimate is amber beside the floor only when a rule is picked', async () => {
  goalsApi.editCompanyFields.mockResolvedValue({});
  const est = { rule: 'quartiles', label: 'estimate · quartiles of the known sizes', floor: 183000, low: 184000, high: 365000, unknown: 1, known: 2, each: { low: 1000, high: 182000 }, words: 'Each of the 1 employers of unknown size is given the lower to the upper quartile of the 2 known sizes.' };
  goalsApi.accountFunnel.mockResolvedValue(body({ outside_clients: [{ id: 'c9', name: 'Referral Co', status: 'Signed', eligible_lives: 420, launch_date: '2026-12-15', referred_by: 'Broker Co', owner: 'Jack', employees: null, signed: true }], rollup: { ...body().rollup, estimate: est } }));
  view();
  await screen.findByText(/4 companies approached/);
  expect(text('[data-funnel-estimate]')).toBe('184,000 to 365,000 likely, with the 1 unknown · estimate · quartiles of the known sizes');
  expect(text('[data-funnel-tile="Employer audience"]')).toMatch(/^183,000 known · the floor/);
  expect(text('[data-flow-unknown]')).toContain('estimate · quartiles of the known sizes: 184,000 to 365,000 with them · never added to the 183,000');
  const tile = document.querySelector('[data-also="client"]');
  expect(tile.textContent).toBe('Client (signed)0 of 4 · 0.0%+ 1 signed client outside this funnelSee the clients ▸');
  expect(text('[data-missing="client"]')).toBe('1 client with no employee count');
  expect(text('[data-funnel-gaps-button]')).toBe('Gaps 5');
  fireEvent.click(tile);
  const card = document.querySelector('[data-funnel-clients]');
  expect(within(card).getByRole('heading').textContent).toBe('Client · 0 signed in this funnel · 1 tracked, outside it');
  expect(text('[data-client-missing-chip]')).toBe('1 client with no employee count');
  expect(card.querySelector('[data-client-row="Referral Co"]').textContent).toContain('Referral CoSigned420Dec 15Broker CoJack● Missing');
  fireEvent.change(screen.getByLabelText('Employees at Referral Co'), { target: { value: '900' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save employees for Referral Co' }));
  await waitFor(() => expect(goalsApi.editCompanyFields).toHaveBeenCalledWith('b1', 'employer', 'c9', { employees: 900 }));
  fireEvent.click(screen.getByRole('switch'));
  expect(document.querySelector('[data-also="client"]').textContent).toContain('1 of 4');
  expect(text('[data-also-outside]')).toBe('includes 1 signed client won outside outreach');
});

test('390: the steps, months, accounts and gaps are cards, not tables', async () => {
  mockNarrow = true;
  view();
  await screen.findByText(/4 companies approached/);
  expect(document.querySelector('[data-funnel-view] table')).toBeNull();
  expect(document.querySelectorAll('[data-funnel-steps] li[data-step]').length).toBe(6);
  expect(document.querySelector('[data-funnel-flow]')).toBeNull();
  expect(document.querySelectorAll('[data-funnel-also] [data-also]').length).toBe(4);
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
  expect(text('[data-funnel-model-empty]')).toContain('Visited in 2+ weeks — active weeks ≥ 2');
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
  expect(text('[data-funnel-model-settings-read]')).toBe('Rule: No estimate · estimate in the investor version: off · clients named in the investor version: off');
  expect(ruleText({ all: [] })).toBe('every approached company');
  document.body.innerHTML = '';
  goalsApi.saveFunnelSettings.mockResolvedValue({});
  render(<FunnelModelSettings businessId="b1" isOwner />);
  fireEvent.change(await screen.findByLabelText('Audience estimate rule'), { target: { value: 'quartiles' } });
  await waitFor(() => expect(goalsApi.saveFunnelSettings).toHaveBeenCalledWith('b1', { range_rule: 'quartiles' }));
  await waitFor(() => expect(screen.getByLabelText('Name clients in the investor version').disabled).toBe(false));
  fireEvent.click(screen.getByLabelText('Name clients in the investor version'));
  await waitFor(() => expect(goalsApi.saveFunnelSettings).toHaveBeenLastCalledWith('b1', { investor_name_clients: true }));
});

test('ruling 2: the Client tile counts signed clients; a verbal yes is the labelled line beside it, never added, and a client that is not signed gets no "include" toggle', async () => {
  goalsApi.accountFunnel.mockResolvedValue(body({
    outside_clients: [{ id: 'c9', name: 'Referral Co', status: 'Verbal yes', eligible_lives: null, launch_date: null, referred_by: null, owner: 'Jack', employees: 300, signed: false }],
    clients: { signed: 0, verbal_yes: 1, verbal_yes_outside: 1, signed_outside: 0, verbal_words: '+ 1 verbal yes' },
  }));
  view();
  await waitFor(() => expect(document.querySelector('[data-also="client"]')).toBeTruthy());
  const tile = document.querySelector('[data-also="client"]');
  expect(tile.textContent).toBe('Client (signed)0 of 4 · 0.0%+ 1 verbal yesSee the clients ▸');
  expect(tile.querySelector('[data-also-verbal]').textContent).toBe('+ 1 verbal yes');
  expect(tile.querySelector('[data-also-outside]')).toBeNull();
  expect(screen.queryByLabelText('Include clients won outside outreach')).toBeNull();
  fireEvent.click(tile);
  expect(within(document.querySelector('[data-funnel-clients]')).getByRole('heading').textContent).toBe('Client · 0 signed in this funnel · 1 verbal yes · 1 tracked, outside it');
});

test('ruling 3: kind is a second chip row that narrows the accounts beside the vertical chips', async () => {
  goalsApi.accountFunnel.mockResolvedValue(body());
  view();
  await waitFor(() => expect(document.querySelector('[data-funnel-kinds]')).toBeTruthy());
  const names = () => [...document.querySelectorAll('[data-funnel-accounts] [data-account]')].map(r => r.dataset.account);
  const all = names();
  fireEvent.click(within(document.querySelector('[data-funnel-kinds]')).getByRole('button', { name: /^Partner/ }));
  expect(names()).toEqual(['Broker Co']);
  fireEvent.click(within(document.querySelector('[data-funnel-kinds]')).getByRole('button', { name: /^Partner/ }));
  expect(names()).toEqual(all);
});

test('campaign-tracking K5: Settings › Funnel model lists the four campaign thresholds - the owner types one inside its range and saves it, empty is the default; everyone else reads', async () => {
  goalsApi.saveCampaignThresholds.mockResolvedValue({});
  const { unmount } = render(<FunnelModelSettings businessId="b1" isOwner />);
  await waitFor(() => expect(document.querySelector('[data-campaign-thresholds]')).toBeTruthy());
  const cells = key => [...document.querySelector(`[data-threshold-row="${key}"]`).children].map(c => c.textContent);
  expect([cells('live_days').slice(0, 2), cells('min_people').slice(0, 2), cells('quiet_days').slice(0, 2), cells('audience_pct').slice(0, 2)]).toEqual([['Live window', '14 days'], ['Smallest base for a rate', '50 people'], ['Quiet after', '60 days'], ['Audience percentile', '50th percentile']]);
  const live = screen.getByLabelText('Live window, 1 to 180');
  expect([live.value, live.placeholder, screen.getByRole('button', { name: 'Save Live window' }).disabled]).toEqual(['', 'default 14', true]);
  fireEvent.change(live, { target: { value: '400' } });
  expect(screen.getByRole('button', { name: 'Save Live window' }).disabled).toBe(true);
  expect(cells('live_days')[3]).toContain('A whole number from 1 to 180.');
  goalsApi.campaignMeta.mockResolvedValue(META({ live_days: 30 }));
  fireEvent.change(live, { target: { value: '30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Live window' }));
  await waitFor(() => expect(goalsApi.saveCampaignThresholds).toHaveBeenCalledWith('b1', { live_days: 30 }));
  await screen.findByText('Saved. The campaign rules read it from now on.');
  expect([cells('live_days')[1], screen.getByLabelText('Live window, 1 to 180').value]).toEqual(['30 days', '30']);
  fireEvent.change(screen.getByLabelText('Live window, 1 to 180'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Live window' }));
  await waitFor(() => expect(goalsApi.saveCampaignThresholds).toHaveBeenLastCalledWith('b1', { live_days: null }));
  unmount();
  render(<FunnelModelSettings businessId="b1" isOwner={false} />);
  await waitFor(() => expect(document.querySelector('[data-campaign-thresholds]')).toBeTruthy());
  expect(screen.queryByLabelText('Live window, 1 to 180')).toBeNull();
  expect([cells('live_days')[2], cells('min_people')[2]]).toEqual(['the owner', 'the default']);
});

test('Stage 2b.3 Settings › Funnel model: the verdict thresholds with their unit, the attribution and visitor rows, and the five R6 bonuses - no default, "not set" until typed, a decimal where the rule takes one', async () => {
  const full = (set = {}, bonuses = {}) => ({ filed: 3, bonus_range: [-100, 100],
    thresholds: { live_days: 14, min_people: 50, quiet_days: 60, audience_pct: 50, verdict_min_contacts: 100, verdict_replies_per_100: 1, verdict_stop_contacts: 300, visitor_window_days: 7, visitor_untouched_days: 2, attribution_days: 30, ...set, set, bonuses: { proven: null, untested: null, too_little: null, keep_testing: null, not_working: null, ...bonuses } },
    defaults: { live_days: 14, min_people: 50, quiet_days: 60, audience_pct: 50, verdict_min_contacts: 100, verdict_replies_per_100: 1, verdict_stop_contacts: 300, visitor_window_days: 7, visitor_untouched_days: 2, attribution_days: 30 },
    ranges: { live_days: [1, 180], min_people: [1, 100000], quiet_days: [1, 730], audience_pct: [0, 100], verdict_min_contacts: [1, 100000], verdict_replies_per_100: [0.01, 100], verdict_stop_contacts: [1, 100000], visitor_window_days: [1, 90], visitor_untouched_days: [1, 90], attribution_days: [1, 365] } });
  goalsApi.campaignMeta.mockResolvedValue(full());
  render(<FunnelModelSettings businessId="b1" isOwner />);
  await waitFor(() => expect(document.querySelector('[data-campaign-thresholds]')).toBeTruthy());
  const cells = key => [...document.querySelector(`[data-threshold-row="${key}"]`).children].map(c => c.textContent);
  expect(['verdict_min_contacts', 'verdict_replies_per_100', 'verdict_stop_contacts', 'attribution_days', 'visitor_window_days', 'visitor_untouched_days', 'bonus_proven'].map(k => cells(k).slice(0, 2))).toEqual([
    ['Verdict · too small under', '100 contacts'], ['Verdict · scale at', '1 replies per 100 contacts'], ['Verdict · stop from', '300 contacts'], ['Attribution window', '30 days'], ['Visitor window', '7 days'], ['Untouched after a visit', '2 days'], ['R6 bonus · proven', 'not set']]);
  expect(document.querySelector('[data-bonuses-state]').textContent).toMatch(/^R6 bonuses not set/);
  const rate = screen.getByLabelText('Verdict · scale at, 0.01 to 100');
  fireEvent.change(rate, { target: { value: '2.5' } });
  expect(screen.getByRole('button', { name: 'Save Verdict · scale at' }).disabled).toBe(false);
  const bonus = screen.getByLabelText('R6 bonus · not working, -100 to 100');
  expect(bonus.placeholder).toBe('no default');
  fireEvent.change(bonus, { target: { value: '-10' } });
  goalsApi.campaignMeta.mockResolvedValue(full({}, { proven: 25, untested: 15, too_little: 10, keep_testing: 5, not_working: -10 }));
  fireEvent.click(screen.getByRole('button', { name: 'Save R6 bonus · not working' }));
  await waitFor(() => expect(goalsApi.saveCampaignThresholds).toHaveBeenCalledWith('b1', { bonus_not_working: -10 }));
  await waitFor(() => expect(document.querySelector('[data-bonuses-state]').textContent).toMatch(/^All five R6 bonuses are typed/));
  expect(cells('bonus_not_working')[1]).toBe('-10 points');
});

test('Stage 2b.3 the Gaps card’s two rule lines: cohort text and NAICS sectors no vertical rule reads, as the route counts them', async () => {
  const b = body();
  goalsApi.accountFunnel.mockResolvedValue({ ...b, gaps: { ...b.gaps, rules: [{ key: 'cohort', n: 14, text: 'cohort text with no vertical rule · 14' }, { key: 'naics', n: 3, text: 'NAICS sector with no rule · 3' }] } });
  view();
  fireEvent.click(await screen.findByRole('button', { name: /^Gaps/ }));
  await waitFor(() => expect(document.querySelector('[data-funnel-gap-rules]')).toBeTruthy());
  expect([...document.querySelectorAll('[data-gap-rule]')].map(x => x.textContent)).toEqual(['cohort text with no vertical rule · 14', 'NAICS sector with no rule · 3']);
});
