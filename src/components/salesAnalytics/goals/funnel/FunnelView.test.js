import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import FunnelView from './FunnelView';
import { funnelInOutBody } from './funnelInOutFixture';
import { goalsApi } from '../goalsApi';
import { exportWidgetCsv } from '../../exportCsv';

// funnel-in-out-v1 - Home › Funnel as a page: ONE read on load (goals/funnel-in-out, with the window and Who it is
// given), the in → out view, the Funnel gaps under it from that same read - four lists, no "Inconsistent visits", no
// distinct-visitor word - acting through the existing routes, and the account funnel closed until asked for.
let mockNarrow = false;
jest.mock('../../../../utils/useMediaQuery', () => () => mockNarrow);
jest.mock('../../exportCsv', () => ({ exportWidgetCsv: jest.fn() }));
jest.mock('../compose/WriteEmail', () => ({ target: row }) => <div data-compose>{row.name}</div>);
jest.mock('./FunnelAccounts', () => ({ initialYear }) => <div data-accounts-stub>{initialYear || 'all'}</div>);
jest.mock('../goalsApi', () => ({
  OPEN_PIPELINE_RECORD: 'prospector:open-pipeline-record',
  goalsApi: { funnelInOut: jest.fn(), accountFunnel: jest.fn(), editCompanyFields: jest.fn(), createTarget: jest.fn(), addToPipeline: jest.fn(), createWeekGoal: jest.fn(), headcountFill: jest.fn() },
}));
const view = (props = {}) => render(<FunnelView businessId="b1" canEdit isAdmin isOwner meId="u1" {...props} />);
const text = sel => document.querySelector(sel).textContent;
beforeEach(() => { mockNarrow = false; jest.clearAllMocks(); goalsApi.funnelInOut.mockResolvedValue(funnelInOutBody()); });

test('one read on load, with the window and Who; a new window or person reads again; the account funnel is not read', async () => {
  const { rerender } = view();
  await screen.findByText('In → out');
  expect(goalsApi.funnelInOut.mock.calls).toEqual([['b1', { window: '7w', who: null }]]);
  expect(goalsApi.accountFunnel).not.toHaveBeenCalled();
  rerender(<FunnelView businessId="b1" canEdit isAdmin isOwner meId="u1" window="week" who="u1" />);
  await waitFor(() => expect(goalsApi.funnelInOut).toHaveBeenLastCalledWith('b1', { window: 'week', who: 'u1' }));
  expect([...document.querySelectorAll('[data-funnel-view] > *')].map(e => (e.dataset.funnelInOut ? 'in-out' : e.dataset.funnelGaps != null ? 'gaps' : 'accounts'))).toEqual(['in-out', 'gaps', 'accounts']);
});

