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
// The row of the companies no channel holds (no vertical, or a vertical with no channel): a reserved key, never a row.
export const UNCATEGORISED = 'uncategorised';
export const UNCATEGORISED_WORD = 'Uncategorised';
export const NO_CATEGORY_TARGET = 'no target';
export const NO_LIST_WORD = 'no list';
export const NO_VERTICALS_WORD = 'no verticals mapped';
// Inside a channel, the companies with no vertical stand under this sub-row key.
export const NO_VERTICAL = 'none';
export const NO_VERTICAL_WORD = 'No vertical';
export const DIRECT_WORD = 'Direct employers';
export const WINDOWS = ['week', 'ytd', '12m'];
export const WINDOW_WORD = { week: 'Week', ytd: 'To date', '12m': '12 months' };
export const EXPORT_HEADER = ['category', 'vertical', 'week_start', 'measure', 'target', 'actual', 'ytd_target', 'ytd_actual', 'lives_via_channel', 'basis'];

const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const round4 = x => Math.round(x * 1e4) / 1e4;
const words = v => String(v ?? '').trim().toLowerCase().replace(/[\s_]+/g, ' ');

// REVISION 4: a category is a CHANNEL, a sales_channels row. Its key is made from its name once, always under the
// prefix a vertical key can never carry, so the two never meet in the category tables' one key column.
export const CHANNEL_PREFIX = 'ch_';
export const isCategoryKey = k => k === UNCATEGORISED || String(k || '').startsWith(CHANNEL_PREFIX);
export const channelKeyOf = name => { const slug = String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); return slug ? `${CHANNEL_PREFIX}${slug}`.slice(0, 40).replace(/_+$/, '') : ''; };
export function channelTable(list = []) {
  const rows = [...list].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.key.localeCompare(b.key));
  const live = rows.filter(r => !r.archived), employers = live.filter(r => r.kind === 'employer');
  return { rows, live, employers, byKey: new Map(rows.map(r => [r.key, r])), defaultBand: employers.find(r => r.default_band) || null };
}
// The channel a company counts under. channel_key = its vertical's. A partner channel takes the vertical whole. The
// employer channels together are one family: whichever of them the vertical points at, the company lands in the live
// employer row whose band holds its headcount (min <= h < max, an empty side open); a headcount no band holds, or no
// headcount, lands in the default band. Size never sends a company to Uncategorised while a default band exists.
export function channelOf({ channel_key = null, headcount = null } = {}, C) {
  const ch = channel_key ? C.byKey.get(channel_key) : null;
  if (!ch) return UNCATEGORISED;
  if (ch.kind !== 'employer') return ch.archived ? UNCATEGORISED : ch.key;
  const h = Number(headcount) > 0 ? Number(headcount) : null;
  const band = h == null ? null : C.employers.find(r => (r.headcount_min != null || r.headcount_max != null) && (r.headcount_min == null || r.headcount_min <= h) && (r.headcount_max == null || h < r.headcount_max));
  return (band || C.defaultBand)?.key || UNCATEGORISED;
}
// goals-loop-v1 M1 / M2 (rulings Dec 22 11:40) - the channels ONE company belongs to. derived = channelOf's answer;
// rows = its sales_company_channels rows. Only the typed rows change the reading (a derived row is this function's own
// answer, stored): a typed row adds its channel, a typed `removed` row takes the derived one off, and the typed row
// marked primary is where the company counts when a thing counts once - else the derived channel, else the first typed.
// -> { own: the channels it is tagged to, channels: own + each one's parent (a sub-channel rolls up once), primary,
//      families: how many top-level channels hold it }. No channel at all = Uncategorised.
const withParents = (keys, C) => [...new Set(keys.flatMap(k => { const p = C.byKey.get(k)?.parent_key; return p && C.byKey.get(p) && !C.byKey.get(p).archived ? [k, p] : [k]; }))];
export function channelsOf({ derived = UNCATEGORISED, rows = [] } = {}, C) {
  const live = k => { const ch = C.byKey.get(k); return !!ch && !ch.archived; };
  const typed = rows.filter(r => r.source === 'typed' && !r.removed && live(r.channel_key)), removed = new Set(rows.filter(r => r.source === 'typed' && r.removed).map(r => r.channel_key));
  const base = derived !== UNCATEGORISED && !removed.has(derived) ? [derived] : [];
  const own = [...new Set([...base, ...typed.map(r => r.channel_key)])];
  if (!own.length) return { own: [UNCATEGORISED], channels: [UNCATEGORISED], primary: UNCATEGORISED, families: 0 };
  return { own, channels: withParents(own, C), primary: typed.find(r => r.is_primary)?.channel_key || base[0] || own[0], families: new Set(own.map(k => C.byKey.get(k)?.parent_key || k)).size };
}
// Where a signing counts (signed and lives count ONCE): the record's signed_channel_key while that channel is live,
// else the company's primary channel - and that channel's parent, the roll-up.
export function signingChannels(signedKey, membership, C) {
  const ch = signedKey ? C.byKey.get(signedKey) : null, key = ch && !ch.archived ? signedKey : membership.primary;
  return key === UNCATEGORISED ? [UNCATEGORISED] : withParents([key], C);
}
export const inTwoLine = count => (count ? `${count.toLocaleString('en-US')} ${count === 1 ? 'company' : 'companies'} counted in two channels` : null);
// An employer channel's band as the row head says it: "500+", "under 500", "100–499"; no band typed = nothing.
export function bandWord(ch) {
  const min = ch?.headcount_min > 1 ? ch.headcount_min : null, max = ch?.headcount_max ?? null, n = v => Number(v).toLocaleString('en-US');
  return min != null && max != null ? `${n(min)}–${n(max - 1)}` : min != null ? `${n(min)}+` : max != null ? `under ${n(max)}` : null;
}
// A share as typed -> the fraction stored: "25", "25%" and "0.25" are all 0.25 (a figure over 1 is a percentage).
// null = empty; NaN = not a share.
export function readShare(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const s = String(raw).trim(), pct = s.endsWith('%'), x = Number(s.replace(/%$/, '').trim().replace(/,/g, ''));
  if (!Number.isFinite(x) || x < 0) return NaN;
  const v = pct || x > 1 ? x / 100 : x;
  return v > 1 ? NaN : round4(v);
}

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

