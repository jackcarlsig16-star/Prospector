import { render, screen, waitFor } from '@testing-library/react';
import TargetsStrip, { againstTarget, trackOf, capacityLine } from './TargetsStrip';
import { KIT2 } from '../../../ui/tokens';

// scorecard-2027-v1 Stage 2 + 3b - the "2027 targets" strip: six cells from the Monday read HomeView hands it (this
// week under this_week, the closed week as the body); each prints its actual, "/ target · n % · word", its base and
// the closed week under it; "No list yet", "Not typed" and a week with no target row are states, never a 0 or a blank;
// the thresholds in the footnote are the settings rows'. Stage 3b: the gauge track over each tile.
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
const BODY = {
  week_start: '2026-12-07', closed: false, today: '2026-12-10', target: { label: 'Actual', quarter: 'History', phase: null }, gauges: GAUGES, measures: MEASURES, settings: SETTINGS,
  last: { week_start: '2026-11-30', closed: true, target: { label: 'Actual' }, measures: MEASURES, gauges: GAUGES.map(g => (g.key === 'G3' ? { ...g, actual: 110, target: 150, pct: 73, colour: 'amber' } : g)) },
};
const monday = (over = {}, lastOver = {}) => { const { last, settings, ...week } = { ...BODY, ...over }; return { ...last, ...lastOver, settings, this_week: week }; };
const cell = key => document.querySelector(`[data-gauge="${key}"]`);
const part = (key, name) => cell(key).querySelector(`[data-gauge-${name}]`)?.textContent ?? null;

test('six gauges from the Monday read: actual, target and word, the base, the closed week under each', async () => {
  render(<TargetsStrip monday={monday()} />);
  await waitFor(() => expect(cell('G1')).toBeTruthy());
  expect(screen.getByRole('heading', { name: '2027 targets' })).toBeTruthy();
  expect(screen.getByText('week of Dec 7 · to date · targets: Actual')).toBeTruthy();
  expect(screen.getAllByRole('listitem').map(c => c.getAttribute('data-gauge'))).toEqual(['G1', 'G2', 'G3', 'G4', 'G5', 'G6']);
  expect([part('G3', 'actual'), part('G3', 'target'), part('G3', 'base'), part('G3', 'last')]).toEqual(['143', '/ 300 · 48 % · miss', 'of 300 cap · 2 bounced · 0 spam', 'last week 110 / 150 · 73 % · gap']);
  expect(cell('G3').getAttribute('data-colour')).toBe('red');
  expect(cell('G3').getAttribute('title')).toBe('Emails delivered this week source.');
  expect([part('G1', 'actual'), part('G1', 'base')]).toEqual(['0', 'calendar held 4, 4 unmatched · Apollo deals not read']);
  expect([part('G2', 'actual'), part('G2', 'target'), part('G2', 'base'), part('G2', 'under')]).toEqual(['235,574', '/ 143,220 · 164 % · on target', '11 companies · 1 unknown headcount', 'Qualified lives visiting: 310,200 · 14 companies']);
  expect(document.querySelectorAll('[data-gauge-under]').length).toBe(1);
  expect([part('G5', 'target'), part('G6', 'base')]).toEqual(['/ 0 · not started', 'direct 1,200 · strategic 0']);
  expect(document.querySelector('[data-targets-rule]').textContent).toBe("Green from 90 % of the week's target · amber from 50 % · red under it. Last week is the closed week of Nov 30 as written.");
  expect(document.querySelector('[data-targets-empty]')).toBeNull();
});

test('"No list yet" and "Not typed" are states, never a 0', async () => {
  render(<TargetsStrip monday={monday()} />);
  await waitFor(() => expect(cell('G4')).toBeTruthy());
  expect([part('G4', 'actual'), part('G4', 'target'), part('G4', 'base')]).toEqual(['No list yet', '/ 25', null]);
  expect(cell('G4').getAttribute('data-colour')).toBe('none');
  expect(part('G4', 'last')).toBe('last week No list yet');
  expect(document.querySelector('[data-targets-also]').textContent).toBe('Also this week: Replies 2 · Accounts emailed 83 · LinkedIn tasks Not typed · Covered lives signed 0');
});

