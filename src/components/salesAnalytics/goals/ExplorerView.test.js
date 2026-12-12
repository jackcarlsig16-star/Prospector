import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import ExplorerView, { Chart } from './ExplorerView';
import { goalsApi } from './goalsApi';
import { exportWidgetCsv } from '../exportCsv';
import { niceMax, scales, csvOf, cleanState, readPrefs, savedState, viewPatch, geometry, bucketAt, labelEvery } from './explorerModel';

jest.mock('./goalsApi', () => ({ goalsApi: { explorer: jest.fn(), explorerViews: jest.fn(), saveExplorerView: jest.fn(), deleteExplorerView: jest.fn() } }));
jest.mock('../exportCsv', () => ({ exportWidgetCsv: jest.fn() }));
jest.mock('../../../utils/useMediaQuery', () => () => false);

// dashboard-v3 Stage 3 + explorer-card-rev-v1 - the Explorer over an invented read: Who Team · Members (Team opens),
// measure tags re-read, Table = the read's digits, hover + pin, View ▾ holds the rest (a breakdown is a table), Members
// = one measure, Alone panels or Over the team, a member's colour only ever a dot; saved views; the pure model pieces.
const series = (layer, kind, values, over = {}) => ({ layer, split_key: 'team', label: over.label || layer, color: over.color || '#8FA8FF', kind, values, ...over });
const DATA = {
  from: '2026-10-19', to: '2026-11-05', by: 'week', split: 'team', today: '2026-11-05', layers: ['sent', 'human_open_rate', 'reply_rate', 'visitors'],
  labels: [{ key: '2026-10-19', label: 'Oct 19', current: false }, { key: '2026-10-26', label: 'Oct 26', current: false }, { key: '2026-11-02', label: 'Nov 2', current: true }],
  series: [
    series('sent', 'count', [494, 292, 229], { label: 'Sent' }),
    series('human_open_rate', 'rate', [0.021, 0.066, 0.027], { label: 'Human opens %', color: '#AFC0FF' }),
    series('reply_rate', 'rate', [0, 0, 0], { label: 'Replies %', color: '#B39DDB' }),
    series('visitors', 'count', [88, 202, 113], { label: 'Visiting companies', color: '#FF9F57' }),
  ],
  notes: { visitors: 'from Oct 20' }, band: { good: 0.02, concerning: 0.05 }, cached_at: null,
};
const JACK = '#6F8CF0', CYRUS = '#C97626', SEIF = '#4FB0C6';
const MEMBERS = [{ key: 'u-jack', label: 'Jack', color: JACK, has_mailbox: true }, { key: 'u-cyrus', label: 'Cyrus', color: CYRUS, has_mailbox: true }, { key: 'u-seif', label: 'Seif', color: SEIF, has_mailbox: false }];
const ms = (layer, kind, key, label, values, over = {}) => ({ layer, split_key: key, label, kind, values, ...over });
const personOf = (layer, viewer = 'u-cyrus') => ({ ...DATA, split: 'person', layers: [layer], members: MEMBERS, viewer, series: layer === 'sent' ? [
  ms('sent', 'count', 'team', 'Sent', [494, 292, 229], { total: 1015 }),
  ms('sent', 'count', 'u-jack', 'Jack · Sent', [245, 46, 77], { total: 368, share: 368 / 1015 }),
  ms('sent', 'count', 'u-cyrus', 'Cyrus · Sent', [229, 240, 150], { total: 619, share: 619 / 1015 }),
  ms('sent', 'count', 'unassigned', 'Unassigned · Sent', [20, 6, 2], { total: 28, share: 28 / 1015 }),
] : [
  ms('reply_rate', 'rate', 'team', 'Replies %', [0.01, 0.02, 0.03]),
  ms('reply_rate', 'rate', 'u-jack', 'Jack · Replies %', [0.02, 0.01, 0.045]),
  ms('reply_rate', 'rate', 'u-cyrus', 'Cyrus · Replies %', [0.005, 0.03, null]),
] });
beforeEach(() => {
  localStorage.clear();
  goalsApi.explorer.mockImplementation((b, p) => Promise.resolve(p.split === 'person' ? { ...personOf(p.layers), by: p.by } : { ...DATA, layers: p.layers.split(','), by: p.by, split: p.split }));
  goalsApi.explorerViews.mockResolvedValue([]);
  goalsApi.saveExplorerView.mockImplementation((b, body) => Promise.resolve({ view: { id: 'v1', kind: 'explorer', name: body.name, state: body.state }, views: [{ id: 'v1', kind: 'explorer', name: body.name, state: body.state }] }));
  goalsApi.deleteExplorerView.mockResolvedValue([]);
});
afterEach(() => jest.clearAllMocks());

