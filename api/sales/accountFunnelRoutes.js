import { PAGE_VIEWS_TOTAL_COL } from '../../src/utils/visitorMetrics.js';
import { getSupabase } from './goalsShared.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { writeSettings } from './settingsEvents.js';
import { laDateString } from './laDate.js';
import { cleanText, hasPii } from './scrubText.js';
import { loadTouchRows } from './touches.js';
import { FUNNEL_SINCE, VISITS_SINCE } from './funnelMath.js';
import { accountFunnel, cohortOf, funnelRollup, isSigned, STEP_KEYS, CHECK_VERDICTS, STEP_WORD, PARTIAL_HISTORY_NOTE, INCONSISTENT_NOTE, VISITORS_REVIEW, VISITORS_REVIEW_NOTE } from './accountFunnel.js';
import { funnelGaps, GAP_WORD } from './funnelGaps.js';
import { logFlow } from './flowEvents.js';
import { listClients } from './clients.js';
import { loadMembers } from './teamEmails/send.js';
import { planSnapshot } from './planRoutes.js';
import { campaignSnapshot } from './campaignRoutes.js';
import { buildFunnelEmail, FUNNEL_VERSIONS } from './teamEmails/funnelEmail.js';
import { UNCLASSIFIED_WORD } from '../../src/constants/verticals.js';
import { loadVerticals } from './verticals.js';
import { verbalYesWords } from '../../src/constants/funnelWords.js';
import { ENGINES, ENGINE_WORD } from '../../src/constants/buckets.js';
import { planFills } from './verticalFill.js';
import { validateRule, usesPending, tierOf, tierTable, SUGGESTED_TIERS, RULE_FIELDS, PENDING_FIELDS, MIN_OBSERVED_BASE, TIER_NAME_MAX, TIER_NOTE_MAX, VISITORS_PENDING } from './funnelTiers.js';

// audience-funnel-v1 Stage 1 - GET goals/account-funnel?cohort=all|YYYY|YYYY-MM|<from>_<to>&vertical=<one of the seven> (Viewer+): the per-company funnel
// (T1), the roll-up with the audience (T2) and the tier table (T3), from the raw tables through accountFunnel (the one
// function). Company names only - no person, no address. POST / DELETE goals/account-funnel/tiers are the owner's;
// writeFunnelSnapshot is the monthly job's (T6). 0 Apollo, 0 Claude.
const reply = (status, body) => ({ status, body });
const send = (res, r) => res.status(r.status).json(r.body);
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SNAPSHOT_COHORT = 'all';
const TIER_COLS = 'id, tier, rule, likelihood_pct, enabled, sort, note, set_by, set_at';

export async function loadAccountFunnelRows(supabase, businessId) {
  const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(supabase.from(table).select(cols).eq('business_id', businessId)).order(order));
  const [verticals, touch, opportunities, targets, partners, visits, runs, people, calEvents, replies, checks] = await Promise.all([
    loadVerticals(supabase, businessId), loadTouchRows(supabase, businessId),
    all('sales_opportunities', 'id, organization, apollo_account_id, domain, stage, client_status, signed_date, employees, employees_source, archived_at, cohort, vertical, apollo_firmographics, source_kind, engine, engine_typed, vertical_via'),
    all('sales_targets', 'id, name, apollo_account_id, employer_id, domain, source_note_id, employees, employees_source, status, suggested_category, kind, vertical, apollo_firmographics, source_kind, engine, engine_typed, vertical_via'),
    all('sales_goals', 'id, name, last_touch_at, company_domain, employees, employees_source, reach_employees, category, vertical, apollo_firmographics, source_kind, engine, engine_typed, vertical_via', q => q.eq('goal_type', 'partnership')),
    all('web_visits', 'id, company_key, company_name, domain, naics_codes, noise_reason, pulled_on, seen_from, seen_to, matched_type, matched_id, first_visit, last_visit, visits_7d, ' + PAGE_VIEWS_TOTAL_COL),
    all('visit_pull_runs', 'id, la_date, kind, status, window_start, window_end', q => q.eq('kind', 'backfill')),
    all('sales_people', 'id, company_name, opportunity_id, target_id, created_at', q => q.eq('source_kind', 'web_visit').is('archived_at', null)),
    all('microsoft_events', 'id, graph_id, ical_uid, external_domains, start_at, is_cancelled'),
    all('sales_email_messages', 'apollo_message_id, contact_id, reply_class, replied_at, replied_seen_at, sequence_id', q => q.eq('replied', true), 'apollo_message_id'),
    all('sales_flow_events', 'id, record_type, record_id, meta, by_user, at, undone_at', q => q.eq('kind', 'funnel_check')),
  ]);
  return { ...touch, verticals, opportunities, targets, partners, visits, runs, people, calEvents, replies, checks };
}

