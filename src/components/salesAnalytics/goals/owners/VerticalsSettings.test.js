import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import VerticalsSettings from './VerticalsSettings';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';

jest.mock('../goalsApi', () => ({ goalsApi: { verticals: jest.fn(), planVertical: jest.fn(), actVertical: jest.fn(), undoVertical: jest.fn(), categoryLists: jest.fn(), readCategoryLists: jest.fn() } }));

// owners-and-verticals-v1 Stage 2 - Settings › Verticals over an invented GET goals/verticals: the hairline table, the
// dashed Prospector codes, "— Set ▸" for what is not typed, "No lead ▸" going to Owners, the one modal, the confirm card
// inside it, the done line with Undo, archive (never delete) and bring back. Invented rows, 0 network.
const v = (key, label, short_code, kind, extra = {}) => ({ id: `id-${key}`, key, label, short_code, code_source: 'standard', kind, play: null, promise: null, fit: null, rules: { industries: { any: ['Hospitality', 'Hotels'] }, naics: { any: ['72'] }, name: { any: ['hotel'] } }, rules_count: { industries: 2, naics: 1, words: 1 }, lead: null, stamp: 's1', archived: false, apollo_label_ids: [], apollo_label_names: [], lives_via_channel: null, lives_basis: null, ...extra });
const ROWS = [v('hospitality', 'Hospitality', 'HOS', 'employer', { lead: { id: 'u2', name: 'Cyrus' }, channel: 'ch_small', channel_key: 'ch_small' }), v('membership', 'Membership', 'MEM', 'partner', { code_source: 'prospector' }), v('retail', 'Retail', 'RET', 'employer', { play: 'lead_now', promise: 4, fit: 2 })];
const board = (over = {}) => ({ can_edit: true, migration_pending: false, verticals: ROWS, archived: [], plays: [['lead_now', 'Lead now'], ['fix_and_push', 'Fix and push'], ['harvest_inbound', 'Harvest inbound'], ['later', 'Later'], ['partner', 'Partner']].map(([id, word]) => ({ id, word })),
  channels: [{ value: 'ch_small', label: 'Direct employers' }, { value: 'ch_brokers', label: 'Brokers' }],
  kinds: [{ id: 'employer', word: 'Employer' }, { id: 'partner', word: 'Partner' }], counts: { live: 3, codes: 3, no_lead: 2, not_standard: 1 }, ...over });
const LISTS = (over = {}) => ({ last_read: { at: '2026-12-21T14:00:00Z', line: 'Read Dec 21, 2026 · 1 list · 30 matched · 0 written' }, labels: [{ id: 'L1', name: 'PTR-MEM', count: 31, mapped: false }, { id: 'L2', name: 'ALL-HUB', count: 36, mapped: false }, { id: 'L3', name: 'EMP-RET', count: 116, mapped: true }], verticals: ROWS.map(r => (r.key === 'retail' ? { ...r, apollo_label_ids: ['L3'], apollo_label_names: ['EMP-RET'], lives_via_channel: 250, lives_basis: 'typed' } : r)), ...over });
const lookup = id => ({ color: id === 'u2' ? '#C97626' : '#6F8CF0' });
const rowOf = key => document.querySelector(`[data-vertical="${key}"]`);
const mount = (props = {}) => { const onNav = jest.fn(); render(<><VerticalsSettings businessId="b1" lookup={lookup} onNav={onNav} {...props} /><ToastHost /></>); return { onNav }; };
beforeEach(() => {
  goalsApi.verticals.mockResolvedValue(board());
  goalsApi.planVertical.mockImplementation(async (_b, body) => ({ op: body.op, text: body.op === 'archive' ? 'Archive Hospitality?' : body.op === 'reorder' ? 'Move Retail to place 1 of 3?' : body.op === 'create' ? `Add the vertical ${body.label}?` : 'Save Hospitality?', lines: ['play: not set → Fix and push'], unchanged: false, confirm: { ...body, expect: 's1' } }));
  goalsApi.actVertical.mockResolvedValue({ done: 'Hospitality saved.', key: 'hospitality', event: { id: 'e1' } });
  goalsApi.undoVertical.mockResolvedValue({ undone: 'e1' });
  goalsApi.categoryLists.mockResolvedValue(LISTS());
  goalsApi.readCategoryLists.mockResolvedValue({ line: 'Read Dec 21, 2026 · 2 lists · 40 matched · 12 written' });
});
afterEach(() => jest.clearAllMocks());
const found = sel => waitFor(() => { const el = document.querySelector(sel); expect(el).toBeTruthy(); return el; });

