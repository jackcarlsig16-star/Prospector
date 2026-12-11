import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import PlanView from './PlanView';
import { NO_ANSWER, UNSAVED, SAVE_WAIT_MS } from './PlanEdit';
import PlanSettings from './PlanSettings';
import PlanPulse from './PlanPulse';
import VerticalFact from '../VerticalFact';
import { RowMenu } from '../today/TodayParts';
import { goalsApi } from '../goalsApi';
import { exportWidgetCsv } from '../../exportCsv';
import { bullet, periodWord, defaultOpen, visibleRows, pathOf, PLAN_CSV, csvRows } from './planText';

// company-plan-v1 Stage 2 - the Plan tab over a fixture of GET goals/plan: the tree with its statuses, the bullet bar
// and the gaps; a Viewer / a member / the owner; the detail band with the compact funnel; the owners x verticals card
// with Assign -> "+ Goal for <vertical>"; the edit panel (no input for a to-date, a fixed measure, the split, +1
// confirmed, archive with Undo); the drill-down to Today; the 2026 remainder; 390 = cards; Home's pulse; the company
// window's Vertical select; Today's "Counts toward"; Settings › Plan. Invented lines; every number is a fixture.
let mockNarrow = false;
jest.mock('../../../../utils/useMediaQuery', () => () => mockNarrow);
jest.mock('../../exportCsv', () => ({ exportWidgetCsv: jest.fn() }));
jest.mock('../goalsApi', () => ({
  OPEN_ADMIN: 'prospector:open-admin',
  goalsApi: { plan: jest.fn(), planPulse: jest.fn(), planGoalEvents: jest.fn(), planGoalTodos: jest.fn(), createPlanGoal: jest.fn(), updatePlanGoal: jest.fn(), archivePlanGoal: jest.fn(), restorePlanGoal: jest.fn(), splitPlanGoal: jest.fn(),
    confirmPlanGoal: jest.fn(), donePlanGoal: jest.fn(), savePlanSettings: jest.fn(), accountFunnel: jest.fn(), weekly: jest.fn(), setVertical: jest.fn(), undoFlow: jest.fn(), planCampaigns: jest.fn(), planRecommendation: jest.fn() },
}));

const JACK = { id: 'u-jack', name: 'Jack' }, CY = { id: 'u-cy', name: 'Cyrus' };
const WORD = { ahead: 'Ahead', on_pace: 'On pace', behind: 'Behind', done: 'Done', not_started: 'Not started', no_target: 'No target yet', no_pace: 'Not paced' };
const line = (id, over = {}) => {
  const r = { id, parent_id: null, depth: 0, level: 'company', year: 2027, name: id, vision: false, vertical: null, vertical_word: null, owner: JACK, period_start: '2027-01-01', period_end: '2027-12-31', current: true, split: null, how: [], obstacle: null, notes: 0, last_change: null,
    updated_at: '2027-01-04T00:00:00Z', measure: { kind: 'funnel', key: 'approached', unit: 'count', tag: 'Funnel · approached', paced: true }, target: 100, target_note: null, to_date: 18, to_date_source: 'Read from the Funnel', beside: '', expected: 24, on_pace_for: 75,
    status: 'behind', allocations: [], gaps: [], can_edit: true, ...over };
  return { ...r, status_word: WORD[r.status] };
};
const GOALS = [
  line('Approach employers', { how: ['today_verbs', 'scout'], obstacle: 'List quality', notes: 2, last_change: { at: '2027-01-12T18:00:00Z', by: 'Jack', kind: 'target', note: 'two pilots slipped' }, allocations: [{ level: 'company', sum: 30, of: 100, state: 'unallocated', diff: 70, line: 'children add to 30 of 100 · unallocated 70' }] }),
  line('Hotels', { parent_id: 'Approach employers', depth: 1, vertical: 'hospitality', vertical_word: 'Hospitality', owner: CY, target: 30, to_date: 9, expected: 7, on_pace_for: 37, status: 'ahead', can_edit: false }),
  line('Q1', { parent_id: 'Approach employers', depth: 1, level: 'quarter', period_end: '2027-03-31', target: 25, to_date: 18, expected: 12, status: 'ahead' }),
  line('January', { parent_id: 'Q1', depth: 2, level: 'month', period_end: '2027-01-31', current: false, target: 9, to_date: 11, expected: 9, on_pace_for: 11, status: 'done' }),
  line('February', { parent_id: 'Q1', depth: 2, level: 'month', period_start: '2027-02-01', period_end: '2027-02-28', target: 8, to_date: 7, expected: 3, status: 'on_pace' }),
  line('Week of Feb 1', { parent_id: 'February', depth: 3, level: 'week', period_start: '2027-02-01', period_end: '2027-02-07', current: false, target: null, target_note: 'Funnel measures have monthly targets; the Scorecard carries the weekly activity.', to_date: 4, expected: null, on_pace_for: null, status: 'no_pace' }),
  line('Week of Feb 8', { parent_id: 'February', depth: 3, level: 'week', period_start: '2027-02-08', period_end: '2027-02-14', target: null, target_note: 'Funnel measures have monthly targets; the Scorecard carries the weekly activity.', to_date: 3, expected: null, on_pace_for: null, status: 'no_pace' }),
  line('March', { parent_id: 'Q1', depth: 2, level: 'month', period_start: '2027-03-01', period_end: '2027-03-31', current: false, target: 8, to_date: 0, expected: null, on_pace_for: null, status: 'not_started' }),
  line('Q3', { parent_id: 'Approach employers', depth: 1, level: 'quarter', period_start: '2027-07-01', period_end: '2027-09-30', current: false, target: null, to_date: 0, expected: null, on_pace_for: null, status: 'no_target', gaps: ['no_target'] }),
  line('Decks sent', { measure: { kind: 'outcome_confirm', key: 'confirm', unit: 'count', tag: 'Outcome', paced: true }, to_date_source: 'Counted from its confirmations', owner: null, target: null, to_date: 2, expected: null, on_pace_for: null, status: 'no_target', gaps: ['no_target', 'no_owner'] }),
];
const vrow = (vertical, word, over = {}) => ({ vertical, word, owner: null, lines: 0, approached: 0, audience: 0, returned: 0, meeting: 0, client: 0, status: null, status_word: null, ...over });
const body = (over = {}) => ({
  year: 2027, today: '2027-02-11', week_of_year: 6, tolerance: { pct: 10, set: false, max: 50, label: 'tolerance' },
  vision: { id: 'v1', text: 'Every hourly worker can own a home', can_edit: true, updated_at: '2027-01-02T00:00:00Z' }, goals: GOALS,
  verticals: { unowned: 6, of: 7, rows: [vrow(null, 'Go-to-market overall', { owner: JACK, lines: 2, approached: 18, audience: 4200, meeting: 2, client: 1, status: 'behind', status_word: 'Behind' }), vrow('hospitality', 'Hospitality', { owner: CY, lines: 1, approached: 9, audience: 4000, meeting: 1, status: 'ahead', status_word: 'Ahead' }),
    vrow('real_estate', 'Real estate', { approached: 1, audience: 100 }), vrow('wealth_banks_credit_unions', 'Wealth · banks · credit unions'), vrow('government', 'Government'), vrow('brokers_consultants', 'Brokers · consultants'), vrow('peo_platforms', 'PEO · platforms'), vrow('membership', 'Membership')] },
  members: [{ user_id: 'u-jack', name: 'Jack', role: 'owner' }, { user_id: 'u-cy', name: 'Cyrus', role: 'member' }],
  measures: [{ group: 'Outcome', items: [{ kind: 'outcome_confirm', key: 'confirm', label: 'A count you confirm' }, { kind: 'outcome_date', key: 'by_date', label: 'Yes / no by a date' }] }, { group: 'Funnel', items: [{ kind: 'funnel', key: 'approached', label: 'Companies approached' }, { kind: 'funnel', key: 'client', label: 'Clients signed' }] }, { group: 'Scorecard', items: [{ kind: 'scorecard', key: 'delivered', label: 'Delivered', unit: 'count' }] }],
  how_features: [{ id: 'today_verbs', label: 'Today verbs' }, { id: 'visitor_auto_add', label: 'Visitor auto-add' }, { id: 'scout', label: 'Scout' }],
  vertical_words: { hospitality: 'Hospitality', real_estate: 'Real estate', wealth_banks_credit_unions: 'Wealth · banks · credit unions', government: 'Government', brokers_consultants: 'Brokers · consultants', peo_platforms: 'PEO · platforms', membership: 'Membership' },
  can: { add_goal: true, set_tolerance: true, set_vertical: true },
  wording: { to_date: "Every 'to date' is read from the Scorecard or the Funnel, never typed.", week_funnel: 'Funnel measures have monthly targets; the Scorecard carries the weekly activity.', not_forecast: 'It is not a forecast.' }, ...over,
});
const step = (key, n) => ({ key, n });
const funnel = () => ({ rollup: { approached: 18, audience: { sum: 4200, unknown: 1 }, steps: [step('visited', 6), step('returned', 2), step('identified', 1), step('replied', 1), step('meeting', 2), step('client', 1)] }, clients: { verbal_words: '+ 1 verbal yes' } });
const lookup = id => ({ color: id === 'u-jack' ? '#6F8CF0' : '#C97626' });
const onNav = jest.fn(), onOpenFunnel = jest.fn();
const view = (props = {}) => render(<PlanView businessId="b1" canEdit isOwner meId="u-jack" lookup={lookup} onNav={onNav} onOpenFunnel={onOpenFunnel} {...props} />);
const plain = s => s.replace(/[▲▼●○]/g, '');
const text = sel => { const t = document.querySelector(sel)?.textContent; return t == null ? t : plain(t); };
const rowOf = name => document.querySelector(`[data-plan-row="${name}"]`);
const names = () => [...document.querySelectorAll('[data-plan-row]')].map(r => r.dataset.planRow);

