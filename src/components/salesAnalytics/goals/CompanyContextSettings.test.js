import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import CompanyContextSettings from './CompanyContextSettings';
import { goalsApi } from './goalsApi';
import { SCOUT_OPEN } from '../../scout/scoutOpen';

jest.mock('./goalsApi', () => ({ goalsApi: { companyContext: jest.fn(), planCompanyContext: jest.fn(), actCompanyContext: jest.fn(), undoCompanyContext: jest.fn(), importCompanyContext: jest.fn(), saveCompanyContextSettings: jest.fn() } }));

// company-context-v1 Stage 2 - Sales › Settings › Company context over an invented GET goals/company-context: rows by
// kind with the proposed ones above the active ones, Accept / Decline for an owner or admin, a member's own proposal
// waiting, the import and its cap, the owner's two numbers, a viewer reading. Invented rows, 0 network.
const KINDS = [['proof_point', 'proof point'], ['voice', 'voice rule'], ['angle', 'angle'], ['objection', 'objection'], ['about', 'about us'], ['never', 'never say'], ['ask', 'the ask']].map(([id, word]) => ({ id, word }));
const SEGMENTS = [['all', 'All'], ['employer', 'Employers'], ['partner', 'Partners'], ['hospitality', 'Hospitality']].map(([id, word]) => ({ id, word }));
const row = (id, kind, text, status, extra = {}) => ({ id, kind, kind_word: KINDS.find(k => k.id === kind).word, text, segment: 'all', segment_word: 'All', source: 'typed', source_ref: null, confidence: 'stated', status, created_by: 'Jack', mine: false, created_at: '2026-12-01T18:00:00Z', stamp: 's1', ...extra });
const ROWS = [
  row('r1', 'proof_point', '40 employers offer the benefit today', 'active'),
  row('r2', 'proof_point', '2,600 programs searched (confirm)', 'proposed', { source: 'import', confidence: 'inferred' }),
  row('r3', 'angle', 'Hotel staff cannot afford to live where they work', 'active', { segment: 'hospitality', segment_word: 'Hospitality' }),
  row('r4', 'objection', 'Objection: too small - Our answer: a logo and an invite', 'proposed', { created_by: 'Cyrus', mine: true }),
  row('r5', 'about', 'An old line', 'retired'),
];
const board = (over = {}) => ({ rows: ROWS, counts: { active: 2, proposed: 2, retired: 1 }, kinds: KINDS, segments: SEGMENTS, confidences: ['stated', 'inferred'], text_max: 400, can_edit: true, can_set: true,
  import: { used: 1, max: 5, text_max: 40000, rows_max: 200, range: [0, 50] }, decline: { days: 90, set: null, pending: false, default: 90, range: [1, 730] }, ...over });
const group = k => document.querySelector(`[data-context-group="${k}"]`);
beforeEach(() => {
  goalsApi.companyContext.mockResolvedValue(board());
  goalsApi.planCompanyContext.mockImplementation(async (_b, body) => ({ confirm: { ...body, expect: 's1' } }));
  goalsApi.actCompanyContext.mockResolvedValue({ row: ROWS[1], event: { id: 'e1' } });
  goalsApi.undoCompanyContext.mockResolvedValue({ row: ROWS[1], undone: 'e1' });
});
afterEach(() => jest.clearAllMocks());

test('an owner: rows by kind with counts and bases, the proposed row above the active one, Accept goes plan -> act and offers Undo; retired rows behind their switch', async () => {
  render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  expect(document.querySelector('[data-context-counts]')).toHaveTextContent('2 active · 2 proposed · 1 retired, of 5 rows');
  expect([...document.querySelectorAll('[data-context-group]')].map(n => n.dataset.contextGroup)).toEqual(KINDS.map(k => k.id));
  expect(within(group('proof_point')).getByRole('heading')).toHaveTextContent('Proof points · 1 active · 1 proposed of 2');
  expect([...group('proof_point').querySelectorAll('[data-context-row]')].map(n => n.dataset.status)).toEqual(['proposed', 'active']);
  expect(group('proof_point')).toHaveTextContent('proposed by Jack · from an import · read between the lines');
  expect(group('angle')).toHaveTextContent('Hospitality');
  expect(group('ask')).toHaveTextContent('None on file.');
  expect(group('about').querySelector('[data-context-row]')).toBeNull();
  fireEvent.click(screen.getByLabelText('Show retired'));
  expect(group('about').querySelector('[data-status="retired"]')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Restore about us: An old line' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Accept proposed proof point: 2,600 programs searched (confirm)' }));
  await waitFor(() => expect(goalsApi.actCompanyContext).toHaveBeenCalledWith('b1', { op: 'accept', id: 'r2', expect: 's1' }));
  expect(goalsApi.planCompanyContext).toHaveBeenCalledWith('b1', { op: 'accept', id: 'r2' });
  expect(await screen.findByRole('status')).toHaveTextContent('Accepted the proof point. Drafts read it from now on. Undo');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(goalsApi.undoCompanyContext).toHaveBeenCalledWith('b1', 'e1'));
  expect(await screen.findByRole('status')).toHaveTextContent('Undone.');
  expect(goalsApi.companyContext).toHaveBeenCalledTimes(3);
});

