import { selectAllPages } from '../lib/selectAllPages.js';
import { companyJoin } from './funnelMath.js';
import { isAutomated } from './heatScore.js';
import { SCANNER_CLICK_WITHIN_SECONDS } from './nextBestAction.js';
import { replyAt } from './replyTime.js';
import { normName } from './normName.js';
import { compareStages } from './pipelineStages.js';

// FIX touch-truth T1 - the ONE touch reader. touchesFor(sb, businessId, record | records[]) ->
//   { count, last: { at, kind, by, what } | null, kinds: { <kind>: n }, last_signal: { at, kind } | null }
// (an array in -> an array out, same order). record = { type: partner | employer | target, id }, or { name } for a
// company with no record (its Apollo emails only, by the join's name rule).
// A LinkedIn message pasted in (linkedinLog.js) is ours when we sent it, a reply of theirs when they did.
// OURS (count, last): every Apollo email (sales_email_delivered through funnelMath's K3 join, plus the engaged-only
// sales_email_messages rows that predate that table), Outlook mail we sent to an employer's / target's domain (a
// partner's Outlook mail already lands as its touch events), a partner's touch / note events,
// done to-dos, call notes tied to the record (a to-do made from the call, or the target the call created),
// people marked contacted / booked.
// THEIRS (kinds.open / click / reply, last_signal): human opens and clicks, replies, site visits. Never summed with ours.
// `by` is a member's user id (callers turn it into a first name); `what` is a source word, never free text - a to-do's
// text can name a person. No address leaves this file: a sending mailbox is read only to find its owner's user id.
export const OUR_KINDS = ['email', 'call', 'meeting', 'linkedin', 'note', 'todo', 'contacted'];
export const THEIR_KINDS = ['open', 'click', 'reply'];
// The kinds that reach the other side (audience-funnel-v1 Q2): a done to-do or a note is not a touch to them.
export const OUTREACH_KINDS = ['email', 'call', 'meeting', 'linkedin'];
export const MEETING_SOURCES = ['calendar', 'logged', 'stage'];
export const MEETING_SOURCE_WORD = { calendar: 'calendar meeting', logged: 'logged meeting', stage: 'stage at meeting or later' };
export const RECORD_TYPES = ['partner', 'employer', 'target'];
const REACHED = ['contacted', 'booked'];
// The words every reader prints for a kind (the email, the window, the scores' channel, Scout).
export const TOUCH_KIND_WORD = { email: 'email', call: 'call', meeting: 'meeting', linkedin: 'LinkedIn', note: 'note', todo: 'to-do', contacted: 'marked contacted' };
export const TOUCHES_LEGEND = "Touches count our emails (Apollo), LinkedIn messages pasted in, calls, notes and to-dos; a stage or status move is not a touch; opens and visits are theirs.";
const PARTNER_KIND = { email: 'email', call: 'call', meeting: 'meeting', linkedin: 'linkedin', event: 'note', other: 'note' };
// A person marked contacted in the same request as a to-do is that to-do, not a second touch.
const SAME_ACT_MS = 10e3;
const CHUNK = 100;
export const keyOfRecord = r => (RECORD_TYPES.includes(r?.type) && r.id ? `${r.type}:${r.id}` : r?.name ? `name:${normName(r.name)}` : null);
const noon = date => `${String(date).slice(0, 10)}T20:00:00.000Z`;

const all = (sb, b, table, cols, build = q => q, order = 'id') => selectAllPages(() => build(sb.from(table).select(cols).eq('business_id', b)).order(order));
async function byIn(sb, b, table, cols, col, ids, order = 'id', build = q => q) {
  const list = [...new Set(ids.filter(Boolean))], out = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(...await all(sb, b, table, cols, q => build(q).in(col, list.slice(i, i + CHUNK)), order));
  return out;
}
const DELIVERED = 'apollo_message_id, contact_id, account_id, mailbox, delivered_at, delivered_day, sequence_id, step';
const MESSAGES = 'apollo_message_id, contact_id, delivered_at, replied, reply_class, replied_at, replied_seen_at, sequence_id, step';
const ACTIVITY = 'id, apollo_message_id, contact_id, event, occurred_at, user_agent, tracking_service';
const TODOS = 'id, status, link_type, link_id, completed_at, owner_user_id, source_note_id';
const OUTLOOK = 'graph_id, internet_message_id, user_id, occurred_at, external_domains';
const VISITS = 'id, matched_type, matched_id, last_visit, pulled_on';
// FIX linkedin-log-v1: a pasted LinkedIn message is a person event (kind 'touch', after.record = the company's key);
// the workspace's rows are read whole in both shapes of the read - there are few, and the index keeps a record's own.
const linkedinRows = (sb, b) => Promise.all([
  all(sb, b, 'sales_person_events', 'id, person_key, at, after, actor_user_id, undone_at', q => q.eq('kind', 'touch')),
  all(sb, b, 'sales_linkedin_replies', 'id, person_key, company_key, replied_at, class'),
]).then(([personTouches, linkedinReplies]) => ({ personTouches, linkedinReplies }));

