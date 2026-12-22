import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import PipelineView from './PipelineView';
import { goalsApi } from './goalsApi';
import { fetchOpportunities, createOpportunity, updateOpportunity } from '../pipelineApi';
import { OPEN_TASKS } from './goalsApi';
import { ToastHost } from '../../../ui/overlay/Toast';

// pipeline-board-v1 Stage 2 - Goals > Pipeline; pipeline-wide-table-v1 Stage 2 - the board is a DataTable.
// jsdom has no matchMedia; PipelineView reads it for its phone list.
window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || jest.fn();
jest.mock('./goalsApi', () => ({ ...jest.requireActual('./goalsApi'), goalsApi: { ...jest.requireActual('./goalsApi').goalsApi, pipelineBoard: jest.fn(), pinCompany: jest.fn(), undoFlow: jest.fn(), partnerSignal: jest.fn(), partnerUndo: jest.fn(), advanceStage: jest.fn(), updatePartner: jest.fn(),
  members: jest.fn(), companyDetail: jest.fn(), addCompanyNote: jest.fn(), addToPipeline: jest.fn(), runCompanyResearch: jest.fn(), createWeekGoal: jest.fn(), deleteWeekGoal: jest.fn(), undoTodoEvent: jest.fn(() => Promise.resolve({})), todoEvents: jest.fn(() => Promise.resolve([])), updateTarget: jest.fn(), copyBundle: jest.fn(), checkCompanyApollo: jest.fn(), addCompanyContact: jest.fn(), rejectTarget: jest.fn(), promoteTarget: jest.fn(), bookMeeting: jest.fn(), markContacted: jest.fn(), notNow: jest.fn(), updateWeekGoal: jest.fn(),
  addPerson: jest.fn(), createTarget: jest.fn(), createPartner: jest.fn(), partnerDupeCheck: jest.fn(), people: jest.fn() } }));
jest.mock('../pipelineApi', () => ({ fetchOpportunities: jest.fn(), createOpportunity: jest.fn(), updateOpportunity: jest.fn(), archiveOpportunity: jest.fn() }));

const CHANNELS = { partner: ['all', 'partners'], employer: ['all'], target: ['all', 'targets'], apollo: ['apollo'], visitor: ['website'] };
const row = (id, type, color, extra = {}) => ({
  type, id, name: id, stage: 's', stage_label: 'Stage', color, owner_team: null, owner: null, tier: null,
  next_step: null, next_step_due: null, last_touch_at: null, top: false, record_id: null,
  channel: 'unknown', priority: null, priority_set_by: null, priority_set_at: null, covered_lives: null, visited: null, work: null, channels: CHANNELS[type], ...extra,
});
const ROWS = [
  row('Gallagher', 'partner', 'yellow', { top: true, owner_team: 'homelover', owner: 'Jack', tier: '1', stage: 'replied', stage_label: 'Replied', category: '4. Mid-Market Benefits Brokers', next_step: 'Send the one-pager' }),
  row('Solidcore', 'employer', 'yellow', { owner_team: 'upside', stage: 'target', stage_label: 'Target', next_step: 'Call', next_step_due: '2026-10-20' }),
  row('OneDigital', 'partner', 'blue', { owner_team: 'upside', tier: '2', stage: 'not_started', stage_label: 'Not started' }),
  row('New Target', 'target', 'light'),
  row('Old Union', 'employer', 'faded'),
];
const APOLLO = row('Fresh Co', 'apollo', 'gray', { last_touch_at: '2026-10-07T15:00:00Z' });

const VISITOR = row('Acme Visit', 'visitor', 'light', { channel: 'website_visit', stage: 'visited', stage_label: 'Website visit', priority: 1, visited: { last_visit: '2026-10-20', visits_7d: 6, pulled_on: '2026-10-20', priority: 1 } });
// sales-ia-v2 P4 - GET goals/company for the panel body (the header comes from the row).
const NO_INTEREST = { items: [], strongest: null, newest_id: null, dismissed: false, show: false };
const DETAIL = { todos: [{ id: 't1', text: 'Send the deck', owner: 'Jack Carlson', owner_user_id: 'u1', due_date: '2026-10-22' }], waiting: [], visits: [], signals: [],
  recent: [{ id: 'e1', event: 'note', at: '2026-10-15T10:00:00Z', note: 'Newest note' }], people: [], research: { runs: [], today: 0, cap: 5 }, decisions: [], terms: [],
  interest: NO_INTEREST, timeline: [], decision_makers: [] };
// company-panel-v2 L3 - a fresh click on Gallagher: the band, the People pill and the timeline row.
const CLICK = { id: 'ev-click', kind: 'click', count: 1, step: 1, at: '2026-10-19T12:00:00Z', person: { contact_id: 'c-pat', name: 'Pat Lee' }, text: 'Pat Lee clicked Step 1' };
const INTEREST_DETAIL = { ...DETAIL, interest: { items: [CLICK], strongest: CLICK, newest_id: 'ev-click', dismissed: false, show: true },
  timeline: [{ id: 'ev-click', kind: 'clicked', at: '2026-10-19T12:00:00Z', step: 1, person: CLICK.person, count: null, text: 'Pat Lee clicked Step 1' }],
  people: [{ id: 'p:c-pat', contact_id: 'c-pat', name: 'Pat Lee', title: 'VP', linkedin_url: null, source: 'apollo', status: 'new', signal: { kind: 'click', count: 1, step: 1, at: '2026-10-19T12:00:00Z', text: 'clicked Step 1' } }] };
const MEMBERS = [{ user_id: 'u1', name: 'Jack Carlson', role: 'owner' }, { user_id: 'u2', name: 'Cyrus Test', role: 'member' }];

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  window.confirm = jest.fn(() => true);
  goalsApi.pipelineBoard.mockImplementation(() => Promise.resolve([...ROWS, APOLLO]));
  goalsApi.partnerSignal.mockResolvedValue({ event: { id: 'ev1' } });
  goalsApi.partnerUndo.mockResolvedValue({});
  goalsApi.updatePartner.mockResolvedValue({});
  goalsApi.members.mockResolvedValue(MEMBERS);
  goalsApi.companyDetail.mockImplementation((b, type, id) => Promise.resolve({ ...DETAIL, record: { type, id, name: id, stage: 's', next_step: type === 'partner' || type === 'employer' ? [...ROWS, APOLLO, VISITOR].find(r => r.id === id)?.next_step ?? null : undefined } }));
  goalsApi.addCompanyNote.mockResolvedValue({});
  goalsApi.createWeekGoal.mockResolvedValue({ id: 'wg1', owner_user_id: 'u2', event_id: 'ev-wg1' });
  goalsApi.deleteWeekGoal.mockResolvedValue({});
  goalsApi.addToPipeline.mockResolvedValue({ created: { type: 'target', id: 't9', name: 'Acme Visit' } });
  goalsApi.runCompanyResearch.mockResolvedValue({ run: { status: 'running' } });
  updateOpportunity.mockResolvedValue({});
  fetchOpportunities.mockResolvedValue([{ id: 'Solidcore', organization: 'Solidcore', org_type: 'employer', stage: 'meeting' }]);
});
// sales-ia-v2: the screen's buttons portal into the frame row's tools slot.
// companies-v2 C4: most fixtures have no priority, so every group starts open unless a test asks for the defaults.
const setup = (extra = {}, { defaultGroups = false } = {}) => {
  if (!defaultGroups && localStorage.getItem('prospector_pipeline_groups') == null) localStorage.setItem('prospector_pipeline_groups', '[]');
  const props = { businessId: 'b1', canEdit: true, onOpenPartner: jest.fn(), onOpenCompanies: jest.fn(), ...extra };
  if (!document.getElementById('sales-frame-tools')) { const slot = document.createElement('div'); slot.id = 'sales-frame-tools'; document.body.appendChild(slot); }
  render(<PipelineView {...props} />);
  return props;
};
const channelBtn = name => within(screen.getByRole('group', { name: 'Channel' })).getByRole('button', { name: new RegExp(`^${name}`) });
// The rows of one group: everything after its header row up to the next header row.
const section = name => {
  let tr = screen.getByRole('heading', { name: new RegExp(`^${name}`) }).closest('tr').nextElementSibling;
  const box = document.createElement('div');
  while (tr && !tr.classList.contains('ui-table__group')) { box.appendChild(tr.cloneNode(true)); tr = tr.nextElementSibling; }
  return box;
};

// companies-v2 C4 - grouped by priority: "P1 · Strong n" headers in the pill hue, then No priority; empty groups drop out.
const PRIO_ROWS = [
  row('Hot Co', 'employer', 'green', { priority: 1 }), row('Warm Co', 'partner', 'yellow', { priority: 2 }), row('Warm Two', 'employer', 'blue', { priority: 2 }),
  row('Watch Co', 'employer', 'gray', { priority: 3 }), row('Noise Co', 'partner', 'faded', { priority: 4 }), row('Blank Co', 'employer', 'light'),
];
// todo-events-v1: CRA resets mock implementations before each test - the to-do event reads resolve empty unless a test says otherwise
beforeEach(() => { goalsApi.todoEvents.mockResolvedValue([]); goalsApi.undoTodoEvent.mockResolvedValue({}); });

