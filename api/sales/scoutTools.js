import { ENGINE_WORD } from '../../src/constants/buckets.js';
import { cleanText, hasPii } from './scrubText.js';
import { normName } from './normName.js';
import { addDays, laMonday } from './goalsShared.js';
import { splitSnoozed } from './snoozed.js';
import { laDateString } from './laDate.js';
import { rateText } from './campaignMath.js';
import { figuresLine, activeWeeksWord, ALWAYS_ON_TAG } from '../../src/utils/visitorMetrics.js';
import { companyTouches, TOUCH_KIND_WORD } from './touches.js';
import { searchRecords, readWithin } from '../scout/tools.js';
import { gaugeLine, gaugeBase, gaugeFigure, gaugeNumber, colourWord, qualifiedLine, COLOUR_WORD } from '../../src/utils/weeklyTargets.js';
import { WINDOW_WORD as CATEGORY_WINDOW_WORD } from '../../src/utils/categoryScorecard.js';



// scout-v4 S1 - the sales module's TOOLS: every read Scout has, as a named tool the plan call picks (api/scout/plan.js).
// A tool = { name, title, example, description, input_schema, run(sb, ctx, args) -> { read, items, total?, needs_more?,
// brief?, owner?, fill?, missing? } }. name / description / input_schema are all the planner model sees (the list as
// drafted in Stage 0: audits/scout-v4-stage0-tools.json, ruling 5); core Scout trims every item to a line (40 lines of
// 700 chars a tool, PII dropped) and times a tool out after 6 s. Reads are the screens' own server functions, reached
// through salesReads so tests swap them; "touched" is touches.js's per-company roll-up for every tool; no tool writes.
// ctx = { businessId, auth, today, now, shared (one memo per ask), names (the name index), vocab, entities }.
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
// every read is held to the 6 s read timeout (F2): one that runs past it fails its tool with "timed out"
const lazy = (file, name) => (...a) => readWithin(import(file).then(m => m[name](...a)), name);
export const salesReads = {
  companyBrief: lazy('./companyBrief.js', 'companyBrief'),
  openTodosFor: lazy('./openTodos.js', 'openTodosFor'),
  loadVisitorData: lazy('./teamEmails/visitorEmail.js', 'loadVisitorData'),
  loadVisitorMetrics: lazy('./visitorMetrics.js', 'loadVisitorMetrics'),
  listScores: lazy('./scoresRoutes.js', 'listScores'),
  peopleActivity: lazy('./peopleActivityRoutes.js', 'peopleActivity'),
  loadPulse: lazy('./pulseRoutes.js', 'loadPulse'),
  sourcesFunnel: lazy('./sourceRoutes.js', 'sourcesFunnel'),
  attention: lazy('./attentionRoutes.js', 'attention'),
  listClients: lazy('./clients.js', 'listClients'),
  loadFunnel: lazy('./funnelRoutes.js', 'loadFunnel'),
  personDetail: lazy('./peopleActivityRoutes.js', 'personDetail'),
  topTargets: lazy('./topTargets.js', 'topTargets'),
  loadWeekly: lazy('./weeklyRoutes.js', 'loadWeekly'),
  loadToday: lazy('./todayRoutes.js', 'loadToday'),
  listCalls: lazy('./callLinks.js', 'listCalls'),
  recordCallIds: lazy('./callLinks.js', 'recordCallIds'),
  loadAccountFunnel: lazy('./accountFunnelRoutes.js', 'loadAccountFunnel'),
  loadPlan: lazy('./planRoutes.js', 'loadPlan'),
  listCampaigns: lazy('./campaignRoutes.js', 'listCampaigns'),
  listContext: lazy('./companyContext.js', 'listContext'),
  loadGauges: lazy('./weeklyTargets.js', 'loadGauges'),
  suggestTargets: lazy('./targetsSuggest.js', 'suggest'),
  loadCategoryScorecard: lazy('./categoryScorecard.js', 'loadCategoryScorecard'),
};

const day = v => (v ? String(v).slice(0, 10) : null);
const daysAgo = (iso, now) => (iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / 864e5)) : null);
const pat = q => `%${String(q || '').replace(/[%_,()"'\\]/g, ' ').replace(/\s+/g, ' ').trim()}%`;
const ENTITY_OF = { partner: 'partners', employer: 'employers', target: 'targets' };

// fathom-notes-v1 F-10: Scout reads a stored call note before any member has accepted it (a Fathom recording waiting
// for its review) - and every line and count that includes one says so. Nothing from it is on a record yet.
export const UNREVIEWED = 'unreviewed';
export const UNREVIEWED_RULE = 'A line marked unreviewed comes from call notes no member has accepted yet: nothing in it is on a record, and anything quoted from it carries "(unreviewed)".';
const unreviewedOf = rows => { const n = rows.filter(r => !r.accepted_at).length; return n ? ` · ${n} ${UNREVIEWED}` : ''; };
const NOTE_COLS = 'id, title, call_date, text, accepted_at';
const noteTitle = r => cleanText(r.title || 'Call note', 120);
const noteItem = (r, chars) => ({ entity: 'call_notes', id: r.id, title: noteTitle(r), subtitle: [day(r.call_date), r.accepted_at ? null : UNREVIEWED].filter(Boolean).join(' · '), date: day(r.call_date),
  text: [noteTitle(r), day(r.call_date), r.accepted_at ? null : UNREVIEWED, cleanText(r.text, chars)].filter(Boolean).join(' · ') });


const callLogItem = c => ({ entity: 'call_notes', id: c.id, title: c.title, subtitle: [day(c.call_date), c.record?.name, c.status === 'reviewed' ? null : UNREVIEWED].filter(Boolean).join(' · '), date: day(c.call_date),
  text: [c.title, day(c.call_date), c.record ? `about ${c.record.name} (${c.record.type})` : 'no company linked', c.status === 'reviewed' ? `reviewed ${day(c.reviewed_at)}` : c.status === 'no_proposal' ? `${UNREVIEWED}, not read yet` : UNREVIEWED,
    c.member?.name ? `recorded by ${c.member.name}` : null, c.attendees.total ? `${c.attendees.total} invited (${c.attendees.external} external)` : null, c.duration_seconds ? `${Math.round(c.duration_seconds / 60)} min` : null, c.source].filter(Boolean).join(' · ') });
const CALL_LINES = 12;
function callItems(r, part = 'all') {
  const mark = r.accepted_at ? '' : ` (${UNREVIEWED})`;
  const line = words => ({ entity: 'call_notes', id: r.id, title: noteTitle(r), subtitle: [day(r.call_date), r.accepted_at ? null : UNREVIEWED].filter(Boolean).join(' · '), date: day(r.call_date), text: `${noteTitle(r)} · ${day(r.call_date)} · ${words}` });
  const of = k => (Array.isArray(r.extract?.[k]) ? r.extract[k] : []).filter(x => x && typeof x.text === 'string' && x.text.trim());
  const decisions = of('decisions').map(d => line(`decision${mark}: ${d.company ? `${cleanText(d.company, 80)}: ` : ''}${cleanText(d.text, 300)}`));
  const waiting = of('waiting_on').map(w => line(`waiting on ${cleanText(w.who || w.company || 'them', 80)}${mark}: ${cleanText(w.text, 300)}${w.due_date ? ` · due ${day(w.due_date)}` : ''}`));
  const none = r.extract ? [] : [line(`not read yet${mark}: these notes hold no extract - Extract on Today reads them`)];
  const head = line(`${r.accepted_at ? 'reviewed' : UNREVIEWED} · ${decisions.length} decisions · ${waiting.length} waiting on them`);
  const lines = part === 'decisions' ? decisions : part === 'waiting_on' ? waiting : [...decisions, ...waiting];
  return { decisions: decisions.length, waiting: waiting.length, items: [part === 'all' ? noteItem(r, 600) : head, ...lines.slice(0, CALL_LINES), ...none] };
}

async function membersOf(sb, businessId) {
  const rows = must(await sb.from('business_members').select('user_id, name, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', businessId).not('user_id', 'is', null));
  return rows.map(m => ({ userId: m.user_id, firstName: ((m.profile?.display_name || m.name || '').trim().split(/\s+/)[0]) || 'Member' }));
}

// A company named in the question -> the record (exact normalised name first, else the first ILIKE hit) across the
// three company tables.
export async function findCompany(sb, businessId, name) {
  const [partners, employers, targets] = await Promise.all([
    sb.from('sales_goals').select('id, name, company_domain').eq('business_id', businessId).eq('goal_type', 'partnership').is('archived_at', null).ilike('name', pat(name)).limit(5).then(must),
    sb.from('sales_opportunities').select('id, organization, domain').eq('business_id', businessId).is('archived_at', null).ilike('organization', pat(name)).limit(5).then(must),
    sb.from('sales_targets').select('id, name').eq('business_id', businessId).ilike('name', pat(name)).limit(5).then(must),
  ]);
  const cands = [...partners.map(p => ({ type: 'partner', id: p.id, name: p.name, domain: p.company_domain || null })), ...employers.map(o => ({ type: 'employer', id: o.id, name: o.organization, domain: o.domain || null })), ...targets.map(t => ({ type: 'target', id: t.id, name: t.name, domain: null }))];
  return cands.find(c => normName(c.name) === normName(name)) || cands[0] || null;
}

// A to-do's company link -> { entity, type, id, name } (the three record tables, one read each), keyed "type:id".
const LINK_TABLE = { partner: ['sales_goals', 'name'], employer: ['sales_opportunities', 'organization'], target: ['sales_targets', 'name'] };
async function linkNames(sb, businessId, rows) {
  const out = new Map();
  for (const [type, [table, col]] of Object.entries(LINK_TABLE)) {
    const ids = [...new Set(rows.filter(r => r.link_type === type && r.link_id).map(r => r.link_id))];
    if (!ids.length) continue;
    for (const x of must(await sb.from(table).select(`id, ${col}`).eq('business_id', businessId).in('id', ids))) out.set(`${type}:${x.id}`, { entity: ENTITY_OF[type], type, id: x.id, name: cleanText(x[col], 160) });
  }
  return out;
}

// D9: a person named in the question -> their People row (exact normalised name), when no company carries the name.
export async function findPerson(sb, businessId, name) {
  const r = await salesReads.peopleActivity(sb, businessId, { window: 'all', snoozed: 'all' });
  if (r.status !== 200) return null;
  const key = normName(name);
  return (key && r.body.rows.find(p => normName(p.name) === key)) || null;
}

const PEOPLE_RULE = 'People ranked by heat, hottest first (email engagement plus the company on the site); snoozed people are hidden.';
// R6: the people reads hide a snoozed person until the day; the read line counts them.
const awake = (rows, today) => { const { shown, snoozed } = splitSnoozed(rows, today); return { rows: shown, hidden: snoozed.length ? ` · ${snoozed.length} snoozed hidden` : '' }; };
// R11: open to-dos by the rule - overdue first (longest overdue first), then due soonest, then undated; yours first on a tie.
export const TODO_RULE = 'Open to-dos ranked overdue first, then due soonest, then undated; yours first on a tie.';
export function rankTodos(rows, today, userId) {
  const group = r => (!r.due_date ? 2 : day(r.due_date) < today ? 0 : 1);
  return [...rows].sort((a, b) => group(a) - group(b) || String(a.due_date || '').localeCompare(String(b.due_date || '')) || (b.owner_user_id === userId) - (a.owner_user_id === userId) || String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(a.id).localeCompare(String(b.id)));
}

export function fillWords(noun, asked, counts) {
  const got = counts.reduce((n, c) => n + c.n, 0);
  return `${got} ${noun} · ${counts.map((c, i) => `${c.n} ${c.band}${i > 0 && i === counts.length - 1 ? ` to make ${got}` : ''}`).join(' · ')}${got < asked ? ` (${asked} asked - that is every one on file)` : ''}`;
}

// scout-v3 D1: a person is a ROW - name over title, the company link over its stage, heat on the one scale, last
// visit, last email. company.id is null when the person has no company record (ruling K4).
export const personRow = p => ({ kind: 'person', key: p.key, name: p.name, title: p.title || null, company: p.company ? { entity: ENTITY_OF[p.company.type] || null, type: p.company.type, id: p.company.id || null, name: p.company.name, stage: p.company.stage || null } : null, heat: p.heat ?? null, heat_band: p.heat_band || null, last_visit: p.visits?.last_visit ? day(p.visits.last_visit) : null, last_path: p.visits?.top_page || null, last_email: p.last_email ? { at: day(p.last_email.at), what: p.last_email.what } : null, status: p.status || null, sequenced: String(p.key).startsWith('prospect:') });
const personItem = p => ({ company: p.company?.name || null, row: personRow(p), entity: 'people', id: p.key, title: p.name, score: p.heat ?? null, subtitle: [p.title, p.company?.name].filter(Boolean).join(' · ') || null, text: [p.name, p.title, p.company?.name ? `${p.company.name}${p.company.stage ? ` (${String(p.company.stage).replace(/_/g, ' ')})` : ''}` : null, p.source, `${p.emails.sent} sent · ${p.emails.opened} opened · ${p.emails.clicked} clicked · ${p.emails.replied} replied`, p.heat != null ? `heat ${p.heat} ${p.heat_band}` : null, p.last_email ? `last email ${day(p.last_email.at)} ${p.last_email.what}` : null, p.visits ? `company ${p.visits.visits_7d} page views 7 d${p.visits.last_visit ? ` · last ${day(p.visits.last_visit)}` : ''}` : null, p.identified_at ? `identified on the site ${p.identified_at}` : null, p.buyer ? 'buyer title' : null].filter(Boolean).join(' · ') });

