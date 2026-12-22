import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import GoalSettingsRows from './GoalSettingsRows';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';
import { GOAL_SETTING_ROWS, SHAPE_REFUSAL } from '../../../../utils/goalSettings';

jest.mock('../goalsApi', () => ({ goalsApi: {
  goalSettings: jest.fn(), saveGoalSetting: jest.fn(), undoGoalSetting: jest.fn(), planGoalImport: jest.fn(), actGoalImport: jest.fn(), undoGoalImport: jest.fn(),
  planRegenerate: jest.fn(), actRegenerate: jest.fn(), undoRegenerate: jest.fn(),
} }));

// goals-loop-v1 Stage 2 - Settings › Plan "Goal settings" over an invented GET goals/goal-settings. 0 network.
const TYPED = { reply_rate: { value: 0.02, basis: 'an invented rate', updated_at: '2031-02-01T18:00:00Z', by: 'Jack' }, close_rate: { value: 0.25, basis: 'plan assumption, test in Q1', updated_at: '2031-02-01T18:00:00Z', by: 'Jack' }, shape_start: { value: 0.7, basis: null, updated_at: '2031-02-01T18:00:00Z', by: 'Jack' }, goal_floor: { value: 9000, basis: 'a placeholder until settled', updated_at: '2031-02-01T18:00:00Z', by: 'Jack' } };
const board = (over = {}) => ({
  can_edit: true, rows: GOAL_SETTING_ROWS.map(r => ({ key: r.key, value: null, basis: null, updated_at: null, by: null, ...TYPED[r.key] })),
  scorecard: [{ key: 'people_sending', name: 'Senders', unit: 'people', value: 2, basis: 'scorecard-2027-v1 default', updated_at: null, by: null }, { key: 'email_cap', name: 'Cap', unit: 'a day', value: 10, basis: 'typed on Scorecard settings', updated_at: '2031-02-01T18:00:00Z', by: 'Jack' }],
  last_import: null, last_regenerate: null, ...over,
});
const mount = (props = {}) => render(<><GoalSettingsRows businessId="b1" isOwner {...props} /><ToastHost /></>);
const row = key => waitFor(() => { const el = document.querySelector(`[data-row="${key}"]`); expect(el).toBeTruthy(); return el; });
const value = el => el.querySelector('input[id], select[id]');
beforeEach(() => {
  goalsApi.goalSettings.mockResolvedValue(board());
  goalsApi.saveGoalSetting.mockResolvedValue({ saved: {}, applied: true, event_id: 'e1' });
  goalsApi.undoGoalSetting.mockResolvedValue({ undone: 'e1' });
});
afterEach(() => jest.clearAllMocks());

test('every one of the 31 keys is a row: a key never typed reads "not set", a typed one its value, basis, when and who; nothing is filled in', async () => {
  mount();
  await row('goal_lives');
  expect(document.querySelectorAll('[data-row]').length).toBe(31);
  expect([value(await row('goal_lives')).value, (await row('goal_lives')).querySelector('[data-row-changed]').textContent]).toEqual(['', 'not set · never changed']);
  const typed = await row('reply_rate');
  expect([value(typed).value, typed.querySelector('[data-row-basis]').value]).toEqual(['0.02', 'an invented rate']);
  expect(typed.querySelector('[data-row-changed]').textContent).toMatch(/· Jack$/);
  expect(document.querySelector('[data-goal-last]')).toHaveTextContent('Regenerated: never · Imported: never');
});

test('amber: a basis that says assumption or placeholder, and the two year-view assumptions once they hold a value; nothing else', async () => {
  mount();
  await row('close_rate');
  const amber = [...document.querySelectorAll('[data-assumption]')].map(el => el.dataset.row);
  expect(amber).toEqual(['goal_floor', 'close_rate']);
  expect((await row('close_rate')).querySelector('[data-row-changed]').textContent).toMatch(/^assumption · /);
  expect((await row('lives_per_signed_employer')).dataset.assumption).toBeUndefined();
});

test('a row saves its value and its basis in one act, with Undo; a wrong value says why and offers no save', async () => {
  mount();
  const el = await row('meetings_q2');
  expect(within(el).queryByRole('button', { name: 'Save' })).toBeNull();
  fireEvent.change(value(el), { target: { value: 'many' } });
  expect(within(el).getByRole('alert')).toHaveTextContent('Type a number');
  expect(within(el).getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(value(el), { target: { value: '9' } });
  fireEvent.change(within(el).getByLabelText('Q2: basis'), { target: { value: 'an invented figure' } });
  fireEvent.click(within(el).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.saveGoalSetting).toHaveBeenCalledWith('b1', { key: 'meetings_q2', value: 9, basis: 'an invented figure' }));
  expect(await screen.findByText('First meetings · Q2: 9 a week.')).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /Undo/ }));
  await waitFor(() => expect(goalsApi.undoGoalSetting).toHaveBeenCalledWith('b1', 'e1'));

  const list = await row('quarter_added_lives');
  fireEvent.change(value(list), { target: { value: '1300, 2600, 3900' } });
  expect(within(list).getByRole('alert')).toHaveTextContent('Four figures: Q1, Q2, Q3, Q4');
  const end = await row('shape_end');
  fireEvent.change(value(end), { target: { value: '1.2' } });
  expect(within(end).getByRole('alert')).toHaveTextContent(SHAPE_REFUSAL);
  fireEvent.change(value(end), { target: { value: '1.3' } });
  expect(within(end).queryByRole('alert')).toBeNull();
});