test('groups and counts come from the rows: P1-P4 in order, then No priority; words from PRIORITY_WORD in the pill hue; the row bar stays the stage band', async () => {
  goalsApi.pipelineBoard.mockResolvedValue(PRIO_ROWS);
  setup();
  await screen.findByText('Hot Co');
  const heads = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent.trim());
  expect(heads).toEqual(['P1 · Strong 1', 'P2 · Good 2', 'P3 · Low 1', 'P4 · Low 1', 'No priority 1']);
  expect(within(section('P2 · Good')).getByText('Warm Two')).toBeTruthy();
  expect(within(section('No priority')).getByText('Blank Co')).toBeTruthy();
  const word = screen.getByText('P1 · Strong', { selector: '.ui-table__gword' });
  expect(word).toHaveClass('ui-table__gword');
  expect(word.style.getPropertyValue('--gword-color')).toBe('var(--sa-prio-p1)');
  expect(screen.getByText('Hot Co').closest('tr').style.getPropertyValue('--ui-row-bar')).toBe('var(--sa-good)');
  expect(channelBtn('All').textContent).toBe('All6');
  cleanup();
  goalsApi.pipelineBoard.mockResolvedValue(PRIO_ROWS.slice(0, 3));
  setup();
  await screen.findByText('Hot Co');
  expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent.trim())).toEqual(['P1 · Strong 1', 'P2 · Good 2']);
});

test('P3, P4 and No priority start collapsed, P1 / P2 open; a toggle is remembered under prospector_pipeline_groups', async () => {
  goalsApi.pipelineBoard.mockResolvedValue(PRIO_ROWS);
  setup({}, { defaultGroups: true });
  await screen.findByText('Hot Co', {}, { timeout: 15000 });
  const table = () => within(screen.getByRole('table'));
  const toggle = name => table().getByRole('button', { name: new RegExp(`^${name}`) });
  expect(toggle('P1 · Strong')).toHaveAttribute('aria-expanded', 'true');
  expect(toggle('P2 · Good')).toHaveAttribute('aria-expanded', 'true');
  expect(toggle('P3 · Low')).toHaveAttribute('aria-expanded', 'false');
  expect(toggle('P4 · Low')).toHaveAttribute('aria-expanded', 'false');
  expect(toggle('No priority')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('Watch Co')).toBeNull();
  expect(screen.queryByText('Blank Co')).toBeNull();
  fireEvent.click(toggle('P3 · Low'));
  expect(screen.getByText('Watch Co')).toBeTruthy();
  fireEvent.click(toggle('P1 · Strong'));
  expect(screen.queryByText('Hot Co')).toBeNull();
  expect(JSON.parse(localStorage.getItem('prospector_pipeline_groups'))).toEqual(['p4', 'none', 'p1']);
  cleanup();
  setup({}, { defaultGroups: true });
  await screen.findByText('Watch Co', {}, { timeout: 15000 });
  expect(screen.queryByText('Hot Co')).toBeNull();
  expect(toggle('P1 · Strong')).toHaveAttribute('aria-expanded', 'false');
  localStorage.setItem('prospector_pipeline_groups', '{bad json');
  cleanup();
  setup({}, { defaultGroups: true });
  await screen.findByText('Hot Co', {}, { timeout: 15000 });
  expect(screen.queryByText('Watch Co')).toBeNull();
}, 60000);

test('one filter row: type, team, owner, search; the channel counts follow the filters; Clear resets all', async () => {
  setup();
  await screen.findByText('Solidcore');
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'partner' } });
  expect(screen.queryByText('Solidcore')).toBeNull();
  expect(screen.getByText('OneDigital')).toBeTruthy();
  expect(channelBtn('All').textContent).toBe('All2');
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'upside' } });
  expect(screen.queryByText('Gallagher')).toBeNull();
  expect(screen.getByText('Solidcore')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Team'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'Jack' } });
  expect(screen.queryByText('Solidcore')).toBeNull();
  fireEvent.change(screen.getByLabelText('Owner'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Search companies'), { target: { value: 'one' } });
  expect(screen.getByText('OneDigital')).toBeTruthy();
  expect(screen.queryByText('Solidcore')).toBeNull();
  fireEvent.change(screen.getByLabelText('Stage'), { target: { value: 'Not started' } });
  expect(screen.getByText('OneDigital')).toBeTruthy();
  // companies-v2 C3: the active-filter line's Clear all resets every filter and the line leaves.
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
  expect(screen.getByText('Solidcore')).toBeTruthy();
  expect(screen.getByLabelText('Search companies').value).toBe('');
  expect(document.querySelector('[data-active-filters]')).toBeNull();
});

test('active-filter line: only while something narrows the set; "Showing n of N · sorted by …"; each chip removes its one filter; Clear all', async () => {
  setup();
  await screen.findByText('Solidcore');
  expect(document.querySelector('[data-active-filters]')).toBeNull();
  fireEvent.change(screen.getByLabelText('Owner'), { target: { value: 'Jack' } });
  fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'homelover' } });
  fireEvent.click(screen.getByRole('button', { name: 'Visited 7 d' }));
  fireEvent.click(screen.getByRole('button', { name: 'Visited 7 d' }));
  fireEvent.click(screen.getByRole('button', { name: 'Has open to-do' }));
  const line = () => within(document.querySelector('[data-active-filters]'));
  expect(document.querySelector('[data-active-filters]').textContent).toMatch(/^Showing 0 of 5 · sorted by priority ·/);
  expect(screen.getByLabelText('Owner').closest('.ui-filter--pill')).toHaveAttribute('data-active');
  expect(screen.getByLabelText('Stage').closest('.ui-filter--pill')).not.toHaveAttribute('data-active');
  fireEvent.click(line().getByRole('button', { name: 'Remove filter Has open to-do' }));
  expect(screen.getByRole('button', { name: 'Has open to-do' })).toHaveAttribute('aria-pressed', 'false');
  expect(document.querySelector('[data-active-filters]').textContent).toMatch(/^Showing 1 of 5 ·/);
  fireEvent.click(line().getByRole('button', { name: 'Remove filter Owner: Jack' }));
  expect(screen.getByLabelText('Owner').value).toBe('');
  expect(screen.getByLabelText('Team').value).toBe('homelover');
  expect(line().getAllByRole('button').map(b => b.textContent)).toEqual(['Team: HomeLover×', 'Clear all']);
  fireEvent.click(screen.getByRole('button', { name: /^Last touch/ }));
  expect(document.querySelector('[data-active-filters]').textContent).toMatch(/sorted by Last touch ·/);
  fireEvent.click(line().getByRole('button', { name: 'Clear all' }));
  expect(document.querySelector('[data-active-filters]')).toBeNull();
  expect(screen.getByLabelText('Team').value).toBe('');
  expect(screen.getByText('OneDigital')).toBeTruthy();
});

test('CHANNEL_ICON: a glyph on every channel chip and in the Channel cell (glyph + word); a channel with 0 is dashed and last', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([...ROWS.slice(0, 2).map(r => ({ ...r, channel: 'website_visit' })), APOLLO]);
  setup();
  await screen.findByText('Solidcore');
  const chips = within(screen.getByRole('group', { name: 'Channel' })).getAllByRole('button');
  expect(chips.every(b => b.querySelector('svg'))).toBe(true);
  expect(chips.map(b => b.dataset.channel)).toEqual(['all', 'apollo', 'partners', 'website', 'scout', 'call_notes', 'targets']);
  expect(chips.filter(b => b.classList.contains('ui-chip--empty')).map(b => b.dataset.channel)).toEqual(['website', 'scout', 'call_notes', 'targets']);
  expect(within(screen.getByRole('group', { name: 'Filters' })).getAllByRole('button').map(b => [b.textContent, !!b.querySelector('svg')])).toEqual([['Visited 7 d', true], ['Has open to-do', true], ['Overdue', true]]);
  const cell = screen.getByText('Solidcore').closest('tr').querySelector('[data-channel-cell]');
  expect(cell.dataset.channelCell).toBe('website_visit');
  expect(cell.querySelector('svg')).toBeTruthy();
  expect(cell.textContent).toBe('Website visit');
});

