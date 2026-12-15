import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import SuggestedTargets from './SuggestedTargets';
import { goalsApi } from '../goalsApi';
import { TOAST } from '../../../../ui/overlay/Toast';

// targets-suggest-v1 T2 - the Suggested block on Settings › Plan: one row a measure with this week's target, the
// figure at the plan file's rates (the one "Use this" writes) and what today's rates imply (read-only, tagged, with
// the capacity multiple on emails); "why" opens both arithmetics; "Use this" asks the server, shows its confirm text
// and only then writes; the toast's Undo undoes the event; a member reads and has no button.
const line = (key, label, suggested, file, tag, arithmetic, today = null, extra = {}) => ({ key, label, suggested, file, tag, arithmetic, today: today || { value: suggested, tag, arithmetic }, column: ['lives_signed_total', 'emails_delivered', 'first_meetings'].includes(key) ? key : null, ...extra });
const MODEL = 'model · from the plan file';
const BODY = {
  week_start: '2026-12-14', today: '2026-12-14', target_row: { label: 'Ramp', week_start: '2026-12-14', quarter: 'Dec 2026' }, goal: { value: 2400000, label: 'W52', week_start: '2027-12-20' }, covered: 0, remaining: 2400000, weeks_left: 51,
  rate_weeks: 8, window: { from: '2026-10-19', to: '2026-12-13' }, tags: { measured: 'measured', model: 'model · from the plan file' }, words: { suggested: 'at the plan file’s rates', today: 'at Prospector’s rates today', file: 'the plan file' }, gap: { times: 29.6, text: 'at today’s rates the plan needs 29.6× the emails' },
  order: ['lives_signed_total', 'first_meetings', 'emails_delivered', 'replies', 'linkedin_tasks'],
  measures: {
    lives_signed_total: line('lives_signed_total', 'Covered lives signed', 47059, 47059, null, '2,400,000 − 0 = 2,400,000 over 51 weeks = 47,059 signed lives/week'),
    first_meetings: line('first_meetings', 'First meetings (companies)', 6.5, 4, MODEL, '142,604 ÷ 21,939 lives per meeting, model · from the plan file = 6.5 first meetings/week',
      { value: 17.8, tag: 'model · too few to measure (4 of 5)', arithmetic: '390,000 ÷ 21,939 lives per meeting, model · too few to measure (4 of 5) = 17.8 first meetings/week' }),
    emails_delivered: line('emails_delivered', 'Emails delivered', 240, 300, MODEL, '6.5 × 37 emails per meeting, model · from the plan file = 240 emails delivered/week',
      { value: 7092, tag: 'measured', arithmetic: '17.8 × 398 measured emails per meeting (1,990 emails ÷ 5 first meetings, 8 closed weeks) = 7,092 emails delivered/week', capacity: { cap: 1500, times: 4.7, text: '4.7× the week’s capacity' } }),
    replies: line('replies', 'Replies', null, null, null, 'not suggested: no reply rate: no figure in the plan file',
      { value: 24, tag: 'measured', arithmetic: '240 × 10 % measured reply rate (4 replies ÷ 40 emails, 8 closed weeks) = 24 replies/week' }, { file_text: 'no figure in the plan file' }),
    linkedin_tasks: line('linkedin_tasks', 'LinkedIn tasks', 150, 150, null, 'no rate — the plan file’s 150 stands', null, { no_rate: true }),
  },
};
const PLAN = { week_start: '2026-12-14', unchanged: false, skipped: [], title: 'Set this week’s emails delivered target to 240 (was 300). Undo for 8 s.', rows: [{ key: 'emails_delivered', title: 'Emails delivered', kind: MODEL, from: '300', to: '240' }],
  confirm: { measures: ['emails_delivered'], values: { emails_delivered: 240 }, expect: { emails_delivered: 300 } } };
afterEach(() => jest.restoreAllMocks());
const row = key => document.querySelector(`[data-suggested-targets] [data-row="${key}"]`);
const cells = key => ['file', 'suggested', 'today'].map(c => row(key).querySelector(`[data-row-${c}]`).textContent);
const shown = async () => { await waitFor(() => expect(row('emails_delivered')).toBeTruthy()); };

