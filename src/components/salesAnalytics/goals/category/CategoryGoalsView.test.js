import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CategoryGoalsView, { cellWord } from './CategoryGoalsView';
import { goalsApi } from '../goalsApi';
import { ToastHost } from '../../../../ui/overlay/Toast';

jest.mock('../goalsApi', () => ({ OPEN_PIPELINE_RECORD: 'prospector:open-pipeline-record', goalsApi: { categoryScorecard: jest.fn(), writeCategoryActuals: jest.fn(), categoryExportUrl: (id, w) => `/api/sales/${id}/goals/category-scorecard/export?window=${w}` } }));
jest.mock('../../PeopleCompanyPanel', () => ({ __esModule: true, default: ({ person, onOpenFull }) => <div role="dialog" aria-label={person.company} data-window={`${person.link.type}-${person.link.id}`}><button type="button" onClick={onOpenFull}>Open full ▸</button></div> }));

// category-scorecard-v1 Stage 3 + 4c - Home › Goals over an invented GET goals/category-scorecard: channel rows, each
// opening to its verticals, each vertical to its companies. 0 network.
const MEASURES = [['started', 'In sequence'], ['contacted', 'Contacted'], ['replied', 'Replied'], ['first_meeting', 'First meeting'], ['signed', 'Signed'], ['lives', 'Lives']].map(([key, label]) => ({ key, label, definition: `${label} defined.` }));
const cell = (actual, target, colour, extra = {}) => ({ actual, target, to_date: { actual: actual * 3, target: target == null ? null : target * 3 }, colour, pct: null, text: colour === 'grey' ? 'no target' : null, ...extra });
const cells = over => ({ ...Object.fromEntries(MEASURES.map(m => [m.key, cell(0, null, 'grey')])), ...over });
const sub = (over = {}) => Object.fromEntries(MEASURES.map(m => [m.key, { actual: over[m.key] || 0, to_date: { actual: (over[m.key] || 0) * 3 } }]));
const co = (n, name, stage_word, extra = {}) => ({ key: `employer:${n}`, type: 'employer', id: String(n), name, stage: 'replied', stage_word, stage_day: '2027-02-03', last_touch: '2027-02-05', owner_user_id: null, tier: null, ...extra });
const body = (over = {}) => ({
  today: '2027-02-10', window: 'week', week_start: '2027-02-08', start: '2027-01-04', start_from: 'plan', started: true,
  last_synced: '2027-02-08T14:30:00Z', list_read: { at: '2027-02-08T14:00:00Z', line: 'Read Feb 8, 2027 · 3 lists · 40 matched · 2 written' }, last_write: { at: '2027-02-08T14:30:00Z', week_start: '2027-02-01' },
  measures: MEASURES, gaps: { sequenced_not_in_prospector: 170, approached_with_no_record: 99, live_partner_with_no_date: 0 }, settings: { green_pct: 90, amber_pct: 60 },
  summary: { green: 0, with_target: 1, channels: 4 },
  channels: [
    { channel_key: 'ch_direct_500', label: 'Direct 500+', kind: 'employer', band: '500+', default_band: false, lives_basis: null, colour: 'amber', state: null, companies: 28, cells: cells({ replied: cell(2, 4, 'amber'), signed: cell(1, 1, 'green') }), verticals: [
      { vertical_key: 'healthcare', label: 'Healthcare', short_code: 'HLT', no_list: false, cells: sub({ replied: 2, signed: 1 }), companies: [co(1, 'Alpha Health', 'Signed', { owner_user_id: 'u1', tier: 'A' }), ...Array.from({ length: 27 }, (_, i) => co(i + 2, `Co ${i + 2}`, 'Replied'))] },
      { vertical_key: 'retail', label: 'Retail', short_code: 'RET', no_list: true, cells: sub(), companies: [] },
    ] },
    { channel_key: 'ch_brokers', label: 'Brokers', kind: 'partner', band: null, default_band: false, lives_basis: 'the funnel model', colour: 'grey', state: 'no target', companies: 0, cells: cells({ lives: cell(400, null, 'grey', { modelled: true }) }), verticals: [{ vertical_key: 'brokers_consultants', label: 'Brokers & consultants', short_code: 'BRK', no_list: true, cells: sub(), companies: [] }] },
    { channel_key: 'ch_marketplaces', label: 'Marketplaces', kind: 'partner', band: null, default_band: false, lives_basis: null, colour: 'grey', state: 'no verticals mapped', companies: 0, cells: cells(), verticals: [] },
    { channel_key: 'uncategorised', label: 'Uncategorised', kind: null, band: null, default_band: false, lives_basis: null, colour: 'grey', state: null, companies: 5, cells: cells({ contacted: cell(5, null, 'grey') }), verticals: [{ vertical_key: 'none', label: 'No vertical', short_code: null, no_list: false, cells: sub({ contacted: 5 }), companies: [co(90, 'Loose Co', 'Contacted')] }], by_kind: { employer: 4, partner: 1, other: 0 } },
  ],
  ...over,
});
const lookup = id => ({ color: '#6F8CF0', first: id === 'u1' ? 'Jack' : 'Unassigned' });
const mount = (props = {}) => { const onNav = jest.fn(); render(<><CategoryGoalsView businessId="b1" canEdit isOwner lookup={lookup} members={[]} meId="u1" onNav={onNav} {...props} /><ToastHost /></>); return { onNav }; };
beforeEach(() => { goalsApi.categoryScorecard.mockImplementation(async (_b, window) => body({ window })); });
afterEach(() => jest.clearAllMocks());
const row = key => document.querySelector(`[data-category="${key}"]`);

