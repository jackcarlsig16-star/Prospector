import { useState } from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import List from './TodayList';
import TodayFixes from './TodayFixes';
import { ToastHost } from '../../../../ui/overlay/Toast';
import { goalsApi } from '../goalsApi';
import { scoutApi } from '../../../scout/scoutApi';
import { dueWords, doneWords, nextMonday, snoozeChoices, bulkDates, scoutRow, todayQuery, SOURCE, queueWork, readLine } from './todayRows';

// actions-v2 Stage 2 - the Today list, one test per state of the mockups: the groups and their rows, the overdue
// fold, Everything else collapsed, chips / source / search, the five strip, the check circle and the ⋯ menu through
// Scout's plan -> act -> undo, the bulk-date card, the empty states, the Viewer, the phone list, and Fix the list.
// Made-up rows; names, titles and companies only - no address or phone anywhere.
jest.mock('../goalsApi', () => ({ ...jest.requireActual('../goalsApi'), goalsApi: { today: jest.fn(), todayWork: jest.fn(), planLines: jest.fn(), leverDone: jest.fn(), undoTodoEvent: jest.fn() } }));
jest.mock('./NoteReview', () => ({ noteId, extractNow, onAccepted, onClose }) => <div data-review-stub>{noteId} · {extractNow ? 'extract now' : 'review'}<button type="button" onClick={() => onAccepted(1, { title: 'Northwind weekly' }, {})}>stub accept</button><button type="button" onClick={onClose}>stub close</button></div>);
jest.mock('../compose/WriteEmail', () => ({ target, onClose }) => <div data-write-stub data-kind={target.kind} data-key={target.key} data-verb={target.verb}>{target.title} · {target.company}{target.onDone && <button type="button" onClick={() => { onClose(); target.onDone(); }}>stub copy + mark done</button>}<button type="button" onClick={onClose}>stub close</button></div>);
jest.mock('../../../scout/scoutApi', () => ({ scoutApi: { plan: jest.fn(), act: jest.fn(), undo: jest.fn() } }));

const TODAY = '2026-11-19';
const co = (name, extra = {}) => ({ type: 'employer', id: `00000000-0000-4000-8000-${name.length.toString().padStart(12, '0')}`, key: 'k', name, score: 72, band: 'P1', pinned: false, visits_7d: 0, ...extra });
let n = 0;
const row = (text, extra = {}) => ({ key: `todo:t${++n}`, kind: 'todo', id: `t${n}`, text, company: null, person: null, owner_user_id: 'u1', owner: 'Jack', due: null, overdue: false, late_days: 0, source: 'manual', verb: 'next_steps', virtual: false, rank: n, ...extra });
const GROUP = (id, label, note, rows, extra = {}) => ({ id, label, note, n: rows.length, collapsed: id === 'rest', fold: null, rows, ...extra });
const view = (over = {}) => {
  n = 0;
  const due = [
    row('Old overdue A', { due: '2026-10-10', overdue: true, late_days: 40, folded: true }),
    row('Send the benefits one-pager', { due: '2026-11-16', overdue: true, late_days: 3, folded: false, company: co('Northrop Grumman', { pinned: true }), source: 'call_notes', verb: 'draft_email' }),
    row('Confirm the December demo time', { due: TODAY }),
  ];
  const top = [row('Email the People team', { due: '2026-11-20', company: co('Cloudflare', { score: 65 }), person: { key: 'prospect:p1', name: 'Dana Mayer', title: 'VP People', heat: 48, heat_band: 'hot' }, verb: 'next_steps' }), row('Find the benefits lead', { company: co('Flowserve'), verb: 'find_people', owner_user_id: null, owner: null })];
  const visited = [row('Follow up after the pricing visit', { company: co('Qubika', { band: 'P2', score: 56, visits_7d: 4 }), verb: 'next_steps' })];
  const reply = [{ ...row('Reply to Crys Pringle', { verb: 'draft_reply', source: 'reply', person: { key: 'prospect:p2', name: 'Crys Pringle', title: null, heat: 108, heat_band: 'hot' }, company: { type: null, id: null, name: 'Solid Co' }, replied_at: '2026-11-17T10:00:00Z' }), key: 'reply:prospect:p2', kind: 'reply', id: null, virtual: true },
    { ...row('Waiting on Pat: the signed MSA', { source: 'waiting', owner_user_id: null, owner: null }), kind: 'waiting' }];
  const rest = [row('Draft the partner recap'), row('Read the S-1')];
  return {
    today: TODAY, rule: '1 due today or overdue · 2 at a pinned or P1 company.', strip: [], five: { used: 0, max: 5 }, badge: 5, members: [{ id: 'u1', name: 'Jack Zz' }, { id: 'u2', name: 'Cyrus Yy' }],
    counts: { shown: 10, mine: 10, team: 22, overdue: 2, undated: 6, snoozed: 1, open_todos: 20, sources: {} }, verbs: {},
    groups: [GROUP('due', 'Due and overdue', 'due today or earlier, earliest first', due, { fold: { overdue: 2, hidden: 1, oldest_days: 40 } }), GROUP('top', 'Pinned or P1 company', 'the company is pinned or in the top band', top), GROUP('visited', 'Visited this week', 'on the site in 7 days', visited), GROUP('reply', 'Waiting on a reply', 'they wrote back', reply), GROUP('rest', 'Everything else', 'no date, no ranked company · newest first', rest)],
    ...over,
  };
};
const lookup = id => ({ first: id === 'u1' ? 'Jack' : 'Cyrus', color: 'rgb(111, 140, 240)' });
// Whose to-dos is the header switch's (GoalsTab); here a holder stands in for it.
function TodayList(props) { const [owner, setOwner] = useState(props.canEdit ? 'me' : 'team'); return <List owner={owner} onOwner={setOwner} {...props} />; }
const show = async (props = {}) => { const r = render(<TodayList businessId="b1" canEdit lookup={lookup} {...props} />); await waitFor(() => expect(document.querySelector('[data-today-count]')).not.toBeNull()); return r; };
const rowOf = text => screen.getByText(text).closest('[data-today-row]');
const CARD = (verb, rows) => ({ plan_id: 'pl1', verb, rows: rows.map(t => ({ key: t, kind: 'task', title: t, from: 'open', to: 'done', skipped: null, note: null })), summary: { will: rows.length, skipped: 0 }, to: null, when: null });
const ACTED = (rows, line) => ({ plan_id: 'pl1', rows: rows.map(t => ({ key: t, title: t, ok: true, error: null })), done: rows.length, failed: 0, line, can_undo: true });
beforeEach(() => { jest.clearAllMocks(); goalsApi.today.mockResolvedValue(view()); goalsApi.planLines.mockResolvedValue([]); try { localStorage.clear(); } catch { /* none */ } });

