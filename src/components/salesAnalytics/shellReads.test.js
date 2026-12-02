import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import { ShellReads, useShellMe, useShellMembers, useShellTodayBadge } from './shellReads';
import { fetchMe } from '../../utils/authSession';
import { goalsApi, OPEN_TASKS } from './goals/goalsApi';
import { fetchFlags } from './huddleApi';
import TaskDrawer from './tasks/TaskDrawer';

// facade-v1 P3 - the shell pays once: what it hands down is never read again by a page or a drawer (a page mounted
// without the shell keeps its own read), and the Tasks drawer's lists load when it opens, not while it is shut.
jest.mock('../../utils/authSession', () => ({ fetchMe: jest.fn() }));
jest.mock('./huddleApi', () => ({ ...jest.requireActual('./huddleApi'), fetchFlags: jest.fn() }));
jest.mock('./tasks/linkTargets', () => ({ useLinkOptions: () => ({ load: jest.fn(), labelFor: () => '', options: [] }) }));
jest.mock('./goals/goalsApi', () => {
  const real = jest.requireActual('./goals/goalsApi');
  return { ...real, goalsApi: { members: jest.fn(), today: jest.fn(), weekGoals: jest.fn(), prospectTargets: jest.fn(), suggestions: jest.fn(), signals: jest.fn(), waitingRows: jest.fn() } };
});

const ME = { profile: { id: 'u1' }, memberships: [{ business_id: 'b1', role: 'member' }] };
const MEMBERS = [{ user_id: 'u1', name: 'Ana Member', color: '#6F8CF0' }];
const LISTS = ['weekGoals', 'prospectTargets', 'suggestions', 'signals', 'waitingRows'];
function Probe({ businessId = 'b1' }) {
  const me = useShellMe(), members = useShellMembers(businessId), badge = useShellTodayBadge(businessId);
  return <p data-testid="probe">{[me?.profile?.id || 'no-me', members.map(m => m.name).join(',') || 'no-members', badge === null ? 'no-badge' : badge].join(' | ')}</p>;
}
beforeEach(() => {
  localStorage.clear();
  fetchMe.mockReset().mockResolvedValue(ME);
  fetchFlags.mockReset().mockResolvedValue([]);
  for (const k of Object.keys(goalsApi)) goalsApi[k].mockReset();
  goalsApi.members.mockResolvedValue(MEMBERS);
  goalsApi.today.mockResolvedValue({ badge: 7 });
  goalsApi.weekGoals.mockResolvedValue([]); goalsApi.prospectTargets.mockResolvedValue([]); goalsApi.signals.mockResolvedValue([]); goalsApi.waitingRows.mockResolvedValue([]);
  goalsApi.suggestions.mockResolvedValue({ suggestions: [], last_run: null });
});

test('inside the shell: me, members and the Today badge come from what the shell read - nothing is fetched again', async () => {
  render(<ShellReads.Provider value={{ businessId: 'b1', me: ME, members: MEMBERS, todayBadge: 4 }}><Probe /></ShellReads.Provider>);
  await act(async () => {});
  expect(screen.getByTestId('probe').textContent).toBe('u1 | Ana Member | 4');
  expect(fetchMe).not.toHaveBeenCalled();
  expect(goalsApi.members).not.toHaveBeenCalled();
});

test('outside the shell each hook reads for itself once; another workspace\'s members are never handed over', async () => {
  const { unmount } = render(<Probe />);
  await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('u1 | Ana Member | no-badge'));
  expect(fetchMe).toHaveBeenCalledTimes(1);
  expect(goalsApi.members).toHaveBeenCalledTimes(1);
  unmount();
  goalsApi.members.mockClear().mockResolvedValue([{ user_id: 'u9', name: 'Other Side' }]);
  render(<ShellReads.Provider value={{ businessId: 'b1', me: ME, members: MEMBERS, todayBadge: 4 }}><Probe businessId="b2" /></ShellReads.Provider>);
  await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('u1 | Other Side | no-badge'));
  expect(goalsApi.members).toHaveBeenCalledWith('b2');
});

test('Tasks drawer: shut, it reads none of its lists and (inside the shell) nothing at all; opening it loads them once', async () => {
  render(<ShellReads.Provider value={{ businessId: 'b1', me: ME, members: MEMBERS, todayBadge: 4 }}><TaskDrawer businessId="b1" compact={false} onOpenGoals={() => {}} /></ShellReads.Provider>);
  await act(async () => {});
  for (const k of LISTS) expect([k, goalsApi[k].mock.calls.length]).toEqual([k, 0]);
  expect(fetchFlags).not.toHaveBeenCalled();
  expect(goalsApi.today).not.toHaveBeenCalled();
  expect(goalsApi.members).not.toHaveBeenCalled();
  expect(fetchMe).not.toHaveBeenCalled();
  await act(async () => { window.dispatchEvent(new CustomEvent(OPEN_TASKS, { detail: {} })); });
  await waitFor(() => expect(goalsApi.weekGoals).toHaveBeenCalledTimes(1));
  for (const k of LISTS) expect([k, goalsApi[k].mock.calls.length]).toEqual([k, 1]);
  expect(fetchFlags).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('4 open')).toBeTruthy();
});

test('Tasks drawer without the shell keeps its own badge read (and still no list while shut)', async () => {
  render(<TaskDrawer businessId="b1" compact={false} onOpenGoals={() => {}} />);
  await waitFor(() => expect(goalsApi.today).toHaveBeenCalledWith('b1', { owner: 'me' }));
  expect(goalsApi.weekGoals).not.toHaveBeenCalled();
});
