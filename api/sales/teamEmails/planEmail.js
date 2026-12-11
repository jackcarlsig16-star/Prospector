import { DARK, SANS, MONO, ORIGIN, esc, dlink, dataTable, darkShell } from './format.js';
import { SETTINGS_URL } from './visitorEmail.js';
import { investorPlan, leadOf, STATUS_GLYPH } from '../planMath.js';
import { scorecardLines } from './scorecardBlock.js';

// company-plan-v1 C5 (P36-P39) - "<year> plan · <month> snapshot", built from one year of what planSnapshot keeps (the
// plan route's own rows; nothing is computed here). Tables and inline styles only. Two versions:
//   internal  the team's: owners, obstacles, a link into the Plan
//   investor  to forward: the same rows after investorPlan() - so no person, no obstacle, no note and no internal score
//             can reach the page by any path, an unowned vertical reads "Not yet staffed", and nothing links into the app
// No percentage is printed for pace or status: "on pace for" is a count. A gap (no target, no owner, no vision line) is
// shown as an amber tag and never left out.
export const PLAN_VERSIONS = ['internal', 'investor'];
export const PLAN_URL = `${ORIGIN}/?tab=dashboard&view=plan`;
export const PLAN_METHOD = '“To date” is counted. “On pace for” carries the current rate to the end of the period and is a count, not a forecast. Status compares it with the goal. A goal with no target or a vertical with no owner is shown as a gap, not left out.';
export const PLAN_FOOT = { investor: 'No people, no internal scores, no obstacles. Prospector · HomeLover', internal: 'Internal: includes owners and obstacles. Do not forward. Prospector · HomeLover' };
const AMBER = '#F2B544';
const NO_WIDE_GOAL = 'No company-wide goal yet';
const STATUS_HUE = { ahead: DARK.good, done: DARK.good, behind: AMBER, on_pace: DARK.text, not_started: DARK.muted, no_pace: DARK.muted };

const num = v => (v == null ? '—' : Math.round(Number(v)).toLocaleString('en-US'));
const day = d => new Date(`${d}T12:00:00Z`);
const fmt = (d, o) => day(d).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const longDay = d => fmt(d, { month: 'short', day: 'numeric', year: 'numeric' });
const dayBefore = d => new Date(day(d).getTime() - 864e5).toISOString().slice(0, 10);
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

// A row's own numbers as words. A rate's value is a share and prints with the counts it is made of; it is never paced.
const toDate = r => (r.measure.unit === 'yes_no' ? (r.status === 'done' ? 'Done' : 'Not yet') : r.measure.unit === 'rate' ? (r.to_date == null ? '—' : `${(100 * r.to_date).toFixed(1)}%${r.denominator ? ` (${num(r.numerator)} of ${num(r.denominator)})` : ''}`) : num(r.to_date));
const goalOf = r => (r.measure.unit === 'yes_no' ? `by ${fmt(r.period_end, { month: 'short', day: 'numeric' })}` : r.target == null ? null : r.measure.unit === 'rate' ? `${(100 * r.target).toFixed(1)}%` : num(r.target));
const paceOf = r => (r.on_pace_for == null || r.target == null || ['not_started', 'done'].includes(r.status) ? '—' : `~${num(r.on_pace_for)}`);

