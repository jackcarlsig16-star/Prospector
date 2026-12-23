import { render, screen, fireEvent, within } from '@testing-library/react';
import TargetsStrip, { capacityLine, weekFacts, yearFacts, quarterLine, yearEndLine, startsLine } from './TargetsStrip';
import { dialOf, draws } from './Dial';
import { KIT2 } from '../../../ui/tokens';

// scorecard-2027-v1 + dashboard-rev-v1 D1 / D2 / D6 - "2027 targets" over an invented Monday read: six half-ring dials
// for the week and six for "2027 to date" in one box; a face is its number, "of n", the colour's word and one label;
// the fill is clamped to the ring, the tick sits at the green share; every former line opens from the dial's info
// mark; the legend sits behind the header's; "Also this week" is gone.
let width = 1440;
window.matchMedia = q => { const m = /max-width:\s*(\d+)px/.exec(q); return { matches: m ? width <= Number(m[1]) : false, addEventListener() {}, removeEventListener() {} }; };
const SETTINGS = { green_pct: 90, amber_pct: 50, red_weeks: 2, people_sending: 2 };
const gauge = (key, label, actual, target, pct, colour, extra = {}) => ({ key, label, actual, target, pct, colour, text: null, from: 'live', source: `${label} source.`, detail: {}, ...extra });
const GAUGES = [
  gauge('G1', 'First meetings a week', 0, 2, 0, 'red', { detail: { calendar_held: 4, calendar_unmatched: 4, apollo_deals: 'Apollo deals not read' } }),
  gauge('G2', 'High-intent lives a week', 235574, 143220, 164, 'green', { detail: { companies: 11, headcount_unknown: 1 }, under: { label: 'Qualified lives visiting', value: 310200, companies: 14 } }),
  gauge('G3', 'Emails delivered this week', 143, 300, 48, 'red', { cap: 300, above_cap: false, detail: { hard_bounced: 2, spam_blocked: 0 } }),
  gauge('G4', 'Fortune 500 reached this week', null, 25, null, 'none', { text: 'No list yet', to_date: null, to_date_target: 78 }),
  gauge('G5', 'Strategic partners signed', 0, 0, null, 'grey', { detail: { flagged: 0 } }),
  gauge('G6', 'Covered lives under contract', 1200, 2000, 60, 'amber', { detail: { direct: 1200, strategic: 0 } }),
];
const measure = (m, label, value, text) => ({ measure: m, label, value, ...(text ? { text } : {}) });
const MEASURES = [measure('replies', 'Replies', 2), measure('accounts_touched', 'Accounts emailed', 83), measure('linkedin_tasks', 'LinkedIn tasks', null, 'Not typed'), measure('lives_signed', 'Covered lives signed', 0), measure('first_meetings', 'First meetings', 0)];
const year = (key, label, short, actual, target, pct, colour, extra = {}) => ({ key, label, short, actual, target, pct, colour, text: null, basis: 'sum', weeks: 4, missing: 0, from: '2026-12-14', ...extra });
const TO_DATE = {
  week_start: '2026-12-07', plan: { starts: '2027-01-04', ramp_weeks: 2 }, year_end: { quarter: 'Q4 2027', ends: '2027-12-31', lives_to_date: 2400000 }, quarter: { quarter: 'Q1 2027', ends: '2027-03-31', lives_to_date: 255000 },
  gauges: [
    year('Y1', 'Covered lives under contract', 'Covered lives', 11000, 28442, 39, 'red'),
    year('Y2', 'First meetings to date', 'First meetings', 6, 12.8, 47, 'red', { missing: 1 }),
    year('Y3', 'Fortune 500 reached to date', 'Fortune 500 reached', null, 188, null, 'none', { text: 'No list yet', basis: 'to_date' }),
    year('Y4', 'Strategic partners signed', 'Strategic partners', 1, 1, 100, 'green', { basis: 'to_date' }),
    year('Y5', 'High-intent lives to date', 'High-intent lives', 800000, 286440, null, 'none', { basis_unmatched: true }),
    year('Y6', 'Emails delivered to date', 'Emails delivered', 930, 1200, 78, 'amber'),
  ],
};
const WEEK = { week_start: '2026-12-07', closed: false, target: { label: 'W2', quarter: 'Q1 2027', phase: 'plan' }, gauges: GAUGES, measures: MEASURES };
const LAST = { week_start: '2026-11-30', closed: true, target: { label: 'Actual' }, measures: MEASURES, gauges: GAUGES.map(g => (g.key === 'G3' ? { ...g, actual: 110, target: 150, pct: 73, colour: 'amber' } : g)) };
const monday = (week = {}, over = {}) => ({ ...LAST, settings: SETTINGS, can_decide: true, this_week: { ...WEEK, ...week }, to_date: TO_DATE, ...over });
const none = g => ({ ...g, target: null, pct: null, colour: 'none', text: g.key === 'G4' ? 'No list yet' : 'no target set' });
const cell = key => document.querySelector(`[data-gauge="${key}"]`);
const ring = key => cell(key).querySelector('[data-dial-ring]');
const part = (key, name) => cell(key).querySelector(`[data-gauge-${name}]`)?.textContent ?? null;
const lines = name => [...document.querySelectorAll(`[data-not-yet="${name}"] [data-not-yet-text]`)].map(x => x.textContent);
const wide = name => document.querySelector(`[data-dials="${name}"]`).style.getPropertyValue('--tg-6');
const facts = () => [...document.querySelectorAll('[data-dial-facts] li')].map(li => li.textContent);
beforeEach(() => { width = 1440; });

