import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import TaskDrawer from './TaskDrawer';
import { goalsApi, OPEN_TASKS } from '../goals/goalsApi';
import { fetchMe } from '../../../utils/authSession';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';
import { laDateString } from '../periods';
import { fetchFlags } from '../huddleApi';

// facade-v1 Stage 2 (T7, specs/design/facade-v1/today/TodayTasks A, B) - the Tasks fixture on the built FixtureDrawer.
// Made-up to-dos; names only.
jest.mock('../../../utils/authSession', () => ({ fetchMe: jest.fn() }));
jest.mock('../huddleApi', () => ({ fetchFlags: jest.fn(() => Promise.resolve([])), completeFlag: jest.fn(), dropFlag: jest.fn(), reassignFlag: jest.fn(), announceFlagsChanged: jest.fn(), FLAGS_CHANGED: 'prospector:flags-changed' }));
jest.mock('../goals/goalsApi', () => ({ ...jest.requireActual('../goals/goalsApi'), goalsApi: { weekGoals: jest.fn(), prospectTargets: jest.fn(), suggestions: jest.fn(), signals: jest.fn(), waitingRows: jest.fn(), members: jest.fn(), today: jest.fn(), updateWeekGoal: jest.fn(), callNote: jest.fn() } }));
jest.mock('./linkTargets', () => ({ ...jest.requireActual('./linkTargets'), useLinkOptions: () => ({ options: {}, load: jest.fn(), labelFor: () => 'Cloudflare' }) }));

const TODAY = laDateString();
const past = new Date(Date.parse(`${TODAY}T12:00:00Z`) - 3 * 864e5).toISOString().slice(0, 10);
const todo = (id, text, extra = {}) => ({ id, text, kind: 'todo', status: 'open', owner_user_id: 'u-jack', due_date: null, link_type: null, link_id: null, steps: [], contacts: [], week_start: '2026-11-30', ...extra });
const ME = role => ({ profile: { id: 'u-jack' }, memberships: [{ business_id: 'b1', role }] });
beforeEach(() => {
  jest.clearAllMocks();
  try { localStorage.clear(); } catch { /* none */ }
  fetchMe.mockResolvedValue(ME('member'));
  fetchFlags.mockResolvedValue([]);
  goalsApi.weekGoals.mockResolvedValue([todo('t1', 'Send the deck', { due_date: past }), todo('t2', 'Book the review'), todo('t3', 'Cyrus thing', { owner_user_id: 'u-cyrus' })]);
  goalsApi.prospectTargets.mockResolvedValue([]); goalsApi.suggestions.mockResolvedValue({ suggestions: [{ id: 's1' }], last_run: null }); goalsApi.signals.mockResolvedValue([]);
  goalsApi.waitingRows.mockResolvedValue([]); goalsApi.members.mockResolvedValue([{ user_id: 'u-jack', name: 'Jack Carlson' }, { user_id: 'u-cyrus', name: 'Cyrus Lee' }]);
  goalsApi.today.mockResolvedValue({ badge: 4 }); goalsApi.updateWeekGoal.mockResolvedValue({ event_id: 'e1' });
});
const fixture = () => document.querySelector('[data-ui-fixture="tasks"]');
const open = async (detail = { link: null, filter: 'me' }) => {
  render(<TaskDrawer businessId="b1" compact={false} onOpenGoals={jest.fn()} />);
  await waitFor(() => expect(fetchMe).toHaveBeenCalled());
  act(() => { window.dispatchEvent(new CustomEvent(OPEN_TASKS, { detail })); });
  await waitFor(() => expect(fixture().querySelector('[data-tasks-group]')).not.toBeNull());
};