// Settings › Funnel model beside the tiers (design rulings A-1, A-2, A-4): the rule the audience estimate uses (none
// until an owner picks one) and the investor version's two switches, both OFF. The columns arrive with
// supabase/migrations/20261204_audience_funnel_v1_polish.sql; until it has run they read as none / off and say pending.
export const RANGE_RULES = ['none', 'quartiles', 'apollo_bands'];
export const RANGE_WORD = { none: 'No estimate', quartiles: 'Quartiles of the known sizes', apollo_bands: 'Apollo size bands' };
export const POLISH_PENDING_ERROR = 'Run supabase/migrations/20261204_audience_funnel_v1_polish.sql first (the funnel checks and model settings are not set up)';
const MODEL_COLS = 'funnel_range_rule, funnel_investor_estimate, funnel_investor_name_clients';
const missing = e => ['42703', 'PGRST204'].includes(e?.code) || /funnel_range_rule|funnel_investor/.test(String(e?.message || ''));
export async function loadModelSettings(supabase, businessId) {
  const r = await supabase.from('sales_settings').select(MODEL_COLS).eq('business_id', businessId).maybeSingle();
  if (r.error && missing(r.error)) return { range_rule: 'none', investor_estimate: false, investor_name_clients: false, pending: true };
  const row = must(r) || {};
  return { range_rule: row.funnel_range_rule || 'none', investor_estimate: !!row.funnel_investor_estimate, investor_name_clients: !!row.funnel_investor_name_clients };
}

// A-1 / A-22: the counted sum is the floor and stays THE number. The estimate is a model beside it - each employer of
// unknown size is given the lower and the upper quartile of the cohort's known sizes - labelled with its rule, never
// added into a count. 'apollo_bands' has nothing to read: no size band is stored for a company whose size is unknown.
const quartile = (sorted, q) => sorted[Math.floor((sorted.length - 1) * q)];
export function audienceEstimate(companies, rule) {
  if (rule === 'none') return null;
  const mine = companies.filter(c => c.type !== 'partner');
  const known = mine.filter(c => c.employees).map(c => c.employees).sort((a, b) => a - b), unknown = mine.length - known.length;
  if (rule === 'apollo_bands') return { rule, label: `estimate · ${RANGE_WORD[rule]}`, unavailable: 'No Apollo size band is stored for the companies of unknown size' };
  if (!known.length || !unknown) return { rule, label: `estimate · ${RANGE_WORD[rule]}`, unavailable: known.length ? 'Every size is known' : 'No size is known yet' };
  const floor = known.reduce((s, n) => s + n, 0), low = quartile(known, 1 / 4), high = quartile(known, 3 / 4);
  return { rule, label: `estimate · ${RANGE_WORD[rule].toLowerCase()}`, floor, low: floor + unknown * low, high: floor + unknown * high, unknown, known: known.length, each: { low, high },
    words: `Each of the ${unknown.toLocaleString('en-US')} employers of unknown size is given the lower to the upper quartile of the ${known.length.toLocaleString('en-US')} known sizes (${low.toLocaleString('en-US')} to ${high.toLocaleString('en-US')} employees). It narrows every time a size is filled in and is never added into the counted audience.` };
}

export const loadTiers = async (supabase, businessId) => must(await supabase.from('sales_funnel_tiers').select(TIER_COLS).eq('business_id', businessId).order('sort').order('tier'));

