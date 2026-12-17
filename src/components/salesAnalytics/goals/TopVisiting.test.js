import { render, screen, fireEvent, within } from '@testing-library/react';
import TopVisiting, { touchesWord, activeOf, footLine, VISITING_SHOWN } from './TopVisiting';
import { goalsApi, OPEN_PIPELINE_RECORD } from './goalsApi';
import { visitingWhy, headcountBandWord } from '../../../utils/visitorMetrics';

jest.mock('../PeopleCompanyPanel', () => ({ __esModule: true, default: ({ person, members, meId, onClose, onOpenFull }) => <div role="dialog" aria-label={person.company} data-quick-window={`${person.link.type}-${person.link.id}`} data-members={members.length} data-me={meId}><button type="button" onClick={onOpenFull}>Open full ▸</button><button type="button" onClick={onClose}>Close</button></div> }));

// home-top-visiting-v1 (H27-H37) + dashboard-rev-v1 D3 - "Visiting companies this week · n" over an invented Monday
// read: every visiting company, the first 15 rows and "Show all n" (one click, no paging); the six
// columns, a row with a record as one link to its account card, a company with no record not a link and offering
// Add target with its name filled, amber only on "untouched", the foot line, the empty week, the stacked phone row,
// a Viewer with no Add.
let width = 1440;
window.matchMedia = q => { const m = /max-width:\s*(\d+)px/.exec(q); return { matches: m ? width <= Number(m[1]) : false, addEventListener() {}, removeEventListener() {} }; };
const O1 = '22222222-2222-4222-8222-222222222222', T1 = '33333333-3333-4333-8333-333333333333';
const ROWS = [
  { company_key: 'hilton', name: 'Hilton', tier: 'A', why: '10,000+ staff · active 5 of 8 weeks · 3 identified people', page_views: 1240, active_weeks: 5, weeks_total: 8, identified: 3, record: { type: 'employer', id: O1 }, owner_user_id: 'cyrus', touches: 35 },
  { company_key: 'newco', name: 'Newco', tier: 'B', why: '500+ staff · active 1 of 8 weeks · none identified', page_views: 7, active_weeks: 1, weeks_total: 8, identified: 0, record: null, owner_user_id: null, touches: 0 },
  { company_key: 'quiet', name: 'Quiet Co', tier: 'B', why: null, page_views: 6, active_weeks: 2, weeks_total: 8, identified: 1, record: { type: 'target', id: T1 }, owner_user_id: 'jack', touches: 0 },
  { company_key: 'snap', name: 'Snap-on', tier: 'C', why: '500+ staff · active 1 of 8 weeks · none identified', page_views: 1, active_weeks: 1, weeks_total: 8, identified: 0, record: { type: 'target', id: T1 }, owner_user_id: null, touches: 1 },
];
const DATA = { week_start: '2026-12-07', n: 23, rows: ROWS, last_pull: '2026-12-12' };
const filler = (i, tier) => ({ company_key: tier ? `nq-${i}` : 'untiered', name: `Company ${i}`, tier, why: 'active 1 of 8 weeks · none identified', page_views: 30 - i, active_weeks: 1, weeks_total: 8, identified: 0, record: null, owner_user_id: null, touches: 0 });
const MANY = { ...DATA, rows: [...ROWS, ...Array.from({ length: 18 }, (_, i) => filler(i + 5, 'NQ')), filler(23, null)] };
const PEOPLE = { cyrus: { first: 'Cyrus', color: '#C97626' }, jack: { first: 'Jack', color: '#6F8CF0' } };
const lookup = id => PEOPLE[id] || { first: 'Unassigned', color: '#8A93A0' };
const row = key => document.querySelector(`[data-tv-row="${key}"]`);
const mount = (props = {}) => {
  const onOpenMap = jest.fn();
  render(<TopVisiting businessId="b1" data={DATA} lookup={lookup} canEdit onOpenMap={onOpenMap} {...props} />);
  return onOpenMap;
};
beforeEach(() => { width = 1440; jest.spyOn(goalsApi, 'visitorMetrics').mockResolvedValue({ footnote: 'Page views, not people.' }); });
afterEach(() => jest.restoreAllMocks());

