import { parseCsv, toCsv, mondayOf, addDays, gaugeColour, gaugePct, SCORECARD_DEFAULTS } from './weeklyTargets.js';

// category-scorecard-v1 Stage 2 - the category scorecard's words, its targets file and its cell rule, pure (the server
// module api/sales/categoryScorecard.js and every surface import this; nothing here reads a table).
// Six measure keys: the five stages a company reaches once (counted in the week of its FIRST such event) and lives,
// the column derived from the signed ones.
export const STAGE_MEASURES = ['started', 'contacted', 'replied', 'first_meeting', 'signed'];
export const CATEGORY_MEASURES = [...STAGE_MEASURES, 'lives'];
export const CATEGORY_MEASURE_WORD = { started: 'In sequence', contacted: 'Contacted', replied: 'Replied', first_meeting: 'First meeting', signed: 'Signed', lives: 'Lives' };
export const CATEGORY_MEASURE_DEFINITION = {
  started: 'First sequence email delivered (Apollo).',
  contacted: 'First outreach of ours to the company: an email, a call, a meeting or a LinkedIn message.',
  replied: 'First reply from the company, by Apollo or LinkedIn; automatic replies and “not interested” are left out.',
  first_meeting: 'First dated meeting with the company: on the calendar, logged, or the day its stage reached Meeting.',
  signed: 'An employer: client signed or launched, by its signed date. A partner: the day it reached Live.',
  lives: 'Employees of the employers signed; for a partner category, the lives modelled per channel.',
};
// The row of the records no vertical is stored or derived for: a reserved key, never a vertical row.
export const UNCATEGORISED = 'uncategorised';
export const UNCATEGORISED_WORD = 'Uncategorised';
export const NO_CATEGORY_TARGET = 'no target';
export const NO_LIST_WORD = 'no list';
export const WINDOWS = ['week', 'ytd', '12m'];
export const WINDOW_WORD = { week: 'Week', ytd: 'To date', '12m': '12 months' };
export const EXPORT_HEADER = ['category', 'week_start', 'measure', 'target', 'actual', 'ytd_target', 'ytd_actual', 'lives_via_channel', 'basis'];

const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const round4 = x => Math.round(x * 1e4) / 1e4;
const words = v => String(v ?? '').trim().toLowerCase().replace(/[\s_]+/g, ' ');

// 'YYYY-MM' -> the Mondays that fall in that month.
export function mondaysOfMonth(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const out = [];
  for (let d = mondayOf(`${month}-07`); d.slice(0, 7) === month; d = addDays(d, 7)) out.push(d);
  return out;
}
// Mondays from..to, both Mondays, inclusive.
export const weeksBetween = (from, to) => { const out = []; for (let w = from; w <= to; w = addDays(w, 7)) out.push(w); return out; };

const COLUMNS = { category: ['category'], week_start: ['week start', 'week starting', 'week'], month: ['month'], measure: ['measure'], target: ['target'], lives_via_channel: ['lives via channel', 'lives per channel'] };
const MEASURE_ALIASES = { ...Object.fromEntries(CATEGORY_MEASURES.map(m => [words(m), m])), ...Object.fromEntries(CATEGORY_MEASURES.map(m => [words(CATEGORY_MEASURE_WORD[m]), m])), 'first meetings': 'first_meeting', meeting: 'first_meeting', meetings: 'first_meeting', 'lives signed': 'lives' };
const amount = raw => { const s = String(raw ?? '').trim().replace(/,/g, ''); if (s === '') return null; const x = Number(s); return Number.isFinite(x) && x >= 0 ? x : NaN; };