test('Regenerate targets: plan -> the confirm card with what would change and every missing key -> act, then a done line with Undo', async () => {
  goalsApi.planRegenerate.mockResolvedValue({ text: 'Regenerate the targets from the week of 2031-02-10?', unchanged: false, lines: ['94 targets in 47 weeks: Replies, First meetings.', 'Signed employers: not generated, sign_lag_weeks not set.'], confirm: { apply: true, expect: 'abc' } });
  goalsApi.actRegenerate.mockResolvedValue({ applied: true, done: '94 targets regenerated in 47 weeks.', event: { id: 'r1' } });
  goalsApi.undoRegenerate.mockResolvedValue({ undone: 'r1' });
  mount();
  await row('goal_lives');
  fireEvent.click(document.querySelector('[data-regenerate]'));
  const card = await waitFor(() => { const el = document.querySelector('[data-goal-confirm="regenerate"]'); expect(el).toBeTruthy(); return el; });
  expect(card).toHaveTextContent('Signed employers: not generated, sign_lag_weeks not set.');
  expect(goalsApi.actRegenerate).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole('button', { name: /^Regenerate/ }));
  await waitFor(() => expect(goalsApi.actRegenerate).toHaveBeenCalledWith('b1', { apply: true, expect: 'abc' }));
  expect(await screen.findByText('94 targets regenerated in 47 weeks.')).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /Undo/ }));
  await waitFor(() => expect(goalsApi.undoRegenerate).toHaveBeenCalledWith('b1', 'r1'));
});

test('Import settings file: the file’s text goes to plan; the card lists every key, channel and left-out line before anything is written', async () => {
  goalsApi.planGoalImport.mockResolvedValue({ text: 'Set 1 setting and 1 channel from s.yaml?', unchanged: false, rows: [{ key: 'reply_rate', title: 'Reply rate', from: '0.02', to: '0.03', basis: 'an invented rate' }], channels: [{ slug: 'peos', title: 'PEOs', op: 'create', lines: ['new · key ch_peos'] }], notes: ['PEOs: owner not matched (Nobody), left empty'], skipped: [{ name: 'year', why: 'the year comes from the plan’s start date' }], confirm: { yaml: 'reply_rate: 0.03', filename: 's.yaml', expect: 'x' } });
  goalsApi.actGoalImport.mockResolvedValue({ applied: true, done: '1 setting and 1 channel set from s.yaml.', event: { id: 'i1' } });
  mount();
  await row('goal_lives');
  const file = new File(['reply_rate: 0.03'], 's.yaml', { type: 'text/plain' });
  file.text = async () => 'reply_rate: 0.03';
  fireEvent.change(screen.getByLabelText('Goal settings file'), { target: { files: [file] } });
  await waitFor(() => expect(goalsApi.planGoalImport).toHaveBeenCalledWith('b1', { yaml: 'reply_rate: 0.03', filename: 's.yaml' }));
  const card = await waitFor(() => { const el = document.querySelector('[data-goal-confirm="import"]'); expect(el).toBeTruthy(); return el; });
  expect([...card.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Reply rate: 0.02 → 0.03 · an invented rate', 'Channel PEOs: new · key ch_peos', 'PEOs: owner not matched (Nobody), left empty', 'Left out: year (the year comes from the plan’s start date)']);
  fireEvent.click(within(card).getByRole('button', { name: /^Import/ }));
  await waitFor(() => expect(goalsApi.actGoalImport).toHaveBeenCalledWith('b1', { yaml: 'reply_rate: 0.03', filename: 's.yaml', expect: 'x' }));
});

test('a member reads: values and bases as text, no field, no Save, no Import, no Regenerate; the four scorecard inputs are listed with their basis', async () => {
  goalsApi.goalSettings.mockResolvedValue(board({ can_edit: false }));
  mount({ isOwner: false });
  const el = await row('reply_rate');
  expect([el.querySelector('[data-row-value]').textContent, el.querySelector('[data-row-basis]').textContent]).toEqual(['0.02', 'an invented rate']);
  expect(document.querySelector('input:not([type="file"])')).toBeNull();
  expect([document.querySelector('[data-regenerate]'), document.querySelector('[data-import-settings]')]).toEqual([null, null]);
  expect([...document.querySelectorAll('[data-scorecard-input]')].map(r => r.textContent)).toEqual(['Senders2 peoplescorecard-2027-v1 default · never changed', expect.stringMatching(/^Cap10 a daytyped on Scorecard settings · .* · Jack$/)]);
});