export const ruleGaps = rows => { const u = planFills({ rows, visits: rows.visits, sequenced: rows.sequenced, campaigns: [] }).vertical.unmapped; return [{ key: 'cohort', n: u.cohort, text: `cohort text with no vertical rule · ${u.cohort.toLocaleString('en-US')}` }, { key: 'naics', n: u.naics, text: `NAICS sector with no rule · ${u.naics.toLocaleString('en-US')}` }]; };
export const COHORT_ERROR = 'cohort must be all, YYYY, YYYY-MM, or <from>_<to> as YYYY-MM-DD';
// engine= (campaign-tracking-v1 K3): one of the six engines, or 'none' for the companies no rule gives one.
export const ENGINE_FILTERS = [...ENGINES, 'none'];
export async function loadAccountFunnel(supabase, businessId, { cohort = 'all', vertical = null, engine = null, now = Date.now() } = {}) {
  const { VERTICALS, VERTICAL_WORD } = await loadVerticals(supabase, businessId);
  if (vertical != null && !VERTICALS.includes(vertical)) return reply(400, { error: `vertical must be one of ${VERTICALS.join(', ')}` });
  if (engine != null && !ENGINE_FILTERS.includes(engine)) return reply(400, { error: `engine must be one of ${ENGINE_FILTERS.join(', ')}` });
  const [rows, tiers, model, members, clientList, last] = await Promise.all([
    loadAccountFunnelRows(supabase, businessId), loadTiers(supabase, businessId), loadModelSettings(supabase, businessId),
    loadMembers(supabase, businessId).catch(() => []), listClients(supabase, { businessId }),
    supabase.from('sales_funnel_snapshots').select('taken_on, json').eq('business_id', businessId).eq('cohort', SNAPSHOT_COHORT).order('taken_on', { ascending: false }).limit(1).then(must),
  ]);
  const everyone = accountFunnel(rows);
  const inCohort = cohortOf(everyone, cohort);
  if (!inCohort) return reply(400, { error: COHORT_ERROR });
  const inVertical = vertical ? inCohort.filter(c => c.vertical === vertical) : inCohort;
  const companies = engine ? inVertical.filter(c => (c.engine || 'none') === engine) : inVertical;
  // The chips: how many of the cohort (and vertical) stand under each engine, whichever one is picked.
  const engines = ENGINE_FILTERS.map(e => ({ engine: e, word: e === 'none' ? 'No engine' : ENGINE_WORD[e], approached: inVertical.filter(c => (c.engine || 'none') === e).length })).filter(e => e.approached || e.engine === engine);
  // Transcript ruling A2 (AUDIT visitor-counts-reconcile R5): no distinct-visitor number leaves the server, and a tier
  // whose rule reads one is hidden, not shown as off. The stored rows and the pure functions keep them.
  const { visitors, ...rollup } = funnelRollup(companies, rows.verticals);
  const table = tierTable(companies, tiers);
  const tierOut = { ...table, rows: table.rows.filter(r => !r.pending) };
  // A12: a tracked client that no approached company answers to came another way; it is shown beside the funnel, never in it.
  const inFunnel = new Set(everyone.flatMap(c => c.aliases));
  const outside = (clientList.status === 200 ? clientList.body.clients : []).filter(c => !inFunnel.has(`employer:${c.id}`))
    .map(c => ({ id: c.id, name: c.name, status: c.status_label || c.client_status, signed: isSigned(c.client_status), eligible_lives: c.eligible_now ?? c.covered_lives ?? null, launch_date: c.launch_date || null, referred_by: c.referred_by?.name || null, owner: c.owner || null, employees: rows.opportunities.find(o => o.id === c.id)?.employees ?? null }));
  rollup.estimate = audienceEstimate(companies, model.range_rule);
  // company-plan ruling 2: a client is a SIGNED client. The ones not signed yet are one labelled count beside the Client
  // step - in this funnel or outside it - and are never added to it; a vertical's read leaves the outside ones out.
  const beside = vertical || engine ? [] : outside;
  const verbal = rollup.verbal_yes + beside.filter(c => !c.signed).length;
  const clients = { signed: rollup.steps.find(s => s.key === 'client').n, verbal_yes: verbal, verbal_yes_outside: beside.filter(c => !c.signed).length, signed_outside: beside.filter(c => c.signed).length, verbal_words: verbalYesWords(verbal) };
  const company = ({ aliases, distinct_visitors, ...c }) => { const t = tierOf(c, tiers); return { ...c, tier: t?.tier || null, tier_likelihood_pct: t?.likelihood_pct == null ? null : Number(t.likelihood_pct) }; };
  return reply(200, {
    today: laDateString(new Date(now)), cohort, vertical, engine, engines, engine_words: ENGINE_WORD, clients, vertical_words: { ...VERTICAL_WORD, ...UNCLASSIFIED_WORD }, cohorts: [...new Set(everyone.map(c => c.cohort_month))].sort(), since: FUNNEL_SINCE, visits_since: VISITS_SINCE,
    rollup, tiers: tierOut, suggested_tiers: tiers.length ? [] : SUGGESTED_TIERS.filter(t => !usesPending(t.rule)),
    companies: companies.map(company),
    // Rulings 1440 #2/#3: the sources that say something no rule reads, as two counted lines on the Gaps card.
    gaps: { ...funnelGaps(rows, companies, everyone), rules: ruleGaps(rows) }, gap_words: GAP_WORD,
    outside_clients: beside, model_settings: { ...model, rules: RANGE_RULES.map(id => ({ id, label: RANGE_WORD[id] })) },
    checkers: Object.fromEntries(members.map(m => [m.userId, m.firstName || 'A member'])), check_verdicts: CHECK_VERDICTS,
    step_words: STEP_WORD, rule_fields: Object.fromEntries(Object.entries(RULE_FIELDS).filter(([f]) => !PENDING_FIELDS.includes(f))), min_observed_base: MIN_OBSERVED_BASE,
    wording: { partial_history: PARTIAL_HISTORY_NOTE, inconsistent: INCONSISTENT_NOTE, visitors_pending: VISITORS_PENDING, visitors_review: VISITORS_REVIEW, visitors_review_note: VISITORS_REVIEW_NOTE },
    last_snapshot: last[0] ? { taken_on: last[0].taken_on, rollup: last[0].json?.rollup || null } : null,
  });
}