test('channel buttons: All = records; Apollo outbound shows the Apollo-only company; ?channel= opens on that channel', async () => {
  setup();
  await screen.findByText('Solidcore');
  expect(goalsApi.pipelineBoard).toHaveBeenCalledWith('b1', true);
  expect(screen.queryByText('Fresh Co')).toBeNull();
  expect(channelBtn('All')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(channelBtn('Apollo outbound'));
  expect(await screen.findByText('Fresh Co')).toBeTruthy();
  expect(screen.queryByText('Solidcore')).toBeNull();
  expect(window.location.search).toContain('channel=apollo');
  fireEvent.click(channelBtn('All'));
  expect(window.location.search).not.toContain('channel=');
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/?tab=pipeline&channel=website_visit');
  goalsApi.pipelineBoard.mockResolvedValue([...ROWS, row('Acme Widgets', 'visitor', 'light', { priority: 1 })]);
  setup();
  expect(await screen.findByText('Acme Widgets')).toBeTruthy();
  expect(channelBtn('Website visitors')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Visitor report' })).toBeTruthy();
  window.history.replaceState(null, '', '/');
});

test('one line per company: aligned cells, record id on hover, sort by Due inside a band', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([
    row('Beta Co', 'employer', 'yellow', { next_step_due: '2026-10-22', record_id: 'R-2', next_step: 'Send deck' }),
    row('Alpha Co', 'employer', 'yellow', { next_step_due: '2026-10-20', record_id: 'R-1' }),
    row('Gamma Co', 'partner', 'yellow'),
  ]);
  setup();
  await screen.findByText('Beta Co');
  const cells = tr => [...tr.querySelectorAll('td')].map(td => td.textContent);
  const beta = screen.getByText('Beta Co').closest('tr');
  expect(cells(beta).length).toBe(20); // company-workflow-v1: + Employees, Reach, Clients; homelover-flow-v1: + Reached
  expect([0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(i => cells(beta)[i])).toEqual(['☆', 'Beta Co', 'Employer', '—', 'Stage', '—', '—', '—', 'Send deck', 'Oct 22', '—', '—', '—', '—', '—']);
  expect(within(beta).queryByLabelText('Priority for Beta Co')).toBeNull();
  expect(beta.querySelector('td.ui-table__sticky').title).toBe('Beta Co · R-2');
  expect(screen.getByRole('columnheader', { name: /^Company/ })).toHaveAttribute('aria-sort', 'none');
  const order = () => [...document.querySelectorAll('tr[data-row] td.ui-table__sticky')].map(td => td.textContent);
  expect(order()).toEqual(['Beta Co', 'Alpha Co', 'Gamma Co']);
  fireEvent.click(screen.getByRole('button', { name: /^Due/ }));
  expect(order()).toEqual(['Alpha Co', 'Beta Co', 'Gamma Co']);
  expect(screen.getByRole('columnheader', { name: /^Due/ })).toHaveAttribute('aria-sort', 'ascending');
  fireEvent.click(screen.getByRole('button', { name: /^Due/ }));
  expect(order()).toEqual(['Beta Co', 'Alpha Co', 'Gamma Co']);
  fireEvent.click(screen.getByRole('button', { name: /^Due/ }));
  expect(order()).toEqual(['Beta Co', 'Alpha Co', 'Gamma Co']);
  expect(screen.getByText('Beta Co').closest('tr').style.getPropertyValue('--ui-row-bar')).toBe('var(--sa-warn)');
});

test('★ the star is the pin for a partner and an employer alike (one route); the star fills', async () => {
  goalsApi.pinCompany.mockResolvedValue({ pin: {}, event: { id: 'ev1' }, undo: { kind: 'flow', id: 'ev1' } });
  setup();
  await screen.findByText('Solidcore');
  fireEvent.click(screen.getByRole('button', { name: 'Star OneDigital' }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenCalledWith('b1', 'partner', 'OneDigital', { action: 'pin' }));
  fireEvent.click(screen.getByRole('button', { name: 'Star Solidcore' }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenCalledWith('b1', 'employer', 'Solidcore', { action: 'pin' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Unstar Solidcore' })).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(screen.getByRole('button', { name: 'Unstar Gallagher' }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenCalledWith('b1', 'partner', 'Gallagher', { action: 'unpin' }));
  expect(updateOpportunity).not.toHaveBeenCalled();
  expect(goalsApi.partnerSignal).not.toHaveBeenCalled();
});

test('no cap (top-targets-v1 Q4): a 26th star pins like any other', async () => {
  goalsApi.pinCompany.mockResolvedValue({ pin: {}, event: { id: 'ev1' }, undo: { kind: 'partner', id: 'ev1' } });
  const full = Array.from({ length: 25 }, (_, i) => row(`P${i}`, 'partner', 'gray', { top: true }));
  goalsApi.pipelineBoard.mockResolvedValue([...full, row('Extra', 'partner', 'gray')]);
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Star Extra' }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenCalledWith('b1', 'partner', 'Extra', { action: 'pin' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Unstar Extra' })).toHaveAttribute('aria-pressed', 'true'));
});

test('click-through: every row but a signal opens the account card; the window is complete - no footer, no "Open full card", one ✕ (facade-v1 Stage 3); the opportunity side panel never opens from it', async () => {
  const props = setup();
  const close = name => fireEvent.click(within(screen.getByRole('dialog', { name })).getByRole('button', { name: 'Close' }));
  fireEvent.click(await screen.findByRole('button', { name: 'OneDigital' }));
  const panel = screen.getByRole('dialog', { name: 'OneDigital' });
  expect(panel.querySelector('[data-company-panel="partner"]')).toBeTruthy();
  expect(props.onOpenPartner).not.toHaveBeenCalled();
  expect(goalsApi.companyDetail).toHaveBeenCalledWith('b1', 'partner', 'OneDigital');
  expect(within(panel).queryByRole('button', { name: /^Open .* →$|Open full card/ })).toBeNull();
  expect(panel.textContent).not.toMatch(/Esc closes/);
  expect(within(panel).getAllByRole('button', { name: /^Close/ })).toHaveLength(1);
  close('OneDigital');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'New Target' }));
  expect(screen.getByRole('dialog', { name: 'New Target' }).querySelector('[data-company-panel="target"]')).toBeTruthy();
  close('New Target');
  fireEvent.click(screen.getByRole('button', { name: 'Solidcore' }));
  expect(screen.getByRole('dialog', { name: 'Solidcore' }).querySelector('[data-company-panel="employer"]')).toBeTruthy();
  expect(screen.queryByText('Edit opportunity')).toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(channelBtn('Apollo outbound'));
  fireEvent.click(await screen.findByRole('button', { name: 'Fresh Co' }));
  expect(screen.getByRole('dialog', { name: 'Fresh Co' }).querySelector('[data-company-panel="apollo"]')).toBeTruthy();
  expect(props.onOpenCompanies).not.toHaveBeenCalled();
});

// FIX pipeline-quick-fixes-v1 A - the one primary "+ Add ▾" opens a menu; Employer = the existing panel.
const openAdd = item => { fireEvent.click(screen.getByRole('button', { name: '+ Add ▾' })); fireEvent.click(within(screen.getByRole('menu', { name: 'Add' })).getByRole('menuitem', { name: item })); };
test('+ Add ▾ › Employer opens a blank panel; save creates through the route and reloads; a reuse says so', async () => {
  setup();
  await screen.findByText('Solidcore');
  createOpportunity.mockResolvedValueOnce({ opportunity: { id: 'n1', organization: 'Zeta Labs' } });
  openAdd('Employer');
  expect(screen.getByText('Add opportunity')).toBeTruthy();
  fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Zeta Labs' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(createOpportunity).toHaveBeenCalledWith('b1', expect.objectContaining({ organization: 'Zeta Labs' })));
  await waitFor(() => expect(screen.queryByText('Add opportunity')).toBeNull());
  expect(goalsApi.pipelineBoard).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('status')).toBeNull();

  createOpportunity.mockResolvedValueOnce({ opportunity: { id: 'Solidcore', organization: 'Solidcore' }, reused: true });
  openAdd('Employer');
  fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'solidcore inc' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect((await screen.findByRole('status')).textContent).toBe('Solidcore is already in the pipeline - no new row added.');
});

