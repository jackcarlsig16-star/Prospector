import { getSupabase, laMonday, addDays } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { laDateString } from './laDate.js';
import { loadMembers } from './teamEmails/send.js';
import { loadOwners, RESPONSIBILITIES, RESPONSIBILITY_WORD } from './owners.js';
import { verticalsMissing, VERTICALS_PENDING_ERROR } from './verticals.js';
import { hubCampaigns } from './campaignRoutes.js';
import { familyGroups, VERDICT_WORD } from './campaignMath.js';
import { OPPORTUNITY_STAGES, REPLY_BASE } from './campaignMetrics.js';
import { classifyRecords } from './planMath.js';
import { touchIndex } from './touches.js';
import { companyJoin } from './funnelMath.js';
import { isSigned } from './accountFunnel.js';
import { recentAccountFunnel } from './accountFunnelRoutes.js';
import { loadVisitorAttention } from './visitorAttention.js';
import { loadVisitorMetrics } from './visitorMetrics.js';
import { loadToday } from './todayRoutes.js';
import { loadPulse } from './pulseRoutes.js';
import { STAGE_ORDER } from './pipelineStages.js';
import { STAGE_LABELS } from '../../src/components/salesAnalytics/pipelineStages.js';
import { KIND_WORD, PLAY_WORD } from '../../src/constants/verticals.js';
import { loadContextRows, contextMissing } from './companyContext.js';
import { contentRecommendations } from './contentRecs.js';

// owners-and-verticals-v1 V3 + V7 - a member's hub (GET goals/mine?member=) and Settings › Owners' hygiene
// (GET goals/owners/hygiene). Nothing here is a new read of the business: every panel is a list another page already
// shows, narrowed to owner = the member or vertical = one the member leads or supports -
//   campaigns        the Campaigns list (the memoized board), owner = the member, by family
//   next             the suggestions card, the rows of the member's verticals (a row with no vertical goes to whoever
//                    holds Outbound - R2, R3 - or Inbound visitors - R5)
//   queue            Today's rows whose company stands in one of the member's verticals
//   visiting         the visitor-attention lists + the funnel's visiting companies, in the member's verticals
//   content          V6's two rules (contentRecs.js) over the campaigns and the company context - no model
//   pipeline         the employer pipeline's stage counts, owner = the member
//   header           the member's calendar meetings this week (the Pulse's count), opportunities, signings, lives
// The two enrol rules are flags, never a block: "touched by another owner within N days" and "P people emailed at this
// company this week". N and P are Settings values (enrol_other_owner_days, enrol_people_per_week); empty = 30 and 3.
export const ENROL_DEFAULTS = { other_owner_days: 30, people_per_week: 3 };
export const LIST_MAX = 8, HYGIENE_ROWS_MAX = 25;
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };
const reply = (status, body) => ({ status, body });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = v => Number(v || 0).toLocaleString('en-US');
const plural = (count, one, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;

export async function enrolRules(supabase, businessId) {
  const r = await supabase.from('sales_settings').select('enrol_other_owner_days, enrol_people_per_week').eq('business_id', businessId).maybeSingle();
  if (r.error) { if (['42703', 'PGRST204'].includes(r.error.code) || /enrol_/.test(String(r.error.message || ''))) return { ...ENROL_DEFAULTS, typed: { other_owner_days: false, people_per_week: false } }; throw new Error(r.error.message); }
  const days = r.data?.enrol_other_owner_days, people = r.data?.enrol_people_per_week;
  return { other_owner_days: Number.isInteger(days) ? days : ENROL_DEFAULTS.other_owner_days, people_per_week: Number.isInteger(people) ? people : ENROL_DEFAULTS.people_per_week, typed: { other_owner_days: Number.isInteger(days), people_per_week: Number.isInteger(people) } };
}

// Pure. rows: the funnel's read set (touch rows included). -> what the two enrol rules read, per company key:
//   others(key, member)  the latest touch of ours by another member inside the window: { by, days } | null
//   owners(key)          the members who touched it inside the window
//   people(key)          how many people at it were emailed since Monday
export function enrolFacts(rows, { today, now, days }) {
  const since = now - days * 864e5, monday = laMonday(today), index = touchIndex(rows), { companyOf, keyOf } = companyJoin(rows);
  const recent = key => (index.get(key)?.ours || []).filter(t => t.by && Date.parse(t.at) >= since && Date.parse(t.at) <= now);
  const week = new Map();
  for (const d of rows.delivered || []) {
    if (!d.contact_id || String(d.delivered_day || d.delivered_at || '').slice(0, 10) < monday) continue;
    const c = companyOf(d), key = c ? keyOf(c) : null;
    if (!key) continue;
    if (!week.has(key)) week.set(key, new Set());
    week.get(key).add(d.contact_id);
  }
  return {
    keys: [...index.keys()], week,
    others(key, member) { const t = recent(key).filter(x => x.by !== member).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]; return t ? { by: t.by, days: Math.max(0, Math.floor((now - Date.parse(t.at)) / 864e5)) } : null; },
    owners: key => [...new Set(recent(key).map(t => t.by))],
    people: key => week.get(key)?.size || 0,
  };
}