test('two columns on every row: this week’s target, the figure at the plan file’s rates, what today’s rates imply with its tag; Use this only writes the first', async () => {
  jest.spyOn(goalsApi, 'targetsSuggest').mockResolvedValue(BODY);
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  expect(document.querySelector('[data-suggest-head]').textContent).toBe('Week of Dec 14 · the plan file’s row Ramp. Year goal 2,400,000 covered lives − 0 to date = 2,400,000 over 51 target weeks. Measured rates are read over the 8 closed weeks Oct 19 – Dec 13. “Use” writes the figure at the plan file’s rates; today’s rates are read-only.');
  expect(cells('lives_signed_total')).toEqual(['this week’s target 47,059', 'At the plan file’s rates47,059', 'What today’s rates imply47,059the year goal']);
  expect(cells('first_meetings')).toEqual(['this week’s target 4', 'At the plan file’s rates6.5', 'What today’s rates imply17.8model · too few to measure (4 of 5)']);
  expect(cells('emails_delivered')).toEqual(['this week’s target 300', 'At the plan file’s rates240', 'What today’s rates imply7,092measured · 4.7× the week’s capacity']);
  expect(cells('replies')).toEqual(['this week’s target not set', 'At the plan file’s rates—', 'What today’s rates imply24measured']);
  expect(cells('linkedin_tasks')).toEqual(['no rate · this week’s target 150', 'At the plan file’s rates—', 'What today’s rates imply—']);
  expect(['lives_signed_total', 'first_meetings', 'emails_delivered', 'replies', 'linkedin_tasks'].map(k => !!within(row(k)).queryByRole('button', { name: 'Use this' }))).toEqual([false, true, true, false, false]);
  expect(document.querySelectorAll('[data-row-today] button').length).toBe(0);
  expect(screen.getByRole('button', { name: 'Use all' })).toBeTruthy();
});

test('why opens a Popover with both arithmetics, word for word; one arithmetic when the columns share it', async () => {
  jest.spyOn(goalsApi, 'targetsSuggest').mockResolvedValue(BODY);
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  const why = within(row('emails_delivered')).getByRole('button', { name: 'why ▸' });
  expect(why.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(why);
  const pop = document.querySelector('[data-suggest-why="emails_delivered"]');
  expect(pop.getAttribute('aria-label')).toBe('Why Emails delivered');
  expect(pop.querySelector('[data-why-plan]').textContent).toBe('6.5 × 37 emails per meeting, model · from the plan file = 240 emails delivered/week');
  expect(pop.querySelector('[data-why-today]').textContent).toBe('17.8 × 398 measured emails per meeting (1,990 emails ÷ 5 first meetings, 8 closed weeks) = 7,092 emails delivered/week · 4.7× the week’s capacity');
  expect(pop.textContent).toMatch(/^at the plan file’s rates6\.5 × .*at Prospector’s rates today17\.8 × /);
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
  const many = { ...PLAN, title: 'Set 2 of this week’s targets at the plan file’s rates. Undo for 8 s.', rows: [{ key: 'first_meetings', title: 'First meetings (companies)', kind: 'model · from the plan file', from: '4', to: '6.5' }, PLAN.rows[0]] };
  const plan = jest.spyOn(goalsApi, 'planTargetsSuggest').mockResolvedValue(many);
  const act = jest.spyOn(goalsApi, 'actTargetsSuggest').mockRejectedValue(new Error('The suggestion moved since you looked - reload'));
  render(<SuggestedTargets businessId="b1" isOwner />);
  await shown();
  fireEvent.click(screen.getByRole('button', { name: 'Use all' }));
  const card = await waitFor(() => { const c = document.querySelector('[data-suggest-confirm]'); expect(c).toBeTruthy(); return c; });
  expect(plan).toHaveBeenCalledWith('b1', { measures: ['first_meetings', 'emails_delivered'] });
  expect([...card.querySelectorAll('li')].map(li => li.textContent)).toEqual(['First meetings (companies) · model · from the plan file4 → 6.5', 'Emails delivered · model · from the plan file300 → 240']);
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