test('dialOf: the fill is actual ÷ target clamped to the ring, the tick is the green share, the colour has its word - per state', () => {
  const d = (g, s = SETTINGS) => { const { state, fill, tick, of, word, ink } = dialOf(g, s); return { state, fill, tick, of, word, ink }; };
  expect(d(GAUGES[1])).toEqual({ state: 'green', fill: 100, tick: 90, of: 'of 143,220', word: 'on target', ink: KIT2.good });
  expect(d(GAUGES[5])).toEqual({ state: 'amber', fill: 60, tick: 90, of: 'of 2,000', word: 'gap', ink: KIT2.gap });
  expect(d(GAUGES[2])).toEqual({ state: 'red', fill: (143 / 300) * 100, tick: 90, of: 'of 300', word: 'miss', ink: KIT2.bad });
  expect(d(GAUGES[4])).toEqual({ state: 'grey', fill: 0, tick: 90, of: 'of 0', word: 'not started', ink: KIT2.muted });
  expect(d({ ...none(GAUGES[2]), actual: 222 })).toEqual({ state: 'capacity', fill: 74, tick: null, of: 'of 300 capacity', word: null, ink: KIT2.accent });
  expect(d(GAUGES[3])).toEqual({ state: 'no-list', fill: 0, tick: null, of: 'No list yet', word: null, ink: null });
  expect(d(none(GAUGES[0]))).toEqual({ state: 'none', fill: 0, tick: null, of: 'no target', word: null, ink: null });
  expect(d({ ...GAUGES[1], pct: null, colour: 'none', basis_unmatched: true })).toEqual({ state: 'basis', fill: 100, tick: null, of: 'of 143,220', word: 'basis differs', ink: KIT2.muted });
  expect(dialOf({ key: 'G1', actual: -3, target: 2, colour: 'red' }, SETTINGS).fill).toBe(0);
  expect(dialOf({ key: 'G1', actual: 9, target: 2, colour: 'green' }, SETTINGS).fill).toBe(100);
  expect(dialOf({ key: 'G3', actual: 700, cap: 600, target: null }, SETTINGS).fill).toBe(100);
  expect(dialOf(GAUGES[5], { ...SETTINGS, green_pct: 120 }).tick).toBe(100);
  expect(dialOf({ key: 'G1', actual: null, target: 2, colour: 'grey' }, SETTINGS)).toMatchObject({ state: 'grey', number: '—', fill: 0, word: 'not started' });
});

