// node --test api/sales/visitorMetrics.test.mjs  (react-scripts' Jest only runs src/)
// FIX daily-visitor-email-accuracy-v1 - the definitions (R7), the settings and exclusions (R9 / R10), and the guard (R8,
// rulings 1700 choice 5): the Apollo totals are read in visitorMetrics and the pull only, and no line prints the word
// "people" beside a page-view figure. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GLOSSARY, DEFAULTS, mergeSettings, fridayOf, fridayWeekOf, weeklyByFriday, trackingStart, companyFigures, notCountedReason, notCountedLine,
  figuresLine, footnote, pageViews, pageViewsThisWeek, activeWeeks, activeWeeksWord, identifiedPeople, pageViewsSinceStart, pageViewsIn7d, pageViewsAndIdentified, pageViewsInWeek, PAGE_VIEWS_TOTAL_COL, briefLine, BRIEF_LINE, ALWAYS_ON_TAG,
} from '../../src/utils/visitorMetrics.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const grid = (first, counts) => counts.map((count, i) => ({ week_start: new Date(Date.parse(`${first}T12:00:00Z`) + i * 7 * 864e5).toISOString().slice(0, 10), count }));

test('glossary: exactly the five terms, and "Visit" is defined but never shown', () => {
  assert.deepEqual(GLOSSARY.map(g => g.term), ['Page view', 'Visiting company', 'Active week', 'Identified person', 'Visit']);
  assert.deepEqual(GLOSSARY.filter(g => g.shown === false).map(g => g.id), ['visit']);
  for (const g of GLOSSARY.filter(x => x.shown !== false)) assert.ok(!/\bpeople\b/i.test(g.means), g.term);
});

test('fridayOf / fridayWeekOf: a rolling bucket is filed under the Friday week it overlaps most, after the first-visit cut', () => {
  assert.equal(fridayOf('2026-10-16'), '2026-10-16');
  assert.equal(fridayOf('2026-10-22'), '2026-10-16');
  assert.equal(fridayOf('2026-10-15'), '2026-10-09');
  assert.equal(fridayWeekOf({ week_start: '2026-10-16' }), '2026-10-16');
  assert.equal(fridayWeekOf({ week_start: '2026-10-17' }), '2026-10-16', 'Sat start: 6 of 7 days in the Oct 16 week');
  assert.equal(fridayWeekOf({ week_start: '2026-10-14' }), '2026-10-16', 'Wed start: 5 of 7 days in the Oct 16 week');
  assert.equal(fridayWeekOf({ week_start: '2026-10-11' }), '2026-10-09', 'Sun start, no first visit known: the earlier week');
  assert.equal(fridayWeekOf({ week_start: '2026-10-11' }, { first_visit: '2026-10-16' }), '2026-10-16', 'first seen Oct 16: its page views cannot predate it');
  assert.equal(fridayWeekOf({ week_start: '2026-10-10' }, { first_visit: '2026-10-16', last_visit: '2026-12-08' }), '2026-10-16');
});

test('trackingStart: the earliest Friday week with a page view, the fallback only when no row has one', () => {
  const rows = [
    { pulled_on: '2026-10-23', first_visit: '2026-10-17', last_visit: '2026-10-22', weekly: grid('2026-10-04', [0, 4, 2]) },
    { pulled_on: '2026-12-09', first_visit: '2026-10-26', last_visit: '2026-12-08', weekly: grid('2026-10-16', [0, 3, 1]) },
  ];
  assert.equal(trackingStart(rows), '2026-10-16');
  assert.equal(trackingStart([{ pulled_on: '2026-12-09', weekly: grid('2026-10-16', [0, 0]) }]), DEFAULTS.tracking_start_fallback);
  assert.equal(trackingStart([], { tracking_start_fallback: '2027-01-01' }), '2027-01-01');
});

test('companyFigures: this week, since start, active a of b, identified, always-on - the newest pull wins a week', () => {
  const old = { pulled_on: '2026-11-04', first_visit: '2026-10-17', last_visit: '2026-11-03', visits_7d: 5, weekly: grid('2026-10-16', [16, 21, 2]) };
  const newest = { pulled_on: '2026-12-09', first_visit: '2026-10-17', last_visit: '2026-12-08', visits_7d: 9, weekly: grid('2026-09-11', [0, 0, 0, 0, 0, 16, 21, 21, 19, 20, 14, 18, 9]) };
  const f = companyFigures([old, newest], { start: '2026-10-16', identified: 2, alwaysOn: true });
  assert.deepEqual(f, { this_week: 9, since_start: 138, start: '2026-10-16', active_weeks: 8, weeks_total: 8, identified: 2, always_on: true });
  assert.equal(weeklyByFriday([old, newest]).get('2026-10-30'), 21, 'Oct 30: the newest pull says 21, the Nov 4 pull had seen 2 so far');
  assert.equal(figuresLine(f), 'Page views: 9 this week · 138 since Oct 16 · active 8 of 8 weeks · identified people: 2');
  const quiet = companyFigures([{ pulled_on: '2026-12-09', visits_7d: 2, weekly: grid('2026-10-16', [0, 3, 1, 1, 2, 3, 0, 2]) }], { start: '2026-10-16' });
  assert.deepEqual([quiet.since_start, quiet.active_weeks, quiet.weeks_total, quiet.identified, quiet.always_on], [12, 6, 8, 0, false]);
  assert.deepEqual(companyFigures([], { start: '2026-10-16' }), { this_week: 0, since_start: 0, start: '2026-10-16', active_weeks: 0, weeks_total: 0, identified: 0, always_on: false });
  assert.equal(figuresLine(f, { ...DEFAULTS, week_days: 10 }).split(' · ')[0], 'Page views: 9 in the last 10 days');
});

