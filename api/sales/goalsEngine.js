import { createHash } from 'node:crypto';
import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { loadChannels } from './channels.js';
import { targetRows, pendingError } from './weeklyTargets.js';
import { SCORECARD_SETTING_KEYS, mondayOf, addDays } from '../../src/utils/weeklyTargets.js';
import { GOAL_KEYS } from '../../src/utils/goalSettings.js';

// goals-loop-v1 Stage 2 - the regenerator: the weekly targets COMPUTED from the owner's goal settings (D3, as ruled
// Dec 22 01:15). Nothing here is a default: a formula whose settings are not typed writes nothing and its keys are
// named - the emails formula too: it reads the senders and the cap only once they are TYPED on Scorecard settings
// (the gauges keep their defaults; a generated target does not start from one).
//   business targets  sales_weekly_targets, one wide row a week. typed > formula > imported (rulings Dec 22 11:30,
//                     R5): a cell marked 'typed' in `sources` stands; every other cell a formula computes is written
//                     and marked 'formula'. An imported figure no formula computes stands.
//   channel targets   sales_category_weekly_targets, one narrow row, source 'formula', by the same rule.
//   weeks             ramp and plan weeks from this week on; an earlier week is never rewritten. A stored row's label
//                     says its phase; the three dates only make the weeks the table does not hold yet, and a label
//                     the dates disagree with is said in the report, never changed.
// A formula reads the target that STANDS for the week it builds on (a typed figure, else its own).
//   POST goals/plan/regenerate { apply, expect }             (Owner) without apply: what would change. With: the write
//                                                            and ONE 'regenerate' event.
//   POST goals/plan/regenerate/events/:id/undo               (Owner) the latest one, while nothing it wrote has moved
// 0 Apollo, 0 Claude.
export const QUARTER_WEEKS = 13, PLAN_WEEKS = 52;
export const FORMULA_COLUMNS = ['emails_delivered', 'replies_target', 'first_meetings', 'lives_signed_total', 'lives_signed_direct', 'lives_signed_strategic', 'lives_to_date', 'signed_employers_target', 'qualified_employers_target', 'strategic_partners_to_date'];
export const COLUMN_WORD = { emails_delivered: 'Emails delivered', replies_target: 'Replies', first_meetings: 'First meetings', lives_signed_total: 'Covered lives signed', lives_signed_direct: 'Covered lives signed: direct', lives_signed_strategic: 'Covered lives signed: partners', lives_to_date: 'Covered lives to date', signed_employers_target: 'Signed employers', qualified_employers_target: 'Qualified employers', strategic_partners_to_date: 'Strategic partners signed to date' };
export const NOT_GENERATED = { fortune500_reached: 'waits for the Fortune 500 list', high_intent_lives: 'stays imported or typed' };
export const CHANNEL_MEASURES = ['lives', 'first_meeting'];
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const day = v => String(v || '').slice(0, 10);
const num = v => (v == null ? null : Number(v));
const r1 = x => Math.round(x * 10) / 10;
const n = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
const total = list => list.reduce((s, x) => s + x, 0);
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const phaseOf = row => row.phase || (row.label === 'Actual' ? 'history' : row.label === 'Ramp' ? 'ramp' : 'plan');

// A quarter's figure over its 13 weeks: figure ÷ 13 × shape, the shape a line from start to end. Whole numbers; the
// last week carries what the rounding left, so the weeks sum to the quarter exactly. -> { weeks, carried }
export function shaped(figure, start, end) {
  const weeks = Array.from({ length: QUARTER_WEEKS }, (_, i) => Math.round((figure / QUARTER_WEEKS) * (start + ((end - start) * i) / (QUARTER_WEEKS - 1))));
  const own = weeks[QUARTER_WEEKS - 1];
  weeks[QUARTER_WEEKS - 1] = Math.max(0, Math.round(figure) - total(weeks.slice(0, -1)));
  return { weeks, carried: weeks[QUARTER_WEEKS - 1] - own };
}
// Whole parts of a figure by weight that sum to it (the last part carries the rounding).
const parts = (figure, weights) => {
  const sum = total(weights), out = weights.map(w => (sum > 0 ? Math.round((figure * w) / sum) : 0));
  out[out.length - 1] = Math.max(0, Math.round(figure) - total(out.slice(0, -1)));
  return out;
};