test('the week: a dial for each gauge with something to measure, in order; a face is the number, "of n" with the colour word, and one label; the rest are lines', () => {
  render(<TargetsStrip monday={monday()} />);
  expect(screen.getByRole('heading', { name: '2027 targets' })).toBeTruthy();
  expect(document.querySelector('[data-targets-scope]').textContent).toBe('week of Dec 7 · to date');
  const week = screen.getByRole('list', { name: 'Gauges, week of Dec 7' });
  expect(within(week).getAllByRole('listitem').map(c => c.getAttribute('data-gauge'))).toEqual(['G1', 'G2', 'G3', 'G6']);
  expect(['G1', 'G2', 'G3', 'G6'].map(k => cell(k).textContent)).toEqual([
    '0of 2 · missFirst meetingsi', '235,574of 143,220 · on targetHigh-intent livesi', '143of 300 · missEmails deliveredi', '1,200of 2,000 · gapCovered livesi',
  ]);
  expect(wide('week')).toBe('4');
  expect(within(screen.getByRole('list', { name: 'Not yet, week of Dec 7' })).getAllByRole('listitem').map(r => r.getAttribute('data-not-yet-row'))).toEqual(['G4', 'G5']);
  expect(lines('week')).toEqual(['Fortune 500 reached · no list yet', 'Strategic partners · not started']);
  expect(cell('G3').getAttribute('data-colour')).toBe('red');
  expect([ring('G3').getAttribute('data-fill'), ring('G3').getAttribute('data-tick'), ring('G2').getAttribute('data-fill')]).toEqual(['48', '90', '100']);
  expect(screen.getByRole('img', { name: 'Emails delivered this week: 143, of 300, miss' })).toBe(ring('G3'));
  expect(cell('G3').querySelector('[data-gauge-word]').style.color).toBe('rgb(255, 107, 107)');
  expect(ring('G3').querySelectorAll('path')).toHaveLength(2);
  expect(ring('G3').querySelectorAll('path')[1].getAttribute('stroke-dasharray')).toBe(`${(143 / 300) * 100} 100`);
});

const DEC = [
  gauge('G1', 'First meetings a week', 0, 2, 0, 'red'), gauge('G2', 'High-intent lives a week', 950, 0, null, 'grey'), gauge('G3', 'Emails delivered this week', 58, 300, 19, 'red', { cap: 300 }),
  gauge('G4', 'Fortune 500 reached this week', null, 25, null, 'none', { text: 'No list yet' }), gauge('G5', 'Strategic partners signed', 0, 0, null, 'grey'), gauge('G6', 'Covered lives under contract', 0, 0, null, 'grey'),
];
const december = (over = {}) => monday({ week_start: '2026-12-21', target: { label: 'Ramp', quarter: 'Dec 2026', phase: 'ramp' }, gauges: DEC }, over);

test('December, a ramp week: two dials and four lines; "2027 to date" is one line until the first plan week', () => {
  const onType = jest.fn();
  render(<TargetsStrip monday={december()} onType={onType} />);
  expect(within(screen.getByRole('list', { name: 'Gauges, week of Dec 21' })).getAllByRole('listitem').map(c => c.getAttribute('data-gauge'))).toEqual(['G1', 'G3']);
  expect([wide('week'), document.querySelectorAll('[data-dial-ring]').length]).toEqual(['2', 2]);
  expect(lines('week')).toEqual(['High-intent lives · starts Jan 4', 'Fortune 500 reached · no list yet · Import ▸', 'Strategic partners · starts Jan 4', 'Covered lives · starts Jan 4']);
  expect([screen.queryByRole('heading', { level: 3 }), document.querySelector('[data-dials="year"]'), document.querySelector('[data-not-yet="year"]'), document.querySelector('[data-targets-quarter]'), document.querySelector('[data-gauge-under]')]).toEqual([null, null, null, null, null]);
  expect(document.querySelector('[data-year-starts]').textContent).toBe('2027 starts Jan 4 · 2 ramp weeks before it');
  expect([startsLine({ starts: '2027-01-04', ramp_weeks: 1 }), startsLine({ starts: '2027-01-04', ramp_weeks: 0 })]).toEqual(['2027 starts Jan 4 · 1 ramp week before it', '2027 starts Jan 4']);
  fireEvent.click(screen.getByRole('button', { name: 'About High-intent lives a week' }));
  expect(facts()[0]).toMatch(/^High-intent lives a week: 950/);
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Import ▸' }));
  expect(onType).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'About the 2027 targets' }));
  expect(facts().join(' ')).not.toMatch(/2027 to date sums/);
});