test('the built fixture at 380: "+ To-do" opens Quick capture (a blank form), no add field, no Paste notes; the To-dos ▾ popover lists seven lists with counts', async () => {
  const heard = jest.fn(); window.addEventListener(SCOUT_CAPTURE, heard);
  await open();
  expect(fixture()).toHaveAttribute('data-ui-fixture', 'tasks');
  expect(fixture().style.width).toBe('380px');
  expect(fixture().querySelectorAll('input, select')).toHaveLength(0);
  expect(fixture()).not.toHaveTextContent('Paste notes');
  expect(fixture()).not.toHaveTextContent('Open Actions');
  fireEvent.click(within(fixture()).getByRole('button', { name: '＋ To-do' }));
  expect(heard).toHaveBeenCalledTimes(1);
  expect(heard.mock.calls[0][0].detail).toEqual({ businessId: 'b1', text: '' });
  window.removeEventListener(SCOUT_CAPTURE, heard);
  fireEvent.click(within(fixture()).getByRole('button', { name: 'To-dos ▾' }));
  const lists = within(screen.getByRole('listbox', { name: 'Lists' })).getAllByRole('option').map(o => o.textContent);
  expect(lists).toEqual(['To-dos2', 'Overdue1', 'Targets0', 'Suggested1', 'Signals0', 'Snoozed0', 'Waiting on0']);
  fireEvent.click(screen.getByRole('option', { name: /^Suggested/ }));
  expect(within(fixture()).getByRole('button', { name: 'Suggested ▾' })).toBeInTheDocument();
});

test('1805 choice 4a: OPEN_TASKS { view: overdue } lands on Me with only the Overdue list', async () => {
  await open({ link: null, filter: 'me', view: 'overdue' });
  expect([...fixture().querySelectorAll('[data-tasks-group]')].map(g => g.dataset.tasksGroup)).toEqual(['overdue']);
  expect(within(fixture()).getByRole('button', { name: 'Overdue ▾' })).toBeInTheDocument();
  expect(within(fixture()).getByRole('button', { name: 'Me' })).toHaveAttribute('aria-pressed', 'true');
});

test('an opened row: Owner ▾ / Due ▾ / Link ▾ are popovers (no select, no date input) that write through the same route; Open in Today ▸ asks Today for that row', async () => {
  const goals = jest.fn();
  render(<TaskDrawer businessId="b1" compact={false} onOpenGoals={goals} />);
  await waitFor(() => expect(fetchMe).toHaveBeenCalled());
  act(() => { window.dispatchEvent(new CustomEvent(OPEN_TASKS, { detail: { link: null, filter: 'me' } })); });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Book the review' })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Book the review' }));
  const row = screen.getByRole('button', { name: 'Book the review' }).closest('[data-task-id]');
  expect(row.querySelectorAll('select, input[type=date]')).toHaveLength(0);
  fireEvent.click(within(row).getByRole('button', { name: /^Due: none/ }));
  fireEvent.click(within(screen.getByRole('listbox', { name: 'Due' })).getByRole('option', { name: /^Tomorrow/ }));
  await waitFor(() => expect(goalsApi.updateWeekGoal).toHaveBeenCalledWith('b1', 't2', { due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }, expect.objectContaining({ id: 't2' })));
  fireEvent.click(within(row).getByRole('button', { name: /^Owner: Jack/ }));
  fireEvent.click(within(screen.getByRole('listbox', { name: 'Owner' })).getByRole('option', { name: 'Cyrus' }));
  await waitFor(() => expect(goalsApi.updateWeekGoal).toHaveBeenCalledWith('b1', 't2', { owner_user_id: 'u-cyrus' }, expect.anything()));
  const heard = jest.fn(); window.addEventListener('prospector:scout-open', heard);
  fireEvent.click(within(row).getByRole('button', { name: 'Open in Today ▸' }));
  expect(goals).toHaveBeenCalled();
  expect(new URLSearchParams(window.location.search).get('open')).toBe('todo:t2');
  expect(heard.mock.calls[0][0].detail).toEqual({ page: 'sales', params: { tab: 'actions', open: 'todo:t2' } });
  window.removeEventListener('prospector:scout-open', heard);
  window.history.replaceState(null, '', '/');
});

test('Esc on the To-dos ▾ popover closes the popover only, not the fixture', async () => {
  await open();
  fireEvent.click(within(fixture()).getByRole('button', { name: 'To-dos ▾' }));
  expect(screen.getByRole('listbox', { name: 'Lists' })).toBeInTheDocument();
  fireEvent.keyDown(document.activeElement, { key: 'Escape' });
  expect(screen.queryByRole('listbox', { name: 'Lists' })).toBeNull();
  expect(fixture().hidden).toBe(false);
});

test('a Viewer reads: no "+ To-do", no pickers', async () => {
  fetchMe.mockResolvedValue(ME('viewer'));
  await open();
  expect(within(fixture()).queryByRole('button', { name: '＋ To-do' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Book the review' }));
  expect(fixture().querySelectorAll('[data-todo-pick]')).toHaveLength(0);
  expect(fixture()).toHaveTextContent('read-only');
});
