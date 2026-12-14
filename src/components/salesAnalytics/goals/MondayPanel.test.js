import { useState, useEffect, useCallback } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MondayPanel from './MondayPanel';
import { goalsApi } from './goalsApi';
import { TOAST } from '../../../ui/overlay/Toast';

// scorecard-2027-v1 Stage 3 - Home › Overview's "This week vs target": the read of goals/weekly-targets/monday HomeView
// shares with the strip (Owner below stands in for it); the
// meetings by engine against the engine rows, the bottleneck, red weeks running and the decision line
// (the owner types it; the toast carries Undo). dashboard-rev-v1 D5: the decision is one button at the panel's foot
// until it is typed, then the line with Edit; "No target is set" is said once, in the bottleneck. Made-up data.
const gauge = (key, label, actual, target, pct, colour) => ({ key, label, actual, target, pct, colour, text: null });
const engine = (key, word, meetings, target, colour, sent, replied, companies = []) => ({ key, word, meetings, target, pct: null, colour, sent, replied, companies });
const BODY = {
  week_start: '2026-11-30', closed: true, today: '2026-12-10', has_target: true, can_decide: true, target: { label: 'W1', phase: null }, settings: { amber_pct: 50, green_pct: 90, red_weeks: 2 },
  gauges: [gauge('G1', 'First meetings a week', 2, 2, 100, 'green'), gauge('G3', 'Emails delivered this week', 110, 300, 37, 'red')],
  measures: [], meetings: 2, red_weeks: 2,
  engines: [engine('visitor', 'Visitors', 0, 3, 'red', 0, 0), engine('outbound', 'Outbound', 1, 1.5, 'amber', 110, 1, ['Acme']), engine('partner', 'Partners', 0, 1.5, 'red', 0, 0), engine('warm', 'Warm', 1, null, 'none', 0, 0, ['Brokerly'])],
  bottleneck: { key: 'G3', line: 'G3 Emails delivered this week: 110 / 300 · 37 %' },
  red: [{ key: 'G3', line: 'G3 red two weeks: name a fix' }],
  decision: { text: null, by: null, at: null, has_row: true, undo_event: null },
};
afterEach(() => jest.restoreAllMocks());
function Owner() {
  const [monday, setMonday] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => goalsApi.mondayReport('b1').then(setMonday).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  return <MondayPanel businessId="b1" monday={monday} error={error} reload={load} />;
}
const q = sel => document.querySelector(sel);

test('one read: no gauges summary line (each dial\'s info mark carries last week), meetings by engine with targets, the bottleneck, the red run; the decision is one button until typed', async () => {
  const read = jest.spyOn(goalsApi, 'mondayReport').mockResolvedValue(BODY);
  render(<Owner />);
  await waitFor(() => expect(q('[data-monday-panel="2026-11-30"]')).toBeTruthy());
  expect(read).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('heading', { name: 'This week vs target' })).toBeTruthy();
  expect(screen.getByText('week of Nov 30 · closed · targets: W1')).toBeTruthy();
  expect(q('[data-monday-gauges]')).toBeNull();
  expect(q('[data-monday-panel]').textContent).not.toMatch(/G1 2 \/ 2/);
  expect([...document.querySelectorAll('[data-engine]')].map(r => [r.getAttribute('data-engine'), r.getAttribute('data-colour')])).toEqual([['visitor', 'red'], ['outbound', 'amber'], ['partner', 'red'], ['warm', 'none']]);
  expect(q('[data-engine="outbound"]')).toHaveTextContent('OutboundAcme1 / 1.5 gap · 110 sent · 1 replied');
  expect(q('[data-engine="warm"]')).toHaveTextContent('WarmBrokerly1 · 0 sent · 0 replied');
  expect(q('[data-monday-bottleneck="G3"]')).toHaveTextContent('G3 Emails delivered this week: 110 / 300 · 37 %');
  expect(q('[data-monday-red="G3"]')).toHaveTextContent('G3 red two weeks: name a fix');
  expect(q('[data-monday-decision="none"]').textContent).toBe('Type the decision');
  expect(q('.mp-grid').contains(q('[data-monday-decision]'))).toBe(false);
  expect(q('.mp-grid').children).toHaveLength(2);
  expect(screen.queryByRole('heading', { name: 'One decision' })).toBeNull();
});

