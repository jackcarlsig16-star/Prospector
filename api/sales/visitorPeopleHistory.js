import { randomUUID } from 'node:crypto';
import { apolloRequest } from './apolloClient.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { cleanText } from './scrubText.js';
import { normName } from './normName.js';
import { normalizeDomain } from '../../src/constants/partnerDomains.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { PEOPLE_SEARCH_PATH } from './peopleFind.js';
import { VISITOR_DOMAINS } from './visitRules.js';
import { VISITOR_ROLE } from './visitorPeopleMove.js';
import { RECORD_TABLE } from './leadSource.js';
import { salesSettings } from './visitorRoutes.js';
import { loadQualItems } from './qualificationRun.js';
import { logFlow } from './flowEvents.js';
import { mergeConfigV2, roleClassifier, roleClassStamp, ROLE_CLASSES } from './qualificationV2.js';

// qualification-score-v2 Stage 1 - people are remembered. sales_visitor_people_history holds one row per person per
// company for good (20261220): a name's first part, ONE letter of the last name, a title and its role class. No email,
// no phone - the table has no such column and nothing here reads one off an Apollo row.
// Three writers, one table:
//   'apollo'    the daily pull - Apollo's identified-visitor filter (the Stage 0 call-6 shape), 100 people a call,
//               people_pull_pages calls a day (default 2), 0 credits. A person in the pull gets last_seen = today and
//               seen_runs + 1; a person absent from it is not touched, so last_seen stays the last day they were returned.
//   'hand_list' the people filed from the hand-kept Apollo list (sales_people web_visit rows + the partner contacts
//               marked identified visitors), copied in once. first_seen = the day they were FILED, seen_runs 0.
//   'typed'     a member types a person on the company card (name, title, the day seen).
// source is where a row first came from and never changes: a hand-list or typed person the pull later returns keeps
// the row (matched by first name + last initial at the same company) and only gains last_seen / seen_runs.
// State under sales_settings.visitor_filters.visitor_people_history (jsonb): { day, calls, last_pull_on, last_at,
// last_counts, last_error, hand_list_imported_on }. day + calls is the call ledger: every HTTP try to Apollo counts,
// and a day that has spent people_pull_pages calls makes no other - not on a retry, not on force.
export const STATE_KEY = 'visitor_people_history';
export const PER_PAGE = 100;
export const DEFAULT_PAGES = 2;
export const MAX_PAGES = 5;
const TABLE = 'sales_visitor_people_history';
const COLS = 'id, company_key, company_name, person_key, first_name, last_name_initial, title, role_class, role_class_version, first_seen, last_seen, seen_runs, source, archived_at';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const inFlight = new Map();
const reply = (status, body) => ({ status, body });
const send = (res, r) => res.status(r.status).json(r.body);
const err = (status, error) => Object.assign(new Error(error), { status });
const must = r => { if (r.error) throw err(500, r.error.message); return r.data; };
// Apollo writes "VP HR @Acme": the at-sign goes, the words stay.
const text = (v, max) => { const s = cleanText(v == null ? '' : String(v), max * 2).replace(/@/g, ' at ').replace(/\s+/g, ' ').trim().slice(0, max).trim(); return s || null; };
const initial = v => (String(v || '').match(/\p{L}/u) || [null])[0]?.toUpperCase() || null;
const nameKey = (first, init) => `${String(first || '').toLowerCase()}|${String(init || '').toLowerCase()}`;
export const pagesOf = settings => { const n = settings?.people_pull_pages; return Number.isInteger(n) && n >= 1 && n <= MAX_PAGES ? n : DEFAULT_PAGES; };
export const historyState = settings => ({ ...((settings?.visitor_filters || {})[STATE_KEY] || {}) });
async function saveState(supabase, businessId, settings, patch) {
  const next = { ...(settings.visitor_filters || {}), [STATE_KEY]: { ...historyState(settings), ...patch } };
  must(await supabase.from('sales_settings').upsert({ business_id: businessId, visitor_filters: next, updated_at: new Date().toISOString() }, { onConflict: 'business_id' }));
  settings.visitor_filters = next;
}

