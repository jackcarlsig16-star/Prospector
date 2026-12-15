import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ScorecardSettingsRows from './ScorecardSettingsRows';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';
import { SCORECARD_ROWS, SCORECARD_DEFAULTS } from '../../../../utils/weeklyTargets';

// scorecard-2027-v1 Stage 3c - the ten settings rows on Settings › Plan: three groups, the default shown where nothing
// is typed, Save only on a dirty row, the range alert, the done line with the settings Undo, and a member's read-only rows.
const NOTHING = SCORECARD_ROWS.map(r => ({ key: r.key, value: null, default: SCORECARD_DEFAULTS[r.key], last: null }));
const withValue = (rows, key, value, last) => rows.map(r => (r.key === key ? { ...r, value, last } : r));
const JACK = { at: '2026-12-12T17:14:00Z', by: 'Jack', undo: false };
afterEach(() => jest.restoreAllMocks());
const row = key => document.querySelector(`[data-row="${key}"]`);
const input = key => row(key).querySelector('input');
const mount = async (rows, props = { isOwner: true }) => {
  const read = jest.spyOn(goalsApi, 'scorecardSettings').mockResolvedValue(rows);
  render(<><ScorecardSettingsRows businessId="b1" {...props} /><ToastHost /></>);
  await waitFor(() => expect(row('green_pct')).toBeTruthy());
  return read;
};

