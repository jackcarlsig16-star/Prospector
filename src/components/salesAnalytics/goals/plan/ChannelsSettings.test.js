import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ChannelsSettings, { shareReads, dealsNeeded } from './ChannelsSettings';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';

jest.mock('../goalsApi', () => ({ goalsApi: { channels: jest.fn(), planChannel: jest.fn(), actChannel: jest.fn(), undoChannel: jest.fn() } }));

// category-scorecard-v1 Stage 4b - Settings › Plan › Channels over an invented GET goals/channels. 0 network.
const ch = (key, name, kind, extra = {}) => ({ id: `id-${key}`, key, name, kind, band: null, headcount_min: null, headcount_max: null, default_band: false, lives_via_channel: null, lives_basis: null, lives_target: null, share: null, deal_size: null, meetings_per_week: null, owner_user_id: null, counts_as: null, owner: null, verticals: [], stamp: 's1', ...extra });
const ROWS = [ch('ch_small', 'Direct under 500', 'employer', { band: 'under 500', headcount_min: 1, headcount_max: 500, default_band: true, verticals: ['Healthcare', 'Retail'] }), ch('ch_big', 'Direct 500+', 'employer', { band: '500+', headcount_min: 500, lives_target: 360000, share: 0.15 }), ch('ch_brokers', 'Brokers', 'partner', { lives_via_channel: 5000, lives_basis: 'deal size', owner_user_id: 'u1', owner: { id: 'u1', name: 'Jack' } })];
const board = (over = {}) => ({ can_edit: true, channels: ROWS, archived: [], statuses: [{ id: 'planned', word: 'Planned' }, { id: 'proposed', word: 'Proposed' }], kinds: [{ id: 'employer', word: 'Employer' }, { id: 'partner', word: 'Partner' }], counts_as: [{ id: 'employer', word: 'Employer lives' }, { id: 'member', word: 'Member lives' }], members: [{ id: 'u1', name: 'Jack' }, { id: 'u2', name: 'Cyrus' }], ...over });
const mount = (props = {}) => render(<><ChannelsSettings businessId="b1" isOwner {...props} /><ToastHost /></>);
const found = sel => waitFor(() => { const el = document.querySelector(sel); expect(el).toBeTruthy(); return el; });
const field = key => document.querySelector(`[data-field="${key}"] input, [data-field="${key}"] select`);
beforeEach(() => {
  goalsApi.channels.mockResolvedValue(board());
  goalsApi.planChannel.mockImplementation(async (_b, body) => ({ op: body.op, text: body.op === 'create' ? `Add the channel ${body.name}?` : body.op === 'archive' ? 'Archive Brokers?' : body.op === 'reorder' ? 'Move Brokers to place 2 of 3?' : 'Save Brokers?', lines: ['share: not set → 25 %'], unchanged: false, confirm: { ...body, expect: 's1' } }));
  goalsApi.actChannel.mockResolvedValue({ done: 'Brokers saved.', key: 'ch_brokers', event: { id: 'e1' } });
  goalsApi.undoChannel.mockResolvedValue({ undone: 'e1' });
});
afterEach(() => jest.clearAllMocks());

test('nothing seeded: an empty workspace says every company is Uncategorised and offers ＋ Channel to the owner only', async () => {
  goalsApi.channels.mockResolvedValue(board({ channels: [] }));
  const first = mount();
  expect(await found('[data-channels-empty]')).toHaveTextContent('No channel yet: every company reports under Uncategorised');
  expect(document.querySelector('[data-add-channel]')).toBeTruthy();
  first.unmount();
  mount({ isOwner: false });
  await found('[data-channels-empty]');
  expect(document.querySelector('[data-add-channel]')).toBeNull();
});

test('the list: one row per channel in order - kind, band, the default band, its verticals, its owner, lives via channel amber', async () => {
  mount();
  await found('[data-channels-list]');
  expect([...document.querySelectorAll('[data-channel]')].map(r => r.dataset.channel)).toEqual(['ch_small', 'ch_big', 'ch_brokers']);
  const facts = key => document.querySelector(`[data-channel="${key}"] [data-channel-facts]`).textContent;
  expect([facts('ch_small'), facts('ch_big'), facts('ch_brokers')]).toEqual(['Employer · under 500 · default band · 2 verticals', 'Employer · 500+ · no verticals mapped', 'Partner · no verticals mapped · Jack']);
  expect(document.querySelector('[data-channel="ch_brokers"] [data-channel-plan]')).toHaveTextContent('5,000 lives via channel');
  expect(document.querySelector('[data-channel="ch_big"] [data-channel-plan]')).toHaveTextContent('target 360,000 · 15 %');
  expect([shareReads('25'), shareReads('0.25'), shareReads('25%'), shareReads(''), shareReads('150')]).toEqual(['reads as 25 %', 'reads as 25 %', 'reads as 25 %', 'type 25 or 0.25', 'not a share: type 25 or 0.25']);
});