test('the owner types the decision: one save for the week, the toast carries Undo, Undo calls the event route', async () => {
  const typed = { ...BODY, decision: { text: 'Move Seif to outbound', by: 'Jack', at: '2026-12-07T16:00:00Z', has_row: true, undo_event: 'ev-1' } };
  const read = jest.spyOn(goalsApi, 'mondayReport').mockResolvedValueOnce(BODY).mockResolvedValue(typed);
  const save = jest.spyOn(goalsApi, 'saveDecision').mockResolvedValue({ applied: true, decision: { decision_text: 'Move Seif to outbound' }, event: { id: 'ev-1' } });
  const undo = jest.spyOn(goalsApi, 'undoWeeklyImport').mockResolvedValue({ undone: 'ev-1' });
  const toasts = [];
  const hear = e => toasts.push(e.detail);
  window.addEventListener(TOAST, hear);
  render(<Owner />);
  fireEvent.click(await screen.findByRole('button', { name: 'Type the decision' }));
  const box = screen.getByLabelText('The one decision for the week of Nov 30');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(box, { target: { value: 'Move Seif to outbound' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(q('[data-monday-decision="typed"]')).toBeTruthy());
  expect(save).toHaveBeenCalledWith('b1', { week: '2026-11-30', text: 'Move Seif to outbound' });
  expect(q('[data-monday-decision="typed"]').textContent).toBe('One decision · Jack · Dec 7Move Seif to outboundEdit');
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByLabelText('The one decision for the week of Nov 30').value).toBe('Move Seif to outbound');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
  window.removeEventListener(TOAST, hear);
  expect(toasts).toHaveLength(1);
  expect(toasts[0].text).toBe('Decision saved');
  await toasts[0].undo();
  expect(undo).toHaveBeenCalledWith('b1', 'ev-1');
});

test('a member reads the decision and gets no button; "No target is set" is said once, in the bottleneck', async () => {
  jest.spyOn(goalsApi, 'mondayReport').mockResolvedValue({ ...BODY, can_decide: false, has_target: false, target: null, bottleneck: null, red: [], decision: { ...BODY.decision, has_row: false } });
  render(<Owner />);
  await waitFor(() => expect(q('[data-monday-panel="2026-11-30"]')).toBeTruthy());
  expect(screen.queryByRole('button')).toBeNull();
  expect(q('[data-monday-decision="none"]').textContent).toBe('One decision: none typed');
  expect(q('[data-monday-gauges]')).toBeNull();
  expect(q('[data-monday-panel]').textContent.match(/No target is set/g)).toHaveLength(1);
  expect(q('[data-monday-bottleneck="none"]')).toHaveTextContent('No target is set for the week, so no gauge can be read against one');
  expect(q('[data-monday-red="none"]')).toHaveTextContent('No gauge red 2 closed weeks running.');
  expect(screen.getByText('week of Nov 30 · closed')).toBeTruthy();
});

test('a member reads a typed decision with no Edit; the owner with no target row is told where targets come in', async () => {
  const read = jest.spyOn(goalsApi, 'mondayReport').mockResolvedValue({ ...BODY, can_decide: false, decision: { text: 'Hold the line', by: 'Jack', at: '2026-12-07T16:00:00Z', has_row: true, undo_event: null } });
  const { unmount } = render(<Owner />);
  await waitFor(() => expect(q('[data-monday-decision="typed"]')).toHaveTextContent('Hold the line'));
  expect(screen.queryByRole('button')).toBeNull();
  unmount();
  read.mockResolvedValue({ ...BODY, decision: { ...BODY.decision, has_row: false } });
  render(<Owner />);
  await waitFor(() => expect(q('[data-monday-decision="none"]')).toBeTruthy());
  expect(q('[data-monday-decision]').textContent).toBe('One decision: the week has no target row to hold one. The weekly targets come in on Settings › Plan.');
  expect(screen.queryByRole('button')).toBeNull();
});

test('a failed read says so', async () => {
  jest.spyOn(goalsApi, 'mondayReport').mockRejectedValue(new Error('boom'));
  render(<Owner />);
  expect(await screen.findByText(/boom/)).toBeTruthy();
});