test('the words: touches, active weeks, the foot line', () => {
  expect([touchesWord(1), touchesWord(35), touchesWord(1200)]).toEqual(['1 touch', '35 touches', '1,200 touches']);
  expect(activeOf(ROWS[0])).toBe('active 5 of 8 weeks');
  expect(footLine(DATA, 4)).toBe('Tier A, B, C, then not qualified; within a tier by page views.');
  expect(footLine(MANY, 15)).toBe('15 of 23 shown. Tier A, B, C, then not qualified; within a tier by page views.');
  expect(VISITING_SHOWN).toBe(15);
});

test('the table: the title line with the Map link, the six heads, each row\'s cells in the route\'s order', async () => {
  const onOpenMap = mount();
  expect(screen.getByRole('heading', { name: 'Visiting companies this week · 23' })).toBeTruthy();
  const section = document.querySelector('[data-top-visiting="2026-12-07"]');
  expect(section.querySelector('.k2-mono').textContent).toBe('ignores Period · All 23 on the Map ▸');
  fireEvent.click(screen.getByRole('button', { name: 'All 23 on the Map ▸' }));
  expect(onOpenMap).toHaveBeenCalledTimes(1);
  expect([...section.querySelectorAll('.tv-head span')].map(s => s.textContent).filter(Boolean)).toEqual(['Visiting company · why', 'Tier', 'This week', 'Identified people', 'In Prospector · owner', 'Touches']);
  expect([...section.querySelectorAll('[data-tv-row]')].map(r => r.getAttribute('data-tv-row'))).toEqual(['hilton', 'newco', 'quiet', 'snap']);
  expect(row('hilton').textContent).toBe('Hilton10,000+ staff · active 5 of 8 weeks · 3 identified peopleA · Hot1,240 page viewsactive 5 of 8 weeksidentified people 3owner Cyrus35 touches▸');
  expect(row('hilton').querySelector('[data-tier]').getAttribute('data-tier')).toBe('A');
  expect(row('snap').textContent).toBe('Snap-on500+ staff · active 1 of 8 weeks · none identifiedC · Watch1 page viewactive 1 of 8 weeksnone identifiedowner Unassigned1 touch▸');
  expect(section.querySelector('[data-tv-foot]').textContent).toBe(footLine(DATA, 4));
  expect(section.querySelector('[data-tv-all]')).toBeNull();
  expect((await screen.findByText('Page views, not people.')).getAttribute('data-visitor-footnote')).not.toBeNull();
  expect(section.textContent).not.toMatch(/\bvisits\b|\bvisitors\b/i);
});