test('＋ Channel: the modal asks name and kind; an employer gets a band and the default box, a partner does not; Save is plan -> the confirm card -> act, then a done line with Undo', async () => {
  mount();
  fireEvent.click(await found('[data-add-channel]'));
  await found('[data-channel-modal="new"]');
  fireEvent.change(field('name'), { target: { value: 'Credit unions' } });
  expect(field('headcount_min')).toBeTruthy();
  fireEvent.change(field('kind'), { target: { value: 'partner' } });
  expect(field('headcount_min')).toBeNull();
  expect(field('default_band')).toBeNull();
  fireEvent.change(field('lives_via_channel'), { target: { value: '20,000' } });
  fireEvent.change(field('share'), { target: { value: '25' } });
  expect(document.querySelector('[data-field="share"]')).toHaveTextContent('reads as 25 %');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.planChannel).toHaveBeenCalledWith('b1', { op: 'create', kind: 'partner', name: 'Credit unions', lives_via_channel: 20000, lives_basis: null, lives_target: null, share: 0.25, deal_size: null, meetings_per_week: null, owner_user_id: null, counts_as: null, eoy_goal_count: null, eoy_goal_label: null, status: 'planned', parent_key: null }));
  expect(goalsApi.actChannel).not.toHaveBeenCalled();
  fireEvent.click(within(await found('[data-channel-confirm="create"]')).getByRole('button', { name: /Add/ }));
  await waitFor(() => expect(goalsApi.actChannel).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('Brokers saved.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
  await waitFor(() => expect(goalsApi.undoChannel).toHaveBeenCalledWith('b1', 'e1'));
});

test('Edit sends only what moved and the kind is set once; a share that is not one blocks Save; Archive asks with the card; the arrows ask to move', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Brokers' }));
  await found('[data-channel-modal="ch_brokers"]');
  expect(field('kind')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(field('share'), { target: { value: '150' } });
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(field('share'), { target: { value: '0.25' } });
  fireEvent.change(field('owner'), { target: { value: 'u2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.planChannel).toHaveBeenCalledWith('b1', { op: 'edit', key: 'ch_brokers', share: 0.25, owner_user_id: 'u2' }));
  fireEvent.click(within(await found('[data-channel-confirm="edit"]')).getByRole('button', { name: /^Cancel/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
  await waitFor(() => expect(goalsApi.planChannel).toHaveBeenLastCalledWith('b1', { op: 'archive', key: 'ch_brokers' }));
  await found('[data-channel-confirm="archive"]');
});

test('reorder by the arrows; an archived channel is brought back from the fold; a member has no control', async () => {
  goalsApi.channels.mockResolvedValue(board({ archived: [ch('ch_old', 'Old channel', 'partner')] }));
  const first = mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Move Brokers up' }));
  await waitFor(() => expect(goalsApi.planChannel).toHaveBeenCalledWith('b1', { op: 'reorder', key: 'ch_brokers', to: 1 }));
  fireEvent.click(within(await found('[data-channel-confirm="reorder"]')).getByRole('button', { name: /Move/ }));
  await waitFor(() => expect(goalsApi.actChannel).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: /Archived: 1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Bring Old channel back' }));
  await waitFor(() => expect(goalsApi.planChannel).toHaveBeenLastCalledWith('b1', { op: 'restore', key: 'ch_old' }));
  first.unmount();
  mount({ isOwner: false });
  await found('[data-channels-list]');
  expect(screen.queryByRole('button', { name: 'Edit Brokers' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Move Brokers up' })).toBeNull();
});

test('goals-loop-v1 Stage 2: a proposed sub-channel shows its pill, its parent and its end-of-year goal beside the arithmetic; the modal sends only the four fields that moved', async () => {
  goalsApi.channels.mockResolvedValue(board({ channels: [...ROWS, ch('ch_peos', 'PEOs', 'partner', { status: 'proposed', parent_key: 'ch_brokers', parent: 'Brokers', eoy_goal_count: 3, eoy_goal_label: 'PEO partnerships', deals_needed: 5 })] }));
  mount();
  const row = await found('[data-channel="ch_peos"]');
  expect(row.querySelector('[data-channel-status]')).toHaveTextContent('proposed');
  expect(row.querySelector('[data-channel-facts]').textContent).toMatch(/· under Brokers$/);
  expect(row.querySelector('[data-channel-eoy]')).toHaveTextContent('EOY 3 PEO partnerships · 5 deals by the arithmetic');
  expect(document.querySelector('[data-channel="ch_big"] [data-channel-status]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit PEOs' }));
  await found('[data-channel-modal="ch_peos"]');
  expect([field('status').value, field('parent_key').value, field('eoy_goal_count').value]).toEqual(['proposed', 'ch_brokers', '3']);
  expect([...field('parent_key').options].map(o => o.textContent)).toEqual(['No parent · top level', 'Brokers']);
  fireEvent.change(field('status'), { target: { value: 'planned' } });
  fireEvent.change(field('eoy_goal_count'), { target: { value: '4' } });
  fireEvent.change(field('parent_key'), { target: { value: '' } });
  fireEvent.click(within(document.querySelector('[data-channel-modal="ch_peos"]')).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.planChannel).toHaveBeenCalledWith('b1', { op: 'edit', key: 'ch_peos', eoy_goal_count: 4, status: 'planned', parent_key: null }));
  expect([dealsNeeded(1200000, 250000), dealsNeeded(null, 5)]).toEqual(['lives ÷ deal size = 4.8 deals', 'deals needed: type the lives target and the deal size']);
});