// The whole-workspace funnel for the readers that want one company's line or one count on every page load (the Brief,
// Needs attention): one load per workspace per FUNNEL_MEMO_MS in this server process, dropped when a tier changes.
export const FUNNEL_MEMO_MS = 10 * 60e3;
const memo = new Map();
export const forgetFunnel = businessId => (businessId ? memo.delete(businessId) : memo.clear());
export function recentAccountFunnel(supabase, businessId, { now = Date.now() } = {}) {
  const hit = memo.get(businessId);
  if (hit && now - hit.at < FUNNEL_MEMO_MS) return hit.body;
  const body = loadAccountFunnel(supabase, businessId, { cohort: 'all', now }).then(r => { if (r.status !== 200) throw new Error(r.body.error); return r.body; });
  memo.set(businessId, { at: now, body });
  body.catch(() => memo.delete(businessId));
  return body;
}

// GET goals/account-funnel/email?version=internal|investor&cohort= (Member+): the email as it would be sent - subject,
// html, text. Nothing is sent.
export async function funnelEmailPreview(supabase, businessId, { cohort = 'all', version = 'internal', now = Date.now() } = {}) {
  if (!FUNNEL_VERSIONS.includes(version)) return reply(400, { error: `version must be ${FUNNEL_VERSIONS.join(' or ')}` });
  const r = await loadAccountFunnel(supabase, businessId, { cohort, now });
  return r.status === 200 ? reply(200, buildFunnelEmail(r.body, { version })) : r;
}

