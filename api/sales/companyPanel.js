import { kindOf, storedVertical, tierWords, CODE_VERTICALS } from '../../src/constants/verticals.js';
import { loadVerticals } from './verticals.js';
import { CLIENT_STATUS_LABEL } from '../../src/constants/clients.js';
import { applyTodo } from './todoWrite.js';
import { CLIENT_COLS } from './clientCols.js';
import { getSupabase, addDays, laMonday, weekIsFinal, FINAL_ERROR } from './goalsShared.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { cleanText, hasPii } from './scrubText.js';
import { sourceColumns, logSource } from './leadSource.js';
import { ownerOrCaller, employerOwner } from './companyFields.js';
import { companySteps } from './companySteps.js';
import { laDateString } from './laDate.js';
import { normName } from './normName.js';
import { findDupes, loadDupeContext } from './partnerDupeCheck.js';
import { findOpportunity } from './opportunityMatch.js';
import { relinkParked } from './visitorPeopleMove.js';
import { applyPartnerSignal, SignalError } from './partnerSignals.js';
import { listRuns, runsToday, RERUN_CAP_PER_DAY } from './partnerResearch.js';
import { loadOverrides, effectiveVisit } from './visitPriority.js';
import { OWNER_TEAMS } from '../../src/constants/ownership.js';
import { TOUCH_TYPE_IDS, WORKFLOW_STEPS, PIPELINE_STATUSES, stepOf } from '../../src/constants/partnerPipeline.js';
import { STAGE_ORDER, STAGE_ENUM, compareStages } from './pipelineStages.js';
import { liveStageEvents } from './stageEvents.js';
import { contactTarget } from './targetsRoutes.js';
import { personSignals, byStrength, signalText, INTEREST_DAYS, TIMELINE_DAYS } from './interestSignals.js';
import { normalizeLinkedinUrl, LINKEDIN_ERROR } from '../lib/linkedinUrl.js';
import { rematchVisits } from './visitMatch.js';
import { touchesFor } from './touches.js';
import { recordCalls } from './callLinks.js';
import { splitSnoozed } from './snoozed.js';
import { starOf } from './pinState.js';
import { isSnoozed as todoSnoozed } from '../../src/constants/todoSnooze.js';
import { pageViews7d, pullPageViews, pullPageViewsWord, PAGE_VIEWS_TOTAL_COL } from '../../src/utils/visitorMetrics.js';

// sales-ia-v2 P4 - one side panel for every Pipeline row type. GET
// goals/company?type=&id= returns the body sections (to-dos, waiting on them,
// website visits, signals, last notes and touches, people, research,
// decisions and terms); the writes here are the ones no other route had:
// Add to pipeline (a visitor / Apollo-only company becomes a target, partner
// or employer), Add note and Add contact for employers and targets, and a
// target's ownership / status. Partners keep going through partner signals.
// Nothing here returns an email or a phone number (L1): people are names,
// titles and LinkedIn links; free text passes cleanText.