const roleIn = (set, user) => (set?.lead === user ? 'lead' : set?.support?.includes(user) ? 'support' : null);
// What a member holds: [{ key, label, role }] for verticals and for responsibilities.
export function holdings(o, user) {
  return {
    verticals: o.verticals.live.map(v => ({ key: v.key, label: v.label, role: roleIn(o.byVertical.get(v.id), user) })).filter(v => v.role),
    responsibilities: RESPONSIBILITIES.map(key => ({ key, label: o.labels[key] || RESPONSIBILITY_WORD[key], role: roleIn(o.byResponsibility.get(key), user) })).filter(r => r.role),
  };
}

const measureOf = c => (c.metrics ? (c.metrics.partial ? `${n(c.metrics.replies.n)} of ${n(c.metrics.people)} held` : c.dictionary?.replies_per_100?.value != null ? `${c.dictionary.replies_per_100.value} per 100` : 'no one emailed yet') : 'no send yet');
const versionOf = c => ({ id: c.id, name: c.name, version: c.version, verdict: c.verdict, verdict_word: c.verdict_word || VERDICT_WORD[c.verdict], measure: measureOf(c), partial: !!c.metrics?.partial, status: c.status });
// The member's campaigns as the hub lists them: one row per family (its versions side by side, same measure, same
// base), then the campaigns whose name carries no standard code, one row each.
export function campaignRows(campaigns, drafts) {
  const byId = new Map([...campaigns, ...drafts].map(c => [c.id, c]));
  const families = familyGroups(campaigns, drafts).map(f => { const list = f.versions.map(v => byId.get(v.id)), best = byId.get(f.best?.id) || list[list.length - 1];
    return { key: f.family, family: f.family, vertical_word: list.find(c => c.vertical_word)?.vertical_word || null, engine_word: list.find(c => c.engine_word)?.engine_word || null, versions: list.map(versionOf), verdict: best.verdict, verdict_word: best.verdict_word || VERDICT_WORD[best.verdict] }; });
  const loose = [...campaigns, ...drafts].filter(c => !c.family).map(c => ({ key: c.id, family: null, name: c.name, code: c.bucket_code || null, vertical_word: c.vertical_word || null, engine_word: c.engine_word || null, versions: [versionOf(c)], verdict: c.verdict, verdict_word: c.verdict_word || VERDICT_WORD[c.verdict] }));
  return [...families, ...loose];
}

const item = (id, label, list, note = null) => ({ id, label, n: list.length, note, rows: list.slice(0, HYGIENE_ROWS_MAX), more: Math.max(0, list.length - HYGIENE_ROWS_MAX) });
const mineOf = (h, user) => ({ campaigns: h.campaigns.filter(c => c.owner?.id === user), drafts: h.drafts.filter(d => d.code_owner && h.initials[d.code_owner] === user) });
const twoOwners = (facts, names, user = null) => facts.keys.map(key => ({ key, owners: facts.owners(key) })).filter(x => x.owners.length >= 2 && (!user || x.owners.includes(user)));
const nameOfKey = rows => { const m = new Map([...rows.opportunities.map(r => [`employer:${r.id}`, r.organization]), ...rows.targets.map(r => [`target:${r.id}`, r.name]), ...rows.partners.map(r => [`partner:${r.id}`, r.name])]); return key => m.get(key) || (String(key).startsWith('name:') ? String(key).slice(5) : 'A company'); };

