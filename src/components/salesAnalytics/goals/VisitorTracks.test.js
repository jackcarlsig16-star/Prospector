import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import VisitorTracks, { COLUMNS, OPEN_AT_START, outreachWord, titlesOf, groupLine, apolloNote, compareNotice, namesNotice } from './VisitorTracks';
import { goalsApi } from './goalsApi';

jest.mock('./goalsApi', () => ({ goalsApi: { visitTracks: jest.fn(), compareWithApollo: jest.fn(), saveApolloNames: jest.fn(), tracksApolloCsvUrl: id => `/api/sales/${id}/goals/visits/tracks/apollo-csv`, visitTrackPeople: jest.fn(), typeVisitorPerson: jest.fn(), undoFlow: jest.fn() } }));
jest.mock('./CompanyModals', () => ({ SeenPersonModal: ({ row, onClose, onChanged, onToast }) => (
  <div role="dialog" aria-label={`Add a seen visitor · ${row.name}`} data-row={`${row.type}:${row.id}`}>
    <button type="button" onClick={() => { onClose(); onChanged(); onToast({ text: 'Dana R. recorded as seen.', undo: jest.fn() }); }}>Save visitor</button>
  </div>
) }));

// qualification-score-v2 Stage 3 - Pipeline › Web visitors by track over an invented read: the six groups in order
// with their counts and lives, cannot place as its own line inside NQ ("lives unknown"), the eleven columns (R12's
// words), a row opening its score parts and people history (names and titles only), "+ Seen visitor" for a Member
// only, the phone list.
const row = (name, track, extra = {}) => ({
  company_key: name.toLowerCase().replace(/\W/g, ''), name, track, cannot_place: false, tier: track === 'review' ? 'C' : track === 'partner' ? 'NQ' : track, score: 4, employees: 1200, size_band: '1,000–4,999', active_weeks: 3,
  last_seen: '2026-12-16', page_views: 41, identified: 2, buyer_titles: [], influencer_titles: [], why: null, intent_level: 'REPEAT', override_note: null, points: { fit: 2, weeks: 2, people: 0, role: 0 }, record: null,
  touches: { count: 0, at: null, what: null, by: null }, apollo: null, ...extra,
});
const CLOUD = row('Cloud Co', 'A', { score: 7, employees: 6200, size_band: '5,000+', influencer_titles: ['Global Total Rewards Expert'], buyer_titles: ['Chief People Officer'], why: 'Sales-ready: buyer seen (Chief People Officer) · 5 active weeks · identified people: 2', intent_level: 'BUYER_SEEN', points: { fit: 3, weeks: 2, people: 1, role: 1 }, record: { type: 'employer', id: 'e1' }, touches: { count: 3, at: '2026-12-12T18:00:00Z', what: 'email', by: 'Casey' } });
const SLOTS = [['lists', 'A', 'Tier A list'], ['lists', 'B', 'Tier B list'], ['lists', 'C', 'Tier C list'], ['lists', 'NQ', 'Not-qualified list'], ['fields', 'tier', 'Tier field'], ['fields', 'reason', 'Reason field'], ['fields', 'weeks', 'Active weeks field'], ['fields', 'identified', 'Identified people field'], ['fields', 'scored_on', 'Scored-on field']];
const NO_NAMES = { lists: { A: '', B: '', C: '', NQ: '' }, fields: { tier: '', reason: '', weeks: '', identified: '', scored_on: '' } };
const NAMES = { lists: { A: 'Alpha accounts', B: 'Beta accounts', C: 'Gamma accounts', NQ: 'Out accounts' }, fields: { tier: 'Grade', reason: 'Grade reason', weeks: 'Weeks active', identified: 'People seen', scored_on: 'Graded on' } };
const UNREAD = { read_at: null, read_on: null, scored_on: null, counts: null, calls_left_today: 7, max_calls: 7, matched: 0, differ: 0, names_set: true, found: { n: 9, of: 9, missing: [], fields_readable: true }, ready: true, lookup_calls: 2, lookups_left_today: 3, names: NAMES, name_slots: SLOTS, can_set_names: false };
const READ = { ...UNREAD, read_at: '2026-12-21T22:00:00Z', read_on: '2026-12-21', scored_on: '2026-12-18', matched: 2, differ: 1 };
const DATA = {
  apollo: UNREAD,
  groups: [
    { track: 'A', word: 'A · Sales-ready', rows: [CLOUD] },
    { track: 'review', word: 'Review · always-on', rows: [row('Hotel Group', 'review')] },
    { track: 'B', word: 'B · Employee-led interest', rows: [row('Fruit Co', 'B')] },
    { track: 'C', word: 'C · Watch', rows: [row('Care Co', 'C')] },
    { track: 'partner', word: 'Partner track', rows: [] },
    { track: 'NQ', word: 'Not qualified', rows: [row('Tiny Co', 'NQ', { employees: 12, size_band: 'Under 20' }), row('Unknown One', 'NQ', { cannot_place: true, employees: null, size_band: 'unknown' }), row('Unknown Two', 'NQ', { cannot_place: true, employees: null, size_band: 'unknown' })] },
  ],
  summary: { companies: 7, cannot_place: 2, rows: [{ track: 'A', companies: 1, lives: 6200, known: 1 }, { track: 'review', companies: 1, lives: 1200, known: 1 }, { track: 'B', companies: 1, lives: 1200, known: 1 }, { track: 'C', companies: 1, lives: 1200, known: 1 }, { track: 'partner', companies: 0, lives: 0, known: 0 }, { track: 'NQ', companies: 3, lives: 12, known: 1 }] },
  page_views_since: '2026-10-16', tiers_as_of: '2026-12-17T15:00:00Z',
};
const PEOPLE = { company_key: 'cloudco', people: [
  { id: 'h1', first_name: 'Jordan', last_name_initial: 'V', title: 'Chief People Officer', role_class: 'BUYER_HR', first_seen: '2026-12-10', last_seen: '2026-12-16', seen_runs: 3, source: 'apollo' },
  { id: 'h2', first_name: 'Sam', last_name_initial: null, title: 'Global Total Rewards Expert', role_class: 'INFLUENCER_OTHER', first_seen: '2026-12-01', last_seen: '2026-12-01', seen_runs: 1, source: 'typed' },
] };
const group = t => document.querySelector(`[data-track-group="${t}"]`);
const mount = async (props = {}) => {
  goalsApi.visitTracks.mockResolvedValue(DATA);
  goalsApi.visitTrackPeople.mockResolvedValue(PEOPLE);
  render(<VisitorTracks businessId="b1" canEdit narrow={false} {...props} />);
  await waitFor(() => expect(group('A')).not.toBeNull());
};
beforeEach(() => jest.clearAllMocks());