test('activeWeeks: the one count - Friday weeks since the start with a page view; companyFigures reads the same function', () => {
  const rows = [
    { pulled_on: '2026-11-24', first_visit: '2026-10-16', last_visit: '2026-11-23', weekly: [{ week_start: '2026-10-11', count: 4 }, { week_start: '2026-11-12', count: 0 }, { week_start: '2026-11-19', count: 2 }] },
    { pulled_on: '2026-12-02', weekly: [{ week_start: '2026-11-20', count: 5 }, { week_start: '2026-11-27', count: 1 }] },
  ];
  assert.equal(activeWeeks(rows, '2026-10-16'), 3, 'Oct 16 (after the first-visit cut), Nov 20, Nov 27; the empty week is not active');
  assert.equal(activeWeeks(rows, '2026-11-20'), 2);
  assert.equal(activeWeeks(rows), 3);
  assert.equal(activeWeeks([], '2026-10-16'), 0);
  assert.equal(companyFigures(rows, { start: '2026-10-16' }).active_weeks, activeWeeks(rows, '2026-10-16'));
});

test('pageViewsInWeek: the one visiting-company test - a first pull adds its whole total, a later pull its step', () => {
  const row = (pulled_on, total, visits_7d = 1) => ({ pulled_on, [PAGE_VIEWS_TOTAL_COL]: total, visits_7d });
  const week = from => d => d >= from && d < new Date(Date.parse(`${from}T12:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10);
  const rows = [row('2026-11-10', 5), row('2026-11-12', 9), row('2026-11-19', 9), row('2026-11-24', 12)];
  assert.equal(pageViewsInWeek(rows, week('2026-11-09')), 9, 'the first pull steps from nothing (5), the second adds 4');
  assert.equal(pageViewsInWeek(rows, week('2026-11-16')), 0, 'a pull that added nothing: not a visiting company that week');
  assert.equal(pageViewsInWeek(rows, week('2026-11-23')), 3);
  assert.equal(pageViewsInWeek([row('2026-11-12', 2)], week('2026-11-09')), 2, 'seen once: a visiting company in the week of its one pull');
  assert.equal(pageViewsInWeek([row('2026-11-12', 2)], week('2026-11-16')), 0);
  assert.equal(pageViewsInWeek([row('2026-11-12', null, 4)], week('2026-11-09')), 4, 'a first pull with no stored total adds its 7-day figure');
  assert.equal(pageViewsInWeek([], week('2026-11-09')), 0);
});

test('settings (R9) and exclusions (R10): code defaults when the row is absent, one key overrides one thing', () => {
  assert.deepEqual(mergeSettings(null), DEFAULTS);
  assert.deepEqual(mergeSettings({ week_days: 'x', tracking_start_fallback: 'Oct 16', footnote: ' ' }), DEFAULTS);
  const s = mergeSettings({ footnote: 'Page loads. Since {start}.', exclusions: [{ domain: 'groww.in', reason: 'contractor' }, { reason: 'no key' }] });
  assert.equal(s.identified_note, DEFAULTS.identified_note);
  assert.deepEqual(s.exclusions, [{ domain: 'groww.in', reason: 'contractor' }]);
  assert.equal(notCountedReason(null, { company_key: 'groww', domain: 'groww.in' }, s), 'excluded: contractor');
  assert.equal(notCountedReason('non_us', { company_key: 'groww', domain: 'groww.in' }, s), 'excluded: contractor');
  assert.equal(notCountedReason('non_us', { company_key: 'saison' }), 'outside the US');
  assert.equal(notCountedReason('partner_kind', {}), 'partner track');
  for (const r of [null, 'low_intent', 'under_500', 'size_unknown', 'country_unknown', 'upside']) assert.equal(notCountedReason(r, {}), null, String(r));
  assert.equal(notCountedLine([null, 'outside the US', 'partner track', 'outside the US']), '3 companies not counted (2 outside the US · 1 partner track)');
  assert.equal(notCountedLine(['partner track']), '1 company not counted (1 partner track)');
  assert.equal(notCountedLine([null, null]), null);
  assert.equal(footnote({ start: '2026-10-16', lastAdded: '2026-11-13' }, s), 'Page loads. Since Oct 16. Identified people are the ones on our Apollo visitor list (last added Nov 13); Apollo may know more.');
});

test('the words: the footnote carries the computed dates, and "people" only as "identified people" or in the footnote', () => {
  const note = footnote({ start: '2026-10-16', lastAdded: '2026-11-13' });
  assert.equal(note, 'Page views, not people. Apollo matches visits to a company by its network and can’t count individuals unless it identifies them. Tracking started Oct 16. Identified people are the ones on our Apollo visitor list (last added Nov 13); Apollo may know more.');
  assert.match(footnote({ start: '2026-10-16', lastAdded: null, excluded: 2 }), /last added never\); Apollo may know more\. Excluded 2 companies on the exclusions list\.$/);
  assert.equal(pageViews(1), '1 page view');
  assert.equal(pageViews(1234), '1,234 page views');
  assert.equal(pageViewsThisWeek(0), 'no page views this week');
  assert.equal(pageViewsThisWeek(3), '3 page views this week');
  assert.equal(activeWeeksWord(1), '1 active week');
  assert.equal(identifiedPeople(0), 'identified people: 0');
  assert.equal(ALWAYS_ON_TAG, 'always-on · no decision maker identified');
  assert.equal(pageViewsSinceStart({ unique_visitors_7d: 138 }), 138);
  assert.equal(pageViewsSinceStart({ [PAGE_VIEWS_TOTAL_COL]: 7 }), 7);
  assert.equal(pageViewsIn7d(1234), '1,234 in 7 d');
  assert.equal(pageViewsAndIdentified(15, 0), 'page views 15 · identified people 0');
  assert.equal(BRIEF_LINE.exec(`${briefLine('1,204')} · pages /about`)[1], '1,204');
  for (const s of [pageViews(3), pageViewsThisWeek(3), activeWeeksWord(3), pageViewsIn7d(3), briefLine(3)]) assert.ok(!/\bpeople\b|\bvisits?\b/i.test(s), s);
});

// --- R8: the guard -----------------------------------------------------------------------------------------------------
const SKIP = /(\.test\.(js|mjs)$|\/testing\/|\/__tests__\/|Fixture\.js$|\.fixture\.js$)/;
function sources(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) sources(rel, out);
    else if (/\.(js|mjs)$/.test(e.name) && !SKIP.test(rel)) out.push(rel);
  }
  return out;
}
const FILES = [...sources('src'), ...sources('api')];
const TOTALS = /unique_visitors\w*|total_visits|seven_day_count/g;
// Free: the definitions, their loader, and the pull that stores the fields.
const FREE = new Set(['src/utils/visitorMetrics.js', 'api/sales/visitorMetrics.js', 'api/sales/visitRules.js', 'api/sales/visitPull.js']);
test('R8 guard: unique_visitors* / total_visits / seven_day_count are read in visitorMetrics and the pull only', () => {
  const seen = {};
  for (const f of FILES) {
    const n = (fs.readFileSync(path.join(ROOT, f), 'utf8').match(TOTALS) || []).length;
    if (n && !FREE.has(f)) seen[f] = n;
  }
  assert.deepEqual(seen, {}, 'an Apollo total is read outside visitorMetrics and the pull: read it through src/utils/visitorMetrics.js instead');
});

// A printed line that names a page-view figure and the word "people". Code is stripped first (${…}, identifiers with
// _ or ., route paths), so only the words a reader sees are tested; "identified people" (either word order) and the
// footnote's "not people" are the allowed phrases.
const FIGURE = /\b(page views?|visits?|7 d)\b/i, PEOPLE = /\bpeople\b/i;
const ALLOWED_LINES = [
  ['src/utils/visitorMetrics.js', 'Page views, not people.'],
  ['src/utils/visitorMetrics.js', 'this is the only place that reads it, and it is page views, not people'],
  ['src/components/salesAnalytics/goals/VisitorMetricsNote.js', 'page views, not people'],
  ['api/sales/composeLint.js', 'is a count of page views, not people'],
  ['api/sales/composeRoutes.js', 'never people: write "97 page views"'],
  ['api/sales/scoutEntities.js', "People heat (email engagement + the company's website visits"],
  ['api/sales/targetsRoutes.js', 'runs, visits and people must be lists'],
  // a campaign's columns: the people it emailed and the companies that visited after are two counts, neither a page view
  ['api/sales/scoutTools.js', 'The campaign list (Apollo sequences we sent)'],
];
const printed = line => line.replace(/\$\{[^}]*\}/g, ' ').replace(/\S*\/\S*/g, ' ').replace(/[A-Za-z_$][\w$]*(?:[._][\w$]+)+/g, ' ').replace(/identified people|people identified|not people/gi, ' ');
test('R8 guard: the word "people" is never printed beside a page-view figure, except "identified people" and the footnote', () => {
  const hits = [];
  for (const f of FILES) {
    if (!/sales|salesAnalytics|visitorMetrics|scout/i.test(f)) continue;
    fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      if (ALLOWED_LINES.some(([file, part]) => file === f && line.includes(part))) return;
      const literals = (line.match(/`[^`]*`|'[^'\n]*'|"[^"\n]*"|>[^<>{}]+</g) || []).map(printed).filter(s => FIGURE.test(s) && PEOPLE.test(s));
      if (literals.length) hits.push(`${f}:${i + 1} ${literals[0].trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(hits, []);
});