beforeEach(() => {
  mockNarrow = false; jest.clearAllMocks(); window.localStorage.clear();
  goalsApi.plan.mockResolvedValue(body()); goalsApi.accountFunnel.mockResolvedValue(funnel()); goalsApi.planGoalEvents.mockResolvedValue([]); goalsApi.weekly.mockResolvedValue({ metrics: [] });
  goalsApi.planCampaigns.mockResolvedValue({ by_goal: {} });
});

test('the words and sums: a bar is the to-date on the goal’s scale with the pace tick; the period words; the default open state; the path; the CSV', () => {
  expect([bullet(GOALS[0]), bullet(GOALS[3]), bullet(GOALS[8]), bullet({ ...GOALS[0], to_date: 0, expected: 0 })]).toEqual([{ fill: 18, mark: 24 }, { fill: 100, mark: 82 }, null, { fill: 0, mark: 0 }]);
  expect(GOALS.slice(0, 7).map(periodWord)).toEqual(['2027', '2027', 'Jan–Mar', 'Jan', 'Feb', 'Feb 1–7', 'Feb 8–14']);
  expect(periodWord({ level: 'week', period_start: '2027-03-29', period_end: '2027-04-04' })).toBe('Mar 29–Apr 4');
  expect([...defaultOpen(GOALS)]).toEqual(['Approach employers', 'Q1', 'February']);
  expect(visibleRows(GOALS, new Set(['Approach employers'])).map(r => r.id)).toEqual(['Approach employers', 'Hotels', 'Q1', 'Q3', 'Decks sent']);
  expect(pathOf(GOALS, GOALS[6]).map(r => r.id)).toEqual(['Approach employers', 'Q1', 'February', 'Week of Feb 8']);
  const csv = csvRows(GOALS);
  expect(PLAN_CSV.map(c => c.label)).toEqual(['Goal', 'Level', 'Under', 'Measured by', 'Vertical', 'Owner', 'Period start', 'Period end', 'To date', 'Goal value', 'On pace for', 'Status', 'Gaps']);
  expect(PLAN_CSV.map(c => c.value(csv[9]))).toEqual(['Decks sent', 'company', '', 'Outcome', '', '', '2027-01-01', '2027-12-31', 2, '', '', 'No target yet', 'No target yet · No owner']);
  expect(PLAN_CSV.find(c => c.label === 'Under').value(csv[3])).toBe('Q1');
});

test('the tree (P1-P12): the vision, the date line, company goals on their quarters with the current quarter and month open, a status word on every row, gaps as dashed pills, the week row tinted with Open Today', async () => {
  view();
  await screen.findByText('Every hourly worker can own a home');
  expect(text('[data-plan-asof]')).toBe("Thu, Feb 11, 2027 · week 6 of 52 · Every 'to date' is read from the Scorecard or the Funnel, never typed. On pace = within 10% of the pace line (tolerance).");
  expect(names()).toEqual(['Approach employers', 'Hotels', 'Q1', 'January', 'February', 'Week of Feb 1', 'Week of Feb 8', 'March', 'Q3', 'Decks sent']);
  expect([...document.querySelectorAll('[data-plan-row]')].map(r => plain(r.querySelector('[data-plan-status], [data-plan-gap="no_target"]').textContent))).toEqual(['Behind', 'Ahead', 'Ahead', 'Done', 'On pace', 'Not paced', 'Not paced', 'Not started', 'No target yet', 'No target yet']);
  const top = rowOf('Approach employers');
  expect(top.textContent).toBe('▾Approach employersFunnel · approachedJack202718100▼Behind⋯');
  expect(top.querySelector('[data-plan-status]').dataset.planStatus).toBe('behind');
  expect([top.querySelector('[data-plan-bar]').dataset.planBar, top.querySelector('[data-plan-mark]').dataset.planMark]).toEqual(['18', '24']);
  expect(rowOf('Hotels').textContent).toContain('HotelsHospitalityCyrus');
  expect(rowOf('Q3').querySelector('[data-plan-bar]').dataset.planBar).toBe('empty');
  expect(rowOf('Decks sent').querySelector('[data-plan-gap="no_owner"]').textContent).toBe('No owner');
  const week = rowOf('Week of Feb 8');
  expect([week.dataset.current, week.textContent]).toEqual(['', 'Week of Feb 8This weekOpen Today ▸JackFeb 8–143—○Not paced⋯']);
  expect(week.querySelector('[data-plan-goal] span').title).toMatch(/^Funnel measures have monthly targets/);
  expect(rowOf('Week of Feb 1').dataset.current).toBeUndefined();
  expect(document.querySelectorAll('input[aria-label*="to date" i]').length).toBe(0);
  // a caret closes and opens, and the page remembers it
  fireEvent.click(within(rowOf('Q1')).getByRole('button', { name: 'Hide what is under Q1' }));
  expect(names()).toEqual(['Approach employers', 'Hotels', 'Q1', 'Q3', 'Decks sent']);
  expect(JSON.parse(window.localStorage.getItem('prospector_plan_open'))['b1:2027']).not.toContain('Q1');
  // the year select and the CSV
  expect(within(screen.getByLabelText('Year')).getAllByRole('option').map(o => o.textContent)).toEqual(['2027', '2028']);
  fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
  expect([exportWidgetCsv.mock.calls[0][0], exportWidgetCsv.mock.calls[0][1].length]).toEqual(['plan_2027', 10]);
  expect(text('[data-plan-legend]')).toContain('a gap: no target or no owner');
});

