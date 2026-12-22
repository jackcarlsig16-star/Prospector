import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import MondayCard from './MondayCard';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';

jest.mock('../goalsApi', () => ({ goalsApi: { mondayCard: jest.fn(), planSetWeek: jest.fn(), actSetWeek: jest.fn(), undoWeeklyImport: jest.fn(), saveDecision: jest.fn() } }));

// goals-loop-v1 D4 - the Monday card over an invented GET goals/monday-card: closed to one line, open to last week,
// this week's cells (typed in place by the owner), the levers and the decision; Set this week = plan, the confirm
// card, act, Undo. 0 network.
const row = (measure, column, label, over = {}) => ({ measure, column, label, target: null, actual: null, text: null, delta: null, pct: null, colour: 'none', word: null, source: null, basis: null, editable: true, formula: null, implied: null, ...over });
const CARD = {
  today: '2026-12-22', can_set: true, settings: { green_pct: 90, amber_pct: 50, rate_weeks: 8 },
  last: { week_start: '2026-12-14', label: 'Ramp', phase: 'ramp', has_target: true, bottleneck: { key: 'G3', line: 'G3 Emails delivered this week: 110 / 300 · 37 %' },
    rows: [row('emails_delivered', 'emails_delivered', 'Emails delivered', { target: 300, actual: 110, delta: -190, colour: 'red', word: 'miss', source: 'imported' }), row('replies', 'replies_target', 'Replies', { actual: 4 })],
    channels: { measures: [{ key: 'replied', label: 'Replied' }], rows: [{ channel_key: 'ch_direct', label: 'Direct', colour: 'amber', cells: { replied: { actual: 2, target: 4 } } }] } },
  this: { week_start: '2026-12-21', label: 'Ramp', phase: 'ramp', has_row: true, set: null,
    rows: [row('emails_delivered', 'emails_delivered', 'Emails delivered', { target: 300, actual: 40, source: 'typed', formula: 600, implied: { value: 1200, tag: 'measured', arithmetic: 'x' } }), row('first_meetings', 'first_meetings', 'First meetings', { target: 2, actual: 0, source: 'formula' }), row('replies', 'replies_target', 'Replies')] },
  implied: { words: 'at Prospector’s rates today', rate_weeks: 8, window: { from: '2026-10-26', to: '2026-12-20' }, gap: 'at today’s rates the plan needs 4× the emails' },
  lever: { key: 'new_ab_this_week', word: 'New A and B this week', source: 'computed' },
  levers: [{ key: 'new_ab_this_week', word: 'New A and B this week', says: 'Became tier A or B this week, not yet contacted.', setting: null, days: 0, unset: false, count: 3, chosen: true, names: ['Arbor', 'Birch', 'Cedar'] },
    { key: 'replies_no_meeting', word: 'Replied, no meeting', says: 'A reply with no meeting after it.', setting: 'lever_reply_days', days: null, unset: true, count: null, chosen: false, names: [] }],
  decision: { week_start: '2026-12-14', text: null, by: null, at: null, has_row: true, undo_event: null },
};
const mount = (card = CARD) => { goalsApi.mondayCard.mockResolvedValue(card); const onNav = jest.fn(), onChanged = jest.fn(); render(<><MondayCard businessId="b1" onNav={onNav} onChanged={onChanged} /><ToastHost /></>); return { onNav, onChanged }; };
const q = sel => document.querySelector(sel);
afterEach(() => window.history.replaceState(null, '', '/'));