test('a row with a record is one link and holds no button; a click opens the company window over the list (FIX scout-bar-v1), "Open full ▸" inside goes to Pipeline; amber is spent only on "untouched"', () => {
  mount({ members: [{ user_id: 'jack' }, { user_id: 'cyrus' }], meId: 'jack' });
  const opened = [];
  const on = e => opened.push(e.detail);
  window.addEventListener(OPEN_PIPELINE_RECORD, on);
  const link = within(row('hilton')).getByRole('link');
  expect(link.getAttribute('href')).toMatch(new RegExp(`tab=pipeline&view=companies&open=employer-${O1}$`));
  expect(row('hilton').querySelector('button')).toBeNull();
  const quick = () => document.querySelector('[data-quick-window]');
  expect(quick()).toBeNull();
  fireEvent.click(link, { metaKey: true });
  expect(quick()).toBeNull();
  fireEvent.click(link);
  expect([quick().getAttribute('data-quick-window'), quick().getAttribute('aria-label'), quick().getAttribute('data-members'), quick().getAttribute('data-me')]).toEqual([`employer-${O1}`, 'Hilton', '2', 'jack']);
  expect(opened).toEqual([]);
  expect(document.querySelector('[data-top-visiting]')).toBeTruthy();
  fireEvent.click(within(quick()).getByRole('button', { name: 'Close' }));
  expect(quick()).toBeNull();
  expect(opened).toEqual([]);
  fireEvent.click(within(row('quiet')).getByRole('link'));
  expect(quick().getAttribute('data-quick-window')).toBe(`target-${T1}`);
  fireEvent.click(within(quick()).getByRole('button', { name: 'Open full ▸' }));
  expect(opened).toEqual([{ key: `target-${T1}` }]);
  expect(quick()).toBeNull();
  window.removeEventListener(OPEN_PIPELINE_RECORD, on);
  const amber = [...document.querySelectorAll('[data-top-visiting] *')].filter(n => n.style.color === 'rgb(242, 181, 68)');
  expect(amber.map(n => n.textContent)).toEqual(['untouched']);
  expect(row('quiet').querySelector('[data-tv-touches]').textContent).toBe('untouched');
  expect(row('newco').querySelector('[data-tv-touches]').textContent).toBe('—no touches');
});

test('a company with no record: not a link; "Not in Prospector · Add ▸" opens Add target with the name filled in', () => {
  mount();
  expect(within(row('newco')).queryByRole('link')).toBeNull();
  expect(row('newco').getAttribute('data-tv-record')).toBe('none');
  expect(row('newco').querySelector('[data-tv-owner]').textContent).toBe('Not in Prospector · Add ▸');
  expect(document.querySelector('[data-add-target]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add Newco as a target' }));
  expect(document.querySelector('[data-add-target]')).toBeTruthy();
  expect(screen.getByLabelText('Company name').value).toBe('Newco');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.querySelector('[data-add-target]')).toBeNull();
});

test('a Viewer reads the same rows with no Add', () => {
  mount({ canEdit: false });
  expect(row('newco').querySelector('[data-tv-owner]').textContent).toBe('Not in Prospector');
  expect(screen.queryByRole('button', { name: /Add/ })).toBeNull();
  expect(within(row('hilton')).getByRole('link')).toBeTruthy();
});

