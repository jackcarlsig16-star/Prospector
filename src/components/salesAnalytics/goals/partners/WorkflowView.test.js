import { render, screen, fireEvent, within } from '@testing-library/react';
import WorkflowView from './WorkflowView';
import { comparePartners, stepOf, isTouched } from '../../../../constants/partnerPipeline';
import { familyOf } from './partnerTypes';
import { memberLookup } from '../goalsUi';

jest.mock('../CompanyPanel', () => props => <button type="button" data-testid="account-card" data-embedded={String(!!props.embedded)} data-business-id={props.businessId} data-can-edit={String(!!props.canEdit)} data-row={JSON.stringify(props.row)} onClick={props.onChanged} />);

// sales-partners-workflow-v1 Stage 2: grouping, top-5 order, touched counts,
// stage bar filter.
const lookup = memberLookup([{ user_id: 'u-jack', name: 'Jack Carlson' }]);
beforeEach(() => localStorage.clear());
const p = (id, extra) => ({ id, name: id, category: '5. Rental Rewards & Renter Platforms', pipeline_status: 'not_started', owner_user_id: 'u-jack', ...extra });

test('order: hand rank first, then P1 > P2 > P3 > none, hot, tier, name', () => {
  const list = [p('Zed'), p('Bee', { priority: 2 }), p('Ann', { priority: 1, tier: '2' }), p('Cat', { priority: 1, tier: '1' }), p('Dan', { priority: 1, hot: true, tier: '3' }), p('Eve', { sort_rank: '5' }), p('Fay', { sort_rank: 2 })];
  expect(list.sort(comparePartners).map(x => x.name)).toEqual(['Fay', 'Eve', 'Dan', 'Cat', 'Ann', 'Bee', 'Zed']);
});

test('steps, touched, families', () => {
  expect([stepOf('in_sequence'), stepOf('first_email_sent'), stepOf('live'), stepOf('paused'), stepOf(null)]).toEqual([3, 3, 7, null, 0]);
  expect(isTouched({ pipeline_status: 'first_email_drafted' })).toBe(false);
  expect(isTouched({ pipeline_status: 'replied' })).toBe(true);
  expect(isTouched({ pipeline_status: 'paused', last_touch_at: '2026-09-01T00:00:00Z' })).toBe(true);
  expect(['1. A', '7. B', '4. C', '9. D', '13. E', '14. F', null].map(c => familyOf(c).id)).toEqual(['current', 'platforms', 'brokers', 'renters', 'influence', 'professional', 'none']);
});

test('groups by category number, top 5 then "Show N more", every partner once', () => {
  const rent = Array.from({ length: 7 }, (_, i) => p(`R${i}`, { priority: i === 6 ? 1 : null, pipeline_status: i < 2 ? 'replied' : 'not_started' }));
  const cur = [p('C1', { category: '1. Current Partners (active)', pipeline_status: 'live', last_touch_at: '2026-10-01T00:00:00Z' })];
  const all = [...rent, ...cur];
  render(<WorkflowView partners={all} shown={all} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} />);
  const groups = screen.getAllByRole('region').filter(r => r.getAttribute('aria-label') !== 'Top priorities');
  expect(groups.map(g => g.getAttribute('aria-label'))).toEqual(['Current Partners (active)', 'Rental Rewards & Renter Platforms']);
  const rentGroup = groups[1];
  expect(within(rentGroup).getByText('2 of 7 touched')).toBeTruthy();
  const names = () => [...rentGroup.querySelectorAll('[data-partner-id]')].map(e => e.getAttribute('data-partner-id'));
  expect(names()).toEqual(['R6', 'R0', 'R1', 'R2', 'R3']);
  fireEvent.click(within(rentGroup).getByRole('button', { name: 'Show 2 more ▾' }));
  expect(names()).toEqual(['R6', 'R0', 'R1', 'R2', 'R3', 'R4', 'R5']);
  expect(within(screen.getByRole('region', { name: 'Top priorities' })).getByText('R6')).toBeTruthy();
});

