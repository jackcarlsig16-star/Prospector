import { getSupabase } from './goalsShared.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { laDateString } from './laDate.js';
import { cleanText, hasPii } from './scrubText.js';
import { loadTouchRows } from './touches.js';
import { FUNNEL_SINCE, VISITS_SINCE } from './funnelMath.js';
import { accountFunnel, cohortOf, funnelRollup, STEP_WORD, PARTIAL_HISTORY_NOTE, INCONSISTENT_NOTE, VISITORS_REVIEW, VISITORS_REVIEW_NOTE } from './accountFunnel.js';
import { funnelGaps, GAP_WORD } from './funnelGaps.js';
import { buildFunnelEmail, FUNNEL_VERSIONS } from './teamEmails/funnelEmail.js';
import { validateRule, usesPending, tierOf, tierTable, SUGGESTED_TIERS, RULE_FIELDS, PENDING_FIELDS, MIN_OBSERVED_BASE, TIER_NAME_MAX, TIER_NOTE_MAX, VISITORS_PENDING } from './funnelTiers.js';

// audience-funnel-v1 Stage 1 - GET goals/account-funnel?cohort=all|YYYY-MM|<from>_<to> (Viewer+): the per-company funnel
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
  const [touch, opportunities, targets, partners, visits, runs, people, calEvents, replies] = await Promise.all([
    loadTouchRows(supabase, businessId),
    all('sales_opportunities', 'id, organization, apollo_account_id, domain, stage, client_status, employees, employees_source, archived_at'),
    all('sales_targets', 'id, name, apollo_account_id, employer_id, domain, source_note_id, employees, employees_source, status, suggested_category'),
    all('sales_goals', 'id, name, last_touch_at, company_domain, employees, employees_source, reach_employees, category', q => q.eq('goal_type', 'partnership')),
    all('web_visits', 'id, company_key, company_name, noise_reason, pulled_on, seen_from, seen_to, matched_type, matched_id, last_visit, visits_7d, unique_visitors_7d'),
    all('visit_pull_runs', 'id, la_date, kind, status, window_start, window_end', q => q.eq('kind', 'backfill')),
    all('sales_people', 'id, company_name, opportunity_id, target_id, created_at', q => q.eq('source_kind', 'web_visit').is('archived_at', null)),
    all('microsoft_events', 'id, graph_id, ical_uid, external_domains, start_at, is_cancelled'),
    all('sales_email_messages', 'apollo_message_id, contact_id, reply_class', q => q.eq('replied', true), 'apollo_message_id'),
  ]);
  return { ...touch, opportunities, targets, partners, visits, runs, people, calEvents, replies };
}

export const loadTiers = async (supabase, businessId) => must(await supabase.from('sales_funnel_tiers').select(TIER_COLS).eq('business_id', businessId).order('sort').order('tier'));

export async function loadAccountFunnel(supabase, businessId, { cohort = 'all', now = Date.now() } = {}) {
  const [rows, tiers, last] = await Promise.all([
    loadAccountFunnelRows(supabase, businessId), loadTiers(supabase, businessId),
    supabase.from('sales_funnel_snapshots').select('taken_on, json').eq('business_id', businessId).eq('cohort', SNAPSHOT_COHORT).order('taken_on', { ascending: false }).limit(1).then(must),
  ]);
  const everyone = accountFunnel(rows);
  const companies = cohortOf(everyone, cohort);
  if (!companies) return reply(400, { error: 'cohort must be all, YYYY-MM, or <from>_<to> as YYYY-MM-DD' });
  // Transcript ruling A2 (AUDIT visitor-counts-reconcile R5): no distinct-visitor number leaves the server, and a tier
  // whose rule reads one is hidden, not shown as off. The stored rows and the pure functions keep them.
  const { visitors, ...rollup } = funnelRollup(companies);
  const table = tierTable(companies, tiers);
  const tierOut = { ...table, rows: table.rows.filter(r => !r.pending) };
  const company = ({ aliases, distinct_visitors, ...c }) => { const t = tierOf(c, tiers); return { ...c, tier: t?.tier || null, tier_likelihood_pct: t?.likelihood_pct == null ? null : Number(t.likelihood_pct) }; };
  return reply(200, {
    today: laDateString(new Date(now)), cohort, cohorts: [...new Set(everyone.map(c => c.cohort_month))].sort(), since: FUNNEL_SINCE, visits_since: VISITS_SINCE,
    rollup, tiers: tierOut, suggested_tiers: tiers.length ? [] : SUGGESTED_TIERS.filter(t => !usesPending(t.rule)),
    companies: companies.map(company),
    gaps: funnelGaps(rows, companies, everyone), gap_words: GAP_WORD,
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
  must(await supabase.from('sales_funnel_snapshots').upsert({ business_id: businessId, taken_on, cohort: SNAPSHOT_COHORT, json: { rollup: r.body.rollup, tiers: r.body.tiers } }, { onConflict: 'business_id,taken_on,cohort' }).select('taken_on'));
  return { taken_on, approached: r.body.rollup.approached, tiers: r.body.tiers.rows.length };
}

const ownerOnly = (req, res) => { if (hasRole(req, req.params.businessId, 'owner')) return true; send(res, reply(403, { error: 'Only an owner can change the funnel model' })); return false; };
export async function accountFunnelRoute(req, res) {
  try { send(res, await loadAccountFunnel(getSupabase(), req.params.businessId, { cohort: req.query.cohort ? String(req.query.cohort) : 'all' })); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export async function funnelEmailPreviewRoute(req, res) {
  if (!hasRole(req, req.params.businessId, 'member')) return send(res, reply(403, { error: 'Members only' }));
  try { send(res, await funnelEmailPreview(getSupabase(), req.params.businessId, { cohort: req.query.cohort ? String(req.query.cohort) : 'all', version: req.query.version ? String(req.query.version) : 'internal' })); }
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