test('model: due words, done lines, dates, the nine sources, the query', () => {
  expect(dueWords({ kind: 'todo', overdue: true, late_days: 3 }, TODAY)).toEqual({ text: '3 d late', tone: 'bad' });
  expect(dueWords({ kind: 'todo', due: TODAY }, TODAY)).toEqual({ text: 'Today', tone: 'text' });
  expect(dueWords({ kind: 'todo', due: '2026-11-20' }, TODAY)).toEqual({ text: 'Fri Nov 20', tone: 'muted' });
  expect(dueWords({ kind: 'reply', replied_at: '2026-11-17T10:00:00Z' }, TODAY).text).toBe('replied Nov 17');
  expect(dueWords({ kind: 'todo', due: null }, TODAY)).toBeNull();
  expect(nextMonday(TODAY)).toBe('2026-11-23');
  expect(snoozeChoices(TODAY)).toEqual([['Tomorrow', '2026-11-20'], ['Monday', '2026-11-23'], ['1 week', '2026-11-26']]);
  expect(bulkDates(TODAY)).toEqual(['2026-11-20', '2026-11-23', '2026-11-27']);
  const res = titles => ({ rows: titles.map(t => ({ title: t, ok: true })), line: 'server line' });
  expect(doneWords('task_done', res(['Send it']))).toBe('Done: Send it.');
  expect(doneWords('snooze', res(['Find the lead']), { date: '2026-11-23' })).toBe('Snoozed until Mon Nov 23: Find the lead.');
  expect(doneWords('assign', res(['Email them']), { ownerName: 'Cyrus' })).toBe('Email them is now Cyrus’s.');
  expect(doneWords('task_drop', res(['Draft it']))).toBe('Dropped: Draft it.');
  expect(doneWords('task_due', res(['a', 'b', 'c']), { date: '2026-11-20' })).toBe('Dated 3 to-dos Fri Nov 20.');
  expect(doneWords('task_done', { ...res(['a']), failed: 1 })).toBe('server line');
  expect(Object.keys(SOURCE)).toHaveLength(9);
  expect(scoutRow({ kind: 'reply', person: { key: 'prospect:p2', name: 'Crys Pringle' }, company: { id: null } })).toEqual({ entity: 'people', id: 'prospect:p2', title: 'Crys Pringle', company: null });
  expect(todayQuery({ owner: 'me', chip: 'overdue', source: 'reply', q: 'x' })).toEqual({ owner: 'me', chips: 'overdue', source: 'reply', q: 'x' });
  expect(todayQuery({ owner: 'team', chip: null, source: '', q: '' })).toEqual({});
  expect(todayQuery({ owner: 'u2', chip: null, source: '', q: '' })).toEqual({ owner: 'u2' });
});

test('the list: five group headers with counts, a row once with its rank, company pill + pin + visits, person + heat, owner, due, From glyph and the verb', async () => {
  await show();
  expect(goalsApi.today).toHaveBeenCalledWith('b1', { owner: 'me' });
  expect([...document.querySelectorAll('tr[data-today-group]')].map(g => g.getAttribute('data-today-group'))).toEqual(['due', 'top', 'visited', 'reply', 'rest']);
  expect(document.querySelector('tr[data-today-group="due"]')).toHaveTextContent('Due and overdue3due today or earlier');
  const r = rowOf('Send the benefits one-pager');
  expect(r).toHaveTextContent('2'); expect(r).toHaveTextContent('Northrop Grumman'); expect(r).toHaveTextContent('P172'); expect(r).toHaveTextContent('3 d late');
  expect(within(r).getByRole('img', { name: 'Pinned company' })).toBeInTheDocument();
  expect(within(r).getByRole('img', { name: 'From: Call notes' })).toBeInTheDocument();
  expect(r.querySelector('[data-today-verb="draft_email"]')).toHaveTextContent('Draft email');
  expect(within(r).getByRole('link', { name: 'Northrop Grumman' }).getAttribute('href')).toMatch(/open=employer-/);
  const p = rowOf('Email the People team');
  expect(p).toHaveTextContent('Dana Mayer'); expect(p.querySelector('[data-heat-band="hot"]')).toHaveTextContent('Hot 48'); expect(p).toHaveTextContent('Fri Nov 20');
  expect(rowOf('Follow up after the pricing visit')).toHaveTextContent('4 page views');
  expect(rowOf('Find the benefits lead')).toHaveTextContent('Unassigned');
  expect(rowOf('Reply to Crys Pringle')).toHaveTextContent('replied Nov 17');
  expect(screen.getByText('Showing', { exact: false })).toHaveTextContent('Showing 10 of 22 open · ranked for you, not sortable');
  // facade-v1 Stage 2: the rule is behind "How this is ranked ⓘ" (the built Popover), not a block under the list
  expect(screen.queryByRole('region', { name: 'How this is ranked' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /How this is ranked/ }));
  expect(screen.getByRole('dialog', { name: 'How this is ranked' })).toHaveTextContent('1 due today or overdue');
  // the paid dot on every verb that spends a Claude call
  expect(r.querySelector('[data-today-verb="draft_email"] [data-paid]')).not.toBeNull();
  expect(r.querySelector('[data-today-verb="draft_email"]')).toHaveAccessibleName('Draft email: Send the benefits one-pager, uses a Claude call');
  expect(document.querySelector('table').textContent).not.toMatch(/@/);
});

test('the overdue fold and Everything else: old overdue rows wait behind "Show all n overdue"; the last group opens on a click', async () => {
  await show();
  expect(screen.queryByText('Old overdue A')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Show all 2 overdue · oldest is 40 d late/ }));
  expect(screen.getByText('Old overdue A')).toBeInTheDocument();
  expect(screen.queryByText('Draft the partner recap')).toBeNull();
  const toggle = screen.getByRole('button', { name: /Everything else/ });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(screen.getByText('Draft the partner recap')).toBeInTheDocument();
});

test('chips, source and search re-read the list from the server; an empty group that is not "Visited" still shows its header', async () => {
  await show();
  expect(screen.getByRole('button', { name: /Mine 10/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /Overdue 2/ }).querySelector('b')).toHaveClass('td-gap');
  fireEvent.click(screen.getByRole('button', { name: /Team 22/ }));
  await waitFor(() => expect(goalsApi.today).toHaveBeenLastCalledWith('b1', {}));
  fireEvent.click(screen.getByRole('button', { name: /Undated 6/ }));
  await waitFor(() => expect(goalsApi.today).toHaveBeenLastCalledWith('b1', { chips: 'undated' }));
  expect(document.querySelector('[data-today] select')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Source: All/ }));
  fireEvent.click(within(screen.getByRole('listbox', { name: 'Source' })).getByRole('option', { name: 'Call notes' }));
  await waitFor(() => expect(goalsApi.today).toHaveBeenLastCalledWith('b1', { chips: 'undated', source: 'call_notes' }));
  jest.useFakeTimers();
  fireEvent.change(screen.getByLabelText('Search to-dos'), { target: { value: 'cloud' } });
  act(() => { jest.advanceTimersByTime(300); });
  jest.useRealTimers();
  await waitFor(() => expect(goalsApi.today).toHaveBeenLastCalledWith('b1', { chips: 'undated', source: 'call_notes', q: 'cloud' }));
});

test('the check circle: one row planned and acted in one go through Scout, the done line with Undo, the list re-read', async () => {
  scoutApi.plan.mockResolvedValue(CARD('task_done', ['Confirm the December demo time']));
  scoutApi.act.mockResolvedValue(ACTED(['Confirm the December demo time'], 'Marked done 1'));
  scoutApi.undo.mockResolvedValue({ line: 'undone', rows: [] });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Done: Confirm the December demo time' }));
  await waitFor(() => expect(scoutApi.act).toHaveBeenCalledWith({ plan_id: 'pl1' }));
  expect(scoutApi.plan).toHaveBeenCalledWith({ scope: 'b1', verb: 'task_done', rows: [{ entity: 'todos', id: 't3', title: 'Confirm the December demo time' }], keys: ['todos:t3'], args: {}, text: '' });
  const toast = await screen.findByText('Done: Confirm the December demo time.');
  expect(toast.closest('[data-today-toast]')).toHaveAttribute('data-today-toast', 'done');
  expect(goalsApi.today).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: /Undo 10 s/ }));
  await waitFor(() => expect(scoutApi.undo).toHaveBeenCalledWith({ plan_id: 'pl1' }));
  expect(await screen.findByText('Undone.')).toBeInTheDocument();
  expect(goalsApi.today).toHaveBeenCalledTimes(3);
});