test('stage bar segments are buttons that filter', () => {
  const all = [p('A', { pipeline_status: 'replied' }), p('B'), p('C', { pipeline_status: 'in_sequence' }), p('D', { pipeline_status: 'first_email_sent' })];
  const onStage = jest.fn();
  const { rerender } = render(<WorkflowView partners={all} shown={all} lookup={lookup} compact={false} stage={null} onStage={onStage} />);
  const bar = screen.getByRole('group', { name: 'Partners by stage' });
  fireEvent.click(within(bar).getByRole('button', { name: 'Sent 2' }));
  expect(onStage).toHaveBeenCalledWith('first_email_sent');
  rerender(<WorkflowView partners={all} shown={all} lookup={lookup} compact={false} stage="first_email_sent" onStage={onStage} />);
  expect([...document.querySelectorAll('section[aria-label="Rental Rewards & Renter Platforms"] [data-partner-id]')].map(e => e.getAttribute('data-partner-id')).sort()).toEqual(['C', 'D']);
  expect(screen.getByRole('button', { name: 'Showing Sent (2). Clear filter' })).toBeTruthy();
});

// Stage 3: row actions.
const members = [{ user_id: 'u-jack', name: 'Jack Carlson' }, { user_id: 'u-cy', name: 'Cyrus Lee' }];
const actions = extra => ({ members, onNext: jest.fn().mockResolvedValue(), onSignal: jest.fn(), ...extra });

test('Next names the one-step move; Live has none; Paused says Resume', () => {
  const rows = [p('A'), p('B', { pipeline_status: 'first_email_drafted' }), p('C', { pipeline_status: 'in_sequence' }), p('D', { pipeline_status: 'live' }), p('E', { pipeline_status: 'paused' })];
  render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} rowActions={() => actions()} onRank={null} movedNotes={{}} />);
  const grp = document.querySelector('section[aria-label="Rental Rewards & Renter Platforms"]');
  const btn = id => grp.querySelector(`[data-partner-id="${id}"]`);
  expect(within(btn('A')).getByRole('button', { name: 'Next: Start research' })).toBeTruthy();
  expect(within(btn('B')).getByRole('button', { name: 'Next: Mark sent' })).toBeTruthy();
  expect(within(btn('C')).getByRole('button', { name: 'Next: Got a reply' })).toBeTruthy();
  expect(within(btn('D')).queryByRole('button', { name: /^Next/ })).toBeNull();
  expect(within(btn('D')).getByText('✓ Live')).toBeTruthy();
  expect(within(btn('E')).getByRole('button', { name: 'Resume' })).toBeTruthy();
});

test('More menu: every action in words; jump-to-stage sends the stage the screen showed', () => {
  const a = actions();
  const rows = [p('A', { pipeline_status: 'replied' })];
  render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} rowActions={() => a} onRank={null} movedNotes={{}} />);
  const row = document.querySelector('section[aria-label="Rental Rewards & Renter Platforms"] [data-partner-id="A"]');
  fireEvent.click(within(row).getByRole('button', { name: 'More actions for A' }));
  const menu = screen.getByRole('menu');
  expect(within(menu).getAllByRole('menuitem').map(b => b.textContent)).toEqual(['Jump to stage… ›', 'Assign… ›', '🔥 Hot on', 'Snooze 7 days', 'Deprioritize (pause)', 'Add note… ›']);
  fireEvent.click(within(menu).getByText('Jump to stage… ›'));
  // sales-ia-v2 L3: Sent is behind Replied - the jump confirms and sends allow_backward; a No sends nothing.
  window.confirm = jest.fn(() => false);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: /Sent/ }));
  expect(window.confirm).toHaveBeenCalledWith('Move A back to Sent?');
  expect(a.onSignal).not.toHaveBeenCalled();
  window.confirm = jest.fn(() => true);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: /Sent/ }));
  expect(a.onSignal).toHaveBeenCalledWith({ type: 'status', to: 'first_email_sent', expect: 'replied', allow_backward: true });
  fireEvent.click(within(row).getByRole('button', { name: 'More actions for A' }));
  fireEvent.click(within(screen.getByRole('menu')).getByText('Jump to stage… ›'));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: /Meeting/ }));
  expect(a.onSignal).toHaveBeenCalledWith({ type: 'status', to: 'meeting_set', expect: 'replied' });
});

