import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { weeklyReads, weekBody, firstMeetings, toDateReads, targetRows, actualRows, setWeekTargets, pendingError } from './weeklyTargets.js';
import { fileRatio, visitors, MEASURED, MODEL, NO_FILE_FIGURE } from './funnelInOut.js';
import { isSigned } from './accountFunnel.js';
import { mondayOf, addDays, emailCapacity } from '../../src/utils/weeklyTargets.js';

// targets-suggest-v1 - this week's targets as the year goal would set them, in TWO columns. Computed, never modelled:
// no Claude call decides a number, and no rate is a constant here.
//   at the plan file's rates        every step the plan file's own column ratio. The ONLY column "Use this" writes.
//   at Prospector's rates today     a measured rate (the trailing scorecard_rate_weeks closed weeks) where it has a
//                                   base, else the file's ratio, tagged. Read-only: it is the gap, not a target.
//   remaining = the year goal (the last "Covered lives to date" in the plan file) - covered lives to date (G6's read)
//   signed lives a week = remaining ÷ the target weeks after this one, then back up the funnel, ONE rate a step:
//   ÷ close rate -> lives in first meetings · ÷ lives per meeting -> first meetings · ÷ meet rate -> high-intent lives ·
//   first meetings × emails per meeting -> emails delivered · emails × reply rate -> replies
// In the second column a step whose measured rate rests on fewer than RATE_MIN_EVENTS events (or is 0 where the step
// divides by it) takes the plan file's ratio and says so. New employers, Fortune 500, strategic partners and LinkedIn have no rate: the plan file's figure stands.
//   GET  goals/targets-suggest        (Viewer) the week's lines, each with its arithmetic
//   POST goals/targets-suggest/plan   (Owner)  { measures } -> what WOULD change, as the confirm card says it. No write.
//   POST goals/targets-suggest/act    (Owner)  the plan's `confirm` -> ONE row update + ONE 'suggest_apply' event
//   Undo = POST goals/weekly-targets/events/:id/undo.
export const SUGGEST_ROWS = [
  ['lives_signed_total', 'Covered lives signed'], ['lives_in_first_meetings', 'Lives in first meetings'], ['first_meetings', 'First meetings (companies)'],
  ['high_intent_lives', 'High-intent lives'], ['emails_delivered', 'Emails delivered'], ['replies', 'Replies'], ['new_employers_reached', 'New employers reached'],
  ['fortune500_reached', 'Fortune 500 reached'], ['strategic_partners_to_date', 'Strategic partners signed to date'], ['linkedin_tasks', 'LinkedIn tasks'],
];
export const APPLY_KEYS = ['lives_signed_total', 'lives_in_first_meetings', 'first_meetings', 'high_intent_lives', 'emails_delivered'];
const NO_RATE_KEYS = ['new_employers_reached', 'fortune500_reached', 'strategic_partners_to_date', 'linkedin_tasks'];
export const AT_PLAN_RATES = 'at the plan file’s rates', AT_TODAY_RATES = 'at Prospector’s rates today', FROM_FILE = 'the plan file';
export const UNDO_SECONDS = 8;
// A measured rate needs a base: this many of its events in the window (signed clients, first meetings, replies), else
// the step takes the plan file's ratio. The settings row scorecard_rate_min_events replaces this default with the next
// sales_settings migration (rulings Dec 14 6:15 PM).
export const RATE_MIN_EVENTS = 5;
export const tooFew = (n, min = RATE_MIN_EVENTS) => `model · too few to measure (${n} of ${min})`;
const LABEL = Object.fromEntries(SUGGEST_ROWS);
const reply = (status, body) => ({ status, body });
const day = v => String(v || '').slice(0, 10);
const sum = (list, f) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const fmt = v => (Math.round(Number(v) * 10) / 10).toLocaleString('en-US');
const pct = r => `${fmt(r * 100)} %`;
const weeksWord = n => `${n} closed week${n === 1 ? '' : 's'}`;

