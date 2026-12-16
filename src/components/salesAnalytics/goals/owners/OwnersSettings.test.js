import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import OwnersSettings from './OwnersSettings';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';

jest.mock('../goalsApi', () => ({ goalsApi: { owners: jest.fn(), ownersHygiene: jest.fn(), planOwner: jest.fn(), actOwner: jest.fn(), undoOwner: jest.fn(), saveInitials: jest.fn(), saveOwnerLabel: jest.fn(), undoOwnerLabel: jest.fn(), updatePlanGoal: jest.fn() } }));

// owners-and-verticals-v1 Stage 2 - Settings › Owners over an invented GET goals/owners: columns = the members with
// Unassigned first, a drop on a member = lead and nothing else, support from the chip's menu, every move through the
// confirm card with an Undo after it, the initials map, hygiene as counts that open their rows. Invented, 0 network.
const J = { id: 'u1', name: 'Jack' }, C = { id: 'u2', name: 'Cyrus' }, S = { id: 'u3', name: 'Seif' };
const MEMBERS = [{ user_id: 'u1', name: 'Jack', role: 'owner' }, { user_id: 'u2', name: 'Cyrus', role: 'member' }, { user_id: 'u3', name: 'Seif', role: 'viewer' }];
const vert = (key, label, lead = null, support = []) => ({ id: `id-${key}`, key, label, short_code: key.slice(0, 3).toUpperCase(), kind: 'employer', lead, support });
const board = (over = {}) => ({ members: MEMBERS, verticals: [vert('hospitality', 'Hospitality', C, [J]), vert('retail', 'Retail'), vert('real_estate', 'Real estate', S)],
  responsibilities: [['inbound_visitors', 'Inbound visitors'], ['outbound', 'Outbound'], ['partner_intros', 'Partner intros']].map(([key, label]) => ({ key, label, own_word: label, lead: null, support: [] })),
  initials: [{ initials: 'JC', member: J }], unassigned: { verticals: 1, responsibilities: 3 }, moves: ['set_lead', 'add_support', 'unassign'], ...over });
const HYGIENE = [
  { id: 'no_lead', label: 'Verticals with no lead', n: 1, note: 'of 3', rows: [{ name: 'Retail' }], more: 0 },
  { id: 'plan_lead', label: 'Plan lines whose owner is not the lead', n: 1, note: null, rows: [{ name: 'Hospitality · Meetings', note: 'owner Jack · lead is Cyrus', plan_goal: { id: 'g1', lead: C, owner: J, stamp: 't1' } }], more: 0 },
  { id: 'no_code', label: 'Sequences with no code', n: 0, note: 'of 4 sequences', rows: [], more: 0 },
  { id: 'initials', label: 'Initials that match no member', n: 2, note: 'CL · MK', rows: [{ name: 'CL', note: '1 sequence file as “owner unknown”' }, { name: 'MK', note: '2 sequences file as “owner unknown”' }], more: 0 },
];
const lookup = id => ({ color: { u1: '#6F8CF0', u2: '#C97626', u3: '#4FB0C6' }[id] });
const col = (subject, id) => document.querySelector(`[data-owner-board="${subject}"] [data-owner-column="${id}"]`);
const chip = (subject, id, key) => col(subject, id).querySelector(`[data-owner-chip="${key}"]`);
const dt = () => ({ effectAllowed: '', setData: jest.fn(), getData: jest.fn() });
const mount = (props = {}) => { const onNav = jest.fn(); render(<><OwnersSettings businessId="b1" isOwner lookup={lookup} onNav={onNav} {...props} /><ToastHost /></>); return { onNav }; };
beforeEach(() => {
  goalsApi.owners.mockResolvedValue(board());
  goalsApi.ownersHygiene.mockResolvedValue({ hygiene: HYGIENE });
  goalsApi.planOwner.mockImplementation(async (_b, body) => ({ text: body.move === 'set_lead' ? 'Move Retail lead to Cyrus' : body.move === 'add_support' ? 'Add Seif as support on Hospitality' : 'Take Jack off Hospitality', label: body.subject === 'responsibility' ? 'Outbound' : body.key === 'retail' ? 'Retail' : 'Hospitality', from: { lead: body.key === 'retail' ? null : C, support: [] }, to: { lead: C, support: [] }, unchanged: false, confirm: { ...body, expect: { lead: null, support: [] } } }));
  goalsApi.actOwner.mockImplementation(async (_b, c) => ({ done: 'done', label: c.key === 'retail' ? 'Retail' : c.subject === 'responsibility' ? 'Outbound' : 'Hospitality', now: {}, event: { id: 'e1' } }));
  goalsApi.undoOwner.mockResolvedValue({ undone: 'e1' });
  goalsApi.saveInitials.mockResolvedValue({ initials: [] });
  goalsApi.updatePlanGoal.mockResolvedValue({ goal: {} });
});
afterEach(() => jest.clearAllMocks());
const found = sel => waitFor(() => { const el = document.querySelector(sel); expect(el).toBeTruthy(); return el; });