// The weeks the plan covers: every stored ramp / plan row, plus the weeks the dates name that the table lacks.
function gridOf(goal, stored, notes) {
  const byWeek = new Map(), start = goal.count_lives_from || null, ramp = goal.ramp_start || null;
  const dated = new Map();
  if (start) for (let i = 0; i < PLAN_WEEKS; i += 1) dated.set(addDays(start, 7 * i), { label: `W${i + 1}`, phase: 'plan', quarter: `Q${Math.floor(i / QUARTER_WEEKS) + 1} ${addDays(start, 3).slice(0, 4)}` });
  if (start && ramp) for (let w = ramp; w < start; w = addDays(w, 7)) dated.set(w, { label: 'Ramp', phase: 'ramp', quarter: `${MONTH[Number(w.slice(5, 7)) - 1]} ${w.slice(0, 4)}` });
  for (const row of stored) {
    const w = day(row.week_start), phase = phaseOf(row), says = dated.get(w);
    if (says && says.label !== row.label) notes.push(`The week of ${w} is labelled ${row.label}; the dates say ${says.label}. The label stands.`);
    if (!says && start && phase !== 'history') notes.push(`The week of ${w} is labelled ${row.label}; the dates put it outside the plan. The label stands.`);
    if (phase !== 'history') byWeek.set(w, { week_start: w, label: row.label, quarter: row.quarter ?? null, phase, row });
  }
  for (const [w, d] of dated) if (!byWeek.has(w) && !stored.some(r => day(r.week_start) === w)) byWeek.set(w, { week_start: w, ...d, row: null });
  return [...byWeek.values()].sort((a, b) => a.week_start.localeCompare(b.week_start)).map(g => {
    const m = /^W(\d+)$/.exec(g.label), no = g.phase === 'plan' && m ? Number(m[1]) : null;
    return { ...g, no, q: no ? Math.floor((no - 1) / QUARTER_WEEKS) : null, i: no ? (no - 1) % QUARTER_WEEKS : null };
  });
}