// One step's rate: measured when the window holds enough of its events (and, for a step that divides by it, the rate
// is above 0), else the plan file's ratio, else none. said = the words the arithmetic line prints for it.
function pickRate({ word, n, d, events, parts, model, show, span, divides = true }) {
  const few = events < RATE_MIN_EVENTS;
  if (!few && d > 0 && (n > 0 || !divides)) return { value: n / d, tag: MEASURED, n, d, events, said: `${show(n / d)} ${MEASURED} ${word} (${parts}, ${span})` };
  const tag = few ? tooFew(events) : MODEL, why = few ? `${events} of ${RATE_MIN_EVENTS} in ${span}` : `${parts} over ${span} is 0`;
  if (model > 0) return { value: model, tag, n, d, events, said: few ? `${show(model)} ${word}, ${tag}` : `${show(model)} ${word}, ${MODEL} (${why})` };
  return { value: null, tag: null, n, d, events, said: `no ${word}: ${few ? `too few to measure (${why})` : why}, and ${NO_FILE_FIGURE}` };
}
const fileRate = ({ word, model, show }) => (model > 0 ? { value: model, tag: MODEL, said: `${show(model)} ${word}, ${MODEL}` } : { value: null, tag: null, said: `no ${word}: ${NO_FILE_FIGURE}` });