// V7 for one member (the hub's panel): his rows only.
export function memberHygiene({ h, user, facts, rules, names }) {
  const mine = mineOf(h, user), all = [...mine.campaigns, ...mine.drafts], label = nameOfKey(h.rows);
  const unfiled = new Map(mine.campaigns.flatMap(c => (h.companies.get(c.id) || []).filter(x => !x.vertical).map(x => [x.key, { name: x.name, note: `in “${c.name}”` }])));
  const outlook = h.outlook_rows.find(r => r.owner?.id === user);
  return [
    item('no_code', 'Sequences with no code', all.filter(c => !c.bucket_code).map(c => ({ name: c.name, note: c.status === 'draft' ? 'draft' : null })), `of ${plural(all.length, 'sequence')}`),
    item('unclassified', 'Companies in these campaigns with no vertical', [...unfiled.values()], `of ${plural(new Set(mine.campaigns.flatMap(c => (h.companies.get(c.id) || []).map(x => x.key))).size, 'company', 'companies')}`),
    item('two_owners', `Touched by two owners inside ${plural(rules.other_owner_days, 'day')}`, twoOwners(facts, names, user).map(x => ({ name: label(x.key), note: x.owners.map(u => names.get(u) || 'A former member').sort().join(' · ') }))),
    item('people_cap', `Over ${plural(rules.people_per_week, 'person', 'people')} emailed at one company this week`, [...facts.week].filter(([, set]) => set.size > rules.people_per_week).map(([key, set]) => ({ key, name: label(key), note: `${plural(set.size, 'person', 'people')} this week` })).filter(x => (facts.owners(x.key).includes(user)))),
    // one computed row, counted in companies
    { ...item('outlook', 'Outlook touches in no campaign', outlook?.companies ? [{ name: outlook.name, note: `${plural(outlook.companies, 'company', 'companies')} - log them in Apollo` }] : []), n: outlook?.companies || 0 },
  ];
}

// V7 for the workspace (Settings › Owners' footer).
export function workspaceHygiene({ h, o }) {
  const all = [...h.campaigns, ...h.drafts], plays = new Map(o.verticals.rows.map(v => [v.key, v.play]));
  const unknown = [...new Set(all.filter(c => c.code_owner && !h.initials[c.code_owner]).map(c => c.code_owner))].sort();
  return [
    item('no_lead', 'Verticals with no lead', o.verticals.live.filter(v => !o.byVertical.get(v.id)?.lead).map(v => ({ name: v.label })), `of ${n(o.verticals.live.length)}`),
    item('plan_lead', 'Plan lines whose owner is not the lead', h.lines.filter(l => l.lead_is).map(l => ({ name: l.vertical_word ? `${l.vertical_word} · ${l.name}` : l.name, note: `${l.owner ? `owner ${l.owner.name}` : 'no owner'} · ${l.lead_is}`, plan_goal: { id: l.id, lead: l.lead, owner: l.owner, stamp: l.updated_at } }))),
    item('no_code', 'Sequences with no code', all.filter(c => !c.bucket_code).map(c => ({ name: c.name, note: c.status === 'draft' ? 'draft' : null })), `of ${plural(all.length, 'sequence')}`),
    item('code_owner', 'Code and owner disagree', h.campaigns.filter(c => c.code_owner && h.initials[c.code_owner] && c.owner?.id !== h.initials[c.code_owner]).map(c => ({ name: c.name, note: `code says ${c.code_owner} · owner ${c.owner?.name || 'nobody'}${c.owner_typed ? ' (typed)' : ''}` }))),
    item('play', 'Campaign play is not the vertical’s play', all.filter(c => c.play && c.vertical && plays.get(c.vertical) && plays.get(c.vertical) !== c.play).map(c => ({ name: c.name, note: `code says ${PLAY_WORD[c.play]} · ${c.vertical_word} is ${PLAY_WORD[plays.get(c.vertical)]}` }))),
    item('initials', 'Initials that match no member', unknown.map(i => ({ name: i, note: (k => `${plural(k, 'sequence')} ${k === 1 ? 'files' : 'file'} as “owner unknown”`)(all.filter(c => c.code_owner === i).length) })), unknown.length ? unknown.join(' · ') : null),
  ];
}

// GET goals/owners/hygiene (the workspace owner).
export async function ownersHygiene(supabase, businessId, { now = Date.now() } = {}) {
  const [h, o] = await Promise.all([hubCampaigns(supabase, businessId, { now }), loadOwners(supabase, businessId)]);
  return reply(200, { hygiene: workspaceHygiene({ h, o }) });
}