// The targets file (D5) -> { rows: [{ vertical_key (the category tables' column: the CHANNEL key), week_start, measure,
// target, detail }], lives: [{ channel_key, lives_via_channel }], unmapped: [category as written], file_rows } or
// { error }. A header row is required, its order free: category, week_start (a Monday) OR month (YYYY-MM), measure,
// target, lives_via_channel (optional). A month row is split evenly over its Mondays. A category is a live channel's
// NAME (any case, spacing free) - never a vertical's name, key or code; one no channel answers to is listed as
// unmapped and nothing of it is read. Nothing is half-read: the first problem found is the answer, naming its row.
export function readCategoryTargetsCsv(text, channels = []) {
  const grid = parseCsv(text);
  if (grid.length < 2) return { error: 'The file needs a header row and at least one row under it' };
  const head = grid[0].map(words);
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, head.findIndex(h => names.includes(h))]));
  for (const k of ['category', 'measure', 'target']) if (at[k] < 0) return { error: `The file has no ${k} column`, column: k };
  if (at.week_start < 0 && at.month < 0) return { error: 'The file needs a week_start or a month column', column: 'week_start' };
  const live = channels.filter(c => !c.archived);
  const find = name => { const w = words(name); return live.find(c => words(c.name) === w) || null; };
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
  return { rows, lives: [...lives].map(([channel_key, lives_via_channel]) => ({ channel_key, lives_via_channel })), unmapped, file_rows: grid.length - 1 };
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