// Pure. goal = { key: value } (a key not typed is absent or null); scorecard = the four inputs AS TYPED (null = not
// typed: people_sending, email_cap, email_cap_after, email_cap_after_date); weeks = the stored
// sales_weekly_targets rows; channels = the live channel rows.
// -> { grid: [{ week_start, label, quarter, phase, row, cells: { column: { value, basis } } }],
//      channel: [{ vertical_key, week_start, measure, target, basis }], missing: { measure: [keys] }, notes: [line] }
export function computePlan({ goal: typed = {}, scorecard, weeks: stored = [], channels = [] }) {
  const goal = Object.fromEntries(GOAL_KEYS.filter(k => typed[k] != null).map(k => [k, typed[k]]));
  const notes = [], missing = {};
  const need = (measure, ...keys) => { const miss = keys.filter(k => goal[k] == null); if (miss.length) missing[measure] = [...new Set([...(missing[measure] || []), ...miss])]; return !miss.length; };
  const grid = gridOf(goal, stored, notes).map(g => ({ ...g, cells: {} }));
  if (!grid.length) need('weeks', 'count_lives_from', 'ramp_start');
  const at = new Map(grid.map(g => [g.week_start, g]));
  const set = (g, column, value, basis) => { g.cells[column] = { value, basis: String(basis).slice(0, 200) }; };
  // The figure a later formula builds on: what a member typed, else this run's own, else what is stored.
  const standing = (g, column) => {
    const kept = g.row && g.row[column] != null && (g.row.sources || {})[column] === 'typed' ? Number(g.row[column]) : null;
    return kept ?? g.cells[column]?.value ?? num(g.row?.[column]);
  };
  const plan = grid.filter(g => g.no != null), Q = goal.quarter_added_lives || null, year = Q ? total(Q) : null;

  need('first_meetings', 'meetings_dec', 'meetings_q1_start', 'meetings_q1_end', 'meetings_q2', 'meetings_q3', 'meetings_q4');
  const has = (...keys) => keys.every(k => goal[k] != null);
  const qualified = need('qualified_employers_target', 'qualified_per_week');
  const emails = ['senders', 'email_cap'].filter(k => scorecard[k === 'senders' ? 'people_sending' : k] == null);
  if (emails.length) missing.emails_delivered = emails;
  for (const g of grid) {
    const later = scorecard.email_cap_after != null && scorecard.email_cap_after_date && g.week_start >= scorecard.email_cap_after_date, perDay = later ? scorecard.email_cap_after : scorecard.email_cap;
    if (!emails.length) set(g, 'emails_delivered', perDay * scorecard.people_sending * 5, `${n(scorecard.people_sending)} senders × ${n(perDay)} a day × 5 days`);
    if (g.phase === 'ramp') { if (has('meetings_dec')) set(g, 'first_meetings', goal.meetings_dec, 'the ramp’s figure'); }
    else if (g.q === 0) { if (has('meetings_q1_start', 'meetings_q1_end')) set(g, 'first_meetings', r1(goal.meetings_q1_start + ((goal.meetings_q1_end - goal.meetings_q1_start) * g.i) / (QUARTER_WEEKS - 1)), `Q1 in a line from ${n(goal.meetings_q1_start)} to ${n(goal.meetings_q1_end)}, week ${g.i + 1} of 13`); }
    else if (g.q != null && has(`meetings_q${g.q + 1}`)) set(g, 'first_meetings', goal[`meetings_q${g.q + 1}`], `Q${g.q + 1}’s figure`);
    if (qualified) set(g, 'qualified_employers_target', goal.qualified_per_week, 'the same every week');
  }

  const livesOk = need('lives_signed_total', 'quarter_added_lives', 'shape_start', 'shape_end');
  const directOk = need('lives_signed_direct', 'direct_total', 'q1_all_direct');
  if (livesOk) {
    const byQuarter = Q.map(q => shaped(q, goal.shape_start, goal.shape_end));
    byQuarter.forEach((s, q) => { if (s.carried) notes.push(`Q${q + 1}: week 13 carries ${s.carried > 0 ? '+' : '−'}${n(Math.abs(s.carried))} so the quarter sums to ${n(Q[q])} lives.`); });
    for (const g of plan) set(g, 'lives_signed_total', byQuarter[g.q].weeks[g.i], `Q${g.q + 1}: ${n(Q[g.q])} ÷ 13 × shape, week ${g.i + 1}`);
    if (directOk) {
      const rest = goal.direct_total - Q[0];
      const direct = goal.q1_all_direct ? (rest < 0 ? null : [Q[0], ...parts(rest, Q.slice(1))]) : parts(goal.direct_total, Q);
      if (!direct || direct.some((d, q) => d > Q[q])) notes.push('Direct and partner lives are not generated: the direct total does not fit inside the quarters’ lives.');
      else {
        const split = direct.map(d => shaped(d, goal.shape_start, goal.shape_end).weeks);
        for (const g of plan) set(g, 'lives_signed_direct', Math.min(split[g.q][g.i], g.cells.lives_signed_total.value), `Q${g.q + 1}: ${n(direct[g.q])} direct ÷ 13 × shape, week ${g.i + 1}`);
      }
    }
  }
  let running = 0, broken = false;
  for (const g of plan) {
    const all = standing(g, 'lives_signed_total'), direct = standing(g, 'lives_signed_direct');
    if (g.cells.lives_signed_direct && all != null && direct != null && all >= direct) set(g, 'lives_signed_strategic', all - direct, 'covered lives signed − direct');
    if (all == null) broken = true;
    if (!broken && livesOk) { running += all; set(g, 'lives_to_date', running, 'the running sum of covered lives signed, plan weeks'); }
  }
  if (need('strategic_partners_to_date', 'partners_target_q')) {
    const P = goal.partners_target_q;
    for (const g of plan) set(g, 'strategic_partners_to_date', r1(total(P.slice(0, g.q)) + (P[g.q] * (g.i + 1)) / QUARTER_WEEKS), `Q${g.q + 1}: ${n(P[g.q])} signed in the quarter, in even steps`);
  }
  const replies = need('replies_target', 'reply_rate'), signed = need('signed_employers_target', 'close_rate', 'sign_lag_weeks');
  for (const g of grid) {
    const emails = standing(g, 'emails_delivered');
    if (replies && emails != null) set(g, 'replies_target', r1(emails * goal.reply_rate), `${n(emails)} emails × ${n(goal.reply_rate)}`);
    const from = signed ? at.get(addDays(g.week_start, -7 * goal.sign_lag_weeks)) : null, met = from ? standing(from, 'first_meetings') : null;
    if (met != null) set(g, 'signed_employers_target', r1(met * goal.close_rate), `${n(met)} first meetings ${n(goal.sign_lag_weeks)} weeks earlier × ${n(goal.close_rate)}`);
  }

  const channel = [], noTarget = [];
  for (const c of channels) {
    const lives = c.lives_target ?? (c.share != null && year != null ? c.share * year : null);
    if (lives == null && c.meetings_per_week == null) { noTarget.push(c.name); continue; }
    if (lives != null && livesOk && year > 0) {
      const split = parts(lives, Q).map(q => shaped(q, goal.shape_start, goal.shape_end).weeks);
      for (const g of plan) channel.push({ vertical_key: c.key, week_start: g.week_start, measure: 'lives', target: split[g.q][g.i], basis: `${n(lives)} lives in the year, by quarter as the plan’s, week ${g.i + 1} of 13`.slice(0, 200) });
    }
    if (c.meetings_per_week != null) for (const g of grid) channel.push({ vertical_key: c.key, week_start: g.week_start, measure: 'first_meeting', target: c.meetings_per_week, basis: 'the channel’s first meetings a week' });
  }
  if (noTarget.length) notes.push(`No lives target or meetings a week typed: ${noTarget.join(', ')}.`);
  return { grid, channel, missing, notes };
}

