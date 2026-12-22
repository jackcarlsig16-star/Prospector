import { SCORECARD_ROWS, scorecardValueError } from './weeklyTargets.js';

// goals-loop-v1 Stage 2 - the goal settings (sales_goal_settings: one row per workspace x key), pure. The server
// module api/sales/goalSettings.js, the regenerator and Settings › Plan import this; nothing here reads a table and
// NOTHING IS A DEFAULT: a key with no row is "not set" and the formula that needs it writes nothing.
// A rate is typed as a fraction (0.01 = 1 %). The two per-quarter keys are lists of four, Q1 to Q4.
export const GOAL_GROUPS = ['Year', 'Calendar', 'Covered lives', 'First meetings', 'Rates', 'Partners and lists', 'Levers', 'Quarter milestones'];
const count = { kind: 'number', min: 0, max: 1e9 }, whole = { kind: 'number', int: true, min: 0, max: 1e9 }, rate = { kind: 'number', min: 0, max: 1, unit: 'fraction' };
const days = { kind: 'number', int: true, min: 0, max: 365, unit: 'days' }, milestone = { kind: 'text', max: 160 };
export const GOAL_SETTING_ROWS = [
  { key: 'goal_lives', group: 'Year', name: 'Year goal', says: 'Covered lives under contract by year end.', unit: 'lives', ...whole },
  { key: 'goal_floor', group: 'Year', name: 'Year floor', says: 'The least the year may end on.', unit: 'lives', ...whole },
  { key: 'tracking_start', group: 'Calendar', name: 'Tracking starts', says: 'History runs from here: actuals, no targets.', kind: 'date' },
  { key: 'ramp_start', group: 'Calendar', name: 'Ramp starts', says: 'A Monday. Ramp weeks show targets and stay out of the year.', kind: 'date', monday: true },
  { key: 'count_lives_from', group: 'Calendar', name: 'Plan starts', says: 'A Monday: week 1 of 52. Lives count from here.', kind: 'date', monday: true },
  { key: 'quarter_added_lives', group: 'Covered lives', name: 'Lives added by quarter', says: 'Q1, Q2, Q3, Q4.', kind: 'list4', ...{ min: 0, max: 1e9 } },
  { key: 'direct_total', group: 'Covered lives', name: 'Direct lives in the year', says: 'The rest of the year’s lives come through partners.', unit: 'lives', ...whole },
  { key: 'q1_all_direct', group: 'Covered lives', name: 'Q1 is all direct', says: 'Yes: every Q1 life is direct and the rest of the direct total spreads over Q2 to Q4.', kind: 'bool' },
  { key: 'shape_start', group: 'Covered lives', name: 'Shape, week 1', says: 'A quarter’s first week as a share of its average week.', ...{ kind: 'number', min: 0, max: 2 } },
  { key: 'shape_end', group: 'Covered lives', name: 'Shape, week 13', says: 'Its last week. Start + end = 2.', ...{ kind: 'number', min: 0, max: 2 } },
  { key: 'meetings_dec', group: 'First meetings', name: 'Ramp weeks', says: 'First meetings a week during the ramp.', unit: 'a week', ...count },
  { key: 'meetings_q1_start', group: 'First meetings', name: 'Q1, week 1', says: 'Q1 climbs in a line from this figure.', unit: 'a week', ...count },
  { key: 'meetings_q1_end', group: 'First meetings', name: 'Q1, week 13', says: 'To this one.', unit: 'a week', ...count },
  { key: 'meetings_q2', group: 'First meetings', name: 'Q2', says: 'Every week of the quarter.', unit: 'a week', ...count },
  { key: 'meetings_q3', group: 'First meetings', name: 'Q3', says: 'Every week of the quarter.', unit: 'a week', ...count },
  { key: 'meetings_q4', group: 'First meetings', name: 'Q4', says: 'Every week of the quarter.', unit: 'a week', ...count },
  { key: 'meetings_partner_discount', group: 'First meetings', name: 'Partner discount', says: 'The share of deals partners close without a meeting of ours. Year view only.', assumption: true, ...rate },
  { key: 'reply_rate', group: 'Rates', name: 'Reply rate', says: 'Replies = emails × this.', ...rate },
  { key: 'close_rate', group: 'Rates', name: 'Close rate', says: 'Signed employers = first meetings × this.', ...rate },
  { key: 'sign_lag_weeks', group: 'Rates', name: 'Sign lag', says: 'Weeks from a first meeting to its signature.', unit: 'weeks', kind: 'number', int: true, min: 0, max: 52 },
  { key: 'lives_per_signed_employer', group: 'Rates', name: 'Lives per signed employer', says: 'Year view only.', unit: 'lives', assumption: true, ...count },
  { key: 'qualified_per_week', group: 'Rates', name: 'Qualified employers', says: 'New tier A and B companies a week.', unit: 'a week', ...count },
  { key: 'partners_target_q', group: 'Partners and lists', name: 'Strategic partners signed by quarter', says: 'How many sign IN each quarter: Q1, Q2, Q3, Q4.', kind: 'list4', ...{ min: 0, max: 1000 } },
  { key: 'fortune500_year_end', group: 'Partners and lists', name: 'Fortune 500 reached by year end', says: 'Not generated until the Fortune 500 list is in.', unit: 'companies', ...whole },
  { key: 'lever_days', group: 'Levers', name: 'Qualified, not emailed', says: 'Days a tier A or B company may wait for its first email.', ...days },
  { key: 'lever_reply_days', group: 'Levers', name: 'Reply, no meeting', says: 'Days a reply may wait for a meeting.', ...days },
  { key: 'lever_deal_days', group: 'Levers', name: 'Meeting, no deal', says: 'Days a first meeting may wait for a proposal.', ...days },
  { key: 'quarter_milestone_q1', group: 'Quarter milestones', name: 'Q1', says: 'One line, in your words.', ...milestone },
  { key: 'quarter_milestone_q2', group: 'Quarter milestones', name: 'Q2', says: 'One line, in your words.', ...milestone },
  { key: 'quarter_milestone_q3', group: 'Quarter milestones', name: 'Q3', says: 'One line, in your words.', ...milestone },
  { key: 'quarter_milestone_q4', group: 'Quarter milestones', name: 'Q4', says: 'One line, in your words.', ...milestone },
];
export const GOAL_KEYS = GOAL_SETTING_ROWS.map(r => r.key);
export const goalRow = key => GOAL_SETTING_ROWS.find(r => r.key === key) || null;
export const BASIS_MAX = 200;
// The scorecard_* settings the formulas read. They stay columns on sales_settings and are typed on Scorecard settings.
export const SCORECARD_INPUT_KEYS = ['people_sending', 'email_cap', 'email_cap_after', 'email_cap_after_date'];
export const SCORECARD_DEFAULT_BASIS = 'scorecard-2027-v1 default';
export const SHAPE_REFUSAL = 'shape must average 1.0 (start + end = 2)';
export const NOT_SET = 'not set';

const realDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
const isMonday = v => new Date(`${v}T12:00:00Z`).getUTCDay() === 1;
const numberError = (row, v) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'Type a number';
  if (row.int && !Number.isInteger(v)) return 'A whole number';
  return v < row.min || v > row.max ? `${row.min} to ${row.max.toLocaleString('en-US')}` : null;
};
// What is wrong with a value for a row, as the alert's words; null = it may be saved. value null = not set.
export function goalValueError(row, value) {
  if (value == null) return null;
  if (row.kind === 'bool') return typeof value === 'boolean' ? null : 'Yes or no';
  if (row.kind === 'date') return !realDay(value) ? 'Type a date' : row.monday && !isMonday(value) ? 'A Monday' : null;
  if (row.kind === 'text') return typeof value !== 'string' || !value.trim() ? 'Type a line' : value.length > row.max ? `At most ${row.max} characters` : /@/.test(value) ? 'No “@” here' : null;
  if (row.kind === 'list4') return !Array.isArray(value) || value.length !== 4 ? 'Four figures: Q1, Q2, Q3, Q4' : value.map(v => numberError(row, v)).find(Boolean) || null;
  return numberError(row, value);
}
export const basisError = basis => (basis == null ? null : typeof basis !== 'string' ? 'The basis is a line of text' : basis.length > BASIS_MAX ? `The basis is at most ${BASIS_MAX} characters` : /@/.test(basis) ? 'No “@” in a basis' : null);
// values = { key: value } as they would stand. Refused, never normalised (rulings Dec 22 01:15, 8).
export const shapeError = values => (values.shape_start != null && values.shape_end != null && Math.abs(values.shape_start + values.shape_end - 2) > 1e-9 ? SHAPE_REFUSAL : null);
// Amber = a model: the two year-view assumptions, and any row whose basis says assumption or placeholder (R4).
export const isAssumption = (row, basis) => !!row.assumption || /assumption|placeholder/i.test(basis || '');