// The read set. only = one record: the six small join tables whole (the K3 join needs every record to resolve a
// message the same way the funnel does), the message-level tables narrowed to that record. No only = the workspace.
export async function loadTouchRows(sb, b, only = null) {
  const [opportunities, targets, partners, prospects, partnerContacts, sequenced, mailboxes] = await Promise.all([
    all(sb, b, 'sales_opportunities', 'id, organization, apollo_account_id, domain'),
    all(sb, b, 'sales_targets', 'id, name, apollo_account_id, employer_id, domain, source_note_id'),
    all(sb, b, 'sales_goals', 'id, name, last_touch_at', q => q.eq('goal_type', 'partnership')),
    all(sb, b, 'sales_prospect_state', 'contact_id, company, opportunity_id, goal_id, status, updated_at', q => q, 'contact_id'),
    all(sb, b, 'partner_contacts', 'id, apollo_contact_id, goal_id'),
    all(sb, b, 'sales_sequenced_accounts', 'account_id, name, employees', q => q, 'account_id'),
    sb.from('sales_mailbox_owners').select('mailbox_email, user_id').eq('business_id', b).then(r => r.data || []),
  ]);
  const join = { opportunities, targets, partners, prospects, partnerContacts, sequenced, mailboxes, ...await linkedinRows(sb, b) };
  const notesFor = async (todos, targetRows) => {
    const ids = [...todos.map(t => t.source_note_id), ...targetRows.map(t => t.source_note_id)];
    return byIn(sb, b, 'sales_call_notes', 'id, call_date, created_by', 'id', ids);
  };
  if (!only) {
    const [delivered, messages, events, todos, partnerEvents, outlook, visits] = await Promise.all([
      all(sb, b, 'sales_email_delivered', DELIVERED, q => q, 'apollo_message_id'),
      all(sb, b, 'sales_email_messages', MESSAGES, q => q, 'apollo_message_id'),
      all(sb, b, 'sales_email_activity', ACTIVITY),
      all(sb, b, 'sales_week_goals', TODOS, q => q.eq('kind', 'todo').in('link_type', RECORD_TYPES)),
      all(sb, b, 'sales_partner_events', 'id, goal_id, event, at, touch_type, by_user, meta', q => q.in('event', ['touch', 'note', 'status'])),
      all(sb, b, 'microsoft_messages', OUTLOOK, q => q.eq('direction', 'sent')),
      all(sb, b, 'web_visits', VISITS, q => q.not('matched_id', 'is', null)),
    ]);
    return { ...join, delivered, messages, events, todos, partnerEvents, outlook, visits, notes: await notesFor(todos, targets) };
  }
  const { type = null, id = null } = only;
  const rec = (type === 'employer' ? opportunities : type === 'target' ? targets : partners).find(r => String(r.id) === String(id)) || null;
  const nameKey = normName(rec?.organization || rec?.name || (type ? '' : only.name) || '');
  const sameName = n => !!nameKey && normName(n || '') === nameKey;
  const accounts = [rec?.apollo_account_id, ...(type === 'employer' ? targets.filter(t => t.employer_id === id).map(t => t.apollo_account_id) : []), ...sequenced.filter(a => sameName(a.name)).map(a => a.account_id)];
  const contacts = [
    ...prospects.filter(p => (type === 'employer' && p.opportunity_id === id) || (type === 'partner' && p.goal_id === id) || sameName(p.company)).map(p => p.contact_id),
    ...(type === 'partner' ? partnerContacts.filter(c => c.goal_id === id).map(c => c.apollo_contact_id) : []),
  ];
  const [byAccount, byContact] = await Promise.all([
    byIn(sb, b, 'sales_email_delivered', DELIVERED, 'account_id', accounts, 'apollo_message_id'),
    byIn(sb, b, 'sales_email_delivered', DELIVERED, 'contact_id', contacts, 'apollo_message_id'),
  ]);
  const delivered = [...new Map([...byAccount, ...byContact].map(d => [d.apollo_message_id, d])).values()];
  const people = [...contacts, ...delivered.map(d => d.contact_id)];
  const domain = type === 'partner' ? null : String(rec?.domain || '').trim().toLowerCase() || null;
  const [messages, events, todos, partnerEvents, outlook, visits] = await Promise.all([
    byIn(sb, b, 'sales_email_messages', MESSAGES, 'contact_id', people, 'apollo_message_id'),
    byIn(sb, b, 'sales_email_activity', ACTIVITY, 'contact_id', people),
    type ? all(sb, b, 'sales_week_goals', TODOS, q => q.eq('kind', 'todo').eq('link_type', type).eq('link_id', String(id))) : [],
    type === 'partner' ? all(sb, b, 'sales_partner_events', 'id, goal_id, event, at, touch_type, by_user, meta', q => q.eq('goal_id', id).in('event', ['touch', 'note', 'status'])) : [],
    domain ? all(sb, b, 'microsoft_messages', OUTLOOK, q => q.eq('direction', 'sent').contains('external_domains', [domain])) : [],
    type ? all(sb, b, 'web_visits', VISITS, q => q.eq('matched_type', type).eq('matched_id', id)) : [],
  ]);
  return { ...join, delivered, messages, events, todos, partnerEvents, outlook, visits, notes: await notesFor(todos, type === 'target' && rec ? [rec] : []) };
}

