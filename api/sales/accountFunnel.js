import { pageViewsSinceStart } from '../../src/utils/visitorMetrics.js';
import { companyJoin, liveVisitRows, visitKeys, FUNNEL_SINCE, VISITS_SINCE } from './funnelMath.js';
import { touchIndex, meetingIndex, OUTREACH_KINDS } from './touches.js';
import { HEAT } from './heatScore.js';
import { laDateString } from './laDate.js';
import { laMonday } from './goalsShared.js';
import { normName } from './normName.js';
import { cleanText } from './scrubText.js';
import { CLIENT_STATUSES } from '../../src/constants/clients.js';
import { KINDS, KIND_WORD, CODE_VERTICALS, kindOf, categoryOf, storedVertical, tierWords } from '../../src/constants/verticals.js';
import { engineOf } from './engineMath.js';

// audience-funnel-v1 Stage 1 - the ONE account funnel (T1 per company, T2 the roll-up), pure over rows the route loads.
// The page, the email, the CSV, Scout and the snapshot all read this - never a second computation.
// T1 (rulings Q1, Q2, Q6, Q7): a company is APPROACHED when it has an outreach touch of ours - email, call, meeting or
//    LinkedIn (touches.js "ours", plus a calendar meeting from the meeting reader). Opens, clicks, replies, visits, a
//    note, a done to-do or a stage move never approach anyone. first_touch = the earliest of those, as an LA day, in any
//    source; mail before FUNNEL_SINCE comes from the engaged-only message table, so that history is partial and the
//    roll-up says so once. A promoted target is its employer; records sharing one normalised name are one company
//    (counted once, headcount once), an employer or target ahead of a partner.
//    Visits count from VISITS_SINCE (funnelMath's day rule). visited_after_touch = a visit day on or after first_touch;
//    a visit day before it is "inbound before outreach", kept apart. returned = visit days in 2+ distinct Mon-Sun LA
//    weeks after touch. distinct_visitors = the largest stored visitor count across pulls after touch, skipping every
//    row that stores more visitors than visits: such a row marks the company "inconsistent", still counts as a visit,
//    and is never summed - null when no consistent row exists.
// A1 + company-plan rulings 3, 5: every company carries two axes from the one code table (src/constants/verticals.js) -
//    kind (employer · partner · other, from the record type) and vertical (a typed override, else a partner's category,
//    else an employer's Apollo industry or cohort text). `constituency` is the chip it stands under: the vertical's words,
//    or what its kind is called when nothing classifies it. Derived at read time; nothing is stored.
// company-plan ruling 2: a CLIENT is a signed client (client_status signed, or launched after it). A client that is not
//    signed yet is `verbal_yes` - a separate, labelled count, never summed into the Client step.
// Audit (design rulings A-3, A-6): every step a company counts in carries its evidence (a source word, a day, one plain
//    line - never a person). A member's check is a sales_flow_events row of kind funnel_check on the record: 'looks_right'
//    marks the company-step checked; 'not_meeting' / 'not_reply' takes that company out of that step in this read only -
//    the touch itself is never changed. The latest check that is not undone stands.
// T2 (Q4): the employer audience = Σ employees of approached companies that are not partners; partners are a separate
//    line, "Partner reach (channel)", never added to it. Every sum carries how many companies it left out as unknown.
export const INCONSISTENT_NOTE = 'stores more visitors than visits - counted as a visit, left out of visitor counts';
// AUDIT visitor-counts-reconcile R5: the stored visitor number is a running total since a company's first visit, on every
// row, so no distinct-visitor number is shown anywhere; active weeks and identified people stand in for it.
export const VISITORS_REVIEW = 'Distinct visitors under review';
export const VISITORS_REVIEW_NOTE = 'The stored visitor count is a running total since a company’s first visit, not people in a week. Until that is fixed the funnel reads active weeks and identified people.';
export const PARTIAL_HISTORY_NOTE = `Touch history before ${new Date(`${FUNNEL_SINCE}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} is partial: only emails that were opened, clicked or answered were kept.`;
export const STEP_KEYS = ['visited', 'returned', 'identified', 'replied', 'meeting', 'client'];
export const CHECK_VERDICTS = { looks_right: STEP_KEYS, not_meeting: ['meeting'], not_reply: ['replied'] };
export const MEETING_LINE = { calendar: 'An external calendar meeting with an attendee at the record’s domain', logged: 'A meeting touch logged by the team', stage: 'Stage is Meeting or later; no dated meeting found' };
const SOURCE_RANK = { calendar: 0, logged: 1, stage: 2 };
export const STEP_WORD = { approached: 'Companies approached', visited: 'Visited after we reached out', returned: 'Came back (2+ weeks)', identified: 'A person identified on the site', replied: 'Replied', meeting: 'Meeting', client: 'Client (signed)' };
const TYPE_RANK = { employer: 0, target: 1, partner: 2, name: 3 };
const laDay = iso => (iso ? laDateString(new Date(iso)) : null);
const whole = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);
export const SIGNED_STATUSES = CLIENT_STATUSES.slice(CLIENT_STATUSES.indexOf('signed'));
export const isSigned = status => SIGNED_STATUSES.includes(status);
const typeOf = key => key.slice(0, key.indexOf(':'));
const idOf = key => key.slice(key.indexOf(':') + 1);

// rows: the touch reader's read set + records { opportunities (stage, client_status, employees, employees_source,
// domain), targets (employees, employees_source, domain, employer_id), partners (employees, employees_source,
// reach_employees, company_domain) } + visits, runs, people, calEvents, replies [{ apollo_message_id, contact_id,
// reply_class }]. -> [company] sorted by name.
// sequence (campaign-tracking-v1 K3): the SAME funnel for one Apollo sequence - only its emails are read, a company is
// in it when one of them reached it, and its first touch is its first email of that sequence (a call or a meeting
// before it does not open the campaign's clock). Every step after that is the rule above, unchanged.
export const sequenceRows = (rows, sequence) => ({ ...rows, delivered: (rows.delivered || []).filter(d => d.sequence_id === sequence), messages: (rows.messages || []).filter(m => m.sequence_id === sequence), replies: (rows.replies || []).filter(m => m.sequence_id === sequence) });
export function accountFunnel(allRows, { sequence = null } = {}) {
  const rows = sequence ? sequenceRows(allRows, sequence) : allRows, V = allRows.verticals || CODE_VERTICALS;
  const { opportunities = [], targets = [], partners = [], delivered = [], messages = [], visits = [], runs = [], people = [], replies = [], checks = [] } = rows;
  const oppById = new Map(opportunities.map(o => [o.id, o])), targetById = new Map(targets.map(t => [t.id, t])), partnerById = new Map(partners.map(g => [g.id, g]));
  const { companyOf, keyOf } = companyJoin(rows);
  const canon = key => { const t = typeOf(key) === 'target' && targetById.get(idOf(key)); return t?.employer_id && oppById.has(t.employer_id) ? `employer:${t.employer_id}` : key; };
  const recordOf = key => ({ employer: oppById, target: targetById, partner: partnerById }[typeOf(key)]?.get(idOf(key)) || null);

  // Each message through the K3 join: where it lands, whether an id tied it there, who received it.
  const sentKey = new Map(), nameOfKey = new Map(), byId = new Set(), contactsOf = new Map();
  const land = (id, d) => {
    const c = companyOf(d), key = c ? canon(keyOf(c)) : null;
    sentKey.set(id, key);
    if (!key) return;
    if (!nameOfKey.has(key)) nameOfKey.set(key, c.name);
    if (c.matched_by === 'id') byId.add(key);
    if (!contactsOf.has(key)) contactsOf.set(key, new Set());
    if (d.contact_id) contactsOf.get(key).add(d.contact_id);
  };
  for (const d of delivered) land(d.apollo_message_id, d);
  for (const m of messages) if (m.delivered_at && !sentKey.has(m.apollo_message_id)) land(m.apollo_message_id, { account_id: null, contact_id: m.contact_id });

  const touched = new Map();
  const slot = key => { if (!touched.has(key)) touched.set(key, { keys: new Set([key]), ours: [], meetings: [] }); return touched.get(key); };
  const apollo = t => t.kind === 'email' && t.what === 'Apollo';
  for (const [raw, entry] of touchIndex(rows)) {
    const ours = entry.ours.filter(t => (sequence ? apollo(t) : OUTREACH_KINDS.includes(t.kind)));
    if (sequence && !ours.length) continue;
    const s = slot(canon(raw)); s.keys.add(raw); s.ours.push(...ours); if (entry.ours.some(t => !apollo(t))) byId.add(canon(raw));
  }
  for (const [raw, list] of meetingIndex(rows)) { if (sequence && !touched.has(canon(raw))) continue; const s = slot(canon(raw)); s.keys.add(raw); s.meetings.push(...list); }

  // Q7: one company per normalised name; the best record leads.
  const groups = new Map();
  for (const [key, s] of touched) {
    const rec = recordOf(key);
    const name = rec?.organization || rec?.name || nameOfKey.get(key) || idOf(key);
    const g = normName(name) || key;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ key, type: rec ? typeOf(key) : 'name', rec, name, ...s });
  }

  const visitsBy = new Map();
  for (const v of liveVisitRows(visits, runs)) {
    if (v.day < VISITS_SINCE) continue;
    const row = { ...v, inconsistent: v.visits_7d != null && pageViewsSinceStart(v) > v.visits_7d };
    for (const k of visitKeys(v).map(canon)) { if (!visitsBy.has(k)) visitsBy.set(k, []); visitsBy.get(k).push(row); }
  }
  const peopleBy = new Map();
  for (const p of people) {
    const key = p.opportunity_id ? `employer:${p.opportunity_id}` : p.target_id ? canon(`target:${p.target_id}`) : normName(p.company_name || '') ? `name:${normName(p.company_name)}` : null;
    if (!key || !p.created_at) continue;
    if (!peopleBy.has(key)) peopleBy.set(key, []);
    peopleBy.get(key).push(laDay(p.created_at));
  }
  const repliedAny = new Set(), repliedCounted = new Set(), replyOf = new Map();
  for (const m of replies) {
    const key = sentKey.has(m.apollo_message_id) ? sentKey.get(m.apollo_message_id) : (() => { const c = companyOf({ account_id: null, contact_id: m.contact_id }); return c ? canon(keyOf(c)) : null; })();
    if (!key) continue;
    repliedAny.add(key);
    if (HEAT.excludedReplyClasses.includes(m.reply_class)) continue;
    repliedCounted.add(key);
    const day = laDay(m.replied_at || m.replied_seen_at);
    if (!replyOf.has(key) || String(day) > String(replyOf.get(key).day)) replyOf.set(key, { day, kind: m.reply_class || null });
  }
  const checkBy = new Map();
  for (const e of [...checks].sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    if (e.undone_at || !e.meta?.step) continue;
    checkBy.set(`${canon(`${e.record_type}:${e.record_id}`)}|${e.meta.step}`, { id: e.id, verdict: e.meta.verdict, by: e.by_user || null, at: e.at });
  }

  // K7a: a company with no record has no row to hold a headcount, so the sequenced account of the same normalised name
  // is read here (stored rows, 0 credits); two different numbers under one name say nothing.
  const seqSize = new Map();
  for (const a of rows.sequenced || []) { const k = normName(a.name || ''), v = whole(a.employees); if (!k || !v) continue; seqSize.set(k, seqSize.has(k) && seqSize.get(k) !== v ? 0 : v); }
  const out = [];
  for (const members of groups.values()) {
    members.sort((a, b) => TYPE_RANK[a.type] - TYPE_RANK[b.type] || a.key.localeCompare(b.key));
    const lead = members[0];
    const aliases = new Set(members.flatMap(m => [...m.keys]));
    for (const m of members) if (normName(m.name)) aliases.add(`name:${normName(m.name)}`);
    const meetings = members.flatMap(m => m.meetings);
    const dated = [...members.flatMap(m => m.ours).map(t => ({ day: laDay(t.at), kind: t.kind, apollo: apollo(t) })), ...(sequence ? [] : meetings.filter(m => m.source === 'calendar').map(m => ({ day: laDay(m.at), kind: 'meeting' })))].filter(t => t.day).sort((a, b) => a.day.localeCompare(b.day));
    if (!dated.length) continue;
    const first = dated[0].day;
    const vr = [...new Map([...aliases].flatMap(a => visitsBy.get(a) || []).map(r => [r.id, r])).values()];
    const after = vr.filter(r => r.day >= first);
    const consistent = after.filter(r => !r.inconsistent);
    const days = new Set(after.map(r => r.day)), weeks = new Set(after.map(r => laMonday(r.day)));
    const headcount = members.find(m => m.type !== 'partner' && whole(m.rec?.employees)) || (lead.type === 'partner' ? members.find(m => whole(m.rec?.employees)) : null);
    const partner = lead.type === 'partner';
    const sources = [...new Set([...meetings.filter(m => m.source !== 'calendar' || laDay(m.at) >= first).map(m => m.source), ...(members.some(m => m.ours.some(t => t.kind === 'meeting')) ? ['logged'] : [])])];
    const stageRec = members.find(m => m.type === 'employer')?.rec || null;
    const meetingEvidence = [...new Map([
      ...meetings.filter(m => m.source !== 'calendar' || laDay(m.at) >= first).map(m => ({ source: m.source, day: laDay(m.at), line: MEETING_LINE[m.source] })),
      ...members.flatMap(m => m.ours.filter(t => t.kind === 'meeting').map(t => ({ source: 'logged', day: laDay(t.at), line: t.what ? `${MEETING_LINE.logged}: ${cleanText(String(t.what), 80)}` : MEETING_LINE.logged }))),
    ].map(e => [`${e.source}|${e.day}`, e])).values()].sort((a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source] || String(a.day).localeCompare(String(b.day)));
    const reply = [...aliases].map(a => replyOf.get(a)).filter(Boolean).sort((a, b) => String(b.day).localeCompare(String(a.day)))[0] || null;
    const identifiedDays = [...aliases].flatMap(a => peopleBy.get(a) || []).filter(d => d >= first).sort();
    const stepChecks = Object.fromEntries(STEP_KEYS.map(step => [step, [...aliases].map(a => checkBy.get(`${a}|${step}`)).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null]).filter(([, c]) => c));
    const meetingFound = sources.length > 0, repliedFound = [...aliases].some(a => repliedCounted.has(a));
    const classed = members.filter(m => m.rec);
    const kind = kindOf({ type: lead.type, targetKind: lead.rec?.kind, category: lead.rec?.suggested_category });
    const { vertical, via } = V.verticalOf({
      kind, override: classed.map(m => storedVertical(m.rec).override).find(Boolean), filled: classed.map(m => storedVertical(m.rec).filled).find(Boolean),
      category: categoryOf(classed.map(m => (m.type === 'partner' ? m.rec.category : m.type === 'target' ? m.rec.suggested_category : null))),
      industry: classed.map(m => m.rec.apollo_firmographics?.industry).find(Boolean), cohortText: stageRec?.cohort,
    });
    // K3a: the engine, and whether the first email was an Apollo sequence step or another email of ours.
    const engineFacts = { sourceKinds: classed.map(m => m.rec.source_kind).filter(Boolean), inboundBefore: vr.some(r => r.day < first), firstKind: dated[0].kind };
    const { engine, via: engineVia } = engineOf({ typed: classed.map(m => m.rec).find(r => r.engine_typed && r.engine)?.engine, ...engineFacts });
    const meetingRefs = [...new Map(meetings.filter(m => m.ref && (m.source !== 'calendar' || laDay(m.at) >= first)).map(m => [`${m.ref.table}:${m.ref.id}`, { ...m.ref, kind: m.source, day: m.at ? laDay(m.at) : null }])).values()];
    out.push({
      key: lead.key, type: lead.type, id: lead.rec ? idOf(lead.key) : null, name: lead.name, folded: members.length - 1, aliases: [...aliases],
      kind, vertical, vertical_via: via, vertical_tier: tierWords(via, via === 'naics' ? vr.flatMap(r => (r.naics_codes || []).map(String)).find(c => V.naicsVertical(c, kind)) : null), constituency: V.verticalLabel({ kind, vertical }),
      engine, engine_via: engineVia, engine_derived: engineOf(engineFacts).engine, first_touch_sequence: dated[0].kind === 'email' ? dated.some(t => t.day === first && t.kind === 'email' && t.apollo) : null, meeting_refs: meetingRefs,
      first_touch: first, first_touch_kind: dated[0].kind, last_touch: dated[dated.length - 1].day, touches: dated.length, cohort_month: first.slice(0, 7),
      partial_history: first < FUNNEL_SINCE, touch_by_id: members.some(m => m.type !== 'name' && byId.has(m.key)),
      people_emailed: new Set(members.flatMap(m => [...(contactsOf.get(m.key) || [])])).size,
      employees: headcount ? whole(headcount.rec.employees) : lead.type === 'name' ? seqSize.get(normName(lead.name)) || null : null, employees_source: headcount ? headcount.rec.employees_source || null : lead.type === 'name' && seqSize.get(normName(lead.name)) ? 'apollo' : null,
      employees_note: !headcount && lead.type === 'name' && seqSize.get(normName(lead.name)) ? 'from the sequenced-accounts row' : null,
      partner_reach: partner ? whole(lead.rec.reach_employees) ?? whole(lead.rec.employees) : null,
      visited_after_touch: after.length > 0, visit_days: days.size, visit_weeks: weeks.size, returned: weeks.size >= 2,
      distinct_visitors: consistent.length ? consistent.reduce((m, r) => Math.max(m, pageViewsSinceStart(r)), 0) : null,
      inconsistent: after.some(r => r.inconsistent), inbound_before: vr.some(r => r.day < first),
      last_visit: vr.map(r => r.last_visit || r.day).sort().pop() || null,
      people_identified: [...aliases].flatMap(a => peopleBy.get(a) || []).filter(d => d >= first).length,
      replied: repliedFound && stepChecks.replied?.verdict !== 'not_reply', replied_found: repliedFound, replied_any: [...aliases].some(a => repliedAny.has(a)),
      meeting: meetingFound && stepChecks.meeting?.verdict !== 'not_meeting', meeting_found: meetingFound, meeting_sources: sources,
      evidence: { visited: after.length ? { day: after.map(r => r.day).sort()[0] } : null, identified: identifiedDays.length ? { day: identifiedDays[0] } : null, replied: reply, meeting: meetingEvidence },
      checks: stepChecks,
      stage: stageRec?.stage || null, client: isSigned(stageRec?.client_status), verbal_yes: !!stageRec?.client_status && !isSigned(stageRec.client_status), client_status: stageRec?.client_status || null,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// cohort: 'all' | 'YYYY' (first-touch year) | 'YYYY-MM' (first-touch month) | '<from>_<to>' (first-touch days). -> the
// companies, or null for a bad value.
export function cohortOf(companies, cohort = 'all') {
  if (cohort === 'all') return companies;
  if (/^\d{4}$/.test(cohort)) return companies.filter(c => c.first_touch.slice(0, 4) === cohort);
  if (/^\d{4}-\d{2}$/.test(cohort)) return companies.filter(c => c.cohort_month === cohort);
  const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(cohort);
  return m && m[1] <= m[2] ? companies.filter(c => c.first_touch >= m[1] && c.first_touch <= m[2]) : null;
}

const part = (n, d) => ({ n, d });
const audience = list => { const mine = list.filter(c => c.type !== 'partner'); return { sum: mine.reduce((s, c) => s + (c.employees || 0), 0), companies: mine.length, known: mine.filter(c => c.employees).length, unknown: mine.filter(c => !c.employees).length }; };
const reach = list => { const mine = list.filter(c => c.type === 'partner'); return { sum: mine.reduce((s, c) => s + (c.partner_reach || 0), 0), companies: mine.length, known: mine.filter(c => c.partner_reach).length, unknown: mine.filter(c => !c.partner_reach).length }; };
const STEP_TEST = { visited: c => c.visited_after_touch, returned: c => c.returned, identified: c => c.people_identified > 0, replied: c => c.replied, meeting: c => c.meeting, client: c => c.client };

// A step counts every approached company that got there; of_previous = of the companies in the step before, how many are
// also in this one (the steps are not nested - a company can be identified without having come back - so this share is
// read off the overlap and never passes the whole).
function steps(list) {
  let previous = list;
  return STEP_KEYS.map(key => {
    const hit = list.filter(STEP_TEST[key]);
    const step = { key, label: STEP_WORD[key], n: hit.length, checked: hit.filter(c => c.checks?.[key]?.verdict === 'looks_right').length, of_previous: part(previous.filter(STEP_TEST[key]).length, previous.length), of_approached: part(hit.length, list.length), audience: audience(hit), partner_reach: reach(hit) };
    previous = hit;
    return step;
  });
}

// T2. -> the roll-up of one cohort's companies; months = the same numbers per first-touch month.
export function funnelRollup(companies, { VERTICAL_ORDER } = CODE_VERTICALS) {
  const one = list => ({
    approached: list.length, audience: audience(list), partner_reach: reach(list), people_emailed: list.reduce((s, c) => s + c.people_emailed, 0),
    steps: steps(list), people_identified: list.reduce((s, c) => s + c.people_identified, 0),
  });
  const months = [...new Set(companies.map(c => c.cohort_month))].sort().map(month => ({ month, ...one(companies.filter(c => c.cohort_month === month)) }));
  const rank = label => { const i = VERTICAL_ORDER.indexOf(label); return i < 0 ? VERTICAL_ORDER.length : i; };
  const constituencies = [...new Set(companies.map(c => c.constituency))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(constituency => { const list = companies.filter(c => c.constituency === constituency); return { constituency, vertical: list[0].vertical, ...one(list) }; });
  const kinds = KINDS.map(kind => ({ kind, label: KIND_WORD[kind], approached: companies.filter(c => c.kind === kind).length }));
  const visited = companies.filter(c => c.visited_after_touch);
  return {
    ...one(companies), months, constituencies, kinds, verbal_yes: companies.filter(c => c.verbal_yes).length,
    returned_of_visited: part(companies.filter(c => c.returned).length, visited.length),
    visitors: {
      pending: true, note: INCONSISTENT_NOTE,
      two_plus: companies.filter(c => (c.distinct_visitors || 0) >= 2).length, three_plus: companies.filter(c => (c.distinct_visitors || 0) >= 3).length,
      inconsistent_companies: companies.filter(c => c.inconsistent).length, no_consistent_count: visited.filter(c => c.distinct_visitors == null).length,
    },
    inbound_before: { companies: companies.filter(c => c.inbound_before).length, also_after: companies.filter(c => c.inbound_before && c.visited_after_touch).length, only_before: companies.filter(c => c.inbound_before && !c.visited_after_touch).length },
    replied_any: companies.filter(c => c.replied_any).length,
    // Counted, never inferred: the companies that stand in both steps.
    overlaps: { identified_returned: companies.filter(c => c.people_identified > 0 && c.returned).length, meeting_visited: companies.filter(c => c.meeting && c.visited_after_touch).length, replied_visited: companies.filter(c => c.replied && c.visited_after_touch).length },
    excluded: { meeting: companies.filter(c => c.meeting_found && !c.meeting).length, replied: companies.filter(c => c.replied_found && !c.replied).length },
    meeting_sources: Object.fromEntries(['calendar', 'logged', 'stage'].map(s => [s, companies.filter(c => c.meeting && c.meeting_sources.includes(s)).length])),
    gaps: {
      audience_unknown: companies.filter(c => c.type !== 'partner' && !c.employees).length, partner_reach_unknown: companies.filter(c => c.type === 'partner' && !c.partner_reach).length,
      no_record: companies.filter(c => c.type === 'name').length, touch_name_only: companies.filter(c => !c.touch_by_id).length,
      inconsistent_visits: companies.filter(c => c.inconsistent).length, folded: companies.reduce((s, c) => s + c.folded, 0),
    },
    partial_history: companies.some(c => c.partial_history) ? { note: PARTIAL_HISTORY_NOTE, companies: companies.filter(c => c.partial_history).length } : null,
  };
}