// POST goals/account-funnel/check { type, id, step, verdict } (Member+): one sales_flow_events row of kind funnel_check on
// the record. It changes no column - the funnel read leaves the company out of that step while a 'not_…' verdict stands.
// Undo = POST goals/flow/:id/undo (the flow log's own, inside its window); a later check replaces an earlier one.
const CHECK_TEXT = { looks_right: 'looks right', not_meeting: 'not a meeting', not_reply: 'not a reply' };
export async function saveCheck(supabase, { businessId, userId, body = {}, now = new Date() }) {
  const { type, id, step, verdict } = body;
  if (!['employer', 'target', 'partner'].includes(type) || !UUID.test(String(id || ''))) return reply(400, { error: 'type and id must name a record' });
  if (!STEP_KEYS.includes(step) || !(CHECK_VERDICTS[verdict] || []).includes(step)) return reply(400, { error: `verdict must be one of ${Object.keys(CHECK_VERDICTS).join(', ')} and fit the step` });
  const table = { employer: 'sales_opportunities', target: 'sales_targets', partner: 'sales_goals' }[type];
  const rec = must(await supabase.from(table).select('id').eq('business_id', businessId).eq('id', id).maybeSingle());
  if (!rec) return reply(404, { error: 'That record is not in this workspace' });
  try {
    const ev = await logFlow(supabase, { businessId, recordType: type, recordId: id, kind: 'funnel_check', text: `Funnel check · ${STEP_WORD[step]}: ${CHECK_TEXT[verdict]}`, meta: { step, verdict }, byUser: userId, now });
    forgetFunnel(businessId);
    return reply(201, { event: { id: ev.id, at: ev.at }, step, verdict });
  } catch (e) {
    if (/sales_flow_events_kind_check|violates check constraint/.test(e.message)) return reply(503, { error: POLISH_PENDING_ERROR, migration_pending: true });
    return reply(e.status || 500, { error: e.message });
  }
}

// PATCH goals/account-funnel/settings { range_rule?, investor_estimate?, investor_name_clients? } (Owner).
export async function saveModelSettings(supabase, { businessId, userId = null, body = {} }) {
  const keys = Object.keys(body), allowed = ['range_rule', 'investor_estimate', 'investor_name_clients'];
  if (!keys.length || keys.some(k => !allowed.includes(k))) return reply(400, { error: `send ${allowed.join(', ')}` });
  if ('range_rule' in body && !RANGE_RULES.includes(body.range_rule)) return reply(400, { error: `range_rule must be one of ${RANGE_RULES.join(', ')}` });
  for (const k of allowed.slice(1)) if (k in body && typeof body[k] !== 'boolean') return reply(400, { error: `${k} must be true or false` });
  if ((await loadModelSettings(supabase, businessId)).pending) return reply(503, { error: POLISH_PENDING_ERROR, migration_pending: true });
  const set = { ...('range_rule' in body ? { funnel_range_rule: body.range_rule } : {}), ...('investor_estimate' in body ? { funnel_investor_estimate: body.investor_estimate } : {}), ...('investor_name_clients' in body ? { funnel_investor_name_clients: body.investor_name_clients } : {}) };
  await writeSettings(supabase, { businessId, userId, set });
  forgetFunnel(businessId);
  return reply(200, { model_settings: await loadModelSettings(supabase, businessId) });
}

// POST goals/account-funnel/tiers { id?, tier, rule, likelihood_pct?, enabled?, sort?, note? } (Owner).
export async function saveTier(supabase, { businessId, userId, body = {}, now = new Date() }) {
  if (body.id != null && !UUID.test(String(body.id))) return reply(400, { error: 'id must be a tier id' });
  const raw = String(body.tier ?? '');
  if (hasPii(raw) || hasPii(String(body.note ?? ''))) return reply(400, { error: "a tier can't hold an email address or phone number" });
  const tier = cleanText(raw, TIER_NAME_MAX).trim().replace(/\s+/g, ' ');
  if (!tier) return reply(400, { error: 'tier (a name) is required' });
  const v = validateRule(body.rule);
  if (v.error) return reply(400, { error: v.error });
  const pct = body.likelihood_pct == null || body.likelihood_pct === '' ? null : Number(body.likelihood_pct);
  if (pct != null && !(Number.isFinite(pct) && pct >= 0 && pct <= 100)) return reply(400, { error: 'likelihood_pct is a number from 0 to 100, or empty' });
  const sort = body.sort == null ? 0 : Number(body.sort);
  if (!Number.isInteger(sort) || sort < 0 || sort > 999) return reply(400, { error: 'sort is a whole number from 0 to 999' });
  const pending = usesPending(v.rule);
  if (pending && body.enabled === true) return reply(409, { error: VISITORS_PENDING, code: 'visitors_pending' });
  const row = { business_id: businessId, tier, rule: v.rule, likelihood_pct: pct, enabled: pending ? false : body.enabled !== false, sort, note: body.note ? cleanText(String(body.note), TIER_NOTE_MAX) : null, set_by: userId, set_at: now.toISOString() };
  const q = body.id
    ? supabase.from('sales_funnel_tiers').update(row).eq('business_id', businessId).eq('id', body.id).select(TIER_COLS)
    : supabase.from('sales_funnel_tiers').insert(row).select(TIER_COLS);
  const r = await q;
  if (r.error?.code === '23505') return reply(409, { error: `A tier named ${tier} already exists` });
  if (r.error) return reply(500, { error: r.error.message });
  if (!r.data.length) return reply(404, { error: 'That tier is gone - reload' });
  forgetFunnel(businessId);
  return reply(body.id ? 200 : 201, { tier: r.data[0] });
}

