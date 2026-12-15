import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import SuggestedTargets from './SuggestedTargets';
import { goalsApi } from '../goalsApi';
import { TOAST } from '../../../../ui/overlay/Toast';

// targets-suggest-v1 T2 - the Suggested block on Settings › Plan: one row a measure with the plan file's figure, the
// suggested figure and its tag; "why" opens the arithmetic; "Use this" asks the server, shows its confirm text and
// only then writes; the toast's Undo undoes the event; a member reads and has no button.
const line = (key, label, suggested, file, tag, arithmetic, extra = {}) => ({ key, label, suggested, file, tag, arithmetic, column: ['lives_signed_total', 'emails_delivered', 'first_meetings'].includes(key) ? key : null, ...extra });
const BODY = {
  week_start: '2026-12-14', today: '2026-12-14', target_row: { label: 'Ramp', week_start: '2026-12-14', quarter: 'Dec 2026' }, goal: { value: 2400000, label: 'W52', week_start: '2027-12-20' }, covered: 0, remaining: 2400000, weeks_left: 51,
  rate_weeks: 8, window: { from: '2026-10-19', to: '2026-12-13' }, tags: { measured: 'measured', model: 'model · from the plan file' }, words: { suggested: 'from Prospector’s rates', file: 'the plan file' },
  order: ['lives_signed_total', 'first_meetings', 'emails_delivered', 'replies', 'linkedin_tasks'],
  measures: {
    lives_signed_total: line('lives_signed_total', 'Covered lives signed', 47059, 47059, null, '2,400,000 − 0 = 2,400,000 over 51 weeks = 47,059 signed lives/week'),
    first_meetings: line('first_meetings', 'First meetings (companies)', 6.5, 4, 'model · from the plan file', '142,604 ÷ 21,939 lives per meeting, model · from the plan file (nothing to measure in 8 closed weeks) = 6.5 first meetings/week'),
    emails_delivered: line('emails_delivered', 'Emails delivered', 240, 300, 'measured', '6 × 40 measured emails per meeting (40 emails ÷ 1 first meetings, 8 closed weeks) = 240 emails delivered/week'),
    replies: line('replies', 'Replies', 24, null, 'measured', '240 × 10 % measured reply rate (4 replies ÷ 40 emails, 8 closed weeks) = 24 replies/week', { file_text: 'no figure in the plan file' }),
    linkedin_tasks: line('linkedin_tasks', 'LinkedIn tasks', 150, 150, null, 'no rate — the plan file’s 150 stands', { no_rate: true }),
  },
};
const PLAN = { week_start: '2026-12-14', unchanged: false, skipped: [], title: 'Set this week’s emails delivered target to 240 (was 300). Undo for 8 s.', rows: [{ key: 'emails_delivered', title: 'Emails delivered', kind: 'measured', from: '300', to: '240' }],
  confirm: { measures: ['emails_delivered'], values: { emails_delivered: 240 }, expect: { emails_delivered: 300 } } };
afterEach(() => jest.restoreAllMocks());
const row = key => document.querySelector(`[data-suggested-targets] [data-row="${key}"]`);
const cells = key => ['file', 'suggested', 'tag'].map(c => row(key).querySelector(`[data-row-${c}]`).textContent);
const shown = async () => { await waitFor(() => expect(row('emails_delivered')).toBeTruthy()); };

test('the Suggested column: the plan file, the suggestion and its tag on every row; the head says the goal and the window', async () => {
  jest.spyOn(goalsApi, 'targetsSuggest').mockResolvedValue(BODY);
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  expect(document.querySelector('[data-suggest-head]').textContent).toBe('Week of Dec 14 · the plan file’s row Ramp. Year goal 2,400,000 covered lives − 0 to date = 2,400,000 over 51 target weeks. Measured rates are read over the 8 closed weeks Oct 19 – Dec 13.');
  expect(cells('lives_signed_total')).toEqual(['The plan file47,059', 'Suggested47,059', 'the year goal']);
  expect(cells('first_meetings')).toEqual(['The plan file4', 'Suggested6.5', 'model · from the plan file']);
  expect(cells('emails_delivered')).toEqual(['The plan file300', 'Suggested240', 'measured']);
  expect(cells('replies')).toEqual(['The plan file—', 'Suggested24', 'measured']);
  expect(cells('linkedin_tasks')).toEqual(['The plan file150', 'Suggested—', 'no rate']);
  expect(['lives_signed_total', 'first_meetings', 'emails_delivered', 'replies', 'linkedin_tasks'].map(k => !!within(row(k)).queryByRole('button', { name: 'Use this' }))).toEqual([false, true, true, false, false]);
  expect(screen.getByRole('button', { name: 'Use all' })).toBeTruthy();
});