test('viewers get no Next, More or up/down', () => {
  const rows = [p('A'), p('B')];
  render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} rowActions={() => null} onRank={null} movedNotes={{}} />);
  expect(screen.queryByRole('button', { name: /^Next|More actions|Move .* (up|down)/ })).toBeNull();
});

test('▲▼ send the group order with the row moved one place; ends are disabled', () => {
  const onRank = jest.fn();
  const rows = [p('A', { priority: 1 }), p('B', { priority: 2 }), p('C', { priority: 3 })];
  render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} rowActions={() => actions()} onRank={onRank} movedNotes={{ B: 'Moved to Sent · today' }} />);
  const grp = document.querySelector('section[aria-label="Rental Rewards & Renter Platforms"]');
  expect(within(grp).getByRole('button', { name: 'Move A up' }).disabled).toBe(true);
  expect(within(grp).getByRole('button', { name: 'Move C down' }).disabled).toBe(true);
  fireEvent.click(within(grp).getByRole('button', { name: 'Move C up' }));
  expect(onRank).toHaveBeenCalledWith('C', ['A', 'C', 'B']);
  fireEvent.click(within(grp).getByRole('button', { name: 'Move A down' }));
  expect(onRank).toHaveBeenLastCalledWith('A', ['B', 'A', 'C']);
  expect(within(grp).getByText('Moved to Sent · today')).toBeTruthy();
});

// Stage 4: drop-down, hint.
const events = [
  { id: 'e3', event: 'undo', at: '2026-10-06T18:02:00Z', by_user: 'u-jack', meta: { undid: 'e2', undid_event: 'status' } },
  { id: 'e2', event: 'status', from_status: 'first_email_drafted', to_status: 'live', at: '2026-10-06T18:01:00Z', by_user: 'u-jack' },
  { id: 'e1', event: 'note', note: 'Called Dana', at: '2026-10-05T16:00:00Z', by_user: null },
];
const details = extra => ({ canEdit: false, onUpdate: jest.fn(), onEvents: jest.fn().mockResolvedValue(events), bump: 0, people: { load: jest.fn().mockResolvedValue([]), add: jest.fn(), remove: jest.fn() }, domains: { load: jest.fn().mockResolvedValue({ domains: [], suggestions: [], apollo_account: null }), add: jest.fn(), update: jest.fn(), remove: jest.fn() }, onCount: jest.fn(), onCreateTask: jest.fn(), tasksFor: null, ...extra });