test('page actions: TABLE (Columns) · SHEET (Export · Update, full old text as name + title) · + Add; a Viewer gets no SHEET and no + Add', async () => {
  setup();
  await screen.findByText('Solidcore');
  const bar = document.querySelector('#sales-frame-tools [data-page-actions]');
  expect([...bar.querySelectorAll('[data-action-group]')].map(g => g.dataset.actionGroup)).toEqual(['table', 'sheet', 'add']);
  const table = within(screen.getByRole('group', { name: 'Table' }));
  expect(table.getAllByRole('button').map(b => b.textContent)).toEqual(['Columns']);
  const sheet = within(screen.getByRole('group', { name: 'Sheet' }));
  expect(sheet.getAllByRole('button').map(b => b.textContent)).toEqual(['Export', 'Update']);
  expect(sheet.getByRole('button', { name: 'Export joint sheet' }).title).toMatch(/^Export joint sheet/);
  expect(sheet.getByRole('button', { name: 'Update from sheet' }).title).toMatch(/^Update from sheet/);
  expect(bar.querySelectorAll('.ui-actions__word').length).toBe(2);
  expect(within(bar).getByRole('button', { name: '+ Add ▾' })).toBeTruthy();
  cleanup();
  document.body.innerHTML = '';
  setup({ canEdit: false });
  await screen.findByText('Solidcore');
  expect([...document.querySelectorAll('[data-action-group]')].map(g => g.dataset.actionGroup)).toEqual(['table']);
  expect(screen.queryByRole('button', { name: '+ Add ▾' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Update from sheet' })).toBeNull();
  expect(screen.queryByLabelText('Priority for Solidcore')).toBeNull();
});

test('priority cell: read-only for Members too - the level\'s tag, no select', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([row('Hot Co', 'employer', 'green', { priority: 1 }), row('Blank Co', 'employer', 'light')]);
  setup();
  const hot = (await screen.findByText('Hot Co')).closest('tr');
  expect(within(hot).getByText('P1')).toBeTruthy();
  expect(screen.queryByLabelText(/^Priority for /)).toBeNull();
  expect(document.querySelector('select[data-priority]')).toBeNull();
});

test('expired pin: a hollow star, never filled - Renew or Unpin from its menu and from the company window', async () => {
  const OLD = row('Old Pin', 'employer', 'yellow', { top: false, pin_expired: true, pinned_until: '2026-10-01T00:00:00+00:00' });
  goalsApi.pipelineBoard.mockResolvedValue([OLD, row('Gone Pin', 'partner', 'yellow', { top: false, pin_expired: true, pinned_until: '2026-10-02T00:00:00+00:00' })]);
  goalsApi.pinCompany.mockResolvedValue({ pin: null, event: { id: 'ev0' }, undo: { kind: 'partner', id: 'ev0' } });
  setup();
  const gone = await screen.findByRole('button', { name: 'Pin expired: Gone Pin. Renew or unpin' });
  expect(gone).toHaveAttribute('data-star', 'expired');
  fireEvent.click(gone);
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Renew 30 more days', 'Unpin']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenCalledWith('b1', 'partner', 'Gone Pin', { action: 'unpin' }));
  expect(await screen.findByRole('button', { name: 'Star Gone Pin' })).toHaveAttribute('aria-pressed', 'false');
  goalsApi.pinCompany.mockResolvedValue({ pin: { until: '2026-12-13T00:00:00+00:00' }, event: { id: 'ev1' }, undo: { kind: 'flow', id: 'ev1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Old Pin' }));
  // the window's control is the star's own (ruling of Nov 18): the same menu, then the done line with Undo
  const panel = within(screen.getByRole('dialog', { name: 'Old Pin' }));
  const inPanel = panel.getByRole('button', { name: 'Pin expired: Old Pin. Renew or unpin' });
  expect([inPanel.textContent, inPanel.getAttribute('data-star')]).toEqual(['Renew', 'expired']);
  fireEvent.click(inPanel);
  expect(within(screen.getByRole('menu', { name: 'Pin · Old Pin' })).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Renew 30 more days', 'Unpin']);
  fireEvent.click(screen.getByRole('menuitem', { name: /^Renew/ }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenCalledWith('b1', 'employer', 'Old Pin', { action: 'renew', expect: { pinned_until: '2026-10-01T00:00:00+00:00' } }));
  expect((await within(screen.getByRole('dialog', { name: 'Old Pin' })).findByRole('button', { name: 'Pinned: Old Pin. Edit, renew or unpin' })).textContent).toBe('Pinned');
  expect(await screen.findByText('Old Pin: Pin renewed for 30 days')).toBeInTheDocument();
  goalsApi.undoFlow.mockResolvedValue({});
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(goalsApi.undoFlow).toHaveBeenCalledWith('b1', 'ev1'));
  expect((await within(screen.getByRole('dialog', { name: 'Old Pin' })).findByRole('button', { name: 'Pin expired: Old Pin. Renew or unpin' })).textContent).toBe('Renew');
});

test('Viewer: stars are read-only; employer and partner open the read-only panel (no action bar, no ★ / note / Next)', async () => {
  const props = setup({ canEdit: false });
  await screen.findByText('Solidcore');
  expect(screen.queryByRole('button', { name: /^(Un)?[Ss]tar / })).toBeNull();
  expect(screen.getByLabelText('Top')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '+ Add ▾' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Export joint sheet' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Update from sheet' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Solidcore' }));
  const opp = within(await screen.findByRole('dialog', { name: 'Solidcore' }));
  expect(opp.queryByRole('region', { name: 'Actions' })).toBeNull();
  expect(opp.queryByRole('textbox')).toBeNull();
  expect(opp.getByText('You have view access, so this is read-only.')).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Gallagher' }));
  const panel = within(screen.getByRole('dialog', { name: 'Gallagher' }));
  expect(await panel.findByText('Send the one-pager')).toBeTruthy();
  expect(panel.queryByRole('textbox')).toBeNull();
  expect(panel.queryByRole('button', { name: /Top|Add note|^Note( N)?$|^Next:|Research|Check Apollo|^More/ })).toBeNull();
  expect(panel.getByText('You have view access, so this is read-only.')).toBeTruthy();
  expect(props.onOpenPartner).not.toHaveBeenCalled();
});

// company-panel-v3 - a fact's shown value; the ⋯ menu.
const factText = (name, label) => screen.getByRole('dialog', { name }).querySelector(`[data-fact="${label}"] .cw-v > span`)?.textContent ?? null;
// More ▾ is the one Popover (facade-v1 A7); its rows are found by their data-more / data-jump id.
const openMore = (panel, id) => { fireEvent.click(panel.getByRole('button', { name: 'More ▾' })); fireEvent.click(document.querySelector(`[data-more="${id}"]`)); };

test('a window opened from Top targets goes back there when it closes (ruling of Nov 18); a window opened from a Companies row stays; the same target does not reopen on the next visit', async () => {
  const target = { key: 'partner-Gallagher', section: null, from: 'top-targets', n: 71 };
  const onReturn = jest.fn();
  setup({ focusTarget: target, onReturn });
  await screen.findByRole('dialog', { name: 'Gallagher' });
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Gallagher' })).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog', { name: 'Gallagher' })).toBeNull();
  expect(onReturn).toHaveBeenCalledWith('top-targets');
  fireEvent.click(screen.getByRole('button', { name: 'Gallagher' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Gallagher' })).getByRole('button', { name: 'Close' }));
  expect(onReturn).toHaveBeenCalledTimes(1);
  cleanup();
  setup({ focusTarget: target, onReturn });
  await screen.findByRole('button', { name: 'Gallagher' });
  expect(screen.queryByRole('dialog', { name: 'Gallagher' })).toBeNull();
});

test('a window opened from a People row goes back to People when it closes (ruling of Nov 19)', async () => {
  const onReturn = jest.fn();
  setup({ focusTarget: { key: 'partner-Gallagher', section: 'people', from: 'people', n: 72 }, onReturn });
  await screen.findByRole('dialog', { name: 'Gallagher' });
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Gallagher' })).getByRole('button', { name: 'Close' }));
  expect(onReturn).toHaveBeenCalledTimes(1);
  expect(onReturn).toHaveBeenCalledWith('people');
});

test('the company window\'s pin control is the star\'s (ruling of Nov 18): the menu, Unpin -> the done line with Undo (the partner undo route); Pin asks for the reason and sends it with expect', async () => {
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Gallagher' }));
  const panel = within(screen.getByRole('dialog', { name: 'Gallagher' }));
  // the window's pin control = the star's: Unpin from its menu -> the done line with Undo; Pin asks for the reason
  expect(panel.getByRole('button', { name: 'Pinned: Gallagher. Edit, renew or unpin' }).textContent).toBe('Pinned');
  goalsApi.pinCompany.mockResolvedValue({ pin: null, event: { id: 'ev9' }, undo: { kind: 'partner', id: 'ev9' } });
  fireEvent.click(panel.getByRole('button', { name: 'Pinned: Gallagher. Edit, renew or unpin' }));
  expect(within(screen.getByRole('menu', { name: 'Pin · Gallagher' })).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Edit reason', 'Renew 30 more days', 'Unpin']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenCalledWith('b1', 'partner', 'Gallagher', { action: 'unpin', expect: { pinned_until: null } }));
  await waitFor(() => expect(panel.getByRole('button', { name: 'Pin Gallagher' }).textContent).toBe('Pin'));
  expect(await screen.findByText('Gallagher: Unpinned')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(goalsApi.partnerUndo).toHaveBeenCalledWith('b1', 'Gallagher', 'ev9'));
  await waitFor(() => expect(panel.getByRole('button', { name: 'Pinned: Gallagher. Edit, renew or unpin' })).toBeTruthy());
  goalsApi.pinCompany.mockResolvedValue({ pin: null, event: { id: 'ev10' }, undo: { kind: 'partner', id: 'ev10' } });
  fireEvent.click(panel.getByRole('button', { name: 'Pinned: Gallagher. Edit, renew or unpin' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }));
  fireEvent.click(await panel.findByRole('button', { name: 'Pin Gallagher' }));
  const pinForm = document.querySelector('[data-pin-pop="form"]');
  expect(within(pinForm).getByRole('button', { name: 'Pin' })).toBeDisabled();
  fireEvent.change(within(pinForm).getByRole('textbox'), { target: { value: 'Seif’s intro' } });
  goalsApi.pinCompany.mockResolvedValue({ pin: { until: '2026-12-18T00:00:00+00:00', reason: 'Seif’s intro' }, event: { id: 'ev11' }, undo: { kind: 'partner', id: 'ev11' } });
  fireEvent.click(within(pinForm).getByRole('button', { name: 'Pin' }));
  await waitFor(() => expect(goalsApi.pinCompany).toHaveBeenLastCalledWith('b1', 'partner', 'Gallagher', { action: 'pin', reason: 'Seif’s intro', expect: { pinned_until: null } }));
  expect(await screen.findByText('Gallagher: Pinned')).toBeInTheDocument();
  await waitFor(() => expect(document.querySelector('[data-pin-pop]')).toBeNull());
});

test('panel: the type tag; body from GET goals/company; Note is a Modal that saves through the company note route and reloads the body; the Pin is the window\'s; To-do opens Quick capture with the company filled in', async () => {
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Gallagher' }));
  const dialog = screen.getByRole('dialog', { name: 'Gallagher' });
  const panel = within(dialog);
  expect(dialog.querySelector('[data-type-tag]').textContent).toBe('Partner');
  expect(factText('Gallagher', 'Stage')).toBeNull(); // Stage is no fact - the Journey is the stage
  expect(factText('Gallagher', 'Owner')).toBe('Jack');
  expect(await panel.findByText(/Send the deck/)).toBeTruthy(); // the Open to-dos row's preview
  for (const id of ['notes', 'waiting']) fireEvent.click(dialog.querySelector(`[data-drawer="${id}"] .cw-drrow > button`));
  expect(panel.getByText('Note: Newest note')).toBeTruthy();
  expect(panel.getAllByText('Send the one-pager').length).toBeGreaterThan(0);
  fireEvent.click(dialog.querySelector('[data-action="note"]'));
  const modal = within(screen.getByRole('dialog', { name: 'Add a note · Gallagher' }));
  fireEvent.change(modal.getByRole('textbox', { name: 'Note' }), { target: { value: 'Called, left voicemail' } });
  fireEvent.click(modal.getByRole('button', { name: 'Save note' }));
  await waitFor(() => expect(goalsApi.addCompanyNote).toHaveBeenCalledWith('b1', 'partner', 'Gallagher', 'Called, left voicemail'));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add a note · Gallagher' })).toBeNull());
  expect(goalsApi.companyDetail).toHaveBeenCalledTimes(2);
  expect(panel.getByRole('button', { name: 'Pinned: Gallagher. Edit, renew or unpin' }).textContent).toBe('Pinned');
  const captured = [];
  const onCapture = e => captured.push(e.detail);
  window.addEventListener('prospector:scout-capture', onCapture);
  fireEvent.click(dialog.querySelector('[data-action="todo"]'));
  await waitFor(() => expect(captured).toEqual([{ businessId: 'b1', origin: 'card', link: { type: 'partner', id: 'Gallagher' } }]));
  window.removeEventListener('prospector:scout-capture', onCapture);
  expect(goalsApi.createWeekGoal).not.toHaveBeenCalled();
});

test('visitor row: Research first asks to add the company as a target, adds it, then researches the new target; a No writes nothing', async () => {
  goalsApi.pipelineBoard.mockImplementation(() => Promise.resolve([...ROWS, APOLLO, VISITOR]));
  setup();
  await screen.findByText('Solidcore');
  fireEvent.click(channelBtn('Website visitors'));
  fireEvent.click(await screen.findByRole('button', { name: 'Acme Visit' }));
  const panel = within(screen.getByRole('dialog', { name: 'Acme Visit' }));
  expect(panel.getByRole('button', { name: 'Add to pipeline' })).toBeTruthy();
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(panel.getByRole('button', { name: /^Research/ }));
  await waitFor(() => expect(window.confirm).toHaveBeenCalledWith('Add Acme Visit to Pipeline as a target?'));
  expect(goalsApi.addToPipeline).not.toHaveBeenCalled();
  await waitFor(() => expect(panel.getByRole('button', { name: /^Research/ })).toBeEnabled());
  fireEvent.click(panel.getByRole('button', { name: /^Research/ }));
  await waitFor(() => expect(goalsApi.addToPipeline).toHaveBeenCalledWith('b1', { type: 'visitor', id: 'Acme Visit', to: 'target' }));
  await waitFor(() => expect(goalsApi.runCompanyResearch).toHaveBeenCalledWith('b1', 'target', 't9'));
  expect(goalsApi.pipelineBoard.mock.calls.length).toBeGreaterThanOrEqual(2);
});

test('stage: the Journey\'s next node asks with the confirm card, writes through the one stage route with expect and moves the row (Undo = partner undo); More › Jump to stage goes back on the same route with allow_backward; Esc closes and flashes the row; the backdrop does not close', async () => {
  // The first load is the fixture; every reload after the move returns the moved row, as the server would.
  goalsApi.pipelineBoard.mockResolvedValueOnce([...ROWS, APOLLO]).mockResolvedValue([...ROWS.map(r => (r.id === 'OneDigital' ? { ...r, stage: 'researching', stage_label: 'Researching' } : r)), APOLLO]);
  goalsApi.advanceStage = jest.fn().mockResolvedValue({ before: 'not_started', after: 'researching', event: { id: 'ev1' } });
  // The strip reads the record's stage: Not started on the first load, Researching on every reload after the move.
  let loads = 0;
  goalsApi.companyDetail.mockImplementation((b, type, id) => Promise.resolve({ ...DETAIL, record: { type, id, name: id, stage: loads++ === 0 ? 'not_started' : 'researching', next_step: null } }));
  render(<ToastHost />);
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'OneDigital' }));
  const dialog = screen.getByRole('dialog', { name: 'OneDigital' });
  const panel = within(dialog);
  expect(panel.queryByRole('button', { name: /^Next:|^Start research$/ })).toBeNull();
  const strip = await panel.findByRole('group', { name: 'Journey' });
  expect(within(strip).getAllByRole('button')).toHaveLength(1);
  fireEvent.click(within(strip).getByRole('button', { name: 'Move OneDigital to Researching' }));
  expect(goalsApi.advanceStage).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Move OneDigital to Researching?' })).getByRole('button', { name: /^Confirm/ }));
  await waitFor(() => expect(goalsApi.advanceStage).toHaveBeenCalledWith('b1', 'partner', 'OneDigital', 'not_started', 'researching', false));
  expect(goalsApi.partnerSignal).not.toHaveBeenCalled();
  await waitFor(() => expect(panel.getByRole('group', { name: 'Journey' }).querySelector('[data-node="researching"][data-state="now"]')).toBeTruthy());
  const tr = screen.getByText('OneDigital', { selector: 'td button' }).closest('tr');
  expect([...tr.querySelectorAll('td')].map(td => td.textContent)).toContain('Researching');
  const status = (await screen.findAllByRole('status')).find(el => el.textContent.includes('OneDigital: Researching.'));
  fireEvent.click(within(status).getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(goalsApi.partnerUndo).toHaveBeenCalledWith('b1', 'OneDigital', 'ev1'));
  openMore(panel, 'jump');
  expect(document.querySelector('[data-jump="researching"]')).toBeDisabled();
  fireEvent.click(document.querySelector('[data-jump="not_started"]'));
  expect(window.confirm).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Move OneDigital back to Not started?' })).getByRole('button', { name: /^Confirm/ }));
  await waitFor(() => expect(goalsApi.advanceStage).toHaveBeenLastCalledWith('b1', 'partner', 'OneDigital', 'researching', 'not_started', true));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move OneDigital back to Not started?' })).toBeNull());
  fireEvent.click(screen.getByTestId('side-panel-backdrop'));
  expect(screen.getByRole('dialog', { name: 'OneDigital' })).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(tr.style.getPropertyValue('--ui-row-tint')).toContain('--sa-accent');
});

test('employer at Target: the Journey\'s one control is the next node (Contacted) - it asks, then advances with expect + to; More › Jump to stage writes through the same route (no PATCH of the opportunity, no window.confirm); More › Deprioritize opens the reason Modal; no Mark contacted, no Fit chip', async () => {
  goalsApi.pipelineBoard.mockResolvedValueOnce([...ROWS, APOLLO]).mockResolvedValue([...ROWS.map(r => (r.id === 'Solidcore' ? { ...r, stage: 'contacted', stage_label: 'Contacted' } : r)), APOLLO]);
  goalsApi.companyDetail.mockImplementation((b, type, id) => Promise.resolve({ ...DETAIL, record: { type, id, name: id, stage: 'target', next_step: 'Call' } }));
  goalsApi.advanceStage.mockResolvedValue({ before: 'target', after: 'contacted' });
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Solidcore' }));
  const panel = within(screen.getByRole('dialog', { name: 'Solidcore' }));
  const strip = within(await panel.findByRole('group', { name: 'Journey' }));
  expect(strip.getAllByRole('button')).toHaveLength(1);
  expect(panel.queryByRole('button', { name: /^Next:|Mark contacted|^Fit/ })).toBeNull();
  fireEvent.click(strip.getByRole('button', { name: 'Move Solidcore to Contacted' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Move Solidcore to Contacted?' })).getByRole('button', { name: /^Confirm/ }));
  await waitFor(() => expect(goalsApi.advanceStage).toHaveBeenCalledWith('b1', 'employer', 'Solidcore', 'target', 'contacted', false));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move Solidcore to Contacted?' })).toBeNull());
  openMore(panel, 'jump');
  fireEvent.click(document.querySelector('[data-jump="meeting"]'));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Move Solidcore to Meeting?' })).getByRole('button', { name: /^Confirm/ }));
  await waitFor(() => expect(goalsApi.advanceStage).toHaveBeenLastCalledWith('b1', 'employer', 'Solidcore', 'target', 'meeting', false));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move Solidcore to Meeting?' })).toBeNull());
  expect(updateOpportunity).not.toHaveBeenCalled();
  expect(window.confirm).not.toHaveBeenCalled();
  openMore(panel, 'deprioritize');
  expect(within(screen.getByRole('dialog', { name: 'Deprioritize · Solidcore' })).getByRole('group', { name: 'Deprioritize' })).toBeInTheDocument();
});

test('Export joint sheet fetches the .xlsx for the current filters and saves it; a refusal shows', async () => {
  const blob = new Blob(['x']);
  global.fetch = jest.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(blob), headers: { get: () => 'attachment; filename="joint-pipeline-2026-10-15.xlsx"' } });
  URL.createObjectURL = jest.fn(() => 'blob:x');
  URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  setup();
  await screen.findByText('Solidcore');
  fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'upside' } });
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'partner' } });
  fireEvent.click(screen.getByRole('button', { name: 'Export joint sheet' }));
  await waitFor(() => expect(click).toHaveBeenCalled());
  expect(global.fetch).toHaveBeenCalledWith('/api/sales/b1/goals/pipeline-board/export?type=partner&owner_team=upside');
  expect(click.mock.instances[0].download).toBe('joint-pipeline-2026-10-15.xlsx');
  global.fetch.mockResolvedValue({ ok: false, status: 403, json: () => Promise.resolve({ error: 'Export is for members only' }) });
  fireEvent.click(screen.getByRole('button', { name: 'Export joint sheet' }));
  expect(await screen.findByText('Export is for members only')).toBeTruthy();
  click.mockRestore();
});

