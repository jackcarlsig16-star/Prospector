// FIX daily-visitor-email-accuracy-v1 R7 - every website-visit figure any surface prints is defined here once: the
// words, the computation and the footnote. Pure (no imports), so the server (api/sales/visitorMetrics.js adds the
// loader) and the React app read the same file. A new reason the numbers are off = change one definition here.
//
// What Apollo gives us (per company, per pull): seven_day_count (stored as web_visits.visits_7d), an all-time total it
// also reports as unique_visitors (stored in the misnamed column unique_visitors_7d - a page-view total, never people),
// and 13 weekly buckets (web_visits.weekly). Nothing here is a count of people except the identified-people count.

// R12: the five terms. No surface uses another word for these; `shown: false` = defined so nobody prints it.
export const GLOSSARY = [
  { id: 'page_view', term: 'Page view', means: 'one page loaded on our site.' },
  { id: 'visiting_company', term: 'Visiting company', means: 'a US employer Apollo matched to at least one page view. Partners, companies outside the US and our own or contractor traffic are left out.' },
  { id: 'active_week', term: 'Active week', means: 'a week (Apollo’s, starting Friday) in which a company had at least one page view.' },
  { id: 'identified_person', term: 'Identified person', means: 'someone Apollo can name; the only Apollo number that counts individuals.', source: 'people on our Apollo visitor list' },
  { id: 'visit', term: 'Visit', means: 'one person’s browsing session, pages under 30 minutes apart. Apollo cannot measure it.', shown: false },
];

// R9: the tunables. A workspace overrides any of them in sales_settings.visitor_filters.visitor_metrics (jsonb, no
// migration); absent = these. {start} and {last_added} are filled from the data, never typed.
export const SETTINGS_KEY = 'visitor_metrics';
export const DEFAULTS = {
  footnote: 'Page views, not people. Apollo matches visits to a company by its network and can’t count individuals unless it identifies them. Tracking started {start}.',
  identified_note: 'Identified people are the ones on our Apollo visitor list (last added {last_added}); Apollo may know more.',
  tracking_start_fallback: '2026-10-16',
  week_days: 7,
  // R10: [{ company_key | domain, reason }] - empty until visitor-exclusions-v1 fills it.
  exclusions: [],
};
export function mergeSettings(row) {
  const r = row && typeof row === 'object' && !Array.isArray(row) ? row : {};
  const text = k => (typeof r[k] === 'string' && r[k].trim() ? r[k] : DEFAULTS[k]);
  return {
    footnote: text('footnote'), identified_note: text('identified_note'),
    tracking_start_fallback: /^\d{4}-\d{2}-\d{2}$/.test(r.tracking_start_fallback || '') ? r.tracking_start_fallback : DEFAULTS.tracking_start_fallback,
    week_days: Number.isInteger(r.week_days) && r.week_days > 0 ? r.week_days : DEFAULTS.week_days,
    exclusions: Array.isArray(r.exclusions) ? r.exclusions.filter(x => x && (x.company_key || x.domain)) : [],
  };
}