// facade-v1 A22 / A23: the expanded row IS the account card's partner layout, embedded (the card itself is tested in
// CompanyPanelFlow.test.js) - one partner editor, no second "Status and next step" body.
test('a row opens the account card\'s partner layout, embedded, on that partner as a board row; one open per group; Escape closes', () => {
  const rows = [p('A', { owner_team: 'homelover', priority: 2 }), p('B', { next_step: 'Send deck', pipeline_status: 'replied' })];
  const onChanged = jest.fn();
  render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} details={{ ...details(), businessId: 'b1', members, onChanged }} />);
  const grp = document.querySelector('section[aria-label="Rental Rewards & Renter Platforms"]');
  const rowA = grp.querySelector('[data-partner-id="A"]');
  expect(within(rowA).queryByTestId('account-card')).toBeNull();
  fireEvent.click(within(rowA).getByTitle('Show research, intel and history'));
  const card = within(rowA).getByTestId('account-card');
  expect([card.dataset.embedded, card.dataset.businessId, card.dataset.canEdit]).toEqual(['true', 'b1', 'false']);
  expect(JSON.parse(card.dataset.row)).toEqual({ type: 'partner', id: 'A', name: 'A', stage: 'not_started', category: '5. Rental Rewards & Renter Platforms', owner_user_id: 'u-jack', owner: 'Jack', owner_team: 'homelover', next_step: null, last_touch_at: null, priority: 2 });
  expect(within(rowA).queryByRole('region', { name: 'Status and next step' })).toBeNull();
  fireEvent.click(card);
  expect(onChanged).toHaveBeenCalledTimes(1);
  const rowB = grp.querySelector('[data-partner-id="B"]');
  fireEvent.click(within(rowB).getByTitle('Show research, intel and history'));
  expect(within(rowA).queryByTestId('account-card')).toBeNull();
  expect(JSON.parse(within(rowB).getByTestId('account-card').dataset.row)).toMatchObject({ id: 'B', stage: 'replied', next_step: 'Send deck' });
  fireEvent.keyDown(rowB, { key: 'Escape' });
  expect(within(rowB).queryByTestId('account-card')).toBeNull();
});
test('while the card is open the row\'s own Next and More step aside (the card\'s Journey and More ▾ are the controls); a Member\'s card can edit', () => {
  const d = { ...details({ canEdit: true }), businessId: 'b1', members, onChanged: jest.fn() };
  const rows = [p('A', { priority: 2 })];
  render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} details={d} canEdit rowActions={() => actions()} />);
  const rowA = document.querySelector('section[aria-label="Rental Rewards & Renter Platforms"] [data-partner-id="A"]');
  expect(within(rowA).getAllByRole('button', { name: /^Next: / })).toHaveLength(1);
  expect(within(rowA).getAllByRole('button', { name: /More actions/ })).toHaveLength(1);
  fireEvent.click(within(rowA).getByTitle('Show research, intel and history'));
  expect(within(rowA).queryAllByRole('button', { name: /^Next: / })).toHaveLength(0);
  expect(within(rowA).queryAllByRole('button', { name: /More actions/ })).toHaveLength(0);
  expect(within(rowA).getByTestId('account-card').dataset.canEdit).toBe('true');
});

// partner-details-drawers-v1: the Key starts closed; a stored choice wins.
test('Key: closed with empty storage, open when stored open, and the toggle writes the choice', () => {
  const rows = [p('A')];
  const { unmount } = render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} />);
  const key = () => screen.getByRole('button', { name: /^Key/ });
  expect(key()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText(/Stages, in order/)).toBeNull();
  fireEvent.click(key());
  expect(key()).toHaveAttribute('aria-expanded', 'true');
  expect(localStorage.getItem('prospector_partners_key')).toBe('open');
  unmount();
  render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} />);
  expect(key()).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(key());
  expect(localStorage.getItem('prospector_partners_key')).toBe('collapsed');
});

test('reorder hint shows for members when up/down are hidden, never for viewers', () => {
  const rows = [p('A'), p('B')];
  const { rerender } = render(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} canEdit rowActions={() => actions()} onRank={null} />);
  expect(screen.getByText('↕ Switch to Team, no filters, to reorder')).toBeTruthy();
  rerender(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} canEdit rowActions={() => actions()} onRank={jest.fn()} />);
  expect(screen.queryByText(/to reorder/)).toBeNull();
  rerender(<WorkflowView partners={rows} shown={rows} lookup={lookup} compact={false} stage={null} onStage={jest.fn()} canEdit={false} onRank={null} />);
  expect(screen.queryByText(/to reorder/)).toBeNull();
});

test('a two-stage filter (Pilot + Live) shows both, with one chip', () => {
  const all = [p('A', { pipeline_status: 'proposal_pilot' }), p('B', { pipeline_status: 'live' }), p('C', { pipeline_status: 'replied' })];
  render(<WorkflowView partners={all} shown={all} lookup={lookup} compact={false} stage={['proposal_pilot', 'live']} onStage={jest.fn()} />);
  expect([...document.querySelectorAll('section[aria-label="Rental Rewards & Renter Platforms"] [data-partner-id]')].map(e => e.getAttribute('data-partner-id')).sort()).toEqual(['A', 'B']);
  expect(screen.getByRole('button', { name: 'Showing Pilot + Live (2). Clear filter' })).toBeTruthy();
});