const n = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 4 });
export function goalWord(row, value) {
  if (value == null) return NOT_SET;
  if (row.kind === 'bool') return value ? 'yes' : 'no';
  if (row.kind === 'list4') return value.map(n).join(' · ');
  if (row.kind === 'number') return `${n(value)}${row.unit && row.unit !== 'fraction' ? ` ${row.unit}` : ''}`;
  return String(value);
}
// The text a field holds for a value, and the value a typed text stands for (NaN where it reads as nothing).
export const goalText = (row, value) => (value == null ? '' : row.kind === 'list4' ? value.join(', ') : row.kind === 'bool' ? (value ? 'yes' : 'no') : String(value));
const toNumber = t => { const s = String(t).trim().replace(/[,_]/g, ''); return s !== '' && /^-?\d*\.?\d+$/.test(s) ? Number(s) : NaN; };
export function goalParse(row, text) {
  const t = String(text ?? '').trim();
  if (t === '') return null;
  if (row.kind === 'bool') return /^(yes|true)$/i.test(t) ? true : /^(no|false)$/i.test(t) ? false : NaN;
  if (row.kind === 'list4') return t.split(/[\s;·|]+|,\s+/).filter(Boolean).map(toNumber);
  if (row.kind === 'number') return toNumber(t);
  return t;
}