test('P13-P16: an open company goal shows its band - the compact funnel for the plan year (signed clients, the verbal yes beside), the feature chips that open their feature, the obstacle, the last change and the children-add-to line', async () => {
  view();
  const band = await waitFor(() => { const b = document.querySelector('[data-plan-band="Approach employers"]'); expect(b.querySelector('[data-plan-funnel]')).toBeTruthy(); return b; });
  expect(goalsApi.accountFunnel).toHaveBeenCalledWith('b1', '2027', null);
  expect([...band.querySelectorAll('[data-plan-funnel-step]')].map(s => s.textContent)).toEqual(['Approached18', 'Visited6', 'Came back2', 'Identified1', 'Replied1', 'Meeting2', 'Client1+ 1 verbal yes', 'Audience4,2001 unknown']);
  expect(band.textContent).toContain('The funnel under this goal · companies first approached in 2027');
  expect([...band.querySelectorAll('[data-plan-feature]')].map(c => [c.tagName, c.textContent])).toEqual([['BUTTON', 'Today verbs'], ['SPAN', 'Scout']]);
  fireEvent.click(within(band).getByRole('button', { name: 'Today verbs' }));
  expect(onNav).toHaveBeenLastCalledWith('actions', null);
  fireEvent.click(within(band).getByRole('button', { name: 'Open the Funnel ▸' }));
  expect(onOpenFunnel).toHaveBeenLastCalledWith(2027);
  expect(text('[data-plan-obstacle]')).toBe('List quality');
  expect(band.textContent).toContain('Jack changed the target · Jan 12 · “two pilots slipped” · 2 notes');
  expect(text('[data-plan-allocation="company"]')).toBe('Verticals: children add to 30 of 100 · unallocated 70');
  expect(document.querySelector('[data-plan-band="Hotels"]')).toBeNull();
  expect(document.querySelector('[data-plan-band="Decks sent"]')).toBeNull();
});

