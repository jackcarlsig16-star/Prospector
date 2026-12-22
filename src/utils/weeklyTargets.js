// scorecard-2027-v1 Stage 1 - the weekly targets file and the gauge rule, pure (the server module api/sales/weeklyTargets.js
// and every screen import this; nothing here reads a table). The CSV's shape is the 2027 sheet's: Week · Week starting ·
// Quarter · sixteen targets · eight "Actual:" columns. A column is matched by its name before any bracketed note, so
// "(30/day each in warm-up…)" may be reworded without the import refusing; a column missing or added is refused by name.
export const TARGET_COLUMNS = [
  ['emails_delivered', 'Emails delivered (30/day each in warm-up, 60/day from Jan 18)'],
  ['linkedin_tasks', 'LinkedIn tasks (15/day each)'],
  ['new_employers_reached', 'New employers reached (500+ staff)'],
  ['seif_new_employers', 'Seif target: new employers (20K/yr)'],
  ['fortune500_reached', 'of which Fortune 500'],
  ['fortune500_to_date', 'Fortune 500 reached to date'],
  ['qualified_lives_visiting', 'Qualified-employer lives visiting'],
  ['high_intent_lives', 'High-intent lives (22%)'],
  ['lives_in_first_meetings', 'Lives in first meetings (70%)'],
  ['first_meetings', 'First meetings (companies)'],
  ['lives_signed_direct', 'Covered lives signed: direct'],
  ['lives_signed_strategic', 'Covered lives signed: strategic'],
  ['lives_signed_total', 'Covered lives signed: total'],
  ['lives_to_date', 'Covered lives to date'],
  ['registered_users', 'Registered users'],
  ['strategic_partners_to_date', 'Strategic partners signed to date'],
];
export const ACTUAL_COLUMNS = [
  ['first_meetings', 'Actual: first meetings'],
  ['lives_signed', 'Actual: covered lives signed'],
  ['emails_delivered', 'Actual: emails delivered'],
  ['fortune500_reached', 'Actual: Fortune 500 reached'],
  ['high_intent_lives', 'Actual: high-intent lives'],
  ['replies', 'Actual: replies'],
  ['linkedin_tasks', 'Actual: LinkedIn tasks'],
  ['accounts_touched', 'Actual: accounts touched'],
];
export const TARGET_KEYS = TARGET_COLUMNS.map(c => c[0]);
export const MEASURES = ACTUAL_COLUMNS.map(c => c[0]);
// Stage 3 (rulings Dec 10 6:10 PM, 5): a ninth measure the writer reads. The file has no "Actual:" column for it, so it
// is stored and shown but never imported or exported.
export const READ_ONLY_MEASURES = ['new_employers_reached'];
export const ALL_MEASURES = [...MEASURES, ...READ_ONLY_MEASURES];
// goals-loop-v1: two measures the plan reads and the Monday writer stores. They print on the Monday card only (a gauge
// appears when a target exists), so the surfaces that list ALL_MEASURES read as they did.
export const PLAN_MEASURES = ['signed_employers', 'qualified_employers'];
// The to-date targets: a total of the year is the last week's figure, not a sum.
export const TO_DATE_KEYS = ['fortune500_to_date', 'lives_to_date', 'strategic_partners_to_date'];
export const CSV_HEADER = ['Week', 'Week starting', 'Quarter', ...TARGET_COLUMNS.map(c => c[1]), ...ACTUAL_COLUMNS.map(c => c[1])];
export const TOTAL_LABEL = 'TOTAL';
const LABEL = /^(Actual|Ramp|W[1-9][0-9]?)$/;
const DAY = 864e5;
const at = day => Date.parse(`${day}T00:00:00Z`);
const ymd = ms => new Date(ms).toISOString().slice(0, 10);
const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(at(v)) && ymd(at(v)) === v;

export const addDays = (day, n) => ymd(at(day) + n * DAY);
export const mondayOf = day => addDays(day, -((new Date(at(day)).getUTCDay() + 6) % 7));
export const weekEnd = weekStart => addDays(weekStart, 6);
// The newest week that has ended: Mon-Sun, the Sunday before today (LA) or earlier.
export const closedWeekStart = today => addDays(mondayOf(today), -7);
export const isClosedWeek = (weekStart, today) => weekEnd(weekStart) < today;
export const inWeek = (day, weekStart) => !!day && day >= weekStart && day <= weekEnd(weekStart);