test('the empty week: the section stays with one muted row and the last pull', () => {
  render(<TopVisiting businessId="b1" data={{ week_start: '2026-12-07', n: 0, rows: [], last_pull: '2026-12-12' }} lookup={lookup} canEdit onOpenMap={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Visiting companies this week · 0' })).toBeTruthy();
  expect(document.querySelector('[data-tv-empty]').textContent).toBe('No visiting company yet this week. The list fills as page views arrive; last pull Dec 12.');
  expect(document.querySelector('[data-top-visiting] .k2-mono').textContent).toBe('ignores Period');
  expect(document.querySelector('.tv-head')).toBeNull();
});

test('D3 every visiting company: 15 rows, then "Show all n" shows the rest in one click; NQ and an untiered company are rows too', () => {
  render(<TopVisiting businessId="b1" data={MANY} lookup={lookup} canEdit onOpenMap={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Visiting companies this week · 23' })).toBeTruthy();
  expect(document.querySelectorAll('[data-tv-row]')).toHaveLength(15);
  expect(document.querySelector('[data-tv-foot]').textContent).toBe('15 of 23 shown. Tier A, B, C, then not qualified; within a tier by page views.');
  fireEvent.click(screen.getByRole('button', { name: 'Show all 23' }));
  expect([...document.querySelectorAll('[data-tv-row]')].map(r => r.getAttribute('data-tv-row'))).toEqual(MANY.rows.map(r => r.company_key));
  expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  expect(document.querySelector('[data-tv-foot]').textContent).toBe('Tier A, B, C, then not qualified; within a tier by page views.');
  expect(document.querySelectorAll('[data-tv-foot], [data-visitor-footnote]').length).toBeLessThanOrEqual(2);
  expect(row('nq-21').querySelector('[data-tier]').textContent).toBe('NQ');
  expect(row('untiered').querySelector('[data-tier]').getAttribute('data-tier')).toBe('none');
  expect(document.querySelector('[data-top-visiting]').style.overflow).toBe('');
});

test('loading and a failed read: the head alone, then the route\'s words', () => {
  const { unmount } = render(<TopVisiting businessId="b1" data={undefined} lookup={lookup} canEdit onOpenMap={() => {}} />);
  expect(document.querySelector('[data-top-visiting="loading"] .k2-mono').textContent).toBe('Loading…');
  unmount();
  render(<TopVisiting businessId="b1" data={{ error: 'web_visits is down' }} lookup={lookup} canEdit onOpenMap={() => {}} />);
  expect(screen.getByText('web_visits is down')).toBeTruthy();
  expect(document.querySelector('[data-tv-row]')).toBeNull();
});

test('phone: each row stacks - name and tier, the mono line, owner and touches', () => {
  width = 390;
  mount();
  expect(document.querySelector('.tv-head')).toBeNull();
  const card = row('hilton').querySelector('a.tv-card');
  expect([...card.children].map(c => c.textContent)).toEqual(['HiltonA · Hot', '1,240 page views · active 5 of 8 weeks · 3 identified people', 'owner Cyrus·35 touches']);
  expect([...row('newco').querySelector('div.tv-card').children].map(c => c.textContent)).toEqual(['NewcoB · Qualified', '7 page views · active 1 of 8 weeks · none identified', 'Not in Prospector · Add ▸·—no touches']);
});

test('the why line is the three qualification facts in words: headcount band · active weeks · identified people', () => {
  const BANDS = { min: 500, largeOver: 10000 };
  expect(visitingWhy({ size: { points: 1, employees: 6200, band: null }, active_weeks: 8, weeks_total: 9, identified: 2 }, BANDS)).toBe('500+ staff · active 8 of 9 weeks · 2 identified people');
  expect(visitingWhy({ size: { points: 2, employees: null, band: '10k_plus' }, active_weeks: 1, weeks_total: 9, identified: 1 }, BANDS)).toBe('10,000+ staff · active 1 of 9 weeks · 1 identified person');
  expect(visitingWhy({ size: { points: 1, employees: null, band: '500_10k' }, active_weeks: 3, weeks_total: 9, identified: 0 }, BANDS)).toBe('500+ staff · active 3 of 9 weeks · none identified');
  expect([10000, 10001, 499].map(employees => headcountBandWord({ employees, band: null }, BANDS))).toEqual(['500+ staff', '10,000+ staff', null]);
  expect(visitingWhy({ size: null, active_weeks: 2, weeks_total: 9, identified: 0 }, BANDS)).toBe('active 2 of 9 weeks · none identified');
  mount();
  for (const r of document.querySelectorAll('[data-tv-row] .tv-clip')) expect(r.textContent).not.toMatch(/size|decider|points|=|\d active week/);
});

test('qualification-score-v2 Stage 3: a row with the review flag carries the round Review pill beside its tier chip; a row with no flag carries none', () => {
  render(<TopVisiting businessId="b1" data={{ ...DATA, rows: [{ ...ROWS[3], flag: 'review' }, ROWS[0]] }} lookup={lookup} canEdit onOpenMap={jest.fn()} />);
  const pill = row('snap').querySelector('[data-track-flag="review"]');
  expect(pill).toHaveTextContent('Review');
  expect(pill).toHaveAttribute('data-k2-shape', 'round');
  expect(row('snap').querySelector('[data-tier="C"]')).not.toBeNull();
  expect(row('hilton').querySelector('[data-track-flag]')).toBeNull();
});
