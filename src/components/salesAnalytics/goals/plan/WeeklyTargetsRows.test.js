import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import WeeklyTargetsRows from './WeeklyTargetsRows';
import { goalsApi } from '../goalsApi';

// scorecard-2027-v1 Stage 1 - the three Plan-targets rows: each says what is stored before its button; the import
// shows the diff before anything is written; Write now asks when the week already has rows; a viewer only downloads.
const TYPED = { weeks: [{ week_start: '2026-12-07', word: 'This week', values: { linkedin_tasks: null, fortune500_reached: null } }, { week_start: '2026-11-30', word: 'Last week', values: { linkedin_tasks: { value: 150, source: 'imported' }, fortune500_reached: null } }], measures: [{ measure: 'linkedin_tasks', label: 'LinkedIn tasks' }, { measure: 'fortune500_reached', label: 'Fortune 500 reached' }], last: null, can_undo: false };
const NO_LIST = { list: null, unmatched: null, flagged: 0, last_import: null, can_undo: false };
const EMPTY = { weeks: 0, weeks_with_actuals: 0, last_import: null, can_undo_import: false, last_write: null, closed_week: '2026-11-30', closed_week_rows: 0, fortune500: NO_LIST, typed: TYPED };
const FULL = { ...EMPTY, weeks: 63, weeks_with_actuals: 7, can_undo_import: true, last_import: { id: 'e1', at: '2026-12-10T22:00:00Z', by: 'Jack', undone: false }, last_write: { id: 'e2', at: '2026-12-07T14:30:00Z', by: 'the scheduler', week_start: '2026-11-30' } };
const DIFF = { weeks: 63, new: 63, changed: 0, unchanged: 0, actuals_imported: 28, actuals_kept: 0, actuals_open_skipped: 4, total_skipped: 1 };
afterEach(() => jest.restoreAllMocks());
const row = name => document.querySelector(`[data-row="${name}"]`);

test('the rows say what is stored; the owner imports through the diff; nothing is written before Import', async () => {
  jest.spyOn(goalsApi, 'weeklyTargets').mockResolvedValue(EMPTY);
  const imp = jest.spyOn(goalsApi, 'importWeeklyTargets').mockImplementation(async (id, body) => (body.apply ? { applied: true, diff: DIFF, line: '63 weeks · 63 new · 0 changed · 0 unchanged' } : { applied: false, diff: DIFF }));
  render(<WeeklyTargetsRows businessId="b1" isOwner canWrite />);
  await waitFor(() => expect(row('import')).toBeTruthy());
  expect(within(row('import')).getByText('Nothing imported yet')).toBeTruthy();
  expect(within(row('write')).getByText('Not written yet')).toBeTruthy();
  expect(within(row('export')).getByText('0 weeks · 0 with actuals')).toBeTruthy();
  expect(within(row('export')).getByText('Download').getAttribute('href')).toBe('/api/sales/b1/goals/weekly-targets/export.csv');
  const file = new File(['Week,Week starting\n'], 'weekly_targets_2027.csv', { type: 'text/csv' });
  file.text = async () => 'Week,Week starting\n';
  fireEvent.change(screen.getByLabelText('Weekly targets file'), { target: { files: [file] } });
  const diff = await waitFor(() => { const d = document.querySelector('[data-import-diff]'); expect(d).toBeTruthy(); return d; });
  expect(diff.textContent).toBe('Weeks in the file63New weeks63Weeks whose targets change0Weeks left as they are0Actual values taken as history28');
  expect(screen.getByText('The TOTAL row is skipped; totals are computed.')).toBeTruthy();
  expect(imp).toHaveBeenCalledTimes(1);
  expect(imp.mock.calls[0][1].apply).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Import 63 weeks' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Weekly targets imported: 63 weeks · 63 new · 0 changed · 0 unchanged.'));
  expect(imp.mock.calls[1][1]).toEqual({ csv: 'Week,Week starting\n', filename: 'weekly_targets_2027.csv', apply: true });
});