// Pure: the read set -> key 'type:id' -> { ours: [{ at, kind, by, what }], theirs: [{ at, kind }] }.
export function touchIndex(rows) {
  const { opportunities = [], targets = [], partners = [], delivered = [], messages = [], events = [], prospects = [], todos = [], partnerEvents = [], outlook = [], visits = [], notes = [], mailboxes = [], personTouches = [] } = rows;
  const { companyOf, keyOf } = companyJoin(rows);
  const by = new Map();
  const slot = key => { if (!by.has(key)) by.set(key, { ours: [], theirs: [] }); return by.get(key); };
  const ours = (key, at, kind, who = null, what = null) => { if (key && at) slot(key).ours.push({ at, kind, by: who || null, what }); };
  const theirs = (key, at, kind) => { if (key && at) slot(key).theirs.push({ at, kind }); };
  // A message to a company with no record is kept under its name, so a "Not in Prospector" row still says it was emailed.
  const recordKey = row => { const c = companyOf(row); return c ? keyOf(c) : null; };

  const senderOf = new Map(mailboxes.map(m => [String(m.mailbox_email || '').toLowerCase(), m.user_id]));
  const sent = new Map();
  for (const d of delivered) sent.set(d.apollo_message_id, { key: recordKey(d), at: d.delivered_at, by: senderOf.get(d.mailbox) || null });
  for (const m of messages) if (m.delivered_at && !sent.has(m.apollo_message_id)) sent.set(m.apollo_message_id, { key: recordKey({ account_id: null, contact_id: m.contact_id }), at: m.delivered_at, by: null });
  const apolloKeys = new Set();
  for (const s of sent.values()) { ours(s.key, s.at, 'email', s.by, 'Apollo'); if (s.key) apolloKeys.add(s.key); }
  for (const e of events) {
    if (e.event !== 'open' && e.event !== 'click') continue;
    const s = sent.get(e.apollo_message_id);
    if (!s || isAutomated(e, s.at, SCANNER_CLICK_WITHIN_SECONDS)) continue;
    theirs(s.key, e.occurred_at, e.event);
  }
  for (const m of messages) if (m.replied) theirs(sent.get(m.apollo_message_id)?.key, replyAt(m) || m.delivered_at, 'reply');

  const byDomain = new Map();
  for (const o of opportunities) if (o.domain) byDomain.set(String(o.domain).toLowerCase(), `employer:${o.id}`);
  for (const t of targets) if (t.domain && !byDomain.has(String(t.domain).toLowerCase())) byDomain.set(String(t.domain).toLowerCase(), `target:${t.id}`);
  const mailed = new Set();
  for (const m of outlook) {
    const id = m.internet_message_id || m.graph_id;
    for (const key of new Set((m.external_domains || []).map(d => byDomain.get(String(d).toLowerCase())).filter(Boolean))) {
      if (mailed.has(`${id}|${key}`)) continue;
      mailed.add(`${id}|${key}`);
      ours(key, m.occurred_at, 'email', m.user_id, 'Outlook');
    }
  }

  const statusDays = new Map();
  for (const e of partnerEvents) {
    const key = `partner:${e.goal_id}`;
    // A touch the Apollo hook wrote for a send the delivered rows already count.
    if (e.event === 'touch' && e.meta?.apollo_key && apolloKeys.has(key)) continue;
    // A stage or status move is not a touch, for a partner or an employer (Dec 9 / Dec 10 rulings): a partner's
    // status event only explains its last_touch_at stamp below, and sales_opportunity_events is never read here.
    if (e.event === 'status') { statusDays.set(key, [...(statusDays.get(key) || []), String(e.at).slice(0, 10)]); continue; }
    ours(key, e.at, e.event === 'touch' ? PARTNER_KIND[e.touch_type] || 'note' : 'note', e.by_user);
  }
  // A partner stamped by the sheet import (or by hand before events existed) has a last touch and no event for it.
  // A stamp a status move wrote is that move, not a logged touch.
  for (const g of partners) {
    if (!g.last_touch_at) continue;
    const key = `partner:${g.id}`, day = String(g.last_touch_at).slice(0, 10);
    const days = [...(by.get(key)?.ours || []).map(t => String(t.at).slice(0, 10)), ...(statusDays.get(key) || [])];
    if (!days.some(d => d >= day)) ours(key, g.last_touch_at, 'note', null, 'logged');
  }
  for (const e of personTouches) {
    if (e.undone_at || e.after?.channel !== 'linkedin' || !e.after.record) continue;
    if (e.after.direction === 'out') ours(e.after.record, e.at, 'linkedin', e.actor_user_id, 'LinkedIn message');
    else theirs(e.after.record, e.at, 'reply');
  }
  const noteById = new Map(notes.map(n => [n.id, n]));
  const called = new Set();
  const call = (key, noteId) => {
    const n = noteById.get(noteId);
    if (!n || called.has(`${noteId}|${key}`)) return;
    called.add(`${noteId}|${key}`);
    ours(key, noon(n.call_date), 'call', n.created_by, 'call note');
  };
  for (const t of todos) {
    if (!RECORD_TYPES.includes(t.link_type) || !t.link_id) continue;
    const key = `${t.link_type}:${t.link_id}`;
    if (t.status === 'done' && t.completed_at) ours(key, t.completed_at, 'todo', t.owner_user_id);
    if (t.source_note_id) call(key, t.source_note_id);
  }
  for (const t of targets) if (t.source_note_id) call(`target:${t.id}`, t.source_note_id);
  for (const p of prospects) if (REACHED.includes(p.status)) ours(recordKey({ account_id: null, contact_id: p.contact_id }), p.updated_at, 'contacted');
  for (const v of visits) if (v.matched_type && v.matched_id) theirs(`${v.matched_type}:${v.matched_id}`, v.last_visit ? noon(v.last_visit) : v.pulled_on ? noon(v.pulled_on) : null, 'visit');
  return by;
}