// Pure. inputs = loadWeekInputs'; targets / actuals = the stored rows (any weeks).
export function buildSuggestion({ inputs, targets = [], actuals = [], weekStart, today, now = Date.now() }) {
  const sorted = [...targets].sort((a, b) => day(a.week_start).localeCompare(day(b.week_start)));
  const row = sorted.find(t => day(t.week_start) === weekStart) || null;
  const yearEnd = [...sorted].reverse().find(t => t.lives_to_date != null) || null;
  const goal = yearEnd ? Number(yearEnd.lives_to_date) : null;
  const covered = toDateReads(inputs, weekStart).covered_lives.value;
  const weeksLeft = yearEnd ? sorted.filter(t => day(t.week_start) > weekStart && day(t.week_start) <= day(yearEnd.week_start)).length : 0;
  const file = k => (row && row[k] != null ? Number(row[k]) : null);

  const N = inputs.settings.rate_weeks, from = addDays(weekStart, -7 * N), to = addDays(weekStart, -1), span = weeksWord(N);
  const closed = Array.from({ length: N }, (_, i) => weekBody({ inputs, targets, actuals, week: addDays(weekStart, -7 * (i + 1)), today, now }));
  const total = m => sum(closed, b => b.measures.find(x => x.measure === m)?.value);
  const met = firstMeetings(inputs, null, d => !!d && d >= from && d <= to);
  const metLives = sum(met.firsts, f => (f.company.type === 'partner' ? 0 : f.company.employees));
  const highIntent = new Set(visitors(inputs).filter(v => v.company && (v.tier === 'A' || v.tier === 'B')).map(v => v.company.key));
  const metSized = met.firsts.filter(f => highIntent.has(f.company.key) && f.company.type !== 'partner' && f.company.employees > 0);
  const signedClients = (inputs.rows.opportunities || []).filter(o => isSigned(o.client_status) && day(o.signed_date) >= from && day(o.signed_date) <= to).length;
  const signed = total('lives_signed'), emails = total('emails_delivered'), meetings = total('first_meetings'), replies = total('replies'), visiting = total('high_intent_lives');
  // The file's ratio leaves this week's own row out: "Use this" writes that row, and a ratio that read it back would
  // move the suggestion with every write.
  const others = sorted.filter(t => day(t.week_start) !== weekStart);
  const model = (a, b) => fileRatio(others, a, b).rate;
  const specs = {
    close: { word: 'close rate', n: signed, d: metLives, events: signedClients, parts: `${fmt(signed)} signed lives ÷ ${fmt(metLives)} lives in first meetings`, model: model('lives_signed_direct', 'lives_in_first_meetings'), show: pct, span },
    lives_per_meeting: { word: 'lives per meeting', n: sum(metSized, f => f.company.employees), d: metSized.length, events: metSized.length, parts: `${fmt(sum(metSized, f => f.company.employees))} lives ÷ ${fmt(metSized.length)} tier A and B companies met`, model: model('lives_in_first_meetings', 'first_meetings'), show: fmt, span },
    meet: { word: 'meet rate', n: metLives, d: visiting, events: met.firsts.length, parts: `${fmt(metLives)} lives in first meetings ÷ ${fmt(visiting)} high-intent lives`, model: model('lives_in_first_meetings', 'high_intent_lives'), show: pct, span },
    emails_per_meeting: { word: 'emails per meeting', n: emails, d: meetings, events: meetings, parts: `${fmt(emails)} emails ÷ ${fmt(meetings)} first meetings`, model: model('emails_delivered', 'first_meetings'), show: fmt, span },
    reply: { word: 'reply rate', n: replies, d: emails, events: replies, parts: `${fmt(replies)} replies ÷ ${fmt(emails)} emails`, model: null, show: pct, span, divides: false },
  };
  const ratesBy = pick => Object.fromEntries(Object.entries(specs).map(([k, spec]) => [k, pick(spec)]));
  const rates = ratesBy(pickRate);

  const remaining = goal == null ? null : Math.max(0, goal - covered);
  const head = goal == null ? [null, 'not suggested: the plan file has no “Covered lives to date” figure to read the year goal from']
    : !weeksLeft ? [null, `not suggested: the plan file has no target week after the week of ${weekStart}`]
      : [Math.round(remaining / weeksLeft), goal - covered > 0
        ? `${fmt(goal)} − ${fmt(covered)} = ${fmt(remaining)} over ${weeksLeft} week${weeksLeft === 1 ? '' : 's'} = ${fmt(Math.round(remaining / weeksLeft))} signed lives/week`
        : `${fmt(goal)} − ${fmt(covered)}: the year goal is covered, 0 signed lives/week needed`];
  const chain = by => {
    const col = {};
    const line = (key, value, tag, arithmetic) => { col[key] = { value, tag, arithmetic }; return value; };
    const step = (key, base, baseKey, rate, op, digits, unit) => {
      if (base == null) return line(key, null, null, `not suggested: ${LABEL[baseKey]} has no suggestion`);
      if (rate.value == null) return line(key, null, null, `not suggested: ${rate.said}`);
      const raw = op === '×' ? base * rate.value : base / rate.value, value = digits ? Math.round(raw * 10) / 10 : Math.round(raw);
      return line(key, value, rate.tag, `${fmt(base)} ${op} ${rate.said} = ${fmt(value)} ${unit}`);
    };
    const perWeek = line('lives_signed_total', head[0], null, head[1]);
    const meetingLives = step('lives_in_first_meetings', perWeek, 'lives_signed_total', by.close, '÷', 0, 'lives in first meetings/week');
    const firsts = step('first_meetings', meetingLives, 'lives_in_first_meetings', by.lives_per_meeting, '÷', 1, 'first meetings/week');
    step('high_intent_lives', meetingLives, 'lives_in_first_meetings', by.meet, '÷', 0, 'high-intent lives/week');
    const sends = step('emails_delivered', firsts, 'first_meetings', by.emails_per_meeting, '×', 0, 'emails delivered/week');
    step('replies', sends, 'emails_delivered', by.reply, '×', 0, 'replies/week');
    for (const k of NO_RATE_KEYS) line(k, file(k), null, file(k) == null ? `no rate — ${NO_FILE_FIGURE}` : `no rate — the plan file’s ${fmt(file(k))} stands`);
    return col;
  };
  const plan = chain(ratesBy(fileRate)), todays = chain(rates);
  const cap = emailCapacity(weekStart, inputs.settings), sendsToday = todays.emails_delivered.value, sendsPlan = plan.emails_delivered.value;
  if (cap > 0 && sendsToday > cap) todays.emails_delivered.capacity = { cap, times: Math.round((sendsToday / cap) * 10) / 10, text: `${fmt(sendsToday / cap)}× the week’s capacity` };
  const gap = sendsToday == null || !(sendsPlan > 0) ? null : { times: Math.round((sendsToday / sendsPlan) * 100) / 100,
    text: sendsToday >= sendsPlan ? `at today’s rates the plan needs ${fmt(sendsToday / sendsPlan)}× the emails` : `at today’s rates the plan needs fewer emails than at the plan file’s rates (${fmt(sendsToday)} against ${fmt(sendsPlan)})` };
  const out = Object.fromEntries(SUGGEST_ROWS.map(([key, label]) => [key, { key, label, suggested: plan[key].value, file: file(key), tag: plan[key].tag, arithmetic: plan[key].arithmetic, column: APPLY_KEYS.includes(key) ? key : null, today: todays[key] }]));
  out.replies.file_text = NO_FILE_FIGURE;
  for (const k of NO_RATE_KEYS) out[k].no_rate = true;

  return {
    week_start: weekStart, today, target_row: row ? { label: row.label, week_start: day(row.week_start), quarter: row.quarter } : null,
    goal: yearEnd ? { value: goal, label: yearEnd.label, week_start: day(yearEnd.week_start) } : null, covered, remaining, weeks_left: weeksLeft,
    rate_weeks: N, min_events: RATE_MIN_EVENTS, window: { from, to }, tags: { measured: MEASURED, model: MODEL }, words: { suggested: AT_PLAN_RATES, today: AT_TODAY_RATES, file: FROM_FILE }, gap,
    rates: Object.fromEntries(Object.entries(rates).map(([k, r]) => [k, { value: r.value, tag: r.tag, n: r.n, d: r.d, events: r.events }])),
    order: SUGGEST_ROWS.map(r => r[0]), measures: Object.fromEntries(SUGGEST_ROWS.map(([k]) => [k, out[k]])),
  };
}