test('gaps: four lists with counts and no inconsistent-visits list; Type it, Link, Add record and Add to-do go through the existing routes; Fill all is the free lookup only; each list exports', async () => {
  goalsApi.editCompanyFields.mockResolvedValue({}); goalsApi.createTarget.mockResolvedValue({ created: {} }); goalsApi.addToPipeline.mockResolvedValue({ already: true });
  goalsApi.createWeekGoal.mockResolvedValue({}); goalsApi.headcountFill.mockResolvedValue({ ran: true, line: 'free lookup: 1 domain' });
  view();
  await screen.findByText('5 gaps in the funnel’s inputs');
  const kinds = within(document.querySelector('[data-funnel-gap-kinds]'));
  expect([...document.querySelectorAll('[data-gap-kind] > button[aria-expanded]')].map(b => b.getAttribute('aria-label'))).toEqual(['Audience unknown 1', 'Touch unknown 1', 'Visited, never touched 2', 'People without a company 1']);
  expect([...document.querySelectorAll('[data-gap-affects]')].map(b => b.textContent)).toEqual(['Affects Employer audience · 183,000', 'Affects Companies approached · 4', 'Affects Companies approached · 4 (these are not in it yet)', 'Affects People emailed · 14']);
  expect(document.body.textContent).not.toMatch(/Inconsistent visits|[Dd]istinct visitor/);
  expect([...document.querySelectorAll('[data-gap-rule]')].map(x => x.textContent)).toEqual(['cohort text with no vertical rule · 14', 'NAICS sector with no rule · 3']);
  // closed on load: four rows, no company listed, Fill all and each CSV on the row itself
  expect([...document.querySelectorAll('[data-gap-kind] > button[aria-expanded]')].map(b => b.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'false', 'false']);
  expect(document.querySelector('[data-gap-row], [data-funnel-gap-empty], [data-funnel-gaps] table')).toBeNull();
  expect(screen.queryByLabelText('Employees at Beta Co')).toBeNull();
  expect(screen.getByRole('button', { name: 'Fill all (free lookup)' })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: /^Export .* as CSV$/ }).length).toBe(4);
  fireEvent.click(kinds.getByRole('button', { name: /^Audience unknown/ }));
  expect(kinds.getByRole('button', { name: /^Audience unknown/ }).getAttribute('aria-expanded')).toBe('true');
  expect(document.querySelectorAll('[data-gap-row]').length).toBe(1);
  fireEvent.change(screen.getByLabelText('Employees at Beta Co'), { target: { value: '1200' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save headcount for Beta Co' }));
  await waitFor(() => expect(goalsApi.editCompanyFields).toHaveBeenCalledWith('b1', 'target', 't1', { employees: 1200 }));
  await screen.findByText('Beta Co: 1,200 saved.');
  fireEvent.click(screen.getByRole('button', { name: 'Fill all (free lookup)' }));
  await waitFor(() => expect(goalsApi.headcountFill).toHaveBeenCalledWith('b1', { max_lookups: 0 }));
  fireEvent.click(screen.getByRole('button', { name: 'Export Audience unknown as CSV' }));
  expect(exportWidgetCsv.mock.calls[0][0]).toBe('funnel_gap_audience_unknown');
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
  // a second click closes the row again
  fireEvent.click(kinds.getByRole('button', { name: /^People without a company/ }));
  expect(document.querySelector('[data-gap-row]')).toBeNull();
  expect([...document.querySelectorAll('[data-gap-kind] > button[aria-expanded]')].every(b => b.getAttribute('aria-expanded') === 'false')).toBe(true);
  await waitFor(() => expect(goalsApi.funnelInOut.mock.calls.length).toBeGreaterThan(4));
});

test('a Viewer reads the gaps and gets no button; at 390 a gap is a card', async () => {
  mockNarrow = true;
  view({ canEdit: false, isAdmin: false, isOwner: false });
  await screen.findByText('5 gaps in the funnel’s inputs');
  const gaps = within(document.querySelector('[data-funnel-gaps]'));
  expect(gaps.queryByRole('button', { name: /Save headcount|Fill all|Link|Add/ })).toBeNull();
  expect(document.querySelector('[data-gap-row]')).toBeNull();
  fireEvent.click(gaps.getByRole('button', { name: /^Audience unknown/ }));
  expect(gaps.queryByLabelText('Employees at Beta Co')).toBeNull();
  expect(document.querySelectorAll('[data-funnel-gaps] li[data-gap-row]').length).toBe(1);
  expect(document.querySelector('[data-funnel-gaps] table')).toBeNull();
});

test('the approached companies sit closed under the gaps and load only when opened; opened from the plan they start open on its year', async () => {
  const first = view();
  await screen.findByText('In → out');
  const toggle = screen.getByRole('button', { name: 'Show the approached companies, step by step' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('[data-accounts-stub]')).toBeNull();
  fireEvent.click(toggle);
  expect(text('[data-accounts-stub]')).toBe('all');
  expect(screen.getByRole('button', { name: 'Hide the approached companies, step by step' }).getAttribute('aria-expanded')).toBe('true');
  first.unmount();
  view({ initialYear: '2027' });
  expect(text('[data-accounts-stub]')).toBe('2027');
});

test('an error from the route is said; no figure renders', async () => {
  goalsApi.funnelInOut.mockRejectedValue(new Error('window must be one of 7w, week, pace'));
  view();
  expect((await screen.findByRole('alert')).textContent).toMatch(/^window must be/);
  expect(document.querySelector('[data-funnel-in-out], [data-funnel-gaps]')).toBeNull();
});