test('why opens a Popover with the row’s arithmetic, word for word', async () => {
  jest.spyOn(goalsApi, 'targetsSuggest').mockResolvedValue(BODY);
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  const why = within(row('emails_delivered')).getByRole('button', { name: 'why ▸' });
  expect(why.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(why);
  const pop = document.querySelector('[data-suggest-why="emails_delivered"]');
  expect(pop.getAttribute('aria-label')).toBe('Why Emails delivered');
  expect(pop.textContent).toBe('6 × 40 measured emails per meeting (40 emails ÷ 1 first meetings, 8 closed weeks) = 240 emails delivered/week');
  expect(why.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(within(row('linkedin_tasks')).getByRole('button', { name: 'why ▸' }));
  expect(document.querySelector('[data-suggest-why="linkedin_tasks"]').textContent).toBe('no rate — the plan file’s 150 stands');
});

test('Use this: plan → the confirm card’s text → act; nothing is written before Confirm; the toast’s Undo undoes the event', async () => {
  jest.spyOn(goalsApi, 'targetsSuggest').mockResolvedValue(BODY);
  const plan = jest.spyOn(goalsApi, 'planTargetsSuggest').mockResolvedValue(PLAN);
  const act = jest.spyOn(goalsApi, 'actTargetsSuggest').mockResolvedValue({ week_start: '2026-12-14', applied: true, event: { id: 'ev1' } });
  const undo = jest.spyOn(goalsApi, 'undoWeeklyImport').mockResolvedValue({ undone: 'ev1' });
  const toasts = []; const on = e => toasts.push(e.detail); window.addEventListener(TOAST, on);
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  fireEvent.click(within(row('emails_delivered')).getByRole('button', { name: 'Use this' }));
  const card = await waitFor(() => { const c = document.querySelector('[data-suggest-confirm]'); expect(c).toBeTruthy(); return c; });
  expect(plan).toHaveBeenCalledWith('b1', { measures: ['emails_delivered'] });
  expect(within(card).getByText('Set this week’s emails delivered target to 240 (was 300). Undo for 8 s.')).toBeTruthy();
  expect(act).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole('button', { name: /Use this/ }));
  await waitFor(() => expect(toasts.length).toBe(1));
  expect(act).toHaveBeenCalledWith('b1', PLAN.confirm);
  expect([toasts[0].text, toasts[0].ms, typeof toasts[0].undo]).toEqual(['This week’s emails delivered target: 300 → 240.', 8000, 'function']);
  expect(document.querySelector('[data-suggest-confirm]')).toBeNull();
  await toasts[0].undo();
  expect(undo).toHaveBeenCalledWith('b1', 'ev1');
  expect(toasts[1].text).toBe('Undone. The targets are as the plan file had them.');
  window.removeEventListener(TOAST, on);
});

test('Cancel writes nothing; Use all sends every row that differs; a refusal is said', async () => {
  jest.spyOn(goalsApi, 'targetsSuggest').mockResolvedValue(BODY);
  const many = { ...PLAN, title: 'Set 2 of this week’s targets from Prospector’s rates. Undo for 8 s.', rows: [{ key: 'first_meetings', title: 'First meetings (companies)', kind: 'model · from the plan file', from: '4', to: '6.5' }, PLAN.rows[0]] };
  const plan = jest.spyOn(goalsApi, 'planTargetsSuggest').mockResolvedValue(many);
  const act = jest.spyOn(goalsApi, 'actTargetsSuggest').mockRejectedValue(new Error('The suggestion moved since you looked - reload'));
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  fireEvent.click(screen.getByRole('button', { name: 'Use all' }));
  const card = await waitFor(() => { const c = document.querySelector('[data-suggest-confirm]'); expect(c).toBeTruthy(); return c; });
  expect(plan).toHaveBeenCalledWith('b1', { measures: ['first_meetings', 'emails_delivered'] });
  expect([...card.querySelectorAll('li')].map(li => li.textContent)).toEqual(['First meetings (companies) · model · from the plan file4 → 6.5', 'Emails delivered · measured300 → 240']);
  fireEvent.click(within(card).getByRole('button', { name: /Cancel/ }));
  expect(document.querySelector('[data-suggest-confirm]')).toBeNull();
  expect(act).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Use all' }));
  await waitFor(() => expect(document.querySelector('[data-suggest-confirm]')).toBeTruthy());
  fireEvent.click(within(document.querySelector('[data-suggest-confirm]')).getByRole('button', { name: /Use all/ }));
  await waitFor(() => expect(screen.getByText('The suggestion moved since you looked - reload')).toBeTruthy());
});

test('a member reads the column and has no button; no target row for the week = no button for the owner either', async () => {
  jest.spyOn(goalsApi, 'targetsSuggest').mockResolvedValue(BODY);
  const { unmount } = render(<SuggestedTargets businessId="b1" isOwner={false} />);
  await shown();
  expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Use all' })).toBeNull();
  expect(document.querySelector('[data-suggest-head]').textContent).toMatch(/The workspace owner sets the targets\.$/);
  expect(within(row('emails_delivered')).getByRole('button', { name: 'why ▸' })).toBeTruthy();
  unmount();
  goalsApi.targetsSuggest.mockResolvedValue({ ...BODY, target_row: null });
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
  expect(document.querySelector('[data-suggest-head]').textContent).toMatch(/the plan file has no row for this week/);
});
