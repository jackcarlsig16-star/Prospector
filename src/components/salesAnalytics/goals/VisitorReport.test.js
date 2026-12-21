import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import VisitorReport from './VisitorReport';
import { goalsApi } from './goalsApi';
import { FUNNEL } from './funnelFixture';

jest.mock('./goalsApi', () => ({ goalsApi: {
  visitStatus: jest.fn(), visitPull: jest.fn(), visitSkip: jest.fn(), addVisitSkip: jest.fn(), removeVisitSkip: jest.fn(),
  visitExportUrl: id => `/api/sales/${id}/goals/visits/export`, uploadVisitedPeople: jest.fn(),
  visitorsExportUrl: (id, p) => `/api/sales/${id}/goals/visits/export-visitors?window=${p.window}&format=csv`, visitorsExport: jest.fn(), visitorsTrend: jest.fn(), funnel: jest.fn(), visitTracks: jest.fn(),
} }));
// visitor-trend-v1 T2 / T6: the 30-day trend the chart draws and the PDF's summary line reads.
const TREND = { days: 30, today: '2026-11-06', since: '2026-10-21', windows: [{ start: '2026-11-05', end: '2026-11-06', days: ['2026-11-05'], label: 'Thu Nov 5', merged: 1, companies: 25, new: 9, returning: 16, visits_7d: 68, company_keys: [], new_keys: [], record_keys: [] }], summary: { windows: 1, companies: 25, company_windows: 25, new: 9, returning: 16, visits_7d: 68, busiest: { label: 'Thu Nov 5', start: '2026-11-05', companies: 25 } } };

const TRACKS = { apollo: { read_at: null, read_on: null, scored_on: null, counts: null, calls_left_today: 7, max_calls: 7, matched: 0, differ: 0 }, groups: [{ track: 'A', word: 'A · Sales-ready', rows: [] }], summary: { rows: [], cannot_place: 0, companies: 0 }, page_views_since: null, tiers_as_of: null };
const tracksHead = () => document.querySelector('[data-visitor-tracks] [data-track-actions]');
const ready = () => waitFor(() => expect(document.querySelector('[data-track-group]')).not.toBeNull());
beforeEach(() => {
  window.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
  goalsApi.visitStatus.mockResolvedValue({ last_run: { la_date: '2026-10-20', status: 'ok' }, paused: null, spent: 0, cap: 500, today: { P1: 1, P2: 0, P3: 1, P4: 1, companies: 3 } });
  goalsApi.visitSkip.mockResolvedValue({ skip: [{ id: 's1', company_key: 'vendor', reason: 'Seed (D10)' }] });
  goalsApi.visitorsTrend.mockResolvedValue(TREND);
  goalsApi.funnel.mockResolvedValue(FUNNEL);
  goalsApi.visitTracks.mockResolvedValue(TRACKS);
});
afterEach(() => jest.clearAllMocks());

