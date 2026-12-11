import { addDays } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { cohortOf, funnelRollup } from './accountFunnel.js';
import { METRICS } from './weeklyMetrics.js';
import { STAGE_ORDER } from './pipelineStages.js';
import { CODE_VERTICALS, kindOf, storedVertical } from '../../src/constants/verticals.js';
import { verbalYesWords } from '../../src/constants/funnelWords.js';

// company-plan-v1 Stage 1 - the plan, pure over rows the route loads. A goal line stores a name, a measure, a period, a
// typed target and who owns it. It never stores a "to date": that is read from the measure's own source every time -
//   funnel      the account funnel (accountFunnel.js) over the companies first touched inside the line's period, to
//               today, narrowed to the line's vertical. A month's number is the companies first touched in that month.
//   scorecard   the weekly registry's series (weeklyMetrics.js) over the weeks whose Monday falls in the period: counts
//               add up, a rate is Σ numerator ÷ Σ denominator (ruling 4), a level is its latest week
//   outcome     the line's own confirm events ("a count you confirm"), or its Done mark ("yes / no by a date")
// - so a parent's to-date is the whole workspace's and a child's is its vertical's or its period's, each from the source;
// nothing is ever summed up from children (Q2). Nothing here is seeded: a plan with no rows is an empty plan.
export const LEVELS = ['company', 'quarter', 'month', 'week'];
export const CHILD_LEVEL = { company: 'quarter', quarter: 'month', month: 'week' };
export const MEASURE_KINDS = ['outcome_confirm', 'outcome_date', 'funnel', 'scorecard'];
export const OUTCOME_KEY = { outcome_confirm: 'confirm', outcome_date: 'by_date' };
export const FUNNEL_MEASURES = { approached: 'Companies approached', audience: 'Audience approached', returned: 'Came back', meeting: 'Meetings', client: 'Clients signed' };
// P12: the short tag a row carries.
const FUNNEL_TAG = { approached: 'approached', audience: 'audience', returned: 'came back', meeting: 'meetings', client: 'clients' };
// Q4: how far from the pace line still reads "On pace". The owner sets it once in Settings › Plan; this is what a
// workspace that has not set one reads (a UI band, REVISABLE - not a business figure).
export const DEFAULT_TOLERANCE_PCT = 10;
export const TOLERANCE_MAX_PCT = 50;
export const STATUS_WORD = { ahead: 'Ahead', on_pace: 'On pace', behind: 'Behind', done: 'Done', not_started: 'Not started', no_target: 'No target yet', no_pace: 'Not paced' };
export const STATUS_GLYPH = { ahead: '▲', on_pace: '●', behind: '▼', done: '✓', not_started: '○', no_target: '○', no_pace: '○' };
export const WEEK_FUNNEL_NOTE = 'Funnel measures have monthly targets; the Scorecard carries the weekly activity.';
export const NOT_FORECAST = '"On pace for" is this period to date ÷ the share of the period gone. It is not a forecast.';