test('the list: one row per vertical in order; a Prospector code is dashed and marked; what is not typed reads "— Set ▸"; the lead is a round member dot; no lead goes to Owners', async () => {
  const { onNav } = mount();
  await screen.findByRole('heading', { level: 1, name: 'Verticals' });
  expect([...document.querySelectorAll('[data-vertical]')].map(n => n.dataset.vertical)).toEqual(['hospitality', 'membership', 'retail']);
  expect(rowOf('membership').querySelector('[data-code-source="prospector"]').style.borderStyle).toBe('dashed');
  expect(rowOf('membership')).toHaveTextContent('(not in the Apollo standard)');
  expect(rowOf('hospitality').querySelector('[data-code-source="standard"]').style.borderStyle).toBe('');
  expect(within(rowOf('hospitality')).getAllByRole('button', { name: /^Set the / }).map(b => b.getAttribute('aria-label'))).toEqual(['Set the play of Hospitality', 'Set the promise of Hospitality', 'Set the fit of Hospitality']);
  expect(rowOf('retail')).toHaveTextContent('Lead now');
  expect(within(rowOf('retail')).queryByRole('button', { name: /^Set the / })).toBeNull();
  expect(rowOf('hospitality').querySelector('[data-member-dot]').dataset.k2Shape).toBe('round');
  expect(rowOf('hospitality')).toHaveTextContent('2 industries · 1 NAICS · 1 word');
  fireEvent.click(within(rowOf('retail')).getByRole('button', { name: 'Retail has no lead. Open Settings › Owners' }));
  expect(onNav).toHaveBeenCalledWith('settings', 'owners');
  expect(document.querySelector('[data-verticals-archived]')).toHaveTextContent('Archived: 0');
  expect(document.querySelector('[data-verticals-archived]')).toHaveTextContent('3 verticals, 3 codes');
  expect(screen.getAllByRole('button').filter(b => b.dataset.k2Shape === 'round')).toHaveLength(0);
});

test('"Set ▸" opens the one modal on that field; Save is plan -> the confirm card inside the modal -> act; the done line carries Undo', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Verticals' });
  fireEvent.click(screen.getByRole('button', { name: 'Set the play of Hospitality' }));
  const modal = screen.getByRole('dialog', { name: 'Edit vertical' });
  expect(modal).toHaveTextContent('key hospitality · never changes');
  expect(within(modal).getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.click(within(modal).getByRole('button', { name: 'Fix and push' }));
  fireEvent.click(within(within(modal).getByRole('group', { name: 'Promise, 1 to 5' })).getByRole('button', { name: '4' }));
  fireEvent.click(within(modal).getByRole('button', { name: 'Save' }));
  await within(modal).findByText('Save Hospitality?');
  expect(goalsApi.planVertical).toHaveBeenCalledWith('b1', expect.objectContaining({ op: 'edit', key: 'hospitality', play: 'fix_and_push', promise: 4, fit: null, label: 'Hospitality', short_code: 'HOS', kind: 'employer' }));
  expect(goalsApi.actVertical).not.toHaveBeenCalled();
  expect(within(modal).getByText('play: not set → Fix and push')).toBeTruthy();
  fireEvent.click(within(modal).getByRole('button', { name: /^Save/ }));
  await waitFor(() => expect(goalsApi.actVertical).toHaveBeenCalledWith('b1', expect.objectContaining({ op: 'edit', expect: 's1' })));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const toast = await found('[data-ui-toast]');
  expect(toast).toHaveTextContent('Hospitality saved.');
  await act(async () => { fireEvent.click(within(toast).getByRole('button', { name: 'Undo' })); });
  expect(goalsApi.undoVertical).toHaveBeenCalledWith('b1', 'e1');
  expect(goalsApi.verticals).toHaveBeenCalledTimes(3);
});

test('typed text is guarded: Close over an unsaved edit asks first; rules are tokens - one added under the vertical\'s kind, one removed', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Verticals' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit Hospitality' }));
  const modal = screen.getByRole('dialog', { name: 'Edit vertical' });
  fireEvent.click(within(modal).getByRole('button', { name: 'Remove Hotels (any kind)' }));
  const add = within(modal).getByRole('textbox', { name: 'Add a NAICS code' });
  fireEvent.change(add, { target: { value: '7211' } });
  fireEvent.keyDown(add, { key: 'Enter' });
  fireEvent.click(within(modal).getByRole('button', { name: 'Close Edit vertical' }));
  expect(document.querySelector('[data-ui-dirty-guard]')).toHaveTextContent('Not saved yet. Save it, or Discard.');
  fireEvent.click(within(modal).getByRole('button', { name: 'Keep editing' }));
  fireEvent.click(within(modal).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.planVertical).toHaveBeenCalled());
  expect(goalsApi.planVertical.mock.calls[0][1].rules).toEqual({ industries: { any: ['Hospitality'] }, naics: { any: ['72'], employer: ['7211'] }, name: { any: ['hotel'] } });
});

