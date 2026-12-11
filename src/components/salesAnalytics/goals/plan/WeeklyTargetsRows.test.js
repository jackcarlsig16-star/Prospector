import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import WeeklyTargetsRows from './WeeklyTargetsRows';
import { goalsApi } from '../goalsApi';

// scorecard-2027-v1 Stage 1 - the three Plan-targets rows: each says what is stored before its button; the import
// shows the diff before anything is written; Write now asks when the week already has rows; a viewer only downloads.
const EMPTY = { weeks: 0, weeks_with_actuals: 0, last_import: null, can_undo_import: false, last_write: null, closed_week: '2026-11-30', closed_week_rows: 0 };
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