export async function deleteTier(supabase, { businessId, id }) {
  if (!UUID.test(String(id))) return reply(400, { error: 'id must be a tier id' });
  const r = await supabase.from('sales_funnel_tiers').delete().eq('business_id', businessId).eq('id', id).select('id');
  if (r.error) return reply(500, { error: r.error.message });
  forgetFunnel(businessId);
  return r.data.length ? reply(200, { deleted: id }) : reply(404, { error: 'That tier is gone - reload' });
}

// T6: the roll-up and the tiers as they stand today, one row per workspace x LA day (a second run that day rewrites it).
export async function writeFunnelSnapshot(supabase, businessId, { now = Date.now() } = {}) {
  const r = await loadAccountFunnel(supabase, businessId, { cohort: SNAPSHOT_COHORT, now });
  if (r.status !== 200) throw new Error(r.body.error);
  const taken_on = r.body.today;
  must(await supabase.from('sales_funnel_snapshots').upsert({ business_id: businessId, taken_on, cohort: SNAPSHOT_COHORT, json: { rollup: r.body.rollup, tiers: r.body.tiers, plan: await planSnapshot(supabase, businessId, { now }), campaigns: await campaignSnapshot(supabase, businessId, { now }) } }, { onConflict: 'business_id,taken_on,cohort' }).select('taken_on'));
  return { taken_on, approached: r.body.rollup.approached, tiers: r.body.tiers.rows.length };
}

const ownerOnly = (req, res) => { if (hasRole(req, req.params.businessId, 'owner')) return true; send(res, reply(403, { error: 'Only an owner can change the funnel model' })); return false; };
export async function accountFunnelRoute(req, res) {
  try { send(res, await loadAccountFunnel(getSupabase(), req.params.businessId, { cohort: req.query.cohort ? String(req.query.cohort) : 'all', vertical: req.query.vertical ? String(req.query.vertical) : null, engine: req.query.engine ? String(req.query.engine) : null })); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export async function funnelEmailPreviewRoute(req, res) {
  if (!hasRole(req, req.params.businessId, 'member')) return send(res, reply(403, { error: 'Members only' }));
  try { send(res, await funnelEmailPreview(getSupabase(), req.params.businessId, { cohort: req.query.cohort ? String(req.query.cohort) : 'all', version: req.query.version ? String(req.query.version) : 'internal' })); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export async function saveCheckRoute(req, res) {
  if (!hasRole(req, req.params.businessId, 'member')) return send(res, reply(403, { error: 'Members only' }));
  try { send(res, await saveCheck(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} })); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export async function saveModelSettingsRoute(req, res) {
  if (!ownerOnly(req, res)) return;
  try { send(res, await saveModelSettings(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} })); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export async function saveTierRoute(req, res) {
  if (!ownerOnly(req, res)) return;
  try { send(res, await saveTier(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} })); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export async function deleteTierRoute(req, res) {
  if (!ownerOnly(req, res)) return;
  try { send(res, await deleteTier(getSupabase(), { businessId: req.params.businessId, id: req.params.id })); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