test('empty tables: each gauge prints its count beside "no target set", with no colour, and the strip says where targets come in', async () => {
  const none = g => ({ ...g, target: null, pct: null, colour: 'none', text: g.key === 'G4' ? 'No list yet' : 'no target set' });
  render(<TargetsStrip monday={monday({ target: null, gauges: GAUGES.map(none) }, { target: null, gauges: GAUGES.map(none) })} />);
  await waitFor(() => expect(cell('G3')).toBeTruthy());
  expect(screen.getByText('week of Dec 7 · to date · no target set')).toBeTruthy();
  expect([part('G3', 'actual'), part('G3', 'target'), part('G3', 'last')]).toEqual(['143', 'no target set', 'last week 143 · no target set']);
  expect([...document.querySelectorAll('[data-gauge]')].every(c => c.getAttribute('data-colour') === 'none')).toBe(true);
  expect(part('G4', 'target')).toBeNull();
  expect(document.querySelector('[data-targets-empty]').textContent).toBe('No target row for this week or the last. The weekly targets come in on Settings › Plan.');
});

test('a failed read says so; againstTarget never prints a share with no target', async () => {
  render(<TargetsStrip monday={null} error="Run the migration first" />);
  await waitFor(() => expect(screen.getByText('Run the migration first')).toBeTruthy());
  expect(document.querySelector('[data-gauge]')).toBeNull();
  expect(againstTarget({ actual: 5, target: null })).toBe('no target set');
  expect(againstTarget({ actual: null, target: null })).toBeNull();
  expect(againstTarget({ actual: 5, target: 10, pct: 50, colour: 'amber' })).toBe('/ 10 · 50 % · gap');
});

const track = key => cell(key).querySelector('[data-gauge-track]');
const fill = key => track(key).querySelector('.tg-fill');
const mark = key => track(key).querySelector('.tg-mark');

test('3b the fill is actual ÷ target in the gauge\'s colour, capped at the end of the track; role=img carries the line', () => {
  render(<TargetsStrip monday={monday()} />);
  expect([fill('G3').style.width, track('G3').getAttribute('data-fill')]).toEqual([`${(143 / 300) * 100}%`, '48']);
  expect(fill('G3')).toHaveStyle({ background: KIT2.bad });
  expect(fill('G6')).toHaveStyle({ width: '60%', background: KIT2.gap });
  expect(fill('G2')).toHaveStyle({ width: '100%', background: KIT2.good });
  expect(part('G2', 'target')).toBe('/ 143,220 · 164 % · on target');
  expect(screen.getByRole('img', { name: '/ 300 · 48 % · miss' })).toBe(track('G3'));
  expect(screen.getAllByRole('img')).toHaveLength(5);
  expect(trackOf({ key: 'G1', actual: -3, target: 2, colour: 'red' }, SETTINGS).fill).toBe(0);
  expect(trackOf({ key: 'G1', actual: 9, target: 2, colour: 'green' }, SETTINGS).fill).toBe(100);
});

test('3b the mark sits at the settings row\'s green share, on every track with a target and never for amber', () => {
  const { unmount } = render(<TargetsStrip monday={monday()} />);
  expect(['G1', 'G2', 'G3', 'G5', 'G6'].map(k => [mark(k).style.left, track(k).getAttribute('data-mark')])).toEqual(Array(5).fill(['90%', '90']));
  expect(cell('G3').querySelectorAll('.tg-mark')).toHaveLength(1);
  unmount();
  render(<TargetsStrip monday={monday({ settings: { ...SETTINGS, green_pct: 75 } })} />);
  expect(mark('G6').style.left).toBe('75%');
  expect(trackOf(GAUGES[5], { ...SETTINGS, green_pct: 120 }).mark).toBe(100);
});

test('3b grey = a target exists and nothing is counted: an empty track with its mark', () => {
  const waiting = GAUGES.map(g => (g.key === 'G1' ? { ...g, actual: null, pct: null, colour: 'grey' } : g));
  render(<TargetsStrip monday={monday({ gauges: waiting })} />);
  expect([fill('G1').style.width, fill('G5').style.width]).toEqual(['0%', '0%']);
  expect([mark('G1').style.left, mark('G5').style.left]).toEqual(['90%', '90%']);
  expect(track('G5').getAttribute('aria-label')).toBe('/ 0 · not started');
});