test('the ⋯ menu changes in place: Reassign lists the members, Snooze and Due list days and a date field, Drop is last; each is a Scout verb; "Set date" opens Due', async () => {
  scoutApi.plan.mockResolvedValue(CARD('snooze', ['Email the People team']));
  scoutApi.act.mockResolvedValue(ACTED(['Email the People team'], 'Snoozed 1'));
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'More for Email the People team' }));
  const menu = screen.getByRole('menu');
  expect(within(menu).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['ReassignJack', 'Snooze', 'DueFri Nov 20', 'Open Cloudflare', 'Drop']);
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Snooze/ }));
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['TomorrowFri Nov 20', 'MondayMon Nov 23', '1 weekThu Nov 26']);
  expect(screen.getByLabelText('Pick a date')).toHaveAttribute('type', 'date');
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Monday/ }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenCalledWith(expect.objectContaining({ verb: 'snooze', args: { date: '2026-11-23' }, keys: ['todos:t4'] })));
  expect(await screen.findByText('Snoozed until Mon Nov 23: Email the People team.')).toBeInTheDocument();
  expect(screen.queryByRole('menu')).toBeNull();
  // reassign
  scoutApi.plan.mockResolvedValue(CARD('assign', ['Email the People team']));
  fireEvent.click(screen.getByRole('button', { name: 'More for Email the People team' }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Reassign/ }));
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Jacknow', 'Cyrus', 'Unassigned']);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Cyrus' }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenLastCalledWith(expect.objectContaining({ verb: 'assign', args: { owner_user_id: 'u2' } })));
  expect(await screen.findByText('Email the People team is now Cyrus’s.')).toBeInTheDocument();
  // Set date on an undated row opens the Due list
  fireEvent.click(within(rowOf('Find the benefits lead')).getByRole('button', { name: 'Set date' }));
  expect(document.querySelector('[data-today-menu]')).toHaveAttribute('data-today-menu', 'due');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  // a reply nobody answers: Add to-do; a waiting row has no menu and no check
  scoutApi.plan.mockResolvedValue(CARD('reply_todos', ['Crys Pringle']));
  fireEvent.click(screen.getByRole('button', { name: 'More for Reply to Crys Pringle' }));
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Add to-do']);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Add to-do' }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenLastCalledWith(expect.objectContaining({ verb: 'reply_todos', rows: [{ entity: 'people', id: 'prospect:p2', title: 'Crys Pringle', company: null }] })));
  // a waiting row is read-only (R8): its verb opens the panel, nothing else
  expect(within(rowOf('Waiting on Pat: the signed MSA')).getAllByRole('button').map(b => b.className)).toEqual(['td-vb']);
  expect(within(rowOf('Reply to Crys Pringle')).queryByRole('button', { name: /^Done/ })).toBeNull();
});

test('a refusal says why and writes nothing; the bulk date card under Undated shows Scout\'s confirm card with every row before anything is written', async () => {
  scoutApi.plan.mockResolvedValueOnce({ cant: { reason: 'that to-do is no longer open', pills: [] } });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Done: Confirm the December demo time' }));
  expect(await screen.findByText('that to-do is no longer open')).toBeInTheDocument();
  expect(scoutApi.act).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Undated 6/ }));
  const card = await waitFor(() => { const c = document.querySelector('[data-today-datecard]'); expect(c).not.toBeNull(); return c; });
  expect(card).toHaveTextContent('Set a date on 4 of these');
  scoutApi.plan.mockResolvedValue({ ...CARD('task_due', ['Find the benefits lead', 'Follow up after the pricing visit', 'Confirm']), to: '2026-11-20' });
  scoutApi.act.mockResolvedValue(ACTED(['a', 'b', 'c'], 'Moved 3 of 3'));
  fireEvent.click(within(card).getByRole('button', { name: 'Fri Nov 20' }));
  const confirm = await waitFor(() => { const c = document.querySelector('[data-today-card] [data-scout-confirm]'); expect(c).not.toBeNull(); return c; });
  expect(document.querySelectorAll('[data-scout-card-row]')).toHaveLength(3);
  expect(scoutApi.act).not.toHaveBeenCalled();
  expect(scoutApi.plan).toHaveBeenLastCalledWith(expect.objectContaining({ verb: 'task_due', args: { date: '2026-11-20' } }));
  fireEvent.click(confirm);
  expect(await screen.findByText('Dated 3 to-dos Fri Nov 20.')).toBeInTheDocument();
});

test('the five strip shows only when slots exist, folds and remembers; empty states: nothing ranked, nothing matching', async () => {
  goalsApi.today.mockResolvedValue(view({ strip: [{ slot: 1, id: 'c1', text: 'Send the benefits one-pager', company: 'Northrop Grumman', due: '2026-11-16', late_days: 3 }, { slot: 2, id: 'c2', text: 'Book two meetings', company: null, due: null, late_days: 0 }], five: { used: 2, max: 5 } }));
  const first = await show();
  const strip = screen.getByLabelText('This week’s five');
  // facade-v1 board C: ONE line - n of 5 set · each to-do; its company · due on hover
  expect(strip).toHaveTextContent('2 of 5 set· Send the benefits one-pager· Book two meetings');
  expect(strip.querySelector('[data-today-slot="1"]')).toHaveAttribute('title', 'Northrop Grumman · 3 d late');
  expect(strip.querySelector('[data-today-slot="2"]')).toHaveAttribute('title', 'no company · no date');
  fireEvent.click(within(strip).getByRole('button', { name: 'Hide' }));
  expect(strip.querySelector('[data-today-slot]')).toBeNull();
  expect(localStorage.getItem('prospector_today_strip')).toBe('0');
  first.unmount();
  const v = view(); v.groups = v.groups.map(g => (g.id === 'rest' ? g : { ...g, n: 0, rows: [], fold: null }));
  goalsApi.today.mockResolvedValue(v);
  const second = await show();
  expect(screen.queryByLabelText('This week’s five')).toBeNull();
  expect(document.querySelector('[data-today-empty="ranked"]')).toHaveTextContent('Nothing due, nothing ranked.You have 2 undated to-dos in Everything else.');
  second.unmount();
  const none = view(); none.groups = none.groups.map(g => ({ ...g, n: 0, rows: [], fold: null })); none.counts.shown = 0;
  goalsApi.today.mockResolvedValue(none);
  await show();
  fireEvent.click(screen.getByRole('button', { name: /Overdue/ }));
  await waitFor(() => expect(document.querySelector('[data-today-empty="none"]')).toHaveTextContent('No to-dos match.'));
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  await waitFor(() => expect(goalsApi.today).toHaveBeenLastCalledWith('b1', { owner: 'me' }));
});