export const identifiedPeopleRequest = ({ domains = VISITOR_DOMAINS, windowDays, page = 1 }) => ({
  method: 'POST', path: PEOPLE_SEARCH_PATH,
  body: { website_visitors_from_domains: domains, website_visitors_people_from_domains: domains, website_visitors_people_from_past: windowDays, per_page: PER_PAGE, page },
});

// One Apollo person -> a history fragment. Reads id, first_name, last_name(_obfuscated), title and the employer's
// name / domain; every other key on the row (has_email, phones, city …) is never touched.
export function mapIdentifiedPeople(json) {
  const rows = [...(Array.isArray(json?.people) ? json.people : []), ...(Array.isArray(json?.contacts) ? json.contacts : [])];
  const out = [];
  let skipped = 0;
  for (const p of rows) {
    const org = p?.organization || p?.account || {};
    const company = text(org.name || p?.organization_name, 160), domain = normalizeDomain(org.primary_domain || org.domain || org.website_url || '') || null;
    const id = text(p?.id, 80), first = text(p?.first_name, 80), key = normName(company || '') || domain;
    if (!id || !first || !key) { skipped++; continue; }
    out.push({ person_key: id, company_key: key, company_name: company, first_name: first, last_name_initial: initial(p.last_name_obfuscated || p.last_name), title: text(p.title, 160) });
  }
  return { people: out, skipped };
}

const loadHistory = (supabase, businessId) => selectAllPages(() => supabase.from(TABLE).select(COLS).eq('business_id', businessId).order('id'));

// The one writer. people: [{ person_key, company_key, company_name, first_name, last_name_initial, title, seen_on? }].
// countRun = these people were returned by a pull today (seen_runs moves, once per person per LA day).
// -> { counts: { people, employers, per_class, added, seen_again, reclassed }, rows: the written rows }
export async function upsertHistory(supabase, { businessId, people, source, today, config, partnerKeys = new Set(), countRun = false, createdBy = null, now = new Date() }) {
  const classOf = roleClassifier(config), stampNow = roleClassStamp(config), at = now.toISOString();
  const existing = await loadHistory(supabase, businessId);
  const byKey = new Map(existing.map(r => [`${r.company_key}|${r.person_key}`, r]));
  const byName = new Map(existing.filter(r => r.source !== 'apollo' && !r.archived_at).map(r => [`${r.company_key}|${nameKey(r.first_name, r.last_name_initial)}`, r]));
  const inserts = [], updates = [], touched = new Set();
  for (const p of people) {
    const seenOn = p.seen_on || today;
    const role_class = classOf(p.title, { partnerCompany: partnerKeys.has(p.company_key) });
    const hit = byKey.get(`${p.company_key}|${p.person_key}`) || (source === 'apollo' ? byName.get(`${p.company_key}|${nameKey(p.first_name, p.last_name_initial)}`) : null);
    if (!hit) {
      const row = { business_id: businessId, company_key: p.company_key, company_name: p.company_name || null, person_key: p.person_key, first_name: p.first_name, last_name_initial: p.last_name_initial || null, title: p.title || null, role_class, role_class_version: stampNow, first_seen: seenOn, last_seen: seenOn, seen_runs: countRun ? 1 : 0, source, created_by: createdBy, updated_at: at };
      inserts.push(row);
      byKey.set(`${p.company_key}|${p.person_key}`, row);
      continue;
    }
    if (touched.has(hit) || !hit.id) continue;
    touched.add(hit);
    const again = countRun && (hit.seen_runs === 0 || hit.last_seen < seenOn);
    const patch = { title: p.title || hit.title, role_class: classOf(p.title || hit.title, { partnerCompany: partnerKeys.has(hit.company_key) }), role_class_version: stampNow, last_seen: hit.last_seen > seenOn ? hit.last_seen : seenOn, seen_runs: hit.seen_runs + (again ? 1 : 0), updated_at: at };
    if (['title', 'role_class', 'role_class_version', 'last_seen', 'seen_runs'].some(k => patch[k] !== hit[k])) updates.push({ id: hit.id, patch, again });
    Object.assign(hit, patch);
  }
  // A row whose stamp is not today's lists gets its class again, seen or not; nothing else on it moves.
  let reclassed = 0;
  for (const r of existing) {
    if (touched.has(r) || r.role_class_version === stampNow) continue;
    const role_class = classOf(r.title, { partnerCompany: partnerKeys.has(r.company_key) });
    if (role_class !== r.role_class) reclassed++;
    updates.push({ id: r.id, patch: { role_class, role_class_version: stampNow, updated_at: at } });
    Object.assign(r, { role_class, role_class_version: stampNow });
  }
  const written = [];
  for (let n = 0; n < inserts.length; n += 200) written.push(...must(await supabase.from(TABLE).insert(inserts.slice(n, n + 200)).select(COLS)));
  for (const u of updates) must(await supabase.from(TABLE).update(u.patch).eq('business_id', businessId).eq('id', u.id).select('id'));
  const seen = [...written, ...touched];
  return {
    counts: { people: seen.length, employers: new Set(seen.map(r => r.company_key)).size, per_class: Object.fromEntries(ROLE_CLASSES.map(c => [c, seen.filter(r => r.role_class === c).length])), added: written.length, seen_again: updates.filter(u => u.again).length, reclassed },
    rows: seen,
  };
}