test('closed it is one line; open it shows last week with the delta and the bottleneck, the channels behind a fold, this week’s cells with source and today’s rates, the levers', async () => {
  const { onNav } = mount();
  await waitFor(() => expect(q('[data-monday-card="closed"]')).toBeTruthy());
  expect(q('[data-card-summary]').textContent).toBe('week of Dec 21 · 2 targets · lever: New A and B this week (computed) · not set yet');
  expect(q('[data-card-last]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open ▸' }));
  expect(q('[data-card-last] [data-row="emails_delivered"]').textContent).toBe('Emails delivered110 / 300−190 · miss');
  expect(q('[data-card-last] [data-row="replies"]').textContent).toBe('Replies4no target');
  expect(q('[data-card-bottleneck="G3"]').textContent).toBe('Bottleneck: G3 Emails delivered this week: 110 / 300 · 37 %');
  expect(q('[data-card-channel-rows]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /By channel · 1/ }));
  expect(q('[data-card-channel-rows]').textContent).toBe('Direct Replied 2 / 4');
  fireEvent.click(screen.getByRole('button', { name: 'edit on Channels ▸' }));
  expect(onNav).toHaveBeenCalledWith('settings', 'plan');
  const emails = q('[data-card-this] [data-row="emails_delivered"]');
  expect(emails).toHaveAttribute('data-source', 'typed');
  expect(within(emails).getByLabelText('Emails delivered')).toHaveAttribute('placeholder', '300');
  expect(emails.textContent).toContain('1,200 · measured');
  fireEvent.click(within(emails).getByRole('button', { name: 'About the Emails delivered target' }));
  expect(await screen.findByText('typed · formula would be 600')).toBeTruthy();
  expect(within(q('[data-card-this] [data-row="replies_target"]')).getByLabelText('Replies')).toHaveAttribute('placeholder', 'not set');
  expect(screen.getByRole('radio', { name: 'New A and B this week' })).toBeChecked();
  expect(q('[data-lever="new_ab_this_week"]').textContent).toBe('New A and B this week3 · Became tier A or B this week, not yet contacted. Arbor, Birch, CedarOpen in Today ▸');
  expect(q('[data-lever="replies_no_meeting"]').textContent).toBe('Replied, no meetinglever_reply_days is not set on Settings › Plan');
  fireEvent.click(screen.getByRole('button', { name: 'Open in Today ▸' }));
  expect(onNav).toHaveBeenLastCalledWith('actions', null);
});

test('Set this week: the typed cells and the lever go to the plan, the confirm card lists them, the act writes, the toast carries Undo; a bad figure blocks the button', async () => {
  goalsApi.planSetWeek.mockResolvedValue({ unchanged: false, title: 'Set this week: 1 target typed, lever Replied, no meeting. Undo for 8 s.', rows: [{ key: 'first_meetings', title: 'First meetings', kind: 'typed', from: '2 · formula', to: '3 · typed' }, { key: 'lever', title: 'Lever', kind: 'stored', from: 'none', to: 'Replied, no meeting' }],
    confirm: { week: '2026-12-21', values: { first_meetings: 3 }, expect: { first_meetings: 2 }, lever: 'replies_no_meeting' } });
  goalsApi.actSetWeek.mockResolvedValue({ week_start: '2026-12-21', applied: true, event: { id: 'ev-1' } });
  goalsApi.undoWeeklyImport.mockResolvedValue({ undone: 'ev-1' });
  window.history.replaceState(null, '', '/?tab=dashboard&view=goals&card=open');
  const { onChanged } = mount();
  await waitFor(() => expect(q('[data-monday-card="open"]')).toBeTruthy());
  const set = screen.getByRole('button', { name: 'Set this week' });
  expect(set).toBeEnabled();
  fireEvent.change(screen.getByLabelText('First meetings'), { target: { value: 'x' } });
  expect(set).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('A target is a number of 0 or more.');
  fireEvent.change(screen.getByLabelText('First meetings'), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Replied, no meeting' }));
  fireEvent.click(set);
  await waitFor(() => expect(goalsApi.planSetWeek).toHaveBeenCalledWith('b1', { values: { first_meetings: 3 }, lever: 'replies_no_meeting' }));
  expect(goalsApi.actSetWeek).not.toHaveBeenCalled();
  const card = await waitFor(() => { const el = q('[data-card-confirm]'); expect(el).toBeTruthy(); return el; });
  expect(card.textContent).toContain('First meetings · typed2 · formula → 3 · typed');
  fireEvent.click(within(card).getByRole('button', { name: /^Set this week/ }));
  await waitFor(() => expect(goalsApi.actSetWeek).toHaveBeenCalledWith('b1', { week: '2026-12-21', values: { first_meetings: 3 }, expect: { first_meetings: 2 }, lever: 'replies_no_meeting' }));
  expect(await screen.findByText('This week is set: 2 changes.')).toBeTruthy();
  expect(onChanged).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
  await waitFor(() => expect(goalsApi.undoWeeklyImport).toHaveBeenCalledWith('b1', 'ev-1'));
});

test('the one decision is typed here; a member reads the card with no field, no radio and no Set this week', async () => {
  goalsApi.saveDecision.mockResolvedValue({ applied: true, decision: { decision_text: 'Move Seif to outbound' }, event: { id: 'ev-4' } });
  window.history.replaceState(null, '', '/?card=open');
  const first = mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Type the decision' }));
  fireEvent.change(screen.getByLabelText('The one decision for the week of Dec 14'), { target: { value: 'Move Seif to outbound' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.saveDecision).toHaveBeenCalledWith('b1', { week: '2026-12-14', text: 'Move Seif to outbound' }));
  expect(await screen.findByText('Decision saved')).toBeTruthy();
  expect(first.onChanged).not.toHaveBeenCalled();
  document.body.innerHTML = '';
  mount({ ...CARD, can_set: false, lever: { ...CARD.lever, source: 'stored' }, this: { ...CARD.this, set: { at: '2026-12-21T16:00:00Z', by: 'Jack', event: 'ev-1' } }, decision: { ...CARD.decision, text: 'Hold the line', by: 'Jack' } });
  await waitFor(() => expect(q('[data-monday-card="open"]')).toBeTruthy());
  expect(q('[data-card-summary]').textContent).toBe('week of Dec 21 · 2 targets · lever: New A and B this week · set by Jack');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Set this week' })).toBeNull();
  expect(q('[data-card-decision="typed"]').textContent).toBe('Hold the lineJack');
  expect(q('[data-lever="new_ab_this_week"]').textContent).toContain('this week’s lever');
});