// pipeline-quick-panel-v1 Stage 2 - Next step and Due typed straight into the table.
const td = (name, col) => screen.getByText(name, { selector: 'td button' }).closest('tr').querySelectorAll('td')[col];
const NEXT = 9, DUE = 10;

test('Next step cell on a partner row: click -> input prefilled; Enter saves through updatePartner once and updates the row; the click never opens the panel', async () => {
  setup();
  await screen.findByText('Solidcore');
  fireEvent.click(within(td('Gallagher', NEXT)).getByRole('button'));
  expect(screen.queryByRole('dialog')).toBeNull();
  const input = screen.getByRole('textbox', { name: 'Next step for Gallagher' });
  expect(input.value).toBe('Send the one-pager');
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: '  Book the pilot call ' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.blur(input);
  await waitFor(() => expect(goalsApi.updatePartner).toHaveBeenCalledWith('b1', 'Gallagher', { next_step: 'Book the pilot call' }));
  expect(goalsApi.updatePartner).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(td('Gallagher', NEXT).textContent).toBe('Book the pilot call'));
  expect(screen.queryByRole('textbox', { name: 'Next step for Gallagher' })).toBeNull();
  expect(goalsApi.pipelineBoard).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('status')).toBeNull();
});

test('Esc cancels with no call and the old text; unchanged blur writes nothing; an employer Next step goes through next_action', async () => {
  setup();
  await screen.findByText('Solidcore');
  fireEvent.click(within(td('Gallagher', NEXT)).getByRole('button'));
  const input = screen.getByRole('textbox', { name: 'Next step for Gallagher' });
  fireEvent.change(input, { target: { value: 'Something else' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'Next step for Gallagher' })).toBeNull();
  expect(td('Gallagher', NEXT).textContent).toBe('Send the one-pager');
  expect(goalsApi.updatePartner).not.toHaveBeenCalled();
  fireEvent.click(within(td('Gallagher', NEXT)).getByRole('button'));
  fireEvent.blur(screen.getByRole('textbox', { name: 'Next step for Gallagher' }));
  expect(goalsApi.updatePartner).not.toHaveBeenCalled();
  fireEvent.click(within(td('Solidcore', NEXT)).getByRole('button'));
  expect(fetchOpportunities).not.toHaveBeenCalled();
  const emp = screen.getByRole('textbox', { name: 'Next step for Solidcore' });
  fireEvent.change(emp, { target: { value: 'Send the deck' } });
  fireEvent.blur(emp);
  await waitFor(() => expect(updateOpportunity).toHaveBeenCalledWith('b1', 'Solidcore', { next_action: 'Send the deck' }));
  await waitFor(() => expect(td('Solidcore', NEXT).textContent).toBe('Send the deck'));
});