const same = (a, b) => (a == null || b == null ? a == null && b == null : Number(a) === Number(b));
const cellKey = r => `${r.vertical_key}|${day(r.week_start)}|${r.measure}`;
// What a run would write, from `from` (a Monday) on. channelStored = the channels' own target rows.
export function diffPlan(plan, { channelStored = [], from }) {
  const weeks = [];
  for (const g of plan.grid) {
    if (g.week_start < from) continue;
    const sources = { ...(g.row?.sources || {}) }, basis = { ...(g.row?.basis || {}) }, set = {}, before = {};
    for (const col of FORMULA_COLUMNS) {
      const cell = g.cells[col], src = sources[col] || null, held = num(g.row?.[col]);
      if (src === 'typed' || (!cell && src !== 'formula')) continue;
      if (cell && same(held, cell.value) && src === 'formula' && basis[col] === cell.basis) continue;
      before[col] = { value: held, source: src, basis: (g.row?.basis || {})[col] ?? null };
      set[col] = cell ? cell.value : null;
      if (cell) { sources[col] = 'formula'; basis[col] = cell.basis; } else { delete sources[col]; delete basis[col]; }
    }
    if (Object.keys(set).length) weeks.push({ week_start: g.week_start, existed: !!g.row, label: g.label, quarter: g.quarter, phase: g.phase, set, sources, basis, before });
  }
  const stored = new Map(channelStored.map(r => [cellKey(r), r])), wanted = new Map(plan.channel.filter(r => r.week_start >= from).map(r => [cellKey(r), r]));
  const write = [], remove = [];
  for (const [key, r] of wanted) {
    const s = stored.get(key);
    if (s && s.source === 'typed') continue;
    if (!s || s.source !== 'formula' || !same(s.target, r.target) || (s.basis ?? null) !== r.basis) write.push({ ...r, before: s ? { target: num(s.target), basis: s.basis ?? null, source: s.source, detail: s.detail ?? null } : null });
  }
  for (const [key, s] of stored) if (s.source === 'formula' && day(s.week_start) >= from && !wanted.has(key)) remove.push({ vertical_key: s.vertical_key, week_start: day(s.week_start), measure: s.measure, before: { target: num(s.target), basis: s.basis ?? null, source: 'formula', detail: null } });
  return { weeks, channel: { write, remove } };
}