test('"＋ Vertical" is a soft button on the same modal, empty; Archive asks with the card and deletes nothing; an archived vertical is brought back from the fold', async () => {
  goalsApi.verticals.mockResolvedValue(board({ archived: [v('fitness', 'Fitness', 'FIT', 'employer')] }));
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Verticals' });
  expect(document.querySelector('[data-add-vertical]').dataset.k2Shape).toBe('soft');
  fireEvent.click(screen.getByRole('button', { name: '＋ Vertical' }));
  let modal = screen.getByRole('dialog', { name: 'Add a vertical' });
  expect(within(modal).queryByRole('button', { name: 'Archive' })).toBeNull();
  fireEvent.change(within(modal).getByRole('textbox', { name: 'Label' }), { target: { value: 'Logistics' } });
  fireEvent.change(within(modal).getByRole('textbox', { name: 'Code' }), { target: { value: 'lo9g' } });
  fireEvent.click(within(modal).getByRole('button', { name: 'Save' }));
  await within(modal).findByText('Add the vertical Logistics?');
  expect(goalsApi.planVertical).toHaveBeenLastCalledWith('b1', expect.objectContaining({ op: 'create', label: 'Logistics', short_code: 'LOG', kind: 'employer' }));
  fireEvent.click(within(modal).getByRole('button', { name: /^Cancel/ }));
  fireEvent.click(within(modal).getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  fireEvent.click(screen.getByRole('button', { name: 'Edit Hospitality' }));
  modal = screen.getByRole('dialog', { name: 'Edit vertical' });
  fireEvent.click(within(modal).getByRole('button', { name: 'Archive' }));
  await within(modal).findByText('Archive Hospitality?');
  expect(goalsApi.planVertical).toHaveBeenLastCalledWith('b1', { op: 'archive', key: 'hospitality' });
  fireEvent.click(within(modal).getByRole('button', { name: /^Archive/ }));
  await waitFor(() => expect(goalsApi.actVertical).toHaveBeenCalledWith('b1', { op: 'archive', key: 'hospitality', expect: 's1' }));

  fireEvent.click(await screen.findByRole('button', { name: /Archived: 1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Bring Fitness back' }));
  await waitFor(() => expect(goalsApi.planVertical).toHaveBeenLastCalledWith('b1', { op: 'restore', key: 'fitness' }));
  expect(await screen.findByRole('button', { name: /^Bring back/ })).toBeTruthy();
});

test('reorder: the handle\'s arrow keys ask to move one place; a member reads the list with no control on it', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Verticals' });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder Retail: place 3 of 3. Arrow up or down moves it' }), { key: 'ArrowUp' });
  await waitFor(() => expect(goalsApi.planVertical).toHaveBeenCalledWith('b1', { op: 'reorder', key: 'retail', to: 1 }));
  fireEvent.click(await screen.findByRole('button', { name: /^Move/ }));
  await waitFor(() => expect(goalsApi.actVertical).toHaveBeenCalledWith('b1', { op: 'reorder', key: 'retail', to: 1, expect: 's1' }));
});

test('a member: the same rows, no ＋ Vertical, no Set, no Edit, no handle - and "No lead" is not a link', async () => {
  goalsApi.verticals.mockResolvedValue(board({ can_edit: false }));
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Verticals' });
  expect(screen.queryByRole('button', { name: '＋ Vertical' })).toBeNull();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(screen.getByText('Only the workspace owner changes this list.')).toBeTruthy();
  expect(rowOf('retail')).toHaveTextContent('No lead');
});