export async function suggest(supabase, businessId, { weekStart = null, now = Date.now() } = {}) {
  const today = laDateString(new Date(now)), week = weekStart || mondayOf(today);
  if (typeof week !== 'string' || mondayOf(week) !== week) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  const [inputs, targets, actuals] = await Promise.all([weeklyReads.inputs(supabase, businessId), targetRows(supabase, businessId), actualRows(supabase, businessId)]);
  return reply(200, buildSuggestion({ inputs, targets, actuals, weekStart: week, today, now }));
}

const said = v => (v == null ? 'not set' : fmt(v));
const asked = body => {
  const list = body?.measures;
  return Array.isArray(list) && list.length && list.every(k => APPLY_KEYS.includes(k)) && new Set(list).size === list.length ? list : null;
};

export async function planApply(supabase, { businessId, body = {}, now = Date.now() }) {
  const measures = asked(body);
  if (!measures) return reply(400, { error: `measures must list some of: ${APPLY_KEYS.join(', ')}` });
  const s = (await suggest(supabase, businessId, { now })).body;
  if (!s.target_row) return reply(409, { error: `The week of ${s.week_start} has no target row; import the weekly targets first` });
  const rows = measures.map(k => s.measures[k]).filter(m => m.suggested != null && m.suggested !== m.file);
  const skipped = measures.filter(k => !rows.some(m => m.key === k));
  if (!rows.length) return reply(200, { week_start: s.week_start, unchanged: true, rows: [], skipped, title: 'Nothing to change: this week’s targets already match the suggestion, or there is none.' });
  const one = rows.length === 1 ? rows[0] : null;
  return reply(200, {
    week_start: s.week_start, unchanged: false, skipped,
    title: one ? `Set this week’s ${one.label.toLowerCase()} target to ${fmt(one.suggested)} (was ${said(one.file)}). Undo for ${UNDO_SECONDS} s.` : `Set ${rows.length} of this week’s targets ${AT_PLAN_RATES}. Undo for ${UNDO_SECONDS} s.`,
    rows: rows.map(m => ({ key: m.key, title: m.label, kind: m.tag, from: said(m.file), to: fmt(m.suggested) })),
    confirm: { measures: rows.map(m => m.key), values: Object.fromEntries(rows.map(m => [m.key, m.suggested])), expect: Object.fromEntries(rows.map(m => [m.key, m.file])) },
  });
}

export async function actApply(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const measures = asked(body), { values, expect } = body;
  if (!measures) return reply(400, { error: `measures must list some of: ${APPLY_KEYS.join(', ')}` });
  if (!values || typeof values !== 'object' || !expect || typeof expect !== 'object') return reply(400, { error: 'send values and expect: what targets-suggest/plan returned' });
  const s = (await suggest(supabase, businessId, { now })).body;
  const moved = measures.find(k => s.measures[k].suggested == null || s.measures[k].suggested !== values[k]);
  if (moved) return reply(409, { error: 'The suggestion moved since you looked - reload', measure: moved });
  return setWeekTargets(supabase, {
    businessId, userId, week: s.week_start, set: Object.fromEntries(measures.map(k => [k, values[k]])), expect, kind: 'suggest_apply', now,
    detail: { rate_weeks: s.rate_weeks, lines: Object.fromEntries(measures.map(k => [k, { tag: s.measures[k].tag, arithmetic: s.measures[k].arithmetic }])) },
  });
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = fn => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'The workspace owner sets the weekly targets' }));
export const suggestRoute = guard(req => suggest(getSupabase(), req.params.businessId));
export const planApplyRoute = guard(ownerOnly(req => planApply(getSupabase(), who(req))));
export const actApplyRoute = guard(ownerOnly(req => actApply(getSupabase(), who(req))));