test('December: a member who cannot import gets the line without the link; a label-only Ramp row reads as a ramp week; no plan row, no line', () => {
  const { unmount } = render(<TargetsStrip monday={december({ can_decide: false })} onType={jest.fn()} />);
  expect(lines('week')[1]).toBe('Fortune 500 reached · no list yet');
  unmount();
  render(<TargetsStrip monday={monday({ target: { label: 'Ramp', quarter: 'Dec 2026', phase: null }, gauges: DEC }, { to_date: { ...TO_DATE, plan: { starts: null, ramp_weeks: 0 } } })} />);
  expect([document.querySelector('[data-dials="year"]'), document.querySelector('[data-year-starts]')]).toEqual([null, null]);
  expect(lines('week')[0]).toBe('High-intent lives · not started');
});

test('January, everything targeted: six dials and six, no line anywhere', () => {
  const full = (g, i) => ({ ...g, actual: 10 + i, target: 20, pct: 50, colour: 'amber', text: null, basis_unmatched: false });
  render(<TargetsStrip monday={monday({ week_start: '2027-01-11', gauges: GAUGES.map(full) }, { to_date: { ...TO_DATE, gauges: TO_DATE.gauges.map(full) } })} />);
  expect(within(screen.getByRole('list', { name: 'Gauges, week of Jan 11' })).getAllByRole('listitem')).toHaveLength(6);
  expect(within(screen.getByRole('list', { name: 'Gauges, 2027 to date' })).getAllByRole('listitem')).toHaveLength(6);
  expect([wide('week'), wide('year'), document.querySelectorAll('[data-dial-ring]').length]).toEqual(['6', '6', 12]);
  expect([document.querySelector('[data-not-yet]'), document.querySelector('[data-year-starts]'), document.querySelector('[data-import-list]')]).toEqual([null, null, null]);
  expect(document.querySelector('[data-targets-quarter]').textContent).toBe('Q1 ends Mar 31 · 255K covered lives');
});

test('draws: a ring only with a target over 0 (or a capacity) and a read', () => {
  const d = g => draws(dialOf(g, SETTINGS).state, g);
  expect(GAUGES.map(d)).toEqual([true, true, true, false, false, true]);
  expect(d(none(GAUGES[0]))).toBe(false);
  expect(d({ ...none(GAUGES[2]), actual: 222 })).toBe(true);
  expect(d({ key: 'G1', actual: null, target: 2, colour: 'grey' })).toBe(false);
  expect(d({ ...GAUGES[1], pct: null, colour: 'none', basis_unmatched: true })).toBe(true);
  expect(d({ ...GAUGES[1], target: 0, pct: null, colour: 'none', basis_unmatched: true })).toBe(false);
});

test('D6: no "Also this week", no legend line, no footnote on the page - the legend opens from the header\'s info mark', () => {
  render(<TargetsStrip monday={monday()} />);
  const strip = document.querySelector('[data-targets-strip]');
  expect(strip.textContent).not.toMatch(/Also this week|Green from|Last week|calendar held|bounced|Qualified lives|cap ·/);
  expect(strip.querySelectorAll('p')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'About the 2027 targets' }));
  expect(facts()).toEqual([
    '2027 targets', 'Green from 90 % of the target · amber from 50 % · red under it. The tick on each ring is the green line.', 'This week’s targets: W2 · plan.',
    'Last week is the closed week of Nov 30 as written.', '2027 to date sums the weeks that carry a target in the file.',
    'High-intent lives is not read against its target: the file’s figure was cut on a different basis than Prospector’s tier A and B page views. The owner sets the basis on Settings › Plan.',
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'About the 2027 targets' }));
  expect(document.querySelector('[data-dial-facts]')).toBeNull();
});