test('the six groups in order with companies and lives; A, Review and B open, C / Partner / NQ closed; one read', async () => {
  await mount();
  expect([...document.querySelectorAll('[data-track-group]')].map(g => [g.dataset.trackGroup, g.dataset.trackCount])).toEqual([['A', '1'], ['review', '1'], ['B', '1'], ['C', '1'], ['partner', '0'], ['NQ', '3']]);
  expect(OPEN_AT_START).toEqual(['A', 'review', 'B']);
  expect(within(group('A')).getByRole('button', { name: /A · Sales-ready 1 company · 6K lives Hide/ })).toHaveAttribute('aria-expanded', 'true');
  expect(within(group('C')).getByRole('button', { name: /C · Watch 1 company · 1K lives Show/ })).toHaveAttribute('aria-expanded', 'false');
  expect(within(group('C')).queryByRole('table')).toBeNull();
  fireEvent.click(within(group('C')).getByRole('button', { name: /C · Watch/ }));
  expect(within(group('C')).getByText('Care Co')).toBeInTheDocument();
  fireEvent.click(within(group('partner')).getByRole('button', { name: /Partner track 0 companies · 0 lives/ }));
  expect(within(group('partner')).getByText('No company on this track.')).toBeInTheDocument();
  expect(goalsApi.visitTracks).toHaveBeenCalledTimes(1);
  expect(goalsApi.visitTrackPeople).not.toHaveBeenCalled();
  expect(screen.getByText(/7 companies with a stored tier, as of Dec 17\. The title decides the track; inside a track the order is score, then employees\. Page views count since Oct 16\./)).toBeInTheDocument();
});