const CHANNEL_ROWS = 'vertical_key.ilike.ch_%';
const channelTargets = (supabase, businessId) => selectAllPages(() => supabase.from('sales_category_weekly_targets').select('id, vertical_key, week_start, measure, target, source, basis, detail').eq('business_id', businessId).or(CHANNEL_ROWS).in('measure', CHANNEL_MEASURES).order('week_start').order('vertical_key').order('measure'));
export async function loadGoalValues(supabase, businessId) {
  const rows = must(await supabase.from('sales_goal_settings').select('key, value, updated_at').eq('business_id', businessId));
  return { values: Object.fromEntries(rows.filter(r => r.value != null).map(r => [r.key, r.value])), rows };
}
async function readAll(supabase, businessId) {
  const [goal, settingsRow, weeks, channels, channelStored] = await Promise.all([
    loadGoalValues(supabase, businessId),
    supabase.from('sales_settings').select(SCORECARD_SETTING_KEYS.join(', ')).eq('business_id', businessId).maybeSingle().then(must),
    targetRows(supabase, businessId), loadChannels(supabase, businessId), channelTargets(supabase, businessId),
  ]);
  const typed = k => settingsRow?.[`scorecard_${k}`] ?? null;
  return { goal: goal.values, scorecard: { people_sending: num(typed('people_sending')), email_cap: num(typed('email_cap')), email_cap_after: num(typed('email_cap_after')), email_cap_after_date: typed('email_cap_after_date') ? day(typed('email_cap_after_date')) : null }, weeks, channels: channels.live, channelStored };
}

// The plan as the settings compute it now, by week: what a typed cell's formula would be. -> Map week -> { column: { value, basis } }
export async function formulaCells(supabase, businessId) {
  const read = await readAll(supabase, businessId), plan = computePlan(read);
  return { weeks: new Map(plan.grid.map(g => [g.week_start, g.cells])), channel: new Map(plan.channel.map(r => [cellKey(r), r.target])) };
}

const print = d => createHash('sha1').update(JSON.stringify([d.weeks.map(w => [w.week_start, w.set]), d.channel.write.map(r => [cellKey(r), r.target]), d.channel.remove.map(cellKey)])).digest('hex').slice(0, 16);
function report(plan, diff, from) {
  const columns = FORMULA_COLUMNS.filter(c => diff.weeks.some(w => c in w.set)), cells = total(diff.weeks.map(w => Object.keys(w.set).length));
  const missingKeys = [...new Set(Object.values(plan.missing).flat())].sort(), rows = diff.channel.write.length + diff.channel.remove.length;
  const unchanged = !cells && !rows;
  return {
    week_from: from, unchanged, weeks: diff.weeks.length, new_weeks: diff.weeks.filter(w => !w.existed).length, cells, measures: columns, channel_rows: { written: diff.channel.write.length, removed: diff.channel.remove.length },
    missing: plan.missing, missing_keys: missingKeys, not_generated: NOT_GENERATED, notes: plan.notes,
    text: unchanged ? 'Nothing to write: the targets already match the settings.' : `Regenerate the targets from the week of ${from}?`,
    lines: [
      ...(unchanged ? [] : [`${n(cells)} target${cells === 1 ? '' : 's'} in ${n(diff.weeks.length)} week${diff.weeks.length === 1 ? '' : 's'}${columns.length ? `: ${columns.map(c => COLUMN_WORD[c]).join(', ')}` : ''}.`]),
      ...(rows ? [`${n(diff.channel.write.length)} channel target${diff.channel.write.length === 1 ? '' : 's'} written, ${n(diff.channel.remove.length)} removed.`] : []),
      'A typed figure stands; a formula outranks an imported one. Earlier weeks are not touched.',
      ...Object.entries(plan.missing).map(([m, keys]) => `${COLUMN_WORD[m] || (m === 'weeks' ? 'No week to plan' : m)}: not generated, ${keys.join(', ')} not set.`),
      ...plan.notes,
    ],
  };
}