test('Viewer: the same list on Team, with no check circle, no ⋯, no verb column and no date card', async () => {
  await show({ canEdit: false });
  expect(goalsApi.today).toHaveBeenCalledWith('b1', {});
  expect(document.querySelector('[data-today-viewer]')).not.toBeNull();
  expect(screen.queryByRole('button', { name: /^Done:/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
  expect(document.querySelector('[data-today-verb]')).toBeNull();
  expect(screen.queryByText('Scout can')).toBeNull();
  expect(within(rowOf('Find the benefits lead')).queryByRole('button', { name: 'Set date' })).toBeNull();
  expect(document.querySelectorAll('thead th')).toHaveLength(7);
});

test('phone: one card per row under its group label, Done and ⋯ at 44 px, no table', async () => {
  await show({ compact: true });
  expect(document.querySelector('table')).toBeNull();
  expect([...document.querySelectorAll('section[data-today-group]')].map(g => g.getAttribute('data-today-group'))).toEqual(['due', 'top', 'visited', 'reply', 'rest']);
  const card = rowOf('Send the benefits one-pager');
  expect(card.tagName).toBe('ARTICLE');
  expect(within(card).getByRole('button', { name: 'Done: Send the benefits one-pager' })).toHaveTextContent('Done');
  expect(within(card).getByRole('button', { name: 'More for Send the benefits one-pager' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Search to-dos')).toBeNull();
  expect(screen.getByRole('button', { name: /Show all 2 overdue/ })).toBeInTheDocument();
});

test('Fix the list: at most five fixes, each button Scout\'s confirm card (rows listed, nothing written before Confirm), one Undo; Date with Scout asks the day first; a Viewer reads', async () => {
  const FIXES = { n: 2, today: TODAY, feeds: [], items: [
    { id: 'replies', n: 4, title: '4 replies have no to-do', note: 'People wrote back and nothing on the list answers them.', action: { label: 'Add 4 to-dos', verb: 'reply_todos', rows: [{ entity: 'people', id: 'prospect:p2', title: 'Crys Pringle', company: null }] } },
    { id: 'undated', n: 9, title: '9 of your to-dos have no date', note: 'They sit in Everything else until dated.', action: { label: 'Date with Scout', verb: 'task_due', needs: 'date', rows: [{ entity: 'todos', id: 't1', title: 'Read the S-1' }] } },
  ] };
  scoutApi.plan.mockResolvedValue(CARD('reply_todos', ['Crys Pringle']));
  scoutApi.act.mockResolvedValue(ACTED(['Crys Pringle'], 'Added 1'));
  scoutApi.undo.mockResolvedValue({ line: 'undone', rows: [] });
  const onChanged = jest.fn();
  const r = render(<TodayFixes businessId="b1" canEdit data={FIXES} onChanged={onChanged} />);
  // facade-v1 Board 1: one sentence with the count bold; the note sits behind ⓘ; the scope words on the section line
  expect(screen.getByText('replies have no to-do').closest('[data-today-fix]').querySelector('b')).toHaveTextContent('4');
  expect(screen.getByLabelText('Fix the list')).toHaveTextContent('team · worst first · 5 max');
  expect(screen.queryByText('People wrote back and nothing on the list answers them.')).toBeNull();
  fireEvent.click(within(screen.getByText('replies have no to-do').closest('[data-today-fix]')).getByRole('button', { name: /About:/ }));
  expect(document.querySelector('[data-info-note]')).toHaveTextContent('People wrote back and nothing on the list answers them.');
  fireEvent.keyDown(document.querySelector('[data-info-note]'), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Add 4 to-dos' }));
  const confirm = await waitFor(() => { const c = document.querySelector('[data-scout-confirm]'); expect(c).not.toBeNull(); return c; });
  expect(scoutApi.act).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  expect(await screen.findByText('Added 1 to-do.', { exact: false })).toBeInTheDocument();
  expect(onChanged).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Undo 10 s/ }));
  await waitFor(() => expect(scoutApi.undo).toHaveBeenCalledWith({ plan_id: 'pl1' }));
  // the date first, then the card
  scoutApi.plan.mockResolvedValue(CARD('task_due', ['Read the S-1']));
  fireEvent.click(screen.getByRole('button', { name: 'Date with Scout' }));
  expect(scoutApi.plan).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Mon Nov 23' }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenLastCalledWith(expect.objectContaining({ verb: 'task_due', args: { date: '2026-11-23' }, keys: ['todos:t1'] })));
  r.unmount();
  render(<TodayFixes businessId="b1" canEdit={false} data={FIXES} />);
  expect(screen.getByText('replies have no to-do')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add 4 to-dos' })).toBeNull();
  expect(screen.queryByRole('button', { name: /About:/ })).toBeNull();
});

// --- Stage 3: the work panel ---
const GROUNDS = [{ id: 'G1', kind: 'activity', text: 'Dana Mayer: 2 sent, 1 opened, 0 clicked, 0 replied; last opened Nov 12' }, { id: 'G2', kind: 'nba', rule: 'follow_up_clicked', text: 'Follow up: they opened twice' }, { id: 'G3', kind: 'note', text: 'Call note Nov 9 (Intro): they asked about cost' }];
const PACK = { records: 1, asks: [{ id: 'sequence', label: 'Write a 3-touch sequence', text: 'Question: Write a 3-touch outreach sequence\nCloudflare · employer · P1 65', chars: 71 }, { id: 'research', label: 'Research the account', text: 'Question: Research this account\nCloudflare · employer', chars: 53 }, { id: 'call', label: 'Prep me for a call', blocked: true }] };
const WORK = (over = {}) => ({ key: 'todo:t4', verb: 'next_steps', row: { text: 'Email the People team', company: { type: 'employer', id: 'c1', name: 'Cloudflare' }, person: { key: 'prospect:p1', name: 'Dana Mayer', title: 'VP People' } }, grounds: GROUNDS,
  steps: [{ text: 'Follow up — they clicked', ground: 'G2', based_on: 'Follow up: they opened twice', source: 'rule' }, { text: 'Answer the cost question from the intro call', ground: 'G3', based_on: 'Call note Nov 9 (Intro): they asked about cost', source: 'model' }],
  prompt_pack: PACK, usage: { calls: 1, cost_usd: 0.0183, cap: { used: 4, max: 30 } }, ...over });
const verbOf = text => within(rowOf(text)).getByRole('button', { name: new RegExp(`^(Draft email|Draft reply|Prep call|Next steps|Extract|Review): ${text}`) });
const panel = () => document.querySelector('[data-work]');
let clip;
beforeEach(() => { clip = jest.fn().mockResolvedValue(); Object.assign(navigator, { clipboard: { writeText: clip } }); });

test('D30 / D32 / D43: nothing is generated until the verb is clicked; Next steps opens ONE panel under its row, filled while open; Esc and Close shut it and the focus returns', async () => {
  let release; goalsApi.todayWork.mockReturnValue(new Promise(r => { release = r; }));
  await show();
  expect(goalsApi.todayWork).not.toHaveBeenCalled();
  const verb = verbOf('Email the People team');
  expect(verb).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(verb);
  expect(goalsApi.todayWork).toHaveBeenCalledWith('b1', 'todo:t4', { verb: 'next_steps' });
  // D38 working: the panel is up at once, "Reading <company>…", skeletons
  expect(panel()).toHaveAttribute('data-work', 'working');
  expect(panel()).toHaveTextContent('Reading Cloudflare…');
  expect(panel().querySelectorAll('.td-sk').length).toBeGreaterThanOrEqual(6);
  expect(verb).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelector('[data-today-work="todo:t4"]').previousSibling).toBe(rowOf('Email the People team'));
  await act(async () => { release(WORK()); });
  expect(panel()).toHaveAttribute('data-work', 'ready');
  // one panel at a time
  goalsApi.todayWork.mockResolvedValue(WORK({ key: 'todo:t6' }));
  fireEvent.click(verbOf('Follow up after the pricing visit'));
  await waitFor(() => expect(document.querySelectorAll('[data-today-work]').length).toBe(1));
  expect(document.querySelector('[data-today-work]')).toHaveAttribute('data-today-work', 'todo:t6');
  fireEvent.keyDown(panel(), { key: 'Escape' });
  expect(panel()).toBeNull();
  await waitFor(() => expect(verbOf('Follow up after the pricing visit')).toHaveFocus());
  fireEvent.click(verbOf('Email the People team'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'ready'));
  fireEvent.click(within(panel()).getByRole('button', { name: 'Close' }));
  expect(panel()).toBeNull();
});

test('D33 Next steps: the steps with what each is based on (Add to-do each), the Claude prompt with its real length, what Scout read; the cost comes from the usage row', async () => {
  goalsApi.todayWork.mockResolvedValue(WORK());
  await show();
  fireEvent.click(verbOf('Email the People team'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'ready'));
  const p = within(panel());
  expect([...panel().querySelectorAll('[data-work-step]')].map(x => x.textContent)).toEqual(['1Follow up — they clickedFollow up: they opened twiceAdd to-do', '2Answer the cost question from the intro callCall note Nov 9 (Intro): they asked about costAdd to-do']);
  // facade-v1 T1: no draft in the panel - "Use draft" and "Open in Write email" are gone
  expect(p.queryByRole('button', { name: 'Use draft' })).toBeNull();
  expect(p.queryByRole('button', { name: 'Open in Write email' })).toBeNull();
  expect(panel().querySelector('[data-work-pane="middle"]')).toBeNull();
  expect(panel().querySelector('[data-work-prompt]')).toHaveTextContent('Question: Write a 3-touch outreach sequence');
  expect(panel().querySelector('[data-work-chars]')).toHaveTextContent('71');
  fireEvent.click(p.getByRole('button', { name: 'Research the account' }));
  expect(panel().querySelector('[data-work-chars]')).toHaveTextContent('53');
  fireEvent.click(p.getByRole('button', { name: 'Copy prompt' }));
  await waitFor(() => expect(clip).toHaveBeenCalledWith('Question: Research this account\nCloudflare · employer'));
  expect(await screen.findByText('Prompt copied · 53 characters.')).toBeInTheDocument();
  fireEvent.click(p.getByRole('button', { name: 'Prep me for a call' }));
  expect(panel().querySelector('[data-work-pack-blocked]')).toHaveTextContent('Not copied: the pack still held an address or phone shape.');
  expect(p.queryByRole('button', { name: 'Copy prompt' })).toBeNull();
  expect(panel().querySelector('[data-work-read]')).toHaveTextContent('The to-do · Cloudflare’s record · the person’s email activity · 1 call note');
  expect(panel().querySelector('[data-work-cost]')).toHaveTextContent('$0.018 · Write email 4 of 30 today');
  expect(panel().textContent).not.toMatch(/@/);
  expect(readLine({ grounds: [] }, { company: null })).toBe('The to-do');
});

test('facade-v1 T1: Draft email / Draft reply open the ONE Write email modal (not the panel, no call from the list); it outlives a filter click and a re-rank; Copy + mark done is the to-do\'s own Done; a reply row has no mark done', async () => {
  scoutApi.plan.mockResolvedValue(CARD('task_done', ['Send the benefits one-pager']));
  scoutApi.act.mockResolvedValue(ACTED(['Send the benefits one-pager'], 'Marked done 1'));
  goalsApi.todayWork.mockResolvedValue(WORK());
  await show();
  fireEvent.click(verbOf('Email the People team'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'ready'));
  goalsApi.todayWork.mockClear();
  fireEvent.click(verbOf('Send the benefits one-pager'));
  const stub = document.querySelector('[data-write-stub]');
  expect(stub).toHaveAttribute('data-kind', 'today'); expect(stub).toHaveAttribute('data-key', 'todo:t2'); expect(stub).toHaveAttribute('data-verb', 'draft_email');
  expect(stub).toHaveTextContent('Send the benefits one-pager · Northrop Grumman');
  expect(goalsApi.todayWork).not.toHaveBeenCalled();
  expect(panel()).toBeNull();
  // a filter click and a re-rank never take the draft away
  fireEvent.click(screen.getByRole('button', { name: /Undated 6/ }));
  await waitFor(() => expect(goalsApi.today).toHaveBeenLastCalledWith('b1', { owner: 'me', chips: 'undated' }));
  goalsApi.today.mockResolvedValue(view({ groups: view().groups.map(g => ({ ...g, rows: [], n: 0, fold: null })) }));
  act(() => { window.dispatchEvent(new Event('prospector:todos-changed')); });
  await waitFor(() => expect(document.querySelector('[data-today-empty]')).not.toBeNull());
  expect(document.querySelector('[data-write-stub]')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'stub copy + mark done' }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenCalledWith(expect.objectContaining({ verb: 'task_done', keys: ['todos:t2'] })));
  expect(document.querySelector('[data-write-stub]')).toBeNull();
  goalsApi.today.mockResolvedValue(view());
  fireEvent.click(screen.getByRole('button', { name: /Undated/ }));
  await waitFor(() => expect(rowOf('Reply to Crys Pringle')).not.toBeNull());
  fireEvent.click(verbOf('Reply to Crys Pringle'));
  expect(document.querySelector('[data-write-stub]')).toHaveAttribute('data-verb', 'draft_reply');
  expect(screen.queryByRole('button', { name: 'stub copy + mark done' })).toBeNull();
});

test('D38 failure: the pane says what failed and offers Try again (paid dot); the Claude pane still works; the daily cap offers no retry; a network failure is said too', async () => {
  goalsApi.todayWork.mockResolvedValue({ key: 'todo:t4', verb: 'next_steps', grounds: GROUNDS, steps: [], prompt_pack: PACK, failed: { status: 502, error: 'The call failed: timeout' } });
  await show();
  fireEvent.click(verbOf('Email the People team'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'failed'));
  expect(panel().querySelector('[data-work-nosteps]')).toHaveTextContent('No steps: the call did not finish.');
  expect(panel().querySelector('[data-work-prompt]')).toHaveTextContent('Question: Write a 3-touch outreach sequence');
  goalsApi.todayWork.mockResolvedValue({ failed: { status: 429, error: 'Write email cap reached (30 per day for this workspace)' }, prompt_pack: PACK, grounds: [] });
  fireEvent.click(within(panel()).getByRole('button', { name: 'Close' }));
  fireEvent.click(verbOf('Email the People team'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'failed'));
  goalsApi.todayWork.mockRejectedValue(new Error('Failed to fetch'));
  fireEvent.click(within(panel()).getByRole('button', { name: 'Close' }));
  fireEvent.click(verbOf('Email the People team'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'failed'));
  expect(panel().querySelector('[data-work-nopack]')).not.toBeNull();
});

test('D40 the verbs: Prep call shows a brief (Copy offers Done; Try again carries the dot and re-calls), a Find people row has no verb button, Next steps has no middle pane', async () => {
  const v = view();
  v.groups[1].rows[1] = { ...v.groups[1].rows[1], verb: 'find_people' };
  v.groups[0].rows[2] = { ...v.groups[0].rows[2], verb: 'next_steps' };
  v.groups[2].rows[0] = { ...v.groups[2].rows[0], verb: 'prep_call' };
  goalsApi.today.mockResolvedValue(v);
  scoutApi.plan.mockResolvedValue(CARD('task_done', ['Follow up after the pricing visit']));
  scoutApi.act.mockResolvedValue(ACTED(['Follow up after the pricing visit'], 'Marked done 1'));
  await show();
  goalsApi.todayWork.mockResolvedValue(WORK({ key: 'todo:t6', verb: 'prep_call', brief: { text: 'Who: Qubika.\nWhy now: 4 visits.\nAsk: three questions.' } }));
  fireEvent.click(verbOf('Follow up after the pricing visit'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'ready'));
  expect(panel().querySelector('[data-work-brief]')).toHaveTextContent('Who: Qubika. Why now: 4 visits.');
  const middle = within(panel().querySelector('[data-work-pane="middle"]'));
  fireEvent.click(middle.getByRole('button', { name: 'Copy' }));
  await waitFor(() => expect(clip).toHaveBeenCalledWith('Who: Qubika.\nWhy now: 4 visits.\nAsk: three questions.'));
  const toast = await waitFor(() => { const t = document.querySelector('[data-today-toast="copied"]'); expect(t).toHaveTextContent('Brief copied. Mark it done when it’s sent.'); return t; });
  const again = middle.getByRole('button', { name: 'Try again, uses a Claude call' });
  expect(again.querySelector('[data-paid]')).not.toBeNull();
  fireEvent.click(again);
  expect(goalsApi.todayWork).toHaveBeenLastCalledWith('b1', 'todo:t6', { verb: 'prep_call' });
  fireEvent.click(within(toast).getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenCalledWith(expect.objectContaining({ verb: 'task_done', keys: ['todos:t6'] })));
  // facade-v1 T6: "Find people" ran no search - its row carries no verb button
  expect(rowOf('Find the benefits lead').querySelector('[data-today-verb]')).toBeNull();
  goalsApi.todayWork.mockResolvedValue(WORK({ key: 'todo:t3', steps: [], note: 'Nothing stored to base a step on - link this to-do to a company or a person first.', prompt_pack: null, grounds: [], usage: { calls: 0, cost_usd: null, cap: null } }));
  fireEvent.click(verbOf('Confirm the December demo time'));
  await waitFor(() => { expect(panel()).toHaveAttribute('data-work-verb', 'next_steps'); expect(panel()).toHaveAttribute('data-work', 'ready'); });
  expect(panel().querySelector('[data-work-pane="middle"]')).toBeNull();
  expect(panel().querySelector('.td-panes--two')).not.toBeNull();
  expect(panel().querySelector('[data-work-nosteps]')).toHaveTextContent('Nothing stored to base a step on');
  expect(panel().querySelector('[data-work-nopack]')).not.toBeNull();
});

test('R4 finishing: "Done and mark <person> contacted" is ONE Scout verb (task_finish) acted at once, one Undo; the row leaves and takes its panel; a row with no person offers Done only', async () => {
  goalsApi.todayWork.mockResolvedValue(WORK());
  scoutApi.plan.mockResolvedValue(CARD('task_finish', ['Email the People team']));
  scoutApi.act.mockResolvedValue({ ...ACTED(['Email the People team'], 'Finished 1'), rows: [{ key: 'todos:t4', title: 'Email the People team', ok: true, error: null, to: 'done · Dana Mayer contacted' }] });
  scoutApi.undo.mockResolvedValue({ line: 'undone', rows: [] });
  await show();
  fireEvent.click(verbOf('Email the People team'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'ready'));
  expect(within(panel()).getByText('Sent it yourself?')).toBeInTheDocument();
  const gone = view(); gone.groups[1].rows = gone.groups[1].rows.slice(1);
  goalsApi.today.mockResolvedValue(gone);
  fireEvent.click(within(panel()).getByRole('button', { name: 'Done and mark Dana contacted' }));
  await waitFor(() => expect(scoutApi.act).toHaveBeenCalledWith({ plan_id: 'pl1' }));
  expect(scoutApi.plan).toHaveBeenCalledWith(expect.objectContaining({ verb: 'task_finish', keys: ['todos:t4'] }));
  expect(await screen.findByText('Done: Email the People team. Dana Mayer marked contacted.')).toBeInTheDocument();
  await waitFor(() => expect(panel()).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /Undo 10 s/ }));
  await waitFor(() => expect(scoutApi.undo).toHaveBeenCalledWith({ plan_id: 'pl1' }));
  expect(scoutApi.undo).toHaveBeenCalledTimes(1);
  goalsApi.todayWork.mockResolvedValue(WORK({ key: 'todo:t6' }));
  fireEvent.click(verbOf('Follow up after the pricing visit'));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work', 'ready'));
  expect(within(panel()).getByRole('button', { name: 'Done' })).toBeInTheDocument();
  expect(within(panel()).queryByRole('button', { name: /mark .* contacted/ })).toBeNull();
});

test('D41 Scout opens a verb on a row: held until the list is up, moves to Team when the row is not one of mine, says so when the row is gone; a draft verb opens Write email', async () => {
  goalsApi.todayWork.mockResolvedValue(WORK());
  queueWork({ key: 'todo:t4', verb: 'next_steps' });
  await show();
  await waitFor(() => expect(goalsApi.todayWork).toHaveBeenCalledWith('b1', 'todo:t4', { verb: 'next_steps' }));
  await waitFor(() => expect(panel()).toHaveAttribute('data-work-verb', 'next_steps'));
  goalsApi.today.mockImplementation(async (_b, q) => (q.owner === 'me' ? view({ groups: view().groups.map(g => ({ ...g, rows: [], n: 0, fold: null })) }) : view()));
  fireEvent.click(screen.getByRole('button', { name: /^Team/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Mine/ }));
  await waitFor(() => expect(document.querySelector('[data-today-empty]')).not.toBeNull());
  goalsApi.todayWork.mockClear();
  act(() => queueWork({ key: 'todo:t6', verb: null }));
  await waitFor(() => expect(goalsApi.todayWork).toHaveBeenCalledWith('b1', 'todo:t6', { verb: 'next_steps' }));
  expect(document.querySelector('[data-today]')).toHaveAttribute('data-today', 'team');
  goalsApi.todayWork.mockClear();
  act(() => queueWork({ key: 'todo:t2', verb: 'draft_email' }));
  await waitFor(() => expect(document.querySelector('[data-write-stub]')).toHaveAttribute('data-key', 'todo:t2'));
  expect(goalsApi.todayWork).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'stub close' }));
  act(() => queueWork({ key: 'todo:nope', verb: null }));
  expect(await screen.findByText('That to-do is not on the list any more.')).toBeInTheDocument();
});