test('employer Due: a date input; a change saves next_action_date; clearing saves null; Tab from Next step opens Due', async () => {
  setup();
  await screen.findByText('Solidcore');
  expect(td('Solidcore', DUE).textContent).toBe('Oct 20');
  fireEvent.click(within(td('Solidcore', DUE)).getByRole('button'));
  const date = screen.getByLabelText('Due for Solidcore');
  expect(date.type).toBe('date');
  expect(date.value).toBe('2026-10-20');
  fireEvent.change(date, { target: { value: '2026-10-27' } });
  fireEvent.keyDown(date, { key: 'Enter' });
  await waitFor(() => expect(updateOpportunity).toHaveBeenCalledWith('b1', 'Solidcore', { next_action_date: '2026-10-27' }));
  await waitFor(() => expect(td('Solidcore', DUE).textContent).toBe('Oct 27'));
  fireEvent.click(within(td('Solidcore', DUE)).getByRole('button'));
  const again = screen.getByLabelText('Due for Solidcore');
  fireEvent.change(again, { target: { value: '' } });
  fireEvent.blur(again);
  await waitFor(() => expect(updateOpportunity).toHaveBeenCalledWith('b1', 'Solidcore', { next_action_date: null }));
  await waitFor(() => expect(td('Solidcore', DUE).textContent).toBe('—'));
  fireEvent.click(within(td('Solidcore', NEXT)).getByRole('button'));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Next step for Solidcore' }), { key: 'Tab' });
  expect(document.activeElement).toBe(screen.getByLabelText('Due for Solidcore'));
  expect(updateOpportunity).toHaveBeenCalledTimes(2);
});

test('partner Due is read-only (a dash until a next meeting is set); target and Apollo cells are text; a Viewer gets no editors', async () => {
  setup();
  await screen.findByText('Solidcore');
  const due = td('Gallagher', DUE);
  expect(due.textContent).toBe('—');
  expect(due.title).toBe('No next meeting set');
  expect(due.querySelector('button')).toBeNull();
  expect(td('Solidcore', DUE).title).toBe('2026-10-20');
  expect(td('New Target', NEXT).querySelector('button')).toBeNull();
  expect(td('New Target', DUE).querySelector('button')).toBeNull();
  fireEvent.click(channelBtn('Apollo outbound'));
  await screen.findByText('Fresh Co');
  expect(td('Fresh Co', NEXT).querySelector('button')).toBeNull();
  expect(td('Fresh Co', DUE).querySelector('button')).toBeNull();
  fireEvent.click(channelBtn('All'));
  document.body.innerHTML = '';
  setup({ canEdit: false });
  await screen.findByText('Solidcore');
  expect(td('Gallagher', NEXT).textContent).toBe('Send the one-pager');
  expect(td('Gallagher', NEXT).querySelector('button')).toBeNull();
  expect(td('Solidcore', DUE).querySelector('button')).toBeNull();
  expect(document.querySelectorAll('.ui-cell').length).toBe(0);
});

test('a failed save reverts the cell and shows the message; sorting is not re-applied while a cell is edited or saving', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([
    row('Alpha Co', 'employer', 'yellow', { next_step: 'Aaa' }),
    row('Beta Co', 'employer', 'yellow', { next_step: 'Bbb' }),
  ]);
  setup();
  await screen.findByText('Alpha Co');
  updateOpportunity.mockRejectedValueOnce(new Error('Opportunity not found'));
  fireEvent.click(within(td('Alpha Co', NEXT)).getByRole('button'));
  const bad = screen.getByRole('textbox', { name: 'Next step for Alpha Co' });
  fireEvent.change(bad, { target: { value: 'Nope' } });
  fireEvent.keyDown(bad, { key: 'Enter' });
  expect((await screen.findByRole('status')).textContent).toBe('Opportunity not found');
  expect(td('Alpha Co', NEXT).textContent).toBe('Aaa');
  expect(td('Alpha Co', NEXT).querySelector('[aria-busy]')).toBeNull();

  const order = () => [...document.querySelectorAll('tr[data-row] td.ui-table__sticky')].map(x => x.textContent);
  fireEvent.click(screen.getByRole('button', { name: /^Next step/ }));
  expect(order()).toEqual(['Alpha Co', 'Beta Co']);
  let finish;
  updateOpportunity.mockReturnValueOnce(new Promise(r => { finish = r; }));
  fireEvent.click(within(td('Alpha Co', NEXT)).getByRole('button'));
  const input = screen.getByRole('textbox', { name: 'Next step for Alpha Co' });
  fireEvent.change(input, { target: { value: 'Zzz' } });
  expect(order()).toEqual(['Alpha Co', 'Beta Co']);
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(td('Alpha Co', NEXT).querySelector('[aria-busy="true"]')).toBeTruthy());
  expect(td('Alpha Co', NEXT).textContent).toBe('Zzz');
  expect(order()).toEqual(['Alpha Co', 'Beta Co']);
  finish({});
  await waitFor(() => expect(order()).toEqual(['Beta Co', 'Alpha Co']));
  expect(td('Alpha Co', NEXT).querySelector('[aria-busy]')).toBeNull();
});

test('Type column: pills with the partner type; sorting Type groups partners by type, then employers and targets', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([
    row('Tgt', 'target', 'yellow'),
    row('Emp', 'employer', 'yellow'),
    row('NoCat', 'partner', 'yellow'),
    row('Broker', 'partner', 'yellow', { category: '4. Mid-Market Benefits Brokers' }),
    row('Platform', 'partner', 'yellow', { category: '2. Marketplaces' }),
  ]);
  setup();
  await screen.findByText('Platform');
  const chip = name => screen.getByText(name).closest('tr').querySelector('[data-type-chip]');
  expect(chip('Broker').textContent).toBe('Brokers & PEOs'); expect(chip('Broker').dataset.typeChip).toBe('brokers'); expect(chip('Broker').title).toBe('Brokers, consultants & PEOs · partner');
  expect(chip('Platform').textContent).toBe('Platforms');
  expect(chip('NoCat').textContent).toBe('Partner'); expect(chip('NoCat').dataset.typeChip).toBe('partner');
  expect(chip('Emp').textContent).toBe('Employer'); expect(chip('Tgt').textContent).toBe('Target');
  expect(chip('Emp').style.getPropertyValue('--type-chip-hue')).toBe('var(--ui-accent, var(--sa-accent))'); expect(chip('Broker').style.getPropertyValue('--type-chip-hue')).toBe('#00A19D');
  const order = () => [...document.querySelectorAll('tr[data-row] td.ui-table__sticky')].map(td => td.textContent);
  fireEvent.click(screen.getByRole('button', { name: /^Type/ }));
  expect(order()).toEqual(['Platform', 'Broker', 'NoCat', 'Emp', 'Tgt']);
  expect(screen.getByRole('columnheader', { name: /^Type/ })).toHaveAttribute('aria-sort', 'ascending');
});

test('priority is read-only on a partner and an employer: who set it stays on the tag; nothing writes', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([
    row('Gallagher', 'partner', 'yellow', { priority: 2, priority_set_by: 'Jack Carlson', priority_set_at: '2026-10-20T17:00:00Z' }),
    row('Solidcore', 'employer', 'yellow'),
  ]);
  setup();
  const g = (await screen.findByText('Gallagher')).closest('tr');
  expect(within(g).getByTitle('P2 · set by Jack Oct 20').textContent).toBe('P2');
  expect(screen.queryByLabelText(/^Priority for /)).toBeNull();
  expect(updateOpportunity).not.toHaveBeenCalled();
  expect(goalsApi.updatePartner).not.toHaveBeenCalled();
});

test('priority on a visitor: the pull\'s score as a read-only tag; targets have none', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([row('Acme Widgets', 'visitor', 'light', { id: 'acme widgets', priority: 1, priority_rule: 'US 500+' }), row('New Target', 'target', 'light')]);
  setup();
  fireEvent.click(await screen.findByRole('button', { name: /^Website visitors/ }));
  const v = (await screen.findByText('Acme Widgets')).closest('tr');
  expect(within(v).getByTitle('P1 · scored by the visitor pull').textContent).toBe('P1');
  expect(screen.queryByLabelText(/^Priority for /)).toBeNull();
  fireEvent.click(channelBtn('Targets'));
  const t = (await screen.findByText('New Target')).closest('tr');
  expect(within(t).queryByText(/^P[1-4]$/)).toBeNull();
});

test('Viewer: priority is text, no dropdown', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([row('Gallagher', 'partner', 'yellow', { priority: 3 })]);
  setup({ canEdit: false });
  await screen.findByText('Gallagher');
  expect(screen.queryByLabelText('Priority for Gallagher')).toBeNull();
  expect(screen.getByText('P3', { selector: 'td span' })).toBeTruthy();
});