const weekPatch = (w, userId, at) => ({ ...w.set, sources: w.sources, basis: w.basis, updated_by: userId, updated_at: at });
async function writeDiff(supabase, businessId, diff, userId, at) {
  const fresh = diff.weeks.filter(w => !w.existed);
  if (fresh.length) must(await supabase.from('sales_weekly_targets').insert(fresh.map(w => ({ business_id: businessId, week_start: w.week_start, label: w.label, quarter: w.quarter, phase: w.phase, ...weekPatch(w, userId, at) }))).select('id'));
  for (const w of diff.weeks.filter(x => x.existed)) must(await supabase.from('sales_weekly_targets').update(weekPatch(w, userId, at)).eq('business_id', businessId).eq('week_start', w.week_start).select('id'));
  const { write, remove } = diff.channel;
  if (write.length) must(await supabase.from('sales_category_weekly_targets').upsert(write.map(r => ({ business_id: businessId, vertical_key: r.vertical_key, week_start: r.week_start, measure: r.measure, target: r.target, source: 'formula', basis: r.basis, detail: null, typed_by: null, typed_at: null, updated_by: userId, updated_at: at })), { onConflict: 'business_id,vertical_key,week_start,measure' }).select('id'));
  for (const r of remove) must(await supabase.from('sales_category_weekly_targets').delete().eq('business_id', businessId).eq('vertical_key', r.vertical_key).eq('week_start', r.week_start).eq('measure', r.measure).eq('source', 'formula').select('id'));
}
// Put back what a run replaced. A week the run made goes again when nothing else was typed on it.
const KEPT_ON_A_ROW = ['decision_text', 'lever', 'linkedin_tasks', 'new_employers_reached', 'seif_new_employers', 'fortune500_reached', 'fortune500_to_date', 'qualified_lives_visiting', 'high_intent_lives', 'lives_in_first_meetings', 'registered_users'];
async function putBack(supabase, businessId, saved, userId, at) {
  for (const w of saved.weeks) {
    const row = must(await supabase.from('sales_weekly_targets').select('*').eq('business_id', businessId).eq('week_start', w.week_start).maybeSingle());
    if (!row) continue;
    const cols = Object.keys(w.cells), sources = { ...(row.sources || {}) }, basis = { ...(row.basis || {}) }, set = {};
    for (const c of cols) { const b = w.cells[c]; set[c] = b.value; if (b.source) sources[c] = b.source; else delete sources[c]; if (b.basis != null) basis[c] = b.basis; else delete basis[c]; }
    const empty = !w.existed && !KEPT_ON_A_ROW.some(k => row[k] != null) && FORMULA_COLUMNS.every(c => cols.includes(c) || row[c] == null);
    if (empty) must(await supabase.from('sales_weekly_targets').delete().eq('business_id', businessId).eq('id', row.id).select('id'));
    else must(await supabase.from('sales_weekly_targets').update({ ...set, sources, basis, updated_by: userId, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
  }
  for (const r of saved.channel) {
    const q = () => supabase.from('sales_category_weekly_targets');
    const where = b => b.eq('business_id', businessId).eq('vertical_key', r.vertical_key).eq('week_start', r.week_start).eq('measure', r.measure);
    if (r.target == null) must(await where(q().delete()).eq('source', 'formula').select('id'));
    else must(await q().upsert({ business_id: businessId, vertical_key: r.vertical_key, week_start: r.week_start, measure: r.measure, target: r.target, source: r.source || 'formula', basis: r.basis, detail: r.detail ?? null, updated_by: userId, updated_at: at }, { onConflict: 'business_id,vertical_key,week_start,measure' }).select('id'));
  }
}

export async function regenerate(supabase, { businessId, userId = null, origin = 'manual', apply = false, expect = null, triggers = null, now = Date.now() }) {
  const from = mondayOf(laDateString(new Date(now))), read = await readAll(supabase, businessId);
  const plan = computePlan(read), diff = diffPlan(plan, { channelStored: read.channelStored, from }), body = report(plan, diff, from), stamp = print(diff);
  if (!apply) return reply(200, { ...body, applied: false, confirm: { apply: true, expect: stamp } });
  if (expect != null && expect !== stamp) return reply(409, { error: 'The plan moved since you looked - reload' });
  if (body.unchanged) return reply(200, { ...body, applied: false, nothing: body.text });
  const at = new Date(now).toISOString();
  const before = { weeks: diff.weeks.map(w => ({ week_start: w.week_start, existed: w.existed, cells: w.before })), channel: [...diff.channel.write, ...diff.channel.remove].map(r => ({ vertical_key: r.vertical_key, week_start: r.week_start, measure: r.measure, target: r.before?.target ?? null, basis: r.before?.basis ?? null, source: r.before?.source ?? null, detail: r.before?.detail ?? null })) };
  const after = { weeks: diff.weeks.map(w => ({ week_start: w.week_start, cells: w.set })), channel: [...diff.channel.write.map(r => ({ vertical_key: r.vertical_key, week_start: r.week_start, measure: r.measure, target: r.target })), ...diff.channel.remove.map(r => ({ vertical_key: r.vertical_key, week_start: r.week_start, measure: r.measure, target: null }))] };
  await writeDiff(supabase, businessId, diff, userId, at);
  try {
    const event = must(await supabase.from('sales_weekly_events').insert({ business_id: businessId, kind: 'regenerate', week_start: from, before, after, by_user: userId, origin, at,
      detail: { weeks: body.weeks, new_weeks: body.new_weeks, cells: body.cells, measures: body.measures, channel_rows: body.channel_rows, missing_keys: body.missing_keys, missing: body.missing, notes: body.notes, ...(triggers ? { triggers } : {}) } }).select('id, kind, at').single());
    return reply(200, { ...body, applied: true, done: `${n(body.cells)} target${body.cells === 1 ? '' : 's'} regenerated in ${n(body.weeks)} week${body.weeks === 1 ? '' : 's'}.`, event });
  } catch (e) { await putBack(supabase, businessId, before, userId, at); throw e; }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function undoRegenerate(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(eventId || '')) return reply(400, { error: 'send the event id' });
  const latest = must(await supabase.from('sales_weekly_events').select('*').eq('business_id', businessId).eq('kind', 'regenerate').order('at', { ascending: false }).limit(1))[0];
  if (!latest || latest.id !== eventId) return reply(409, { error: 'Only the latest regeneration can be undone' });
  if (latest.undone_at) return reply(409, { error: 'That regeneration is already undone' });
  const [weeks, channelStored] = await Promise.all([targetRows(supabase, businessId), channelTargets(supabase, businessId)]);
  const rowOf = new Map(weeks.map(r => [day(r.week_start), r])), cellOf = new Map(channelStored.map(r => [cellKey(r), r]));
  const moved = (latest.after?.weeks || []).some(w => { const r = rowOf.get(w.week_start); return !r || Object.entries(w.cells).some(([c, v]) => !same(r[c], v)); })
    || (latest.after?.channel || []).some(r => { const s = cellOf.get(cellKey(r)); return r.target == null ? !!s : !s || s.source !== 'formula' || !same(s.target, r.target); });
  if (moved) return reply(409, { error: 'A target it wrote has changed since; nothing was undone' });
  const at = new Date(now).toISOString();
  await putBack(supabase, businessId, latest.before, userId, at);
  must(await supabase.from('sales_weekly_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', latest.id).select('id'));
  const event = must(await supabase.from('sales_weekly_events').insert({ business_id: businessId, kind: 'undo', undo_of: latest.id, week_start: latest.week_start, detail: { weeks_restored: (latest.before?.weeks || []).length, channel_rows_restored: (latest.before?.channel || []).length }, by_user: userId, origin: 'manual', at }).select('id, kind, at').single());
  return reply(200, { undone: latest.id, event });
}

// R3 (rulings Dec 22 11:30) - a goal setting, a scorecard input or a channel row was saved: regenerate, once, a
// moment after the last save of the burst, in ONE event that names what changed. This process is the long-lived
// server, so the timer is its own; Monday's hook below is the catch-all for a run a restart swallowed.
export const REGENERATE_AFTER_MS = 2000;
const pending = new Map();
export function regenerateSoon(businessId, { userId = null, trigger, supabase = null, wait = REGENERATE_AFTER_MS } = {}) {
  const p = pending.get(businessId) || { triggers: new Set() };
  clearTimeout(p.timer);
  p.triggers.add(trigger); p.userId = userId;
  p.done = new Promise(resolve => {
    p.timer = setTimeout(() => {
      pending.delete(businessId);
      regenerate(supabase || getSupabase(), { businessId, userId: p.userId, apply: true, triggers: [...p.triggers] }).then(r => resolve(r), e => { console.error('[goals/regenerate] after a save:', e.message); resolve(null); });
    }, wait);
  });
  pending.set(businessId, p);
  return p.done;
}
// A route that changed an input: the same answer, and the regeneration booked behind it.
export const thenRegenerate = (fn, trigger) => async req => {
  const r = await fn(req);
  if (r.status < 300 && r.body?.applied !== false && !r.body?.unchanged) regenerateSoon(req.params.businessId, { userId: req.auth.user.id, trigger: trigger(req, r) });
  return r;
};

// D8 - the Monday hook, after the writer: regenerate when a goal setting, a scorecard input or a channel changed since
// the last regeneration (or none has run and a goal setting is typed). The button does the same by hand.
export async function regenerateIfDue(supabase, { businessId, now = Date.now() }) {
  const latest = q => q.order('at', { ascending: false }).limit(1).then(must).then(r => r[0]?.at || null);
  const [last, goal, channels, scorecardAt] = await Promise.all([
    latest(supabase.from('sales_weekly_events').select('at').eq('business_id', businessId).eq('kind', 'regenerate')),
    loadGoalValues(supabase, businessId), loadChannels(supabase, businessId),
    latest(supabase.from('sales_settings_events').select('at').eq('business_id', businessId).in('key', SCORECARD_SETTING_KEYS)),
  ]);
  if (!goal.rows.length) return { regenerate: 'no goal settings typed' };
  const newest = [...goal.rows.map(r => r.updated_at), ...channels.rows.map(r => r.updated_at), scorecardAt].filter(Boolean).sort().pop() || null;
  if (last && !(newest && Date.parse(newest) > Date.parse(last))) return { regenerate: 'settings unchanged' };
  const r = await regenerate(supabase, { businessId, origin: 'system', apply: true, now });
  return r.status === 200 ? { regenerated: r.body.applied ? r.body.cells : 0, regenerate_missing: r.body.missing_keys.length } : { regenerate_error: r.body.error };
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); } };
const ownerOnly = fn => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'The workspace owner regenerates the targets' }));
export const regenerateRoute = guard(ownerOnly(req => regenerate(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, apply: req.body?.apply === true, expect: req.body?.expect ?? null })));
export const undoRegenerateRoute = guard(ownerOnly(req => undoRegenerate(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, eventId: req.params.id })));