test('model: nice axis maxima, scales per kind, geometry + bucket hit test, day labels, prefs round-trip, the CSV', () => {
  expect([niceMax(0), niceMax(3), niceMax(229), niceMax(494), niceMax(523), niceMax(0.027), niceMax(0.066), niceMax(0.09)]).toEqual([1, 3, 250, 500, 600, 0.03, 0.08, 0.1]);
  expect(scales(DATA.series)).toEqual({ hasCounts: true, hasRates: true, maxCount: 500, maxRate: 0.08 });
  expect(scales([DATA.series[0]])).toMatchObject({ hasRates: false, maxRate: 1 });
  const g = geometry(3, 300);
  expect(g.slot).toBe((1340 - 44 - 48) / 3);
  expect([bucketAt(10, g, 3), bucketAt(44 + g.slot * 1.5, g, 3), bucketAt(1300, g, 3)]).toEqual([null, 1, null]);
  expect([labelEvery(9), labelEvery(60)]).toEqual([1, 7]);
  expect(cleanState({ layers: ['visitors', 'nope'], show: 'table', by: 'day', split: 'cohort', height: 'tall' })).toEqual({ layers: ['visitors'], show: 'table', by: 'day', split: 'cohort', height: 'tall', measure: 'sent', mode: 'alone' });
  expect(readPrefs('home').layers).toEqual(['sent', 'human_open_rate', 'visitors', 'reply_rate']);
  localStorage.setItem('prospector_explorer_home', JSON.stringify({ layers: ['sent'], show: 'table', by: 'day', split: 'person', height: 'tall', mode: 'over', measure: 'meetings' }));
  expect(readPrefs('home')).toEqual({ layers: ['sent'], show: 'table', by: 'day', split: 'team', height: 'tall', mode: 'over', measure: 'meetings' });
  localStorage.setItem('prospector_explorer_home', '{bad json');
  expect(readPrefs('home').show).toBe('lines');
  const csv = csvOf(DATA);
  expect(csv.columns.map(c => c.label)).toEqual(['Week of', 'Sent', 'Human opens %', 'Replies %', 'Visiting companies']);
  expect(csv.rows[2]).toEqual({ bucket: '2026-11-02', s0: 229, s1: '2.70', s2: '0.00', s3: 113 });
});