test('columns: the chooser hides a column and the choice and the last sort are remembered', async () => {
  setup();
  await screen.findByText('Solidcore');
  expect(screen.queryByRole('columnheader', { name: /^Record ID/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Columns' })).getByLabelText('Channel'));
  expect(screen.queryByRole('columnheader', { name: /^Channel/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Last touch/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Last touch/ }));
  expect(screen.getByRole('columnheader', { name: /^Last touch/ })).toHaveAttribute('aria-sort', 'descending');
  expect(JSON.parse(localStorage.getItem('prospector_pipeline_columns'))).toEqual(['record', 'channel']);
  expect(JSON.parse(localStorage.getItem('prospector_pipeline_sort'))).toEqual({ id: 'touch', dir: 'desc' });
  cleanup();
  setup();
  await screen.findByText('Solidcore');
  expect(screen.queryByRole('columnheader', { name: /^Channel/ })).toBeNull();
  expect(screen.getByRole('columnheader', { name: /^Last touch/ })).toHaveAttribute('aria-sort', 'descending');
});

test('Has open to-do and Overdue filter on the row counts; the cells show them, red when overdue', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([
    row('Busy Co', 'employer', 'yellow', { work: { todos: 2, todos_overdue: 1, waiting: 1, waiting_overdue: 0 } }),
    row('Calm Co', 'employer', 'yellow', { work: { todos: 1, todos_overdue: 0, waiting: 0, waiting_overdue: 0 } }),
    row('Idle Co', 'employer', 'yellow'),
  ]);
  setup();
  await screen.findByText('Idle Co');
  expect(td('Busy Co', 13).textContent).toBe('2 !');
  fireEvent.click(screen.getByRole('button', { name: 'Has open to-do' }));
  expect(screen.queryByText('Idle Co')).toBeNull();
  expect(screen.getByText('Calm Co')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Overdue' }));
  expect(screen.queryByText('Calm Co')).toBeNull();
  expect(screen.getByText('Busy Co')).toBeTruthy();
});

// company-panel-v2 Stage 3 - the Interest band and its buttons; Viewers see the text alone; Not now is hidden on a visitor.
test('interest band: the strongest signal in bold with its date; Follow up + Not now only (Not now snoozes the person); Book meeting is REACH\'s and sets the next step; the People row carries the pill', async () => {
  goalsApi.companyDetail.mockImplementation((b, type, id) => Promise.resolve({ ...INTEREST_DETAIL, record: { type, id, name: id, stage: 'replied', next_step: 'Send the one-pager', last_touch: null, site: { domain: 'gallagher.example', confirmed: true } } }));
  goalsApi.notNow.mockResolvedValue({ person: { contact_id: 'c-pat', status: 'not_now', snooze_until: '2026-10-27', before: { status: 'new', snooze_until: null } } });
  goalsApi.bookMeeting.mockResolvedValue({ todo: { id: 'wg7' }, next_step: 'Book meeting', before: { next_step: 'Send the one-pager' } });
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Gallagher' }));
  const dialog = screen.getByRole('dialog', { name: 'Gallagher' });
  const panel = within(dialog);
  const band = within(await panel.findByRole('region', { name: 'Interest' }));
  expect(band.getByText('Pat Lee clicked Step 1')).toBeTruthy();
  expect(band.getByText('Oct 19')).toBeTruthy();
  expect(band.getAllByRole('button').map(b => b.textContent)).toEqual(['Not now']); // Follow up 3 → 1: Draft email
  expect(panel.getAllByRole('link', { name: /^gallagher\.example/ }).map(a => a.getAttribute('href'))).toEqual(['https://gallagher.example', 'https://gallagher.example']);
  expect(panel.getByText('✓ confirmed')).toBeTruthy();
  fireEvent.click(dialog.querySelector('[data-drawer="people"] .cw-drrow > button')); // open the People row
  expect(within(dialog.querySelector('[data-drawer="people"]')).getByText('clicked Step 1')).toBeTruthy();
  expect(within(dialog.querySelector('[data-drawer="signals"] .cw-drbody')).getByText('Pat Lee clicked Step 1')).toBeTruthy(); // open by itself while interest is live
  expect(panel.queryByRole('button', { name: /Book meeting|Mark contacted|Follow up/ })).toBeNull();
  fireEvent.click(band.getByRole('button', { name: 'Not now' }));
  await waitFor(() => expect(goalsApi.notNow).toHaveBeenCalledWith('b1', 'partner', 'Gallagher', { contact_id: 'c-pat' }));
  openMore(panel, 'book'); // A26: Book check-in, a partner's, in More
  await waitFor(() => expect(goalsApi.bookMeeting).toHaveBeenCalledWith('b1', 'partner', 'Gallagher', {}));
  expect(panel.queryByRole('button', { name: /^Stage/ })).toBeNull(); // company-window-v4: the stage moves on the strip, not a fact
  expect(panel.getByRole('button', { name: /^Owner/ })).toHaveAttribute('aria-haspopup', 'listbox');
  expect(panel.getByRole('region', { name: 'Actions' })).toBeTruthy();
});

test('Viewer: the band shows the signal but no buttons; the facts row and the cards still render; no edit row', async () => {
  goalsApi.companyDetail.mockImplementation((b, type, id) => Promise.resolve({ ...INTEREST_DETAIL, record: { type, id, name: id, stage: 'replied', next_step: null } }));
  setup({ canEdit: false });
  fireEvent.click(await screen.findByRole('button', { name: 'Gallagher' }));
  const panel = within(screen.getByRole('dialog', { name: 'Gallagher' }));
  const band = within(await panel.findByRole('region', { name: 'Interest' }));
  expect(band.getByText('Pat Lee clicked Step 1')).toBeTruthy();
  expect(band.queryByRole('button')).toBeNull();
  expect(panel.queryByRole('group', { name: 'Edit' })).toBeNull();
  expect(factText('Gallagher', 'Stage')).toBeNull();
  expect(factText('Gallagher', 'Touches')).toBe('—');
  expect(panel.queryByRole('button', { name: /^(Stage|Owner|Team|Priority|Source|Next step)/ })).toBeNull(); // company-panel-v3: viewers get plain facts
  expect(panel.queryByRole('button', { name: 'More' })).toBeNull(); // spec Z: no ⋯ for Viewers
  expect(panel.queryByRole('button', { name: /Not this company|\+ Add|\+ Note|Follow up|Find who/ })).toBeNull();
});

test('visitor: facts are Priority · Source · Last visit; no editable fact; the band shows the signal only - the one Add to pipeline is the Actions row\'s (company-workflow-v1 W2)', async () => {
  goalsApi.pipelineBoard.mockImplementation(() => Promise.resolve([...ROWS, APOLLO, VISITOR]));
  const VISIT = { id: 'v1', kind: 'visit', count: 6, step: null, at: '2026-10-20', person: null, text: '6 site visits this week · /pricing' };
  goalsApi.companyDetail.mockImplementation((b, type, id) => Promise.resolve({ ...DETAIL, interest: { items: [VISIT], strongest: VISIT, newest_id: 'v1', dismissed: false, show: true }, record: { type, id, name: id, stage: 'visited', channel: 'website_visit' } }));
  setup();
  fireEvent.click(await screen.findByRole('button', { name: /^Website visitors/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Acme Visit' }));
  const panel = within(screen.getByRole('dialog', { name: 'Acme Visit' }));
  const band = within(await panel.findByRole('region', { name: 'Interest' }));
  expect(band.getByText('6 page views this week · /pricing')).toBeTruthy(); // the stored "site visits" reads in the glossary's words
  expect(band.queryByRole('button', { name: 'Not now' })).toBeNull();
  expect(band.queryAllByRole('button')).toEqual([]);
  expect(panel.getAllByRole('button', { name: 'Add to pipeline' })).toHaveLength(1);
  expect(factText('Acme Visit', 'Source')).toBe('Website');
  expect(factText('Acme Visit', 'Last page view')).toBe('Oct 20');
  expect(factText('Acme Visit', 'Owner')).toBeNull();
  expect(factText('Acme Visit', 'Priority')).toBeTruthy();
  expect(panel.queryByRole('button', { name: /^Priority/ })).toBeNull();
  expect(panel.queryByRole('button', { name: /^Stage/ })).toBeNull();
});

// FIX pipeline-quick-fixes-v1 A - the menu's four items by role, keyboard, and the Person / Target / Partner forms.
test('+ Add ▾: five menu items (Employer · Partner · Target · Person · Client), the only primary on the row; Esc closes; Arrow keys move', async () => {
  setup();
  await screen.findByText('Solidcore');
  const btn = screen.getByRole('button', { name: '+ Add ▾' });
  expect(btn.className).toMatch(/ui-btn--primary/);
  expect(document.querySelectorAll('#sales-frame-tools .ui-btn--primary')).toHaveLength(1);
  fireEvent.click(btn);
  const menu = screen.getByRole('menu', { name: 'Add' });
  expect(within(menu).getAllByRole('menuitem').map(b => b.textContent)).toEqual(['Employer', 'Partner', 'Target', 'Person', 'Client']);
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(menu, { key: 'ArrowDown' });
  await waitFor(() => expect(document.activeElement.textContent).toBe('Partner'));
  fireEvent.keyDown(menu, { key: 'Escape' });
  expect(screen.queryByRole('menu', { name: 'Add' })).toBeNull();
  expect(btn.getAttribute('aria-expanded')).toBe('false');
});

test('Person: name, title, company typeahead (board records + parked names), LinkedIn - no email or phone field; a picked record posts { type, id }; the window opens on its People card; a new company posts the name and toasts Pipeline › People', async () => {
  setup();
  await screen.findByText('Solidcore');
  goalsApi.people.mockResolvedValue({ people: [{ person_id: 'x', name: 'Pat Parked', company: { type: 'parked', id: null, name: 'Solid Parked Co' }, no_record: true, ties: [] }], n: 1, total: 1 });
  goalsApi.addPerson.mockResolvedValueOnce({ person: { id: 'sp1', name: 'Jean Horton' }, company: { type: 'employer', id: 'Solidcore', name: 'Solidcore' } });
  openAdd('Person');
  const form = document.querySelector('[data-add-person]');
  expect(form).toBeTruthy();
  expect(form.querySelectorAll('input[type="email"], input[type="tel"]')).toHaveLength(0);
  expect(within(form).queryByLabelText(/email|phone/i)).toBeNull();
  fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Jean Horton' } });
  fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'VP People' } });
  fireEvent.change(within(form).getByLabelText('Company'), { target: { value: 'solid' } });
  const list = await within(form).findByRole('listbox', { name: 'Company suggestions' });
  await waitFor(() => expect(within(list).getAllByRole('option').map(o => o.textContent)).toEqual(['SolidcoreEmployer', 'Solid Parked CoNo record yet']));
  fireEvent.click(within(list).getByRole('button', { name: /^Solidcore/ }));
  expect(form.querySelector('[data-company-choice]')).toHaveTextContent('Employer: Solidcore');
  fireEvent.click(within(form).getByRole('button', { name: 'Add person' }));
  await waitFor(() => expect(goalsApi.addPerson).toHaveBeenCalledWith('b1', { name: 'Jean Horton', title: 'VP People', company: { type: 'employer', id: 'Solidcore' } }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Jean Horton added to Solidcore'));
  await waitFor(() => expect(document.querySelector('[data-section="people"]')).toBeTruthy());
  expect(document.querySelector('[data-row][data-key="employer-Solidcore"]')).toBeTruthy();

  goalsApi.addPerson.mockResolvedValueOnce({ person: { id: 'sp2', name: 'New Person' }, company: { type: 'parked', id: null, name: 'Brand New Co' } });
  fireEvent.keyDown(document, { key: 'Escape' });
  openAdd('Person');
  const f2 = document.querySelector('[data-add-person]');
  fireEvent.change(within(f2).getByLabelText('Name'), { target: { value: 'New Person' } });
  fireEvent.change(within(f2).getByLabelText('Company'), { target: { value: 'Brand New Co' } });
  expect(f2.querySelector('[data-company-choice]')).toHaveTextContent('New company "Brand New Co"');
  fireEvent.click(within(f2).getByRole('button', { name: 'Add person' }));
  await waitFor(() => expect(goalsApi.addPerson).toHaveBeenLastCalledWith('b1', { name: 'New Person', company: { name: 'Brand New Co' } }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('New Person filed under "Brand New Co" with no record yet - find them in Pipeline › People'));
});

test('Target: name + kind picker + website posts createTarget; the new row is highlighted and its window opens; Partner: the existing Add partner form (dupe check) from the menu', async () => {
  setup();
  await screen.findByText('Solidcore');
  goalsApi.pipelineBoard.mockImplementation(() => Promise.resolve([...ROWS, APOLLO, row('Zeta Target', 'target', 'light')]));
  goalsApi.createTarget.mockResolvedValueOnce({ created: { type: 'target', id: 'Zeta Target', name: 'Zeta Target' } });
  openAdd('Target');
  const form = document.querySelector('[data-add-target]');
  fireEvent.change(within(form).getByLabelText('Company name'), { target: { value: 'Zeta Target' } });
  fireEvent.change(within(form).getByLabelText('Kind'), { target: { value: 'partner' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Add target' }));
  await waitFor(() => expect(goalsApi.createTarget).toHaveBeenCalledWith('b1', { name: 'Zeta Target', kind: 'partner' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Zeta Target added as a target'));
  await waitFor(() => expect(document.querySelector('[data-row][data-key="target-Zeta Target"]').style.getPropertyValue('--ui-row-tint')).toMatch(/--sa-accent/));
  fireEvent.keyDown(document, { key: 'Escape' });
  goalsApi.partnerDupeCheck.mockResolvedValue({ exact: [], partial: [] });
  goalsApi.createPartner.mockResolvedValueOnce({ id: 'g9', name: 'Zeta Partner' });
  openAdd('Partner');
  const name = await screen.findByLabelText('Partner name');
  fireEvent.change(name, { target: { value: 'Zeta Partner' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(goalsApi.createPartner).toHaveBeenCalledWith('b1', expect.objectContaining({ name: 'Zeta Partner' })));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Zeta Partner added as a partner'));
});

// FIX pipeline-quick-fixes-v1 B - the search is the first control in the filter row; "/" focuses it when nothing else is being typed into.
test('search first: the first control after the Filter label is the search box (width 220, "Search companies"); "/" focuses it, but not while typing in another field', async () => {
  setup();
  await screen.findByText('Solidcore');
  const group = screen.getByRole('group', { name: 'Filters' });
  const first = group.querySelector('input, select, button');
  expect(first.getAttribute('aria-label')).toBe('Search companies');
  expect(first.getAttribute('placeholder')).toBe('Search companies');
  expect(first.style.width).toBe('220px');
  fireEvent.keyDown(document.body, { key: '/' });
  expect(document.activeElement).toBe(first);
  first.blur();
  const owner = within(group).getByLabelText('Owner');
  owner.focus();
  fireEvent.keyDown(owner, { key: '/' });
  expect(document.activeElement).toBe(owner);
});

// visitor-trend-v1 Stage 2 (T2): ?window=<start>_<end> beside ?channel - the window is read from the trend route (its
// company and record keys, never the URL alone); the list shows that window's companies under every channel (a visitor
// row by its company_key, a matched record by type:id); an unknown window is dropped from the URL; the chip removes it.
test('T2: ?window= filters the Companies list to the trend window\'s companies whatever the channel; the chip names the window; an unknown window is dropped, never a dead filter', async () => {
  const WIN = { start: '2026-11-05', end: '2026-11-06', days: ['2026-11-05'], label: 'Thu Nov 5', companies: 25, new: 9, returning: 16, visits_7d: 68, merged: 1, company_keys: ['acme visit'], new_keys: [], record_keys: ['partner:Gallagher'] };
  goalsApi.visitorsTrend = jest.fn().mockResolvedValue({ days: 90, windows: [WIN], summary: {} });
  window.history.replaceState(null, '', '/?tab=pipeline&channel=website_visit&window=2026-11-05_2026-11-06');
  goalsApi.pipelineBoard.mockResolvedValue([...ROWS, { ...VISITOR, id: 'acme visit', name: 'Acme Visit' }]);
  setup();
  await waitFor(() => expect(goalsApi.visitorsTrend).toHaveBeenCalledWith('b1', { days: 90 }));
  const chip = await screen.findByRole('button', { name: 'Remove filter Visited Thu Nov 5 · 25 companies in that window' });
  expect(channelBtn('Website visitors')).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByText('Gallagher')).toBeTruthy();
  expect(screen.getByText('Acme Visit')).toBeTruthy();
  expect(screen.queryByText('Solidcore')).toBeNull();
  expect(screen.queryByText('OneDigital')).toBeNull();
  expect(window.location.search).toContain('channel=website');
  expect(window.location.search).toContain('window=2026-11-05_2026-11-06');
  fireEvent.click(channelBtn('All'));
  expect(screen.getByText('Acme Visit')).toBeTruthy();
  expect(screen.queryByText('Solidcore')).toBeNull();
  fireEvent.click(chip);
  expect(await screen.findByText('Solidcore')).toBeTruthy();
  expect(screen.queryByText('Acme Visit')).toBeNull();
  expect(window.location.search).not.toContain('window=');

  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/?tab=pipeline&window=2026-01-01_2026-01-02');
  setup();
  expect(await screen.findByText('Solidcore')).toBeTruthy();
  await waitFor(() => expect(window.location.search).not.toContain('window='));
  expect(screen.queryByRole('button', { name: /^Remove filter Visited/ })).toBeNull();
  window.history.replaceState(null, '', '/');
});

// FIX touch-truth T3: the visitor email's "Add →" = ?visitors=<company_key>.
test('T3: ?visitors=<company_key> opens Website visitors on that one company with its window open and Add to pipeline focused; the chip removes it; a key with no visitor row says so and drops the param', async () => {
  window.history.replaceState(null, '', '/?visitors=acme%20visit');
  goalsApi.pipelineBoard.mockResolvedValue([...ROWS, { ...VISITOR, id: 'acme visit', name: 'Acme Visit' }, { ...VISITOR, id: 'other co', name: 'Other Co' }]);
  setup();
  const panel = within(await screen.findByRole('dialog', { name: 'Acme Visit' }));
  expect(channelBtn('Website visitors')).toHaveAttribute('aria-pressed', 'true');
  await waitFor(() => expect(panel.getByRole('button', { name: 'Add to pipeline' })).toHaveFocus());
  expect(screen.getByRole('button', { name: 'Remove filter Visitor: Acme Visit' })).toBeTruthy();
  expect(screen.queryByText('Other Co')).toBeNull();
  expect(window.location.search).toContain('visitors=acme+visit');

  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/?visitors=gone%20co');
  setup();
  expect(await screen.findByText(/no longer waiting on the visitors list/)).toBeTruthy();
  expect(await screen.findByText('Other Co')).toBeTruthy();
  await waitFor(() => expect(window.location.search).not.toContain('visitors='));
  window.history.replaceState(null, '', '/');
});

test('goals-loop-v1 D7, Me: only the companies the member owns are on the page; Team shows them all', async () => {
  goalsApi.pipelineBoard.mockResolvedValue([{ ...ROWS[0], owner_user_id: 'u2' }, { ...ROWS[1], owner_user_id: 'u1' }, ROWS[2]]);
  setup({ ownerUserId: 'u2' });
  await screen.findByText('Gallagher');
  expect([...document.querySelectorAll('[data-row-name]')].map(b => b.textContent)).toEqual(['Gallagher']);
});