test('a refused file names its column in the modal and cannot be imported', async () => {
  jest.spyOn(goalsApi, 'weeklyTargets').mockResolvedValue(EMPTY);
  jest.spyOn(goalsApi, 'importWeeklyTargets').mockRejectedValue(new Error('The file lacks the column "Registered users"'));
  render(<WeeklyTargetsRows businessId="b1" isOwner canWrite />);
  await waitFor(() => expect(row('import')).toBeTruthy());
  const file = new File(['x'], 'bad.csv'); file.text = async () => 'x';
  fireEvent.change(screen.getByLabelText('Weekly targets file'), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByText('The file lacks the column "Registered users"')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Import' }).disabled).toBe(true);
});

test('Write now asks when the week has rows, then writes with confirm; Undo is the owner\'s; a viewer only downloads', async () => {
  jest.spyOn(goalsApi, 'weeklyTargets').mockResolvedValue(FULL);
  const write = jest.spyOn(goalsApi, 'writeWeeklyActuals').mockImplementation(async (id, body) => {
    if (!body.confirm) throw Object.assign(new Error('Replace the week of 2026-11-30? Typed values are kept.'), { status: 409 });
    return { week_start: '2026-11-30', written: [1, 2, 3, 4, 5, 6], kept_typed: ['emails_delivered'] };
  });
  const undo = jest.spyOn(goalsApi, 'undoWeeklyImport').mockResolvedValue({ undone: 'e1' });
  const { unmount } = render(<WeeklyTargetsRows businessId="b1" isOwner canWrite />);
  await waitFor(() => expect(row('write')).toBeTruthy());
  expect(row('import').querySelector('[data-row-state]').textContent).toMatch(/^63 weeks · imported .* by Jack$/);
  expect(row('write').querySelector('[data-row-state]').textContent).toMatch(/^last written .* · week of Nov 30 · by the scheduler$/);
  fireEvent.click(within(row('write')).getByRole('button', { name: 'Write now' }));
  const card = await waitFor(() => { const c = document.querySelector('[data-write-confirm]'); expect(c).toBeTruthy(); return c; });
  expect(within(card).getByText('Replace the week of 2026-11-30? Typed values are kept.')).toBeTruthy();
  fireEvent.click(within(card).getByRole('button', { name: /Replace/ }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Actuals written for the week of Nov 30: 6 measures, 1 typed kept.'));
  expect(write.mock.calls.map(c => c[1])).toEqual([{}, { confirm: true }]);
  fireEvent.click(within(row('import')).getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(undo).toHaveBeenCalledWith('b1', 'e1'));
  unmount();
  render(<WeeklyTargetsRows businessId="b1" isOwner={false} canWrite={false} />);
  await waitFor(() => expect(row('export')).toBeTruthy());
  expect(screen.queryByRole('button', { name: 'Import…' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Write now' })).toBeNull();
  expect(screen.getByText('Download')).toBeTruthy();
});

test('the Fortune 500 row: amber "No list yet", the diff before anything is written, the names not found, then Undo', async () => {
  const LIST_DIFF = { rows: 4, repeated: 0, matched: 2, by_domain: 1, by_name: 1, unmatched: 2, employers: 2, targets: 1, flag_new: 3, flag_kept: 0, flag_removed: 0 };
  const state = jest.spyOn(goalsApi, 'weeklyTargets').mockResolvedValue(EMPTY);
  const imp = jest.spyOn(goalsApi, 'importFortune500').mockImplementation(async (id, body) => ({ applied: !!body.apply, diff: LIST_DIFF, unmatched: ['Initech', 'Hooli'], line: '4 companies · 2 in Prospector · 2 not found' }));
  const undo = jest.spyOn(goalsApi, 'undoWeeklyImport').mockResolvedValue({ undone: 'e9' });
  render(<WeeklyTargetsRows businessId="b1" isOwner canWrite />);
  await waitFor(() => expect(row('fortune500')).toBeTruthy());
  expect(row('fortune500').querySelector('[data-row-state]').textContent).toBe('No list yet · the gauge reads “No list yet”');
  expect(within(row('fortune500')).queryByRole('button', { name: 'Undo' })).toBeNull();
  const file = new File(['Company,Domain\n'], 'fortune_500_2027.csv', { type: 'text/csv' });
  file.text = async () => 'Company,Domain\n';
  fireEvent.change(screen.getByLabelText('Fortune 500 list file'), { target: { files: [file] } });
  const diff = await waitFor(() => { const d = document.querySelector('[data-list-diff]'); expect(d).toBeTruthy(); return d; });
  expect(diff.textContent).toBe('Companies in the file4Found by domain1Found by exact name1Not in Prospector2Records newly flagged3Records already flagged0Records whose flag is cleared0');
  expect(document.querySelector('[data-list-unmatched]').textContent).toBe('Not found, left alone: Initech · Hooli');
  expect(imp.mock.calls.map(c => c[1].apply)).toEqual([undefined]);
  state.mockResolvedValue({ ...EMPTY, fortune500: { list: 4, unmatched: 2, flagged: 3, can_undo: true, last_import: { id: 'e9', at: '2026-12-10T22:00:00Z', by: 'Jack', undone: false } } });
  fireEvent.click(screen.getByRole('button', { name: 'Import 4 companies' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Fortune 500 list imported: 4 companies · 2 in Prospector · 2 not found.'));
  expect(imp.mock.calls[1][1]).toEqual({ csv: 'Company,Domain\n', filename: 'fortune_500_2027.csv', apply: true });
  expect(row('fortune500').querySelector('[data-row-state]').textContent).toMatch(/^4 companies on the list · 3 flagged · 2 not found · imported .* by Jack$/);
  fireEvent.click(within(row('fortune500')).getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(undo).toHaveBeenCalledWith('b1', 'e9'));
});

test('"Type this week\'s actuals": one Modal, the two typed measures only, a blank left alone, the owner alone', async () => {
  const state = jest.spyOn(goalsApi, 'weeklyTargets').mockResolvedValue(EMPTY);
  const type = jest.spyOn(goalsApi, 'typeWeeklyActuals').mockResolvedValue({ applied: true, week_start: '2026-11-30', typed: [{ measure: 'linkedin_tasks', label: 'LinkedIn tasks', value: 61 }] });
  const undo = jest.spyOn(goalsApi, 'undoWeeklyImport').mockResolvedValue({ undone: 'e7' });
  const { unmount } = render(<WeeklyTargetsRows businessId="b1" isOwner canWrite />);
  await waitFor(() => expect(row('typed')).toBeTruthy());
  expect(row('typed').querySelector('[data-row-state]').textContent).toBe('week of Dec 7 · LinkedIn tasks Not typed · Fortune 500 reached Not typed');
  fireEvent.click(within(row('typed')).getByRole('button', { name: 'Type…' }));
  const dialog = await screen.findByRole('dialog', { name: "Type this week's actuals" });
  expect(within(dialog).getAllByRole('spinbutton').length).toBe(2);
  expect(within(dialog).getByRole('button', { name: 'Save' }).disabled).toBe(true);
  expect(within(dialog).getAllByText('On file: Not typed. Leave blank to keep it.').length).toBe(2);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Last week · Nov 30' }));
  expect(within(dialog).getByText('On file: 150 (imported). Leave blank to keep it.')).toBeTruthy();
  fireEvent.change(within(dialog).getByLabelText('LinkedIn tasks'), { target: { value: '61' } });
  state.mockResolvedValue({ ...EMPTY, typed: { ...TYPED, last: { id: 'e7', at: '2026-12-10T22:00:00Z', by: 'Jack', week_start: '2026-11-30', undone: false }, can_undo: true } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Typed for the week of Nov 30: LinkedIn tasks 61.'));
  expect(type).toHaveBeenCalledWith('b1', { week: '2026-11-30', values: { linkedin_tasks: 61 } });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(within(row('typed')).getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(undo).toHaveBeenCalledWith('b1', 'e7'));
  unmount();
  render(<WeeklyTargetsRows businessId="b1" isOwner={false} canWrite />);
  await waitFor(() => expect(row('typed')).toBeTruthy());
  expect(within(row('typed')).queryByRole('button')).toBeNull();
  expect(within(row('fortune500')).queryByRole('button')).toBeNull();
});