test('chart: counts as columns on the left axis, rates as lines on the right with an end label, this week shaded; Columns mode draws everything as columns; the band only with a delivery layer', () => {
  const { container, rerender } = render(<Chart data={DATA} show="lines" height="standard" hover={null} pinned={null} onHover={() => {}} onPin={() => {}} />);
  expect(container.querySelectorAll('[data-col="sent"]')).toHaveLength(3);
  expect(container.querySelectorAll('[data-col="visitors"]')).toHaveLength(3);
  expect(container.querySelectorAll('[data-line]')).toHaveLength(2);
  expect(container.querySelector('[data-end-label="human_open_rate"]')).toHaveTextContent('2.7%');
  expect(container.querySelectorAll('[data-shade="current"]')).toHaveLength(1);
  expect(container.querySelector('[data-band]')).toBeNull();
  expect(container.querySelector('svg')).toHaveAttribute('aria-label', 'Explorer: Sent, Human opens %, Replies %, Visiting companies by week');
  rerender(<Chart data={DATA} show="columns" height="compact" hover={1} pinned={null} onHover={() => {}} onPin={() => {}} />);
  expect(container.querySelectorAll('[data-line]')).toHaveLength(0);
  expect(container.querySelectorAll('[data-col="human_open_rate"]')).toHaveLength(3);
  expect(container.querySelectorAll('[data-shade="active"]')).toHaveLength(1);
  expect(container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 1340 220');
  const band = { ...DATA, series: [...DATA.series, series('hard_bounce_rate', 'rate', [0.036, 0.017, 0.004], { color: '#FF7878' })] };
  rerender(<Chart data={band} show="lines" height="standard" hover={null} pinned={2} onHover={() => {}} onPin={() => {}} />);
  expect(container.querySelector('[data-band="good"]')).toBeInTheDocument();
  expect(container.querySelector('[data-band="concerning"]')).toBeInTheDocument();
  expect(container.querySelector('[data-pin-line]')).toBeInTheDocument();
});

const openView = () => { fireEvent.click(screen.getByRole('button', { name: 'View ▾' })); return screen.getByRole('dialog', { name: 'View' }); };
const who = name => fireEvent.click(within(screen.getByRole('group', { name: 'Who' })).getByRole('button', { name }));
const chip = key => document.querySelector(`[data-member-chip="${key}"]`);
const pressed = () => [...document.querySelectorAll('[data-member-chip]')].filter(c => c.getAttribute('aria-pressed') === 'true').map(c => c.dataset.memberChip);
// Every element drawn in a member's colour, by how it wears it (the dot is the only one allowed).
const wearing = color => [...document.querySelectorAll('[data-explorer] *')].filter(el => [el.getAttribute('stroke'), el.getAttribute('fill'), el.style?.background, el.style?.color, el.style?.borderColor].some(v => v && v.toLowerCase().replace(/\s/g, '') === color.toLowerCase())
  || [el.style?.background, el.style?.color].some(v => v && v.replace(/\s/g, '') === `rgb(${color.slice(1).match(/../g).map(h => parseInt(h, 16)).join(',')})`));

test('Team opens (Who is first, two control rows): the nine measure tags, a tag re-reads, Table = the read\'s digits, hover card + pin; View ▾ holds Show · By · Height · the breakdowns · Save this view… · Download', async () => {
  window.html2canvas = jest.fn(async () => ({ toDataURL: () => 'data:image/png;base64,' }));
  render(<ExplorerView businessId="b1" canEdit context="home" />);
  await screen.findByRole('img', { name: /^Explorer:/ });
  expect(goalsApi.explorer).toHaveBeenCalledWith('b1', { layers: 'sent,human_open_rate,visitors,reply_rate', by: 'week', split: 'team' });
  expect(within(screen.getByRole('group', { name: 'Who' })).getByRole('button', { name: 'Team' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.querySelector('[data-explorer]')).toHaveAttribute('data-explorer-who', 'team');
  expect(document.querySelector('[data-explorer-controls]').firstElementChild).toHaveTextContent('Who');
  expect(document.querySelectorAll('[data-explorer] .ex-ctl')).toHaveLength(2);
  expect(document.querySelector('[data-explorer-scope]')).toHaveTextContent('8 weeks + this week · Team');
  expect(screen.queryByRole('group', { name: 'Split' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
  const tags = screen.getByRole('group', { name: 'Measures' });
  expect(within(tags).getAllByRole('button')).toHaveLength(9);
  expect(within(tags).getByRole('button', { name: /Visiting companies/ })).toHaveAttribute('aria-pressed', 'true');
  expect(within(tags).getByRole('button', { name: /Visiting companies/ })).toHaveTextContent('from Oct 20');
  expect(tags.textContent).not.toMatch(/Visitors|Visits/);
  fireEvent.click(within(tags).getByRole('button', { name: /Meetings/ }));
  await waitFor(() => expect(goalsApi.explorer).toHaveBeenLastCalledWith('b1', { layers: 'sent,human_open_rate,visitors,reply_rate,meetings', by: 'week', split: 'team' }));
  expect(JSON.parse(localStorage.getItem('prospector_explorer_home')).layers).toContain('meetings');
  let menu = openView();
  expect(['Show', 'By', 'Chart height', 'Break down the team by'].map(n => within(menu).getByRole('group', { name: n })).length).toBe(4);
  expect(within(within(menu).getByRole('group', { name: 'Break down the team by' })).getAllByRole('button').map(b => b.textContent)).toEqual(['Mailboxtable ▸', 'Sequencetable ▸', 'Cohorttable ▸']);
  fireEvent.click(within(within(menu).getByRole('group', { name: 'Show' })).getByRole('button', { name: 'Table' }));
  const table = await screen.findByRole('table');
  expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Week of', 'Sent', 'Human opens %', 'Replies %', 'Visiting companies']);
  expect(table.querySelector('[data-cell="sent:team:2026-11-02"]')).toHaveTextContent('229');
  expect(table.querySelector('[data-cell="human_open_rate:team:2026-10-26"]')).toHaveTextContent('6.6%');
  expect(table.querySelector('tr[data-current]')).toHaveTextContent('Nov 2 · this week');
  fireEvent.click(within(within(menu).getByRole('group', { name: 'Show' })).getByRole('button', { name: 'Lines' }));
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'View' })).toBeNull();
  const svg = await screen.findByRole('img', { name: /^Explorer:/ });
  svg.getBoundingClientRect = () => ({ left: 0, width: 1340, top: 0, height: 300 });
  fireEvent.mouseMove(svg, { clientX: 44 + ((1340 - 92) / 3) * 1.5 });
  const card = await waitFor(() => { const el = document.querySelector('[data-hover-card]'); if (!el) throw new Error('no card'); return el; });
  expect(card).toHaveTextContent('Week of Oct 26');
  expect(card).toHaveTextContent('Sent292');
  fireEvent.click(svg, { clientX: 44 + ((1340 - 92) / 3) * 1.5 });
  expect(document.querySelector('[data-hover-card]')).toHaveAttribute('data-hover-card', 'pinned');
  fireEvent.click(svg, { clientX: 44 + ((1340 - 92) / 3) * 1.5 });
  // Save this view… posts the state; Download = the CSV through the shared exporter + the PNG.
  menu = openView();
  fireEvent.click(within(menu).getByRole('button', { name: 'Save this view…' }));
  fireEvent.change(within(menu).getByRole('textbox', { name: 'View name' }), { target: { value: 'Bounces' } });
  await act(async () => { fireEvent.submit(document.querySelector('[data-save-form]')); });
  expect(goalsApi.saveExplorerView).toHaveBeenCalledWith('b1', { name: 'Bounces', state: { layers: ['sent', 'human_open_rate', 'visitors', 'reply_rate', 'meetings'], show: 'lines', by: 'week', split: 'team', height: 'standard' } });
  menu = openView();
  expect(within(menu).getByRole('button', { name: /Saved views/ })).toHaveTextContent('1');
  expect(within(menu).queryByRole('button', { name: 'Share' })).toBeNull();
  await act(async () => { fireEvent.click(within(menu).getByRole('button', { name: 'Download' })); });
  await waitFor(() => expect(exportWidgetCsv).toHaveBeenCalledWith('explorer', expect.any(Array), expect.any(Array)));
  await waitFor(() => expect(window.html2canvas).toHaveBeenCalled());
});

test('View ▾ › Break down the team by Mailbox = Team + a table, never lines; Who › Team or Back to the chart returns', async () => {
  render(<ExplorerView businessId="b1" canEdit context="home" />);
  await screen.findByRole('img', { name: /^Explorer:/ });
  fireEvent.click(within(openView()).getByRole('button', { name: /Mailbox/ }));
  await waitFor(() => expect(goalsApi.explorer).toHaveBeenLastCalledWith('b1', expect.objectContaining({ split: 'mailbox' })));
  await waitFor(() => expect(document.querySelector('[data-explorer-table="mailbox"]')).toBeInTheDocument());
  expect(document.querySelector('[data-explorer] svg')).toBeNull();
  expect(within(screen.getByRole('group', { name: 'Who' })).getByRole('button', { name: 'Team' })).toHaveAttribute('aria-pressed', 'true');
  expect(document.querySelector('[data-explorer-scope]')).toHaveTextContent('Team by mailbox');
  fireEvent.click(screen.getByRole('button', { name: 'Back to the chart' }));
  await screen.findByRole('img', { name: /^Explorer:/ });
  expect(document.querySelector('[data-explorer-state]')).toHaveAttribute('data-explorer-state', 'lines|week|team|standard');
});

test('Members › Alone: one measure, one panel per member (Unassigned none), the team dashed behind, heads carry count + share, a member with nothing keeps a flat panel; a chip solos; no line wears a member colour', async () => {
  render(<ExplorerView businessId="b1" canEdit={false} context="home" />);
  await screen.findByRole('img', { name: /^Explorer:/ });
  who('Members');
  await waitFor(() => expect(goalsApi.explorer).toHaveBeenLastCalledWith('b1', { layers: 'sent', by: 'week', split: 'person' }));
  await waitFor(() => expect(document.querySelectorAll('[data-member-panel]')).toHaveLength(3));
  expect(document.querySelector('[data-explorer]')).toHaveAttribute('data-explorer-who', 'members|alone');
  expect(screen.queryByRole('group', { name: 'Measures' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Measure: Sent' })).toHaveTextContent('Sent ▾');
  expect(document.querySelector('[data-member-panel="unassigned"]')).toBeNull();
  expect(chip('unassigned')).toBeNull();
  expect(pressed()).toEqual(['u-jack', 'u-cyrus', 'u-seif']);
  expect(chip('u-cyrus')).toHaveTextContent('Cyrus · you');
  expect(chip('u-jack')).toHaveTextContent(/^Jack$/);
  const head = k => document.querySelector(`[data-member-panel="${k}"] [data-member-head]`).textContent;
  expect([head('u-jack'), head('u-cyrus'), head('u-seif')]).toEqual(['368 sent · 36 % of the team', 'you · 619 sent · 61 % of the team', 'no sends in these 3 weeks']);
  const panel = document.querySelector('[data-member-panel="u-seif"]');
  expect(panel.querySelector('[data-line="team"] path')).toHaveAttribute('stroke-dasharray', '5 5');
  expect(panel.querySelector('[data-line="picked"] path')).toHaveAttribute('stroke', '#E9ECF0');
  expect(new Set(panel.querySelector('[data-line="picked"] path').getAttribute('d').match(/ [\d.]+ /g)).size).toBe(1);
  expect(document.querySelectorAll('[data-line="picked"]')).toHaveLength(3);
  expect(document.querySelector('[data-members-foot]')).toHaveTextContent('Unassigned mailboxes: 28 sent, listed in the table, no panel.');
  expect(document.querySelector('[data-explorer-legend]')).toBeNull();
  for (const c of [JACK, CYRUS, SEIF]) { const els = wearing(c); expect(els.length).toBeGreaterThan(0); expect(els.every(el => el.hasAttribute('data-member-dot'))).toBe(true); }
  fireEvent.click(chip('u-jack'));
  expect(pressed()).toEqual(['u-jack']);
  expect([...document.querySelectorAll('[data-member-panel]')].map(p => p.dataset.memberPanel)).toEqual(['u-jack']);
  expect(document.querySelector('[data-member-panel] svg')).toHaveAttribute('viewBox', '0 0 1140 300');
  fireEvent.click(chip('u-jack'));
  expect(document.querySelectorAll('[data-member-panel]')).toHaveLength(3);
});

test('Members › Over the team: exactly one chip on, it opens on the viewer, the picked line is the text ink with points, the others grey without, the team dashed, each line ends in a dot + name; hover lists Team · picked · others · Unassigned; Table = Week of · Team · members · Unassigned', async () => {
  render(<ExplorerView businessId="b1" canEdit context="home" />);
  await screen.findByRole('img', { name: /^Explorer:/ });
  who('Members');
  await waitFor(() => expect(document.querySelectorAll('[data-member-panel]')).toHaveLength(3));
  fireEvent.click(within(screen.getByRole('group', { name: 'Members position' })).getByRole('button', { name: 'Over the team' }));
  expect(document.querySelector('[data-explorer]')).toHaveAttribute('data-explorer-who', 'members|over');
  expect(pressed()).toEqual(['u-cyrus']);
  const svg = document.querySelector('[data-explorer-chart="members"]');
  expect(document.querySelectorAll('[data-explorer-chart="members"]')).toHaveLength(1);
  const line = sel => svg.querySelector(`${sel} path`);
  expect([line('[data-line="team"]').getAttribute('stroke-dasharray'), line('[data-line="team"]').getAttribute('stroke')]).toEqual(['5 5', '#A8B2C0']);
  expect([line('[data-line="picked"]').getAttribute('stroke'), line('[data-line="picked"]').getAttribute('stroke-width')]).toEqual(['#E9ECF0', '2.5']);
  expect(svg.querySelector('[data-line="picked"]')).toHaveAttribute('data-member', 'u-cyrus');
  expect(svg.querySelectorAll('[data-line="picked"] circle')).toHaveLength(3);
  expect(svg.querySelectorAll('[data-line="other"]')).toHaveLength(2);
  expect(svg.querySelectorAll('[data-line="other"] circle')).toHaveLength(0);
  expect([...svg.querySelectorAll('[data-line="other"] path')].map(p => [p.getAttribute('stroke'), p.getAttribute('stroke-width')])).toEqual([['#6B7480', '1.5'], ['#6B7480', '1.5']]);
  expect([...svg.querySelectorAll('[data-end-label]')].map(g => g.textContent).sort()).toEqual(['Cyrus 150', 'Jack 77', 'Seif 0', 'Team 229']);
  expect(svg.querySelector('[data-end-label="u-cyrus"] text')).toHaveAttribute('font-weight', '600');
  expect(svg.querySelector('[data-end-label="u-cyrus"] circle')).toHaveAttribute('fill', CYRUS);
  for (const c of [JACK, CYRUS, SEIF]) expect(wearing(c).every(el => el.hasAttribute('data-member-dot'))).toBe(true);
  expect(svg.querySelectorAll(`[stroke="${JACK}"], [stroke="${CYRUS}"], [stroke="${SEIF}"]`)).toHaveLength(0);
  fireEvent.click(chip('u-jack'));
  expect(pressed()).toEqual(['u-jack']);
  expect(svg.querySelector('[data-line="picked"]')).toHaveAttribute('data-member', 'u-jack');
  svg.getBoundingClientRect = () => ({ left: 0, width: 1140, top: 0, height: 300 });
  fireEvent.mouseMove(svg, { clientX: 38 + ((1140 - 170) / 3) * 1.5 });
  const card = document.querySelector('[data-hover-card]');
  expect(card).toHaveTextContent('Week of Oct 26 · Sent');
  expect([...card.querySelectorAll('[data-hover-row]')].map(r => r.textContent)).toEqual(['Team292', 'Jack46', 'Cyrus240', 'Seif0', 'Unassigned6']);
  expect(card.querySelector('[data-hover-row="u-jack"]')).toHaveStyle({ fontWeight: 600 });
  expect(card.querySelectorAll('[data-member-dot]')).toHaveLength(3);
  fireEvent.mouseLeave(svg);
  fireEvent.click(within(within(openView()).getByRole('group', { name: 'Show' })).getByRole('button', { name: 'Table' }));
  const table = document.querySelector('[data-explorer-table="members"]');
  expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Week of', 'Team', 'Jack', 'Cyrus', 'Seif', 'Unassigned']);
  expect(['team', 'u-jack', 'u-cyrus', 'u-seif', 'unassigned'].map(k => table.querySelector(`[data-cell="sent:${k}:2026-11-02"]`).textContent)).toEqual(['229', '77', '150', '0', '2']);
  expect(table.querySelectorAll('thead [data-member-dot]')).toHaveLength(3);
});

test('Members: Measure ▾ is one pick (Visiting companies listed "team only", not pickable); a rate draws the member rate against the team rate; a viewer with no mailbox opens on the first member', async () => {
  goalsApi.explorer.mockImplementation((b, p) => Promise.resolve(p.split === 'person' ? { ...personOf(p.layers, 'u-seif'), by: p.by } : { ...DATA, split: p.split }));
  render(<ExplorerView businessId="b1" canEdit={false} context="home" />);
  await screen.findByRole('img', { name: /^Explorer:/ });
  who('Members');
  await waitFor(() => expect(document.querySelectorAll('[data-member-panel]')).toHaveLength(3));
  fireEvent.click(screen.getByRole('button', { name: 'Measure: Sent' }));
  const list = screen.getByRole('listbox', { name: 'Measure' });
  const options = within(list).getAllByRole('option');
  expect(options).toHaveLength(9);
  expect(options[8]).toHaveTextContent('Visiting companiesteam only');
  expect(options[8]).toHaveAttribute('aria-disabled', 'true');
  expect(within(list).getByRole('option', { name: /^Sent/ })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(options[8]);
  expect(screen.getByRole('listbox', { name: 'Measure' })).toBeInTheDocument();
  fireEvent.click(within(list).getByRole('option', { name: /Replies %/ }));
  await waitFor(() => expect(goalsApi.explorer).toHaveBeenLastCalledWith('b1', { layers: 'reply_rate', by: 'week', split: 'person' }));
  await waitFor(() => expect(document.querySelector('[data-member-panel="u-jack"] [data-member-head]')).toHaveTextContent('4.5% this week · team 3.0%'));
  expect(document.querySelector('[data-explorer-scope]')).toHaveTextContent('8 weeks + this week · Replies %');
  expect(document.querySelector('[data-member-panel="u-seif"] [data-member-head]')).toHaveTextContent('you · no sends in these 3 weeks');
  fireEvent.click(within(screen.getByRole('group', { name: 'Members position' })).getByRole('button', { name: 'Over the team' }));
  expect(pressed()).toEqual(['u-jack']);
});

test('saved views: an old Split › Person view opens as Members › Over the team on its first layer with the viewer picked and is not rewritten; an old Mailbox view opens as Team + that table; a Members view saves its measure + mode', async () => {
  const OLD = { id: 'v1', kind: 'explorer', name: 'By person', state: { layers: ['visitors', 'reply_rate', 'sent'], show: 'lines', by: 'week', split: 'person', height: 'tall' } };
  const BOX = { id: 'v2', kind: 'explorer', name: 'By mailbox', state: { layers: ['sent'], show: 'lines', by: 'week', split: 'mailbox', height: 'tall' } };
  expect(viewPatch(OLD.state)).toEqual({ show: 'lines', by: 'week', split: 'person', height: 'tall', measure: 'reply_rate', mode: 'over' });
  expect(viewPatch(BOX.state)).toEqual({ layers: ['sent'], show: 'lines', by: 'week', split: 'mailbox', height: 'tall' });
  expect(savedState({ layers: ['sent', 'visitors'], show: 'lines', by: 'week', split: 'person', height: 'tall', measure: 'meetings', mode: 'alone' })).toEqual({ layers: ['meetings'], show: 'lines', by: 'week', split: 'person', height: 'tall', mode: 'alone' });
  goalsApi.explorerViews.mockResolvedValue([OLD, BOX]);
  render(<ExplorerView businessId="b1" canEdit context="home" />);
  await screen.findByRole('img', { name: /^Explorer:/ });
  let menu = openView();
  fireEvent.click(within(menu).getByRole('button', { name: /Saved views/ }));
  fireEvent.click(within(menu).getByRole('button', { name: 'By person' }));
  await waitFor(() => expect(goalsApi.explorer).toHaveBeenLastCalledWith('b1', { layers: 'reply_rate', by: 'week', split: 'person' }));
  await waitFor(() => expect(document.querySelector('[data-explorer]')).toHaveAttribute('data-explorer-who', 'members|over'));
  await waitFor(() => expect(pressed()).toEqual(['u-cyrus']));
  expect(goalsApi.saveExplorerView).not.toHaveBeenCalled();
  expect(OLD.state).toEqual({ layers: ['visitors', 'reply_rate', 'sent'], show: 'lines', by: 'week', split: 'person', height: 'tall' });
  menu = openView();
  fireEvent.click(within(menu).getByRole('button', { name: /Saved views/ }));
  fireEvent.click(within(menu).getByRole('button', { name: 'By mailbox' }));
  await waitFor(() => expect(goalsApi.explorer).toHaveBeenLastCalledWith('b1', { layers: 'sent', by: 'week', split: 'mailbox' }));
  await waitFor(() => expect(document.querySelector('[data-explorer-table="mailbox"]')).toBeInTheDocument());
  expect(document.querySelector('[data-explorer]')).toHaveAttribute('data-explorer-who', 'team');
});

test('a Viewer sees Members and every control that only reads; no Save this view…, no Download; the Email defaults open on Team, Tall, its email measures', async () => {
  const EMAIL = { layers: ['sent', 'delivered_rate', 'hard_bounce_rate', 'spam_rate', 'human_open_rate', 'reply_rate'], show: 'lines', by: 'week', split: 'team', height: 'tall' };
  localStorage.setItem('prospector_explorer_email', JSON.stringify({ ...EMAIL, split: 'mailbox' }));
  render(<ExplorerView businessId="b1" canEdit={false} context="email" defaults={EMAIL} />);
  await screen.findByRole('img', { name: /^Explorer:/ });
  expect(goalsApi.explorer).toHaveBeenCalledWith('b1', { layers: EMAIL.layers.join(','), by: 'week', split: 'team' });
  expect(document.querySelector('[data-explorer]')).toHaveAttribute('data-explorer-state', 'lines|week|team|tall');
  expect(document.querySelector('[data-explorer]')).toHaveAttribute('data-explorer-who', 'team');
  const menu = openView();
  expect(within(menu).queryByRole('button', { name: 'Save this view…' })).toBeNull();
  expect(within(menu).queryByRole('button', { name: 'Download' })).toBeNull();
  fireEvent.click(within(within(menu).getByRole('group', { name: 'By' })).getByRole('button', { name: 'Day' }));
  await waitFor(() => expect(goalsApi.explorer).toHaveBeenLastCalledWith('b1', expect.objectContaining({ by: 'day' })));
  fireEvent.keyDown(window, { key: 'Escape' });
  who('Members');
  await waitFor(() => expect(document.querySelectorAll('[data-member-panel]')).toHaveLength(3));
});