export function buildPlanEmail(plan, { version = 'internal', scorecard = null } = {}) {
  if (!PLAN_VERSIONS.includes(version)) throw new Error(`version must be ${PLAN_VERSIONS.join('|')}`);
  const investor = version === 'investor';
  const targets = scorecardLines(scorecard, { investor });
  const P = investor ? investorPlan(plan) : plan;
  // The Goals table lists the company-wide lines only: a vertical's line is said once, under "By vertical". The lead
  // goal is leadOf's - the first company-wide line; a plan made only of vertical lines leads with its first line.
  const lines = P.goals.filter(g => g.level === 'company' && g.measure);
  const goals = lines.filter(g => !g.parent_id && !g.vertical);
  const lead = leadOf(lines.filter(g => !g.parent_id));
  const quarters = lead ? P.goals.filter(g => g.parent_id === lead.id && g.level === 'quarter') : [];
  const [overall, ...verticals] = P.verticals.rows;
  const obstacles = investor ? [] : lines.filter(g => g.obstacle);
  const title = `${P.year} plan · ${fmt(dayBefore(P.today), { month: 'long' })} snapshot`;
  const opened = P.today.slice(0, 4) === String(P.year);
  const sub = `As of ${longDay(P.today)} · ${opened ? `week ${P.week_of_year} of ${Math.max(52, P.week_of_year)}` : `the plan year opens ${longDay(`${P.year}-01-01`)}`} · actuals are read from the Scorecard and the account funnel`;
  const subject = `${title} — ${plural(goals.length, 'goal')} · as of ${fmt(P.today, { month: 'short', day: 'numeric' })}`;

  const noTarget = r => r.target == null && r.measure.unit !== 'yes_no';
  const statusWords = r => (noTarget(r) ? 'No target yet' : `${r.status_glyph} ${r.status_word}`);
  const verticalStatus = v => (investor && v.staffing === 'Not yet staffed' ? 'Not yet staffed' : v.status_word ? `${STATUS_GLYPH[v.status]} ${v.status_word}` : '—');
  const goalRows = goals.map(g => [g.name, ...(investor ? [] : [g.owner?.name || 'No owner']), toDate(g), paceOf(g), goalOf(g) || '—', statusWords(g)]);
  const verticalRows = verticals.map(v => [v.word, ...(investor ? [] : [v.owner?.name || 'No owner']), num(v.approached), num(v.meeting), num(v.client), verticalStatus(v)]);
  const quarterGoal = quarters.map(q => goalOf(q) || 'No target yet');
  const quarterToDate = quarters.map(q => (q.status === 'not_started' ? '—' : toDate(q)));
  const tiles = [['Approached', overall.approached], ['Came back', overall.returned], ['Meetings', overall.meeting], ['Clients', overall.client]];

  const h = t => `<div style="font:600 11px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${DARK.muted};margin-top:26px">${esc(t)}</div>`;
  const tag = t => `<span style="display:inline-block;padding:1px 7px;border:1px solid ${AMBER};border-radius:999px;color:${AMBER};font:600 11.5px ${SANS};white-space:nowrap">${esc(t)}</span>`;
  const strong = (t, hue = DARK.text) => `<span style="font:600 13px ${SANS};color:${hue}">${esc(t)}</span>`;
  const gapOr = (t, isGap) => (isGap ? tag(t) : esc(t));
  const statusCell = (words, key) => (['No target yet', 'Not yet staffed'].includes(words) ? tag(words) : words === '—' ? '—' : `<b style="font:700 12.5px ${SANS};color:${STATUS_HUE[key] || DARK.text};white-space:nowrap">${esc(words)}</b>`);
  const box = (inner, edge = DARK.rule) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin-top:14px"><tr><td style="background:${DARK.surface};border:1px solid ${edge};border-radius:10px;padding:12px 14px;font:13px ${SANS};color:${DARK.soft};line-height:1.55">${inner}</td></tr></table>`;
  const goalHtml = goals.map((g, i) => { const r = goalRows[i], o = investor ? 0 : 1; return [strong(r[0]), ...(investor ? [] : [gapOr(r[1], !g.owner)]), esc(r[1 + o]), esc(r[2 + o]), esc(r[3 + o]), statusCell(r[4 + o], g.status)]; });
  const verticalHtml = verticals.map((v, i) => { const r = verticalRows[i], o = investor ? 0 : 1; return [strong(r[0]), ...(investor ? [] : [gapOr(r[1], !v.owner)]), esc(r[1 + o]), esc(r[2 + o]), esc(r[3 + o]), statusCell(r[4 + o], v.status)]; });
  const tile = ([label, n]) => `<td width="25%" style="padding:0 4px;vertical-align:top"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate"><tr><td style="background:${DARK.surface};border:1px solid ${DARK.rule};border-radius:10px;padding:10px 12px"><div style="font:600 11.5px ${SANS};color:${DARK.muted}">${esc(label)}</div><div style="font:600 22px ${SANS};letter-spacing:-.02em;color:${DARK.text};margin-top:2px">${esc(num(n))}</div></td></tr></table></td>`;

  const html = darkShell({
    eyebrow: investor ? 'HomeLover · Investor version' : 'HomeLover · Internal version',
    title, sub: esc(sub),
    body: `${box(P.vision ? `<span style="font:600 15px ${SANS};color:${DARK.text};line-height:1.45">${esc(P.vision)}</span>` : tag('No vision line yet'), DARK.accent)}
${h('Goals')}
${goals.length ? dataTable(investor ? ['Goal', 'To date', 'On pace for', 'Goal', 'Status'] : ['Goal', 'Owner', 'To date', 'On pace for', 'Goal', 'Status'], investor ? [36, 14, 16, 14, 20] : [28, 13, 13, 14, 13, 19], goalHtml) : box(tag(NO_WIDE_GOAL))}
${targets ? `${h(targets.title)}
${dataTable(['Gauge', 'Actual / target'], [56, 44], targets.rows)}` : ''}
${lead ? `${h('The lead goal by quarter')}
${quarters.length ? dataTable([lead.name, ...quarters.map(q => q.name)], [32, ...quarters.map(() => Math.floor(68 / quarters.length))], [['Goal', ...quarterGoal.map(t => gapOr(t, t === 'No target yet'))], ['To date', ...quarterToDate.map(esc)]].map(r => [strong(r[0], DARK.soft), ...r.slice(1)])) : box(tag('No quarter split yet'))}` : ''}
${h('By vertical')}
${dataTable(investor ? ['Vertical', 'Approached', 'Meetings', 'Clients', 'Status'] : ['Vertical', 'Owner', 'Approached', 'Meetings', 'Clients', 'Status'], investor ? [36, 16, 14, 12, 22] : [30, 14, 15, 13, 11, 17], verticalHtml)}
${h(`The account funnel · companies first approached in ${P.year}`)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin-top:10px"><tr>${tiles.map(tile).join('')}</tr></table>
${obstacles.length ? `${h('Obstacles · internal')}
${dataTable(['Goal', 'What could stop it'], [38, 62], obstacles.map(g => [strong(g.name), esc(g.obstacle)]))}` : ''}
${box(`<span style="font-weight:600;color:${DARK.text}">How to read this.</span> ${esc(PLAN_METHOD)}`)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:18px"><tr><td style="border-top:1px solid ${DARK.rule};padding-top:14px;font:12px ${SANS};color:${DARK.faint};line-height:1.6">${investor ? esc(PLAN_FOOT.investor) : `${dlink(PLAN_URL, 'Open the Plan →', true)}<br>${esc(PLAN_FOOT.internal)} · ${dlink(SETTINGS_URL, 'manage recipients')}`}</td></tr></table>`,
  });

  const row = cells => cells.join(' · ');
  const text = [
    title, sub, '',
    P.vision || 'No vision line yet', '',
    'GOALS', row(investor ? ['Goal', 'To date', 'On pace for', 'Goal', 'Status'] : ['Goal', 'Owner', 'To date', 'On pace for', 'Goal', 'Status']), ...(goals.length ? goalRows.map(row) : [NO_WIDE_GOAL]), '',
    ...(targets ? [targets.text, ''] : []),
    ...(lead ? ['THE LEAD GOAL BY QUARTER', lead.name, ...(quarters.length ? quarters.map((q, i) => `${q.name}: goal ${quarterGoal[i]} · to date ${quarterToDate[i]}`) : ['No quarter split yet']), ''] : []),
    'BY VERTICAL', row(investor ? ['Vertical', 'Approached', 'Meetings', 'Clients', 'Status'] : ['Vertical', 'Owner', 'Approached', 'Meetings', 'Clients', 'Status']), ...verticalRows.map(row), '',
    `THE ACCOUNT FUNNEL · COMPANIES FIRST APPROACHED IN ${P.year}`, tiles.map(([l, n]) => `${l} ${num(n)}`).join(' · '), '',
    ...(obstacles.length ? ['OBSTACLES · INTERNAL', ...obstacles.map(g => `${g.name}: ${g.obstacle}`), ''] : []),
    `How to read this. ${PLAN_METHOD}`, '',
    investor ? PLAN_FOOT.investor : `Open the Plan: ${PLAN_URL}\n${PLAN_FOOT.internal}`,
  ].join('\n');
  return { subject, html, text, version, goals: goals.length, quarters: quarters.length, obstacles: obstacles.length, scorecard: targets?.gauges ?? 0 };
}