// The words every surface prints for a measure, with its one definition (rulings Dec 10 3:35 PM, 8).
export const MEASURE_WORD = {
  first_meetings: 'First meetings', lives_signed: 'Covered lives signed', emails_delivered: 'Emails delivered', fortune500_reached: 'Fortune 500 reached',
  high_intent_lives: 'High-intent lives', replies: 'Replies', linkedin_tasks: 'LinkedIn tasks', accounts_touched: 'Accounts emailed', new_employers_reached: 'New employers reached',
  signed_employers: 'Signed employers', qualified_employers: 'Qualified employers',
};
export const MEASURE_DEFINITION = {
  first_meetings: 'Companies whose first dated meeting (calendar, logged or stage) falls in the week.',
  lives_signed: 'Employees of the clients signed in the week.',
  emails_delivered: 'Apollo emails delivered in the week, as Prospector stores them.',
  fortune500_reached: 'Fortune 500 companies on the imported list with a delivered email, a call or a meeting in the week.',
  high_intent_lives: 'Employees of the tier A and B companies whose page views went up on a pull in the week.',
  replies: 'Apollo replies landing in the week plus LinkedIn replies pasted in, leaving out automatic, not interested and unsubscribe. Outlook replies are not counted yet.',
  linkedin_tasks: 'Typed each week; Prospector has no count of its own.',
  accounts_touched: 'Apollo accounts with a delivered email in the week.',
  new_employers_reached: 'Companies first touched in the week, partners excluded.',
  signed_employers: 'Clients signed or launched, by signed date in the week.',
  qualified_employers: 'Companies that became tier A or B in the week, from the tier history.',
};
export const NOT_TYPED = 'Not typed';
export const NO_LIST = 'No list yet';
export const NO_TARGET = 'no target set';

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) { if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch; continue; }
    if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i += 1; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