test('cannot place is its own line inside NQ - "2 companies · lives unknown" - shown with NQ closed, and NQ\'s own line counts the placed companies only', async () => {
  await mount();
  const nq = group('NQ');
  expect(within(nq).getByRole('button', { name: /Not qualified 1 company · 12 lives Show/ })).toBeInTheDocument();
  const line = nq.querySelector('[data-track-cannot-place="2"]');
  expect(within(line).getByRole('button', { name: /Cannot place 2 companies · lives unknown Show/ })).toHaveAttribute('aria-expanded', 'false');
  expect(within(line).getByText(/No headcount or no HQ country on file/)).toBeInTheDocument();
  expect(within(nq).queryByText('Unknown One')).toBeNull();
  fireEvent.click(within(line).getByRole('button', { name: /Cannot place/ }));
  expect(within(line).getByText('Unknown One')).toBeInTheDocument();
  expect(within(nq).queryByText('Tiny Co')).toBeNull();
});

test('the eleven columns in R12\'s words; a row prints its values, the titles by role and the outreach line from touches', async () => {
  await mount();
  expect(COLUMNS).toEqual(['Track', 'Company', 'Size band', 'Employees', 'Active weeks', 'Last seen', 'Page views', 'Identified people', 'Buyer / influencer titles', 'Score', 'Outreach']);
  expect(within(group('A')).getAllByRole('columnheader').map(h => h.textContent)).toEqual(COLUMNS);
  const cells = within(group('A').querySelector('[data-track-row="A"]')).getAllByRole('cell').map(c => c.textContent);
  expect(cells).toEqual(['A', 'Cloud Co', '5,000+', '6,200', '3', 'Dec 16', '41', '2', 'Buyer: Chief People Officer · Influencer: Global Total Rewards Expert', '7', '3 · last Dec 12 email · Casey']);
  expect(within(group('review')).getAllByRole('cell')[0]).toHaveTextContent('Review');
  expect(outreachWord({ count: 0 })).toBe('None yet');
  expect(titlesOf(row('x', 'B'))).toEqual([]);
  expect(groupLine({ track: 'B', rows: [row('x', 'B')] }, { rows: [{ track: 'B', known: 0, lives: 0 }] })).toBe('1 company · lives unknown');
  expect(document.body.textContent).not.toMatch(/named people|visits\b/i);
});

test('the drill-in: the score parts and the people history with role classes - names and titles only; the people are read when the row opens', async () => {
  await mount();
  const open = screen.getByRole('button', { name: 'Cloud Co' });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(open);
  const d = await waitFor(() => { const el = document.querySelector('[data-track-detail="cloudco"]'); expect(el).not.toBeNull(); return el; });
  expect(goalsApi.visitTrackPeople).toHaveBeenCalledWith('b1', 'cloudco');
  expect(within(d).getByText('7 of 9 = size 3 + active weeks 2 + identified people 1 + buyer or influencer 1')).toBeInTheDocument();
  expect(within(d).getByText('Buyer seen')).toBeInTheDocument();
  expect(within(d).getByText(/Sales-ready: buyer seen \(Chief People Officer\)/)).toBeInTheDocument();
  await within(d).findByText('Jordan V.');
  expect([...d.querySelectorAll('[data-track-person]')].map(li => [li.dataset.trackPerson, li.textContent])).toEqual([
    ['BUYER_HR', 'Jordan V.Chief People OfficerBuyer · HRseen Dec 10 – Dec 16 · Apollo'], ['INFLUENCER_OTHER', 'SamGlobal Total Rewards ExpertInfluencerseen Dec 1 · typed'],
  ]);
  expect(d.textContent).not.toMatch(/@|\d{3}[-.\s]\d{3}[-.\s]\d{4}/);
  fireEvent.click(open);
  expect(document.querySelector('[data-track-detail]')).toBeNull();
});