// The settings file (the plan's own YAML): `key: value # basis: why`, an inline list [a, b, c, d], an inline map
// {start: 0.7, end: 1.3} and one level of indented `sub: value` lines. Read by hand: no parser is a dependency here.
const cut = line => {
  let q = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === '\'') q = c; else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return [line.slice(0, i), line.slice(i + 1).trim()];
  }
  return [line, ''];
};
const split = text => {
  const out = []; let q = null, depth = 0, from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === '\'') q = c; else if (c === '[' || c === '{') depth += 1; else if (c === ']' || c === '}') depth -= 1; else if (c === ',' && !depth) { out.push(text.slice(from, i)); from = i + 1; }
  }
  return [...out, text.slice(from)].map(s => s.trim()).filter(Boolean);
};
const pair = text => { const i = text.indexOf(':'); return i < 1 ? null : [text.slice(0, i).trim(), text.slice(i + 1).trim()]; };
function scalar(text) {
  const t = text.trim();
  if (t === '' || t === '~' || t === 'null') return null;
  if (/^(["']).*\1$/.test(t)) return t.slice(1, -1);
  if (t.startsWith('[') && t.endsWith(']')) return split(t.slice(1, -1)).map(scalar);
  if (t.startsWith('{') && t.endsWith('}')) return Object.fromEntries(split(t.slice(1, -1)).map(pair).filter(Boolean).map(([k, v]) => [k, scalar(v)]));
  if (/^(true|yes)$/i.test(t)) return true;
  if (/^(false|no)$/i.test(t)) return false;
  return /^-?\d[\d_]*(\.\d+)?$/.test(t) ? Number(t.replace(/_/g, '')) : t;
}
export function parseSettingsYaml(text) {
  const out = {}, basis = {}; let block = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const [line, note] = cut(raw);
    if (!line.trim() || /^(---|```)/.test(line.trim())) continue;
    const kv = pair(line.trim());
    if (!kv) return { error: `Not a “key: value” line: ${line.trim().slice(0, 60)}` };
    if (/^\s/.test(line)) { if (!block) return { error: `An indented line with no key above it: ${line.trim().slice(0, 60)}` }; out[block][kv[0]] = scalar(kv[1]); continue; }
    block = kv[1] === '' ? kv[0] : null;
    out[kv[0]] = block ? {} : scalar(kv[1]);
    if (/^basis:/i.test(note)) basis[kv[0]] = note.replace(/^basis:\s*/i, '').slice(0, BASIS_MAX);
  }
  return { values: out, basis };
}

const NESTED = { in_quarter_shape: { start: 'shape_start', end: 'shape_end' }, meetings: { dec: 'meetings_dec', q1_start: 'meetings_q1_start', q1_end: 'meetings_q1_end', q2: 'meetings_q2', q3: 'meetings_q3', q4: 'meetings_q4' } };
const SCORECARD_NAMES = { senders: 'people_sending', people_sending: 'people_sending', email_cap: 'email_cap', email_cap_after: 'email_cap_after', after_date: 'email_cap_after_date', email_cap_after_date: 'email_cap_after_date', pace_window_weeks: 'rate_weeks' };
const SKIPPED = { year: 'the year comes from the plan’s start date' };
// A channel in the file (R1): its slug and the fields as written; the server matches it to a row and checks it.
export const CHANNEL_FILE_FIELDS = ['name', 'kind', 'headcount_min', 'headcount_max', 'default_band', 'lives_target', 'lives', 'share', 'deal_size', 'meetings_per_week', 'owner', 'counts_as', 'lives_via_channel', 'basis', 'status', 'parent', 'eoy_goal_count', 'eoy_goal_label'];
const SLUG = /^[a-z][a-z0-9_]{0,36}$/;
const asPct = v => (typeof v === 'number' && v <= 1 ? Math.round(v * 1e4) / 100 : v);
// -> { error } | { settings: [{ key, value, basis }], scorecard: [{ key, value }], channels: [{ slug, ...fields }], skipped: [{ name, why }] }.
// scorecard keys are SCORECARD_ROWS' (the columns on sales_settings); every value is checked by its own row's rule.
export function readSettingsFile(text) {
  if (typeof text !== 'string' || !text.trim()) return { error: 'The file is empty' };
  if (text.includes('@')) return { error: 'The file holds an “@”. A settings file carries no email address' };
  const read = parseSettingsYaml(text);
  if (read.error) return read;
  const settings = [], scorecard = [], skipped = [], channels = [];
  const goal = (key, value, basis = null) => settings.push({ key, value, basis });
  for (const [name, value] of Object.entries(read.values)) {
    if (GOAL_KEYS.includes(name)) goal(name, value, read.basis[name] || null);
    else if (NESTED[name] && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [sub, v] of Object.entries(value)) { if (NESTED[name][sub]) goal(NESTED[name][sub], v); else skipped.push({ name: `${name}.${sub}`, why: 'not a setting' }); }
    } else if (SCORECARD_NAMES[name]) scorecard.push({ key: SCORECARD_NAMES[name], value });
    else if (name === 'channels') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'channels: one indented line a channel, as slug: {name: …}' };
      for (const [slug, fields] of Object.entries(value)) {
        if (!SLUG.test(slug)) return { error: `channels.${slug}: a slug is lower-case letters, digits and _` };
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return { error: `channels.${slug}: write its fields as {name: …, kind: …}` };
        const odd = Object.keys(fields).find(k => !CHANNEL_FILE_FIELDS.includes(k));
        if (odd) return { error: `channels.${slug}.${odd} is not a channel field` };
        channels.push({ slug, ...fields });
      }
    } else if (name === 'status' && value && typeof value === 'object') { for (const k of ['green', 'amber']) if (value[k] != null) scorecard.push({ key: `${k}_pct`, value: asPct(value[k]) }); }
    else skipped.push({ name, why: SKIPPED[name] || 'not a setting' });
  }
  for (const s of settings) { const row = goalRow(s.key), wrong = s.value == null ? 'no value' : goalValueError(row, s.value); if (wrong) return { error: `${s.key}: ${wrong}` }; }
  for (const s of scorecard) { const row = SCORECARD_ROWS.find(r => r.key === s.key), wrong = s.value == null ? 'no value' : scorecardValueError(row, s.value); if (wrong) return { error: `${row.name}: ${wrong}` }; }
  const twice = [...settings, ...scorecard].map(s => s.key).find((k, i, all) => all.indexOf(k) !== i);
  if (twice) return { error: `${twice} is in the file twice` };
  if (!settings.length && !scorecard.length && !channels.length) return { error: 'The file names no setting' };
  return { settings, scorecard, channels, skipped };
}