const pad = n => String(n).padStart(2, '0');
const lastOfMonth = (y, m) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;
const monthName = (y, m) => new Date(Date.UTC(y, m - 1, 1, 12)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
const shortDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const firstMonday = d => addDays(d, (8 - new Date(`${d}T12:00:00Z`).getUTCDay()) % 7);

export const yearPeriod = year => ({ start: `${year}-01-01`, end: `${year}-12-31` });
// The periods under a line. A week belongs to the month its Monday falls in.
export function childPeriods({ level, period_start, period_end }) {
  const y = Number(period_start.slice(0, 4));
  if (level === 'company') return [1, 2, 3, 4].map(q => ({ name: `Q${q}`, start: `${y}-${pad(3 * q - 2)}-01`, end: lastOfMonth(y, 3 * q) }));
  if (level === 'quarter') { const m = Number(period_start.slice(5, 7)); return [m, m + 1, m + 2].map(k => ({ name: monthName(y, k), start: `${y}-${pad(k)}-01`, end: lastOfMonth(y, k) })); }
  if (level === 'month') { const out = []; for (let d = firstMonday(period_start); d <= period_end; d = addDays(d, 7)) out.push({ name: `Week of ${shortDay(d)}`, start: d, end: addDays(d, 6) }); return out; }
  return [];
}

// A typed number shared evenly over n periods. Whole numbers stay whole (the remainder goes to the earliest periods); a
// number that does not add up over time - a rate, a level - is the same in every period.
export function splitEven(target, n, adds = true) {
  if (target == null || n < 1) return Array.from({ length: Math.max(0, n) }, () => null);
  if (!adds) return Array.from({ length: n }, () => target);
  if (!Number.isInteger(target)) return Array.from({ length: n }, () => Math.round((target / n) * 100) / 100);
  const base = Math.floor(target / n), extra = target - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

// What a line is measured by: its unit, whether it adds up over time (so it splits and sums), whether it is paced
// (counts that add up; never a rate, a level or a typed weekly number - W4), and the tag that says where it is read from.
export function measureOf(goal) {
  const { measure_kind: kind, measure_key: key } = goal;
  if (kind === 'funnel') return FUNNEL_MEASURES[key] ? { kind, key, unit: 'count', adds: true, paced: true, tag: `Funnel · ${FUNNEL_TAG[key]}`, source: 'Read from the Funnel' } : null;
  if (kind === 'scorecard') { const x = METRICS.find(m => m.key === key); return x ? { kind, key, unit: x.unit, adds: x.unit === 'count' && x.kind !== 'stock', paced: x.unit === 'count' && x.kind === 'flow', level: x.kind === 'stock', goal_key: x.goalKey, tag: `Scorecard · ${x.name.toLowerCase()}`, source: 'Read from the Scorecard' } : null; }
  if (kind === 'outcome_confirm') return { kind, key: OUTCOME_KEY[kind], unit: 'count', adds: true, paced: true, tag: 'Outcome', source: 'Counted from its confirmations' };
  if (kind === 'outcome_date') return { kind, key: OUTCOME_KEY[kind], unit: 'yes_no', adds: false, paced: false, tag: 'Outcome', source: 'Marked done by a member' };
  return null;
}
export const measureList = () => [
  { group: 'Outcome', items: [{ kind: 'outcome_confirm', key: OUTCOME_KEY.outcome_confirm, label: 'A count you confirm' }, { kind: 'outcome_date', key: OUTCOME_KEY.outcome_date, label: 'Yes / no by a date' }] },
  { group: 'Funnel', items: Object.entries(FUNNEL_MEASURES).map(([key, label]) => ({ kind: 'funnel', key, label })) },
  { group: 'Scorecard', items: METRICS.filter(m => m.goalable).map(m => ({ kind: 'scorecard', key: m.key, label: m.name, unit: m.unit })) },
];

// ── "To date" (C2) ──────────────────────────────────────────────────────────
// companies: accountFunnel(rows) for the whole workspace.
export function funnelToDate(companies, goal, today) {
  const to = goal.period_end < today ? goal.period_end : today;
  const inPeriod = goal.period_start <= to ? cohortOf(companies, `${goal.period_start}_${to}`) : [];
  const R = funnelRollup(goal.vertical ? inPeriod.filter(c => c.vertical === goal.vertical) : inPeriod);
  const key = goal.measure_key;
  if (key === 'approached') return { value: R.approached };
  if (key === 'audience') return { value: R.audience.sum, beside: R.audience.unknown ? `${R.audience.unknown.toLocaleString('en-US')} of unknown size` : '' };
  const step = R.steps.find(s => s.key === key);
  return step ? { value: step.n, beside: key === 'client' ? verbalYesWords(R.verbal_yes) : '' } : { value: null };
}
// metric: one registry row of loadWeekly's body (series with value / numerator / denominator / goal per week).
export function scorecardToDate(metric, goal, measure) {
  const weeks = (metric?.series || []).filter(w => w.week_start >= goal.period_start && w.week_start <= goal.period_end);
  if (measure.level) { const last = weeks.filter(w => w.value != null).pop(); return { value: last ? last.value : null, weeks: weeks.length }; }
  if (measure.unit === 'rate') {
    const use = weeks.filter(w => w.numerator != null && w.denominator);
    const n = use.reduce((s, w) => s + w.numerator, 0), d = use.reduce((s, w) => s + w.denominator, 0);
    return { value: d ? n / d : null, numerator: d ? n : null, denominator: d || null, weeks: weeks.length };
  }
  const known = weeks.filter(w => w.value != null);
  return { value: known.length ? known.reduce((s, w) => s + w.value, 0) : null, weeks: weeks.length };
}
// events: the confirm events of the line the count belongs to (its company-level line).
export function outcomeToDate(events, goal) {
  return { value: events.filter(e => e.kind === 'confirm' && !e.undone_at).filter(e => { const d = laDateString(new Date(e.at)); return d >= goal.period_start && d <= goal.period_end; }).length };
}

// ── Pace and status (Q4) - ONE function; the email and Home's pulse import it ───────────────────────────────────────
// expected = where the pace line says the count should be today (target × the share of the period's days gone, today
// included); projected = "on pace for ~n" (a count, never a percentage). On pace = within tolerance of the pace line,
// edges included. A measure that is not paced never reads Ahead or Behind.
export function paceOf({ target, toDate, start, end, today, paced }) {
  if (!paced || today < start) return { share: today < start ? 0 : null, expected: null, projected: null };
  const total = daysBetween(start, end), share = Math.min(total, daysBetween(start, today)) / total;
  return { share, expected: target == null ? null : target * share, projected: toDate == null ? null : Math.round(toDate / share) };
}
export function statusOf({ target, toDate, start, end, today, paced, done = false, tolerancePct = DEFAULT_TOLERANCE_PCT }) {
  if (done) return 'done';
  if (today < start) return 'not_started';
  if (target == null) return 'no_target';
  if (toDate != null && toDate >= target && (paced || today > end)) return 'done';
  if (!paced) return 'no_pace';
  if (today > end) return 'behind';
  const { expected } = paceOf({ target, toDate, start, end, today, paced });
  const band = expected * tolerancePct / 100, at = toDate ?? 0;
  return at > expected + band ? 'ahead' : at < expected - band ? 'behind' : 'on_pace';
}
// "yes / no by a date": done when marked; behind once its day has passed.
export const dateStatus = ({ done, start, end, today }) => (done ? 'done' : today < start ? 'not_started' : today > end ? 'behind' : 'on_pace');

// Q2: the parent's typed target is the plan; its children's typed targets are shown against it. Neither wins.
export function allocation(parentTarget, childTargets) {
  const typed = childTargets.filter(t => t != null);
  if (parentTarget == null || !typed.length) return null;
  const sum = typed.reduce((s, t) => s + Number(t), 0), diff = Math.round((parentTarget - sum) * 100) / 100;
  const n = v => Number(v).toLocaleString('en-US');
  return { sum, of: parentTarget, state: diff > 0 ? 'unallocated' : diff < 0 ? 'over' : 'even', diff: Math.abs(diff),
    line: `children add to ${n(sum)} of ${n(parentTarget)}${diff > 0 ? ` · unallocated ${n(diff)}` : diff < 0 ? ` · over-allocated by ${n(-diff)}` : ''}` };
}

// The lead rule, ONE for the Plan, Home's pulse and the email: the first company-wide goal (no vertical) leads; a plan
// made only of vertical lines leads with its first line. lines: top-level measured company lines, as typed.
export const leadOf = lines => lines.find(g => !g.vertical) || lines[0] || null;
// A vertical's line sits under the company-wide goal it shares a year, a measure and a period with.
export const attachesTo = (line, wide) => !!line.vertical && line.level === 'company' && wide.level === 'company' && !wide.parent_id && !wide.vertical && !!wide.measure_kind && wide.id !== line.id
  && wide.year === line.year && wide.measure_kind === line.measure_kind && wide.measure_key === line.measure_key && wide.period_start === line.period_start && wide.period_end === line.period_end;

// ── The plan read ──────────────────────────────────────────────────────────
// goals: live sales_plan_goals rows of one year. ctx: { today, tolerancePct, companies, weekly: Map key -> registry
// row, weekGoals: Map 'week|goal key' -> the Scorecard's weekly goal, events: Map goal id -> [event], names: Map user id -> first name }. -> rows in tree order, each with its
// to-date, pace, status and gaps. A week row of a Scorecard measure reads its goal from the Scorecard's weekly goal.
export function buildPlan(goals, ctx) {
  const { today, tolerancePct = DEFAULT_TOLERANCE_PCT, companies = [], weekly = new Map(), weekGoals = new Map(), events = new Map(), names = new Map(), verticals: { VERTICAL_WORD } = CODE_VERTICALS, leads = new Map() } = ctx;
  const byId = new Map(goals.map(g => [g.id, g]));
  const kids = new Map();
  // a line whose line above is archived is not shown (archive takes the lines under it too)
  for (const g of goals) { if (g.parent_id && !byId.has(g.parent_id)) continue; const p = g.parent_id || null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(g); }
  // The lead rule: among company-level lines the company-wide ones come first, a vertical's lines after, each as typed.
  const order = (a, b) => (LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level)) || (!!a.vertical - !!b.vertical) || a.period_start.localeCompare(b.period_start) || String(a.created_at).localeCompare(String(b.created_at));
  const sourceLine = g => { let x = g; while (x.level !== 'company' && byId.has(x.parent_id)) x = byId.get(x.parent_id); return x; };
  const out = [];
  const walk = (parent, depth) => {
    for (const g of (kids.get(parent) || []).sort(order)) {
      const measure = measureOf(g), log = events.get(g.id) || [], notes = log.filter(e => e.note);
      const owner = g.owner_user_id ? { id: g.owner_user_id, name: names.get(g.owner_user_id) || 'A former member' } : null;
      // owners-and-verticals V2: a vertical's line says who leads the vertical when that is not the line's typed owner.
      // The typed owner stays until someone clicks "use lead" (a PATCH of owner_user_id) - nothing is re-owned here.
      const lead = verticalLead(g.vertical, leads, names);
      const row = { id: g.id, parent_id: parent, depth, level: g.level, year: g.year, name: g.name, vision: !measure && g.level === 'company' && !g.parent_id, vertical: g.vertical || null, vertical_word: g.vertical ? VERTICAL_WORD[g.vertical] : null,
        owner, lead, lead_is: lead && lead.id !== owner?.id ? `lead is ${lead.name}` : null, period_start: g.period_start, period_end: g.period_end, current: g.period_start <= today && today <= g.period_end, split: g.split || null, how: g.how || [], obstacle: g.obstacle || null,
        notes: notes.length, last_change: log.length ? { at: log[log.length - 1].at, by: names.get(log[log.length - 1].by_user) || null, kind: log[log.length - 1].kind, note: log[log.length - 1].note || null } : null, updated_at: g.updated_at };
      if (measure) {
        const done = g.status_override === 'done';
        let target = g.target == null ? null : Number(g.target), read = { value: null };
        if (measure.kind === 'funnel') read = funnelToDate(companies, g, today);
        else if (measure.kind === 'scorecard') {
          const metric = weekly.get(measure.key);
          read = scorecardToDate(metric, g, measure);
          if (g.level === 'week') target = metric?.series.find(w => w.week_start === g.period_start)?.goal ?? weekGoals.get(`${g.period_start}|${measure.goal_key}`) ?? null;
        } else if (measure.kind === 'outcome_confirm') read = outcomeToDate(events.get(sourceLine(g).id) || [], g);
        const weekFunnel = measure.kind === 'funnel' && g.level === 'week';
        if (weekFunnel) target = null;
        const span = { target, toDate: read.value, start: g.period_start, end: g.period_end, today, paced: measure.paced };
        const status = measure.kind === 'outcome_date' ? dateStatus({ done, start: g.period_start, end: g.period_end, today }) : weekFunnel ? (today < g.period_start ? 'not_started' : 'no_pace') : statusOf({ ...span, done, tolerancePct });
        const pace = paceOf(span);
        const below = (kids.get(g.id) || []);
        const groups = measure.adds ? [['company', below.filter(k => k.level === 'company')], [CHILD_LEVEL[g.level], below.filter(k => k.level === CHILD_LEVEL[g.level] && !(measure.kind === 'scorecard' && k.level === 'week'))]] : [];
        Object.assign(row, {
          measure: { kind: measure.kind, key: measure.key, unit: measure.unit, tag: measure.tag, paced: measure.paced }, target, target_note: weekFunnel ? WEEK_FUNNEL_NOTE : null,
          to_date: read.value, to_date_source: measure.source, beside: read.beside || '', ...(read.denominator ? { numerator: read.numerator, denominator: read.denominator } : {}),
          expected: pace.expected, on_pace_for: pace.projected, status, status_word: STATUS_WORD[status], status_glyph: STATUS_GLYPH[status],
          allocations: groups.map(([level, list]) => { const a = allocation(target, list.map(k => (k.target == null ? null : Number(k.target)))); return a && a.state !== 'even' ? { level, ...a } : null; }).filter(Boolean),
          gaps: [target == null && !weekFunnel && measure.kind !== 'outcome_date' ? 'no_target' : null, !owner && g.level === 'company' ? 'no_owner' : null].filter(Boolean),
        });
      }
      out.push(row);
      walk(g.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// P17-P21: one row per vertical, and the whole go-to-market first. A vertical keeps its actuals with no owner and no
// lines; its owner is the owner of its first line (an owner is a member - there is no owner without a line).
const verticalLead = (vertical, leads, names) => (vertical && leads.get(vertical) ? { id: leads.get(vertical), name: names.get(leads.get(vertical)) || 'A former member' } : null);
export function verticalCard(rows, companies, { year, today, verticals: { PLAN_VERTICALS, VERTICAL_WORD } = CODE_VERTICALS, leads = new Map(), names = new Map() }) {
  const period = yearPeriod(year);
  const actual = vertical => Object.fromEntries(Object.keys(FUNNEL_MEASURES).map(key => [key, funnelToDate(companies, { ...{ period_start: period.start, period_end: period.end }, vertical, measure_key: key }, today).value]));
  const lines = rows.filter(r => r.level === 'company' && r.measure);
  const one = (vertical, mine) => ({ vertical, word: vertical ? VERTICAL_WORD[vertical] : 'Go-to-market overall', owner: mine.find(r => r.owner)?.owner || null, lead: verticalLead(vertical, leads, names), lines: mine.length, ...actual(vertical), status: mine[0]?.status || null, status_word: mine[0]?.status_word || null });
  // Every vertical the plan names; "general" only once a line is typed to it (K1).
  const shown = [...PLAN_VERTICALS, ...(lines.some(r => r.vertical === 'general') ? ['general'] : [])];
  const list = [one(null, lines.filter(r => !r.vertical)), ...shown.map(v => one(v, lines.filter(r => r.vertical === v)))];
  return { rows: list, unowned: list.slice(1).filter(r => !r.owner).length, of: shown.length };
}

// P37: the investor version carries no person, no obstacle, no note and no internal score - by rule, on every key of
// whatever is handed in, so a field added later is stripped too unless it is named here as safe.
const INVESTOR_DROP = new Set(['owner', 'owner_user_id', 'lead', 'lead_is', 'obstacle', 'notes', 'last_change', 'created_by', 'by_user', 'note', 'checkers', 'score', 'scores', 'tier', 'tier_likelihood_pct', 'heat', 'intent', 'priority', 'members', 'todos']);
export function investorPlan(value) {
  if (Array.isArray(value)) return value.map(investorPlan);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) if (!INVESTOR_DROP.has(k)) out[k] = investorPlan(v);
  if ('lines' in value && 'vertical' in value) out.staffing = value.owner ? 'Staffed' : 'Not yet staffed';
  return out;
}

// ── Q6: the to-dos that move a line ─────────────────────────────────────────
// records: { opportunities, targets, partners } -> Map 'type:id' -> { kind, vertical, stage } from the one code table.
// stageMoves: an employer's stage_change events -> contacted_on, the first LA day it stood at Contacted or later.
export function classifyRecords({ opportunities = [], targets = [], partners = [], stageMoves = [], verticals: { verticalOf } = CODE_VERTICALS }) {
  const out = new Map();
  const contactedOn = new Map();
  for (const e of [...stageMoves].sort((a, b) => String(a.changed_at).localeCompare(String(b.changed_at)))) if (STAGE_ORDER.indexOf(e.to_stage) >= AT_CONTACTED && !contactedOn.has(e.opportunity_id)) contactedOn.set(e.opportunity_id, laDateString(new Date(e.changed_at)));
  const put = (type, r, extra) => { const kind = kindOf({ type, targetKind: r.kind, category: r.suggested_category }); out.set(`${type}:${r.id}`, { kind, ...verticalOf({ kind, ...storedVertical(r), industry: r.apollo_firmographics?.industry, ...extra }), stage: type === 'employer' ? r.stage || null : null, contacted_on: type === 'employer' ? contactedOn.get(r.id) || null : null }); };
  for (const r of opportunities) put('employer', r, { cohortText: r.cohort });
  for (const r of targets) put('target', r, { category: r.suggested_category });
  for (const r of partners) put('partner', r, { category: r.category });
  return out;
}
const AT_CONTACTED = STAGE_ORDER.indexOf('contacted');
const BOOK_MEETING = /\bbook\b[^.]{0,40}\b(?:meeting|call)\b/i;
const AT_MEETING = STAGE_ORDER.indexOf('meeting');
// Ruling C-8: an approached / audience line takes a Draft email to-do, a to-do on a company that moved to Contacted or
// later inside the line's period, and a to-do with a person on an employer that has not been contacted yet (the one
// Mark contacted finishes). test -> the words of the reason, or false.
const approach = (t, rec, goal) => (t.verb === 'draft_email' ? 'a Draft email to-do'
  : rec?.contacted_on && rec.contacted_on >= goal.period_start && rec.contacted_on <= goal.period_end ? 'its company moved to Contacted in this period'
    : t.person && rec?.kind === 'employer' && STAGE_ORDER.indexOf(rec.stage || 'target') < AT_CONTACTED ? 'a person to mark contacted' : false);
export const STEP_RULE = {
  approached: { test: approach }, audience: { test: approach },
  meeting: { test: t => (t.verb === 'prep_call' ? 'a Prep call to-do' : BOOK_MEETING.test(t.text || '') ? 'a book-a-meeting to-do' : false) },
  client: { test: (t, rec) => (!!rec?.stage && STAGE_ORDER.indexOf(rec.stage) >= AT_MEETING ? 'any to-do on a company at Meeting or later' : false) },
};
// rows: Today's rows (key, kind 'todo', id, text, verb, company { type, id }); links: Map to-do id -> { link_type,
// link_id }. -> the to-dos explicitly linked to the goal first, then the ones the rule finds; each says why. Never a guess.
export function todosForGoal(goal, rows, { links = new Map(), records = new Map(), verticals: { VERTICAL_WORD } = CODE_VERTICALS } = {}) {
  const todos = rows.filter(r => r.kind === 'todo');
  const linked = todos.filter(r => { const l = links.get(r.id); return l?.link_type === 'plan_goal' && l.link_id === goal.id; });
  const rule = goal.measure_kind === 'funnel' ? STEP_RULE[goal.measure_key] : null;
  const seen = new Set(linked.map(r => r.id));
  const byRule = !rule ? [] : todos.filter(r => {
    if (seen.has(r.id) || links.get(r.id)?.link_type === 'plan_goal' || !r.company?.id) return false;
    const rec = records.get(`${r.company.type}:${r.company.id}`);
    return (!goal.vertical || rec?.vertical === goal.vertical) && !!rule.test(r, rec, goal);
  });
  return [...linked.map(r => ({ ...r, counts: 'linked', why: 'Linked to this goal' })), ...byRule.map(r => ({ ...r, counts: 'rule', why: `By rule: ${rule.test(r, records.get(`${r.company.type}:${r.company.id}`), goal)}${goal.vertical ? ` in ${VERTICAL_WORD[goal.vertical]}` : ''}` }))];
}