async function partnerCompanyKeys(supabase, businessId) {
  return new Set((await loadQualItems(supabase, businessId)).filter(i => i.reason === 'partner_kind').map(i => i.key));
}

// The hand list, copied in once: every live web_visit person and every partner contact marked an identified visitor.
// Idempotent (person_key = hand:<the stored row's id>), so a second call adds nothing.
export async function importHandList(supabase, { businessId, config, partnerKeys = new Set(), now = new Date() }) {
  const [people, contacts, opps, targets, partners] = await Promise.all([
    selectAllPages(() => supabase.from('sales_people').select('id, name, title, company_name, opportunity_id, target_id, archived_at, created_at').eq('business_id', businessId).eq('source_kind', 'web_visit').order('id')),
    selectAllPages(() => supabase.from('partner_contacts').select('id, name, title, goal_id, first_seen').eq('business_id', businessId).eq('role_in_notes', VISITOR_ROLE).order('id')),
    selectAllPages(() => supabase.from('sales_opportunities').select('id, organization').eq('business_id', businessId).order('id')),
    selectAllPages(() => supabase.from('sales_targets').select('id, name').eq('business_id', businessId).order('id')),
    selectAllPages(() => supabase.from('sales_goals').select('id, name').eq('business_id', businessId).eq('goal_type', 'partnership').order('id')),
  ]);
  const name = new Map([...opps.map(o => [`e:${o.id}`, o.organization]), ...targets.map(t => [`t:${t.id}`, t.name]), ...partners.map(p => [`p:${p.id}`, p.name])]);
  const partnerNames = new Set(partners.map(p => normName(p.name || '')));
  const rows = [], keys = new Set(partnerKeys);
  let skipped = 0;
  const add = (id, full, title, company, filedAt, isPartner) => {
    const parts = String(full || '').trim().split(/\s+/).filter(Boolean), first = text(parts[0], 80), key = normName(company || '');
    if (!first || !key) { skipped++; return; }
    if (isPartner || partnerNames.has(key)) keys.add(key);
    rows.push({ person_key: `hand:${id}`, company_key: key, company_name: text(company, 160), first_name: first, last_name_initial: parts.length > 1 ? initial(parts[parts.length - 1]) : null, title: text(title, 160), seen_on: laDateString(new Date(filedAt || now)) });
  };
  for (const p of people.filter(p => !p.archived_at)) add(p.id, p.name, p.title, (p.opportunity_id ? name.get(`e:${p.opportunity_id}`) : p.target_id ? name.get(`t:${p.target_id}`) : p.company_name), p.created_at, false);
  for (const c of contacts) add(`pc:${c.id}`, c.name, c.title, name.get(`p:${c.goal_id}`), c.first_seen, true);
  const out = await upsertHistory(supabase, { businessId, people: rows, source: 'hand_list', today: laDateString(now), config, partnerKeys: keys, now });
  return { stored: people.filter(p => !p.archived_at).length + contacts.length, skipped, ...out.counts };
}