test('"+ Seen visitor" is reachable in the drill-in for a Member: a record opens the Modal on its record, a company with none on its visit key; saving reloads the people and says so with an Undo; a Viewer has no button', async () => {
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'Cloud Co' }));
  fireEvent.click(await screen.findByRole('button', { name: '+ Seen visitor' }));
  expect(screen.getByRole('dialog', { name: 'Add a seen visitor · Cloud Co' })).toHaveAttribute('data-row', 'employer:e1');
  fireEvent.click(screen.getByRole('button', { name: 'Save visitor' }));
  await waitFor(() => expect(goalsApi.visitTrackPeople).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('status')).toHaveTextContent('Dana R. recorded as seen.Undo');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Fruit Co' }));
  fireEvent.click(await screen.findByRole('button', { name: '+ Seen visitor' }));
  expect(screen.getByRole('dialog', { name: 'Add a seen visitor · Fruit Co' })).toHaveAttribute('data-row', 'visitor:fruitco');
});

test('a Viewer reads the drill-in with no "+ Seen visitor"; a phone gets the list, no table, every value still on the row', async () => {
  await mount({ canEdit: false, narrow: true });
  expect(screen.queryByRole('table')).toBeNull();
  const li = group('A').querySelector('[data-track-row="A"]');
  expect(li.textContent).toBe('ACloud Coscore 75,000+ staff · 6,200 employees · 3 active weeks · last seen Dec 1641 page views · identified people: 2Buyer: Chief People Officer · Influencer: Global Total Rewards ExpertOutreach: 3 · last Dec 12 email · Casey');
  fireEvent.click(screen.getByRole('button', { name: 'Cloud Co' }));
  await screen.findByText('Jordan V.');
  expect(screen.queryByRole('button', { name: '+ Seen visitor' })).toBeNull();
});

test('a failed read shows the error and nothing else', async () => {
  goalsApi.visitTracks.mockRejectedValue(new Error('Could not read the tracks'));
  render(<VisitorTracks businessId="b1" canEdit narrow={false} />);
  expect(await screen.findByText('Could not read the tracks')).toBeInTheDocument();
  expect(document.querySelector('[data-track-group]')).toBeNull();
  expect(screen.queryByText('Loading tracks…')).toBeNull();
});