const EMPTY_KINDS = () => Object.fromEntries([...OUR_KINDS, ...THEIR_KINDS].map(k => [k, 0]));
const latest = list => list.reduce((best, t) => (!best || String(t.at) > String(best.at) ? t : best), null);
export function summarize(entry) {
  const kinds = EMPTY_KINDS();
  if (!entry) return { count: 0, last: null, kinds, last_signal: null };
  const todoTimes = entry.ours.filter(t => t.kind === 'todo').map(t => Date.parse(t.at));
  const mine = entry.ours.filter(t => !(t.kind === 'contacted' && todoTimes.some(ms => Math.abs(ms - Date.parse(t.at)) <= SAME_ACT_MS)));
  for (const t of mine) kinds[t.kind]++;
  for (const t of entry.theirs) if (t.kind in kinds) kinds[t.kind]++;
  return { count: mine.length, last: latest(mine), kinds, last_signal: latest(entry.theirs) };
}

export async function touchesFor(sb, businessId, records) {
  const many = Array.isArray(records);
  const index = touchIndex(await loadTouchRows(sb, businessId, many ? null : records));
  const one = r => summarize(index.get(keyOfRecord(r)) || null);
  return many ? records.map(one) : one(records);
}

// scout-v4 ruling 1 - the ONE per-company roll-up. touchIndex counts per RECORD; "touched", "never touched" and "went
// quiet" are said per COMPANY: a target promoted to an employer counts under that employer, and records sharing one
// normalised name are one company. The account funnel and every Scout tool read this; nothing else folds.
// companyFold(rows) -> { canon(key), recordOf(key), groupOf(key, name?) }: the company a key counts under.
export function companyFold({ opportunities = [], targets = [], partners = [] }) {
  const by = { employer: new Map(opportunities.map(o => [o.id, o])), target: new Map(targets.map(t => [t.id, t])), partner: new Map(partners.map(g => [g.id, g])) };
  const typeOf = key => key.slice(0, key.indexOf(':')), idOf = key => key.slice(key.indexOf(':') + 1);
  const recordOf = key => by[typeOf(key)]?.get(idOf(key)) || null;
  const canon = key => { const t = typeOf(key) === 'target' && by.target.get(idOf(key)); return t?.employer_id && by.employer.has(t.employer_id) ? `employer:${t.employer_id}` : key; };
  const groupOf = (key, name = null) => { const r = recordOf(key); return normName(r?.organization || r?.name || name || idOf(key)) || key; };
  return { canon, recordOf, groupOf };
}
// touchRollup(rows) -> { fold, groups: Map(company -> { id, members: Map(canon key -> { key, parts: [[raw key, entry]] }) }),
//   of(record) -> group | null }. record = { type, id } | { name }.
export function touchRollup(rows, index = touchIndex(rows)) {
  const fold = companyFold(rows), groups = new Map();
  for (const [raw, entry] of index) {
    const key = fold.canon(raw), id = fold.groupOf(key);
    if (!groups.has(id)) groups.set(id, { id, members: new Map() });
    const members = groups.get(id).members;
    if (!members.has(key)) members.set(key, { key, parts: [] });
    members.get(key).parts.push([raw, entry]);
  }
  const of = record => { const k = keyOfRecord(record); return k ? groups.get(fold.groupOf(fold.canon(k))) || null : null; };
  return { fold, groups, of };
}
// One company's touches: summarize()'s shape over every record folded into it, plus outreach (email · call · meeting ·
// LinkedIn: the kinds that reach the other side - "never emailed" = outreach 0) and how many records were folded.
export function companySummary(group) {
  const parts = group ? [...group.members.values()].flatMap(m => m.parts.map(([, entry]) => entry)) : [];
  const ours = parts.flatMap(e => e.ours), reached = ours.filter(t => OUTREACH_KINDS.includes(t.kind));
  return { ...summarize(group ? { ours, theirs: parts.flatMap(e => e.theirs) } : null), outreach: reached.length, last_outreach: latest(reached), records: group ? group.members.size : 0 };
}
export async function companyTouches(sb, businessId) {
  const roll = touchRollup(await loadTouchRows(sb, businessId));
  return record => companySummary(roll.of(record));
}