// -> { ran: false, reason } | { ran: true, calls, credits: 0, counts, hand_list } | an error reply (never throws).
// Makes at most (people_pull_pages - the calls already made today) Apollo calls and no balance read: the declared
// cost is the page calls alone. A page that fails after an earlier one landed still writes the people it has - a
// person missing from a short read only keeps their last_seen.
export async function runPeopleHistoryPull(supabase, { businessId, force = false, now = Date.now() }) {
  const today = laDateString(new Date(now));
  let settings;
  try { settings = await salesSettings(supabase, businessId); } catch (e) { return reply(e.status || 500, { error: e.message }); }
  const state = historyState(settings), pages = pagesOf(settings), config = mergeConfigV2(settings.qualification_rules);
  if (!force && state.last_pull_on === today) return reply(200, { ran: false, reason: 'Identified visitors already pulled today', last: { on: today, counts: state.last_counts || null } });
  const spent = state.day === today ? state.calls || 0 : 0;
  if (spent >= pages) return reply(200, { ran: false, reason: `Today's ${pages} Apollo people calls are spent`, calls_today: spent });
  const ctx = { callCounter: { count: 0, max: pages - spent }, endpointCounts: {} };
  const found = [];
  let total = null, read = 0, skipped = 0, failure = null;
  try {
    for (let page = 1; page <= pages; page++) {
      const r = identifiedPeopleRequest({ windowDays: config.window_days, page });
      const json = await apolloRequest({ method: r.method, path: r.path, body: r.body, ctx });
      const mapped = mapIdentifiedPeople(json);
      read++;
      found.push(...mapped.people);
      skipped += mapped.skipped;
      total = json?.pagination?.total_entries ?? json?.total_entries ?? total;
      const returned = (json?.people?.length || 0) + (json?.contacts?.length || 0);
      if (returned < PER_PAGE || (Number.isInteger(total) && page * PER_PAGE >= total)) break;
    }
  } catch (e) { failure = cleanText(String(e.message || 'failed'), 200); }
  const ledger = { day: today, calls: spent + ctx.callCounter.count };
  try {
    if (!read) {
      await saveState(supabase, businessId, settings, { ...ledger, last_error: failure, last_error_at: new Date(now).toISOString() });
      console.error('[visits/people-history]', failure);
      return reply(502, { error: `Identified-visitor pull failed: ${failure}`, calls: ctx.callCounter.count });
    }
    const partnerKeys = await partnerCompanyKeys(supabase, businessId);
    let handList = null;
    if (!state.hand_list_imported_on) handList = await importHandList(supabase, { businessId, config, partnerKeys, now: new Date(now) });
    const out = await upsertHistory(supabase, { businessId, people: found, source: 'apollo', today, config, partnerKeys, countRun: true, now: new Date(now) });
    const counts = { ...out.counts, apollo_total: total, pages: read, skipped, partial: !!failure || (Number.isInteger(total) && found.length + skipped < total) };
    await saveState(supabase, businessId, settings, { ...ledger, last_pull_on: today, last_at: new Date(now).toISOString(), last_counts: counts, last_error: failure, ...(handList ? { hand_list_imported_on: today } : {}) });
    return reply(200, { ran: true, calls: ctx.callCounter.count, calls_today: ledger.calls, credits: 0, counts, hand_list: handList });
  } catch (e) {
    const message = cleanText(String(e.message || 'failed'), 200);
    try { await saveState(supabase, businessId, settings, { ...ledger, last_error: message, last_error_at: new Date(now).toISOString() }); } catch (stateErr) { console.error('[visits/people-history] state not saved', stateErr.message); }
    console.error('[visits/people-history]', message);
    return reply(e.status || 500, { error: `Identified-visitor pull failed: ${message}`, calls: ctx.callCounter.count });
  }
}