const csvCell = v => (v == null ? '' : /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
export const toCsv = rows => rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';

const baseName = h => String(h || '').replace(/\s*\(.*$/, '').trim().toLowerCase();
const number = raw => { const s = String(raw ?? '').trim().replace(/,/g, ''); if (s === '') return null; const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : NaN; };

// The file -> { weeks: [{ week_start, label, quarter, targets {16}, actuals {8} }], total_skipped } or { error }. Nothing
// is half-read: the first problem found is the answer, naming its column or its row.
export function readTargetsCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { error: 'The file is empty' };
  const header = rows[0].map(baseName), want = CSV_HEADER.map(baseName);
  const missing = CSV_HEADER.find((h, i) => !header.includes(want[i]));
  if (missing) return { error: `The file lacks the column "${missing}"`, column: missing };
  const added = rows[0].find((h, i) => !want.includes(header[i]));
  if (added !== undefined) return { error: `The file adds the column "${String(added).trim() || '(no name)'}"`, column: String(added).trim() };
  const twice = rows[0].find((h, i) => header.indexOf(header[i]) !== i);
  if (twice !== undefined) return { error: `The file has the column "${String(twice).trim()}" twice`, column: String(twice).trim() };
  const col = name => header.indexOf(baseName(name));
  const weeks = []; let totalSkipped = 0;
  const seen = new Set();
  for (let n = 1; n < rows.length; n += 1) {
    const r = rows[n], label = String(r[col('Week')] ?? '').trim(), line = n + 1;
    if (label.toUpperCase() === TOTAL_LABEL) { totalSkipped += 1; continue; }
    if (!LABEL.test(label)) return { error: `Line ${line}: the Week "${label}" is not Actual, Ramp or W1 to W52`, column: 'Week' };
    const weekStart = String(r[col('Week starting')] ?? '').trim();
    if (!isDay(weekStart) || mondayOf(weekStart) !== weekStart) return { error: `Line ${line}: the Week starting "${weekStart}" is not a Monday as YYYY-MM-DD`, column: 'Week starting' };
    if (seen.has(weekStart)) return { error: `Line ${line}: the week of ${weekStart} is in the file twice`, column: 'Week starting' };
    seen.add(weekStart);
    const read = cols => { const out = {}; for (const [key, name] of cols) { const v = number(r[col(name)]); if (Number.isNaN(v)) return { bad: name }; out[key] = v; } return out; };
    const targets = read(TARGET_COLUMNS), actuals = read(ACTUAL_COLUMNS);
    const bad = targets.bad || actuals.bad;
    if (bad) return { error: `Line ${line}: "${bad}" is not a number of 0 or more`, column: bad };
    weeks.push({ week_start: weekStart, label, quarter: String(r[col('Quarter')] ?? '').trim() || null, targets, actuals });
  }
  if (!weeks.length) return { error: 'The file has no week rows' };
  return { weeks: weeks.sort((a, b) => a.week_start.localeCompare(b.week_start)), total_skipped: totalSkipped };
}

const sameNumber = (a, b) => (a == null ? null : Number(a)) === (b == null ? null : Number(b));
export const sameWeek = (stored, week) => stored.label === week.label && (stored.quarter ?? null) === (week.quarter ?? null) && TARGET_KEYS.every(k => sameNumber(stored[k], week.targets[k]));

// What an import would do, before anything is written. stored = the workspace's target rows; actuals = its actual rows
// (any source). An "Actual:" cell becomes an 'imported' row only for a week that has closed and only where no row is there.
export function diffTargets(weeks, { stored = [], actuals = [], today }) {
  const byWeek = new Map(stored.map(r => [String(r.week_start).slice(0, 10), r]));
  const has = new Set(actuals.map(a => `${String(a.week_start).slice(0, 10)}|${a.measure}`));
  const fresh = [], changed = [], unchanged = [], imported = []; let openSkipped = 0, kept = 0;
  for (const w of weeks) {
    const was = byWeek.get(w.week_start);
    (was ? (sameWeek(was, w) ? unchanged : changed) : fresh).push(w.week_start);
    for (const m of MEASURES) {
      if (w.actuals[m] == null) continue;
      if (!isClosedWeek(w.week_start, today)) openSkipped += 1;
      else if (has.has(`${w.week_start}|${m}`)) kept += 1;
      else imported.push({ week_start: w.week_start, measure: m, value: w.actuals[m] });
    }
  }
  return { weeks: weeks.length, new: fresh, changed, unchanged, actuals: { imported, kept, open_skipped: openSkipped } };
}
export const diffCounts = d => ({ weeks: d.weeks, new: d.new.length, changed: d.changed.length, unchanged: d.unchanged.length, actuals_imported: d.actuals.imported.length, actuals_kept: d.actuals.kept, actuals_open_skipped: d.actuals.open_skipped });
export const diffLine = c => `${c.weeks} weeks · ${c.new} new · ${c.changed} changed · ${c.unchanged} unchanged`;

const tidy = n => (n == null ? '' : String(Math.round(Number(n) * 10) / 10));
// The file back out: the stored target rows and every actual on file, then the TOTAL row computed (a to-date column's
// total is its last week; the rest are sums). The TOTAL row is never stored.
export function exportTargetsCsv(targetRows, actualRows) {
  const actual = new Map(actualRows.map(a => [`${String(a.week_start).slice(0, 10)}|${a.measure}`, a.value]));
  const rows = [...targetRows].sort((a, b) => String(a.week_start).localeCompare(String(b.week_start)));
  const lines = rows.map(r => { const week = String(r.week_start).slice(0, 10); return [r.label, week, r.quarter ?? '', ...TARGET_KEYS.map(k => tidy(r[k])), ...MEASURES.map(m => tidy(actual.get(`${week}|${m}`)))]; });
  const total = TARGET_KEYS.map(k => {
    const vals = rows.map(r => r[k]).filter(v => v != null).map(Number);
    return vals.length ? tidy(TO_DATE_KEYS.includes(k) ? vals[vals.length - 1] : vals.reduce((s, v) => s + v, 0)) : '';
  });
  return toCsv([CSV_HEADER, ...lines, [TOTAL_LABEL, '', '', ...total, ...MEASURES.map(() => '')]]);
}

// The gauge rule (S2): green at or above the green share of target, amber from the amber share, red under it; grey
// before the measure's first non-zero target; no target row = no colour at all. The shares are the workspace's
// settings rows, the defaults the plan's.
export const SCORECARD_DEFAULTS = { green_pct: 90, amber_pct: 50, red_weeks: 2, email_cap: 30, email_cap_after: 60, email_cap_after_date: null, people_sending: 2, engine_target_visitors: 3, engine_target_outbound: 1.5, engine_target_partners: 1.5, g2_basis: null, rate_weeks: 8 };
// The two bases the High-intent lives target can be read on (rulings Dec 12 9:45 AM): Prospector's own tiers A and B,
// or the file's own cut. NULL = neither is settled.
export const G2_BASES = [['prospector', 'Prospector’s tiers A and B'], ['file', 'The file’s own cut']];
export const SCORECARD_SETTING_KEYS = Object.keys(SCORECARD_DEFAULTS).map(k => `scorecard_${k}`);
export function scorecardSettings(row) {
  const out = {};
  for (const k of Object.keys(SCORECARD_DEFAULTS)) { const v = row?.[`scorecard_${k}`]; out[k] = v == null ? SCORECARD_DEFAULTS[k] : k === 'email_cap_after_date' ? String(v).slice(0, 10) : k === 'g2_basis' ? (G2_BASES.some(b => b[0] === v) ? v : null) : Number(v); }
  return out;
}
// A measure whose target was cut on a basis Prospector cannot reproduce carries a flag: its gauge prints the actual and
// the target, takes no colour and is read by neither the bottleneck nor the red-weeks run. The settings row lifts it.
export const MEASURE_FLAGS = { high_intent_lives: 'basis_unmatched' };
export const basisUnmatched = (measure, settings = SCORECARD_DEFAULTS) => MEASURE_FLAGS[measure] === 'basis_unmatched' && settings.g2_basis == null;
export const BASIS_DIFFERS = 'basis differs — not read against';
export const BASIS_FOOTNOTE = 'High-intent lives is not read against its target: the file’s figure was cut on a different basis than Prospector’s tier A and B page views. The owner sets the basis on Settings › Plan.';
// Stage 3c - the rows as Settings › Plan shows them. min / max / int are the columns' own CHECKs (migration
// 20261214); the date has none. An empty value = NULL = the default above.
const ENGINE_SAYS = 'a week, from the plan’s meeting ramp';
export const SCORECARD_ROW_GROUPS = ['Thresholds', 'Email capacity', 'Meetings by engine', 'High-intent lives', 'Suggested targets'];
export const SCORECARD_ROWS = [
  { key: 'green_pct', group: 'Thresholds', name: 'Green from', says: 'A gauge is green at or above this share of the week’s target.', unit: '%', min: 1, max: 100 },
  { key: 'amber_pct', group: 'Thresholds', name: 'Amber from', says: 'Amber from this share up to green; red under it.', unit: '%', min: 0, max: 99 },
  { key: 'red_weeks', group: 'Thresholds', name: 'Red weeks', says: 'A gauge red this many closed weeks running asks for a named fix.', unit: 'weeks', min: 1, max: 12, int: true },
  { key: 'email_cap', group: 'Email capacity', name: 'Cap', says: 'Emails one sender may send a day.', unit: 'a day', min: 1, max: 1000, int: true },
  { key: 'email_cap_after', group: 'Email capacity', name: 'Cap after', says: 'The cap from the date below.', unit: 'a day', min: 1, max: 1000, int: true },
  { key: 'email_cap_after_date', group: 'Email capacity', name: 'Cap-after date', says: 'The first day the later cap applies. Empty: the first cap stays.', unit: '', date: true },
  { key: 'people_sending', group: 'Email capacity', name: 'Senders', says: 'A week’s capacity is the cap × senders × 5 days.', unit: 'people', min: 1, max: 50, int: true },
  { key: 'engine_target_visitors', group: 'Meetings by engine', name: 'Visitors', says: ENGINE_SAYS, unit: 'a week', min: 0, max: 1000 },
  { key: 'engine_target_outbound', group: 'Meetings by engine', name: 'Outbound', says: ENGINE_SAYS, unit: 'a week', min: 0, max: 1000 },
  { key: 'engine_target_partners', group: 'Meetings by engine', name: 'Partners', says: ENGINE_SAYS, unit: 'a week', min: 0, max: 1000 },
  { key: 'g2_basis', group: 'High-intent lives', name: 'Target basis', says: 'What the High-intent lives target is read against. Not set: the gauge prints grey and is read against nothing.', unit: '', options: G2_BASES },
  { key: 'rate_weeks', group: 'Suggested targets', name: 'Rate weeks', says: 'The suggested weekly targets measure Prospector’s rates over this many closed weeks.', unit: 'weeks', min: 1, max: 52, int: true },
];
const realDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
// What is wrong with a typed value for a row, as the alert's words; null = it may be saved. value null = the default.
export function scorecardValueError(row, value) {
  if (value == null) return null;
  if (row.options) return row.options.some(o => o[0] === value) ? null : 'Pick one of the list';
  if (row.date) return typeof value === 'string' && realDay(value) ? null : 'Type a date';
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Type a number';
  if (row.int && !Number.isInteger(value)) return `A whole number, ${row.min} to ${row.max}`;
  return value < row.min || value > row.max ? `${row.min} to ${row.max}` : null;
}
// Amber from at or above green leaves no amber at all, so the pair is refused on whichever row is typed. current = the
// values in force (scorecardSettings' shape); a cleared value counts as its default.
export const AMBER_UNDER_GREEN = 'amber must be under green';
export function scorecardPairError(row, value, current = SCORECARD_DEFAULTS) {
  if (row.key !== 'green_pct' && row.key !== 'amber_pct') return null;
  const next = { green_pct: current.green_pct, amber_pct: current.amber_pct, [row.key]: value ?? SCORECARD_DEFAULTS[row.key] };
  return next.amber_pct >= next.green_pct ? AMBER_UNDER_GREEN : null;
}
export const COLOUR_WORD = { green: 'on target', amber: 'gap', red: 'miss', grey: 'not started', none: NO_TARGET };
export function gaugeColour(actual, target, settings = SCORECARD_DEFAULTS) {
  if (target == null) return 'none';
  if (!(Number(target) > 0)) return 'grey';
  if (actual == null) return 'grey';
  const pct = (Number(actual) / Number(target)) * 100;
  return pct >= settings.green_pct ? 'green' : pct >= settings.amber_pct ? 'amber' : 'red';
}
export const gaugePct = (actual, target) => (actual == null || !(Number(target) > 0) ? null : Math.round((Number(actual) / Number(target)) * 100));
// S6: the week's email capacity - the cap a person a day (the later cap from its typed date) x people x 5 days.
export function emailCapacity(weekStart, settings = SCORECARD_DEFAULTS) {
  const perDay = settings.email_cap_after_date && weekStart >= settings.email_cap_after_date ? settings.email_cap_after : settings.email_cap;
  return perDay * settings.people_sending * 5;
}

// Stage 2 - the words every surface prints for a gauge (the strip, the two emails, the snapshot, Scout): the figure
// "actual / target · n %", the base beside it, and the one line. Nothing here computes a target or a colour.
const shown = v => (v == null ? '—' : (Math.round(Number(v) * 10) / 10).toLocaleString('en-US'));
export const gaugeNumber = shown;
export const FROM_WORD = { typed: 'typed', imported: 'from the imported file' };
export const GAUGE_SHORT = { G1: 'First meetings', G2: 'High-intent lives', G3: 'Emails delivered', G4: 'Fortune 500 reached', G5: 'Strategic partners', G6: 'Covered lives' };
export const basisLine = g => `target ${shown(g.target)} · ${BASIS_DIFFERS}`;
export function gaugeFigure(g) {
  if (g.actual == null && g.text && g.text !== NO_TARGET) return g.text;
  if (g.target == null) return `${shown(g.actual)} · ${NO_TARGET}`;
  if (g.basis_unmatched) return `${shown(g.actual)} · ${basisLine(g)}`;
  return `${shown(g.actual)} / ${shown(g.target)}${g.pct == null ? '' : ` · ${g.pct} %`}`;
}
// capSaid: the Emails tile already printed the week's capacity on its own line, so the cap is not said again.
export function gaugeBase(g, capSaid = false) {
  const d = g.detail || {}, from = FROM_WORD[g.from] || null;
  const own = {
    G1: () => (from ? null : `calendar held ${shown(d.calendar_held ?? 0)}, ${shown(d.calendar_unmatched ?? 0)} unmatched`),
    G2: () => (from ? null : `${shown(d.companies ?? 0)} ${d.companies === 1 ? 'company' : 'companies'} · ${shown(d.headcount_unknown ?? 0)} unknown headcount`),
    G3: () => [capSaid ? null : `of ${shown(g.cap)} cap`, g.above_cap ? 'target above cap' : null, from ? null : `${shown(d.hard_bounced ?? 0)} bounced · ${shown(d.spam_blocked ?? 0)} spam`].filter(Boolean).join(' · '),
    G4: () => (g.to_date == null ? null : `${shown(g.to_date)} of ${shown(g.to_date_target)} to date`),
    G5: () => 'strategic partners at Live',
    G6: () => `direct ${shown(d.direct ?? 0)} · strategic ${shown(d.strategic ?? 0)}`,
  }[g.key];
  return [own ? own() : null, from, g.key === 'G1' ? d.apollo_deals || null : null].filter(Boolean).join(' · ');
}
export const colourWord = g => (g.colour && g.colour !== 'none' ? COLOUR_WORD[g.colour] : null);
export const gaugeLine = g => `${g.label}: ${gaugeFigure(g)}${colourWord(g) ? ` (${colourWord(g)})` : ''}`;
export const qualifiedLine = g => (g.under && g.under.value != null ? `${g.under.label}: ${shown(g.under.value)} · ${shown(g.under.companies)} ${g.under.companies === 1 ? 'company' : 'companies'}` : null);

// The Fortune 500 list file: a Company column and a Domain column (Owner and Track may ride along; only the flag is
// stored). A domain is read bare: no scheme, no www, no path.
export const F500_NAME_COLUMNS = ['company', 'company name', 'name'], F500_DOMAIN_COLUMNS = ['domain', 'website'];
export const bareDomain = v => { const s = String(v || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, ''); return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null; };
export const exactName = v => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
export function readFortune500Csv(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { error: 'The file is empty' };
  const header = rows[0].map(baseName), nameAt = header.findIndex(h => F500_NAME_COLUMNS.includes(h)), domainAt = header.findIndex(h => F500_DOMAIN_COLUMNS.includes(h));
  if (nameAt < 0) return { error: 'The file lacks the column "Company"', column: 'Company' };
  if (domainAt < 0) return { error: 'The file lacks the column "Domain"', column: 'Domain' };
  const seen = new Set(), list = []; let repeated = 0;
  for (const r of rows.slice(1)) {
    const name = String(r[nameAt] ?? '').trim();
    if (!name) continue;
    if (seen.has(exactName(name))) { repeated += 1; continue; }
    seen.add(exactName(name));
    list.push({ name, domain: bareDomain(r[domainAt]) });
  }
  if (!list.length) return { error: 'The file has no company rows' };
  return { rows: list, repeated };
}
// Which records the list flags: a row's domain first (every employer and target on that domain), and only when no
// record carries the domain, the exact name. A row matching nothing is listed by name, never guessed.
export function matchFortune500(list, { employers = [], targets = [] }) {
  const index = (rows, nameOf) => { const byDomain = new Map(), byName = new Map(); for (const r of rows) { const d = bareDomain(r.domain), n = exactName(nameOf(r)); if (d) byDomain.set(d, [...(byDomain.get(d) || []), r.id]); if (n) byName.set(n, [...(byName.get(n) || []), r.id]); } return { byDomain, byName }; };
  const E = index(employers, r => r.organization), T = index(targets, r => r.name);
  const out = { employers: new Set(), targets: new Set(), unmatched: [], by_domain: 0, by_name: 0 };
  for (const row of list) {
    const onDomain = row.domain ? [E.byDomain.get(row.domain) || [], T.byDomain.get(row.domain) || []] : [[], []];
    const hit = onDomain[0].length + onDomain[1].length ? onDomain : [E.byName.get(exactName(row.name)) || [], T.byName.get(exactName(row.name)) || []];
    if (!hit[0].length && !hit[1].length) { out.unmatched.push(row.name); continue; }
    if (hit === onDomain) out.by_domain += 1; else out.by_name += 1;
    hit[0].forEach(id => out.employers.add(id)); hit[1].forEach(id => out.targets.add(id));
  }
  return out;
}