test('the board: Unassigned first, then every member whatever their role (a viewer is a column); a vertical is once as lead and again as support; the head counts', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  expect([...document.querySelectorAll('[data-owner-board="vertical"] [data-owner-column]')].map(n => n.dataset.ownerColumn)).toEqual(['unassigned', 'u1', 'u2', 'u3']);
  expect([...document.querySelectorAll('[data-owner-board="responsibility"] [data-owner-column]')].map(n => n.dataset.ownerColumn)).toEqual(['unassigned', 'u1', 'u2', 'u3']);
  expect(col('vertical', 'unassigned')).toHaveTextContent('Unassigned1 · no lead');
  expect(chip('vertical', 'unassigned', 'retail').dataset.role).toBe('none');
  expect(chip('vertical', 'u2', 'hospitality')).toHaveTextContent('HospitalityLead');
  expect(chip('vertical', 'u1', 'hospitality').className).toContain('ov-chip--sup');
  expect(chip('vertical', 'u1', 'hospitality')).toHaveTextContent('HospitalitySupport');
  expect(col('vertical', 'u1')).toHaveTextContent('0 lead · 1 support');
  expect(col('vertical', 'u3')).toHaveTextContent('Seif1 lead');
  expect(col('responsibility', 'unassigned')).toHaveTextContent('3 · no lead');
  expect(col('responsibility', 'u1')).toHaveTextContent('Drag a responsibility here');
  expect([...document.querySelectorAll('[data-member-dot]')].every(d => d.dataset.k2Shape === 'round')).toBe(true);
});

test('a drag mid-way: the chip it came from goes faint, the column under the pointer shows ONE slot that says "Drop to make Cyrus lead"; the drop asks once, then a done line with Undo', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  fireEvent.dragStart(chip('vertical', 'unassigned', 'retail'), { dataTransfer: dt() });
  expect(chip('vertical', 'unassigned', 'retail').className).toContain('ov-chip--ghost');
  fireEvent.dragOver(col('vertical', 'u2'), { dataTransfer: dt() });
  expect([...document.querySelectorAll('[data-owner-drop]')].map(n => [n.dataset.ownerDrop, n.textContent])).toEqual([['u2', 'Drop to make Cyrus lead']]);
  fireEvent.dragOver(col('vertical', 'u3'), { dataTransfer: dt() });
  expect([...document.querySelectorAll('[data-owner-drop]')].map(n => n.textContent)).toEqual(['Drop to make Seif lead']);
  fireEvent.dragOver(col('vertical', 'u2'), { dataTransfer: dt() });
  fireEvent.drop(col('vertical', 'u2'), { dataTransfer: dt() });
  await waitFor(() => expect(goalsApi.planOwner).toHaveBeenCalledWith('b1', { subject: 'vertical', key: 'retail', move: 'set_lead', user_id: 'u2' }));
  const card = await found('[data-owner-confirm]');
  expect(card).toHaveTextContent('Move Retail lead to Cyrus?');
  expect(card).toHaveTextContent('Retail has no lead today.');
  expect(card).toHaveTextContent('You can undo it.');
  expect(goalsApi.actOwner).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole('button', { name: /^Move/ }));
  await waitFor(() => expect(goalsApi.actOwner).toHaveBeenCalledWith('b1', expect.objectContaining({ key: 'retail', move: 'set_lead', user_id: 'u2', expect: { lead: null, support: [] } })));
  const toast = await found('[data-ui-toast]');
  expect(toast).toHaveTextContent('Retail: Cyrus leads.');
  await act(async () => { fireEvent.click(within(toast).getByRole('button', { name: 'Undo' })); });
  expect(goalsApi.undoOwner).toHaveBeenCalledWith('b1', 'e1');
});