test('a dial\'s info mark holds every line the tile printed: the base, last week, the typed measures, the definition', () => {
  const onType = jest.fn();
  render(<TargetsStrip monday={monday()} onType={onType} />);
  expect(document.querySelector('[data-dial-facts]')).toBeNull();
  const open = screen.getByRole('button', { name: 'About Emails delivered this week' });
  expect(open.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(open);
  expect(open.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('dialog', { name: 'About Emails delivered this week' })).toBeTruthy();
  expect(facts()).toEqual([
    'Emails delivered this week: 143 / 300 · 48 % (miss)', 'of 300 cap · 2 bounced · 0 spam', 'Last week: 110 / 150 · 73 % (gap)',
    'Replies 2', 'Accounts emailed 83', 'LinkedIn tasks Not typed · Type ▸', 'Emails delivered this week source.',
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Type ▸' }));
  expect(onType).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(document.querySelector('[data-dial-facts]')).toBeNull();
  expect(weekFacts(GAUGES[0], { last: LAST.gauges[0], settings: SETTINGS, measures: MEASURES })).toEqual(['First meetings a week: 0 / 2 · 0 % (miss)', null, 'calendar held 4, 4 unmatched · Apollo deals not read', null, 'Last week: 0 / 2 · 0 % (miss)', 'First meetings a week source.']);
  expect(weekFacts(GAUGES[1], { last: null, settings: SETTINGS, measures: MEASURES })).toContain('Qualified lives visiting: 310,200 · 14 companies');
  expect(weekFacts(GAUGES[5], { last: null, settings: SETTINGS, measures: MEASURES })).toEqual(['Covered lives under contract: 1,200 / 2,000 · 60 % (gap)', null, 'direct 1,200 · strategic 0', null, null, 'Covered lives signed 0', 'Covered lives under contract source.']);
  expect(weekFacts(GAUGES[2], { last: null, settings: SETTINGS, measures: MEASURES })[7]).toBe('LinkedIn tasks Not typed');
});

test('a member who cannot type sees "Not typed" with no Type link', () => {
  render(<TargetsStrip monday={monday({}, { can_decide: false })} onType={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'About Emails delivered this week' }));
  expect(facts()).toContain('LinkedIn tasks Not typed');
  expect(screen.queryByRole('button', { name: 'Type ▸' })).toBeNull();
});

test('no target row: lines saying "no target", no ring; Emails fills against the week\'s capacity in the accent', () => {
  render(<TargetsStrip monday={monday({ target: null, gauges: GAUGES.map(none).map(g => (g.key === 'G3' ? { ...g, actual: 222 } : g)) }, { target: null, gauges: GAUGES.map(none), to_date: null })} />);
  expect(lines('week')).toEqual(['First meetings · no target', 'High-intent lives · no target', 'Fortune 500 reached · no list yet', 'Strategic partners · no target', 'Covered lives · no target']);
  expect([document.querySelectorAll('[data-dial-ring]').length, wide('week')]).toEqual([1, '1']);
  expect([part('G3', 'actual'), part('G3', 'target'), cell('G3').getAttribute('data-dial'), ring('G3').getAttribute('data-fill'), ring('G3').getAttribute('data-tick')]).toEqual(['222', 'of 300 capacity', 'capacity', '74', 'none']);
  expect(ring('G3').querySelectorAll('path')[1].getAttribute('stroke')).toBe(KIT2.accent);
  expect([...document.querySelectorAll('[data-gauge]')].every(c => c.getAttribute('data-colour') === 'none' && !c.querySelector('[data-gauge-word]'))).toBe(true);
  expect([document.querySelector('[data-dials="year"]'), document.querySelector('[data-year-starts]')]).toEqual([null, null]);
  fireEvent.click(screen.getByRole('button', { name: 'About Emails delivered this week' }));
  expect(facts().slice(0, 3)).toEqual(['Emails delivered this week: 222 · no target set', "222 of 300 · week's capacity (30 a day × 2 senders × 5)", '2 bounced · 0 spam']);
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'About the 2027 targets' }));
  expect(facts()[2]).toBe('No target row for this week or the last. The weekly targets come in on Settings › Plan.');
  expect(capacityLine({ actual: 700, cap: 600 }, SETTINGS)).toBe("700 of 600 · week's capacity (60 a day × 2 senders × 5)");
});