// Fire-and-forget after the visit pull's page-load reply: one in flight per workspace; errors logged, never thrown.
export function scheduleHistoryPull(supabase, { businessId, log = console.error, force = false }) {
  if (supabase?.db && !force) return null;
  if (inFlight.has(businessId)) return inFlight.get(businessId);
  const p = (async () => {
    try { const r = await runPeopleHistoryPull(supabase, { businessId }); if (r.status >= 400) log('[visits/people-history background]', cleanText(String(r.body?.error || r.status), 200)); }
    catch (e) { log('[visits/people-history background]', cleanText(String(e.message || e), 200)); }
    finally { inFlight.delete(businessId); }
  })();
  inFlight.set(businessId, p);
  return p;
}

// The company a card stands for -> its visit key. A visitor card's id IS the key; a record's is the key of the visit
// matched to it, else its own name's.
async function companyOfCard(supabase, businessId, type, id) {
  if (type === 'visitor') {
    const v = must(await supabase.from('web_visits').select('company_key, company_name').eq('business_id', businessId).eq('company_key', id).limit(1))[0];
    if (!v) throw err(404, 'company not found');
    return { company_key: v.company_key, company_name: v.company_name };
  }
  if (!RECORD_TABLE[type]) throw err(400, 'type must be partner|employer|target|visitor');
  const col = type === 'employer' ? 'organization' : 'name';
  const row = must(await supabase.from(RECORD_TABLE[type]).select(`id, ${col}`).eq('business_id', businessId).eq('id', id).maybeSingle());
  if (!row) throw err(404, `${type} not found`);
  const v = must(await supabase.from('web_visits').select('company_key').eq('business_id', businessId).eq('matched_type', type).eq('matched_id', id).limit(1))[0];
  return { company_key: v?.company_key || normName(row[col] || ''), company_name: row[col] };
}

// POST goals/visits/people-history { type, id, name, title, seen_on } (Member) -> { person, event: { id } }.
// One typed person on a company card. The flow event is its Activity line and its Undo (undoFlow archives the row).
export async function addTypedPerson(supabase, { businessId, userId, body = {}, now = new Date() }) {
  try {
    const today = laDateString(now);
    const parts = String(text(body.name, 120) || '').split(/\s+/).filter(Boolean);
    if (!parts.length) return reply(400, { error: 'A name is required' });
    const title = text(body.title, 160);
    if (!title) return reply(400, { error: 'A title is required - the title decides the role class' });
    const seenOn = String(body.seen_on || '');
    if (!DAY_RE.test(seenOn) || Number.isNaN(Date.parse(seenOn)) || seenOn > today) return reply(400, { error: 'Seen date must be a day, today or earlier' });
    const company = await companyOfCard(supabase, businessId, String(body.type || ''), String(body.id || ''));
    if (!company.company_key) return reply(400, { error: 'This company has no visit key' });
    const settings = await salesSettings(supabase, businessId);
    const person = { person_key: `typed:${randomUUID()}`, company_key: company.company_key, company_name: text(company.company_name, 160), first_name: parts[0], last_name_initial: parts.length > 1 ? initial(parts[parts.length - 1]) : null, title, seen_on: seenOn };
    const out = await upsertHistory(supabase, { businessId, people: [person], source: 'typed', today, config: mergeConfigV2(settings.qualification_rules), partnerKeys: await partnerCompanyKeys(supabase, businessId), createdBy: userId, now });
    const row = out.rows[0];
    const shown = `${row.first_name}${row.last_name_initial ? ` ${row.last_name_initial}.` : ''}`;
    const event = await logFlow(supabase, { businessId, recordType: body.type, recordId: body.id, kind: 'person_typed', text: `Typed a visitor: ${shown} · ${title} · seen ${seenOn}`, meta: { history_id: row.id }, byUser: userId, now });
    return reply(200, { person: { id: row.id, first_name: row.first_name, last_name_initial: row.last_name_initial, title: row.title, role_class: row.role_class, first_seen: row.first_seen, last_seen: row.last_seen, source: row.source }, event: { id: event.id } });
  } catch (e) { return reply(e.status || 500, { error: e.message }); }
}
export async function addTypedPersonRoute(req, res) {
  send(res, await addTypedPerson(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} }));
}