test('a drop never means support: a support chip is not draggable, a lead dragged onto its own column shows no slot, a lead dropped on Unassigned leaves the vertical with no lead', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  expect(chip('vertical', 'u1', 'hospitality').getAttribute('draggable')).toBe('false');
  fireEvent.dragStart(chip('vertical', 'u2', 'hospitality'), { dataTransfer: dt() });
  fireEvent.dragOver(col('vertical', 'u2'), { dataTransfer: dt() });
  expect(document.querySelector('[data-owner-drop]')).toBeNull();
  fireEvent.dragOver(col('vertical', 'unassigned'), { dataTransfer: dt() });
  expect(document.querySelector('[data-owner-drop]')).toHaveTextContent('Drop to leave Hospitality with no lead');
  fireEvent.drop(col('vertical', 'unassigned'), { dataTransfer: dt() });
  await waitFor(() => expect(goalsApi.planOwner).toHaveBeenCalledWith('b1', { subject: 'vertical', key: 'hospitality', move: 'unassign', user_id: 'u2' }));
});

test('without dragging: a chip\'s menu makes a lead, adds support (never the lead or a current supporter), opens the vertical and unassigns the column\'s member', async () => {
  const { onNav } = mount();
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  fireEvent.click(chip('vertical', 'u2', 'hospitality'));
  let menu = screen.getByRole('menu', { name: 'Hospitality: moves' });
  expect(within(menu).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Make leadJack · Seif ▸', 'Add supportSeif ▸', 'Open vertical▸', 'Unassign Cyrus']);
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Add support/ }));
  expect(within(menu).getAllByRole('menuitem').map(m => m.textContent)).toEqual(['‹ Add support', 'Seif']);
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Seif' }));
  await waitFor(() => expect(goalsApi.planOwner).toHaveBeenCalledWith('b1', { subject: 'vertical', key: 'hospitality', move: 'add_support', user_id: 'u3' }));
  fireEvent.click(within(await found('[data-owner-confirm]')).getByRole('button', { name: /^Add/ }));
  await waitFor(() => expect(document.querySelector('[data-ui-toast]')).toHaveTextContent('Hospitality: Seif supports.'));

  fireEvent.click(chip('vertical', 'u1', 'hospitality'));
  menu = screen.getByRole('menu', { name: 'Hospitality: moves' });
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Unassign Jack' }));
  await waitFor(() => expect(goalsApi.planOwner).toHaveBeenLastCalledWith('b1', { subject: 'vertical', key: 'hospitality', move: 'unassign', user_id: 'u1' }));
  fireEvent.click(within(await found('[data-owner-confirm]')).getByRole('button', { name: /^Cancel/ }));

  fireEvent.click(chip('vertical', 'unassigned', 'retail'));
  menu = screen.getByRole('menu', { name: 'Retail: moves' });
  expect(within(menu).getByRole('menuitem', { name: 'Unassign' })).toBeDisabled();
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Open vertical/ }));
  expect(onNav).toHaveBeenCalledWith('settings', 'verticals');

  fireEvent.click(chip('responsibility', 'unassigned', 'outbound'));
  menu = screen.getByRole('menu', { name: 'Outbound: moves' });
  expect(within(menu).queryByRole('menuitem', { name: /Open vertical/ })).toBeNull();
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Make lead/ }));
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Jack' }));
  await waitFor(() => expect(goalsApi.planOwner).toHaveBeenLastCalledWith('b1', { subject: 'responsibility', key: 'outbound', move: 'set_lead', user_id: 'u1' }));
});

test('initials: a mapped pair with Change; the ones no member answers to are a row to map, never an error; a map asks, saves and can be undone', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  expect(document.querySelector('[data-initials="JC"]')).toHaveTextContent('JCJack');
  const unknown = await found('[data-initials-unknown]');
  expect(unknown).toHaveTextContent('CLMKNot a member yet. Their sequences file as “owner unknown”.');
  fireEvent.click(within(unknown).getByRole('button', { name: 'Map ▸' }));
  const pick = screen.getByRole('dialog', { name: 'Map initials' });
  expect(within(pick).getByRole('button', { name: 'Cyrus' })).toBeDisabled();
  fireEvent.change(within(pick).getByRole('textbox', { name: 'Initials, 2 to 4 letters' }), { target: { value: 'cl' } });
  fireEvent.click(within(pick).getByRole('button', { name: 'Seif' }));
  const card = await found('[data-owner-confirm]');
  expect(card).toHaveTextContent('Map CL to Seif?');
  expect(goalsApi.saveInitials).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole('button', { name: /^Map/ }));
  await waitFor(() => expect(goalsApi.saveInitials).toHaveBeenCalledWith('b1', { initials: 'CL', user_id: 'u3' }));
  const toast = await found('[data-ui-toast]');
  await act(async () => { fireEvent.click(within(toast).getByRole('button', { name: 'Undo' })); });
  expect(goalsApi.saveInitials).toHaveBeenLastCalledWith('b1', { initials: 'CL', user_id: null });
});