const DAY = 864e5;
const at = day => Date.parse(`${String(day).slice(0, 10)}T12:00:00Z`);
const ymd = ms => new Date(ms).toISOString().slice(0, 10);
const num = n => Number(n || 0).toLocaleString('en-US');
export const mdWord = day => (day ? new Date(at(day)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null);
export const fridayOf = day => ymd(at(day) - ((new Date(at(day)).getUTCDay() + 2) % 7) * DAY);

// Apollo's weekly buckets are 7 days from an anchor that moves with the pull's date, so a stored bucket can start on
// any weekday. It is filed under the Friday-start week it overlaps most, after it is cut to the days the row says the
// company was on the site (first_visit .. last_visit): a bucket "starting Oct 11" on a company first seen Oct 16 holds
// page views from Oct 16 on, not from a week before tracking existed.
export function fridayWeekOf(bucket, row = {}) {
  const start = at(bucket.week_start), end = start + 6 * DAY;
  let a = row.first_visit ? Math.max(start, at(row.first_visit)) : start, b = row.last_visit ? Math.min(end, at(row.last_visit)) : end;
  if (b < a) { a = start; b = end; }
  const first = at(fridayOf(ymd(a))), next = first + 7 * DAY;
  return ymd(b - next + DAY > next - a ? next : first);
}

const newestFirst = rows => [...(rows || [])].sort((x, y) => String(y.pulled_on).localeCompare(String(x.pulled_on)) || String(y.seen_to || '').localeCompare(String(x.seen_to || '')));
// One company's pull rows -> Map(Friday week start -> page views). Each row reports up to 13 weeks; the newest pull
// that reports a week wins (a week's count can still grow between pulls).
export function weeklyByFriday(rows) {
  const out = new Map();
  for (const r of newestFirst(rows)) {
    const own = new Map();
    for (const w of Array.isArray(r.weekly) ? r.weekly : []) { const k = fridayWeekOf(w, r); own.set(k, (own.get(k) || 0) + (Number(w.count) || 0)); }
    for (const [k, n] of own) if (!out.has(k)) out.set(k, n);
  }
  return out;
}

// The day tracking began: the earliest Friday week with a page view on any row; the fallback only when no row has one.
export function trackingStart(rows, settings = DEFAULTS) {
  let first = null;
  for (const r of rows || []) for (const w of Array.isArray(r.weekly) ? r.weekly : []) {
    if (!(Number(w.count) > 0)) continue;
    const k = fridayWeekOf(w, r);
    if (!first || k < first) first = k;
  }
  return first || settings.tracking_start_fallback;
}

const weeksSince = (rows, start) => [...weeklyByFriday(rows)].filter(([k]) => !start || k >= start);
// The ONE active-weeks count (the email, the pages and the qualification score's repeat points all read it): Friday
// weeks since the tracking start in which the company had a page view.
export const activeWeeks = (rows, start = null) => weeksSince(rows, start).filter(([, c]) => c > 0).length;

// The figures for ONE company. rows = its web_visits rows (any number; the newest gives "this week"); identified =
// the stored identified-people count (qual_parts.people.count); alwaysOn = the stored qual_always_on flag (one rule,
// qualification.js); asOf = the day the figures are read for (default: the newest pull).
export function companyFigures(rows, { start, identified = 0, alwaysOn = false, asOf = null } = {}) {
  const newest = newestFirst(rows)[0] || null;
  const weeks = weeksSince(rows, start);
  const to = asOf || newest?.pulled_on || null;
  return {
    this_week: Number(newest?.visits_7d) || 0,
    since_start: weeks.reduce((n, [, c]) => n + c, 0),
    start: start || null,
    active_weeks: weeks.filter(([, c]) => c > 0).length,
    weeks_total: start && to ? Math.max(0, Math.round((at(fridayOf(to)) - at(start)) / (7 * DAY)) + 1) : weeks.length,
    identified: Number(identified) || 0,
    always_on: !!alwaysOn,
  };
}

// R10 + R12/R13: is this a visiting company? -> null (yes) or the reason it is not counted. gateReason = the stored
// qualification gate reason (qual_reason); company = { company_key, domain }.
export const NOT_COUNTED_WORD = { non_us: 'outside the US', partner_kind: 'partner track' };
export function notCountedReason(gateReason, company = {}, settings = DEFAULTS) {
  const ex = (settings.exclusions || []).find(x => (x.company_key && x.company_key === company.company_key) || (x.domain && company.domain && x.domain === company.domain));
  if (ex) return `excluded: ${ex.reason || 'on the exclusions list'}`;
  return NOT_COUNTED_WORD[gateReason] || null;
}
// "3 companies not counted (2 outside the US · 1 partner track)" - null when none.
export function notCountedLine(reasons) {
  const list = (reasons || []).filter(Boolean);
  if (!list.length) return null;
  const by = new Map();
  for (const r of list) by.set(r, (by.get(r) || 0) + 1);
  return `${num(list.length)} ${list.length === 1 ? 'company' : 'companies'} not counted (${[...by].map(([r, n]) => `${n} ${r}`).join(' · ')})`;
}

// The words. Every surface prints a figure through one of these, label and value together.
export const PAGE_VIEWS_HEAD = 'Page views';
export const PAGE_VIEWS_7D_HEAD = 'Page views (7 d)';
export const PAGE_VIEWS_APOLLO_HEAD = 'Page views (Apollo)';
export const PAGE_VIEWS_WEEK_TILE = 'page views, this week';
export const ACTIVE_WEEKS_HEAD = 'Active weeks';
export const IDENTIFIED_HEAD = 'Identified people';
export const ALWAYS_ON_TAG = 'always-on · no decision maker identified';
export const pageViews = n => `${num(n)} page view${Number(n) === 1 ? '' : 's'}`;
export const pageViews7d = n => `${pageViews(n)} in 7 days`;
export const pageViewsThisWeek = n => (Number(n) > 0 ? `${pageViews(n)} this week` : 'no page views this week');
// The all-time total Apollo reports per company, stored in web_visits.unique_visitors_7d; this is the only place that
// reads it, and it is page views, not people.
export const PAGE_VIEWS_TOTAL_COL = 'unique_visitors_7d';
export const pageViewsSinceStart = row => Number(row?.[PAGE_VIEWS_TOTAL_COL] ?? 0);
export const pageViewsIn7d = n => `${num(n)} in 7 d`;
// One company's pull rows -> what each pull added, newest first: [{ row, views, span, since }]. views = the step in
// the all-time total from the pull before it (span 'day' when that pull was the day before, else 'days' since it).
// The oldest row given has no pull before it, so it carries its own 7-day figure (span 'week'). The rolling 7-day
// count is never differenced: it also drops the day that left the window.
export function pullPageViews(rows) {
  const list = newestFirst(rows);
  return list.map((row, i) => {
    const prev = list[i + 1];
    if (!prev) return { row, views: row.visits_7d == null ? null : Number(row.visits_7d), span: 'week', since: null };
    return { row, views: Math.max(0, pageViewsSinceStart(row) - pageViewsSinceStart(prev)), span: at(row.pulled_on) - at(prev.pulled_on) <= DAY ? 'day' : 'days', since: prev.pulled_on };
  });
}
// The page views a company added inside a week (inWeek = a test on a pull's day): the steps of the pulls dated in it.
// rows = EVERY pull of the company: its first pull steps from nothing, so it adds its whole stored total (its 7-day
// figure when the row carries no total). Above 0 = a visiting company that week - the ONE test the High-intent lives
// gauge, Home's Visiting companies and the Funnel share.
const firstPullViews = row => pageViewsSinceStart(row) || Number(row.visits_7d) || 0;
export const pageViewsInWeek = (rows, inWeek) => pullPageViews(rows).reduce((n, p) => n + (inWeek(p.row.pulled_on) ? (p.span === 'week' ? firstPullViews(p.row) : p.views) : 0), 0);
export const pullPageViewsWord = p => (p.span === 'day' ? pageViews(p.views) : p.span === 'days' ? `${pageViews(p.views)} since ${mdWord(p.since)}` : `${pageViews(p.views)} in the 7 days before`);
// People heat's company line: the week's page views beside the people identified there in the same window.
export const pageViewsAndIdentified = (views, people) => `page views ${num(views)} · identified people ${num(people)}`;
// The Brief line a draft may cite (companyBrief) and the lint's reader of it (composeLint) - one shape.
export const briefLine = n => `page views in 7 d: ${n}`;
export const BRIEF_LINE = /^page views in 7 d: ([\d,]+)/;
export const activeWeeksWord = n => `${num(n)} active week${Number(n) === 1 ? '' : 's'}`;
export const identifiedPeople = n => `identified people: ${num(n)}`;
// Top visiting's why line: the three facts a tier is read from, in words - never the points they earn.
// size = the qualifier's parts.size ({ employees, band }); bands = { min, largeOver } from its rules.
export function headcountBandWord(size, bands) {
  const n = Number.isFinite(size?.employees) ? size.employees : null;
  const large = n != null ? n > bands.largeOver : size?.band === '10k_plus';
  const known = n != null ? n >= bands.min : large || size?.band === '500_10k';
  return known ? `${num(large ? bands.largeOver : bands.min)}+ staff` : null;
}
export const identifiedWord = n => (Number(n) > 0 ? `${num(n)} identified ${Number(n) === 1 ? 'person' : 'people'}` : 'none identified');
export const visitingWhy = (f, bands) => [headcountBandWord(f.size, bands), `active ${num(f.active_weeks)} of ${num(f.weeks_total)} weeks`, identifiedWord(f.identified)].filter(Boolean).join(' · ');
// "Page views: 9 this week · 138 since Oct 16 · active 8 of 8 weeks · identified people: 0"
export const figuresLine = (f, settings = DEFAULTS) => [
  `Page views: ${num(f.this_week)} ${settings.week_days === 7 ? 'this week' : `in the last ${settings.week_days} days`}`, `${num(f.since_start)} since ${mdWord(f.start) || 'tracking began'}`,
  `active ${num(f.active_weeks)} of ${num(f.weeks_total)} weeks`, identifiedPeople(f.identified),
].join(' · ');
// The footnote every surface that prints a figure carries (once): the page-view sentence, where identified people come
// from (lastAdded = the newest day a person was filed from the list), and the R10 line when anything is excluded.
export function footnote({ start, lastAdded = null, excluded = 0 } = {}, settings = DEFAULTS) {
  return [
    settings.footnote.replace('{start}', mdWord(start) || mdWord(settings.tracking_start_fallback)),
    settings.identified_note.replace('{last_added}', mdWord(lastAdded) || 'never'),
    excluded > 0 ? `Excluded ${num(excluded)} ${excluded === 1 ? 'company' : 'companies'} on the exclusions list.` : null,
  ].filter(Boolean).join(' ');
}