// GET goals/mine?member=<user id> - a member reads their own hub; the workspace owner any member's.
export async function loadMine(supabase, businessId, { memberId, viewerId, isOwner = false, now = Date.now() } = {}) {
  const user = memberId || viewerId, known = UUID.test(String(user || ''));
  if (known && user !== viewerId && !isOwner) return reply(403, { error: 'A member opens their own hub; the workspace owner opens anyone’s' });
  const notHere = members => reply(isOwner && !memberId ? 200 : 404, isOwner && !memberId ? { member: null, members: members.map(m => ({ user_id: m.userId, name: m.firstName || 'A member' })), can_switch: true } : { error: 'That member is not in this workspace' });
  if (!known) return notHere(await loadMembers(supabase, businessId));
  // ONE Promise.all: the members list rides with the rest, nothing waits its turn.
  const [members, o, h, rules, todayRead, funnel, attention, metrics, pulse, opps, context] = await Promise.all([
    loadMembers(supabase, businessId), loadOwners(supabase, businessId), hubCampaigns(supabase, businessId, { now }), enrolRules(supabase, businessId),
    loadToday(supabase, businessId, { now }), recentAccountFunnel(supabase, businessId, { now }), loadVisitorAttention(supabase, businessId, { now }), loadVisitorMetrics(supabase, businessId),
    loadPulse(supabase, businessId, { period: 'this_week', owner: user }, new Date(now)),
    selectAllPages(() => supabase.from('sales_opportunities').select('id, stage, owner_user_id, client_status, signed_date, employees, archived_at').eq('business_id', businessId).eq('owner_user_id', user).is('archived_at', null).order('id')),
    loadContextRows(supabase, businessId).catch(e => { if (contextMissing(e)) return []; throw e; }),
  ]);
  const who = members.find(m => m.userId === user);
  if (!who) return notHere(members);
  const names = new Map(members.map(m => [m.userId, m.firstName || 'A member'])), today = laDateString(new Date(now)), year = today.slice(0, 4);
  const V = o.verticals, held = holdings(o, user), myKeys = new Set(held.verticals.map(v => v.key)), holds = key => held.responsibilities.some(r => r.key === key);
  const records = classifyRecords({ opportunities: h.rows.opportunities, targets: h.rows.targets, partners: h.rows.partners, verticals: V });
  const verticalOfKey = key => records.get(key)?.vertical || null, word = v => (v ? V.VERTICAL_WORD[v] || v : null);
  const facts = enrolFacts(h.rows, { today, now, days: rules.other_owner_days });
  const mine = mineOf(h, user);

  // (g) Today's rows whose company stands in one of the member's verticals, each with the two flags.
  const flagsOf = key => { const other = facts.others(key, user), people = facts.people(key);
    return [other && `touched by ${names.get(other.by) || 'a former member'} ${other.days === 0 ? 'today' : `${n(other.days)} d ago`}`, people >= rules.people_per_week && `${plural(people, 'person', 'people')} here this week`].filter(Boolean); };
  const queue = todayRead.view.groups.flatMap(g => g.rows).filter(r => r.company?.id && myKeys.has(verticalOfKey(`${r.company.type}:${r.company.id}`)))
    .map(r => { const key = `${r.company.type}:${r.company.id}`; return { key: r.key, text: r.text || null, company: { type: r.company.type, id: r.company.id, name: r.company.name }, vertical_word: word(verticalOfKey(key)), kind_word: r.company.type === 'employer' ? 'employer' : r.company.type, flags: flagsOf(key) }; });

  // (f) the visiting companies of his verticals: never approached and gone quiet since our last touch are "untouched".
  const inCampaign = new Set([...h.companies.values()].flat().map(c => c.key)), from = addDays(today, -attention.window_days);
  const keyOfVisit = new Map(h.rows.visits.filter(v => v.matched_type && v.matched_id).map(v => [`${v.matched_type}:${v.matched_id}`, v.company_key]));
  const figures = key => { const f = keyOfVisit.has(key) ? metrics.figuresOf(keyOfVisit.get(key)) : null; return f ? { page_views: f.this_week, active_weeks: f.active_weeks, identified: f.identified } : { page_views: null, active_weeks: null, identified: null }; };
  const quiet = new Map([...attention.visited_never.rows.map(r => [r.key, 'untouched']), ...attention.visited_since.rows.map(r => [r.key, 'untouched since our last touch'])]);
  const seen = new Map([...attention.visited_never.rows, ...attention.visited_since.rows, ...funnel.companies.filter(c => c.id && c.last_visit && String(c.last_visit).slice(0, 10) >= from)].map(c => [c.key || `${c.type}:${c.id}`, c]));
  const visiting = [...seen].map(([key, c]) => ({ key, type: c.type, id: c.id, name: c.name, vertical: c.vertical || verticalOfKey(key), last_visit: c.last_visit ? String(c.last_visit).slice(0, 10) : null, state: quiet.get(key) || (inCampaign.has(key) ? 'in a campaign' : 'approached'), untouched: quiet.has(key), ...figures(key) }))
    .filter(r => myKeys.has(r.vertical)).map(r => ({ ...r, vertical_word: word(r.vertical) })).sort((a, b) => Number(b.untouched) - Number(a.untouched) || (b.page_views || 0) - (a.page_views || 0) || a.name.localeCompare(b.name));

  // (c) the suggestions of his verticals; a row that names no vertical goes to the engine's holder.
  const next = h.recommendations.filter(r => (r.vertical ? myKeys.has(r.vertical) : r.rule === 'R5' ? holds('inbound_visitors') : holds('outbound')))
    .map(r => ({ rule: r.rule, rule_word: r.rule_word, vertical: r.vertical || null, vertical_word: r.vertical_word || null, suggestion: r.suggestion, why: r.why, brief: r.brief, serves: r.serves || null, campaign_id: r.numbers?.campaign_id || null, plannable: !r.too_few && !r.no_signal }));

  // (a) the header's four figures.
  const signed = opps.filter(x => isSigned(x.client_status) && String(x.signed_date || '').slice(0, 4) === year);
  const header = {
    meetings: { n: pulse.metrics?.meetings?.value ?? null, goal: null, note: 'calendar meetings with an outside guest · the Scorecard holds no goal per member' },
    opportunities: { n: opps.filter(x => OPPORTUNITY_STAGES.includes(x.stage)).length, note: OPPORTUNITY_STAGES.map(s => STAGE_LABELS[s]).join(' · ') },
    signed: { n: signed.length, note: `signed in ${year}` },
    lives: { n: signed.reduce((s, x) => s + (Number(x.employees) || 0), 0), unknown: signed.filter(x => !(Number(x.employees) > 0)).length, note: 'employees of the companies signed' },
  };
  const outlook = h.outlook_rows.find(r => r.owner?.id === user) || null;
  return reply(200, {
    today, member: { user_id: user, name: names.get(user), role: who.role }, viewing_as_owner: user !== viewerId, can_switch: isOwner, members: isOwner ? members.map(m => ({ user_id: m.userId, name: m.firstName || 'A member' })) : [],
    verticals: held.verticals, responsibilities: held.responsibilities, header,
    campaigns: { rows: campaignRows(mine.campaigns, mine.drafts), outlook: outlook ? { name: outlook.name, companies: outlook.companies } : null, measure: `replies per 100 ${REPLY_BASE}`, total: mine.campaigns.length + mine.drafts.length },
    next, content: contentRecommendations({ leads: held.verticals.filter(v => v.role === 'lead'), campaigns: h.campaigns, drafts: h.drafts, mine: mine.campaigns, context, facts: h.facts, kinds: Object.fromEntries(V.rows.map(v => [v.key, v.kind])) }),
    queue: { n: queue.length, flagged: queue.filter(r => r.flags.length).length, rows: queue.slice(0, LIST_MAX) },
    visiting: { n: visiting.length, untouched: visiting.filter(r => r.untouched).length, rows: visiting.slice(0, LIST_MAX), window_days: attention.window_days, footnote: metrics.footnote() },
    pipeline: { total: opps.filter(x => STAGE_ORDER.includes(x.stage)).length, stages: STAGE_ORDER.map(s => ({ id: s, word: STAGE_LABELS[s], n: opps.filter(x => x.stage === s).length })) },
    hygiene: memberHygiene({ h, user, facts, rules, names }), rules, kind_words: KIND_WORD,
  });
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: verticalsMissing(e) ? VERTICALS_PENDING_ERROR : e.message }); } };
export const mineRoute = guard(req => loadMine(getSupabase(), req.params.businessId, { memberId: req.query.member ? String(req.query.member) : null, viewerId: req.auth.user.id, isOwner: hasRole(req, req.params.businessId, 'owner') }));
export const ownersHygieneRoute = guard(req => (hasRole(req, req.params.businessId, 'owner') ? ownersHygiene(getSupabase(), req.params.businessId) : reply(403, { error: 'Only the workspace owner opens Settings › Owners' })));
