import { render, screen, waitFor } from '@testing-library/react';
import TargetsStrip, { againstTarget } from './TargetsStrip';
import { goalsApi } from './goalsApi';

// scorecard-2027-v1 Stage 2 - the "2027 targets" strip: six cells from ONE read of goals/weekly-targets/gauges; each
// prints its actual, "/ target · n % · word", its base and the closed week under it; "No list yet", "Not typed" and a
// week with no target row are states, never a 0 or a blank; the thresholds in the footnote are the settings rows'.
const SETTINGS = { green_pct: 90, amber_pct: 50, red_weeks: 2 };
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
afterEach(() => jest.restoreAllMocks());
const cell = key => document.querySelector(`[data-gauge="${key}"]`);
const part = (key, name) => cell(key).querySelector(`[data-gauge-${name}]`)?.textContent ?? null;

test('six gauges from one read: actual, target and word, the base, the closed week under each', async () => {
  const read = jest.spyOn(goalsApi, 'weeklyGauges').mockResolvedValue(BODY);
  render(<TargetsStrip businessId="b1" />);
  await waitFor(() => expect(cell('G1')).toBeTruthy());
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith('b1');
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
  jest.spyOn(goalsApi, 'weeklyGauges').mockResolvedValue(BODY);
  render(<TargetsStrip businessId="b1" />);
  await waitFor(() => expect(cell('G4')).toBeTruthy());
  expect([part('G4', 'actual'), part('G4', 'target'), part('G4', 'base')]).toEqual(['No list yet', '/ 25', null]);
  expect(cell('G4').getAttribute('data-colour')).toBe('none');
  expect(part('G4', 'last')).toBe('last week No list yet');
  expect(document.querySelector('[data-targets-also]').textContent).toBe('Also this week: Replies 2 · Accounts emailed 83 · LinkedIn tasks Not typed · Covered lives signed 0');
});

test('empty tables: each gauge prints its count beside "no target set", with no colour, and the strip says where targets come in', async () => {
  const none = g => ({ ...g, target: null, pct: null, colour: 'none', text: g.key === 'G4' ? 'No list yet' : 'no target set' });
  jest.spyOn(goalsApi, 'weeklyGauges').mockResolvedValue({ ...BODY, target: null, gauges: GAUGES.map(none), last: { ...BODY.last, target: null, gauges: GAUGES.map(none) } });
  render(<TargetsStrip businessId="b1" />);
  await waitFor(() => expect(cell('G3')).toBeTruthy());
  expect(screen.getByText('week of Dec 7 · to date · no target set')).toBeTruthy();
  expect([part('G3', 'actual'), part('G3', 'target'), part('G3', 'last')]).toEqual(['143', 'no target set', 'last week 143 · no target set']);
  expect([...document.querySelectorAll('[data-gauge]')].every(c => c.getAttribute('data-colour') === 'none')).toBe(true);
  expect(part('G4', 'target')).toBeNull();
  expect(document.querySelector('[data-targets-empty]').textContent).toBe('No target row for this week or the last. The weekly targets come in on Settings › Plan.');
});

test('a failed read says so; againstTarget never prints a share with no target', async () => {
  jest.spyOn(goalsApi, 'weeklyGauges').mockRejectedValue(new Error('Run the migration first'));
  render(<TargetsStrip businessId="b1" />);
  await waitFor(() => expect(screen.getByText('Run the migration first')).toBeTruthy());
  expect(document.querySelector('[data-gauge]')).toBeNull();
  expect(againstTarget({ actual: 5, target: null })).toBe('no target set');
  expect(againstTarget({ actual: null, target: null })).toBeNull();
  expect(againstTarget({ actual: 5, target: 10, pct: 50, colour: 'amber' })).toBe('/ 10 · 50 % · gap');
});