test('P17-P23 + C-7: the owners x verticals card keeps actuals with no owner; Assign picks a member and opens "+ Goal for <vertical>" with the owner set; Invite opens Admin', async () => {
  goalsApi.createPlanGoal.mockResolvedValue({});
  view();
  const card = await waitFor(() => { const c = document.querySelector('[data-plan-owners]'); expect(c).toBeTruthy(); return c; });
  expect(within(card).getByText('6 of 7 verticals have no owner')).toBeTruthy();
  expect([...card.querySelectorAll('tbody tr')].map(r => plain(r.textContent))).toEqual([
    'Go-to-market overallJackall lines roll up here184,20021Behind', 'HospitalityCyrus1 line94,00010Ahead', 'Real estateNo ownerAssignInvite0 lines110000No goal lines',
    'Wealth · banks · credit unionsNo ownerAssignInvite0 lines0000No goal lines', 'GovernmentNo ownerAssignInvite0 lines0000No goal lines', 'Brokers · consultantsNo ownerAssignInvite0 lines0000No goal lines',
    'PEO · platformsNo ownerAssignInvite0 lines0000No goal lines', 'MembershipNo ownerAssignInvite0 lines0000No goal lines']);
  const opened = jest.fn(); window.addEventListener('prospector:open-admin', opened);
  fireEvent.click(card.querySelector('[data-plan-invite="government"]'));
  expect(opened).toHaveBeenCalledTimes(1);
  fireEvent.click(card.querySelector('[data-plan-assign="real_estate"]'));
  fireEvent.change(screen.getByLabelText('Owner for Real estate'), { target: { value: 'u-cy' } });
  const panel = await screen.findByRole('complementary', { name: 'Goal for Real estate' });
  expect([within(panel).getByLabelText('Name · your words').value, within(panel).getByLabelText('Owner').value, within(panel).getByLabelText('Under').value, text('[data-plan-measure]')]).toEqual(['Real estate', 'u-cy', 'Approach employers', 'Funnel · approached']);
  fireEvent.change(within(panel).getByLabelText('Target'), { target: { value: '20' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.createPlanGoal).toHaveBeenCalledWith('b1', { parent_id: 'Approach employers', level: 'company', vertical: 'real_estate', name: 'Real estate', owner_user_id: 'u-cy', target: 20, how: [], obstacle: null, note: null }));
  await screen.findByText('Goal added · “Real estate”');
  // a Viewer and a member get no Assign
  view({ isOwner: false });
  await waitFor(() => expect(document.querySelectorAll('[data-plan-owners]').length).toBe(2));
  expect(document.querySelectorAll('[data-plan-owners]')[1].querySelector('[data-plan-assign]')).toBeNull();
});

test('P24-P30: the edit panel - the measure and period are shown, not offered; to date is printed with its source and has no input; a typed split adds up; save, then split; archive with Undo; + Goal picks a measure', async () => {
  goalsApi.updatePlanGoal.mockResolvedValue({}); goalsApi.splitPlanGoal.mockResolvedValue({}); goalsApi.archivePlanGoal.mockResolvedValue({ lines: 3 }); goalsApi.restorePlanGoal.mockResolvedValue({}); goalsApi.createPlanGoal.mockResolvedValue({});
  goalsApi.planGoalEvents.mockResolvedValue([{ id: 'e2', kind: 'target', before: { target: 20 }, after: { target: 25 }, note: 'two pilots slipped', by: 'Jack', at: '2027-01-12T18:00:00Z', undone_at: null }, { id: 'e1', kind: 'create', before: {}, after: {}, note: null, by: 'Jack', at: '2027-01-04T18:00:00Z', undone_at: null }]);
  view();
  await screen.findByText('Every hourly worker can own a home');
  fireEvent.click(within(rowOf('Q1')).getByRole('button', { name: 'More for Q1' }));
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Edit', 'Drill down to Today']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  const panel = await screen.findByRole('complementary', { name: 'Edit goal' });
  expect(panel.textContent).toContain('Q1 · under “Approach employers”');
  expect([text('[data-plan-measure]'), text('[data-plan-period]'), text('[data-plan-edit-todate]')]).toEqual(['Funnel · approached', 'Q1 2027 · Jan 1 to Mar 31', '18Read from the Funnel · not editable here']);
  expect(document.querySelector('[data-plan-edit-todate] input')).toBeNull();
  await waitFor(() => expect([...document.querySelectorAll('[data-plan-notes] li')].map(l => l.textContent)).toEqual(['Jan 12 · Jack · target 20 → 25 · “two pilots slipped”', 'Jan 4 · Jack · created']));
  fireEvent.click(within(within(panel).getByRole('group', { name: 'Split across months' })).getByRole('button', { name: 'Typed' }));
  [10, 8, 9].forEach((v, i) => fireEvent.change(within(panel).getByLabelText(`month ${i + 1} target`), { target: { value: String(v) } }));
  expect(text('[data-plan-split-sum]')).toBe('adds up to 27 of 25');
  fireEvent.change(within(panel).getByLabelText('Target'), { target: { value: '27' } });
  fireEvent.change(within(panel).getByLabelText('Obstacle · one line'), { target: { value: 'Two GMs changed' } });
  expect(panel.textContent).toContain('15 / 140');
  fireEvent.change(within(panel).getByLabelText('Attach a feature'), { target: { value: 'visitor_auto_add' } });
  fireEvent.change(within(panel).getByPlaceholderText('Add a note with this change'), { target: { value: 'Raised after review' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.updatePlanGoal).toHaveBeenCalledWith('b1', 'Q1', { name: 'Q1', target: 27, owner_user_id: 'u-jack', how: ['visitor_auto_add'], obstacle: 'Two GMs changed', note: 'Raised after review', expect_updated_at: '2027-01-04T00:00:00Z' }));
  await waitFor(() => expect(goalsApi.splitPlanGoal).toHaveBeenCalledWith('b1', 'Q1', { mode: 'typed', values: [10, 8, 9] }));
  await screen.findByText('Saved');
  expect(screen.queryByRole('complementary')).toBeNull();
  // a month: weeks are always even, and a funnel measure says its weeks have no goal
  fireEvent.click(within(rowOf('February')).getByRole('button', { name: 'More for February' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  const month = await screen.findByRole('complementary', { name: 'Edit goal' });
  expect(within(within(month).getByRole('group', { name: 'Split across weeks' })).getAllByRole('button').map(b => b.textContent)).toEqual(['Evenly']);
  expect(month.textContent).toContain('Funnel measures have monthly targets; the Scorecard carries the weekly activity.');
  fireEvent.click(within(month).getByRole('button', { name: 'Archive goal' }));
  await screen.findByText('Archived with the 2 lines under it');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(goalsApi.restorePlanGoal).toHaveBeenCalledWith('b1', 'February'));
  // a week of a funnel measure takes no target; a count you confirm takes +1 with a note
  fireEvent.click(within(rowOf('Week of Feb 8')).getByRole('button', { name: 'More for Week of Feb 8' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  const week = await screen.findByRole('complementary', { name: 'Edit goal' });
  expect(within(week).queryByLabelText('Target')).toBeNull();
  fireEvent.click(within(week).getByRole('button', { name: 'Cancel' }));
  goalsApi.confirmPlanGoal.mockResolvedValue({});
  fireEvent.click(within(rowOf('Decks sent')).getByRole('button', { name: 'More for Decks sent' }));
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Edit', 'Drill down to Today', '+ A vertical’s line under it']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  const decks = await screen.findByRole('complementary', { name: 'Edit goal' });
  fireEvent.change(within(decks).getByLabelText('A note with this confirmation'), { target: { value: 'Marsh, Feb 11' } });
  fireEvent.click(within(decks).getByRole('button', { name: '+1 confirmed' }));
  await waitFor(() => expect(goalsApi.confirmPlanGoal).toHaveBeenCalledWith('b1', 'Decks sent', 'Marsh, Feb 11'));
  await screen.findByText('+1 confirmed');
  // + Goal: a name, a measure from the three groups, nothing prefilled
  fireEvent.click(screen.getByRole('button', { name: '+ Goal' }));
  const add = await screen.findByRole('complementary', { name: 'Add a goal' });
  expect([...within(add).getByLabelText('Measured by').querySelectorAll('optgroup')].map(g => [g.label, g.children.length])).toEqual([['Outcome', 2], ['Funnel', 2], ['Scorecard', 1]]);
  expect([within(add).getByLabelText('Name · your words').value, within(add).getByLabelText('Target').value, within(add).getByRole('button', { name: 'Save' }).disabled]).toEqual(['', '', true]);
  fireEvent.change(within(add).getByLabelText('Name · your words'), { target: { value: 'Clients signed' } });
  fireEvent.change(within(add).getByLabelText('Measured by'), { target: { value: 'funnel|client' } });
  fireEvent.click(within(add).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.createPlanGoal).toHaveBeenCalledWith('b1', { year: 2027, name: 'Clients signed', measure_kind: 'funnel', measure_key: 'client', owner_user_id: null, target: null, how: [], obstacle: null, note: null }));
});

test('P30: a Viewer sees no pencil, no ⋯ and no + Goal; a member gets Edit only on the lines they may edit and cannot change an owner', async () => {
  goalsApi.plan.mockResolvedValue(body({ can: { add_goal: false, set_tolerance: false, set_vertical: false }, goals: GOALS.map(g => ({ ...g, can_edit: false })) }));
  const { unmount } = view({ isOwner: false, canEdit: false });
  await screen.findByText('Every hourly worker can own a home');
  expect([document.querySelectorAll('[data-plan-more]').length, screen.queryByRole('button', { name: '+ Goal' }), screen.queryByRole('button', { name: 'Edit the vision sentence' })]).toEqual([0, null, null]);
  expect(screen.getByRole('button', { name: 'Open Today ▸' })).toBeTruthy();
  unmount();
  goalsApi.plan.mockResolvedValue(body({ can: { add_goal: false, set_tolerance: false, set_vertical: true }, goals: GOALS.map(g => ({ ...g, can_edit: g.id === 'Hotels' })) }));
  view({ isOwner: false, meId: 'u-cy' });
  await screen.findByText('Every hourly worker can own a home');
  fireEvent.click(within(rowOf('Q1')).getByRole('button', { name: 'More for Q1' }));
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Drill down to Today']);
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(within(rowOf('Hotels')).getByRole('button', { name: 'More for Hotels' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  const panel = await screen.findByRole('complementary', { name: 'Edit goal' });
  expect([within(panel).getByLabelText('Owner').disabled, within(panel).getByLabelText('Owner').value]).toEqual([true, 'u-cy']);
  goalsApi.updatePlanGoal.mockResolvedValue({});
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.updatePlanGoal.mock.calls[0][2]).not.toHaveProperty('owner_user_id'));
});

test('P31-P34: Open Today drills the week down - the breadcrumb, the line in this week’s terms, five weekdays with today outlined, and the to-dos that move the line with their reason', async () => {
  goalsApi.planGoalTodos.mockResolvedValue({ goal_id: 'Week of Feb 8', n: 2, linked: 1,
    days: [{ day: '2027-02-08', today: false, value: 1 }, { day: '2027-02-09', today: false, value: 0 }, { day: '2027-02-10', today: false, value: 2 }, { day: '2027-02-11', today: true, value: 0 }, { day: '2027-02-12', today: false, value: null }],
    todos: [{ key: 'todo:1', id: '1', text: 'Confirm the Thursday demo', verb: 'prep_call', company: { type: 'employer', id: 'o1', name: 'Hotel A' }, counts: 'linked', why: 'Linked to this goal' }, { key: 'todo:2', id: '2', text: 'Follow up after the intro', verb: 'draft_email', company: { type: 'employer', id: 'o2', name: 'Realty C' }, counts: 'rule', why: 'By rule: a Draft email to-do' }] });
  view();
  fireEvent.click(await screen.findByRole('button', { name: 'Open Today ▸' }));
  const drill = await waitFor(() => { const d = document.querySelector('[data-plan-drill="Week of Feb 8"]'); expect(d.querySelector('[data-plan-days]')).toBeTruthy(); return d; });
  expect(goalsApi.planGoalTodos).toHaveBeenCalledWith('b1', 'Week of Feb 8');
  expect(text('[data-plan-crumbs]')).toBe('2027›Q1›February›Week of Feb 8›Today');
  expect(within(drill).getByRole('heading').textContent).toBe('Approach employers · this week’s line');
  expect([...drill.querySelectorAll('[data-plan-drill-stat]')].map(s => s.textContent)).toEqual(['3to date', '—on pace for', '—this week’s goal']);
  expect(drill.textContent).toContain('This week the line is carried by the Funnel’s “approached” count. Funnel measures have monthly targets');
  expect([...drill.querySelectorAll('[data-plan-day]')].map(d => d.textContent)).toEqual(['Mon1', 'Tue0', 'Wed2', 'Thu · today0', 'Fri—']);
  expect(text('[data-plan-todos-n]')).toBe('2');
  expect([...drill.querySelectorAll('[data-plan-todo]')].map(t => [t.dataset.planTodo, t.textContent])).toEqual([['linked', 'Confirm the Thursday demoHotel APrep callLinked to this goal'], ['rule', 'Follow up after the introRealty CDraft emailBy rule: a Draft email to-do']]);
  fireEvent.click(within(drill).getByRole('button', { name: 'Open Today ▸' }));
  expect(onNav).toHaveBeenLastCalledWith('actions', null);
  fireEvent.click(within(drill).getByRole('button', { name: 'February' }));
  expect(document.querySelector('[data-plan-drill]')).toBeNull();
});

test('Q9: with no line this year the page opens on the next one and the current year reads as its remainder - this week’s Scorecard goals, read-only, with Open Today', async () => {
  const empty = body({ year: 2026, today: '2026-11-30', week_of_year: 49, goals: [], vision: null, verticals: { ...body().verticals, unowned: 7 } });
  goalsApi.plan.mockImplementation(async (b, y) => (y === 2027 ? body({ today: '2026-11-30', week_of_year: 49, goals: GOALS.map(g => ({ ...g, status: 'not_started', status_word: 'Not started', current: false })) }) : empty));
  goalsApi.weekly.mockResolvedValue({ metrics: [{ key: 'delivered', name: 'Delivered', unit: 'count', this_week: { to_date: 120, goal: 400, pace: 280 } }, { key: 'replies', name: 'Replies', unit: 'count', this_week: { to_date: 3, goal: null, pace: 7 } }, { key: 'deliverability', name: 'Deliverability', unit: 'rate', this_week: { to_date: 0.971, goal: 0.95, pace: null } }] });
  view();
  await screen.findByText('Every hourly worker can own a home');
  expect(goalsApi.plan.mock.calls.map(c => c[1])).toEqual([null, 2027]);
  expect([document.querySelector('[data-plan-view]').dataset.planView, document.querySelectorAll('[data-plan-status="not_started"]').length >= 3, document.querySelectorAll('[data-plan-tree] [data-plan-status]:not([data-plan-status="not_started"])').length]).toEqual(['2027', true, 0]);
  expect(within(screen.getByLabelText('Year')).getAllByRole('option').map(o => o.textContent)).toEqual(['2026 (remainder)', '2027']);
  fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2026' } });
  await waitFor(() => expect(document.querySelector('[data-plan-remainder]')).toBeTruthy());
  await waitFor(() => expect([...document.querySelectorAll('[data-plan-remainder-row]')].map(r => r.textContent)).toEqual(['Delivered Scorecard · this week120400on pace for ~280', 'Deliverability Scorecard · this week97.1%95.0%']));
  expect([text('[data-plan-empty]'), !!document.querySelector('[data-plan-owners]'), document.querySelector('[data-plan-remainder] input'), document.querySelector('[data-plan-legend]')]).toEqual(['No goal lines for 2026 yet. Add the first with + Goal: name it, pick what it is measured by, and type its target. Nothing is filled in for you.', true, null, null]);
  fireEvent.click(within(document.querySelector('[data-plan-remainder]')).getByRole('button', { name: 'Open Today ▸' }));
  expect(onNav).toHaveBeenLastCalledWith('actions', null);
});

test('an empty year says so and seeds nothing; the owner writes the vision sentence; an error from the route is said', async () => {
  goalsApi.plan.mockResolvedValue(body({ goals: [], vision: null }));
  goalsApi.createPlanGoal.mockResolvedValue({});
  const { unmount } = view();
  await waitFor(() => expect(text('[data-plan-empty]')).toBe('No goal lines for 2027 yet. Add the first with + Goal: name it, pick what it is measured by, and type its target. Nothing is filled in for you.'));
  expect(text('[data-plan-vision]')).toBe('No sentence written yet.');
  fireEvent.click(screen.getByRole('button', { name: 'Write the vision sentence' }));
  fireEvent.change(screen.getByLabelText('The 2027 vision sentence'), { target: { value: 'Where we are going' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.createPlanGoal).toHaveBeenCalledWith('b1', { year: 2027, name: 'Where we are going' }));
  expect(screen.getByRole('button', { name: 'Export CSV' }).disabled).toBe(true);
  unmount();
  goalsApi.plan.mockRejectedValue(new Error('The plan could not be read'));
  view();
  await screen.findByText('The plan could not be read');
  expect(document.querySelector('[data-plan-view]')).toBeNull();
});

test('390 (P40-P41): a card per company goal with its three numbers, the children as 44 px rows that indent, the week tinted, the owners as a list with the no-owner chip', async () => {
  mockNarrow = true;
  view();
  await screen.findByText('Every hourly worker can own a home');
  expect(document.querySelector('[data-plan-tree]')).toBeNull();
  const cards = [...document.querySelectorAll('[data-plan-card]')];
  expect(cards.map(c => c.dataset.planCard)).toEqual(['Approach employers', 'Decks sent']);
  expect(cards[1].querySelectorAll('[data-plan-row]').length).toBe(0);
  expect(plain(cards[0].textContent)).toContain('Approach employersBehind⋯JackFunnel · approached18 to dateon pace for ~75goal 100');
  expect([...cards[0].querySelectorAll('[data-plan-row]')].map(r => plain(r.textContent).replace(/[▸▾⋯]/g, ''))).toEqual(['Hospitality9 of 30Ahead', 'Q1 · Jan–Mar18 of 25Ahead', 'January11 of 9Done', 'February7 of 8On pace', 'Week of Feb 14 of —Not paced', 'Week of Feb 8 · this week3 of —Not paced', 'March0 of 8Not started', 'Q3 · Jul–Sep0 of —No target yet']);
  expect([...cards[0].querySelectorAll('[data-plan-row]')].every(r => r.style.minHeight === '44px')).toBe(true);
  fireEvent.click(within(cards[0]).getByRole('button', { name: 'Hide quarters ▴' }));
  expect(cards[0].querySelectorAll('[data-plan-row]').length).toBe(0);
  const owners = document.querySelector('[data-plan-owners]');
  expect(within(owners).getByText('6 of 7 no owner')).toBeTruthy();
  expect([...owners.querySelectorAll('li')].map(l => l.textContent).slice(0, 2)).toEqual(['HospitalityCyrus', 'Real estateNo ownerAssignInvite']);
  expect(owners.querySelector('table')).toBeNull();
});

test('C7 / P35: Home’s plan pulse is the current week’s row of the first company goal with the same status pill - and nothing when there is no goal', async () => {
  goalsApi.planPulse.mockResolvedValue({ goal: { id: 'g1', name: 'Emails delivered' }, year: 2027, today: '2027-02-11', row: line('Week of Feb 8', { level: 'week', period_start: '2027-02-08', period_end: '2027-02-14', measure: { kind: 'scorecard', key: 'delivered', unit: 'count', tag: 'Scorecard · delivered', paced: true }, target: 100, to_date: 55, expected: 57, on_pace_for: 96, status: 'on_pace' }) });
  const onOpenPlan = jest.fn();
  const { unmount } = render(<PlanPulse businessId="b1" onOpenPlan={onOpenPlan} />);
  await waitFor(() => expect(text('[data-home-plan]')).toBe('2027 plan · this week · Feb 8–14Emails deliveredScorecard · delivered55 of 100on pace for ~96On paceOpen the Plan ▸'));
  expect(document.querySelector('[data-home-plan] [data-plan-status]').dataset.planStatus).toBe('on_pace');
  fireEvent.click(screen.getByRole('button', { name: 'Open the Plan ▸' }));
  expect(onOpenPlan).toHaveBeenCalled();
  unmount();
  goalsApi.planPulse.mockResolvedValue(null);
  render(<PlanPulse businessId="b1" onOpenPlan={onOpenPlan} />);
  await waitFor(() => expect(goalsApi.planPulse).toHaveBeenCalledTimes(2));
  expect(document.querySelector('[data-home-plan]')).toBeNull();
});

test('Q3: the company window’s Vertical - the derived value and what it came from, a pick writes the override with Undo, empty gives it back; a Viewer reads', async () => {
  goalsApi.setVertical.mockResolvedValue({ event: { id: 'ev1' } }); goalsApi.undoFlow.mockResolvedValue({});
  const onChanged = jest.fn(), onToast = jest.fn();
  const row = { type: 'employer', id: 'o1', name: 'Hotel A' };
  const derived = { typed: null, derived: 'hospitality', derived_via: 'cohort', via: 'cohort', value: 'hospitality', word: 'Hospitality', kind: 'employer' };
  const { rerender } = render(<VerticalFact businessId="b1" row={row} vertical={derived} canEdit onChanged={onChanged} onToast={onToast} />);
  expect(text('[data-vertical-fact]')).toContain('derived · Hospitality · from its cohort text');
  expect([...screen.getByLabelText('Vertical').options].map(o => o.textContent)).toEqual(['Hospitality (derived)', 'Hospitality', 'Real estate', 'Wealth · banks · credit unions', 'Government', 'Brokers · consultants', 'PEO · platforms', 'Membership', 'Fitness', 'Retail', 'Healthcare', 'Financial services', 'Tech', 'Manufacturing', 'General', 'Education', 'Rental rewards']);
  fireEvent.change(screen.getByLabelText('Vertical'), { target: { value: 'real_estate' } });
  await waitFor(() => expect(goalsApi.setVertical).toHaveBeenCalledWith('b1', { type: 'employer', id: 'o1', vertical: 'real_estate', expect: null }));
  await waitFor(() => expect(onToast).toHaveBeenCalledWith(expect.objectContaining({ text: 'Hotel A: vertical Real estate', undo: expect.any(Function) })));
  await onToast.mock.calls[0][0].undo();
  expect(goalsApi.undoFlow).toHaveBeenCalledWith('b1', 'ev1');
  rerender(<VerticalFact businessId="b1" row={row} vertical={{ ...derived, typed: 'real_estate', via: 'typed', value: 'real_estate', word: 'Real estate' }} canEdit onChanged={onChanged} onToast={onToast} />);
  expect(text('[data-vertical-fact]')).toContain('typed · the derivation says Hospitality · from its cohort text');
  fireEvent.change(screen.getByLabelText('Vertical'), { target: { value: '' } });
  await waitFor(() => expect(goalsApi.setVertical).toHaveBeenLastCalledWith('b1', { type: 'employer', id: 'o1', vertical: null, expect: 'real_estate' }));
  rerender(<VerticalFact businessId="b1" row={row} vertical={{ typed: null, derived: null, derived_via: null, via: null, value: null, word: 'Employer · unclassified', kind: 'employer' }} canEdit={false} onChanged={onChanged} onToast={onToast} />);
  expect(text('[data-vertical-fact]')).toBe('VerticalEmployer · unclassifiedderived · nothing stored says');
  expect(document.querySelector('[data-vertical-fact] select')).toBeNull();
});

test('Q6 / C-5: Today’s ⋯ menu offers "Counts toward" only when the plan has lines, and a pick goes to Scout’s plan_count verb with the goal', () => {
  const anchor = document.createElement('button'); document.body.appendChild(anchor);
  const onPick = jest.fn(), todo = { key: 'todo:1', kind: 'todo', id: '1', text: 'Send the deck', owner: 'Jack', owner_user_id: 'u-jack', due: null, company: null };
  const menu = lines => render(<RowMenu row={todo} anchor={anchor} today="2027-02-11" members={[]} lines={lines} onPick={onPick} onClose={jest.fn()} />);
  const { unmount } = menu([]);
  expect(screen.queryByRole('menuitem', { name: /Counts toward/ })).toBeNull();
  unmount();
  menu([{ id: 'g1', year: 2027, name: 'Approach employers', vertical_word: null }, { id: 'g2', year: 2027, name: 'Hotels', vertical_word: 'Hospitality' }]);
  fireEvent.click(screen.getByRole('menuitem', { name: /Counts toward/ }));
  expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Approach employers2027', 'Hotels · Hospitality2027']);
  fireEvent.click(screen.getByRole('menuitem', { name: /Hotels/ }));
  expect(onPick).toHaveBeenCalledWith({ verb: 'plan_count', args: { goal_id: 'g2' }, say: {} });
});

test('Q4: Settings › Plan - the owner sets the tolerance (empty = the default); everyone else reads it', async () => {
  goalsApi.savePlanSettings.mockResolvedValue({ pct: 20, set: true });
  const { unmount } = render(<PlanSettings businessId="b1" isOwner />);
  await waitFor(() => expect(text('[data-plan-tolerance]')).toBe('10%'));
  expect(document.querySelector('[data-plan-settings]').textContent).toContain('(the default)');
  fireEvent.change(screen.getByLabelText('Tolerance, 0 to 50'), { target: { value: '70' } });
  expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Tolerance, 0 to 50'), { target: { value: '20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.savePlanSettings).toHaveBeenCalledWith('b1', { tolerance_pct: 20 }));
  await waitFor(() => expect(text('[data-plan-tolerance]')).toBe('20%'));
  unmount();
  render(<PlanSettings businessId="b1" isOwner={false} />);
  await waitFor(() => expect(document.querySelector('[data-plan-settings]').textContent).toContain('The workspace owner sets this.'));
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

// company-plan-v1 follow-up (Nov 30 live findings)
const openAdd = async () => { fireEvent.click(screen.getByRole('button', { name: '+ Goal' })); return screen.findByRole('complementary', { name: 'Add a goal' }); };
const fill = (panel, { name = 'Meetings with target accounts', measure = 'funnel|client', target = '31' } = {}) => {
  if (name) fireEvent.change(within(panel).getByLabelText('Name · your words'), { target: { value: name } });
  if (measure) fireEvent.change(within(panel).getByLabelText('Measured by'), { target: { value: measure } });
  if (target) fireEvent.change(within(panel).getByLabelText('Target'), { target: { value: target } });
};

test('F-1 a click on Save is never silent: a Save that cannot go says what it needs; a save in flight reads Saving…; no answer is said; a refusal is said; a click behind the panel keeps what was typed; the done line names the goal', async () => {
  view();
  await screen.findByText('Every hourly worker can own a home');
  let panel = await openAdd();
  const missing = () => document.querySelector('[data-plan-missing]')?.textContent;
  expect(missing()).toBe('To save, this needs a name.');
  fill(panel, { measure: null, target: null });
  expect([missing(), within(panel).getByRole('button', { name: 'Save' }).disabled, within(panel).getByRole('button', { name: 'Save' }).title]).toEqual(['To save, this needs what it is measured by.', true, 'To save, this needs what it is measured by.']);
  fill(panel, { name: null, target: '31 or so' });
  expect(missing()).toBe('To save, this needs a target that is a number, zero or more.');
  fill(panel, { name: null, measure: null });
  expect([missing(), within(panel).getByRole('button', { name: 'Save' }).disabled]).toEqual([undefined, false]);
  // a click behind the panel (or Esc) does not throw the typed fields away
  fireEvent.click(screen.getByTestId('side-panel-backdrop'));
  expect([screen.getByRole('alert').textContent, within(panel).getByLabelText('Name · your words').value]).toEqual([UNSAVED, 'Meetings with target accounts']);
  // the request never answers: Saving…, then it says so and Save works again
  jest.useFakeTimers();
  try {
    goalsApi.createPlanGoal.mockReturnValue(new Promise(() => {}));
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect([within(panel).getByRole('button', { name: 'Saving…' }).disabled, screen.queryByRole('alert')]).toEqual([true, null]);
    await act(async () => { jest.advanceTimersByTime(SAVE_WAIT_MS); });
    expect([screen.getByRole('alert').textContent, within(panel).getByRole('button', { name: 'Save' }).disabled]).toEqual([NO_ANSWER, false]);
  } finally { jest.useRealTimers(); }
  // a refusal from the route is said in the panel, and nothing is called done
  goalsApi.createPlanGoal.mockRejectedValue(new Error('The server did not confirm this save. Reload the page and check before saving again.'));
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/did not confirm this save/));
  expect(document.querySelector('[data-plan-said]')).toBeNull();
  // saved: the done line names the goal and what the server did with it
  goalsApi.createPlanGoal.mockResolvedValue({ goal: { id: 'g9' }, attached_under: null, attached_lines: [{ id: 'a' }, { id: 'b' }] });
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(text('[data-plan-said]')).toBe('Goal added · “Meetings with target accounts” · 2 vertical lines now under it'));
  expect(screen.queryByRole('complementary')).toBeNull();
  // the next panel clears the last done line; an untouched panel closes on a click behind it; Cancel always discards
  panel = await openAdd();
  expect(document.querySelector('[data-plan-said]')).toBeNull();
  fireEvent.click(screen.getByTestId('side-panel-backdrop'));
  expect(screen.queryByRole('complementary')).toBeNull();
  panel = await openAdd();
  fill(panel);
  fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('complementary')).toBeNull();
});

test('F-3 + Goal offers "Split across quarters": evenly needs a target, typed takes four boxes, and the split goes with the one create call', async () => {
  goalsApi.createPlanGoal.mockResolvedValue({ goal: { id: 'g9' }, split: { mode: 'even' } });
  view();
  await screen.findByText('Every hourly worker can own a home');
  let panel = await openAdd();
  expect(within(panel).queryByRole('group', { name: 'Split across quarters' })).toBeNull();
  fill(panel, { target: null });
  const group = () => within(panel).getByRole('group', { name: 'Split across quarters' });
  expect(within(group()).getAllByRole('button').map(b => b.textContent)).toEqual(['Evenly', 'Typed']);
  fireEvent.click(within(group()).getByRole('button', { name: 'Evenly' }));
  expect([document.querySelector('[data-plan-missing]').textContent, text('[data-plan-split-even]')]).toEqual(['To save, this needs a target to split evenly.', 'Splits this line’s target evenly when you save.']);
  fill(panel, { name: null, measure: null });
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.createPlanGoal).toHaveBeenCalledWith('b1', { year: 2027, name: 'Meetings with target accounts', measure_kind: 'funnel', measure_key: 'client', owner_user_id: null, target: 31, how: [], obstacle: null, note: null, split: { mode: 'even' } }));
  await waitFor(() => expect(text('[data-plan-said]')).toBe('Goal added · “Meetings with target accounts” · split across quarters'));
  // typed: four boxes, a gap allowed; a split the server could not make is said beside the saved line
  goalsApi.createPlanGoal.mockResolvedValue({ goal: { id: 'g10' }, split: null, split_error: 'boom' });
  panel = await openAdd();
  fill(panel);
  fireEvent.click(within(group()).getByRole('button', { name: 'Typed' }));
  [8, 8, '', 7].forEach((v, i) => fireEvent.change(within(panel).getByLabelText(`quarter ${i + 1} target`), { target: { value: String(v) } }));
  expect(text('[data-plan-split-sum]')).toBe('adds up to 23 of 31');
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.createPlanGoal).toHaveBeenLastCalledWith('b1', expect.objectContaining({ target: 31, split: { mode: 'typed', values: [8, 8, null, 7] } })));
  await waitFor(() => expect(text('[data-plan-said]')).toBe('Goal added · “Meetings with target accounts” · the split was NOT saved: boom'));
  // a yes / no line has nothing to split
  panel = await openAdd();
  fill(panel, { measure: 'outcome_date|by_date', target: null });
  expect(within(panel).queryByRole('group', { name: 'Split across quarters' })).toBeNull();
});