test('the page: header with since and last synced, six heads each with its definition behind the info mark, a row per channel with one colour word per targeted cell and ONE grey state pill', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Goals' });
  expect(document.querySelector('[data-goals-since]')).toHaveTextContent('since Jan 4');
  expect(document.querySelector('[data-goals-synced="yes"]')).toHaveTextContent(/^Last synced /);
  expect(screen.getByRole('table', { name: 'Goals by channel, week' })).toBeInTheDocument();
  expect([...document.querySelectorAll('[data-head]')].map(h => h.textContent.replace(/i$/, ''))).toEqual(['In sequence', 'Contacted', 'Replied', 'First meeting', 'Signed', 'Lives']);
  expect(screen.queryByText('Replied defined.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'About Replied' }));
  expect(await screen.findByText('Replied defined.')).toBeInTheDocument();
  expect([...document.querySelectorAll('[data-category]')].map(r => r.dataset.category)).toEqual(['ch_direct_500', 'ch_brokers', 'ch_marketplaces', 'uncategorised']);
  const replied = row('ch_direct_500').querySelector('[data-cell="replied"]');
  expect(replied).toHaveAttribute('aria-label', 'Replied: 2 of 4, to date 6 of 12, gap');
  expect(replied.textContent).toBe('2/46/12gap');
  expect(row('ch_direct_500').querySelector('[data-cell="started"]').textContent).toBe('00no target');
  expect(row('ch_direct_500').querySelector('[data-band]')).toHaveTextContent('500+');
  expect([...document.querySelectorAll('[data-state]')].map(p => [p.closest('[data-category]').dataset.category, p.textContent, p.className])).toEqual([['ch_brokers', 'no target', 'k2-pill'], ['ch_marketplaces', 'no verticals mapped', 'k2-pill']]);
  expect(row('ch_brokers').querySelector('[data-cell="started"]').textContent).toBe('00');
  expect(row('ch_brokers').querySelector('[data-modelled]')).toHaveAttribute('title', expect.stringContaining('the funnel model'));
  expect(row('uncategorised').querySelector('[data-state]')).toBeNull();
  expect(document.querySelector('[data-goals-empty]')).toBeNull();
  expect([cellWord({ colour: 'green' }, true), cellWord({ colour: 'red' }, true), cellWord({ colour: 'grey' }, true), cellWord({ colour: 'grey' }, false)]).toEqual(['on target', 'miss', 'no target', null]);
});

test('a channel opens in place to its verticals (the six sub-totals, a no list pill), a vertical to its companies: stage and date, owner dot, tier pill, last touch; 25 lines then Show all; a line opens the quick window', async () => {
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Goals' });
  expect(document.querySelector('[data-verticals]')).toBeNull();
  fireEvent.click(within(row('ch_direct_500')).getByRole('button', { name: 'Direct 500+', expanded: false }));
  const verticals = document.querySelector('[data-verticals="ch_direct_500"]');
  expect([...verticals.querySelectorAll('[data-vertical]')].map(v => v.dataset.vertical)).toEqual(['healthcare', 'retail']);
  const health = verticals.querySelector('[data-vertical="healthcare"]');
  expect(health.querySelector('[data-cell="replied"]')).toHaveAttribute('aria-label', 'Replied: 2, to date 6');
  expect(health.querySelector('[data-no-list]')).toBeNull();
  expect(verticals.querySelector('[data-vertical="retail"] [data-no-list]')).toHaveTextContent('no list');
  expect(document.querySelector('[data-drawer]')).toBeNull();
  fireEvent.click(within(health).getByRole('button', { name: 'Healthcare', expanded: false }));
  const drawer = document.querySelector('[data-drawer="healthcare"]');
  expect(drawer.querySelectorAll('[data-line]')).toHaveLength(25);
  const first = drawer.querySelector('[data-line="employer:1"]');
  expect(first).toHaveTextContent('Alpha Health');
  expect(first).toHaveTextContent('Signed · Feb 3');
  expect(first.querySelector('[data-member-dot]').dataset.k2Shape).toBe('round');
  expect(first.querySelector('[data-tier="A"]')).toBeTruthy();
  expect(drawer.querySelector('[data-line="employer:2"] [data-line-owner="none"]')).toHaveTextContent('no owner');
  fireEvent.click(drawer.querySelector('[data-show-all]'));
  expect(drawer.querySelectorAll('[data-line]')).toHaveLength(28);
  fireEvent.click(first);
  expect(screen.getByRole('dialog', { name: 'Alpha Health' })).toHaveAttribute('data-window', 'employer-1');
  fireEvent.click(within(verticals.querySelector('[data-vertical="retail"]')).getByRole('button', { name: 'Retail', expanded: false }));
  expect(document.querySelector('[data-drawer]')).toBeNull();
  expect(screen.getByText('No company has reached a stage here yet.')).toBeInTheDocument();
  fireEvent.click(within(row('ch_marketplaces')).getByRole('button', { name: 'Marketplaces', expanded: false }));
  expect(document.querySelector('[data-verticals]')).toBeNull();
  expect(screen.getByText('No vertical points at this channel yet.')).toBeInTheDocument();
  fireEvent.click(within(row('uncategorised')).getByRole('button', { name: 'Uncategorised', expanded: false }));
  expect([...document.querySelectorAll('[data-verticals="uncategorised"] [data-vertical]')].map(v => v.textContent.slice(1, 12))).toEqual(['No vertical']);
});

test('the window switch is one reader; the footer: Write now asks before replacing, Import goes to Settings › Plan, Export follows the window; never synced reads grey', async () => {
  goalsApi.writeCategoryActuals.mockRejectedValueOnce(Object.assign(new Error('Replace the week of 2027-02-01? Typed values are kept.'), { status: 409 })).mockResolvedValue({ week_start: '2027-02-01', written: 102, kept_typed: 0 });
  const { onNav } = mount();
  await screen.findByRole('heading', { level: 1, name: 'Goals' });
  expect(document.querySelector('[data-export]')).toHaveAttribute('href', '/api/sales/b1/goals/category-scorecard/export?window=ytd');
  fireEvent.click(screen.getByRole('button', { name: '12 months' }));
  await waitFor(() => expect(goalsApi.categoryScorecard).toHaveBeenLastCalledWith('b1', '12m'));
  await waitFor(() => expect(document.querySelector('[data-export]')).toHaveAttribute('href', '/api/sales/b1/goals/category-scorecard/export?window=12m'));
  expect(document.querySelector('[data-to-date]')).toBeNull();
  fireEvent.click(document.querySelector('[data-write-now]'));
  fireEvent.click(within(await waitFor(() => { const el = document.querySelector('[data-write-confirm]'); expect(el).toBeTruthy(); return el; })).getByRole('button', { name: /Replace/ }));
  await waitFor(() => expect(goalsApi.writeCategoryActuals).toHaveBeenLastCalledWith('b1', { confirm: true }));
  expect(await screen.findByText('Actuals written for the week of Feb 1: 102 rows.')).toBeInTheDocument();
  fireEvent.click(document.querySelector('[data-import-targets]'));
  expect(onNav).toHaveBeenCalledWith('settings', 'plan');
});

test('a viewer has no Write now and no Import; a workspace never synced says so, and one with no start date too', async () => {
  goalsApi.categoryScorecard.mockResolvedValue(body({ list_read: null, last_synced: '2027-02-08T14:30:00Z', start: null, start_from: null, channels: [body().channels[3]] }));
  mount({ canEdit: false, isOwner: false });
  await screen.findByRole('heading', { level: 1, name: 'Goals' });
  expect(document.querySelector('[data-goals-synced="no"]')).toHaveTextContent('not yet synced');
  expect(document.querySelector('[data-goals-since="none"]')).toHaveTextContent('no start date');
  expect(document.querySelector('[data-write-now]')).toBeNull();
  expect(document.querySelector('[data-import-targets]')).toBeNull();
  expect(document.querySelector('[data-export]')).toBeTruthy();
  expect(document.querySelector('[data-goals-empty]')).toHaveTextContent(/^No channel yet\.$/);
});

test('goals-loop-v1 M2: the total line counts each company once; its info mark appears only when a company sits in two channels, and says how many', async () => {
  const total = (in_two, note) => ({ cells: sub({ replied: 2, signed: 3 }), companies: 33, in_two, note });
  goalsApi.categoryScorecard.mockImplementation(async (_b, window) => body({ window, total: total(1, '1 company counted in two channels') }));
  const first = render(<CategoryGoalsView businessId="b1" lookup={lookup} members={[]} meId="u1" onNav={jest.fn()} />);
  const line = await waitFor(() => { const el = document.querySelector('[data-goals-total]'); expect(el).toBeTruthy(); return el; });
  expect([line.dataset.inTwo, within(line).getByRole('rowheader').textContent.trim().startsWith('All companies')]).toEqual(['1', true]);
  expect(line.querySelector('[data-cell="replied"]').getAttribute('aria-label')).toBe('Replied: 2, to date 6');
  fireEvent.click(within(line).getByRole('button', { name: 'About the total' }));
  expect(await screen.findByText('1 company counted in two channels')).toBeTruthy();
  first.unmount();
  goalsApi.categoryScorecard.mockImplementation(async (_b, window) => body({ window, total: total(0, null) }));
  render(<CategoryGoalsView businessId="b1" lookup={lookup} members={[]} meId="u1" onNav={jest.fn()} />);
  const plain = await waitFor(() => { const el = document.querySelector('[data-goals-total]'); expect(el).toBeTruthy(); return el; });
  expect(within(plain).queryByRole('button', { name: 'About the total' })).toBeNull();
});