// qualification-score-v2 Stage 3b (rulings 1610 #1): the tracks first; the 7-day P1–P4 block, its table, filters and Created chips retired.
test('order = header · Visiting companies by track · Email → site · Last 30 days; the 7-day priority block is gone; a bar pick is handed up', async () => {
  const pick = jest.fn();
  render(<VisitorReport businessId="b1" canEdit onPickWindow={pick} />);
  const chart = await screen.findByRole('region', { name: 'Visitors, last 30 days' });
  await screen.findByRole('region', { name: 'Email to site funnel' });
  await ready();
  expect([...document.querySelectorAll('[data-visitor-report] > *')].map(s => s.getAttribute('aria-label') || s.dataset.visitorHead)).toEqual(['head', 'Visiting companies by track', 'Email to site funnel', 'Visitors, last 30 days']);
  expect(within(document.querySelector('[data-visitor-head]')).getByRole('heading', { name: 'Website visitors' })).toBeInTheDocument();
  const svg = chart.querySelector('svg');
  svg.getBoundingClientRect = () => ({ left: 0, width: 1340 });
  fireEvent.click(svg, { clientX: 670 });
  expect(pick).toHaveBeenCalledWith(TREND.windows[0]);
  expect(screen.queryByRole('region', { name: 'Hot' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Visitors, last 7 days' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull();
  expect(screen.queryByLabelText('Priority filter')).toBeNull();
  const text = document.querySelector('[data-visitor-report]').textContent;
  for (const gone of ['Unique visitors (Apollo)', "On Brad's list", 'Companies (7 d)', 'Has people', 'Unmatched', 'Created', 'P4 noise', 'Last 7 days']) expect(text).not.toContain(gone);
  expect(goalsApi.visitTracks).toHaveBeenCalledTimes(1);
});

test('Member: the skip list edits', async () => {
  goalsApi.addVisitSkip.mockResolvedValue({ id: 's2' });
  render(<VisitorReport businessId="b1" canEdit />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Skip list' }));
  const skip = await screen.findByRole('region', { name: 'Skip list' });
  fireEvent.change(within(skip).getByLabelText('Company to skip'), { target: { value: 'Vendor Two' } });
  fireEvent.click(within(skip).getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(goalsApi.addVisitSkip).toHaveBeenCalledWith('b1', { name: 'Vendor Two', reason: 'Added by hand' }));
  goalsApi.removeVisitSkip.mockResolvedValue({ removed: 's1' });
  fireEvent.click(within(skip).getByRole('button', { name: 'Remove vendor from the skip list' }));
  await waitFor(() => expect(goalsApi.removeVisitSkip).toHaveBeenCalledWith('b1', 's1'));
});

test('Viewer: "Export for Brad (.xlsx)" at the head of the tracks fetches the same route file; no CSV upload; skip list read-only', async () => {
  const blob = new Blob(['x']);
  global.fetch = jest.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(blob), headers: { get: () => 'attachment; filename="website-visitors-2026-10-20.xlsx"' } });
  URL.createObjectURL = jest.fn(() => 'blob:x'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(<VisitorReport businessId="b1" canEdit={false} />);
  await ready();
  expect(screen.getAllByRole('button', { name: 'Export for Brad (.xlsx)' })).toHaveLength(1);
  fireEvent.click(within(tracksHead()).getByRole('button', { name: 'Export for Brad (.xlsx)' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/sales/b1/goals/visits/export'));
  await waitFor(() => expect(click).toHaveBeenCalled());
  click.mockRestore();
  expect(screen.queryByLabelText('Upload Visited People CSV')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Skip list' }));
  const skip = await screen.findByRole('region', { name: 'Skip list' });
  expect(await within(skip).findByText('vendor')).toBeInTheDocument();
  expect(within(skip).queryByRole('button')).not.toBeInTheDocument();
  expect(within(skip).queryByLabelText('Company to skip')).not.toBeInTheDocument();
});

test('Member: "Upload Visited People CSV" at the head of the tracks files the export, says what it filed and reads the tracks again', async () => {
  goalsApi.uploadVisitedPeople.mockResolvedValue({ companies: [], counts: { companies: 2, matched: 1, created: 1, no_record: 0, reasons: {}, people_added: 3, people_linked: 3, already_in: 1 }, skipped: 1, header_row: 1, people: 4 });
  render(<VisitorReport businessId="b1" canEdit />);
  await ready();
  const file = new File(['First Name,Last Name,Company\nJean,Horton,Zz ADP'], 'visitors.csv', { type: 'text/csv' });
  file.text = () => Promise.resolve('First Name,Last Name,Company\nJean,Horton,Zz ADP');
  fireEvent.change(within(tracksHead()).getByLabelText('Upload Visited People CSV'), { target: { files: [file] } });
  await waitFor(() => expect(goalsApi.uploadVisitedPeople).toHaveBeenCalledWith('b1', 'First Name,Last Name,Company\nJean,Horton,Zz ADP'));
  expect(await screen.findByText('From the export: 3 people filed · 3 linked to records · 0 companies left without a record · 1 company created, 1 matched, 1 already on file, 1 row skipped')).toBeInTheDocument();
  await waitFor(() => expect(goalsApi.visitTracks).toHaveBeenCalledTimes(2));
  expect(document.body.textContent).not.toMatch(/@/);
});

// FIX visitor-email-period-v1 P4 / P5 - the fundraising export: owner / admin only; Window × CSV (the route's file) · PDF
// (the rows rendered into the print area, then window.print); headcount "unknown" never blank; the headcount-known line.
test('Export visitors: a Member has no button; an admin picks the window, CSV fetches the route file, PDF renders the print area with the 11 columns + "unknown" headcount + the headcount-known line and prints', async () => {
  const { unmount } = render(<VisitorReport businessId="b1" canEdit />);
  await ready();
  expect(screen.queryByRole('button', { name: 'Export visitors' })).toBeNull();
  unmount();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(new Blob(['x'])), headers: { get: () => 'attachment; filename="website-visitors-7-2026-11-06.csv"' } });
  URL.createObjectURL = jest.fn(() => 'blob:x'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  window.print = jest.fn();
  goalsApi.visitorsExport.mockResolvedValue({ title: 'HomeLover website visitors · last 7 days (2026-10-31 – 2026-11-06) · generated 2026-11-06', summary: 'headcount known for 1 of 2 companies', companies: 2, rows: [
    { company: 'Acme Health', industry: 'NAICS 6216', headcount: '1,250 (typed)', first_seen: '2026-10-20', last_seen: '2026-11-06', days_visited: 2, visits_7d: 6, pages: ['/pricing', '/employers'], people: 2, band: 'P1 · Hot', in_prospector: 'Employer · Contacted' },
    { company: 'Nobody Co', industry: '—', headcount: 'unknown', first_seen: '2026-11-05', last_seen: '2026-11-06', days_visited: 1, visits_7d: 1, pages: [], people: 0, band: 'P4 · Cold', in_prospector: '—' },
  ] });
  render(<VisitorReport businessId="b1" canEdit isAdmin />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Export visitors' }));
  const panel = screen.getByRole('region', { name: 'Export visitors' });
  fireEvent.change(within(panel).getByLabelText('Window'), { target: { value: '7' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'CSV' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/sales/b1/goals/visits/export-visitors?window=7&format=csv'));
  await waitFor(() => expect(click).toHaveBeenCalled());
  expect(document.getElementById('sales-analytics-print-area')).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'PDF' }));
  await waitFor(() => expect(goalsApi.visitorsExport).toHaveBeenCalledWith('b1', '7'));
  const print = await waitFor(() => { const el = document.getElementById('sales-analytics-print-area'); if (!el) throw new Error('no print area'); return el; });
  expect(print).toHaveTextContent('HomeLover website visitors · last 7 days (2026-10-31 – 2026-11-06) · generated 2026-11-06');
  expect(print).toHaveTextContent('headcount known for 1 of 2 companies');
  expect(print.querySelector('[data-print-trend]')).toHaveTextContent('Last 30 days: 25 companies identified · 9 new · 16 returning · busiest: Thu Nov 5 (25)');
  expect(print.textContent.indexOf('Last 30 days:')).toBeLessThan(print.textContent.indexOf('headcount known'));
  for (const h of ['Company', 'Industry code (NAICS/SIC)', 'Headcount', 'First seen', 'Last seen', 'Days visited', 'Page views (Apollo, rolling 7 d at last seen)', 'Pages (top 3, last pull)', 'Identified people', 'Band', 'In Prospector']) expect(within(print).getByRole('columnheader', { name: h })).toBeInTheDocument();
  expect(within(print).getByText('unknown')).toBeInTheDocument();
  expect(within(print).getByText('1,250 (typed)')).toBeInTheDocument();
  expect(within(print).getByText('/pricing, /employers')).toBeInTheDocument();
  expect(print.closest('.no-print')).toBeNull();
  await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
  expect(within(panel).getByRole('status')).toHaveTextContent('2 companies · headcount known for 1 of 2 companies');
  expect(print.textContent).not.toMatch(/@/);
  click.mockRestore();
});