test('the rows in their groups under their names; nothing typed shows the defaults, "never changed" and no Save', async () => {
  await mount(NOTHING);
  expect([...document.querySelectorAll('[data-scorecard-group]')].map(g => `${g.getAttribute('data-scorecard-group')} ${g.querySelectorAll('[data-row]').length}`)).toEqual(['Thresholds 3', 'Email capacity 4', 'Meetings by engine 3', 'High-intent lives 1', 'Suggested targets 1']);
  expect(SCORECARD_ROWS.filter(r => !r.options).map(r => input(r.key).value)).toEqual(['90', '50', '2', '30', '60', '', '2', '3', '1.5', '1.5', '8']);
  expect(screen.getByLabelText('Visitors')).toBe(input('engine_target_visitors'));
  for (const k of ['visitors', 'outbound', 'partners']) expect(within(row(`engine_target_${k}`)).getByText('a week, from the plan’s meeting ramp')).toBeTruthy();
  expect(row('green_pct').querySelector('[data-row-changed]').textContent).toBe('default · never changed');
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

test('a typed row says when it changed and by whom', async () => {
  await mount(withValue(NOTHING, 'engine_target_visitors', 1, JACK));
  expect(input('engine_target_visitors').value).toBe('1');
  expect(row('engine_target_visitors').querySelector('[data-row-changed]').textContent).toMatch(/^Dec 12, \d+:14 [AP]M · Jack$/);
});

test('Save appears only on the dirty row and goes away when the value is typed back', async () => {
  await mount(NOTHING);
  fireEvent.change(input('engine_target_visitors'), { target: { value: '1' } });
  expect(screen.getAllByRole('button', { name: 'Save' }).length).toBe(1);
  expect(within(row('engine_target_visitors')).getByRole('button', { name: 'Save' }).disabled).toBe(false);
  fireEvent.change(input('engine_target_visitors'), { target: { value: '3' } });
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.change(input('green_pct'), { target: { value: '' } });
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

test('out of range: the alert names the range and Save is off; nothing is sent', async () => {
  await mount(NOTHING);
  const save = jest.spyOn(goalsApi, 'saveScorecardSetting');
  fireEvent.change(input('green_pct'), { target: { value: '101' } });
  expect(within(row('green_pct')).getByRole('alert').textContent).toBe('1 to 100');
  expect(input('green_pct').getAttribute('aria-invalid')).toBe('true');
  expect(within(row('green_pct')).getByRole('button', { name: 'Save' }).disabled).toBe(true);
  fireEvent.keyDown(input('green_pct'), { key: 'Enter' });
  fireEvent.change(input('red_weeks'), { target: { value: '2.5' } });
  expect(within(row('red_weeks')).getByRole('alert').textContent).toBe('A whole number, 1 to 12');
  expect(save).not.toHaveBeenCalled();
});

test('Save sends the one row, the done line says old → new with Undo, and Undo puts it back', async () => {
  const read = await mount(NOTHING);
  const save = jest.spyOn(goalsApi, 'saveScorecardSetting').mockResolvedValue({ saved: { key: 'engine_target_outbound', value: 0.5 }, event_id: 'e9' });
  const undo = jest.spyOn(goalsApi, 'undoScorecardSetting').mockResolvedValue({ undone: 'e9' });
  read.mockResolvedValue(withValue(NOTHING, 'engine_target_outbound', 0.5, JACK));
  fireEvent.change(input('engine_target_outbound'), { target: { value: '0.5' } });
  fireEvent.click(within(row('engine_target_outbound')).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(document.querySelector('[data-ui-toast]')).toBeTruthy());
  expect(save).toHaveBeenCalledWith('b1', { key: 'engine_target_outbound', value: 0.5 });
  expect(document.querySelector('[data-ui-toast] span').textContent).toBe('Meetings by engine · Outbound: 1.5 a week → 0.5 a week.');
  expect(document.querySelector('[data-ui-toast-left]').textContent).toBe('8 s');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
  expect(input('engine_target_outbound').value).toBe('0.5');
  read.mockResolvedValue(NOTHING);
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(document.querySelector('[data-ui-toast] span').textContent).toBe('Undone. Outbound is 1.5 a week again.'));
  expect(undo).toHaveBeenCalledWith('b1', 'e9');
  expect(input('engine_target_outbound').value).toBe('1.5');
});

test('clearing a typed value saves null: back to the default; a refused save shows the server words', async () => {
  await mount(withValue(NOTHING, 'email_cap', 45, JACK));
  const save = jest.spyOn(goalsApi, 'saveScorecardSetting').mockRejectedValue(new Error('The workspace owner sets these'));
  fireEvent.change(input('email_cap'), { target: { value: '' } });
  fireEvent.keyDown(input('email_cap'), { key: 'Enter' });
  await waitFor(() => expect(screen.getByText('The workspace owner sets these')).toBeTruthy());
  expect(save).toHaveBeenCalledWith('b1', { key: 'email_cap', value: null });
});

test('a member reads: values with units, no inputs, no Save', async () => {
  await mount(withValue(NOTHING, 'email_cap_after_date', '2027-01-18', JACK), { isOwner: false });
  expect(document.querySelectorAll('[data-scorecard-settings] input').length).toBe(0);
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(row('green_pct').querySelector('[data-row-value]').textContent).toBe('90%');
  expect(row('engine_target_visitors').querySelector('[data-row-value]').textContent).toBe('3 a week');
  expect(row('email_cap_after_date').querySelector('[data-row-value]').textContent).toBe('Jan 18, 2027');
  expect(screen.getByText('The workspace owner sets these.')).toBeTruthy();
});

// home-top-visiting-v1 + G2 basis state (rulings Dec 12 9:45 AM)
test('amber must be under green: the row says so, Save is off and nothing is sent; one under is saved', async () => {
  await mount(NOTHING);
  const save = jest.spyOn(goalsApi, 'saveScorecardSetting').mockResolvedValue({ saved: {}, event_id: null });
  fireEvent.change(input('amber_pct'), { target: { value: '90' } });
  expect(within(row('amber_pct')).getByRole('alert').textContent).toBe('amber must be under green');
  expect(within(row('amber_pct')).getByRole('button', { name: 'Save' }).disabled).toBe(true);
  fireEvent.keyDown(input('amber_pct'), { key: 'Enter' });
  fireEvent.change(input('green_pct'), { target: { value: '50' } });
  expect(within(row('green_pct')).getByRole('alert').textContent).toBe('amber must be under green');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(input('amber_pct'), { target: { value: '89' } });
  expect(within(row('amber_pct')).queryByRole('alert')).toBeNull();
  fireEvent.click(within(row('amber_pct')).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('b1', { key: 'amber_pct', value: 89 }));
});

test('the G2 basis row: "Not set" until one of the two is picked; the pick is saved as its word', async () => {
  await mount(NOTHING);
  const save = jest.spyOn(goalsApi, 'saveScorecardSetting').mockResolvedValue({ saved: {}, event_id: null });
  const pick = row('g2_basis').querySelector('select');
  expect([...pick.options].map(o => o.textContent)).toEqual(['Not set', 'Prospector’s tiers A and B', 'The file’s own cut']);
  expect(pick.value).toBe('');
  expect(row('g2_basis').querySelector('[data-row-changed]').textContent).toBe('not set · never changed');
  expect(within(row('g2_basis')).queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.change(pick, { target: { value: 'prospector' } });
  fireEvent.click(within(row('g2_basis')).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('b1', { key: 'g2_basis', value: 'prospector' }));
  await waitFor(() => expect(document.querySelector('[data-ui-toast] span').textContent).toBe('High-intent lives · Target basis: not set → Prospector’s tiers A and B.'));
});