test('category-scorecard-v1: Apollo lists and lives - the ledger line, the list a row reads, a list whose name carries the code is offered and still has to be picked; Save goes plan -> confirm -> act with Undo; Read now says its line', async () => {
  mount();
  const box = await found('[data-vertical-lists]');
  expect(box.querySelector('[data-lists-ledger]')).toHaveTextContent('Read Dec 21, 2026 · 1 list · 30 matched · 0 written');
  const row = key => box.querySelector(`[data-list-row="${key}"]`);
  expect(row('retail').querySelector('[data-list="L3"]')).toHaveTextContent('EMP-RET');
  expect(within(row('retail')).getByLabelText('Lives via channel, Retail (a model)')).toHaveValue(250);
  expect(row('retail').querySelector('[data-save-lists]')).toBeNull();
  expect(row('hospitality').querySelector('[data-suggested]')).toBeNull();
  expect(row('membership').querySelector('[data-list]')).toBeNull();
  expect(goalsApi.planVertical).not.toHaveBeenCalled();
  fireEvent.click(within(row('membership')).getByRole('button', { name: 'Add PTR-MEM to Membership: its name carries the code MEM' }));
  fireEvent.change(within(row('membership')).getByLabelText('Lives via channel, Membership (a model)'), { target: { value: '1200' } });
  fireEvent.change(within(row('membership')).getByLabelText('Basis of the lives figure, Membership'), { target: { value: 'the funnel model' } });
  fireEvent.click(row('membership').querySelector('[data-save-lists]'));
  await waitFor(() => expect(goalsApi.planVertical).toHaveBeenCalledWith('b1', { op: 'edit', key: 'membership', apollo_label_ids: ['L1'], lives_via_channel: 1200, lives_basis: 'the funnel model' }));
  expect(goalsApi.actVertical).not.toHaveBeenCalled();
  fireEvent.click(within(await found('[data-vertical-confirm="lists"]')).getByRole('button', { name: /Save/ }));
  await waitFor(() => expect(goalsApi.actVertical).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('Hospitality saved.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Undo/ })).toBeInTheDocument();
  fireEvent.click(box.querySelector('[data-read-lists]'));
  await waitFor(() => expect(goalsApi.readCategoryLists).toHaveBeenCalledWith('b1'));
  expect(await screen.findByText('Read Dec 21, 2026 · 2 lists · 40 matched · 12 written.')).toBeInTheDocument();
  expect(box.querySelector('[data-lists-foot]')).toHaveTextContent('1 of 3 Apollo lists are read by a vertical');
});

test('category-scorecard-v1: a reader sees the lists and the lives figure, and no control', async () => {
  goalsApi.verticals.mockResolvedValue(board({ can_edit: false }));
  mount();
  const box = await found('[data-vertical-lists]');
  expect(box.querySelector('[data-read-lists]')).toBeNull();
  expect(within(box).queryAllByRole('textbox')).toHaveLength(0);
  expect(box.querySelector('[data-list-row="retail"]')).toHaveTextContent('EMP-RET');
  expect(box.querySelector('[data-list-row="retail"]')).toHaveTextContent('250');
});

test('category-scorecard-v1 Stage 4b: each vertical picks its channel - the employer channels offered once as Direct employers; the channel rides the save only when it moved; a reader sees the word', async () => {
  mount();
  const box = await found('[data-vertical-lists]');
  const row = key => box.querySelector(`[data-list-row="${key}"]`);
  const pick = key => within(row(key)).getByLabelText(new RegExp(`^Channel of `));
  expect([...pick('hospitality').options].map(o => o.textContent)).toEqual(['No channel', 'Direct employers', 'Brokers']);
  expect([pick('hospitality').value, pick('membership').value]).toEqual(['ch_small', '']);
  expect(row('membership').querySelector('[data-save-lists]')).toBeNull();
  fireEvent.change(pick('membership'), { target: { value: 'ch_brokers' } });
  fireEvent.click(row('membership').querySelector('[data-save-lists]'));
  await waitFor(() => expect(goalsApi.planVertical).toHaveBeenCalledWith('b1', { op: 'edit', key: 'membership', channel_key: 'ch_brokers', apollo_label_ids: [], lives_via_channel: null, lives_basis: null }));
  fireEvent.click(within(await found('[data-vertical-confirm="lists"]')).getByRole('button', { name: /Save/ }));
  await waitFor(() => expect(goalsApi.actVertical).toHaveBeenCalledTimes(1));
  fireEvent.change(pick('hospitality'), { target: { value: '' } });
  fireEvent.click(row('hospitality').querySelector('[data-save-lists]'));
  await waitFor(() => expect(goalsApi.planVertical).toHaveBeenLastCalledWith('b1', expect.objectContaining({ key: 'hospitality', channel_key: null })));
});

test('category-scorecard-v1 Stage 4b: with no channel typed the row says to add channels first; a reader reads the channel as a word', async () => {
  goalsApi.verticals.mockResolvedValue(board({ channels: [] }));
  const first = render(<VerticalsSettings businessId="b1" lookup={lookup} onNav={() => {}} />);
  expect(await found('[data-list-row="retail"] [data-row-channel="none"]')).toHaveTextContent('add channels first');
  first.unmount();
  goalsApi.verticals.mockResolvedValue(board({ can_edit: false }));
  mount();
  const box = await found('[data-vertical-lists]');
  expect(box.querySelector('[data-list-row="hospitality"] [data-row-channel]')).toHaveTextContent('Direct employers');
  expect(box.querySelector('[data-list-row="retail"] [data-row-channel]')).toHaveTextContent('No channel');
  expect(within(box).queryAllByRole('combobox')).toHaveLength(0);
});