export const TOP_TARGETS_RULE = 'Top targets = the open companies in one order: pinned ones first (newest pin first), then intent score. Each row says why (size · page views this week · source · stage · pin reason) and its five bars: heat, fit, impact (source + stage), recency, pin.';

const topItem = x => ({
  company: x.name, row: { kind: 'company', type: x.type, id: x.id, name: x.name, score: x.score ?? null, band: x.band || null, owner: x.owner || null, stage: x.stage || null },
  entity: ENTITY_OF[x.type], id: x.id, title: x.name, score: x.score ?? null, date: null,
  text: [x.name, x.type, `top target #${x.rank}`, `score ${x.score} ${x.band}`, `why: ${x.why.full}`, `bars: heat ${x.groups.heat} · fit ${x.groups.fit} · impact ${x.groups.impact} · recency ${x.groups.recency} · pin ${x.groups.pin}`, x.pin ? `${x.pin.held ? `held at P${x.pin.level}` : 'pinned'} · ${x.pin.days_left} d left` : null, x.owner ? `owner ${x.owner}` : 'unassigned'].filter(Boolean).join(' · '),
});

export const WEEKLY_RULE = 'Weekly funnel: every number is this week to date against the same point last week; pace is a projection for counts only; a goal is the one typed for that week.';

export const MEMBER_EMAIL_RULE = "By member: a member's email numbers are the emails sent from the mailboxes mapped to that member, this week to date against the same point last week; goals are team numbers and are not shown per member.";

export const SUGGEST_RULE = 'Suggested weekly targets are computed, never estimated: the year goal in the plan file less covered lives to date, over the target weeks left, then back up the funnel one rate a step, in two columns. "at the plan file’s rates" takes every step at the plan file’s own ratio: it is the target the owner can set. "at Prospector’s rates today" is what today’s rates imply: it is the gap, never a target to set, and the line "the gap" says it in one figure; when asked what the targets should be, give both columns and that line. Each line carries its own arithmetic: quote a figure exactly as its line gives it and never change, round again or re-derive one. "measured" is Prospector’s own rate over the closed weeks named; "model · from the plan file" is the plan file’s own ratio; "model · too few to measure (n of 5)" is that same ratio, used because the window held only n of the 5 events a measured rate needs. A line with no rate keeps the plan file’s figure. A target is only ever set by the workspace owner on Settings › Plan; do not offer to set one.';
export const CATEGORY_RULE = 'Category scorecard: a company counts once per stage, in the week it first reached it. In sequence = first sequence email delivered (Apollo); Contacted = our first outreach; Replied = its first counted reply; First meeting = its first dated meeting; Signed = an employer signed or launched, a partner at Live. A company with no Prospector record is in no row. A category is a channel; its verticals sit under it. A partner channel’s lives are a model (lives per channel), never a count. No target = said as no target, never a colour.';
export const TARGETS_RULE = '2027 targets: six gauges, each this week to date against this week’s row of the weekly targets table. A gauge is green at or above the green share of its target, amber from the amber share and red under it; the shares are the workspace’s settings rows. Last week is the closed week as it was written. A gauge with no target row says so and has no colour.';

const wkNum = (x, v) => (v == null ? '—' : x.unit === 'rate' ? `${(100 * v).toFixed(1)} %` : String(Math.round(v * 10) / 10));
// E-5 (email-by-member rulings): every week in the line carries its dates, newest first, and a week with nothing in it
// says so in words - an undated oldest-first list was read backwards, an 11-week-old rate called "this week".
const shortDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const weekRange = mon => { const sun = addDays(mon, 6); return `${shortDay(mon)}–${mon.slice(5, 7) === sun.slice(5, 7) ? Number(sun.slice(8, 10)) : shortDay(sun)}`; };
const wkVal = (x, v) => (v == null ? (x.source === 'Apollo' ? 'no emails delivered' : 'no number') : wkNum(x, v));
// One registry row as a line: the numbers, then the direction in words (▲ / ▼ by what is good for the row).
export function weeklyLine(x, b, { goals = true } = {}) {
  const t = x.this_week, l = x.last_week;
  const dir = t.delta == null ? null : t.delta === 0 ? 'flat against the same point last week' : `${(t.delta > 0) === (x.direction === 'up') ? '▲ better' : '▼ worse'} than the same point last week by ${x.unit === 'rate' ? `${Math.abs(100 * t.delta).toFixed(1)} pts` : Math.abs(Math.round(t.delta * 10) / 10)}`;
  const lastMon = addDays(b.week_start, -7);
  const earlier = x.series.filter(s => !s.current && s.week_start < lastMon).sort((p, q) => String(q.week_start).localeCompare(String(p.week_start)));
  return [
    `${x.name} (${x.group})`, `this week to date (${weekRange(b.week_start)}): ${wkVal(x, t.to_date)}`, x.kind === 'manual' ? null : `same point last week: ${wkVal(x, t.same_point_last_week)}`, dir,
    t.pace != null ? `on pace for about ${t.pace} by Sunday` : null, !goals ? null : t.goal != null ? `goal ${wkNum(x, t.goal)}${t.progress != null ? `, ${Math.round(100 * t.progress)} % of it` : ''}` : 'no goal set this week',
    l ? `last week (${weekRange(lastMon)}): ${wkVal(x, l.value)}${!goals ? '' : l.goal != null ? ` against a goal of ${wkNum(x, l.goal)}: ${l.hit == null ? 'no number' : l.hit ? 'hit' : 'missed'}` : ', no goal was set'}` : null,
    earlier.length ? `earlier weeks, newest first: ${earlier.map(s => `${weekRange(s.week_start)}: ${wkVal(x, s.value)}`).join(', ')}` : 'no earlier weeks on file',
    x.kind === 'manual' ? (x.entered.last_week ? `last week entered by ${x.entered.last_week.by}` : 'last week not entered') : null,
  ].filter(Boolean).join(' · ');
}

// scout-v3.1 C7 - the brief's label / value grid: the same facts the Brief holds, one line each; a field with nothing
// on file is "—"; a value holding an address or phone shape is left out.
// FIX scout-company-lookup S3: the day the current owner was set - the latest assign event that names them (employers
// and targets: flow events; partners: partner events). null when no event says so (an import, a first owner).
async function assignedOn(sb, businessId, type, id, ownerId) {
  const rows = type === 'partner'
    ? must(await sb.from('sales_partner_events').select('event, meta, at').eq('business_id', businessId).eq('goal_id', id).eq('event', 'assign').order('at', { ascending: false }).limit(5))
    : must(await sb.from('sales_flow_events').select('kind, meta, at, undone_at').eq('business_id', businessId).eq('record_type', type).eq('record_id', String(id)).eq('kind', 'assign').order('at', { ascending: false }).limit(5));
  const at = rows.find(r => !r.undone_at && r.meta?.to_owner === ownerId)?.at;
  return at ? laDateString(new Date(at)) : null;
}
export const briefGrid = pairs => pairs.map(([label, value]) => { const v = value ? cleanText(String(value), 240) : ''; return { label, value: v && !hasPii(v) ? v : '—' }; });

const DOW_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const dowOf = d => { const n = DOW_NAMES[new Date(`${d}T12:00:00Z`).getUTCDay()]; return n[0].toUpperCase() + n.slice(1, 3); };

export const ACCOUNT_FUNNEL_RULE = 'Account funnel: a company is approached once we email, call, meet or message it; the audience is the employees of approached companies with a known headcount; a visit counts only on or after our first touch; returned = visits in two or more weeks.';

const share = p => (p.d ? `${(100 * p.n / p.d).toFixed(1)} % (${p.n} of ${p.d})` : '—');
export const accountFunnelLine = c => `${cleanText(c.name, 160)} · approached ${day(c.first_touch)} (${c.first_touch_kind}) · ${c.touches} touch${c.touches === 1 ? '' : 'es'} · employees ${c.employees != null ? c.employees.toLocaleString('en-US') : 'unknown'} · ${c.visited_after_touch ? `visited after touch on ${c.visit_days} day${c.visit_days === 1 ? '' : 's'} in ${activeWeeksWord(c.visit_weeks)}` : 'no visit after touch'} · ${c.returned ? 'returned' : 'not returned'}${c.inbound_before ? ' · on the site before we reached out' : ''} · people identified ${c.people_identified} · ${c.replied ? 'replied' : 'no reply'} · ${c.meeting ? `meeting (${c.meeting_sources.join(', ')})` : 'no meeting'}${c.client ? ' · client' : ''} · tier ${c.tier || 'none set'}`;

export const PLAN_RULE = "Plan: every 'to date' is read from the Funnel or the Scorecard, never typed. On pace = within the owner's tolerance of the pace line; 'on pace for' is a count to date ÷ the share of the period gone, not a forecast. A rate or a level is never paced.";

const planNumber = (v, unit) => (v == null ? '—' : unit === 'rate' ? `${(100 * v).toFixed(1)} %` : Math.round(v).toLocaleString('en-US'));
export const planLine = r => [`${'› '.repeat(r.depth)}${cleanText(r.name, 160)}`, r.measure.tag, r.vertical_word, r.owner ? `owner ${r.owner.name}` : r.level === 'company' ? 'no owner' : null, `${r.period_start} to ${r.period_end}`,
  r.measure.unit === 'yes_no' ? null : `to date ${planNumber(r.to_date, r.measure.unit)}${r.beside ? ` (${r.beside})` : ''} · goal ${r.target == null ? 'not set' : planNumber(r.target, r.measure.unit)}`,
  r.on_pace_for != null && r.target != null ? `on pace for ~${planNumber(r.on_pace_for, 'count')}` : null, r.status_word, ...r.allocations.map(a => a.line)].filter(Boolean).join(' · ');

export const CAMPAIGN_RULE = 'Campaigns: a campaign is an Apollo sequence a workspace mailbox sent; its numbers are the Funnel’s own reads narrowed to that sequence. A count stands beside its base; a campaign with partial history prints no rate. Audience is employees and partner reach as two numbers, never added.';

const count = v => Number(v || 0).toLocaleString('en-US');
// A whole campaign's count stands beside its base; a partial one prints its counts and says "partial" once (D1).
const said = (c, key) => (c.partial ? count(c.words[key].n) : rateText(c.words[key]));
export const campaignLine = c => [cleanText(c.name, 160), c.status, c.vertical_word || 'vertical unclassified', c.kind, c.owner ? `owner ${c.owner.name}` : 'no owner', `first send ${c.started_on || 'unknown'}`, `last send ${c.last_sent_on || 'unknown'}`,
  `${count(c.metrics.accounts)} companies`, `${count(c.metrics.people)} people`, `delivered ${count(c.metrics.delivered)}`, `human opens ${said(c, 'human_opens')}`, `replies ${said(c, 'replies')}`, `visited after ${said(c, 'visited')}`, `meetings ${said(c, 'meetings')}`,
  c.partial ? `${c.words.replies.note} (${c.words.partial_base})` : null, `audience ${c.words.audience}`, c.verdict_line ? `verdict: ${c.verdict_line}` : null,
  c.shape?.steps ? `${c.shape.steps} steps${c.shape.days_between_steps != null ? `, ${c.shape.days_between_steps} days between` : ''}` : null, c.angle ? `angle: ${cleanText(c.angle, 140)}` : null, c.goal ? `counts toward ${cleanText(c.goal.name, 120)}` : null].filter(Boolean).join(' · ');

export const CONTEXT_RULE = 'Company context: what we say about ourselves, one accepted fact per row (proof points, voice rules, angles, objections and answers, what we never say, the ask). Only active rows are read; a proposed row is not ours to cite until a member accepts it.';