test('F-2 a vertical’s line and its company goal: "Under" offers company-wide goals only; the done line says where the server put the line; the owner moves a line out from the edit panel, a member cannot', async () => {
  const lines = [...GOALS.map(r => (r.id === 'Hotels' ? { ...r, can_edit: true } : r)), line('Realty', { vertical: 'real_estate', vertical_word: 'Real estate', measure: { kind: 'funnel', key: 'client', unit: 'count', tag: 'Funnel · clients', paced: true } })];
  goalsApi.plan.mockResolvedValue(body({ goals: lines }));
  goalsApi.createPlanGoal.mockResolvedValue({ goal: { id: 'g9' }, attached_under: { id: 'Approach employers', name: 'Approach employers' }, attached_lines: [] });
  goalsApi.updatePlanGoal.mockResolvedValue({ goal: {} });
  view();
  await screen.findByText('Every hourly worker can own a home');
  // a top-level vertical line is not a place to put another vertical's line
  fireEvent.click(within(rowOf('Realty')).getByRole('button', { name: 'More for Realty' }));
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Edit', 'Drill down to Today']);
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(document.querySelector('[data-plan-assign="government"]'));
  fireEvent.change(screen.getByLabelText('Owner for Government'), { target: { value: 'u-cy' } });
  const add = await screen.findByRole('complementary', { name: 'Goal for Government' });
  expect([...within(add).getByLabelText('Under').options].map(o => o.textContent)).toEqual(['Approach employers', 'Decks sent', 'Its own line']);
  fireEvent.change(within(add).getByLabelText('Under'), { target: { value: '' } });
  fireEvent.change(within(add).getByLabelText('Measured by'), { target: { value: 'funnel|approached' } });
  fireEvent.click(within(add).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.createPlanGoal).toHaveBeenCalledWith('b1', expect.objectContaining({ year: 2027, vertical: 'government', measure_key: 'approached' })));
  await waitFor(() => expect(text('[data-plan-said]')).toBe('Goal added · “Government” · under “Approach employers” (same measure)'));
  // the edit panel of a vertical's line: its place can change (the owner), to a goal with its measure or to its own line
  fireEvent.click(within(rowOf('Hotels')).getByRole('button', { name: 'More for Hotels' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  const edit = await screen.findByRole('complementary', { name: 'Edit goal' });
  expect([within(edit).getByLabelText('Under').value, [...within(edit).getByLabelText('Under').options].map(o => o.textContent)]).toEqual(['Approach employers', ['Approach employers', 'Its own line']]);
  fireEvent.change(within(edit).getByLabelText('Under'), { target: { value: '' } });
  fireEvent.click(within(edit).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.updatePlanGoal).toHaveBeenCalledWith('b1', 'Hotels', expect.objectContaining({ parent_id: null, name: 'Hotels' })));
  await screen.findByText('Saved');
  // unchanged place: no parent_id is sent; a line with no goal on its measure offers no Under; a quarter never does
  fireEvent.click(within(rowOf('Hotels')).getByRole('button', { name: 'More for Hotels' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  fireEvent.click(within(await screen.findByRole('complementary', { name: 'Edit goal' })).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.updatePlanGoal).toHaveBeenCalledTimes(2));
  expect('parent_id' in goalsApi.updatePlanGoal.mock.calls[1][2]).toBe(false);
  await screen.findByText('Saved');
  for (const name of ['Realty', 'Q1']) {
    fireEvent.click(within(rowOf(name)).getByRole('button', { name: `More for ${name}` }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const p = await screen.findByRole('complementary', { name: 'Edit goal' });
    expect(within(p).queryByLabelText('Under')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Cancel' }));
  }
});

test('campaign-tracking K4b: the open goal band reads "Campaigns moving this · n" from one read per plan year, with the suggestions for that line', async () => {
  goalsApi.planCampaigns.mockResolvedValue({ by_goal: { 'Approach employers': { campaigns: [{ id: 'c1', name: 'V2 Fintech', status: 'live', vertical_word: null, via: 'rule', line: null, delivered: 375, replies: { n: 0, base: 'of 285 people', note: null }, meetings: { n: 0, base: 'of 185 companies', note: null }, partial: false }],
    recommendations: [{ rank: 1, rule: 'R2', rule_word: 'A plan line behind pace with no live campaign', vertical: null, suggestion: 'A campaign for “Approach employers”', why: 'Because “Approach employers” is behind pace - 18 of 100 to date where pace says 24 - and no campaign is live.', serves: { id: 'Approach employers', name: 'Approach employers' }, numbers: {}, brief: 'Campaign brief' }] } } });
  view();
  const band = await waitFor(() => { const b = document.querySelector('[data-plan-band="Approach employers"] [data-plan-campaigns="1"]'); expect(b).toBeTruthy(); return b; });
  expect(goalsApi.planCampaigns).toHaveBeenCalledTimes(1);
  expect(goalsApi.planCampaigns).toHaveBeenCalledWith('b1', 2027);
  expect(band.querySelector('[data-plan-campaign]').textContent).toBe('V2 Fintech●LiveBy rule375 delivered · replies 0 of 285 people · meetings 0 of 185 companies');
  expect(within(band).getByText('A plan line behind pace with no live campaign', { exact: false })).toBeTruthy();
  expect(within(band).getByRole('button', { name: /^Plan it/ })).toBeTruthy();
  fireEvent.click(within(band).getByRole('button', { name: 'Open Campaigns ▸' }));
  expect(onNav).toHaveBeenCalledWith('pipeline', 'campaigns');
});