test('facade-v1 T7: ?open=todo:<id> (the Tasks fixture\'s "Open in Today ▸") lands on that row and clears the param', async () => {
  window.history.replaceState(null, '', '/?tab=actions&open=todo:t6');
  await show();
  await waitFor(() => expect(within(rowOf('Follow up after the pricing visit')).getAllByRole('button')[0]).toHaveFocus());
  expect(new URLSearchParams(window.location.search).get('open')).toBeNull();
  expect(goalsApi.todayWork).not.toHaveBeenCalled();
  window.history.replaceState(null, '', '/');
});

test('D42 phone: the card has the verb (flex, 44 px), Done and ⋯; Next steps opens a full-height sheet with Next steps · n · Claude tabs, then Done and mark contacted', async () => {
  goalsApi.todayWork.mockResolvedValue(WORK());
  await show({ compact: true });
  const card = rowOf('Email the People team');
  expect([...card.querySelector('.td-pact').children].map(b => b.className)).toEqual(['td-vb', 'k2-btn td-dn', 'td-mb']);
  fireEvent.click(verbOf('Email the People team'));
  const sheet = await waitFor(() => { const s = document.querySelector('[data-work-sheet] [role="dialog"]'); expect(s).toHaveAttribute('data-work', 'ready'); return s; });
  expect(sheet).toHaveAttribute('aria-modal', 'true');
  expect(sheet).toHaveAccessibleName('Next steps: Email the People team');
  expect(within(sheet).getAllByRole('tab').map(t => [t.textContent, t.getAttribute('aria-selected')])).toEqual([['Next steps · 2', 'true'], ['Claude', 'false']]);
  expect(sheet.querySelectorAll('[data-work-step]').length).toBe(2);
  expect([...sheet.querySelectorAll('.td-big')].map(b => b.textContent)).toEqual(['Done', 'Done and mark Dana contacted']);
  fireEvent.click(within(sheet).getByRole('tab', { name: 'Claude' }));
  expect(sheet.querySelector('[data-work-prompt]')).not.toBeNull();
  fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
  expect(document.querySelector('[data-work-sheet]')).toBeNull();
});