export const PANEL_TYPES = ['partner', 'employer', 'target', 'apollo', 'visitor'];
export const ADD_FROM = ['visitor', 'apollo'];
export const ADD_TO = ['target', 'partner', 'employer'];
const RECORD_TYPES = ['partner', 'employer', 'target'];
const REF_TYPE = { partner: 'partner', employer: 'opportunity', target: 'target' };
const PROSPECT_COLS = 'contact_id, name, title, company, linkedin_url, status, owner, owner_user_id, goal_id, opportunity_id, snooze_until';
const VISIT_WEEK_DAYS = 7;
const NOT_NOW_DAYS = 7;
const DISMISS_DAYS = 90;
const PEOPLE_LINE = /^(People|Person): /;
const LINK_TYPE = { partner: 'partner', employer: 'employer', target: 'target', apollo: 'company' };
const VISIT_TYPE = { partner: 'partner', employer: 'employer', target: 'target' };
const TARGET_STATUSES = ['proposed', 'researching'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TERMS_LINE = /^\(\d{1,2}\/\d{1,2}\) Terms: /;
const NOTE_MAX = 2000;
const RECENT = 5;
const err = (status, error) => Object.assign(new Error(error), { status });
const must = r => { if (r.error) throw err(500, r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const send = (res, r) => res.status(r.status).json(r.body);
const slash = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const appendLine = (old, line) => (old ? `${old}\n${line}` : line);
const t = (v, max = 400) => (typeof v === 'string' ? v.split('\n').map(l => cleanText(l, max)).filter(Boolean).join('\n') : null);
const validId = (type, id) => typeof id === 'string' && id.trim() && id.length <= 200 && (!RECORD_TYPES.includes(type) || UUID.test(id));

async function memberNames(supabase, businessId) {
  const { data } = await supabase.from('business_members').select('user_id, name, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', businessId).not('user_id', 'is', null);
  return new Map((data || []).map(m => [m.user_id, m.profile?.display_name || m.name]));
}

// company-workflow-v1 W4/W5 - the size columns the window and its steps read.
const SIZE_COLS = 'employees, employees_source, employees_at';
const REACH_COLS = 'reach_employees, reach_employees_source, reach_employees_at, reach_clients, reach_clients_source, reach_clients_at';
const pick = (row, cols) => Object.fromEntries(cols.split(', ').map(c => [c, row[c] ?? null]));

// The record behind a row, as the panel header reads it. null = gone.
// data-keys-v1 K2: the record a promoted target became (the window says "promoted → <name>"); null while it is a target.
async function promotedTo(supabase, businessId, t) {
  if (t.employer_id) {
    const o = must(await supabase.from('sales_opportunities').select('id, organization').eq('business_id', businessId).eq('id', t.employer_id).maybeSingle());
    return o ? { type: 'employer', id: o.id, name: o.organization } : null;
  }
  if (!t.promoted_goal_id) return null;
  const g = must(await supabase.from('sales_goals').select('id, name').eq('business_id', businessId).eq('id', t.promoted_goal_id).maybeSingle());
  return g ? { type: 'partner', id: g.id, name: g.name } : null;
}

// company-plan-v1 Q3: a record's vertical as the company window shows it - the typed override when there is one, else
// what the code table derives (and from what), else nothing.
const VERTICAL_COLS = 'vertical, vertical_via, apollo_firmographics';
export function verticalFact(type, r, extra = {}, { verticalOf, verticalLabel, VERTICALS, VERTICAL_WORD } = CODE_VERTICALS) {
  const kind = kindOf({ type, targetKind: r.kind, category: r.suggested_category });
  // A vertical a fill stored (it carries a via) is DERIVED, never typed; the tier says where the value came from.
  const { override, filled } = storedVertical(r);
  const derived = verticalOf({ kind, industry: r.apollo_firmographics?.industry, filled, ...extra });
  const typed = override, now = typed || derived.vertical, via = typed ? 'typed' : derived.via;
  return { typed, derived: derived.vertical, derived_via: derived.via, via, tier: now ? tierWords(via) : null, value: now, word: verticalLabel({ kind, vertical: now }), derived_word: derived.vertical ? VERTICAL_WORD[derived.vertical] : null, options: VERTICALS.map(v => ({ value: v, label: VERTICAL_WORD[v] })), kind };
}

async function loadRecord(supabase, businessId, type, id) {
  const V = await loadVerticals(supabase, businessId);
  if (type === 'partner') {
    const g = must(await supabase.from('sales_goals').select(`id, name, pipeline_status, category, tier, pinned_until, pin_reason, owner_user_id, owner_team, co_owner_name, no_double_touch, next_step, next_meeting_at, last_touch_at, channel, priority, priority_set_by, priority_set_at, notes, record_id, angle, do_not_say, sequence_to_use, ${VERTICAL_COLS}, ${SIZE_COLS}, ${REACH_COLS}`)
      .eq('business_id', businessId).eq('id', id).eq('goal_type', 'partnership').maybeSingle());
    return g && { type, id: g.id, name: g.name, stage: g.pipeline_status || 'not_started', category: g.category, sheet: { angle: cleanText(g.angle, 600) || null, do_not_say: cleanText(g.do_not_say, 600) || null, sequence_to_use: cleanText(g.sequence_to_use, 200) || null }, tier: g.tier, ...starOf(g), owner_user_id: g.owner_user_id, owner_team: g.owner_team, co_owner_name: g.co_owner_name, no_double_touch: !!g.no_double_touch, next_step: g.next_step, next_step_due: g.next_meeting_at, last_touch_at: g.last_touch_at, channel: g.channel, priority: g.priority, priority_set_by: g.priority_set_by, priority_set_at: g.priority_set_at, record_id: g.record_id, notes: g.notes, vertical: verticalFact(type, g, { category: g.category }, V), ...pick(g, SIZE_COLS), ...pick(g, REACH_COLS) };
  }
  if (type === 'employer') {
    const o = must(await supabase.from('sales_opportunities').select(`id, organization, stage, org_type, owner_user_id, owner_team, co_owner_name, tier, pinned_until, pin_reason, next_action, next_action_date, channel, priority, priority_set_by, priority_set_at, notes, decision_makers, champion, covered_lives, record_id, apollo_account_id, expected_close, expected_launch, cohort, ${VERTICAL_COLS}, ${CLIENT_COLS.join(', ')}, ${SIZE_COLS}`)
      .eq('business_id', businessId).eq('id', id).is('archived_at', null).maybeSingle());
    return o && { type, id: o.id, name: o.organization, stage: o.stage, org_type: o.org_type, owner_team: o.owner_team, co_owner_name: o.co_owner_name, tier: o.tier, ...starOf(o), next_step: o.next_action, next_step_due: o.next_action_date, channel: o.channel, priority: o.priority, priority_set_by: o.priority_set_by, priority_set_at: o.priority_set_at, covered_lives: o.covered_lives, record_id: o.record_id, notes: o.notes, decision_makers: o.decision_makers, champion: o.champion, apollo_linked: !!o.apollo_account_id, owner_user_id: o.owner_user_id, vertical: verticalFact(type, o, { cohortText: o.cohort }, V), ...pick(o, SIZE_COLS),
      // homelover-clients-v1: the client card + Make client sheet read these.
      client: { ...pick(o, CLIENT_COLS.join(', ')), expected_close: o.expected_close, launch_date: o.expected_launch, apollo_account_id: o.apollo_account_id } };
  }
  if (type === 'target') {
    const r = must(await supabase.from('sales_targets').select(`id, name, kind, status, suggested_category, owner_team, co_owner_name, owner_user_id, evidence, research_notes, channel, created_at, promoted_goal_id, employer_id, ${VERTICAL_COLS}, ${SIZE_COLS}`)
      .eq('business_id', businessId).eq('id', id).maybeSingle());
    return r && { promoted_to: await promotedTo(supabase, businessId, r), type, id: r.id, name: r.name, kind: r.kind, stage: r.status, category: r.suggested_category, owner_team: r.owner_team, co_owner_name: r.co_owner_name, channel: r.channel, created_at: r.created_at, evidence: r.evidence, research_notes: r.research_notes, promoted_goal_id: r.promoted_goal_id, owner_user_id: r.owner_user_id, vertical: verticalFact(type, r, { category: r.suggested_category }, V), ...pick(r, SIZE_COLS) };
  }
  if (type === 'apollo') {
    const a = must(await supabase.from('sales_sequenced_accounts').select('account_id, name, first_sequenced_at, sequence_id, employees').eq('business_id', businessId).eq('account_id', id).maybeSingle());
    return a && { type, id: a.account_id, name: a.name || 'Unnamed company', stage: 'sequenced', channel: 'apollo_outbound', first_sequenced_at: a.first_sequenced_at, sequence_id: a.sequence_id, employees: a.employees, employees_source: a.employees != null ? 'manual' : null };
  }
  const v = must(await supabase.from('web_visits').select('company_key, company_name, domain, pulled_on').eq('business_id', businessId).eq('company_key', id).order('pulled_on', { ascending: false }).limit(1));
  return v[0] && { type, id: v[0].company_key, name: v[0].company_name, stage: 'visited', channel: 'website_visit', domain: v[0].domain };
}

const VISIT_COLS = `id, company_key, pulled_on, first_visit, last_visit, visits_7d, ${PAGE_VIEWS_TOTAL_COL}, top_paths, priority, priority_rule, noise_reason, matched_type, matched_id`;
// The window shows 14 pulls; one more is read so the oldest shown has a pull before it to step from.
const VISITS_SHOWN = 14;
const visitOut = (v, o, added = null) => { const e = effectiveVisit(v, o); return { id: v.id, pulled_on: v.pulled_on, first_visit: v.first_visit, last_visit: v.last_visit, visits_7d: v.visits_7d, added: added && { views: added.views, span: added.span, since: added.since }, top_paths: (Array.isArray(v.top_paths) ? v.top_paths : []).slice(0, 5).map(p => cleanText(typeof p === 'string' ? p : p?.path || '', 120)).filter(Boolean), priority: e.priority, priority_rule: e.priority_rule }; };

async function visitsFor(supabase, businessId, type, id, key) {
  const byKey = must(await supabase.from('web_visits').select(VISIT_COLS).eq('business_id', businessId).eq('company_key', key).order('pulled_on', { ascending: false }).limit(VISITS_SHOWN + 1));
  const matched = VISIT_TYPE[type] ? must(await supabase.from('web_visits').select(VISIT_COLS).eq('business_id', businessId).eq('matched_type', VISIT_TYPE[type]).eq('matched_id', id).order('pulled_on', { ascending: false }).limit(VISITS_SHOWN + 1)) : [];
  const seen = new Set();
  return [...byKey, ...matched].filter(v => !seen.has(v.id) && seen.add(v.id)).sort((a, b) => b.pulled_on.localeCompare(a.pulled_on)).slice(0, VISITS_SHOWN + 1);
}

async function linkedWork(supabase, businessId, type, id, kind, names, today) {
  if (!LINK_TYPE[type]) return [];
  const rows = must(await supabase.from('sales_week_goals').select('id, text, owner_user_id, due_date, snooze_until, status, week_start, waiting_on')
    .eq('business_id', businessId).eq('kind', kind).eq('link_type', LINK_TYPE[type]).eq('link_id', id).eq('status', 'open').order('due_date').order('id').limit(50));
  return rows.filter(r => kind !== 'todo' || !todoSnoozed(r, today)).map(r => ({ id: r.id, text: cleanText(r.text, 300), owner_user_id: r.owner_user_id, owner: names.get(r.owner_user_id) || null, due_date: r.due_date, week_start: r.week_start, waiting_on: kind === 'waiting' ? cleanText(r.waiting_on, 120) : undefined }));
}

const clientWord = s => CLIENT_STATUS_LABEL[s] || s;
export function clientEventText(e) {
  const t = e.kind === 'made_client' ? `Made a client · ${clientWord(e.to_status)}`
    : e.kind === 'status' ? `Client status ${clientWord(e.from_status)} → ${clientWord(e.to_status)}`
      : e.kind === 'signed' ? 'Marked signed' : e.kind === 'launched' ? 'Marked launched'
        : e.kind === 'undo' ? (e.meta?.archived ? 'Undid Make client · archived' : 'Undid a client change')
          : e.kind === 'file_added' ? `File added · ${e.meta?.kind || 'file'}` : e.kind === 'file_archived' ? 'File archived'
            : e.kind === 'alert_sent' ? `New-client alert emailed to the team (${e.meta?.recipients ?? 0})` : e.kind;
  return e.via === 'connector' ? `${t} (via connector)` : t;
}

async function recentFor(supabase, businessId, record) {
  if (record.type === 'partner') {
    const ev = must(await supabase.from('sales_partner_events').select('id, event, at, note, touch_type, contact_names, from_status, to_status, source, meta')
      .eq('business_id', businessId).eq('goal_id', record.id).in('event', ['note', 'touch', 'status', 'undo']).order('at', { ascending: false }).order('id', { ascending: false }).limit(RECENT));
    return ev.map(e => ({ id: e.id, event: e.event, at: e.at, note: e.note ? cleanText(e.note, 600) : null, touch_type: e.touch_type, contact_names: (e.contact_names || []).map(n => cleanText(n, 80)), from_status: e.from_status, to_status: e.to_status, source: e.source, meta: { kind: e.meta?.kind, direction: e.meta?.direction } }));
  }
  if (record.type === 'employer') {
    const [ev, done, client] = await Promise.all([
      supabase.from('sales_opportunity_events').select('id, event_type, from_stage, to_stage, changed_at').eq('business_id', businessId).eq('opportunity_id', record.id).neq('event_type', 'created').order('changed_at', { ascending: false }).limit(RECENT).then(must).then(liveStageEvents),
      supabase.from('sales_week_goals').select('id, text, completed_at').eq('business_id', businessId).eq('kind', 'todo').eq('link_type', 'employer').eq('link_id', record.id).eq('status', 'done').order('completed_at', { ascending: false }).limit(RECENT).then(must),
      // homelover-clients-v1 ruling 1: client changes live in their own table (not stage moves) but read here.
      supabase.from('sales_client_events').select('id, kind, from_status, to_status, via, meta, at').eq('business_id', businessId).eq('opportunity_id', record.id).order('at', { ascending: false }).limit(RECENT).then(must),
    ]);
    return [
      ...client.map(e => ({ id: e.id, event: 'client', at: e.at, text: clientEventText(e) })),
      ...ev.map(e => ({ id: e.id, event: 'stage', at: e.changed_at, text: e.event_type === 'stage_change' ? `${e.from_stage} → ${e.to_stage}` : e.event_type })),
      ...done.filter(d => d.completed_at).map(d => ({ id: d.id, event: 'todo_done', at: d.completed_at, text: `Done: ${cleanText(d.text, 300)}` })),
    ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, RECENT);
  }
  return [];
}

// company-panel-v2 D4 - the people behind a record, never with an email or a
// phone: partners = partner_contacts plus the prospects D1 linked (deduped by
// name, the prospect carries the signal); employers = linked prospects (+ the
// champion); targets = the People lines in research_notes; Apollo-only =
// prospects whose company is the account's name (read-time, exact, no link
// stored); visitors = nobody.
async function prospectsFor(supabase, businessId, record) {
  const base = () => supabase.from('sales_prospect_state').select(PROSPECT_COLS).eq('business_id', businessId);
  if (record.type === 'partner') return must(await base().eq('goal_id', record.id).order('contact_id').limit(200));
  if (record.type === 'employer') return must(await base().eq('opportunity_id', record.id).order('contact_id').limit(200));
  if (record.type === 'apollo') { const key = normName(record.name); return key ? (await selectAllPages(() => base().order('contact_id'))).filter(p => normName(p.company) === key) : []; }
  return [];
}

// The email rows behind a set of people (last TIMELINE_DAYS of events).
async function emailFor(supabase, businessId, contactIds, now) {
  if (!contactIds.length) return { messages: [], events: [] };
  const since = new Date(now.getTime() - TIMELINE_DAYS * 864e5).toISOString();
  const [messages, events] = await Promise.all([
    selectAllPages(() => supabase.from('sales_email_messages').select('apollo_message_id, contact_id, step, delivered_at, replied, replied_at, replied_seen_at, reply_class').eq('business_id', businessId).in('contact_id', contactIds).order('apollo_message_id')),
    selectAllPages(() => supabase.from('sales_email_activity').select('id, apollo_message_id, contact_id, step, event, occurred_at, user_agent, tracking_service').eq('business_id', businessId).in('contact_id', contactIds).in('event', ['open', 'click', 'reply']).gte('occurred_at', since).order('id')),
  ]);
  return { messages, events };
}

// lead-upload-v1 S5 - people filed from a lead list (sales_people) on an employer or target, deduped against the
// rows already there by name; the upload's source rides along as a tag and the list's "why" as the note.
async function uploadedPeople(supabase, businessId, col, id) {
  const rows = must(await supabase.from('sales_people').select('id, name, title, linkedin_url, note, source_kind, owner_user_id, archived_at').eq('business_id', businessId).eq(col, id).order('name').limit(100));
  return rows.map(r => ({ id: r.id, person_key: r.archived_at ? null : `person:${r.id}`, owner_user_id: r.owner_user_id || null, contact_id: null, name: cleanText(r.name, 120), title: r.title ? cleanText(r.title, 160) : null, linkedin_url: r.linkedin_url || null, source: 'upload', source_kind: r.source_kind || null, note: r.note ? cleanText(r.note, 500) : null, status: null, signal: null }));
}
function withUploaded(rows, uploaded) {
  const seen = new Set(rows.map(r => normName(r.name)));
  return [...rows, ...uploaded.filter(u => !seen.has(normName(u.name)))];
}

// person_key + owner_user_id (person-owner-v1): what the People card's Assign posts; a name typed in notes has neither.
const personOut = p => ({ id: `p:${p.contact_id}`, person_key: `prospect:${p.contact_id}`, owner_user_id: p.owner_user_id || null, contact_id: p.contact_id, name: cleanText(p.name, 120) || 'Unnamed', title: p.title ? cleanText(p.title, 160) : null, linkedin_url: p.linkedin_url || null, source: 'apollo', status: p.status || null, signal: null });
const peopleSort = (a, b) => (a.signal && b.signal ? byStrength(a.signal, b.signal) : a.signal ? -1 : b.signal ? 1 : a.name.localeCompare(b.name));

async function peopleFor(supabase, businessId, record, prospects, signals) {
  const withSignal = rows => rows.map(p => { const s = p.contact_id ? signals.get(p.contact_id)?.strongest : null; return { ...p, signal: s ? { kind: s.kind, count: s.count, step: s.step, at: s.at, text: signalText(s) } : null }; });
  if (record.type === 'partner') {
    const contacts = must(await supabase.from('partner_contacts').select('id, name, title, linkedin_url, source, apollo_contact_id, owner_user_id').eq('business_id', businessId).eq('goal_id', record.id).order('name').limit(50));
    const rows = contacts.map(c => ({ id: c.id, person_key: `contact:${c.id}`, owner_user_id: c.owner_user_id || null, contact_id: c.apollo_contact_id || null, name: cleanText(c.name, 120), title: c.title ? cleanText(c.title, 160) : null, linkedin_url: c.linkedin_url || null, source: c.source, status: null, signal: null }));
    const byName = new Map(rows.map(r => [normName(r.name), r]));
    for (const p of prospects.map(personOut)) {
      const hit = byName.get(normName(p.name));
      if (hit) { hit.contact_id = hit.contact_id || p.contact_id; hit.title = hit.title || p.title; hit.linkedin_url = hit.linkedin_url || p.linkedin_url; hit.status = p.status; }
      else { rows.push(p); byName.set(normName(p.name), p); }
    }
    return withSignal(rows).sort(peopleSort);
  }
  if (record.type === 'employer') {
    const rows = withSignal(prospects.map(personOut));
    if (record.champion) rows.push({ id: 'champion', contact_id: null, name: cleanText(record.champion, 200), title: 'Champion', linkedin_url: null, source: 'notes', status: null, signal: null });
    return withUploaded(rows, await uploadedPeople(supabase, businessId, 'opportunity_id', record.id)).sort(peopleSort);
  }
  if (record.type === 'target') {
    const rows = (record.research_notes || '').split('\n').filter(l => PEOPLE_LINE.test(l)).map((l, i) => ({ id: `t${i}`, contact_id: null, name: cleanText(l.replace(PEOPLE_LINE, ''), 200), title: null, linkedin_url: null, source: 'notes', status: null, signal: null }));
    return withUploaded(rows, await uploadedPeople(supabase, businessId, 'target_id', record.id));
  }
  if (record.type === 'apollo') return withSignal(prospects.map(personOut)).sort(peopleSort);
  return [];
}

// L3: the band's items, strongest first (reply > click > 2+ opens > visits).
// L6: the merged Signals & visits rows, newest first. dismissed = a Not now
// on the newest signal (sales_suggestions, kind interest_follow_up, dismissed)
// hides the band until a newer signal arrives.
async function interestFor(supabase, businessId, record, { people, signals, timelineSignals, visits, scoutSignals, now }) {
  const nameOf = new Map(people.filter(p => p.contact_id).map(p => [p.contact_id, p.name]));
  const since = new Date(now.getTime() - INTEREST_DAYS * 864e5).toISOString();
  const today = laDateString(now);
  const items = [];
  for (const [contactId, s] of signals) {
    if (!s.strongest || !nameOf.has(contactId)) continue;
    items.push({ ...s.strongest, person: { contact_id: contactId, name: nameOf.get(contactId) }, text: `${nameOf.get(contactId)} ${signalText(s.strongest)}` });
  }
  const latestVisit = visits.find(v => (v.last_visit || v.pulled_on) >= addDays(today, -VISIT_WEEK_DAYS));
  if (latestVisit) items.push({ kind: 'visit', count: latestVisit.visits_7d ?? null, step: null, at: latestVisit.last_visit || latestVisit.pulled_on, id: latestVisit.id, person: null, top_paths: latestVisit.top_paths, text: `${latestVisit.visits_7d ?? '?'} site visits this week${latestVisit.top_paths?.length ? ` · ${latestVisit.top_paths.slice(0, 3).join(', ')}` : ''}` });
  items.sort(byStrength);
  // "Newer signal" means any reply, click, second open or visit - not only each person's strongest.
  const dayEnd = at => (at && at.length === 10 ? `${at}T23:59:59Z` : at || '');
  const every = [...items.filter(i => i.kind === 'visit')];
  for (const [contactId, s] of signals) if (nameOf.has(contactId)) every.push(...s.replies, ...s.clicks, ...(s.opens.length >= 2 ? s.opens : []));
  const newest = every.filter(e => e.id).sort((a, b) => dayEnd(b.at).localeCompare(dayEnd(a.at)))[0] || null;
  let dismissed = false;
  if (newest?.id && REF_TYPE[record.type]) {
    const rows = must(await supabase.from('sales_suggestions').select('id, ref_id2, status').eq('business_id', businessId).eq('kind', 'interest_follow_up').eq('ref_type', REF_TYPE[record.type]).eq('ref_id', record.id).eq('status', 'dismissed').limit(200));
    dismissed = rows.some(r => r.ref_id2 === newest.id);
  }
  const timeline = [];
  for (const [contactId, s] of timelineSignals) {
    const person = nameOf.has(contactId) ? { contact_id: contactId, name: nameOf.get(contactId) } : null;
    if (!person) continue;
    for (const r of s.replies) timeline.push({ id: r.id, kind: 'replied', at: r.at, step: r.step, person, count: null, text: `${person.name} replied${r.step != null ? ` to Step ${r.step}` : ''}` });
    for (const c of s.clicks) timeline.push({ id: c.id, kind: 'clicked', at: c.at, step: c.step, person, count: null, text: `${person.name} clicked${c.step != null ? ` Step ${c.step}` : ''}` });
    const byMsg = new Map();
    for (const o of s.opens) { const g = byMsg.get(o.message_id) || { ...o, count: 0 }; g.count++; if (o.at > g.at) { g.at = o.at; g.id = o.id; } byMsg.set(o.message_id, g); }
    for (const o of byMsg.values()) timeline.push({ id: o.id, kind: 'opened', at: o.at, step: o.step, person, count: o.count, text: `${person.name} opened${o.step != null ? ` Step ${o.step}` : ''}${o.count > 1 ? ` ×${o.count}` : ''}` });
  }
  // A visit row says what THAT pull added (the 7-day figure is the Signals header's, once); a pull that added nothing is no row.
  for (const v of visits) {
    if (v.added && v.added.span !== 'week' && !v.added.views) continue;
    timeline.push({ id: v.id, kind: 'visited', at: v.last_visit || v.pulled_on, step: null, person: null, count: v.added?.views ?? null, text: `Visited${v.added?.views != null ? ` · ${pullPageViewsWord(v.added)}` : ''}${v.top_paths?.length ? ` · ${v.top_paths.slice(0, 3).join(', ')}` : ''}`, top_paths: v.top_paths });
  }
  for (const g of scoutSignals) timeline.push({ id: g.id, kind: 'signal', at: g.created_at, step: null, person: null, count: null, text: g.signal, status: g.status, source: g.source });
  timeline.sort((a, b) => dayEnd(b.at).localeCompare(dayEnd(a.at)));
  return { interest: { items, strongest: items[0] || null, newest_id: newest?.id || null, since, dismissed, show: items.length > 0 && !dismissed }, timeline: timeline.slice(0, 40) };
}

// FIX touch-truth T1: the old reader's name, now `last` of the one reader (touches.js). Kept for one release; the counter
// says whether anything still calls it.
export const lastTouchForCalls = { n: 0 };
export async function lastTouchFor(supabase, businessId, record) {
  lastTouchForCalls.n++;
  return (await touchesFor(supabase, businessId, record)).last;
}

// L1 / L6 Intel: the site the window links to and whether a person confirmed it.
async function siteFor(supabase, businessId, record, research) {
  if (record.type === 'partner') {
    const rows = must(await supabase.from('partner_domains').select('domain, is_primary').eq('business_id', businessId).eq('goal_id', record.id).eq('confirmed', true).limit(20));
    const primary = rows.find(r => r.is_primary) || rows[0];
    if (primary) return { domain: primary.domain, confirmed: true };
  }
  const done = research?.runs?.find(r => r.status === 'done' && r.result?.domain);
  if (done) return { domain: done.result.domain, confirmed: false };
  if (record.domain) return { domain: record.domain, confirmed: false };
  return null;
}

async function decisionsFor(supabase, businessId, record) {
  if (record.type !== 'partner') return [];
  const notes = must(await supabase.from('sales_partner_events').select('at, note, meta').eq('business_id', businessId).eq('goal_id', record.id).eq('event', 'note').order('at', { ascending: false }).limit(200));
  return notes.filter(e => e.meta?.kind === 'decision').slice(0, 10).map(e => ({ at: e.at, text: cleanText(e.note, 400) }));
}

// GET /goals/company?type=&id= -> { record (+ last_touch, site), interest, timeline, todos, waiting, visits, signals,
// recent, people, decision_makers, research, decisions, terms }
// company-progress-bar-v1 D1 - when the record reached each stage, oldest first: employer = the trigger's created /
// stage_change events, partner = its status-moving events (an undo moves it too). [] for other types.
async function stageHistory(supabase, businessId, type, id) {
  if (type === 'employer') {
    const rows = liveStageEvents(must(await supabase.from('sales_opportunity_events').select('event_type, from_stage, to_stage, changed_at').eq('business_id', businessId).eq('opportunity_id', id).in('event_type', ['created', 'stage_change']).order('changed_at', { ascending: true }).limit(200)));
    return rows.filter(r => r.to_stage).map(r => ({ stage: r.to_stage, at: r.changed_at }));
  }
  if (type === 'partner') {
    const rows = must(await supabase.from('sales_partner_events').select('to_status, at').eq('business_id', businessId).eq('goal_id', id).not('to_status', 'is', null).order('at', { ascending: true }).limit(200));
    return rows.map(r => ({ stage: r.to_status, at: r.at }));
  }
  return [];
}

export async function companyDetail(supabase, { businessId, type, id, now = new Date() }) {
  if (!PANEL_TYPES.includes(type)) return reply(400, { error: `type must be one of ${PANEL_TYPES.join('|')}` });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  try {
    const [names, record] = await Promise.all([memberNames(supabase, businessId), loadRecord(supabase, businessId, type, id)]);
    if (!record) return reply(404, { error: `${type} not found` });
    const key = type === 'visitor' ? id : normName(record.name);
    const prospects = await prospectsFor(supabase, businessId, record);
    const [todos, waiting, visits, signals, recent, research, decisions, overrides, email, touchRead, stages, calls] = await Promise.all([
      linkedWork(supabase, businessId, type, id, 'todo', names, laDateString(now)),
      linkedWork(supabase, businessId, type, id, 'waiting', names, laDateString(now)),
      visitsFor(supabase, businessId, type, id, key),
      supabase.from('sales_signals').select('id, source, kind, signal, why_now, status, signal_week, created_at').eq('business_id', businessId).eq('company_key', key).order('created_at', { ascending: false }).limit(10).then(must),
      recentFor(supabase, businessId, record),
      RECORD_TYPES.includes(type) ? Promise.all([listRuns(supabase, businessId, type, id), runsToday(supabase, businessId, type, id)]).then(([runs, today]) => ({ runs, today, cap: RERUN_CAP_PER_DAY })) : null,
      decisionsFor(supabase, businessId, record),
      loadOverrides(supabase, businessId),
      emailFor(supabase, businessId, prospects.map(p => p.contact_id), now),
      RECORD_TYPES.includes(type) ? touchesFor(supabase, businessId, { type, id }) : null,
      stageHistory(supabase, businessId, type, id),
      RECORD_TYPES.includes(type) ? recordCalls(supabase, businessId, type, id) : [],
    ]);
    const personSig = personSignals({ messages: email.messages, events: email.events, now: now.getTime() });
    const timelineSig = personSignals({ messages: email.messages, events: email.events, now: now.getTime(), days: TIMELINE_DAYS });
    // scout-v3 R6: a snoozed person is out of the window's People until the day; people_snoozed counts them.
    const awake = splitSnoozed(prospects, laDateString(now));
    const people = await peopleFor(supabase, businessId, record, awake.shown, personSig);
    const visitRows = pullPageViews(visits).slice(0, VISITS_SHOWN).map(p => visitOut(p.row, overrides.get(p.row.company_key), p));
    const scoutSignals = signals.map(s => ({ ...s, signal: cleanText(s.signal, 400), why_now: cleanText(s.why_now, 400) }));
    const { interest, timeline } = await interestFor(supabase, businessId, record, { people, signals: personSig, timelineSignals: timelineSig, visits: visitRows, scoutSignals, now });
    const site = await siteFor(supabase, businessId, record, research);
    const terms = (record.notes || '').split('\n').filter(l => TERMS_LINE.test(l)).map(l => cleanText(l, 400));
    const { notes, decision_makers, champion, ...head } = record;
    const touches = touchRead && { ...touchRead, last: touchRead.last && { ...touchRead.last, by: touchRead.last.by ? names.get(touchRead.last.by) || null : null } };
    const lastTouch = touches?.last || null;
    const ownerName = record.owner_user_id ? names.get(record.owner_user_id) || null : null;
    const out = {
      ...head, owner: ownerName, owner_name: ownerName,
      priority_set_by: record.priority_set_by ? names.get(record.priority_set_by) || null : null,
      ...(type === 'partner' || type === 'employer' ? { next_step: record.next_step ? cleanText(record.next_step, 400) : null } : {}),
      ...(type === 'target' ? { evidence: t(record.evidence), research_notes: t(record.research_notes, 4000), promoted_to: record.promoted_to ? { ...record.promoted_to, name: cleanText(record.promoted_to.name, 160) } : null } : {}),
      ...(type === 'employer' ? { notes: t(notes, 4000), last_touch_at: lastTouch?.at || null } : {}),
      last_touch: lastTouch, touches, site,
    };
    return reply(200, {
      record: out, interest, timeline, todos, waiting, visits: visitRows, signals: scoutSignals,
      recent, people, people_snoozed: awake.snoozed.length, decision_makers: type === 'employer' ? (decision_makers || '').split('\n').map(l => cleanText(l, 200)).filter(Boolean) : [],
      research, decisions, terms, stage_history: stages, calls,
      // company-workflow-v1 W1: the guided steps (one "next").
      steps: companySteps({ record: { ...record, last_touch: lastTouch }, research, site, ownerName, now: now.getTime() }),
    });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function companyDetailRoute(req, res) {
  send(res, await companyDetail(getSupabase(), { businessId: req.params.businessId, type: req.query.type, id: req.query.id }));
}

// A to-do on the record, open or already done (a "Contacted" touch).
async function targetRow(supabase, businessId, id) {
  const row = must(await supabase.from('sales_targets').select('*').eq('business_id', businessId).eq('id', id).maybeSingle());
  if (!row) throw err(404, 'target not found');
  return row;
}
// scout-v3.1 C4: dueDate (default today), no record (type null = an unlinked to-do) and a batch id for a card's rows.
export async function todoOn(supabase, { businessId, userId, type, id, text, today, done = false, now, origin = 'panel', personKey = null, dueDate = today, batchId = null }) {
  const week = laMonday(today);
  if (await weekIsFinal(supabase, businessId, week)) throw err(409, FINAL_ERROR);
  const r = await applyTodo(supabase, { businessId, actor: userId, origin, batchId, now: now || new Date(), create: {
    week_start: week, kind: 'todo', status: done ? 'done' : 'open', text, due_date: dueDate, ...(type ? { link_type: LINK_TYPE[type], link_id: id } : {}),
    owner_user_id: userId, created_by: userId, sort_order: 0, contacts: [], ...(personKey ? { person_key: personKey } : {}), ...(done ? { completed_at: now.toISOString() } : {}),
  } });
  // the event rides on the row (not a column): the caller hands its id to the screen for Undo
  return Object.assign(r.todo, { event_id: r.event.id });
}
const personName = v => { if (v == null || v === '') return { value: null }; if (typeof v !== 'string') return { error: 'person must be text' }; const s = v.trim().replace(/\s+/g, ' ').slice(0, 120); return hasPii(s) ? { error: "person can't hold an email address or phone number" } : { value: s || null }; };
async function prospectOrNull(supabase, businessId, contactId) {
  if (contactId == null) return null;
  if (typeof contactId !== 'string' || !contactId.trim()) throw err(400, 'contact_id must be text');
  const row = must(await supabase.from('sales_prospect_state').select('contact_id, name, status, snooze_until').eq('business_id', businessId).eq('contact_id', contactId).maybeSingle());
  if (!row) throw err(404, 'person not found');
  return row;
}

// POST /goals/company/:type/:id/book-meeting { person? } -> 201 { todo, next_step, before }.
// Partner: next_step text only - never next_meeting_at (that means a meeting
// IS booked). Employer: next_action + next_action_date = today. Plus ONE open
// to-do due today on the record. Undo = before + the to-do dropped.
export async function bookMeeting(supabase, { businessId, userId, type, id, body, now = new Date() }) {
  if (!RECORD_TYPES.includes(type)) return reply(400, { error: `type must be one of ${RECORD_TYPES.join('|')}` });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  const person = personName(body?.person);
  if (person.error) return reply(400, { error: person.error });
  try {
    const record = await loadRecord(supabase, businessId, type, id);
    if (!record) return reply(404, { error: `${type} not found` });
    const today = laDateString(now);
    const text = `Book meeting with ${person.value || record.name}`;
    let before = null;
    if (type === 'partner') {
      before = { next_step: record.next_step ?? null };
      must(await supabase.from('sales_goals').update({ next_step: text, updated_at: now.toISOString() }).eq('id', id).select('id'));
    } else if (type === 'employer') {
      before = { next_action: record.next_step ?? null, next_action_date: record.next_step_due ?? null };
      must(await supabase.from('sales_opportunities').update({ next_action: text, next_action_date: today, updated_at: now.toISOString() }).eq('id', id).select('id'));
    }
    const todo = await todoOn(supabase, { businessId, userId, type, id, text, today, now });
    return reply(201, { todo, next_step: text, before });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function bookMeetingRoute(req, res) {
  send(res, await bookMeeting(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, type: req.params.type, id: req.params.id, body: req.body }));
}

// POST /goals/company/:type/:id/contacted { contact_id?, person?, touch_type? } -> 200 { event?, todo?, person?, stage }.
// company-progress-bar-v1 D3: the record moves forward when it is behind
// "contacted", never back. Person: Huddle's status path (contacted). Partner: a
// touch with move_to 'auto' (not started / researching / drafted -> sent).
// Employer: target -> contacted (the DB trigger logs the stage_change). Target
// (Stage 2 ruling 1): added to the pipeline as an employer at Contacted -
// added = the new employer, undo = what contacted-undo needs. Each gets ONE
// done to-do on the record it ends on - what Last touch reads.
// stage = { before, after } for Undo.
export async function markContacted(supabase, { businessId, userId, byUser, type, id, body, now = new Date() }) {
  if (!RECORD_TYPES.includes(type)) return reply(400, { error: `type must be one of ${RECORD_TYPES.join('|')}` });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  const person = personName(body?.person);
  if (person.error) return reply(400, { error: person.error });
  const touchType = body?.touch_type ?? 'email';
  if (!TOUCH_TYPE_IDS.includes(touchType)) return reply(400, { error: `touch_type must be one of ${TOUCH_TYPE_IDS.join('|')}` });
  try {
    const record = await loadRecord(supabase, businessId, type, id);
    if (!record) return reply(404, { error: `${type} not found` });
    const prospect = await prospectOrNull(supabase, businessId, body?.contact_id);
    const today = laDateString(now);
    const who = person.value || (prospect?.name ? cleanText(prospect.name, 120) : null);
    const out = {};
    if (prospect) {
      must(await supabase.from('sales_prospect_state').update({ status: 'contacted', updated_by: byUser || userId, updated_at: now.toISOString() }).eq('business_id', businessId).eq('contact_id', prospect.contact_id).select('contact_id'));
      out.person = { contact_id: prospect.contact_id, before: { status: prospect.status } };
    }
    if (type === 'partner') {
      const { event } = await applyPartnerSignal(supabase, { businessId, goalId: id, signal: { type: 'touch', touch_type: touchType, date: today, move_to: 'auto', expect: record.stage, contacts: who ? [who] : [] }, byUser: userId, now });
      out.event = { id: event.id, touch_type: event.touch_type, at: event.at, to_status: event.to_status };
      out.stage = { before: record.stage, after: event.to_status || record.stage };
    } else if (type === 'target') {
      const c = await contactTarget(supabase, { businessId, userId, target: await targetRow(supabase, businessId, id), now });
      if (c.already) {
        out.already = c.already;
        out.stage = { before: record.stage, after: record.stage };
        out.todo = await todoOn(supabase, { businessId, userId, type, id, text: `Contacted ${who || record.name}`, today, done: true, now });
      } else {
        out.added = c.created;
        out.stage = c.stage;
        out.todo = await todoOn(supabase, { businessId, userId, type: 'employer', id: c.created.id, text: `Contacted ${who || record.name}`, today, done: true, now });
        out.undo = { ...c.undo, todo_id: out.todo.id };
      }
    } else {
      out.stage = { before: record.stage, after: record.stage };
      if (type === 'employer' && record.stage === 'target') {
        const moved = must(await supabase.from('sales_opportunities').update({ stage: 'contacted', updated_at: now.toISOString() }).eq('business_id', businessId).eq('id', id).eq('stage', 'target').select('id'));
        if (moved.length) out.stage.after = 'contacted';
      }
      out.todo = await todoOn(supabase, { businessId, userId, type, id, text: `Contacted ${who || record.name}`, today, done: true, now });
    }
    return reply(200, out);
  } catch (e) {
    if (e instanceof SignalError) return reply(e.status || 400, { error: e.message });
    return reply(e.status || 500, { error: e.message });
  }
}
export async function markContactedRoute(req, res) {
  send(res, await markContacted(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, byUser: req.auth.user.email, type: req.params.type, id: req.params.id, body: req.body }));
}

// Not now on a person: Huddle's not_now with a week's snooze (the server has no default).
// company-progress-bar-v1 D2 - the bar's one primary action: the next stage on
// the record's own path (partner WORKFLOW_STEPS, employer STAGE_ORDER), never a
// side lane. null = nothing ahead (last step, paused, lost / parked).
export function nextStage(type, stage) {
  if (type === 'partner') { const i = stepOf(stage); return i === null ? null : WORKFLOW_STEPS[i + 1]?.id || null; }
  if (type === 'employer') { const i = STAGE_ORDER.indexOf(stage); return i < 0 ? null : STAGE_ORDER[i + 1] || null; }
  return null;
}
const STALE = { error: 'This changed elsewhere - refresh', code: 'stale_stage' };

// POST /goals/company/:type/:id/advance { expect, to?, allow_backward? } -> 200 { before, after, event? }.
// expect = the stage the screen showed; anything else is 409 (stale screen).
// homelover-flow-v1 F7: to = an explicit stage (the reply / meeting rules and They replied… jump contacted -> meeting
// through this one guarded write); default = the next stage.
// facade-v1 P5: THE stage route - the Journey's next node and More › Jump to stage both write here. to = any stage of
// the record's own set (an employer's side lanes lost / nurture / on_hold too; a partner's statuses); a stage BEHIND
// the current one needs allow_backward: true (Jump's confirm, and the Undo of a move), otherwise 409 not_forward.
// Undo: partner = the partner undo of event.id; employer = this route back (expect = after, to = before,
// allow_backward).
export async function advanceStage(supabase, { businessId, userId, type, id, body, now = new Date() }) {
  if (type !== 'partner' && type !== 'employer') return reply(400, { error: 'only partners and employers have stages - add it to the pipeline first' });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  const expect = body?.expect;
  if (typeof expect !== 'string' || !expect) return reply(400, { error: 'expect (the stage on screen) is required' });
  const back = body?.allow_backward;
  if (back !== undefined && typeof back !== 'boolean') return reply(400, { error: 'allow_backward must be true or false' });
  if (body?.to != null && !(type === 'employer' ? STAGE_ENUM.includes(body.to) : PIPELINE_STATUSES.some(s => s.id === body.to))) return reply(400, { error: `to must be one of the ${type} stages` });
  try {
    const record = await loadRecord(supabase, businessId, type, id);
    if (!record) return reply(404, { error: `${type} not found` });
    if (record.stage !== expect) return reply(409, STALE);
    const to = body?.to ?? nextStage(type, record.stage);
    if (!to) return reply(409, { error: `${record.stage} has no next stage`, code: 'no_next_stage' });
    if (to === record.stage) return reply(409, { error: `${to} is not ahead of ${record.stage}`, code: 'not_forward' });
    if (type === 'partner') {
      const { event } = await applyPartnerSignal(supabase, { businessId, goalId: id, signal: { type: 'status', to, expect, ...(back ? { allow_backward: true } : {}) }, byUser: userId, now });
      return reply(200, { before: expect, after: to, event: { id: event.id } });
    }
    if (compareStages(record.stage, to) === 'back' && !back) return reply(409, { error: `${to} is not ahead of ${record.stage}`, code: 'not_forward' });
    const moved = must(await supabase.from('sales_opportunities').update({ stage: to, updated_at: now.toISOString() }).eq('business_id', businessId).eq('id', id).eq('stage', expect).select('id'));
    if (!moved.length) return reply(409, STALE);
    return reply(200, { before: expect, after: to });
  } catch (e) {
    if (e instanceof SignalError) return reply(e.status || 400, e.status === 409 ? (/is behind/.test(e.message) ? { error: e.message, code: 'not_forward' } : STALE) : { error: e.message });
    return reply(e.status || 500, { error: e.message });
  }
}
export async function advanceStageRoute(req, res) {
  send(res, await advanceStage(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, type: req.params.type, id: req.params.id, body: req.body }));
}

export const notNowPatch = today => ({ status: 'not_now', snooze_until: addDays(today, NOT_NOW_DAYS) });

// POST /goals/company/:type/:id/not-now { contact_id? } -> 200 { person } or { dismissed: { signal_id, until } }.
// Without a person the band itself is parked: a dismissed interest_follow_up
// row keyed on the newest signal (sales_suggestions - no new store), so it
// stays hidden until a newer signal arrives. Partner / employer / target only.
export async function notNow(supabase, { businessId, userId, byUser, type, id, body, now = new Date() }) {
  if (!PANEL_TYPES.includes(type)) return reply(400, { error: `type must be one of ${PANEL_TYPES.join('|')}` });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  try {
    const record = await loadRecord(supabase, businessId, type, id);
    if (!record) return reply(404, { error: `${type} not found` });
    const today = laDateString(now);
    const prospect = await prospectOrNull(supabase, businessId, body?.contact_id);
    if (prospect) {
      const patch = notNowPatch(today);
      must(await supabase.from('sales_prospect_state').update({ ...patch, updated_by: byUser || userId, updated_at: now.toISOString() }).eq('business_id', businessId).eq('contact_id', prospect.contact_id).select('contact_id'));
      return reply(200, { person: { contact_id: prospect.contact_id, ...patch, before: { status: prospect.status, snooze_until: prospect.snooze_until } } });
    }
    if (!REF_TYPE[type]) return reply(400, { error: 'Not now needs a person for this row - add it to the pipeline first' });
    const detail = await companyDetail(supabase, { businessId, type, id, now });
    if (detail.status !== 200) return detail;
    const newest = detail.body.interest.newest_id;
    if (!newest) return reply(400, { error: 'no interest to park' });
    const until = new Date(now.getTime() + DISMISS_DAYS * 864e5).toISOString();
    const row = { status: 'dismissed', dismissed_until: until, decided_at: now.toISOString(), decided_by: userId };
    const open = must(await supabase.from('sales_suggestions').select('id').eq('business_id', businessId).eq('kind', 'interest_follow_up').eq('ref_type', REF_TYPE[type]).eq('ref_id', id).eq('ref_id2', newest).eq('status', 'proposed').limit(1));
    if (open.length) must(await supabase.from('sales_suggestions').update(row).eq('id', open[0].id).select('id'));
    else must(await supabase.from('sales_suggestions').insert({ business_id: businessId, kind: 'interest_follow_up', ref_type: REF_TYPE[type], ref_id: id, ref_id2: newest, text: `Not now: ${cleanText(detail.body.interest.strongest.text, 300)}`, reason: null, ...row }).select('id'));
    return reply(200, { dismissed: { signal_id: newest, until } });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function notNowRoute(req, res) {
  send(res, await notNow(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, byUser: req.auth.user.email, type: req.params.type, id: req.params.id, body: req.body }));
}

// POST /goals/company/add-to-pipeline { type: visitor|apollo, id, to: target|partner|employer, kind? }
// -> 201 { created: { type, id, name } } or 200 { already: { type, id, name } }.
// A visitor's web_visits rows are matched to the new record at once, so the
// board shows one row (the record, with its Visited cell) from the next load.
const RANK = { partner: 0, opportunity: 1, target: 2 };

// A company -> a new target / partner / employer, unless it's already one
// (exact name or confirmed domain; live before archived, partner > employer
// > target). -> { already: { type, id, name } } | { created: { type, id, name } };
// a create that loses a race throws 409. A new partner gets the evidence as
// a note event (never a stage); also used by seif-campaign Promote. source
// (lead-source-v1) lands on a new record with its create event; an existing
// one keeps its own (first touch).
// dupeCtx: a caller filing many companies in one pass (visitorRoutes.fileVisitedPeople) hands in the context it already
// loaded and keeps current, instead of a full reload per insert.
export async function insertCompanyRecord(supabase, { businessId, userId, name, domain = null, to, kind = null, channel, evidence, apolloAccountId = null, noteMeta = {}, source = null, owner = null, employees = null, employeesSource = 'manual', dupeCtx = null, now = new Date() , relink = true}) {
  const src = source ? sourceColumns(source, { now }) : {};
  // company-workflow-v1 W3/W4: owner = { user_id, name } (a partner's goes through Assign); employees = a typed count
  // ('manual') or, from the visitor paths, Apollo's headcount ('apollo' - never written over a manual value later).
  const emp = employees != null ? { employees, employees_source: employeesSource, employees_at: now.toISOString() } : {};
  const created = async (type, id) => {
    if (source) await logSource(supabase, { businessId, type, id, to: src, reason: 'create', byUser: userId, at: now });
    // FIX headcount-auto-v1 REV2 H5 (2): first sight - the free headcount paths in the background, never a lookup inside a create.
    const { scheduleFirstSight } = await import('./headcountRun.js');
    scheduleFirstSight(supabase, { businessId, type, id });
    // visitor-people-follow-record-v1 V5: parked visitors of this company join the new record (skip-listed ones wait).
    const people_moved = relink ? await relinkParked(supabase, { businessId, userId, type, id, name, now }) : 0;
    // homelover-flow-v1 ruling F-d: visit rows that matched nothing at pull time follow the new record (name or domain).
    const visits_matched = await rematchVisits(supabase, { businessId, type, id, name, domain });
    return { created: { type, id, name }, people_moved, visits_matched };
  };
  const hit = findDupes({ name, domain }, dupeCtx || await loadDupeContext(supabase, businessId)).exact.filter(h => h.type in RANK).sort((a, b) => a.archived - b.archived || RANK[a.type] - RANK[b.type])[0];
  if (hit) return { already: { type: hit.type === 'opportunity' ? 'employer' : hit.type, id: hit.id, name: hit.name } };
  if (to === 'target') {
    const r = await supabase.from('sales_targets').insert({ business_id: businessId, name, kind: kind || 'employer', status: 'researching', channel, evidence: cleanText(evidence, 400), created_by: userId, ...src, ...emp, ...(owner ? { owner_user_id: owner.user_id } : {}) }).select('id, name').single();
    if (r.error?.code === '23505') throw err(409, `${name} is already a target - reload`);
    return created('target', must(r).id);
  }
  if (to === 'partner') {
    const r = await supabase.from('sales_goals').insert({ business_id: businessId, goal_type: 'partnership', name, pipeline_status: 'not_started', channel, ...src, ...emp }).select('id, name').single();
    if (r.error?.code === '23505') throw err(409, `${name} is already a partner - reload`);
    const goal = must(r);
    await applyPartnerSignal(supabase, { businessId, goalId: goal.id, signal: { type: 'note', note: cleanText(evidence, NOTE_MAX) }, byUser: userId, now, meta: noteMeta });
    if (owner) await applyPartnerSignal(supabase, { businessId, goalId: goal.id, signal: { type: 'assign', owner_user_id: owner.user_id }, byUser: userId, now });
    return created('partner', goal.id);
  }
  const found = await findOpportunity(supabase, businessId, { name, apolloAccountId });
  if (found) return { already: { type: 'employer', id: found.id, name: found.organization } };
  const r = await supabase.from('sales_opportunities').insert({ business_id: businessId, organization: name, org_type: 'employer', stage: 'target', source: 'manual', channel, notes: `(${slash(laDateString(now))}) ${cleanText(evidence, 400)}`, ...(apolloAccountId ? { apollo_account_id: apolloAccountId } : {}), ...src, ...emp, ...(owner ? employerOwner(owner) : {}) }).select('id, organization').single();
  if (r.error?.code === '23505') throw err(409, `${name} is already in the pipeline - reload`);
  return created('employer', must(r).id);
}

// FIX pipeline-quick-fixes-v1 A - POST /goals/targets { name, kind: employer | partner, domain? } (Member): a target by
// name from "+ Add ▾ › Target", channel manual. -> 201 { created } | 200 { already } (an exact live match, never a second row).
export async function createTarget(supabase, { businessId, userId, body, now = new Date() }) {
  const raw = String(body?.name || ''), rawDomain = body?.domain ? String(body.domain) : '';
  if (hasPii(raw) || hasPii(rawDomain)) return reply(400, { error: "a company name can't hold an email address or phone number" });
  const name = cleanText(raw, 160).trim().replace(/\s+/g, ' ');
  const kind = body?.kind || 'employer';
  const domain = rawDomain ? cleanText(rawDomain, 120).trim() : null;
  if (!name) return reply(400, { error: 'name is required' });
  if (!['employer', 'partner'].includes(kind)) return reply(400, { error: 'kind must be employer or partner' });
  try {
    const r = await insertCompanyRecord(supabase, { businessId, userId, name, domain, to: 'target', kind, channel: 'manual', evidence: `Added from Pipeline ${laDateString(now)}`, now });
    return r.already ? reply(200, r) : reply(201, r);
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function createTargetRoute(req, res) {
  send(res, await createTarget(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body }));
}

export async function addToPipeline(supabase, { businessId, userId, body, now = new Date() }) {
  const { type, id, to = 'target', kind = null, owner_user_id: pickedOwner = null } = body || {};
  if (!ADD_FROM.includes(type)) return reply(400, { error: `type must be one of ${ADD_FROM.join('|')}` });
  if (!ADD_TO.includes(to)) return reply(400, { error: `to must be one of ${ADD_TO.join('|')}` });
  if (kind !== null && !['partner', 'employer'].includes(kind)) return reply(400, { error: 'kind must be partner, employer or null' });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  try {
    const who = await ownerOrCaller(supabase, businessId, pickedOwner, userId);
    if (who.error) return reply(400, { error: who.error });
    const src = await loadRecord(supabase, businessId, type, id);
    if (!src) return reply(404, { error: `${type} not found` });
    const name = cleanText(src.name, 160);
    if (!name) return reply(400, { error: 'the company has no usable name' });
    const today = laDateString(now);
    const visit = type === 'visitor' ? (await visitsFor(supabase, businessId, type, id, id))[0] : null;
    const evidence = type === 'visitor'
      ? `Visited the website: ${visit?.visits_7d != null ? pageViews7d(visit.visits_7d) : 'page views unknown'}, last ${visit?.last_visit || visit?.pulled_on || today}${visit?.top_paths?.length ? ` · ${(Array.isArray(visit.top_paths) ? visit.top_paths : []).slice(0, 3).map(p => (typeof p === 'string' ? p : p?.path || '')).filter(Boolean).join(', ')}` : ''}`
      : `Sequenced in Apollo since ${String(src.first_sequenced_at || '').slice(0, 10)}`;
    const channel = type === 'visitor' ? 'website_visit' : 'apollo_outbound';
    const out = await insertCompanyRecord(supabase, {
      businessId, userId, name, domain: src.domain, to, kind, channel, evidence, now,
      apolloAccountId: type === 'apollo' ? id : null, noteMeta: type === 'visitor' ? { from_visit_key: id } : { from_apollo_account: true },
      // A website visitor found us; an Apollo-only company is our own outbound.
      source: { source_kind: type === 'visitor' ? 'website' : 'homelover_outreach' },
      owner: who.person, employees: type === 'apollo' ? src.employees ?? null : null,
    });
    if (out.already) return reply(200, { already: out.already });
    const { created } = out;
    if (type === 'visitor') {
      must(await supabase.from('web_visits').update({ matched_type: VISIT_TYPE[created.type], matched_id: created.id }).eq('business_id', businessId).eq('company_key', id).is('matched_id', null));
    }
    return reply(201, { created });
  } catch (e) {
    if (!(e instanceof SignalError) && (!e.status || e.status >= 500)) console.error('[company/add-to-pipeline]', e.message);
    return reply(e.status || 500, { error: e.message });
  }
}
export async function addToPipelineRoute(req, res) {
  send(res, await addToPipeline(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body }));
}

// Appends one dated line to a text column, refusing if someone else changed
// it in between (same guard as Signals accept on an employer's notes).
async function appendGuarded(supabase, businessId, table, id, column, line, now) {
  const row = must(await supabase.from(table).select(`id, ${column}`).eq('business_id', businessId).eq('id', id).maybeSingle());
  if (!row) throw err(404, 'not found');
  const q = supabase.from(table).update({ [column]: appendLine(row[column], line), updated_at: now.toISOString() }).eq('id', id);
  const rows = must(await (row[column] == null ? q.is(column, null) : q.eq(column, row[column])).select('id'));
  if (!rows.length) throw err(409, 'changed since - reload and try again');
}

// POST /goals/company/:type/:id/note { note } (partner | employer | target)
export async function addNote(supabase, { businessId, userId, type, id, body, now = new Date() }) {
  if (!RECORD_TYPES.includes(type)) return reply(400, { error: `type must be one of ${RECORD_TYPES.join('|')}` });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  const note = typeof body?.note === 'string' ? body.note.trim() : '';
  if (!note) return reply(400, { error: 'note must be non-empty text' });
  if (note.length > NOTE_MAX) return reply(400, { error: `note must be at most ${NOTE_MAX} characters` });
  try {
    if (type === 'partner') {
      const { event } = await applyPartnerSignal(supabase, { businessId, goalId: id, signal: { type: 'note', note }, byUser: userId, now });
      return reply(201, { event_id: event.id });
    }
    const line = `(${slash(laDateString(now))}) ${cleanText(note, NOTE_MAX)}`;
    await appendGuarded(supabase, businessId, type === 'employer' ? 'sales_opportunities' : 'sales_targets', id, type === 'employer' ? 'notes' : 'research_notes', line, now);
    return reply(201, { line });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function addNoteRoute(req, res) {
  send(res, await addNote(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, type: req.params.type, id: req.params.id, body: req.body }));
}

// POST /goals/company/:type/:id/contact { name, title?, linkedin_url? } - L1:
// never an email or a phone; any other field, or one hiding in the text, is 400.
export async function addContact(supabase, { businessId, userId, type, id, body, now = new Date() }) {
  if (!RECORD_TYPES.includes(type)) return reply(400, { error: `type must be one of ${RECORD_TYPES.join('|')}` });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  const extra = Object.keys(body || {}).find(k => !['name', 'title', 'linkedin_url'].includes(k));
  if (extra) return reply(400, { error: 'Add contact takes name, title and LinkedIn URL only' });
  const text = (v, max, label) => {
    if (v == null || v === '') return { value: null };
    if (typeof v !== 'string') return { error: `${label} must be text` };
    const s = v.trim().replace(/\s+/g, ' ');
    if (s.length > max) return { error: `${label} must be at most ${max} characters` };
    if (hasPii(s)) return { error: `${label} can't hold an email address or phone number` };
    return { value: s || null };
  };
  const name = text(body?.name, 120, 'name'), title = text(body?.title, 160, 'title'), linkedin = text(body?.linkedin_url, 500, 'linkedin_url');
  const bad = [name, title, linkedin].find(x => x.error);
  if (bad) return reply(400, { error: bad.error });
  if (!name.value) return reply(400, { error: 'name is required' });
  const linkedinUrl = linkedin.value ? normalizeLinkedinUrl(linkedin.value) : null;
  if (linkedin.value && !linkedinUrl) return reply(400, { error: LINKEDIN_ERROR });
  const person = { name: name.value, title: title.value, linkedin_url: linkedinUrl };
  try {
    if (type === 'partner') {
      const exists = must(await supabase.from('sales_goals').select('id').eq('business_id', businessId).eq('id', id).eq('goal_type', 'partnership').maybeSingle());
      if (!exists) return reply(404, { error: 'partner not found' });
      const row = must(await supabase.from('partner_contacts').insert({ business_id: businessId, goal_id: id, ...person, source: 'manual', created_by: userId }).select('id, name, title, linkedin_url, source').single());
      return reply(201, { person: row });
    }
    const line = [person.name, person.title, person.linkedin_url].filter(Boolean).join(' · ');
    const stored = type === 'employer' ? line : `People: ${line}`;
    await appendGuarded(supabase, businessId, type === 'employer' ? 'sales_opportunities' : 'sales_targets', id, type === 'employer' ? 'decision_makers' : 'research_notes', stored, now);
    return reply(201, { person: { id: null, ...person, source: 'notes' }, line: stored });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function addContactRoute(req, res) {
  send(res, await addContact(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, type: req.params.type, id: req.params.id, body: req.body }));
}

// POST /goals/company/:type/:id/unappend { kind: 'note' | 'contact', line } (employer | target) - facade-v1 A21: the
// Undo of Save note / Save contact on a record whose notes are text. It takes back exactly the line the save
// appended (the reply's `line`), and only while it is still the LAST line of its column; anything else is 409 and
// nothing is written. A partner's note is an event (the partner undo) and its contact a row (DELETE …/people/:id).
export async function unappend(supabase, { businessId, type, id, body, now = new Date() }) {
  if (type !== 'employer' && type !== 'target') return reply(400, { error: 'type must be one of employer|target' });
  if (!validId(type, id)) return reply(400, { error: 'id is required' });
  if (!['note', 'contact'].includes(body?.kind)) return reply(400, { error: 'kind must be one of note|contact' });
  const line = typeof body?.line === 'string' ? body.line : '';
  if (!line) return reply(400, { error: 'line is required' });
  const table = type === 'employer' ? 'sales_opportunities' : 'sales_targets';
  const column = type === 'target' ? 'research_notes' : body.kind === 'note' ? 'notes' : 'decision_makers';
  try {
    const row = must(await supabase.from(table).select(`id, ${column}`).eq('business_id', businessId).eq('id', id).maybeSingle());
    if (!row) return reply(404, { error: `${type} not found` });
    const lines = String(row[column] ?? '').split('\n');
    if (row[column] == null || lines[lines.length - 1] !== line) return reply(409, { error: 'changed since - undo skipped', code: 'changed' });
    const next = lines.slice(0, -1).join('\n') || null;
    const rows = must(await supabase.from(table).update({ [column]: next, updated_at: now.toISOString() }).eq('id', id).eq(column, row[column]).select('id'));
    if (!rows.length) return reply(409, { error: 'changed since - undo skipped', code: 'changed' });
    return reply(200, { removed: line });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function unappendRoute(req, res) {
  send(res, await unappend(getSupabase(), { businessId: req.params.businessId, type: req.params.type, id: req.params.id, body: req.body }));
}

// PATCH /goals/company/target/:id { owner_team?, status?, allow_backward? } -
// a target's ownership and its one forward step (proposed -> researching);
// back to proposed only with allow_backward (Undo / Jump with confirm).
export async function updateTarget(supabase, { businessId, id, body, now = new Date() }) {
  if (!validId('target', id)) return reply(400, { error: 'id is required' });
  const { owner_team: team, status, allow_backward: allowBackward, ...rest } = body || {};
  const unknown = Object.keys(rest)[0];
  if (unknown) return reply(400, { error: `unknown field: ${unknown}` });
  if (team !== undefined && team !== null && !OWNER_TEAMS.includes(team)) return reply(400, { error: `owner_team must be one of ${OWNER_TEAMS.join('|')} or null` });
  if (status !== undefined && !TARGET_STATUSES.includes(status)) return reply(400, { error: `status must be one of ${TARGET_STATUSES.join('|')}` });
  if (allowBackward !== undefined && typeof allowBackward !== 'boolean') return reply(400, { error: 'allow_backward must be true or false' });
  try {
    const target = must(await supabase.from('sales_targets').select('id, name, status, owner_team').eq('business_id', businessId).eq('id', id).maybeSingle());
    if (!target) return reply(404, { error: 'target not found' });
    const patch = { updated_at: now.toISOString() };
    if (team !== undefined) patch.owner_team = team;
    if (status !== undefined && status !== target.status) {
      if (!TARGET_STATUSES.includes(target.status)) return reply(409, { error: `${target.name} was already ${target.status}` });
      if (status === 'proposed' && !allowBackward) return reply(409, { error: `proposed is behind ${target.status} - use Jump to stage and confirm`, code: 'backward_stage' });
      patch.status = status;
    }
    const rows = must(await supabase.from('sales_targets').update(patch).eq('id', id).eq('status', target.status).select('id, name, status, owner_team, co_owner_name, channel'));
    if (!rows.length) return reply(409, { error: `${target.name} changed since - reload` });
    return reply(200, { target: rows[0] });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function updateTargetRoute(req, res) {
  send(res, await updateTarget(getSupabase(), { businessId: req.params.businessId, id: req.params.id, body: req.body }));
}