// The targets file (D5) -> { rows: [{ vertical_key, week_start, measure, target, detail }], lives: [{ vertical_key,
// lives_via_channel }], unmapped: [category as written], file_rows } or { error }. A header row is required, its order
// free: category, week_start (a Monday) OR month (YYYY-MM), measure, target, lives_via_channel (optional). A month row
// is split evenly over its Mondays. A category no live vertical row answers to (by key, name or short code) is listed
// as unmapped and nothing of it is read. Nothing is half-read: the first problem found is the answer, naming its row.
export function readCategoryTargetsCsv(text, verticals = []) {
  const grid = parseCsv(text);
  if (grid.length < 2) return { error: 'The file needs a header row and at least one row under it' };
  const head = grid[0].map(words);
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, head.findIndex(h => names.includes(h))]));
  for (const k of ['category', 'measure', 'target']) if (at[k] < 0) return { error: `The file has no ${k} column`, column: k };
  if (at.week_start < 0 && at.month < 0) return { error: 'The file needs a week_start or a month column', column: 'week_start' };
  const live = verticals.filter(v => !v.archived);
  const find = name => { const w = words(name); return live.find(v => words(v.key) === w || words(v.label) === w || (v.short_code && words(v.short_code) === w)) || null; };
  const cell = (row, k) => (at[k] < 0 ? '' : String(row[at[k]] ?? '').trim());
  const byKey = new Map(), lives = new Map(), unmapped = [];
  for (let i = 1; i < grid.length; i += 1) {
    const row = grid[i], n = i + 1, category = cell(row, 'category');
    if (!category) return { error: `Row ${n} has no category` };
    const v = find(category);
    if (!v) { if (!unmapped.includes(category)) unmapped.push(category); continue; }
    const perChannel = amount(cell(row, 'lives_via_channel'));
    if (Number.isNaN(perChannel)) return { error: `Row ${n}: lives_via_channel must be a number of 0 or more` };
    if (perChannel != null) { if (lives.has(v.key) && lives.get(v.key) !== perChannel) return { error: `Row ${n}: ${category} carries two different lives_via_channel figures` }; lives.set(v.key, perChannel); }
    const rawMeasure = cell(row, 'measure'), rawTarget = cell(row, 'target');
    if (!rawMeasure && !rawTarget && perChannel != null) continue;
    const measure = MEASURE_ALIASES[words(rawMeasure)];
    if (!measure) return { error: `Row ${n}: measure must be one of ${CATEGORY_MEASURES.join(', ')}` };
    const target = amount(rawTarget);
    if (target == null || Number.isNaN(target)) return { error: `Row ${n}: target must be a number of 0 or more` };
    const week = cell(row, 'week_start'), month = cell(row, 'month');
    if (!!week === !!month) return { error: `Row ${n} needs a week_start or a month, not both` };
    if (week && !(isDay(week) && mondayOf(week) === week)) return { error: `Row ${n}: week_start must be a Monday as YYYY-MM-DD` };
    const mondays = week ? [week] : mondaysOfMonth(month);
    if (!mondays.length) return { error: `Row ${n}: month must be YYYY-MM` };
    for (const w of mondays) {
      const key = `${v.key}|${w}|${measure}`, had = byKey.get(key), split = !week;
      if (had && had.split === split) return { error: `Row ${n} repeats ${category} · ${measure} · ${week || month}` };
      // A week's own row stands over the share a month row gives that week.
      if (had && !had.split) continue;
      byKey.set(key, { vertical_key: v.key, week_start: w, measure, target: split ? round4(target / mondays.length) : target, split, detail: split ? { split: 'month', month, of: mondays.length, month_target: target } : null });
    }
  }
  const rows = [...byKey.values()].map(({ split, ...r }) => r).sort((a, b) => a.vertical_key.localeCompare(b.vertical_key) || a.week_start.localeCompare(b.week_start) || CATEGORY_MEASURES.indexOf(a.measure) - CATEGORY_MEASURES.indexOf(b.measure));
  return { rows, lives: [...lives].map(([vertical_key, lives_via_channel]) => ({ vertical_key, lives_via_channel })), unmapped, file_rows: grid.length - 1 };
}

// Where a row's figure came from, as the file says it: its own week, or a month's share.
const splitOf = r => (r.detail?.split ? `${r.detail.split}|${r.detail.month}|${r.detail.month_target}` : '');
const keyOf = r => `${r.vertical_key}|${String(r.week_start).slice(0, 10)}|${r.measure}`;
// The file's rows against the stored ones: a typed row is never replaced, an imported row is updated in place.
export function diffCategoryTargets(rows, stored = []) {
  const by = new Map(stored.map(r => [keyOf(r), r]));
  const out = { new: [], changed: [], unchanged: [], kept_typed: [] };
  for (const r of rows) {
    const s = by.get(keyOf(r));
    if (!s) out.new.push(r);
    else if (s.source === 'typed') out.kept_typed.push(r);
    else if (Number(s.target) === Number(r.target) && splitOf(s) === splitOf(r)) out.unchanged.push(r);
    else out.changed.push(r);
  }
  return out;
}
export const importLine = c => `${c.rows} rows · ${c.new} new · ${c.changed} changed · ${c.unchanged} unchanged${c.kept_typed ? ` · ${c.kept_typed} typed kept` : ''}${c.unmapped ? ` · ${c.unmapped} unmapped` : ''}`;

// One cell (D8): the colour reads actual against target; no target = grey with its words, never a colour.
export function cellColour(actual, target, settings = SCORECARD_DEFAULTS) {
  if (target == null) return { colour: 'grey', pct: null, text: NO_CATEGORY_TARGET };
  return { colour: gaugeColour(actual, target, settings), pct: gaugePct(actual, target), text: null };
}
const RANK = { red: 3, amber: 2, green: 1 };
// A category's one colour: the worst of its cells that carry a target; grey when none does.
export const rowColour = cells => Object.values(cells).map(c => c.colour).filter(c => RANK[c]).sort((a, b) => RANK[b] - RANK[a])[0] || 'grey';

export const exportCategoryCsv = lines => toCsv([EXPORT_HEADER, ...lines.map(l => EXPORT_HEADER.map(k => l[k] ?? ''))]);