test('a responsibility is renamed from its chip\'s menu in ONE modal: the label saves as a settings write, the done line carries the settings Undo; a vertical\'s menu has no Rename', async () => {
  goalsApi.saveOwnerLabel.mockResolvedValue({ key: 'outbound', label: 'Cold outbound', own_word: 'Outbound', unchanged: false, event: { id: 'se1' } });
  goalsApi.undoOwnerLabel.mockResolvedValue({ undone: 'se1' });
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  fireEvent.click(chip('vertical', 'unassigned', 'retail'));
  expect(within(await found('[data-owner-menu="retail"]')).queryByRole('menuitem', { name: /Rename/ })).toBeNull();
  fireEvent.keyDown(document.activeElement, { key: 'Escape' });
  fireEvent.click(chip('responsibility', 'unassigned', 'outbound'));
  fireEvent.click(within(await found('[data-owner-menu="outbound"]')).getByRole('menuitem', { name: /Rename/ }));
  const modal = await found('[data-owner-rename="outbound"]');
  expect(document.querySelector('[data-owner-confirm]')).toBeNull();
  const save = within(modal).getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  expect(within(modal).queryByRole('button', { name: /^Use “/ })).toBeNull();
  fireEvent.change(within(modal).getByRole('textbox', { name: 'Label' }), { target: { value: ' Cold  outbound ' } });
  fireEvent.click(save);
  await waitFor(() => expect(goalsApi.saveOwnerLabel).toHaveBeenCalledWith('b1', { key: 'outbound', label: 'Cold outbound' }));
  const toast = await found('[data-ui-toast]');
  expect(toast).toHaveTextContent('“Outbound” is now “Cold outbound”.');
  expect(document.querySelector('[data-owner-rename]')).toBeNull();
  await act(async () => { fireEvent.click(within(toast).getByRole('button', { name: 'Undo' })); });
  expect(goalsApi.undoOwnerLabel).toHaveBeenCalledWith('b1', 'se1');
});

test('hygiene: counts in amber when there is something, each opening its rows; a plan line offers "Use lead" - a confirm, then the owner changes', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  const h = id => document.querySelector(`[data-hygiene="${id}"]`);
  await waitFor(() => expect(h('no_lead')).toBeTruthy());
  expect(h('no_lead').querySelector('b').className).toBe('ov-gap');
  expect(h('no_code').querySelector('b').className).toBe('');
  expect(within(h('no_code')).getByRole('button')).toBeDisabled();
  expect(h('initials')).toHaveTextContent('2 · CL · MK');
  fireEvent.click(within(h('plan_lead')).getByRole('button', { name: 'Open the list: Plan lines whose owner is not the lead' }));
  expect(h('plan_lead')).toHaveTextContent('Hospitality · Meetings · owner Jack · lead is Cyrus');
  fireEvent.click(within(h('plan_lead')).getByRole('button', { name: 'Use lead' }));
  const card = document.querySelector('[data-owner-confirm]');
  expect(card).toHaveTextContent('Make Cyrus the owner of “Hospitality · Meetings”?');
  fireEvent.click(within(card).getByRole('button', { name: /^Use lead/ }));
  await waitFor(() => expect(goalsApi.updatePlanGoal).toHaveBeenCalledWith('b1', 'g1', { owner_user_id: 'u2', expect_updated_at: 't1' }));
});

test('a non-owner never sees the board: one line, no read', async () => {
  mount({ isOwner: false });
  expect(screen.getByText(/Only the workspace owner opens this page/)).toBeTruthy();
  expect(goalsApi.owners).not.toHaveBeenCalled();
  expect(document.querySelector('[data-owner-board]')).toBeNull();
});

test('on a phone there is no drag: every chip is its menu', async () => {
  mount({ compact: true });
  await screen.findByRole('heading', { level: 1, name: 'Owners' });
  expect([...document.querySelectorAll('[data-owner-chip]')].every(c => c.getAttribute('draggable') === 'false')).toBe(true);
  expect(screen.getByText('one lead each · use a chip’s menu')).toBeTruthy();
});