test('D2 the year row, a plan week: the dials "2027 to date" in the same box, the year\'s end under covered lives, the quarter line - all the file\'s', () => {
  render(<TargetsStrip monday={monday()} />);
  expect(document.querySelectorAll('[data-targets-box]')).toHaveLength(1);
  expect(screen.getByRole('heading', { level: 3, name: '2027 to date' })).toBeTruthy();
  const row = screen.getByRole('list', { name: 'Gauges, 2027 to date' });
  expect(within(row).getAllByRole('listitem').map(c => c.getAttribute('data-gauge'))).toEqual(['Y1', 'Y2', 'Y4', 'Y5', 'Y6']);
  expect([wide('year'), lines('year')]).toEqual(['5', ['Fortune 500 reached · no list yet']]);
  expect(['Y1', 'Y2', 'Y4', 'Y5', 'Y6'].map(k => cell(k).textContent)).toEqual([
    '11,000of 28,442 · missof 2.4M by Dec 31Covered livesi', '6of 12.8 · missFirst meetingsi',
    '1of 1 · on targetStrategic partnersi', '800,000of 286,440 · basis differsHigh-intent livesi', '930of 1,200 · gapEmails deliveredi',
  ]);
  expect(document.querySelectorAll('[data-gauge-under]')).toHaveLength(1);
  expect(document.querySelector('[data-targets-quarter]').textContent).toBe('Q1 ends Mar 31 · 255K covered lives');
  expect([quarterLine(TO_DATE.quarter), yearEndLine(TO_DATE.year_end)]).toEqual(['Q1 ends Mar 31 · 255K covered lives', 'of 2.4M by Dec 31']);
});

test('G2 grey rule: with the basis not settled the ring draws and the colour does not - on both rows', () => {
  const g2 = { ...GAUGES[1], pct: null, colour: 'none', basis_unmatched: true };
  render(<TargetsStrip monday={monday({ gauges: GAUGES.map(g => (g.key === 'G2' ? g2 : g)) })} />);
  for (const key of ['G2', 'Y5']) {
    expect([cell(key).getAttribute('data-colour'), cell(key).getAttribute('data-dial'), ring(key).getAttribute('data-fill'), ring(key).getAttribute('data-tick')]).toEqual(['none', 'basis', '100', 'none']);
    expect(ring(key).querySelectorAll('path')[1].getAttribute('stroke')).toBe(KIT2.muted);
    expect(cell(key).querySelector('[data-gauge-word]').style.color).toBe('rgb(168, 178, 192)');
  }
  expect(part('G2', 'target')).toBe('of 143,220 · basis differs');
  fireEvent.click(screen.getByRole('button', { name: 'About High-intent lives a week' }));
  expect(facts()[0]).toBe('High-intent lives a week: 235,574 · target 143,220 · basis differs — not read against');
  expect(cell('G1').getAttribute('data-colour')).toBe('red');
});

test('yearFacts: what was summed, from when, what is missing; the to-date columns say so', () => {
  expect(yearFacts(TO_DATE.gauges[1], TO_DATE)).toEqual(['First meetings to date: 6 / 12.8 · 47 % (miss)', null, 'Summed over 4 weeks from Dec 14: the weeks that carry a target in the file. A closed week counts as written.', null, '1 closed week has no stored count, so it adds nothing.', null, null]);
  expect(yearFacts(TO_DATE.gauges[3], TO_DATE).filter(Boolean)).toEqual(['Strategic partners signed: 1 / 1 · 100 % (on target)', 'Read against the file’s to-date figure for this week.']);
  expect(yearFacts(TO_DATE.gauges[0], TO_DATE).slice(-2)).toEqual(['Clients signed in those weeks only; the weekly dial counts every signed client and strategic partner.', 'The file ends Q4 2027 at 2,400,000 covered lives.']);
  expect(yearFacts({ ...TO_DATE.gauges[5], actual: null, target: null, pct: null, colour: 'none', text: 'no target set', weeks: 0, from: null }, TO_DATE).filter(Boolean)).toEqual(['Emails delivered to date: — · no target set', 'No week up to this one carries a target in the file yet.']);
});

test('phone: the info opens as a sheet; a failed read says so; loading says so', () => {
  width = 390;
  const { unmount } = render(<TargetsStrip monday={monday()} />);
  fireEvent.click(screen.getByRole('button', { name: 'About First meetings a week' }));
  expect(document.querySelector('[data-dial-facts]').getAttribute('data-popover-shape')).toBe('sheet');
  unmount();
  const failed = render(<TargetsStrip monday={null} error="Run the migration first" />);
  expect(screen.getByText('Run the migration first')).toBeTruthy();
  expect(document.querySelector('[data-gauge]')).toBeNull();
  failed.unmount();
  render(<TargetsStrip monday={null} />);
  expect(document.querySelector('[data-targets-strip="loading"] .k2-mono').textContent).toBe('Loading…');
});