const stem = w => w.replace(/s$/, '');
export const contextSegment = (asked, segments) => { const words = String(asked || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2).map(stem); return segments.filter(s => s.id !== 'all').find(s => s.word.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2).map(stem).some(w => words.includes(w)))?.id || null; };
const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const memo = (ctx, key, make) => (ctx.shared[key] ||= make());
const membersIn = (sb, ctx) => memo(ctx, 'members', () => membersOf(sb, ctx.businessId));
const touchReader = (sb, ctx) => memo(ctx, 'touches', () => readWithin(companyTouches(sb, ctx.businessId), 'touches'));
const partnerRows = (sb, ctx) => memo(ctx, 'partners', () => sb.from('sales_goals').select('id, name, category, pipeline_status, owner_user_id').eq('business_id', ctx.businessId).eq('goal_type', 'partnership').is('archived_at', null).then(must));
// owner: "me" | "team" | a member's first name -> { id (null = everyone), word, unknown? }
async function whoOf(sb, ctx, owner) {
  const w = String(owner || 'team').trim().toLowerCase().replace(/['’]s$/, '');
  if (['', 'team', 'all', 'everyone', 'us', 'we', 'our'].includes(w)) return { id: null, word: 'the whole team' };
  if (['me', 'my', 'mine', 'i'].includes(w)) return { id: ctx.auth.user.id, word: 'mine' };
  const m = (await membersIn(sb, ctx)).find(x => x.firstName.toLowerCase() === w);
  if (m) return { id: m.userId, word: `${m.firstName}'s` };
  const said = `no member is named "${cleanText(String(owner), 40)}"`;
  // the rows are the whole team's: the line says so, so a team number is never read as that person's
  return { id: null, word: `the whole team (${said})`, note: [{ quiet: true, entity: 'lookup', id: 'member:none', title: 'Member', text: `${said}: what follows is read for the whole team` }] };
}
const noted = who => who?.note || [];
// One company's touches in words, from the roll-up (touches.js companySummary). A kind word always stands between a
// date and the next number: a date followed by "(5" reads as a phone shape and the line would be dropped.
export function touchWords(s, now) {
  if (!s.count) return 'never touched';
  return `${s.count} touch${s.count === 1 ? '' : 'es'} of ours${s.records > 1 ? ` on ${s.records} records of this company` : ''} · last touch ${day(s.last.at)} ${TOUCH_KIND_WORD[s.last.kind] || s.last.kind}, ${daysAgo(s.last.at, now)} d ago · ${s.outreach ? `outreach (email, call, meeting, LinkedIn) ${s.outreach}, the last on ${day(s.last_outreach.at)}` : 'no outreach: never emailed, called or met'}`;
}
const quietDays = (s, now) => (s.count ? daysAgo(s.last.at, now) : Infinity);
const quietFirst = now => (a, b) => quietDays(b.t, now) - quietDays(a.t, now) || String(a.x.name).localeCompare(String(b.x.name));
const nameHas = (name, asked) => { const w = normName(asked); return !!w && (normName(name) === w || normName(name).includes(w)); };
const catWords = s => String(s || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2).map(stem);
// The partner categories a few typed words mean: every word first, else any word.
export function categoriesAsked(asked, categories) {
  // a word no category holds (a place, "partners") says nothing about the category
  const want = catWords(asked).filter(w => categories.some(c => catWords(c).includes(w)));
  const every = categories.filter(c => want.length && want.every(w => catWords(c).includes(w)));
  return every.length ? every : categories.filter(c => want.some(w => catWords(c).includes(w)));
}
// A name nothing carries: one line that says so (with the site's visits or the near names), and `missing` for the
// can't-do state when it was the only thing asked.
function noRecord(ctx, typed, what = 'record') {
  const name = cleanText(String(typed), 60), seen = ctx.names?.find(name), visitor = seen?.type === 'visitor' ? seen : null, near = visitor ? [] : ctx.names?.near(name) || [];
  const said = `No ${what} named ${visitor ? visitor.name : name} in Prospector${visitor ? ` · ${visitor.seen}` : ''}`;
  const reason = hasPii(said) ? `No ${what} by that name in Prospector` : said;
  return { read: `no ${what} named "${name}"`, total: 0, items: [{ quiet: true, entity: 'lookup', id: `none:${normName(name)}`, title: 'No record', text: `${reason}${near.length ? ` · near names on file: ${near.map(e => e.name).join(', ')}` : ''}` }],
    missing: { reason, ...(visitor?.add ? { add: { ...visitor.add, name: visitor.name } } : {}), ...(near.length ? { did_you_mean: true, candidates: near.map(e => ({ key: `${e.entity}:${e.id}`, entity: e.entity, id: e.id, title: e.name })) } : {}) } };
}

// Count-fill (scout-v3.1 C3): a heat band and a count were asked and the band alone holds fewer -> the next bands of
// the same read fill the list, each row keeping its real band; the read line and the pill say so.
const HEAT_ORDER = ['hot', 'warm', 'cold'];
export function fillPeople(all, band, limit) {
  const strict = band ? all.filter(p => p.heat_band === band) : all;
  if (!band || !limit || strict.length >= limit) return { rows: strict, fill: null };
  const rows = [...strict], counts = [{ band, n: strict.length }];
  for (const next of HEAT_ORDER.slice(HEAT_ORDER.indexOf(band) + 1)) {
    if (rows.length >= limit) break;
    const more = all.filter(p => p.heat_band === next).slice(0, limit - rows.length);
    if (more.length) { rows.push(...more); counts.push({ band: next, n: more.length }); }
  }
  return counts.length > 1 ? { rows, fill: { asked: limit, strict: strict.length, counts, text: fillWords('people', limit, counts) } } : { rows: strict, fill: null };
}

// The AGENDA read set, one request over the reads the screens use: Today's read (to-dos, this week's five, replies
// owed, calls waiting for review), Top targets (pinned + P1 with their next step) and goals/weekly (typed goals). The
// to-dos come three ways - due in the window, already late, and with no date - each LISTED up to its cap, never only
// counted (audit #1, #12). No calendar read exists: the head line says so. Every item carries its `group`.
export const AGENDA_CAPS = { replies: 5, due: 10, late: 8, undated: 6, pins: 8, five: 5, calls: 3 };
export const AGENDA_RULE = 'Agenda: the open to-dos due in the window by day, the late ones and the ones with no date, this week\'s five, the pinned and P1 companies with their next step, the typed goals for this week and next, the calls waiting for review and the replies nobody has answered. Meetings are not read: there is no calendar read yet.';
export async function agendaRead(sb, { businessId, auth, today, now }, { from, to, whose = null, caps = AGENDA_CAPS, nameOf = () => null }) {
  const [t, top, wk] = await Promise.all([
    salesReads.loadToday(sb, businessId, { now, filter: whose ? { owner: whose } : {}, reviews: true }),
    salesReads.topTargets(sb, businessId, whose ? { owner: whose, limit: 50 } : { limit: 50 }, { now, meId: auth.user.id }),
    // the goals of this week and next are all the agenda takes: two weeks read in half the time of twelve
    salesReads.loadWeekly(sb, businessId, { weeks: 2, now }),
  ]);
  const rows = t.view.groups.flatMap(g => g.rows);
  const owner = r => (r.owner_user_id ? (r.owner_user_id === auth.user.id ? 'mine' : 'another owner') : 'unassigned');
  // in the line an owner is named: "another owner" on a member's own agenda read as not theirs (the Dec 14 battery, #12)
  const ownerSaid = r => (r.owner_user_id && r.owner_user_id !== auth.user.id && nameOf(r.owner_user_id) ? `owner ${nameOf(r.owner_user_id)}` : owner(r));
  const dueWord = r => (r.due ? `due ${dowOf(day(r.due))} ${day(r.due)}${day(r.due) < today ? ', overdue' : ''}` : 'no date');
  const todoItem = (r, group, extra = null) => ({ group, entity: 'todos', id: r.id, title: cleanText(r.text, 140), date: day(r.due),
    row: { kind: 'task', id: r.id, text: cleanText(r.text, 200), due: day(r.due), overdue: !!r.overdue, owner: owner(r), owner_user_id: r.owner_user_id || null, link: r.company?.id && ENTITY_OF[r.company.type] ? { entity: ENTITY_OF[r.company.type], type: r.company.type, id: r.company.id, name: r.company.name } : null, verb: r.verb || 'next_steps', steps: null },
    text: [cleanText(r.text, 200), 'open to-do', dueWord(r), ownerSaid(r), r.company?.name ? `company ${r.company.name}` : null, extra].filter(Boolean).join(' · ') });
  const todos = rows.filter(r => r.kind === 'todo'), dated = todos.filter(r => r.due);
  const inWindow = dated.filter(r => day(r.due) >= from && day(r.due) <= to).sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const lateAll = dated.filter(r => day(r.due) < from).sort((a, b) => String(b.due).localeCompare(String(a.due)));
  const undatedAll = todos.filter(r => !r.due);
  const due = inWindow.slice(0, caps.due).map(r => todoItem(r, 'Due'));
  const late = lateAll.slice(0, caps.late).map(r => todoItem(r, 'Late'));
  const undated = undatedAll.slice(0, caps.undated).map(r => todoItem(r, 'No date'));
  const five = (t.view.strip || []).slice(0, caps.five).map(c => ({ group: "This week's five", entity: c.todo_id ? 'todos' : 'agenda', id: c.todo_id || `five:${c.id}`, title: cleanText(c.text, 140), date: day(c.due),
    text: [cleanText(c.text, 200), "one of this week's five", `status ${c.status}`, c.due ? `due ${dowOf(day(c.due))} ${day(c.due)}` : 'no date', c.company ? `company ${c.company}` : null].filter(Boolean).join(' · ') }));
  const pinRows = top.status === 200 ? top.body.rows.filter(x => x.pin || x.band === 'P1') : [];
  const pins = pinRows.slice(0, caps.pins).map(x => ({ ...topItem(x), group: 'Pinned and P1', text: `${topItem(x).text} · ${nextWords(x)}` }));
  const b = wk.status === 200 ? wk.body : null;
  const goalRows = b ? b.metrics.filter(x => !x.context && (x.this_week.goal != null || x.next_week?.goal != null)) : [];
  const goals = goalRows.map(x => ({ group: 'Goals', quiet: true, entity: 'weekly', id: `agenda:${x.key}`, title: `${x.name} · goal`,
    text: [`${x.name} (${x.group})`, `this week (${weekRange(b.week_start)}) to date: ${wkVal(x, x.this_week.to_date)}`, x.this_week.goal != null ? `this week's goal ${wkNum(x, x.this_week.goal)}${x.this_week.progress != null ? `, ${Math.round(100 * x.this_week.progress)} % of it` : ''}` : 'no goal typed for this week',
      x.this_week.pace != null ? `on pace for about ${x.this_week.pace} by Sunday` : null, x.next_week?.goal != null ? `next week's (${weekRange(x.next_week.week_start)}) goal ${wkNum(x, x.next_week.goal)}` : `no goal typed for next week (${weekRange(addDays(b.week_start, 7))})`].filter(Boolean).join(' · ') }));
  if (!goals.length) goals.push({ group: 'Goals', quiet: true, entity: 'weekly', id: 'agenda:none', title: 'Goals', text: b ? `No goal is typed for this week (${weekRange(b.week_start)}) or next week (${weekRange(addDays(b.week_start, 7))}).` : 'The weekly goals could not be read.' });
  const reviews = rows.filter(r => r.kind === 'review');
  const calls = reviews.slice(0, caps.calls).map(r => ({ group: 'Calls to review', entity: 'call_notes', id: r.note_id, title: cleanText(r.text, 140), date: day(r.call_date), subtitle: [day(r.call_date), UNREVIEWED].filter(Boolean).join(' · '),
    text: [cleanText(r.text, 200), `call ${day(r.call_date)}`, UNREVIEWED].join(' · ') }));
  const owed = (t.view.groups.find(g => g.id === 'reply')?.rows || []).filter(r => r.kind === 'reply' || r.kind === 'todo');
  const replies = owed.slice(0, caps.replies).map(r => (r.kind === 'todo' ? todoItem(r, 'Replies owed', 'a reply is owed') : { group: 'Replies owed', entity: 'people', id: r.person.key, title: r.person.name, date: day(r.replied_at),
    text: [cleanText(r.text, 200), r.company?.name ? `company ${r.company.name}` : 'no company record', r.replied_at ? `they replied ${day(r.replied_at)}` : null, r.reply_class ? `reply read as ${String(r.reply_class).replace(/_/g, ' ')}` : null, 'no to-do answers it yet'].filter(Boolean).join(' · ') }));
  const days = []; for (let d = from; d <= to && days.length < 14; d = addDays(d, 1)) days.push(`${dowOf(d)} ${d}`);
  const scope = whose ? (whose === auth.user.id ? 'mine' : nameOf(whose) ? `${nameOf(whose)}'s` : "one member's") : 'the whole team';
  const listed = (all, shown, how = '') => `${all.length}${all.length > shown.length ? `, the ${shown.length} ${how}listed` : ''}`;
  const head = { quiet: true, entity: 'agenda', id: 'window', title: 'Agenda window',
    text: [`window: ${days.join(', ')}`, `today is ${dowOf(today)} ${today}`, `scope ${scope}`, `open to-dos ${todos.length}`, `due in the window ${listed(inWindow, due, 'first ')}`, `late, due before the window ${listed(lateAll, late, 'most recently due ')}`, `with no date ${listed(undatedAll, undated)}`,
      `${pinRows.length} pinned or P1 companies`, `${reviews.length} calls waiting for review`, `${owed.length} replies owed`, 'no calendar read: meetings are not in this context'].join(' · ') };
  return { head, items: [...replies, ...due, ...late, ...undated, ...pins, ...five, ...goals, ...calls], counts: { todos: todos.length, due: inWindow.length, late: lateAll.length, undated: undatedAll.length, five: five.length, pins: pinRows.length, goals: goalRows.length, calls: reviews.length, replies: owed.length }, scope };
}
const nextWords = x => (x.next ? `next step: ${x.next.text}${x.next.due ? `, due ${dowOf(day(x.next.due))} ${day(x.next.due)}` : ''}` : 'no next step set');
const topLine = (x, t, now) => ({ ...topItem(x), text: `${topItem(x).text} · ${nextWords(x)} · ${touchWords(t, now)}` });
const companyRow = x => ({ kind: 'company', type: x.type, id: x.id, name: x.name, score: x.score ?? null, band: x.band || null, owner: x.owner || null, stage: x.stage || null });
const scoreLine = (x, t, now, category = null) => ({ company: x.name, row: companyRow(x), entity: ENTITY_OF[x.type], id: x.id, title: x.name, score: x.score ?? null, date: t.last ? day(t.last.at) : null,
  text: [x.name, x.type, x.live ? 'live partner' : null, category ? `category ${category}` : null, `score ${x.score} ${x.band}`, x.rank ? `rank ${x.rank}` : null, x.source_label ? `source ${x.source_label}${x.co_owner_name ? ` (${x.co_owner_name})` : ''}` : null, x.stage ? `stage ${String(x.stage).replace(/_/g, ' ')}` : null, x.owner ? `owner ${x.owner}` : 'unassigned', touchWords(t, now), x.visits_7d ? `${x.visits_7d} page views 7 d` : null, x.due ? `next step due ${x.due}` : 'no next step set'].filter(Boolean).join(' · ') });

// The visitor rows of a window with each company's touches (a record by its id, a company with no record by its name).
async function visitorRows(sb, ctx, days = 7) {
  const last = addDays(ctx.today, -1), first = addDays(ctx.today, -days), list = [];
  for (let d = first; d <= last; d = addDays(d, 1)) list.push(d);
  const touches = touchReader(sb, ctx);
  const [metrics, members] = await Promise.all([salesReads.loadVisitorMetrics(sb, ctx.businessId), membersIn(sb, ctx)]);
  const rows = (await salesReads.loadVisitorData(sb, ctx.businessId, { window: { date: ctx.today, days: list, first, last }, members, metrics })).filter(c => !c.not_counted);
  const touchOf = await touches;
  return { first, last, metrics, rows: rows.map(c => ({ c, t: touchOf(c.type ? { type: c.type, id: c.id } : { name: c.company }) })) };
}
const VISITOR_SORT = { score: (a, b) => (b.c.score ?? -1) - (a.c.score ?? -1) || b.c.figures.this_week - a.c.figures.this_week, page_views: (a, b) => b.c.figures.this_week - a.c.figures.this_week || (b.c.score ?? -1) - (a.c.score ?? -1), newest: (a, b) => (b.c.is_new ? 1 : 0) - (a.c.is_new ? 1 : 0) || (b.c.score ?? -1) - (a.c.score ?? -1) };
const visitorItem = ({ c, t }, metrics, now) => ({ company: c.company, row: c.type ? { kind: 'company', type: c.type, id: c.id, name: c.company, score: c.score ?? null, band: c.band || null } : c.company_key ? { kind: 'visitor', company_key: c.company_key } : null, entity: c.type ? ENTITY_OF[c.type] : 'visitor', id: c.type ? c.id : c.visit_id, title: c.company, score: c.score ?? null,
  text: [c.company, c.band ? `${c.band}${c.score != null ? ` score ${c.score}` : ''}` : null, `${figuresLine(c.figures, metrics.settings)}${c.figures.always_on ? ` · ${ALWAYS_ON_TAG}` : ''} · ${c.pages} pages${c.paths?.length ? ` (${c.paths.join(', ')})` : ''}`, c.figures.identified > 0 && c.titles?.length ? `titles: ${c.titles.join('; ')}` : null, c.is_new ? 'new to the site' : 'returning', c.type ? `in Prospector as ${c.type} · ${c.stage || 'no stage'} · owner ${c.owner}` : 'not in Prospector yet', touchWords(t, now)].filter(Boolean).join(' · ') });
async function visitorsTool(sb, ctx, a, neverOnly) {
  const days = a.window_days || 7, limit = a.limit || 10, v = await visitorRows(sb, ctx, days);
  const reached = v.rows.filter(r => r.t.outreach > 0).length;
  let rows = v.rows;
  if (a.band) rows = rows.filter(r => r.c.band === a.band);
  if (a.in_prospector != null) rows = rows.filter(r => !!r.c.type === a.in_prospector);
  if (neverOnly) rows = rows.filter(r => !r.t.outreach);
  rows = [...rows].sort(VISITOR_SORT[a.sort] || VISITOR_SORT.score);
  const head = { quiet: true, entity: 'visitor', id: 'visitors:window', title: 'Website visitors', text: [`website visitors ${v.first} to ${v.last}`, `${v.rows.length} visiting companies`, `${reached} of them we have emailed, called or met`, `${v.rows.length - reached} never emailed, called or met`, neverOnly ? `this list is the never-reached ones${a.band ? ` in ${a.band}` : ''}: ${rows.length}` : null, `ordered by ${a.sort === 'page_views' ? 'page views' : a.sort === 'newest' ? 'new to the site first' : 'intent score'}`, v.metrics.footnote()].filter(Boolean).join(' · ') };
  return { read: `visitors ${v.first} to ${v.last} · ${v.rows.length} visiting companies · ${rows.length} match · ${Math.min(limit, rows.length)} shown`, total: rows.length, items: [head, ...rows.slice(0, limit).map(r => visitorItem(r, v.metrics, ctx.now))] };
}

async function personRead(sb, ctx, person) {
  const first = id => membersIn(sb, ctx).then(ms => (id ? ms.find(m => m.userId === id)?.firstName || 'a former member' : null));
  const owner = { title: person.name, user_id: person.owner_user_id || null, name: await first(person.owner_user_id), assigned: null };
  const items = [personItem(person)];
  const d = await salesReads.personDetail(sb, ctx.businessId, { key: person.key });
  const grid = briefGrid([['Record', ['Person', person.title].filter(Boolean).join(' · ')], ['Owner', owner.name || 'Unassigned'], ['Company', person.company?.name ? `${person.company.name}${person.company.stage ? ` · ${String(person.company.stage).replace(/_/g, ' ')}` : ''}` : null], ['Page views', person.visits?.last_visit ? `last on the site ${day(person.visits.last_visit)}${person.visits.top_page ? ` · ${person.visits.top_page}` : ''}` : null], ['Last email', person.last_email ? `${day(person.last_email.at)} · ${person.last_email.what}` : null], ['Notes', d.status === 200 ? d.body.notes : null]]);
  if (d.status === 200) {
    for (const t of d.body.timeline.filter(x => !x.automated).slice(0, 8)) items.push({ entity: 'people', id: person.key, title: person.name, text: `${person.name} · ${t.kind}${t.step != null ? ` step ${t.step}` : ''}${t.reply_class ? ` (${t.reply_class})` : ''} · ${day(t.at)}${t.subject ? ` · ${t.subject}` : ''}` });
    if (d.body.notes) items.push({ entity: 'people', id: person.key, title: person.name, text: `${person.name} · note: ${d.body.notes}` });
  }
  return { read: 'person', total: 1, items, owner, brief: { entity: 'people', id: person.key, grid } };
}
async function companyRead(sb, ctx, c) {
  const [r, touchOf] = await Promise.all([salesReads.companyBrief(sb, { businessId: ctx.businessId, type: c.type, id: c.id }), touchReader(sb, ctx)]);
  if (r.status !== 200) return { read: `brief of ${c.type} (${r.status})`, items: [] };
  const entity = ENTITY_OF[c.type], name = r.body.company.name, t = touchOf({ type: c.type, id: c.id }), touched = touchWords(t, ctx.now);
  const of = kind => r.body.lines.filter(l => l.kind === kind).map(l => l.text);
  const ownerId = r.body.company.owner_user_id || null;
  const first = ownerId ? String(r.body.company.owner || '').trim().split(/\s+/)[0] || (await membersIn(sb, ctx)).find(m => m.userId === ownerId)?.firstName || 'a former member' : null;
  const owner = { title: name, user_id: ownerId, name: first, assigned: ownerId ? await assignedOn(sb, ctx.businessId, c.type, c.id, ownerId) : null };
  const people = of('person'), notes = of('touch').filter(l => !/^(?:Last touch:|Never touched)/.test(l));
  const grid = briefGrid([['Record', (of('company')[0] || c.type).replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · `), '')], ['Owner', owner.name || 'Unassigned'], ['Page views', of('visit')[0]], ['Touches', touched], ['Notes', notes.length ? `${notes[0]}${notes.length > 1 ? ` · ${notes.length - 1} more` : ''}` : null], ['People', people.length ? people.join(' · ') : null]]);
  const item = text => ({ entity, id: c.id, title: name, text });
  const items = [{ company: name, row: { kind: 'company', type: c.type, id: c.id, name, score: r.body.score?.score ?? null, band: r.body.score?.band || null }, ...item(`${name} · ${c.type}${r.body.score ? ` · intent ${r.body.score.score} ${r.body.score.band}` : ''}${r.body.next_step ? ` · next: ${r.body.next_step}` : ''}`) }, item(`${name} · touches, the company's roll-up: ${touched}`)];
  // The roll-up line above is the one touch count; a finished to-do is said as finished, never as a touch to make (F6).
  for (const l of r.body.lines) {
    if (l.kind === 'touch' && /^(?:Last touch:|Never touched)/.test(l.text)) continue;
    items.push(item(l.kind === 'done' ? `${name} · finished to-do, ${l.text}` : l.kind === 'task' ? `${name} · ${l.text[0].toLowerCase()}${l.text.slice(1)}` : `${name} · ${l.kind}: ${l.text}`));
  }
  if (c.domain) {
    const msgs = must(await sb.from('microsoft_messages').select('graph_id, subject, direction, occurred_at, external_domains').eq('business_id', ctx.businessId).contains('external_domains', [c.domain]).order('occurred_at', { ascending: false }).limit(8));
    for (const m of msgs) items.push({ entity: 'outlook', id: m.graph_id, title: cleanText(m.subject || '(no subject)', 120), date: day(m.occurred_at), text: `${cleanText(m.subject || '(no subject)', 120)} · ${m.direction === 'sent' ? 'email sent' : 'email received'} · ${day(m.occurred_at)} · ${c.domain}` });
  }
  return { read: `brief of ${c.type} ${cleanText(name, 60)}`, total: 1, items, owner, brief: { entity, id: c.id, grid } };
}

const CAMPAIGN_BY = { replies: ['replies', c => c.metrics.replies.n], human_opens: ['human opens', c => c.metrics.human_opens.n], visited: ['companies that visited after', c => c.metrics.visited.n], meetings: ['meetings', c => c.metrics.meetings.n], delivered: ['delivered', c => c.metrics.delivered] };
const campaignItem = (c, lead = 'campaign') => ({ entity: 'campaign', id: `campaign:${c.id}`, title: cleanText(c.name, 160), date: c.last_sent_on, text: `${lead} · ${campaignLine(c)}` });

const str = description => ({ type: 'string', description });
const int = (description, max = 40) => ({ type: 'integer', minimum: 1, maximum: max, description });
const bool = description => ({ type: 'boolean', description });
const pick = (values, description) => ({ type: 'string', enum: values, description });
const OWNER = str('"me", "team", or a member\'s first name. Default: team.');
const LIMIT = int('How many rows, at most 40. Default 10.');
const BAND = pick(['P1', 'P2', 'P3', 'P4'], 'Intent band: P1 hot, P2 warm, P3 cool, P4 cold.');
const WINDOW = int('Look back this many days. Default 7.', 365);
const NOT_TOUCHED = int('Only companies with no touch of ours in this many days (never touched counts).', 365);
const NEVER = bool('Only companies we have never emailed.');
const NO_NEXT = bool('Only companies with no next step set.');
const SOURCE = str('Lead source word, e.g. "upside", "website", "referral", or a rep\'s first name.');
const tool = (name, title, example, description, properties, required, run, rule = null) => ({ name, title, example, rule, description, input_schema: { type: 'object', properties, required, additionalProperties: false }, run });

// FIX scout-bar-v1 B5: the asks the bar's empty state offers, by rank (the first four in scope show).
const PILLS = { targets_suggest: { rank: 0, text: 'what should my targets be this week' }, visitors: { rank: 1, text: 'who visited this week' }, agenda: { rank: 2, text: 'what should I do today' }, pins_gone_quiet: { rank: 3, text: 'which pins went quiet' }, top_targets: { rank: 4, text: 'who are my top targets' }, category_scorecard: { rank: 5, text: 'how is each category tracking' } };
export const salesTools = [
  tool('agenda', 'Agenda', "what's on the agenda for next week", 'The standing plan for a member or the team: open to-dos due in a window (overdue and undated ones listed, not just counted), this week\'s five, pinned and P1 companies with their next step, typed weekly goals, calls waiting for review, replies owed. Use for today / this week / next week / a weekday / "what should I do".', { owner: OWNER, from: str('First day, YYYY-MM-DD. Default today.'), to: str('Last day, YYYY-MM-DD. Default 6 days after from.') }, [],
    async (sb, ctx, a) => {
      const who = await whoOf(sb, ctx, a.owner), from = isDay(a.from) ? a.from : ctx.today, to = isDay(a.to) && a.to >= from ? a.to : addDays(from, 6);
      const members = await membersIn(sb, ctx);
      const r = await agendaRead(sb, ctx, { from, to, whose: who.id, nameOf: id => members.find(m => m.userId === id)?.firstName || null });
      return { read: `agenda ${from} to ${to} (${who.id ? r.scope : who.word}) · to-dos · top targets · weekly goals · no calendar read`, total: r.items.length, items: [{ ...r.head, text: `AGENDA · ${r.head.text}` }, ...noted(who), ...r.items] };
    }, AGENDA_RULE),
  tool('top_targets', 'Top targets', 'my top targets', 'The one ranking of open companies: pinned first, then intent score, each with why, its five bars, pin days left and next step.', { owner: OWNER, limit: LIMIT, pinned_only: bool('Only pinned companies.'), no_next_step: NO_NEXT, not_touched_since: NOT_TOUCHED, company: str('One company\'s row, wherever it ranks.') }, [],
    async (sb, ctx, a) => {
      const who = await whoOf(sb, ctx, a.owner), limit = a.limit || 10;
      const [r, touchOf] = await Promise.all([salesReads.topTargets(sb, ctx.businessId, { ...(who.id ? { owner: who.id } : {}), limit: 1000, ...(a.pinned_only ? { pinned: 'true' } : {}) }, { now: ctx.now, meId: ctx.auth.user.id }), touchReader(sb, ctx)]);
      let rows = r.body.rows.map(x => ({ x, t: touchOf({ type: x.type, id: x.id }) }));
      if (a.company) rows = rows.filter(({ x }) => nameHas(x.name, a.company));
      if (a.no_next_step) rows = rows.filter(({ x }) => !x.next);
      if (a.not_touched_since) rows = rows.filter(({ t }) => quietDays(t, ctx.now) >= a.not_touched_since);
      return { read: `top targets (${who.word}) · ${Math.min(limit, rows.length)} of ${rows.length} · ${r.body.pinned} pinned`, total: rows.length, items: [...noted(who), ...rows.slice(0, limit).map(({ x, t }) => topLine(x, t, ctx.now))] };
    }, TOP_TARGETS_RULE),
  tool('find_company', 'Company', 'is Hilton in Prospector', 'Resolve a company name to its record (partner, employer or target). Returns the record or says none exists; call company_brief next for its detail.', { name: str('The company name as typed.') }, ['name'],
    async (sb, ctx, a) => {
      const c = await findCompany(sb, ctx.businessId, a.name);
      if (!c) return noRecord(ctx, a.name);
      return { read: `find company · 1 record`, total: 1, needs_more: { reason: `${cleanText(c.name, 80)} is on file as ${c.type}`, next: 'company_brief' },
        items: [{ company: c.name, row: { kind: 'company', type: c.type, id: c.id, name: c.name }, entity: ENTITY_OF[c.type], id: c.id, title: c.name, text: `${c.name} · ${c.type} · on file; company_brief reads its detail` }] };
    }),
  tool('company_brief', 'Brief', 'what do we know about Hilton', 'Everything on file for one company: stage, owner, score, page views, identified people, touches (ours), open to-dos listed apart from finished ones, call notes, next step and its 8 latest Outlook subjects. Also the record for a partner the question calls a "deal".', { name: str('The company name.') }, ['name'],
    async (sb, ctx, a) => {
      const visitorOnly = ctx.names?.find(a.name)?.type === 'visitor';
      const c = visitorOnly ? null : await findCompany(sb, ctx.businessId, a.name);
      if (c) return companyRead(sb, ctx, c);
      // scout-v3 D9: a person's name where a company was expected is that person's brief
      const person = visitorOnly ? null : await findPerson(sb, ctx.businessId, a.name);
      return person ? personRead(sb, ctx, person) : noRecord(ctx, a.name);
    }, 'Everything on file for the record named: score, page views, identified people, touches, to-dos, notes and recent email.'),
  tool('person', 'Person', 'tell me about Dana Mayer', 'One person by name: title, company, heat, email counts, last email, their timeline and notes.', { name: str('The person\'s full name.') }, ['name'],
    async (sb, ctx, a) => { const p = await findPerson(sb, ctx.businessId, a.name); return p ? personRead(sb, ctx, p) : noRecord(ctx, a.name, 'person'); }),
  tool('people', 'People', 'hottest people on the site this week', 'People ranked by heat with email engagement (sent, opened, clicked, replied) and their company\'s page views. Use for who to email, who opened or replied, hottest people, people at companies on the site.', { window: pick(['7', '30', '90', 'all'], 'Activity window in days. Default all.'), heat: pick(['hot', 'warm', 'cold'], 'Heat band.'), engaged: pick(['opened', 'clicked', 'replied'], 'Only people who did this.'), visiting_only: bool('Only people whose company was on the site, or who were identified there, in the window.'), company: str('Only people at this company.'), owner: OWNER, limit: LIMIT }, [],
    async (sb, ctx, a) => {
      const win = a.window || (a.visiting_only ? '7' : 'all'), limit = a.limit || 10;
      const r = await salesReads.peopleActivity(sb, ctx.businessId, { window: win, now: ctx.now });
      if (r.status !== 200) return { read: `people (${r.status})`, items: [] };
      const up = awake(r.body.rows, ctx.today), who = a.owner ? await whoOf(sb, ctx, a.owner) : null;
      let rows = up.rows;
      if (who?.id) rows = rows.filter(p => p.owner_user_id === who.id);
      if (a.engaged) rows = rows.filter(p => p.emails[a.engaged] > 0);
      if (a.company) rows = rows.filter(p => p.company?.name && nameHas(p.company.name, a.company));
      if (a.visiting_only) { const since = addDays(ctx.today, -((Number(win) || 7) - 1)); rows = rows.filter(p => (p.visits && p.visits.visits_7d > 0 && (!p.visits.seen_to || p.visits.seen_to >= since)) || (p.identified_at && p.identified_at >= since)); }
      rows = [...rows].sort((x, y) => (y.heat ?? -1) - (x.heat ?? -1) || String(y.visits?.last_visit || y.identified_at || '').localeCompare(String(x.visits?.last_visit || x.identified_at || '')));
      const bands = HEAT_ORDER.map(h => `${rows.filter(p => p.heat_band === h).length} ${h}`).join(' · ');
      const f = fillPeople(rows, a.heat || null, a.limit || null);
      const head = { quiet: true, entity: 'people', id: 'people:read', title: 'People', text: [`people by heat, window ${win === 'all' ? 'all time' : `${win} days`}`, a.visiting_only ? 'only people whose company was on the site or who were identified there' : null, a.engaged ? `only people who ${a.engaged}` : null, who?.id ? `owner ${who.word}` : null, `${rows.length} match: ${bands}`, f.fill ? `asked for ${a.heat}: ${f.fill.text}` : a.heat ? `${f.rows.length} are ${a.heat}` : null].filter(Boolean).join(' · ') };
      return { read: `people by heat (window ${win}) · ${Math.min(limit, f.rows.length)} of ${f.rows.length}${up.hidden}${f.fill ? ` · filled: ${f.fill.text}` : ''}`, total: f.rows.length, fill: f.fill, items: [head, ...noted(who), ...f.rows.slice(0, limit).map(personItem)] };
    }, PEOPLE_RULE),
  tool('open_todos', 'Tasks', 'show me my open tasks', 'Open to-dos, overdue first, then due soonest, then undated; each with its owner and company.', { owner: OWNER, due: pick(['overdue', 'today', 'this_week', 'undated', 'any'], 'Default any.'), company: str('Only this company\'s to-dos.'), limit: LIMIT }, [],
    async (sb, ctx, a) => {
      const who = await whoOf(sb, ctx, a.owner), limit = a.limit || 10, today = ctx.today, sunday = addDays(laMonday(today), 6);
      const { rows, total } = await salesReads.openTodosFor(sb, ctx.businessId, who.id);
      const due = { overdue: r => r.due_date && day(r.due_date) < today, today: r => day(r.due_date) === today, this_week: r => r.due_date && day(r.due_date) >= today && day(r.due_date) <= sunday, undated: r => !r.due_date }[a.due];
      let kept = due ? rows.filter(due) : rows;
      if (a.company) { const c = await findCompany(sb, ctx.businessId, a.company), n = a.company.toLowerCase(); kept = kept.filter(r => (c && r.link_type === c.type && String(r.link_id) === String(c.id)) || String(r.text || '').toLowerCase().includes(n)); }
      const matched = kept.length;
      kept = rankTodos(kept, today, ctx.auth.user.id).slice(0, limit);
      const linkName = await linkNames(sb, ctx.businessId, kept);
      // actions-v2 A6: each to-do says what Scout can do on it - the verb Today's own ranking read picked for that row.
      const verbOf = new Map((await salesReads.loadToday(sb, ctx.businessId)).view.groups.flatMap(g => g.rows).filter(r => r.kind === 'todo').map(r => [r.id, r.verb]));
      const owner = r => (r.owner_user_id ? (r.owner_user_id === ctx.auth.user.id ? 'mine' : 'another owner') : 'unassigned');
      const members = await membersIn(sb, ctx), first = id => members.find(m => m.userId === id)?.firstName || null;
      const ownerSaid = r => (r.owner_user_id && r.owner_user_id !== ctx.auth.user.id && first(r.owner_user_id) ? `owner ${first(r.owner_user_id)}` : owner(r));
      const late = rows.filter(r => r.due_date && day(r.due_date) < today).length;
      const head = { quiet: true, entity: 'todos', id: 'todos:read', title: 'Open to-dos', text: `open to-dos (${who.word}) · ${total} open · ${late} overdue · ${rows.filter(r => !r.due_date).length} with no date${a.due && a.due !== 'any' ? ` · asked: ${a.due.replace('_', ' ')}, ${matched} match` : ''}${a.company ? ` · for ${cleanText(a.company, 60)}: ${matched}` : ''}` };
      return { read: `open to-dos (${total} open, ${who.word}) · ${kept.length} of ${matched}`, total: matched, items: [head, ...kept.map(r => ({ entity: 'todos', id: r.id, title: cleanText(r.text, 140), date: day(r.due_date),
        row: { kind: 'task', id: r.id, text: cleanText(r.text, 200), due: day(r.due_date), overdue: !!r.due_date && day(r.due_date) < today, owner: owner(r), owner_user_id: r.owner_user_id || null, link: linkName.get(`${r.link_type}:${r.link_id}`) || null, verb: verbOf.get(r.id) || 'next_steps', steps: r.steps?.length ? { done: r.steps.filter(x => x.done).length, total: r.steps.length } : null },
        text: [cleanText(r.text, 200), 'open to-do', r.due_date ? `due ${day(r.due_date)}${day(r.due_date) < today ? ', overdue' : ''}` : 'no date', ownerSaid(r), linkName.get(`${r.link_type}:${r.link_id}`) ? `company ${linkName.get(`${r.link_type}:${r.link_id}`).name}` : null, r.steps?.length ? `${r.steps.filter(x => x.done).length}/${r.steps.length} steps` : null].filter(Boolean).join(' · ') }))] };
    }, TODO_RULE),
  tool('visitors', 'Website visitors', 'who visited yesterday', 'Companies on the website in a window: page views, pages, identified titles, new or returning, their Prospector record, owner and our touches.', { window_days: WINDOW, band: BAND, in_prospector: bool('true = only companies with a record; false = only those without.'), never_emailed: NEVER, limit: LIMIT, sort: pick(['score', 'page_views', 'newest'], 'Default score.') }, [],
    (sb, ctx, a) => visitorsTool(sb, ctx, a, !!a.never_emailed)),
  tool('scores', 'Companies', 'hot targets Brad referred', 'Every scored company (partners, employers, targets) with score, band, rank, source, stage, owner, touches and last touch. The general company list: filter and sort it.', { segment: pick(['all', 'partners', 'employers', 'targets'], 'Default all.'), band: BAND, source: SOURCE, owner: OWNER, partner_category: str('Partner category words, e.g. "benefits brokers", "PEOs".'), not_touched_since: NOT_TOUCHED, never_emailed: NEVER, no_next_step: NO_NEXT, touched_since: str('Only companies touched on or after this day, YYYY-MM-DD.'), limit: LIMIT, sort: pick(['rank', 'newest', 'longest_untouched'], 'Default rank.') }, [],
    async (sb, ctx, a) => {
      const who = a.owner ? await whoOf(sb, ctx, a.owner) : null, limit = a.limit || 10;
      const word = String(a.source || '').trim().toLowerCase(), source = word ? ctx.vocab?.sources?.[word] || (Object.values(ctx.vocab?.sources || {}).includes(word) ? word : null) : null;
      const query = { segment: a.partner_category ? 'partners' : a.segment || 'all', band: a.band || '', source: source || '', owner: who?.id || '', sort: a.sort === 'newest' ? 'newest' : 'rank' };
      const [r, touchOf, partners] = await Promise.all([salesReads.listScores(sb, ctx.businessId, query, { now: ctx.now }), touchReader(sb, ctx), a.partner_category ? partnerRows(sb, ctx) : null]);
      let rows = [...r.body.rows, ...(r.body.live || []).map(x => ({ ...x, live: true }))].map(x => ({ x, t: touchOf({ type: x.type, id: x.id }) }));
      let cats = null;
      if (partners) { cats = categoriesAsked(a.partner_category, [...new Set(partners.map(p => p.category).filter(Boolean))]); const by = new Map(partners.map(p => [p.id, p.category])); rows = rows.filter(({ x }) => cats.includes(by.get(x.id))).map(r0 => ({ ...r0, category: by.get(r0.x.id) })); }
      if (a.not_touched_since) rows = rows.filter(({ t }) => quietDays(t, ctx.now) >= a.not_touched_since);
      if (a.never_emailed) rows = rows.filter(({ t }) => !t.outreach);
      if (a.no_next_step) rows = rows.filter(({ x }) => !x.due);
      if (isDay(a.touched_since)) rows = rows.filter(({ t }) => t.last && day(t.last.at) >= a.touched_since);
      if (a.sort === 'longest_untouched') rows = [...rows].sort(quietFirst(ctx.now));
      const said = [word && !source ? `no source is called "${cleanText(word, 40)}": not filtered by source` : null, cats ? (cats.length ? `partner categories read: ${cats.join('; ')}` : `no partner category matches "${cleanText(a.partner_category, 60)}"`) : null].filter(Boolean);
      const head = [...(said.length ? [{ quiet: true, entity: 'scores', id: 'scores:read', title: 'Companies', text: `companies · ${said.join(' · ')}` }] : []), ...noted(who)];
      return { read: `scores ${JSON.stringify({ ...query, owner: who?.id ? who.word : '' })} · ${r.body.counts.shown} ranked · ${rows.length} match · ${Math.min(limit, rows.length)} shown`, total: rows.length, items: [...head, ...rows.slice(0, limit).map(({ x, t, category }) => scoreLine(x, t, ctx.now, category))] };
    }),
  tool('weekly_funnel', 'Weekly funnel', 'how are we pacing this week', 'The weekly funnel: each metric this week to date against the same point last week, pace, the typed goal and 12 weeks behind. With a member, that member\'s email numbers; with member "all", members side by side.', { metric: str('One metric by name, e.g. "open rate". Default: all with a number.'), member: str('A member\'s first name, "me", or "all".') }, [],
    async (sb, ctx, a) => {
      const m = String(a.member || '').trim().toLowerCase(), who = m && m !== 'all' ? await whoOf(sb, ctx, m) : null, whose = m === 'all' ? 'all' : who?.id || null;
      const r = await salesReads.loadWeekly(sb, ctx.businessId, { weeks: 12, ...(whose ? { member: whose } : {}), now: ctx.now });
      if (r.status !== 200) return { read: `weekly funnel (${r.status})`, items: [] };
      const b = r.body, q = String(a.metric || '').trim().toLowerCase();
      const wanted = ms => { const named = q ? ms.filter(x => x.name.toLowerCase().includes(q) || q.includes(x.name.toLowerCase()) || (x.key === 'human_open_rate' && /\bopen rate\b|\bopens\b/.test(q))) : []; return named.length ? named : ms; };
      const week = `week of ${b.week_start} · day ${b.elapsed.days} of 7`;
      if (!whose) {
        const rows = wanted(b.metrics.filter(x => !x.context && (x.this_week.to_date != null || x.last_week?.value != null || x.this_week.goal != null)));
        return { read: `weekly funnel · ${week} · ${rows.length} metrics`, rule: WEEKLY_RULE, items: [...noted(who), ...rows.map(x => ({ entity: 'weekly', id: x.key, title: `${x.name} · weekly`, text: weeklyLine(x, b) })), { entity: 'weekly', id: 'how', title: 'How the weekly funnel is read', text: `${b.wording.week} ${b.wording.pace} ${b.wording.goals} ${b.wording.manual}` }] };
      }
      const how = { entity: 'weekly', id: 'member:how', title: 'How email by member is read', text: `${b.wording.member} ${b.wording.week} ${b.wording.pace}` };
      if (whose === 'all') {
        const sent = row => row.metrics.find(x => x.key === 'delivered').this_week.to_date ?? -1;
        const rows = [...b.rows.filter(x => x.id !== 'team').sort((x, y) => sent(y) - sent(x)), ...b.rows.filter(x => x.id === 'team')];
        return { read: `weekly funnel by member · ${week} · ${b.rows.length - 1} member row${b.rows.length === 2 ? '' : 's'} + the team`, title: 'Email by member', rule: MEMBER_EMAIL_RULE, items: [...rows.flatMap(row => wanted(row.metrics).map(x => ({ entity: 'weekly', id: `${row.id}:${x.key}`, title: `${row.name} · ${x.name}`, text: `${row.name} · ${weeklyLine(x, b, { goals: false })}` }))), how] };
      }
      const read = `weekly funnel for ${b.member.name} · ${week}`;
      if (!b.members.some(x => x.id === b.member.id)) return { read, title: 'Email by member', rule: MEMBER_EMAIL_RULE, items: [{ entity: 'weekly', id: `${b.member.id}:none`, title: `${b.member.name} · no mailbox`, text: `${b.member.name} has no sending mailbox mapped, so there is no email number to read for ${b.member.name}.` }, how] };
      return { read, title: 'Email by member', rule: MEMBER_EMAIL_RULE, items: [...wanted(b.metrics).map(x => ({ entity: 'weekly', id: `${b.member.id}:${x.key}`, title: `${b.member.name} · ${x.name}`, text: `${b.member.name} · ${weeklyLine(x, b, { goals: false })}` })), how] };
    }, WEEKLY_RULE),
  tool('targets_gauges', '2027 targets', 'are we on pace', 'The six 2027 target gauges this week: actual, target, colour, last week.', { red_only: bool('Only red gauges.') }, [],
    async (sb, ctx, a) => {
      const r = await salesReads.loadGauges(sb, ctx.businessId, { now: ctx.now });
      if (r.status !== 200) return { read: `2027 targets (${r.status})`, items: [] };
      const b = r.body, red = !!a.red_only, last = new Map(b.last.gauges.map(g => [g.key, g]));
      const shown = red ? b.gauges.filter(g => g.colour === 'red') : b.gauges;
      const n = c => b.gauges.filter(g => g.colour === c).length;
      const head = { entity: 'targets', id: 'targets:week', title: '2027 targets', text: [`2027 targets · week of ${b.week_start}, to date ${b.today}`, b.target ? `targets row ${b.target.label}${b.target.phase ? ` (${b.target.phase})` : ''}` : 'no target set for this week',
        `${n('green')} green · ${n('amber')} amber · ${n('red')} red · ${n('grey')} not started · ${n('none')} with no colour`, red && !shown.length ? 'no gauge is red this week' : null, `green from ${b.settings.green_pct} % of target, amber from ${b.settings.amber_pct} %`].filter(Boolean).join(' · ') };
      const items = shown.map(g => { const l = last.get(g.key); return { entity: 'targets', id: `targets:${g.key}`, title: `${g.key} · ${g.label}`, text: [gaugeLine(g), gaugeBase(g), qualifiedLine(g), l ? `last week (${b.last.week_start}): ${gaugeFigure(l)}${colourWord(l) ? ` (${colourWord(l)})` : ''}` : null, g.source].filter(Boolean).join(' · ') }; });
      const also = { entity: 'targets', id: 'targets:also', title: 'Also this week', text: `also this week, no target of their own · ${b.measures.filter(m => ['replies', 'accounts_touched', 'linkedin_tasks', 'lives_signed'].includes(m.measure)).map(m => `${m.label} ${m.value == null ? m.text || 'no number' : gaugeNumber(m.value)}`).join(' · ')}` };
      return { read: `2027 targets · week of ${b.week_start} · ${shown.length} of ${b.gauges.length} gauges${red ? ' (red)' : ''}`, items: [head, ...items, ...(red ? [] : [also])] };
    }, TARGETS_RULE),
  tool('category_scorecard', 'Category scorecard', 'how is each category tracking', 'The scorecard by category - a category is a channel (where lives come from), with its verticals underneath: for each channel the companies that first reached In sequence, Contacted, Replied, First meeting and Signed, and lives, against its target - this week, to date, or the last 12 months. Use for "how is each category tracking", "which channel is behind", "how are brokers doing".', { window: pick(['week', 'ytd', '12m'], 'week = this week to date (default), ytd = since the scorecard start date, 12m = the last 52 weeks.'), category: str('One channel by its name, or by the name or short code of a vertical inside it, e.g. "brokers" or "HLT". Omit for every channel.') }, [],
    async (sb, ctx, a) => {
      const r = await salesReads.loadCategoryScorecard(sb, ctx.businessId, { window: a.window || 'week', now: ctx.now });
      if (r.status !== 200) return { read: `category scorecard (${r.status})`, items: [] };
      const b = r.body, want = String(a.category || '').trim().toLowerCase();
      const has = (...vals) => vals.some(v => String(v || '').toLowerCase().includes(want));
      const rows = want ? b.channels.filter(x => has(x.channel_key, x.label) || x.verticals.some(v => has(v.label, v.short_code))) : b.channels;
      const figure = c => `${gaugeNumber(c.actual)}${c.target == null ? '' : ` / ${gaugeNumber(c.target)}`}`;
      const cell = (m, c) => `${m.label} ${figure(c)}${b.window !== 'ytd' && c.to_date ? ` (to date ${figure(c.to_date)})` : ''}${c.text ? ` · ${c.text}` : ` · ${COLOUR_WORD[c.colour]}`}${c.modelled ? ' · modelled' : ''}`;
      const head = { entity: 'targets', id: 'category:head', title: 'Category scorecard', text: [`category scorecard · ${CATEGORY_WINDOW_WORD[b.window].toLowerCase()} · week of ${b.week_start}`, b.start ? `counts to date from ${b.start}${b.started ? '' : ' (not started yet)'}` : 'no start date typed and no plan week on file, so nothing is counted to date', `${b.summary.green} of ${b.summary.with_target} channels with a target are green`, b.list_read ? b.list_read.line : 'Apollo lists not read yet', b.gaps.sequenced_not_in_prospector ? `${b.gaps.sequenced_not_in_prospector} companies sequenced in Apollo are not in Prospector and are in no row` : null].filter(Boolean).join(' · ') };
      const items = rows.map(x => ({ entity: 'targets', id: `category:${x.channel_key}`, title: x.label, text: [`${x.label}${x.band ? ` (${x.band})` : ''}${x.state === 'no verticals mapped' ? ' (no verticals mapped)' : ''}`, ...b.measures.map(m => cell(m, x.cells[m.key])), `${x.companies} ${x.companies === 1 ? 'company' : 'companies'}`, x.verticals.length ? `verticals: ${x.verticals.map(v => `${v.label} ${v.companies.length}`).join(', ')}` : null].filter(Boolean).join(' · ') }));
      return { read: `category scorecard · ${b.window} · ${rows.length} of ${b.channels.length} channels`, title: 'Category scorecard', items: [head, ...items] };
    }, CATEGORY_RULE),
  tool('targets_suggest', 'Suggested targets', 'what should my targets be this week', 'What this week\'s targets should be to hit the year goal: for each measure the figure at the plan file\'s rates, the figure Prospector\'s own rates today imply beside it, and both arithmetics. Use for "what should my targets be", "are my targets right", "how many emails / meetings do we need a week to hit the year".', {}, [],
    async (sb, ctx) => {
      const r = await salesReads.suggestTargets(sb, ctx.businessId, { now: ctx.now });
      if (r.status !== 200) return { read: `suggested targets (${r.status})`, items: [] };
      const b = r.body, n = v => (v == null ? null : gaugeNumber(v));
      const head = { entity: 'targets', id: 'suggest:week', title: 'Suggested targets', text: [`suggested targets · week of ${b.week_start}`, b.target_row ? `the plan file’s row ${b.target_row.label}` : 'the plan file has no row for this week',
        b.goal ? `year goal ${n(b.goal.value)} covered lives (the plan file, ${b.goal.label}) · covered to date ${n(b.covered)} · ${n(b.remaining)} to go over ${b.weeks_left} target week${b.weeks_left === 1 ? '' : 's'}` : 'the plan file holds no year goal',
        `measured rates read over the ${b.rate_weeks} closed weeks ${b.window.from} to ${b.window.to}, each needing ${b.min_events} events`, b.gap ? `the gap: ${b.gap.text}` : null, 'set on Settings › Plan by the owner, never here'].filter(Boolean).join(' · ') };
      const col = (words, v, tag, arithmetic, extra) => [`${words}: ${v == null ? 'none' : `${n(v)} a week`}`, tag, arithmetic, extra].filter(Boolean).join(' · ');
      const items = b.order.map(k => b.measures[k]).map(m => ({ entity: 'targets', id: `suggest:${m.key}`, title: `${m.label} · suggested`,
        text: m.no_rate ? `${m.label}: not suggested · ${m.arithmetic}` : [m.label,
          ...(m.today.arithmetic === m.arithmetic ? [col('both columns', m.suggested, m.tag, m.arithmetic)] : [col(b.words.suggested, m.suggested, m.tag, m.arithmetic), col(`${b.words.today} (read-only)`, m.today.value, m.today.tag, m.today.arithmetic, m.today.capacity?.text)]),
          `the plan file’s row now holds: ${m.file == null ? m.file_text || 'no figure for this week' : n(m.file)}`].join(' · ') }));
      return { read: `suggested targets · week of ${b.week_start} · ${items.length} measures`, items: [head, ...items] };
    }, SUGGEST_RULE),
  tool('plan', 'Plan', 'how are we doing against the plan', 'The company plan: goal lines with to-date, target, on-pace figure, status and owner.', { year: int('Plan year. Default this year.', 2100), show: pick(['all', 'behind', 'member'], 'Default all.'), owner: OWNER }, [],
    async (sb, ctx, a) => {
      const thisYear = Number(ctx.today.slice(0, 4)), typed = a.year >= 2000 ? a.year : null;
      let r = await salesReads.loadPlan(sb, ctx.businessId, { year: typed || thisYear, now: ctx.now });
      if (r.status === 200 && !typed && !r.body.goals.length) { const next = await salesReads.loadPlan(sb, ctx.businessId, { year: thisYear + 1, now: ctx.now }); if (next.status === 200 && next.body.goals.length) r = next; }
      if (r.status !== 200) return { read: `plan (${r.status})`, items: [] };
      const who = a.owner ? await whoOf(sb, ctx, a.owner) : null, member = who?.id || (a.show === 'member' && !who?.note ? ctx.auth.user.id : null), mode = a.show === 'behind' ? 'behind' : member ? 'member' : 'all';
      const lines = r.body.goals.filter(g => (mode === 'behind' ? g.status === 'behind' : mode === 'member' ? g.owner?.id === member : g.level === 'company' || g.current));
      const head = { entity: 'plan', id: `plan:${r.body.year}`, title: `${r.body.year} plan`, text: [`${r.body.year} plan as of ${r.body.today}`, r.body.vision ? `vision: ${cleanText(r.body.vision.text, 200)}` : 'no vision line yet', `${r.body.goals.filter(g => !g.parent_id).length} goal lines`,
        `${r.body.goals.filter(g => g.status === 'behind').length} behind`, `${r.body.goals.filter(g => g.gaps.includes('no_target')).length} with no target`, `${r.body.verticals.unowned} of ${r.body.verticals.of} verticals have no owner`, `on pace = within ${r.body.tolerance.pct} % (tolerance)`].join(' · ') };
      return { read: `plan ${r.body.year} · ${r.body.goals.length} lines · ${lines.length} shown (${mode})`, items: [head, ...noted(who), ...lines.map(g => ({ entity: 'plan', id: `plan:${g.id}`, title: cleanText(g.name, 160), date: g.period_start, text: planLine(g) }))] };
    }, PLAN_RULE),
  tool('email_to_site', 'Email to site', "what's our email to site rate", 'Email to site rates for yesterday, 7 and 30 days: companies and people emailed who then visited, with opens, clicks, replies and meetings.', {}, [],
    async (sb, ctx) => {
      const r = await salesReads.loadFunnel(sb, ctx.businessId, { windows: ['yesterday', '7d', '30d'], now: ctx.now });
      if (r.status !== 200) return { read: `email to site (${r.status})`, items: [] };
      const pct = x => (x == null ? '—' : `${(100 * x).toFixed(1)} %`);
      const items = Object.values(r.body.windows).map(w => { const label = w.key === 'yesterday' ? 'yesterday' : w.key === '7d' ? 'last 7 days' : 'last 30 days'; return { entity: 'funnel', id: `email_site:${w.key}`, title: `Email → site, ${label}`, text: `email to site ${label} (${w.from} → ${w.to}) · company rate ${pct(w.company_rate.rate)} = ${w.company_rate.n} of ${w.company_rate.d} companies emailed visited the site in the window (${w.companies_no_record} without a record) · person rate ${pct(w.person_rate.rate)} = ${w.person_rate.n} of ${w.person_rate.d} people emailed were identified on the site · of ${w.delivered} emails delivered, so far: ${w.human_opens} human opens · ${w.human_clicks} clicks · ${w.replies} replies · ${w.meetings} meetings booked${w.companies_visited_names.length ? ` · visited: ${w.companies_visited_names.join(', ')}` : ''}` }; });
      items.push({ entity: 'funnel', id: 'email_site:how', title: 'How the email → site rates are computed', text: `${r.body.wording.company} ${r.body.wording.person} ${r.body.wording.since}${r.body.ready ? '' : ' Delivered rows do not reach that day yet, so no rate is shown in the email.'}` });
      return { read: 'email to site · yesterday, 7 d, 30 d', items };
    }),
  tool('email_pulse', 'Email totals', 'how are our emails doing this month', 'Email totals for a period: sent, delivered, opens, clicks, replies.', { period: pick(['week', 'month'], 'Default month.') }, [],
    async (sb, ctx, a) => {
      const period = a.period || 'month', p = await salesReads.loadPulse(sb, ctx.businessId, { period }, new Date(ctx.now)), items = [];
      const walk = (obj, path) => { for (const [k, v] of Object.entries(obj || {})) { if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, [...path, k]); else if (typeof v === 'number' || typeof v === 'string') items.push({ entity: 'pulse', id: [...path, k].join('.'), title: `Pulse ${period}: ${[...path, k].join(' ')}`, text: `pulse ${period} · ${[...path, k].join(' ')} = ${v}` }); } };
      walk(p, []);
      return { read: `email totals · ${period}`, total: items.length, items };
    }),
  tool('campaigns', 'Campaigns', 'which campaigns are running', 'The campaign list (Apollo sequences we sent): status, vertical, owner, send dates, companies, people, delivered, human opens, replies, visits after, meetings, verdict, steps.', { name: str('Campaign name words.'), status: pick(['live', 'paused', 'done', 'draft'], 'Default: every sent campaign.'), sort: pick(['replies', 'human_opens', 'visited', 'meetings', 'delivered', 'newest'], 'Default newest.'), limit: LIMIT }, [],
    async (sb, ctx, a) => {
      const r = await salesReads.listCampaigns(sb, ctx.businessId, { now: ctx.now }), limit = a.limit || 10;
      if (r.status !== 200) return { read: `campaigns (${r.status})`, items: [] };
      const all = r.body.campaigns, drafts = r.body.drafts || [];
      // Stage 2b K5: a draft is a sequence built in Apollo that none of our mailboxes has sent.
      if (a.status === 'draft') return { read: `campaigns · ${drafts.length} drafts (built, not sent) · ${all.length} campaigns`, total: drafts.length, items: [
        { entity: 'campaign', id: 'campaigns:drafts', title: 'Drafts', text: `drafts as of ${r.body.today} · ${drafts.length} built, not sent · a draft is an Apollo sequence none of our mailboxes has sent: it has no number and stands in no rate · ${all.length} campaigns have sent` },
        ...drafts.slice(0, limit).map(d => ({ entity: 'campaign', id: `campaign:${d.id}`, title: cleanText(d.name, 160), date: d.built_on, text: ['draft', cleanText(d.name, 160), 'built, not sent', d.vertical_word || 'vertical unclassified', d.engine_word, d.steps ? `${d.steps} steps` : null, d.built_on ? `built ${d.built_on}` : null, `Apollo says ${d.active_in_apollo ? 'active' : 'inactive'}`].filter(Boolean).join(' · ') }))] };
      const named = a.name ? all.filter(c => nameHas(c.name, a.name)) : null, by = CAMPAIGN_BY[a.sort];
      const pool = (named?.length ? named : all).filter(c => !a.status || c.status === a.status);
      const rows = by ? [...pool].sort((x, y) => by[1](y) - by[1](x) || x.name.localeCompare(y.name)) : [...pool].sort((x, y) => String(y.last_sent_on || '').localeCompare(String(x.last_sent_on || '')));
      const n = s => all.filter(c => c.status === s).length;
      const head = { entity: 'campaign', id: 'campaigns:all', title: 'Campaigns', text: [`campaigns as of ${r.body.today}`, `${all.length} filed`, `${n('live')} live`, `${n('paused')} paused`, `${n('done')} done`, `${drafts.length} draft${drafts.length === 1 ? '' : 's'} not sent`, `${all.filter(c => c.partial).length} with partial history`, `live = a send in the last ${r.body.thresholds.live_days} days`, by ? `ranked by ${by[0]}, a count` : 'newest send first', named && !named.length ? `no campaign is named like "${cleanText(a.name, 60)}"` : null].filter(Boolean).join(' · ') };
      return { read: `campaigns · ${all.length} campaigns · ${rows.length} match · ${Math.min(limit, rows.length)} shown`, total: rows.length, items: [head, ...rows.slice(0, limit).map(c => campaignItem(c)), { entity: 'campaign', id: 'campaigns:how', title: 'How a campaign is read', text: `${CAMPAIGN_RULE} ${r.body.partial_note}` }] };
    }, CAMPAIGN_RULE),
  tool('account_funnel', 'Account funnel', 'which accounts returned to the site after we emailed them', 'Companies we approached (email, call, meeting or LinkedIn): the roll-up, and per company first touch, visits after touch, returned, people identified, reply, meeting.', { engine: pick(['outbound', 'partner', 'visitor', 'referral', 'network', 'friends_family'], 'One engine.'), company: str('One company\'s funnel row.'), returned_only: bool('Only companies that came back to the site in two or more weeks.'), limit: LIMIT }, [],
    async (sb, ctx, a) => {
      const r = await salesReads.loadAccountFunnel(sb, ctx.businessId, { cohort: 'all', ...(a.engine ? { engine: a.engine } : {}), now: ctx.now }), limit = a.limit || 10;
      if (r.status !== 200) return { read: `account funnel (${r.status})`, items: [] };
      const { rollup: R, companies } = r.body;
      const row = (c, lead) => ({ entity: 'funnel', id: `account:${c.key}`, title: cleanText(c.name, 160), text: `${lead} · ${accountFunnelLine(c)}` });
      if (a.company) { const named = companies.filter(c => normName(c.name) === normName(a.company)); const hits = named.length ? named : companies.filter(c => nameHas(c.name, a.company)); return { read: `account funnel · ${hits.length} named`, total: hits.length, items: hits.length ? hits.slice(0, limit).map(c => row(c, 'account funnel')) : [{ quiet: true, entity: 'funnel', id: 'account_funnel:none', title: 'Account funnel', text: `account funnel · no approached company is named like "${cleanText(a.company, 60)}": we have not emailed, called or met it` }] }; }
      const roll = { entity: 'funnel', id: 'account_funnel:rollup', title: 'Account funnel', text: `account funnel, all time${a.engine ? ` · engine ${ENGINE_WORD[a.engine].toLowerCase()}` : ''} · companies approached ${R.approached} · employer audience ${R.audience.sum.toLocaleString('en-US')} employees over ${R.audience.known} companies (${R.audience.unknown} with unknown headcount left out) · partner reach (channel, kept apart) ${R.partner_reach.sum.toLocaleString('en-US')} over ${R.partner_reach.known} partners (${R.partner_reach.unknown} unknown) · people emailed ${R.people_emailed} · ${R.steps.map(s => `${s.label.toLowerCase()} ${s.n} = ${share(s.of_approached)} of approached`).join(' · ')}${R.partial_history ? ` · ${R.partial_history.note}` : ''}` };
      const returned = companies.filter(c => c.returned).sort((x, y) => (y.employees || 0) - (x.employees || 0) || x.name.localeCompare(y.name));
      return { read: `account funnel · ${R.approached} approached · ${returned.length} returned`, total: returned.length, items: [...(a.returned_only ? [] : [roll]), ...returned.slice(0, limit).map(c => row(c, 'returned to the site after we reached out')), { entity: 'funnel', id: 'account_funnel:how', title: 'How the account funnel is computed', text: `${ACCOUNT_FUNNEL_RULE} Visitor counts are not used: ${r.body.wording.inconsistent}. No likelihood is shown until an owner types the tiers.` }] };
    }, ACCOUNT_FUNNEL_RULE),
  tool('sources_funnel', 'Sources funnel', 'show me the referral funnel', 'The referral and source funnel: totals, by rep and by partner.', {}, [],
    async (sb, ctx) => {
      const r = await salesReads.sourcesFunnel(sb, { businessId: ctx.businessId, query: {}, now: ctx.now });
      if (r.status !== 200) return { read: `sources funnel (${r.status})`, items: [] };
      const nums = o => Object.entries(o).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${v}`).join(' · ');
      const items = [{ entity: 'funnel', id: 'totals', title: 'Funnel totals', text: `funnel totals · ${nums(r.body.totals)}` }];
      for (const g of [...(r.body.by_rep || []), ...(r.body.by_partner || [])].slice(0, 30)) items.push({ entity: 'funnel', id: g.key || g.label, title: g.label || g.key, text: `funnel ${g.label || g.key} · ${nums(g)}` });
      return { read: 'sources funnel', items };
    }),
  tool('attention', 'Needs attention', 'what needs attention', 'What needs attention for the caller: each source, its status and counts.', {}, [],
    async (sb, ctx) => {
      const a = await salesReads.attention(sb, { businessId: ctx.businessId, userId: ctx.auth.user.id, now: ctx.now });
      const items = (a.sources || []).map(s => ({ entity: 'attention', id: s.id, title: s.label || s.id, text: `attention ${s.id} · ${s.status}${s.text ? ` · ${cleanText(s.text, 200)}` : ''}` }));
      items.push({ entity: 'attention', id: 'counts', title: 'Needs attention counts', text: `attention counts · ${Object.entries(a.counts || {}).map(([k, v]) => `${k} ${v}`).join(' · ')}` });
      return { read: 'needs attention', items };
    }),
  tool('clients', 'Clients', 'list our clients', 'Signed clients: status, covered lives, launch date, who referred them, owner.', {}, [],
    async (sb, ctx) => {
      const r = await salesReads.listClients(sb, { businessId: ctx.businessId });
      return { read: `clients (${r.body?.totals?.clients ?? 0})`, items: (r.body?.clients || []).map(c => ({ entity: 'clients', id: c.id, title: c.name, text: [c.name, `client ${c.client_status}`, c.covered_lives != null ? `${c.covered_lives} covered lives` : null, c.launch_date ? `launch ${day(c.launch_date)}` : null, c.referred_by?.name ? `referred by ${c.referred_by.name}` : c.source_kind ? `source ${c.source_kind}` : null, c.owner ? `owner ${c.owner}` : null].filter(Boolean).join(' · ') })) };
    }),
  tool('calls_log', 'Calls', 'calls this week', 'The calls log: title, date, company, reviewed or unreviewed, who recorded it, attendees, length. Titles and status only; use call_notes for what was said.', { owner: OWNER, unreviewed_only: bool('Only calls nobody has reviewed.'), since: str('YYYY-MM-DD.'), until: str('YYYY-MM-DD.'), company: str('Calls about this company.'), text: str('Words in the title.'), limit: LIMIT }, [],
    async (sb, ctx, a) => {
      const who = await whoOf(sb, ctx, a.owner), limit = a.limit || 10, company = a.company ? await findCompany(sb, ctx.businessId, a.company) : null;
      const r = await salesReads.listCalls(sb, { businessId: ctx.businessId, userId: ctx.auth.user.id, today: ctx.today, query: { who: 'team', unreviewed: !!a.unreviewed_only, since: isDay(a.since) ? a.since : null, until: isDay(a.until) ? a.until : null, record: company ? `${company.type}:${company.id}` : null, q: company ? a.text || '' : a.text || a.company || '' } });
      const calls = who.id ? r.calls.filter(c => c.member?.id === who.id) : r.calls, c = r.counts;
      const head = { quiet: true, entity: 'call_notes', id: 'calls:read', title: 'Calls', text: `calls log (${who.word}) · ${calls.length} match · ${c.unreviewed} ${UNREVIEWED} in the read · ${c.no_company} without a company · titles and status only: call_notes reads what was said` };
      return { read: `calls log${company ? ` about ${cleanText(company.name, 60)}` : ''} (${who.word}) · ${calls.length} call${calls.length === 1 ? '' : 's'} · ${Math.min(limit, calls.length)} shown`, total: calls.length, items: [head, ...calls.slice(0, limit).map(callLogItem)] };
    }, UNREVIEWED_RULE),
  tool('call_notes', 'Call notes', 'what did we agree with MetLife', 'What was said on calls: the stored notes with the decisions, what they owe us and ideas extracted from each. Use for "what did we agree", "review the X call", "ideas from calls". Matches a company, a person or any word in the title or text.', { term: str('A company, a person\'s name, or a word to match.'), since: str('YYYY-MM-DD.'), until: str('YYYY-MM-DD.'), part: pick(['all', 'decisions', 'waiting_on', 'ideas'], 'Default all.'), limit: int('How many notes, at most 10. Default 3.', 10) }, [],
    async (sb, ctx, a) => {
      const part = a.part || 'all', limit = a.limit || 3, term = a.term ? cleanText(a.term, 60) : null, until = isDay(a.until) ? a.until : null;
      const since = isDay(a.since) ? a.since : part === 'ideas' ? addDays(ctx.today, -30) : null;
      const windowed = cols => { let q = sb.from('sales_call_notes').select(cols).eq('business_id', ctx.businessId); if (since) q = q.gte('call_date', since); if (until) q = q.lte('call_date', until); return q; };
      const matching = q => (term ? q.or(`title.ilike.${pat(term)},text.ilike.${pat(term)}`) : q);
      if (part === 'ideas') {
        const rows = must(await matching(windowed('id, title, call_date, accepted_at, extract').not('extract', 'is', null)).order('call_date', { ascending: false }).limit(50));
        const withIdeas = rows.map(r => ({ r, ideas: (Array.isArray(r.extract?.ideas) ? r.extract.ideas : []).filter(i => i && typeof i.text === 'string' && i.text.trim()) })).filter(x => x.ideas.length);
        const items = withIdeas.flatMap(({ r, ideas }) => ideas.map(i => ({ entity: 'call_notes', id: r.id, title: noteTitle(r), subtitle: [day(r.call_date), r.accepted_at ? null : UNREVIEWED].filter(Boolean).join(' · '), date: day(r.call_date),
          text: `idea (${['product', 'process', 'marketing'].includes(i.kind) ? i.kind : 'other'})${r.accepted_at ? '' : ` (${UNREVIEWED})`}: ${cleanText(i.text, 300)}${i.company ? ` · about ${cleanText(i.company, 80)}` : ''} · from ${noteTitle(r)} ${day(r.call_date)}` })));
        return { read: `ideas in call notes since ${since} · ${items.length} in ${withIdeas.length} of ${rows.length} notes${unreviewedOf(withIdeas.map(x => x.r))}`, title: 'Ideas from calls', total: items.length, items };
      }
      // F12: the notes linked to the company named come first, then the text match.
      const company = term ? await findCompany(sb, ctx.businessId, term) : null;
      const linkedIds = company ? await salesReads.recordCallIds(sb, ctx.businessId, company.type, company.id) : [];
      const linked = linkedIds.length ? must(await windowed(`${NOTE_COLS}, extract`).in('id', linkedIds).order('call_date', { ascending: false }).limit(limit)) : [];
      const byText = linked.length >= limit ? [] : must(await matching(windowed(`${NOTE_COLS}, extract`)).order('call_date', { ascending: false }).limit(limit));
      const rows = [...linked, ...byText.filter(n => !linked.some(l => l.id === n.id))].slice(0, limit);
      const per = rows.map(r => callItems(r, part)), sum = k => per.reduce((n, x) => n + x[k], 0);
      return { read: `call notes${since ? ` since ${since}` : ''}${term ? ` matching "${cleanText(term, 40)}"` : ', the newest'} · ${rows.length}${unreviewedOf(rows)} · ${sum('decisions')} decisions · ${sum('waiting')} waiting on them`, total: rows.length, items: per.flatMap(x => x.items) };
    }, UNREVIEWED_RULE),
  tool('company_context', 'Company context', 'what are our proof points', 'What we say about ourselves: accepted proof points, voice rules, angles, objections and answers, what we never say.', { kind: pick(['proof_point', 'objection', 'voice', 'never', 'angle', 'about'], 'One kind.'), segment: str('Audience words, e.g. "brokers".'), topic: str('A word the row must hold, e.g. "cost".') }, [],
    async (sb, ctx, a) => {
      const r = await salesReads.listContext(sb, ctx.businessId);
      const kind = a.kind || null, segment = a.segment ? contextSegment(a.segment, r.body.segments) : null, topic = String(a.topic || '').trim().toLowerCase();
      const pool = r.body.rows.filter(x => x.status === 'active' && (!kind || x.kind === kind || (kind === 'angle' && segment && ['angle', 'about', 'proof_point', 'objection'].includes(x.kind))) && (!segment || [segment, 'all'].includes(x.segment)));
      // a topic names the rows that hold the word; all of the pool when none does
      const rows = topic && pool.some(x => x.text.toLowerCase().includes(topic)) ? pool.filter(x => x.text.toLowerCase().includes(topic)) : pool;
      const head = { entity: 'context', id: 'context:all', title: 'Company context', text: [`company context · ${r.body.counts.active} active rows`, `${r.body.counts.proposed} proposed, not yet accepted`, kind ? `asked: ${r.body.kinds.find(k => k.id === kind).word}` : null, segment ? `for ${r.body.segments.find(s => s.id === segment).word}` : null, rows.length ? null : 'no active row matches - nothing is on file to say'].filter(Boolean).join(' · ') };
      return { read: `company context · ${r.body.counts.active} active · ${rows.length} shown${kind ? ` · ${kind}` : ''}${segment ? ` · ${segment}` : ''}`, total: rows.length,
        items: [head, ...rows.map(x => ({ entity: 'context', id: `context:${x.id}`, title: `${x.kind_word} · ${x.segment_word}`, date: day(x.created_at), text: `${x.kind_word} · ${x.segment_word} · ${cleanText(x.text, 400)} · ${x.confidence} · source ${x.source}` }))] };
    }, CONTEXT_RULE),
  tool('search_records', 'Search', 'find anything that mentions onboarding', 'Text search by name or words across partners, employers, targets, clients, people, to-dos, call notes, insights, intel, accounts and Outlook subjects. Use when no other tool fits or a name is uncertain.', { q: str('The words to find.'), entity: pick(['partners', 'employers', 'targets', 'clients', 'people', 'todos', 'call_notes', 'insights', 'intel', 'accounts', 'emails'], 'One table. Default all.') }, ['q'],
    (sb, ctx, a) => searchRecords(sb, ctx, { ...a, entity: a.entity === 'emails' ? 'outlook' : a.entity })),
  tool('visitors_not_emailed', 'Visitors never emailed', "who visited this week that we've never emailed", 'Companies on the site in a window that we have NEVER emailed, called, met or messaged, hottest first, with their page views and record. Joined on the server from the visitor rows and the one touch reader.', { window_days: WINDOW, band: BAND, limit: LIMIT }, [],
    (sb, ctx, a) => visitorsTool(sb, ctx, a, true)),
  tool('pins_gone_quiet', 'Pins gone quiet', 'which of my pinned companies went quiet', 'A member\'s pinned companies ordered by how long since our last touch, never touched first, each with days quiet, last touch kind, pin days left and next step.', { owner: OWNER, quiet_days: int('Only pins with no touch in this many days. Default 7.', 365), limit: LIMIT }, [],
    async (sb, ctx, a) => {
      const who = await whoOf(sb, ctx, a.owner), limit = a.limit || 10, quiet = a.quiet_days || 7;
      const [r, touchOf] = await Promise.all([salesReads.topTargets(sb, ctx.businessId, { ...(who.id ? { owner: who.id } : {}), limit: 1000 }, { now: ctx.now, meId: ctx.auth.user.id }), touchReader(sb, ctx)]);
      const withTouch = x => ({ x, t: touchOf({ type: x.type, id: x.id }) });
      const pins = r.body.rows.filter(x => x.pin).map(withTouch).sort(quietFirst(ctx.now));
      // a pin lasts 30 days: one that ran out is no longer a pin, and is said apart so "my pins" is not read short
      const lapsed = r.body.rows.filter(x => !x.pin && x.pin_expired).map(withTouch).sort(quietFirst(ctx.now));
      const rows = pins.filter(({ t }) => quietDays(t, ctx.now) >= quiet), fresh = pins.filter(p => !rows.includes(p));
      const head = { quiet: true, entity: 'agenda', id: 'pins:quiet', title: 'Pins gone quiet', text: [`pinned companies (${who.word}): ${pins.length}`, `quiet = no touch of ours in ${quiet} days or more: ${rows.length}`, `never touched: ${pins.filter(p => !p.t.count).length}`, fresh.length ? `touched within ${quiet} days, so not quiet: ${fresh.map(p => p.x.name).join(', ')}` : 'none was touched in that time',
        lapsed.length ? `${lapsed.length} more had a pin that ran out and are no longer pinned: ${lapsed.slice(0, 12).map(p => `${p.x.name} (${p.t.count ? `last touch ${quietDays(p.t, ctx.now)} d ago` : 'never touched'})`).join(', ')}` : null, 'ordered never touched first, then longest since the last touch'].filter(Boolean).join(' · ') };
      return { read: `pinned companies (${who.word}) · ${pins.length} pins · ${rows.length} quiet ${quiet} d or more`, total: rows.length, items: [head, ...rows.slice(0, limit).map(({ x, t }) => ({ ...topLine(x, t, ctx.now), text: `${x.name} · ${t.count ? `quiet ${quietDays(t, ctx.now)} days` : 'never touched'} · ${topLine(x, t, ctx.now).text}` }))] };
    }),
  tool('partners_by_category_untouched', 'Partners by category', "find me 5 benefits brokers we haven't touched", 'Partners in a category (e.g. benefits brokers, PEOs, perk marketplaces) that we have not touched, never touched first. No city or location is on file for any company.', { category: str('Category words.'), not_touched_since: NOT_TOUCHED, limit: LIMIT }, ['category'],
    async (sb, ctx, a) => {
      const limit = a.limit || 10, [partners, touchOf, members] = await Promise.all([partnerRows(sb, ctx), touchReader(sb, ctx), membersIn(sb, ctx)]);
      const all = [...new Set(partners.map(p => p.category).filter(Boolean))].sort(), cats = categoriesAsked(a.category, all);
      const inCat = partners.filter(p => cats.includes(p.category)).map(p => ({ x: p, t: touchOf({ type: 'partner', id: p.id }) })).sort(quietFirst(ctx.now));
      const rows = a.not_touched_since ? inCat.filter(({ t }) => quietDays(t, ctx.now) >= a.not_touched_since) : inCat;
      const head = { quiet: true, entity: 'partners', id: 'partners:category', title: 'Partners by category', text: [cats.length ? `partner categories read for "${cleanText(a.category, 60)}": ${cats.join('; ')}` : `no partner category matches "${cleanText(a.category, 60)}" · categories on file: ${all.join('; ')}`, `${inCat.length} partners in ${cats.length === 1 ? 'it' : 'them'}`, `never touched: ${inCat.filter(p => !p.t.count).length}`, a.not_touched_since ? `no touch in ${a.not_touched_since} days or more: ${rows.length}` : null, 'ordered never touched first, then longest since the last touch', 'no city or location is on file for any company, so a place cannot be filtered'].filter(Boolean).join(' · ') };
      const owner = id => members.find(m => m.userId === id)?.firstName || null;
      return { read: `partners by category · ${cats.length} categor${cats.length === 1 ? 'y' : 'ies'} · ${inCat.length} partners · ${Math.min(limit, rows.length)} of ${rows.length} shown`, total: rows.length, items: [head, ...rows.slice(0, limit).map(({ x, t }) => ({ company: x.name, row: { kind: 'company', type: 'partner', id: x.id, name: x.name, owner: owner(x.owner_user_id), stage: x.pipeline_status || null }, entity: 'partners', id: x.id, title: x.name, date: t.last ? day(t.last.at) : null,
        text: [x.name, 'partner', `category ${x.category}`, x.pipeline_status ? `stage ${String(x.pipeline_status).replace(/_/g, ' ')}` : null, owner(x.owner_user_id) ? `owner ${owner(x.owner_user_id)}` : 'unassigned', touchWords(t, ctx.now)].filter(Boolean).join(' · ') }))] };
    }),
  tool('campaign_results', 'Campaign results', "what's our best performing email angle", 'Campaigns ranked by result: replies, human opens and the verdict per campaign. Answers "best performing email / angle" by campaign; says when no angle is on file.', { by: pick(['replies', 'human_opens', 'visited', 'meetings'], 'Default replies.'), limit: LIMIT }, [],
    async (sb, ctx, a) => {
      const r = await salesReads.listCampaigns(sb, ctx.businessId, { now: ctx.now }), limit = a.limit || 10, by = CAMPAIGN_BY[a.by] || CAMPAIGN_BY.replies;
      if (r.status !== 200) return { read: `campaign results (${r.status})`, items: [] };
      const all = r.body.campaigns, angled = all.filter(c => c.angle).length;
      const rows = [...all].sort((x, y) => by[1](y) - by[1](x) || y.metrics.delivered - x.metrics.delivered || x.name.localeCompare(y.name));
      const head = { quiet: true, entity: 'campaign', id: 'campaigns:results', title: 'Campaign results', text: [`campaign results as of ${r.body.today}`, `${all.length} campaigns that have sent`, `ranked by ${by[0]}, a count`, angled ? `an angle is on file for ${angled} of ${all.length} campaigns` : `no angle is on file for any of the ${all.length} campaigns, so a result can be read by campaign and not by angle`, `${all.filter(c => c.partial).length} with partial history print no rate`].join(' · ') };
      return { read: `campaign results by ${by[0]} · ${all.length} campaigns · ${Math.min(limit, rows.length)} shown`, total: rows.length, items: [head, ...rows.slice(0, limit).map((c, i) => campaignItem(c, `result #${i + 1} by ${by[0]}`))] };
    }, CAMPAIGN_RULE),
].map(t => ({ ...t, pill: PILLS[t.name] || null }));