test('Stage 3b: the page\'s actions sit at the head of the section, above the first group, and stay while the tracks load or fail', async () => {
  await mount({ actions: <button type="button">Export for Brad (.xlsx)</button> });
  const btn = within(document.querySelector('[data-track-actions]')).getByRole('button', { name: 'Export for Brad (.xlsx)' });
  expect(btn.compareDocumentPosition(group('A')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  cleanup();
  goalsApi.visitTracks.mockRejectedValue(new Error('Could not read the tracks'));
  render(<VisitorTracks businessId="b1" canEdit narrow={false} actions={<button type="button">Export for Brad (.xlsx)</button>} />);
  expect(screen.getByText('Loading tracks…')).toBeInTheDocument();
  expect(await screen.findByText('Could not read the tracks')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export for Brad (.xlsx)' })).toBeInTheDocument();
});

test('Stage 4b: "Apollo: <tier>" only on a row whose Apollo tier differs; the ⓘ carries the read date; the CSV link appears once a read is on file', async () => {
  const data = { ...DATA, apollo: READ, groups: DATA.groups.map(g => (g.track === 'B' ? { ...g, rows: [row('Fruit Co', 'B', { apollo: { tier: 'C', review: false, weeks: 3, identified: 2, agrees: false } })] } : g.track === 'review' ? { ...g, rows: [row('Hotel Group', 'review', { apollo: { tier: 'B', review: true, weeks: 9, identified: 0, agrees: true } })] } : g)) };
  goalsApi.visitTracks.mockResolvedValue(data);
  render(<VisitorTracks businessId="b1" canEdit={false} narrow={false} />);
  await waitFor(() => expect(group('A')).not.toBeNull());
  expect([...document.querySelectorAll('[data-apollo-tier]')].map(p => [p.closest('tr').textContent.includes('Fruit Co'), p.textContent, p.dataset.k2Shape])).toEqual([[true, 'Apollo: C', 'round']]);
  fireEvent.click(screen.getByRole('button', { name: 'About Apollo’s tier' }));
  expect(await screen.findByText('Apollo’s tier is the other job’s grade of the same company; shown where it differs. Read Dec 21.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Tracks vs Apollo (.csv)' })).toHaveAttribute('href', '/api/sales/b1/goals/visits/tracks/apollo-csv');
  expect(screen.queryByRole('button', { name: 'Compare with Apollo' })).toBeNull();
  expect(apolloNote(UNREAD)).toBe('Apollo’s tier is the other job’s grade of the same company; shown where it differs. Not read yet.');
});

test('Stage 4b: "Compare with Apollo" is a Member\'s button that declares its calls; one click = one read, the counts as a status line, then the tracks re-read; no read yet = no CSV link', async () => {
  await mount();
  expect(screen.queryByRole('link', { name: 'Tracks vs Apollo (.csv)' })).toBeNull();
  expect(document.querySelector('[data-apollo-tier]')).toBeNull();
  const btn = screen.getByRole('button', { name: 'Compare with Apollo' });
  expect(btn).toHaveAttribute('title', 'Reads Apollo’s four tier lists: at most 7 Apollo calls, 0 credits, once a day. Nothing is written to Apollo.');
  goalsApi.compareWithApollo.mockResolvedValue({ ran: true, calls: 7, credits: 0, ...READ, counts: { matched: 495, agree: 435, differ: 60 } });
  goalsApi.visitTracks.mockResolvedValue({ ...DATA, apollo: READ });
  fireEvent.click(btn);
  expect(await screen.findByText('Apollo read Dec 21: 495 of our companies are in its tier lists · 435 agree · 60 differ · 7 Apollo calls, 0 credits')).toBeInTheDocument();
  expect(goalsApi.compareWithApollo).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(goalsApi.visitTracks).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole('link', { name: 'Tracks vs Apollo (.csv)' })).toBeInTheDocument();
  expect(compareNotice({ ran: false, reason: 'Apollo’s tiers were already read today' })).toBe('Apollo’s tiers were already read today.');
});

test('rulings 1930 #2: no names = the button is off and says "names not set"; only the owner gets "Apollo names", nothing is pre-filled; Save posts what was typed, says "found n of 9" with each name not found, and the button stays off until 9 of 9', async () => {
  const unset = { ...UNREAD, names_set: false, found: null, ready: false, names: NO_NAMES };
  goalsApi.visitTracks.mockResolvedValue({ ...DATA, apollo: unset });
  render(<VisitorTracks businessId="b1" canEdit narrow={false} />);
  await waitFor(() => expect(group('A')).not.toBeNull());
  const off = screen.getByRole('button', { name: 'Compare with Apollo: names not set' });
  expect(off).toBeDisabled();
  expect(off).toHaveAttribute('title', 'The workspace owner types the names of Apollo’s four tier lists and five fields first. Nothing is spent until then.');
  fireEvent.click(off);
  expect(goalsApi.compareWithApollo).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Apollo names' })).toBeNull();
  cleanup();

  goalsApi.visitTracks.mockResolvedValue({ ...DATA, apollo: { ...unset, can_set_names: true } });
  render(<VisitorTracks businessId="b1" canEdit narrow={false} />);
  await waitFor(() => expect(group('A')).not.toBeNull());
  expect(document.querySelector('[data-apollo-names]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Apollo names' }));
  const boxes = screen.getAllByRole('textbox');
  expect(SLOTS.map(([, , what]) => screen.getByLabelText(what))).toEqual(boxes);
  expect(boxes.map(b => b.value)).toEqual(Array(9).fill(''));
  expect(document.querySelector('[data-apollo-names]').textContent).toContain('2 Apollo calls a save, 0 credits, 3 of today’s saves left.');
  SLOTS.forEach(([g, k, what]) => fireEvent.change(screen.getByLabelText(what), { target: { value: NAMES[g][k] } }));
  const typo = { n: 8, of: 9, missing: ['Tier C list: Apollo has no account list named “Gama accounts”'], fields_readable: true };
  goalsApi.saveApolloNames.mockResolvedValue({ names: NAMES, names_set: true, found: typo, ready: false, calls: 2 });
  goalsApi.visitTracks.mockResolvedValue({ ...DATA, apollo: { ...unset, names_set: true, found: typo, names: NAMES, can_set_names: true, lookups_left_today: 2 } });
  fireEvent.click(screen.getByRole('button', { name: 'Save names' }));
  expect(await screen.findByText('Apollo names saved: found 8 of 9 · 2 Apollo calls, 0 credits. Not found: Tier C list: Apollo has no account list named “Gama accounts”. Compare with Apollo stays off.')).toBeInTheDocument();
  expect(goalsApi.saveApolloNames).toHaveBeenCalledWith('b1', NAMES);
  const still = await screen.findByRole('button', { name: 'Compare with Apollo: found 8 of 9' });
  expect(still).toBeDisabled();
  expect(still).toHaveAttribute('title', 'Apollo’s names are not all found: the workspace owner saves them again under “Apollo names”. Nothing is spent until then.');

  const all = { n: 9, of: 9, missing: [], fields_readable: true };
  goalsApi.saveApolloNames.mockResolvedValue({ names: NAMES, names_set: true, found: all, ready: true, calls: 2 });
  goalsApi.visitTracks.mockResolvedValue({ ...DATA, apollo: { ...UNREAD, can_set_names: true, lookups_left_today: 1 } });
  fireEvent.click(screen.getByRole('button', { name: 'Save names' }));
  expect(await screen.findByText('Apollo names saved: found 9 of 9 · 2 Apollo calls, 0 credits.')).toBeInTheDocument();
  const on = await screen.findByRole('button', { name: 'Compare with Apollo' });
  expect(on).toBeEnabled();
  expect(on).toHaveAttribute('title', 'Reads Apollo’s four tier lists: at most 7 Apollo calls, 0 credits, once a day. Nothing is written to Apollo.');
});