test('an owner: edit in place, decline, the segment filter, add a row; a refused write shows the server\'s words', async () => {
  render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit angle: Hotel staff cannot afford to live where they work' }));
  fireEvent.change(screen.getByLabelText('Text of angle: Hotel staff cannot afford to live where they work'), { target: { value: 'Hotel staff are priced out' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(goalsApi.planCompanyContext).toHaveBeenCalledWith('b1', { op: 'edit', id: 'r3', text: 'Hotel staff are priced out', segment: 'hospitality' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Decline proposed objection/ }));
  await waitFor(() => expect(goalsApi.planCompanyContext).toHaveBeenCalledWith('b1', { op: 'decline', id: 'r4' }));

  fireEvent.change(screen.getByLabelText('Segment shown'), { target: { value: 'hospitality' } });
  expect(document.querySelectorAll('[data-context-row]')).toHaveLength(1);
  expect(group('proof_point')).toHaveTextContent('None in this view.');
  fireEvent.change(screen.getByLabelText('Segment shown'), { target: { value: 'any' } });

  goalsApi.actCompanyContext.mockRejectedValueOnce(Object.assign(new Error("A context row can't hold an email address or phone number"), { status: 400 }));
  fireEvent.change(screen.getByLabelText('New row text'), { target: { value: ' call 312 555 0142 ' } });
  fireEvent.change(screen.getByLabelText('New row kind'), { target: { value: 'voice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("A context row can't hold an email address or phone number");
  expect(goalsApi.planCompanyContext).toHaveBeenLastCalledWith('b1', { op: 'add', kind: 'voice', segment: 'all', text: 'call 312 555 0142' });
  expect(screen.getByLabelText('New row text')).toHaveValue(' call 312 555 0142 ');
});

test('Import from text: one call, the note says what was proposed and what was left out; over the cap or over the length the button is off', async () => {
  goalsApi.importCompanyContext.mockResolvedValue({ proposed: [{}, {}, {}], skipped: { invalid: 1, pii: 0, duplicate: 2, declined: 1 }, decline_days: 90, cost_usd: 0.1234 });
  const { unmount } = render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  expect(document.querySelector('[data-import-use]')).toHaveTextContent('0 of 40,000 characters · 1 of 5 imports used today');
  expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Text to import'), { target: { value: 'ABOUT\nWe help people buy homes.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  await waitFor(() => expect(goalsApi.importCompanyContext).toHaveBeenCalledWith('b1', 'ABOUT\nWe help people buy homes.'));
  expect(await screen.findByRole('status')).toHaveTextContent('Proposed 3 rows for review · left out: 2 already on file, 1 declined in the last 90 days, 1 that could not be read · cost $0.1234.');
  expect(goalsApi.importCompanyContext).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Text to import')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Text to import'), { target: { value: 'x'.repeat(40001) } });
  expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  unmount();
  goalsApi.companyContext.mockResolvedValue(board({ import: { used: 5, max: 5, text_max: 40000, rows_max: 200, range: [0, 50] } }));
  render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  fireEvent.change(screen.getByLabelText('Text to import'), { target: { value: 'text' } });
  expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  expect(document.querySelector('[data-import-use]')).toHaveTextContent('5 of 5 imports used today · the cap is reached');
});

test('the owner\'s two numbers save through the settings route; a pending migration locks the decline window; an admin reads them', async () => {
  goalsApi.saveCompanyContextSettings.mockResolvedValue({ saved: ['context_decline_days'] });
  const { unmount } = render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  fireEvent.change(screen.getByLabelText(/Days a declined proposal stays out/), { target: { value: '30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save the decline window' }));
  await waitFor(() => expect(goalsApi.saveCompanyContextSettings).toHaveBeenCalledWith('b1', { context_decline_days: 30 }));
  fireEvent.change(screen.getByLabelText(/Imports a day/), { target: { value: '51' } });
  expect(screen.getByRole('button', { name: 'Save imports a day' })).toBeDisabled();
  unmount();
  goalsApi.companyContext.mockResolvedValue(board({ decline: { days: 90, set: null, pending: true, default: 90, range: [1, 730] } }));
  const second = render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  expect(screen.getByLabelText(/Days a declined proposal stays out/)).toBeDisabled();
  expect(document.querySelector('[data-context-numbers]')).toHaveTextContent('its migration has not run');
  second.unmount();
  goalsApi.companyContext.mockResolvedValue(board({ can_set: false }));
  render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  expect(document.querySelector('[data-context-numbers-read]')).toHaveTextContent('Imports: 5 a day. A declined proposal is not proposed again for 90 days. The workspace owner sets these.');
});

test('a member proposes and waits: no Accept, no Edit, no import; their own row reads "proposed by you · waiting for an owner". A viewer reads only', async () => {
  goalsApi.companyContext.mockResolvedValue(board({ can_edit: false, can_set: false }));
  const { unmount } = render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  expect(group('objection')).toHaveTextContent('proposed by you · typed · waiting for an owner');
  expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  expect(document.querySelector('[data-context-import]')).toBeNull();
  fireEvent.change(screen.getByLabelText('New row text'), { target: { value: 'We answer in a day' } });
  fireEvent.click(screen.getByRole('button', { name: 'Propose row' }));
  await waitFor(() => expect(goalsApi.planCompanyContext).toHaveBeenCalledWith('b1', { op: 'propose', kind: 'proof_point', segment: 'all', text: 'We answer in a day' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Proposed. It waits for an owner or admin.');
  unmount();
  render(<CompanyContextSettings businessId="b1" canPropose={false} />);
  await screen.findByRole('heading', { name: 'Company context' });
  expect(document.querySelector('[data-context-add]')).toBeNull();
  expect(screen.getByText(/You have view access, so this is read-only\./)).toBeInTheDocument();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});

test('Scout opens a row: ?open=context:<id> on mount, or the open event while the page is on screen, marks that row', async () => {
  window.history.replaceState(null, '', '/?tab=settings&view=company-context&open=context:r3');
  const scroll = jest.fn();
  Element.prototype.scrollIntoView = scroll;
  render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
  act(() => { window.dispatchEvent(new CustomEvent(SCOUT_OPEN, { detail: { page: 'sales', params: { tab: 'settings', view: 'company-context', open: 'context:r1' } } })); });
  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(2));
  delete Element.prototype.scrollIntoView;
  window.history.replaceState(null, '', '/');
});

test('follow-up F-2: after an import the page lists "n source lines not imported" with the lines; a line goes to the Add a row box; Hide puts the list away', async () => {
  goalsApi.importCompanyContext.mockResolvedValue({ proposed: [{}, {}], skipped: { invalid: 0, pii: 0, duplicate: 0, declined: 0 }, decline_days: 90, cost_usd: 0.05, not_imported: [{ n: 6, text: 'Internal use only: the founder reads replies before any pilot starts.' }, { n: 7, text: 'Example: a 400-person hotel group launched in a day.' }] });
  render(<CompanyContextSettings businessId="b1" canPropose />);
  await screen.findByRole('heading', { name: 'Company context' });
  expect(document.querySelector('[data-import-missed]')).toBeNull();
  fireEvent.change(screen.getByLabelText('Text to import'), { target: { value: 'pasted text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Proposed 2 rows for review · 2 source lines not imported, listed below · cost $0.0500.');
  const box = document.querySelector('[data-import-missed]');
  expect(within(box).getByText('2 source lines not imported')).toBeInTheDocument();
  expect([...box.querySelectorAll('[data-missed-line]')].map(li => [li.getAttribute('data-missed-line'), li.firstChild.textContent])).toEqual([['6', 'Internal use only: the founder reads replies before any pilot starts.'], ['7', 'Example: a 400-person hotel group launched in a day.']]);
  fireEvent.click(within(box).getByRole('button', { name: 'Use source line 7 as a new row' }));
  expect(screen.getByLabelText('New row text')).toHaveValue('Example: a 400-person hotel group launched in a day.');
  expect(goalsApi.planCompanyContext).not.toHaveBeenCalled();
  fireEvent.click(within(box).getByRole('button', { name: 'Hide' }));
  expect(document.querySelector('[data-import-missed]')).toBeNull();
});