test('P3 numbering: the rows shown read 1…n; the folded overdue rows take the numbers after group 1 when the fold opens. R2: "Add to this week\'s five" and a slot\'s remove show only once the data-keys migration has run. R1: bulk drop is Scout\'s card', async () => {
  const v = view();
  const [old, a, b] = v.groups[0].rows;
  v.groups[0].rows = [{ ...a, rank: 1, rank_open: 1 }, { ...b, rank: 2, rank_open: 2 }, { ...old, rank: null, rank_open: 3 }];
  let k = 2, o = 3;
  for (const g of v.groups.slice(1)) g.rows = g.rows.map(r => ({ ...r, rank: ++k, rank_open: ++o }));
  v.groups[4].rows = v.groups[4].rows.map((r, i) => ({ ...r, stale: i === 1 }));
  goalsApi.today.mockResolvedValue(v);
  const nums = () => [...document.querySelectorAll('[data-today-row] .td-rk')].map(x => x.textContent);
  await show();
  expect(nums()).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  fireEvent.click(document.querySelector('[data-today-fold]'));
  expect(nums()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  expect(within(rowOf('Old overdue A')).getByText('3')).toBeInTheDocument();
  expect(within(rowOf('Email the People team')).getByText('4')).toBeInTheDocument();
  // before the migration: no five item in the menu
  fireEvent.click(within(rowOf('Email the People team')).getByRole('button', { name: /^More for/ }));
  expect(within(screen.getByRole('menu')).queryByRole('menuitem', { name: 'Add to this week’s five' })).toBeNull();
  fireEvent.keyDown(window, { key: 'Escape' });
  // bulk drop sits in Everything else: the card first, 0 writes
  fireEvent.click(screen.getByRole('button', { name: /Everything else/ }));
  expect(document.querySelector('[data-today-stale]')).toHaveTextContent('1 here has not been touched in 30 days or more');
  scoutApi.plan.mockResolvedValue(CARD('task_drop', ['Read the S-1']));
  fireEvent.click(document.querySelector('[data-today-bulkdrop]'));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenLastCalledWith(expect.objectContaining({ verb: 'task_drop', keys: ['todos:t10'] })));
  await waitFor(() => expect(document.querySelector('[data-scout-confirm]')).not.toBeNull());
  expect(scoutApi.act).not.toHaveBeenCalled();
  // after the migration
  goalsApi.today.mockResolvedValue({ ...v, five: { used: 1, max: 5, can_add: true }, strip: [{ slot: 1, id: 'c1', todo_id: 't9', text: 'Draft the partner recap', company: null, due: null, late_days: 0 }] });
  scoutApi.plan.mockResolvedValue(CARD('five_add', ['Email the People team']));
  scoutApi.act.mockResolvedValue(ACTED(['Email the People team'], 'Added 1'));
  fireEvent.click(screen.getByRole('button', { name: /^Team/ }));
  await waitFor(() => expect(document.querySelector('[data-today-slot-remove]')).not.toBeNull());
  fireEvent.click(within(rowOf('Email the People team')).getByRole('button', { name: /^More for/ }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Add to this week’s five' }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenLastCalledWith(expect.objectContaining({ verb: 'five_add', keys: ['todos:t4'] })));
  expect(await screen.findByText('Added to this week’s five: Email the People team.')).toBeInTheDocument();
  scoutApi.plan.mockResolvedValue(CARD('five_remove', ['Draft the partner recap']));
  fireEvent.click(screen.getByRole('button', { name: 'Remove from this week’s five: Draft the partner recap' }));
  await waitFor(() => expect(scoutApi.plan).toHaveBeenLastCalledWith(expect.objectContaining({ verb: 'five_remove', keys: ['todos:t9'] })));
});

// ---- fathom-notes-v1 Stage 2: the "Review call notes" row and the Needs-attention line ----
const reviewRow = (over = {}) => ({ key: 'review:n9', kind: 'review', id: 'n9', note_id: 'n9', text: 'Review call notes · Northwind weekly · 3 tasks · 2 companies · 4 facts · Nov 20', company: null, person: null, owner_user_id: 'u1', owner: 'Jack', due: null, overdue: false, late_days: 0, source: 'call_notes', verb: 'review', virtual: true, rank: 1, rank_open: 1, group: 'due', call_date: '2026-11-20', ...over });
const withReview = (r = reviewRow()) => { const v = view(); v.groups[0] = { ...v.groups[0], n: v.groups[0].n + 1, rows: [r, ...v.groups[0].rows] }; return v; };

test('a call to review: ONE row in group 1 - verb Review, no check circle, no ⋯ menu; Review opens the Intake review; accepted, the list reloads and says what was made', async () => {
  goalsApi.today.mockResolvedValue(withReview());
  await show();
  const r = rowOf('Review call notes · Northwind weekly · 3 tasks · 2 companies · 4 facts · Nov 20');
  expect(r.getAttribute('data-kind')).toBe('review');
  expect(r.closest('tbody').querySelector('tr[data-today-row]')).toBe(r);
  expect(r.querySelector('[data-today-done]')).toBeNull();
  expect(r.querySelector('[data-today-more]')).toBeNull();
  expect(within(r).getByRole('img', { name: 'From: Call notes' })).toBeInTheDocument();
  const verb = within(r).getByRole('button', { name: /^Review: Review call notes · Northwind weekly/ });
  expect(verb).toHaveAttribute('data-today-verb', 'review');
  fireEvent.click(verb);
  expect(document.querySelector('[data-review-stub]')).toHaveTextContent('n9 · review');
  expect(goalsApi.todayWork).not.toHaveBeenCalled();
  goalsApi.today.mockResolvedValue(view());
  fireEvent.click(screen.getByRole('button', { name: 'stub accept' }));
  await waitFor(() => expect(screen.queryByText(/^Review call notes · Northwind weekly/)).toBeNull());
  expect(document.querySelector('[data-review-stub]')).toBeNull();
  expect(document.querySelector('[data-today-toast="copied"]')).toHaveTextContent(/^From “Northwind weekly”: /);
});

test('a stored call with no proposal yet: the verb is Extract and the review opens told to extract; a Viewer gets no review', async () => {
  goalsApi.today.mockResolvedValue(withReview(reviewRow({ verb: 'extract', text: 'Call notes not read yet · Pulled call · Nov 18' })));
  const { unmount } = await show();
  fireEvent.click(within(rowOf('Call notes not read yet · Pulled call · Nov 18')).getByRole('button', { name: /^Extract: / }));
  expect(document.querySelector('[data-review-stub]')).toHaveTextContent('n9 · extract now');
  fireEvent.click(screen.getByRole('button', { name: 'stub close' }));
  expect(document.querySelector('[data-review-stub]')).toBeNull();
  unmount();
  await show({ canEdit: false });
  expect(document.querySelector('[data-today-verb]')).toBeNull();
});

test('phone: the review row is a card with its Review button and no Done', async () => {
  goalsApi.today.mockResolvedValue(withReview());
  await show({ compact: true });
  const card = rowOf('Review call notes · Northwind weekly · 3 tasks · 2 companies · 4 facts · Nov 20');
  expect(card.tagName).toBe('ARTICLE');
  expect(card.querySelector('[data-today-done]')).toBeNull();
  fireEvent.click(within(card).getByRole('button', { name: /^Review: / }));
  expect(document.querySelector('[data-review-stub]')).toBeInTheDocument();
});

test('Fix the list: "n calls to review → Review" hands the newest note to the drawer (which opens the Review modal on any page) - no Scout card', () => {
  const onReview = jest.fn();
  render(<TodayFixes businessId="b1" canEdit onReview={onReview} data={{ n: 1, today: TODAY, items: [{ id: 'reviews', n: 2, title: '2 calls to review', note: 'Recorded calls whose notes are stored and waiting.', action: { label: 'Review', review: 'n9' } }] }} />);
  const fix = screen.getByText('calls to review').closest('[data-today-fix]');
  fireEvent.click(within(fix).getByRole('button', { name: 'Review' }));
  expect(onReview).toHaveBeenCalledWith('n9');
  expect(scoutApi.plan).not.toHaveBeenCalled();
});

test('Fix the list: a visitor row is "Open list ▸" - in-app, no reload; a Viewer follows it too, and no Scout card opens', () => {
  const onOpenList = jest.fn();
  const open = { tab: 'pipeline', view: 'companies', attention: 'visited_never' };
  render(<TodayFixes businessId="b1" canEdit={false} onOpenList={onOpenList} data={{ n: 1, today: TODAY, items: [{ id: 'visited_never', n: 61, title: '61 visited in 7 days, never approached', note: 'Companies with a record that came to the site.', action: { label: 'Open list ▸', href: '/?tab=pipeline&view=companies&attention=visited_never', open } }] }} />);
  const fix = screen.getByText('visited in 7 days, never approached').closest('[data-today-fix]');
  expect(within(fix).queryByRole('link')).toBeNull();
  fireEvent.click(within(fix).getByRole('button', { name: 'Open list ▸' }));
  expect(onOpenList).toHaveBeenCalledWith(open);
  expect(scoutApi.plan).not.toHaveBeenCalled();
});

// goals-loop-v1 D5: the week's lever is the first group; a virtual row says why, has Done (one act, with Undo) and no verb or ⋯.
test('the lever group: its rows carry the why; Done on a virtual row makes the to-do done through lever-done and its Undo takes it back; a Viewer has no Done', async () => {
  const lever = [{ ...row('Qualified, not emailed: Elm', { company: co('Elm'), source: 'plan', owner_user_id: null, owner: null, virtual: true, why: 'tier B since Dec 1 · no touch in 4 business days' }), key: 'lever:qualified_not_emailed:employer:e', kind: 'lever', id: null },
    row('Email Cedar', { company: co('Cedar'), why: 'tier A since Nov 27 · no touch in 9 business days' })];
  const v = view();
  goalsApi.today.mockResolvedValue({ ...v, lever: { key: 'qualified_not_emailed', word: 'Qualified, not emailed', source: 'stored', count: 2, unset: false }, groups: [GROUP('lever', 'Qualified, not emailed', 'Tier A or B with no touch of ours since. · the lever set for the week', lever), ...v.groups] });
  goalsApi.leverDone.mockResolvedValue({ done: 'Done: Qualified, not emailed: Elm.', todo_id: 't9', event_id: 'ev-7' });
  goalsApi.undoTodoEvent.mockResolvedValue({});
  const first = render(<><TodayList businessId="b1" canEdit lookup={lookup} /><ToastHost /></>);
  await waitFor(() => expect(document.querySelector('[data-today-group="lever"]')).not.toBeNull());
  expect([...document.querySelectorAll('[data-today-group]')].map(g => g.getAttribute('data-today-group'))[0]).toBe('lever');
  const virtual = document.querySelector('[data-today-row="lever:qualified_not_emailed:employer:e"]');
  expect(virtual).toHaveAttribute('data-kind', 'lever');
  expect(virtual.querySelector('[data-today-why]').textContent).toBe('tier B since Dec 1 · no touch in 4 business days');
  expect(rowOf('Email Cedar').querySelector('[data-today-why]').textContent).toBe('tier A since Nov 27 · no touch in 9 business days');
  expect(virtual.querySelector('[data-today-verb]')).toBeNull();
  expect(virtual.querySelector('[data-today-more]')).toBeNull();
  expect(virtual.querySelector('[data-today-setdate]')).toBeNull();
  const reads = goalsApi.today.mock.calls.length;
  fireEvent.click(within(virtual).getByRole('button', { name: 'Done: Qualified, not emailed: Elm' }));
  await waitFor(() => expect(goalsApi.leverDone).toHaveBeenCalledWith('b1', 'lever:qualified_not_emailed:employer:e'));
  expect(scoutApi.plan).not.toHaveBeenCalled();
  expect(await screen.findByText('Done: Qualified, not emailed: Elm.')).toBeTruthy();
  await waitFor(() => expect(goalsApi.today.mock.calls.length).toBeGreaterThan(reads));
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
  await waitFor(() => expect(goalsApi.undoTodoEvent).toHaveBeenCalledWith('b1', 'ev-7'));
  first.unmount();
  await show({ canEdit: false });
  expect(document.querySelector('[data-today-row="lever:qualified_not_emailed:employer:e"] [data-today-done]')).toBeNull();
});

test('goals-loop-v1 D7: the header switch holds whose to-dos - another member the owner picked is read by id and named on the tag', async () => {
  render(<List businessId="b1" canEdit lookup={lookup} owner="u2" onOwner={jest.fn()} />);
  await waitFor(() => expect(document.querySelector('[data-today-count]')).not.toBeNull());
  expect(goalsApi.today).toHaveBeenLastCalledWith('b1', { owner: 'u2' });
  expect(document.querySelector('[data-today-whose]')).toHaveTextContent('Cyrus');
  expect(screen.getByRole('button', { name: /^Mine/ })).toHaveAttribute('aria-pressed', 'false');
});