test('rulings 1930: fields not readable = the compare is on with the four lists alone and the ⓘ says so; names typed before the lookup existed read "names not looked up"; a failed save still re-reads', async () => {
  const lists = { n: 4, of: 9, missing: [], fields_readable: false };
  expect(namesNotice({ names_set: true, found: lists, ready: true, calls: 2 })).toBe('Apollo names saved: found 4 of 9 · 2 Apollo calls, 0 credits. Fields not readable — review agreement off: the compare reads the four lists alone.');
  expect(namesNotice({ names_set: false })).toBe('Apollo names saved. Compare with Apollo stays off until all nine are typed.');
  expect(apolloNote({ ...READ, found: lists })).toBe('Apollo’s tier is the other job’s grade of the same company; shown where it differs. Read Dec 21. Fields not readable — review agreement off.');
  expect(apolloNote({ ...READ, found: lists, ready: false })).toBe('Apollo’s tier is the other job’s grade of the same company; shown where it differs. Read Dec 21.');
  goalsApi.visitTracks.mockResolvedValue({ ...DATA, apollo: { ...UNREAD, found: lists } });
  render(<VisitorTracks businessId="b1" canEdit narrow={false} />);
  expect(await screen.findByRole('button', { name: 'Compare with Apollo' })).toBeEnabled();
  cleanup();

  goalsApi.visitTracks.mockClear();
  goalsApi.visitTracks.mockResolvedValue({ ...DATA, apollo: { ...UNREAD, found: null, ready: false, can_set_names: true } });
  render(<VisitorTracks businessId="b1" canEdit narrow={false} />);
  expect(await screen.findByRole('button', { name: 'Compare with Apollo: names not looked up' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Apollo names' }));
  goalsApi.saveApolloNames.mockRejectedValue(new Error('The names were saved, but Apollo’s lists could not be read: apollo GET /labels -> 403'));
  fireEvent.click(screen.getByRole('button', { name: 'Save names' }));
  expect(await screen.findByText('The names were saved, but Apollo’s lists could not be read: apollo GET /labels -> 403')).toBeInTheDocument();
  await waitFor(() => expect(goalsApi.visitTracks).toHaveBeenCalledTimes(2));
});