test('3b Emails with no target fills against the week\'s capacity in the accent, with no mark and the capacity line', () => {
  const none = g => ({ ...g, target: null, pct: null, colour: 'none', text: g.key === 'G4' ? 'No list yet' : 'no target set' });
  render(<TargetsStrip monday={monday({ target: null, gauges: GAUGES.map(none).map(g => (g.key === 'G3' ? { ...g, actual: 222 } : g)) })} />);
  expect(fill('G3')).toHaveStyle({ width: '74%', background: KIT2.accent });
  expect(mark('G3')).toBeNull();
  expect(track('G3').getAttribute('data-mark')).toBe('none');
  const line = "222 of 300 · week's capacity (30 a day × 2 senders × 5)";
  expect(track('G3').getAttribute('aria-label')).toBe(line);
  expect([part('G3', 'capacity'), part('G3', 'target')]).toEqual([line, 'no target set']);
  expect(part('G3', 'base')).toBe('2 bounced · 0 spam');
  expect(cell('G3').textContent).not.toMatch(/daily cap/);
  expect(capacityLine({ actual: 700, cap: 600 }, SETTINGS)).toBe("700 of 600 · week's capacity (60 a day × 2 senders × 5)");
  expect(trackOf({ key: 'G3', actual: 700, cap: 600, target: null }, SETTINGS).fill).toBe(100);
});

test('3b no target or no source elsewhere: the dotted rule, no track', () => {
  const none = g => ({ ...g, target: null, pct: null, colour: 'none', text: g.key === 'G4' ? 'No list yet' : 'no target set' });
  const { unmount } = render(<TargetsStrip monday={monday({ target: null, gauges: GAUGES.map(none) })} />);
  expect(['G1', 'G2', 'G4', 'G5', 'G6'].every(k => cell(k).querySelector('[data-gauge-rule]') && !track(k))).toBe(true);
  expect(screen.getAllByRole('img')).toHaveLength(1);
  expect(document.querySelectorAll('[data-gauge-capacity]')).toHaveLength(1);
  unmount();
  render(<TargetsStrip monday={monday()} />);
  expect(cell('G4').querySelector('[data-gauge-rule]')).toBeTruthy();
  expect(track('G4')).toBeNull();
  expect(document.querySelector('[data-gauge-capacity]')).toBeNull();
  expect(trackOf({ key: 'G3', actual: null, cap: 300, target: null }, SETTINGS)).toBeNull();
});

// home-top-visiting-v1 + G2 basis state (rulings Dec 12 9:45 AM, Part 1)
test('G2 with its basis not settled: the actual, the target said as not read against, the dotted rule, no colour, one footnote line', () => {
  const g2 = { ...GAUGES[1], pct: null, colour: 'none', basis_unmatched: true };
  const gauges = GAUGES.map(g => (g.key === 'G2' ? g2 : g));
  render(<TargetsStrip monday={monday({ gauges }, { gauges })} />);
  expect(part('G2', 'actual')).toBe('235,574');
  expect(part('G2', 'target')).toBe('target 143,220 · basis differs — not read against');
  expect(cell('G2').querySelector('[data-gauge-target]').getAttribute('data-basis')).toBe('unmatched');
  expect(cell('G2').querySelector('[data-gauge-target]').style.color).toBe('rgb(168, 178, 192)');
  expect(cell('G2').getAttribute('data-colour')).toBe('none');
  expect(cell('G2').querySelector('[data-gauge-rule]')).toBeTruthy();
  expect(cell('G2').querySelector('[data-gauge-track]')).toBeNull();
  expect(trackOf(g2, SETTINGS)).toBeNull();
  expect(againstTarget(g2)).toBe('target 143,220 · basis differs — not read against');
  expect(part('G2', 'last')).toBe('last week 235,574 · target 143,220 · basis differs — not read against');
  expect(cell('G2').querySelector('[data-gauge-last]').style.color).toBe('rgb(168, 178, 192)');
  expect(document.querySelectorAll('[data-targets-basis]').length).toBe(1);
  expect(document.querySelector('[data-targets-basis]').textContent).toMatch(/^High-intent lives is not read against its target/);
  expect(cell('G1').getAttribute('data-colour')).toBe('red');
});

test('G2 with its basis typed: no footnote line, the colour is back', () => {
  render(<TargetsStrip monday={monday()} />);
  expect(document.querySelector('[data-targets-basis]')).toBeNull();
  expect(part('G2', 'target')).toBe('/ 143,220 · 164 % · on target');
});