// audience-funnel-v1 Q6 - the ONE meeting reader: key 'type:id' -> [{ at | null, source, ref }]. ref = where the meeting
// lives ({ table, id }: a calendar event by its ical uid or graph id, a logged touch by its event id, a stage by the
// employer's id) - what a typed meeting source is keyed by (campaign-tracking-v1 Stage 2b K3c). A company has had a meeting
// when any of: an external calendar meeting (not cancelled; one meeting on two calendars counts once) whose attendee
// domain is the record's domain ('calendar', at = its start) · a logged meeting touch ('logged') · an employer whose
// stage is meeting or later ('stage', no date - a stage is where it stands, not when it met). The row says which.
// rows: opportunities { id, domain, stage }, targets { id, domain }, partners { id, company_domain }, partnerEvents,
// calEvents { ical_uid, graph_id, external_domains, start_at, is_cancelled }.
export function meetingIndex({ opportunities = [], targets = [], partners = [], partnerEvents = [], calEvents = [] }) {
  const by = new Map();
  const add = (key, at, source, table, id) => { if (!by.has(key)) by.set(key, []); by.get(key).push({ at, source, ref: { table, id: String(id) } }); };
  const byDomain = new Map();
  const dom = v => String(v || '').trim().toLowerCase();
  for (const o of opportunities) if (dom(o.domain)) byDomain.set(dom(o.domain), `employer:${o.id}`);
  for (const t of targets) if (dom(t.domain) && !byDomain.has(dom(t.domain))) byDomain.set(dom(t.domain), `target:${t.id}`);
  for (const g of partners) if (dom(g.company_domain) && !byDomain.has(dom(g.company_domain))) byDomain.set(dom(g.company_domain), `partner:${g.id}`);
  const seen = new Set();
  for (const e of calEvents) {
    const id = e.ical_uid || e.graph_id;
    if (e.is_cancelled || !e.start_at || seen.has(id)) continue;
    seen.add(id);
    for (const key of new Set((e.external_domains || []).map(d => byDomain.get(dom(d))).filter(Boolean))) add(key, e.start_at, 'calendar', 'microsoft_events', id);
  }
  for (const e of partnerEvents) if (e.event === 'touch' && e.touch_type === 'meeting' && e.at) add(`partner:${e.goal_id}`, e.at, 'logged', 'sales_partner_events', e.id);
  for (const o of opportunities) if (['same', 'forward'].includes(compareStages('meeting', o.stage))) add(`employer:${o.id}`, null, 'stage', 'sales_opportunities', o.id);
  return by;
}
