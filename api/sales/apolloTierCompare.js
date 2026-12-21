import { apolloRequest, apolloBalance } from './apolloClient.js';
import { accountLists } from './apolloLists.js';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { normName } from './normName.js';
import { cleanText } from './scrubText.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { loadVisitorMetrics } from './visitorMetrics.js';
import { bareDomain } from '../../src/utils/weeklyTargets.js';
import { itemTrack } from '../../src/utils/visitorTracks.js';

// qualification-score-v2 Stage 4b (rulings 1745) - "Compare with Apollo": the other job's HL Tier per account, read
// beside Prospector's own tier. Prospector's v2 is the grade of record; this is the standing diff, nothing more.
//   The names  rulings 1830 #3: which four Apollo lists and five account fields this reads is the workspace's data,
//              not code. The owner types the nine names (POST goals/visits/tracks/apollo-names); nothing is seeded,
//              and until all nine are typed the read refuses and spends nothing. Saving names drops the stored ids.
//   The read   POST goals/visits/tracks/apollo-compare (Member), on the button only - no scheduler calls this.
//              GET /users/api_profile before and after (the credit delta) + POST /accounts/search over the four tier
//              lists, 100 a page, paged to the end. With no ids on file it first resolves the names with GET /labels
//              + GET /typed_custom_fields (exact name, case ignored) and keeps the ids. DECLARED: at most
//              LOOKUP_CALLS Apollo calls on the LA day of a lookup, MAX_CALLS on any other, 0 credits.
//              6 pages = the after-balance is dropped; 7+ pages, or a page-1 account in none of the four lists (the
//              list filter was ignored) = stop, nothing stored. No write to Apollo.
//   The join   Apollo account id, else organization id, else domain, else normalised name (the Stage 4 report's join).
//   Agreeing   the same tier letter, or (ruling 2) our review track against an Apollo A / B whose reason opens REVIEW.
//   Kept       sales_settings.visitor_filters.apollo_tier_compare (jsonb): { names, ids, day, calls, cap, read_at,
//              scored_on, counts, last_error, tiers: { company_key: "tier|review|weeks|identified" } }. names and ids
//              are both { lists: { A, B, C, NQ }, fields: { tier, reason, weeks, identified, scored_on } }.
//              day + calls + cap is the call ledger. The reason field is read for its opening word alone and never
//              stored: its text can name a sender (ruling 5).
export const STATE_KEY = 'apollo_tier_compare';
export const MAX_CALLS = 7;
export const LOOKUP_CALLS = MAX_CALLS + 2;
const MAX_PAGES = MAX_CALLS - 1;
export const NAMES_NOT_SET = 'names not set';
// The nine things the read needs a name for: [group, key, what the owner is asked for].
export const NAME_SLOTS = [
  ['lists', 'A', 'Tier A list'], ['lists', 'B', 'Tier B list'], ['lists', 'C', 'Tier C list'], ['lists', 'NQ', 'Not-qualified list'],
  ['fields', 'tier', 'Tier field'], ['fields', 'reason', 'Reason field'], ['fields', 'weeks', 'Active weeks field'], ['fields', 'identified', 'Identified people field'], ['fields', 'scored_on', 'Scored-on field'],
];
const NAME_MAX = 120;
const sameName = (a, b) => String(a || '').normalize('NFC').trim().toLowerCase() === String(b || '').normalize('NFC').trim().toLowerCase();
export function cleanNames(body) {
  const out = { lists: {}, fields: {} };
  for (const [group, key] of NAME_SLOTS) out[group][key] = cleanText(String(body?.[group]?.[key] ?? ''), NAME_MAX).trim();
  return out;
}
export const namesSet = names => NAME_SLOTS.every(([group, key]) => !!names?.[group]?.[key]);
// GET /typed_custom_fields -> the account fields (a contact field may carry the same name).
export const accountFields = json => (Array.isArray(json) ? json : Array.isArray(json?.typed_custom_fields) ? json.typed_custom_fields : [])
  .filter(f => f && f.id && (f.modality == null || f.modality === 'account')).map(f => ({ id: String(f.id), name: cleanText(String(f.name || ''), NAME_MAX) }));
// -> { ids } when each of the nine names is exactly one list / one account field, else { stop }.
export function resolveIds(names, { lists, fields }) {
  const ids = { lists: {}, fields: {} }, taken = new Map();
  for (const [group, key, what] of NAME_SLOTS) {
    const kind = group === 'lists' ? 'account list' : 'account field', want = names[group][key];
    const hits = (group === 'lists' ? lists : fields).filter(x => sameName(x.name, want));
    if (hits.length !== 1) return { stop: hits.length ? `Apollo has ${hits.length} ${kind}s named “${want}” (${what})` : `Apollo has no ${kind} named “${want}” (${what})` };
    if (taken.has(`${group}:${hits[0].id}`)) return { stop: `“${want}” is typed for both ${taken.get(`${group}:${hits[0].id}`)} and ${what}` };
    taken.set(`${group}:${hits[0].id}`, what);
    ids[group][key] = hits[0].id;
  }
  return { ids };
}
const inFlight = new Set();
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
// "A – Hot" · "B – Qualified" · "C – Watch" · "NQ" -> A | B | C | NQ.
const fieldTier = v => { const m = /^\s*(NQ|A|B|C)\b/i.exec(String(v || '')); return m ? m[1].toUpperCase() : null; };

export function reduceAccount(a, ids) {
  const f = a.typed_custom_fields || {}, FIELD = ids.fields;
  const tierOf = Object.fromEntries(Object.entries(ids.lists).map(([t, id]) => [id, t]));
  const lists = (a.label_ids || []).map(id => tierOf[id]).filter(Boolean);
  return {
    id: a.id, organization_id: a.organization_id || null, name: a.name || null, domain: bareDomain(a.domain || a.primary_domain), in_lists: lists.length,
    tier: fieldTier(f[FIELD.tier]) || lists[0] || null, review: /^\s*REVIEW/i.test(String(f[FIELD.reason] || '')),
    weeks: num(f[FIELD.weeks]), identified: num(f[FIELD.identified]), scored_on: /^\d{4}-\d{2}-\d{2}/.test(String(f[FIELD.scored_on] || '')) ? String(f[FIELD.scored_on]).slice(0, 10) : null,
  };
}

// ours = { tier, track }; theirs = { tier, review }.
export const sameTier = (ours, theirs) => ours.tier === theirs.tier;
export const tiersAgree = (ours, theirs) => sameTier(ours, theirs) || (ours.track === 'review' && theirs.review && (theirs.tier === 'A' || theirs.tier === 'B'));

// items: the stored qualification items; records: Map('<type>:<id>' -> { domain, account_id, org_id });
// domainOf: company_key -> the visit's own domain. -> Map(company_key -> reduced account) and the unclaimed accounts.
export function joinTiers({ items, records = new Map(), domainOf = () => null, accounts }) {
  const index = f => { const m = new Map(); for (const a of accounts) { const k = f(a); if (k && !m.has(k)) m.set(k, a); } return m; };
  const byId = index(a => a.id), byOrg = index(a => a.organization_id), byDomain = index(a => a.domain), byName = index(a => normName(a.name || ''));
  const matched = new Map(), claimed = new Set();
  for (const i of items) {
    const rec = i.record ? records.get(`${i.record.type}:${i.record.id}`) : null;
    const a = (rec?.account_id && byId.get(rec.account_id)) || (rec?.org_id && byOrg.get(rec.org_id)) || byDomain.get(bareDomain(rec?.domain)) || byDomain.get(bareDomain(domainOf(i.key))) || byName.get(normName(i.name || '')) || byName.get(i.key) || null;
    if (!a || !a.tier) continue;
    matched.set(i.key, a); claimed.add(a.id);
  }
  return { matched, apollo_only: accounts.filter(a => !claimed.has(a.id)).length };
}

const pack = a => [a.tier, a.review ? 1 : 0, a.weeks ?? '', a.identified ?? ''].join('|');
const unpack = s => { const [tier, review, weeks, identified] = String(s).split('|'); return { tier, review: review === '1', weeks: num(weeks), identified: num(identified) }; };
export const compareState = filters => ({ ...((filters || {})[STATE_KEY] || {}) });
// A company's Apollo side from the stored read, with whether it agrees with the tier Prospector holds NOW.
export function apolloOf(state, item) {
  const s = state?.tiers?.[item.key];
  if (!s) return null;
  const theirs = unpack(s);
  return { ...theirs, agrees: tiersAgree({ tier: item.tier, track: itemTrack(item) }, theirs) };
}
export function compareCounts(items, matched) {
  const pairs = items.filter(i => matched.has(i.key)).map(i => [{ tier: i.tier, track: itemTrack(i) }, matched.get(i.key)]);
  const same = pairs.filter(([o, t]) => sameTier(o, t)).length, agree = pairs.filter(([o, t]) => tiersAgree(o, t)).length;
  return { matched: pairs.length, agree, differ: pairs.length - agree, differ_same_letter_only: pairs.length - same };
}
// What the page says about the stored read.
// The day's cap: LOOKUP_CALLS on a day that looks the names up (or already did), MAX_CALLS otherwise.
const capOf = (state, today) => (!state.ids ? LOOKUP_CALLS : state.day === today && state.cap ? state.cap : MAX_CALLS);
export const compareSummary = (state, now = Date.now()) => {
  const today = laDateString(new Date(now)), cap = capOf(state, today);
  return {
    read_at: state.read_at || null, read_on: state.read_at ? laDateString(new Date(state.read_at)) : null, scored_on: state.scored_on || null, counts: state.counts || null,
    calls_left_today: cap - (state.day === today ? state.calls || 0 : 0), max_calls: cap, names_set: namesSet(state.names),
  };
};

// Tests swap these.
export const compareReads = {
  balance: ctx => apolloBalance(ctx),
  lists: async ctx => accountLists(await apolloRequest({ method: 'GET', path: '/labels', ctx })),
  fields: async ctx => accountFields(await apolloRequest({ method: 'GET', path: '/typed_custom_fields', ctx })),
  page: (page, listIds, ctx) => apolloRequest({ method: 'POST', path: '/accounts/search', body: { account_label_ids: listIds, page, per_page: 100 }, ctx }),
  records: async (supabase, businessId) => {
    const all = (table, cols) => selectAllPages(() => supabase.from(table).select(cols).eq('business_id', businessId).order('id'));
    const [opps, targets, partners] = await Promise.all([all('sales_opportunities', 'id, domain, apollo_account_id, apollo_org_id'), all('sales_targets', 'id, domain, apollo_account_id'), all('sales_goals', 'id, company_domain')]);
    return new Map([
      ...opps.map(r => [`employer:${r.id}`, { domain: r.domain, account_id: r.apollo_account_id, org_id: r.apollo_org_id }]),
      ...targets.map(r => [`target:${r.id}`, { domain: r.domain, account_id: r.apollo_account_id, org_id: null }]),
      ...partners.map(r => [`partner:${r.id}`, { domain: r.company_domain, account_id: null, org_id: null }]),
    ]);
  },
};

// Read-modify-write of one key of visitor_filters, on a row read just before the write (the people pull keeps its
// own key in the same jsonb). change = the state as stored now -> the state to store.
async function saveState(supabase, businessId, change) {
  const row = must(await supabase.from('sales_settings').select('visitor_filters').eq('business_id', businessId).maybeSingle());
  const next = change(compareState(row?.visitor_filters));
  must(await supabase.from('sales_settings').upsert({ business_id: businessId, visitor_filters: { ...(row?.visitor_filters || {}), [STATE_KEY]: next }, updated_at: new Date().toISOString() }, { onConflict: 'business_id' }));
  return next;
}

// The owner's nine names. Saving always drops the stored ids, so the next read looks them up again.
export async function saveCompareNames(supabase, { businessId, body }) {
  if (inFlight.has(businessId)) return reply(409, { error: 'A compare with Apollo is running; save the names when it ends' });
  try {
    const names = cleanNames(body);
    const next = await saveState(supabase, businessId, ({ ids, ...cur }) => ({ ...cur, names }));
    return reply(200, { names: next.names, ...compareSummary(next) });
  } catch (e) { return reply(500, { error: `The names were not saved: ${cleanText(String(e.message || 'failed'), 200)}` }); }
}

// -> { ran: false, reason } | { ran: true, calls, credits, read_at, counts } | an error reply (never throws).
export async function runApolloCompare(supabase, { businessId, now = Date.now() }) {
  if (inFlight.has(businessId)) return reply(409, { error: 'A compare with Apollo is already running' });
  inFlight.add(businessId);
  try {
    const today = laDateString(new Date(now));
    const metrics = await loadVisitorMetrics(supabase, businessId);
    const state = compareState(metrics.filters);
    const spent = state.day === today ? state.calls || 0 : 0, cap = capOf(state, today);
    if (!namesSet(state.names)) return reply(200, { ran: false, reason: `Apollo’s list and field ${NAMES_NOT_SET}: the workspace owner types them first`, ...compareSummary(state, now) });
    if (state.read_at && laDateString(new Date(state.read_at)) === today) return reply(200, { ran: false, reason: 'Apollo’s tiers were already read today', ...compareSummary(state, now) });
    if (cap - spent < (state.ids ? 3 : 5)) return reply(200, { ran: false, reason: `Today’s ${cap} Apollo calls for this compare are spent`, ...compareSummary(state, now) });
    const ctx = { callCounter: { count: 0, max: cap - spent }, endpointCounts: {} };
    const accounts = [];
    let before = null, after = null, stop = null, ids = state.ids || null;
    try {
      before = await compareReads.balance(ctx);
      if (!ids) {
        const found = resolveIds(state.names, { lists: await compareReads.lists(ctx), fields: await compareReads.fields(ctx) });
        if (found.stop) stop = found.stop; else ids = found.ids;
      }
      const pageCap = Math.min(MAX_PAGES, ctx.callCounter.max - ctx.callCounter.count);
      for (let page = 1, pages = 1; !stop && page <= pages; page++) {
        const json = await compareReads.page(page, Object.values(ids.lists), ctx);
        const got = (json?.accounts || []).map(a => reduceAccount(a, ids));
        if (page === 1) {
          pages = json?.pagination?.total_pages ?? 1;
          const outside = got.filter(a => !a.in_lists).length;
          if (outside) stop = `${outside} of ${got.length} accounts on page 1 sit in none of the four tier lists (the list filter was not applied)`;
          else if (!got.length) stop = 'the four tier lists came back empty';
          else if (pages > pageCap) stop = `the tier lists run to ${pages} pages; ${pageCap} fit under the ${cap}-call cap`;
        }
        if (!stop) accounts.push(...got);
      }
      if (!stop && ctx.callCounter.count < ctx.callCounter.max) after = await compareReads.balance(ctx);
    } catch (e) { stop = cleanText(String(e.message || 'failed'), 200); }
    const ledger = { day: today, calls: spent + ctx.callCounter.count, cap, ...(ids ? { ids } : {}) };
    if (stop) {
      await saveState(supabase, businessId, cur => ({ ...cur, ...ledger, last_error: stop, last_error_at: new Date(now).toISOString() }));
      console.error('[visits/apollo-compare]', stop);
      return reply(502, { error: `Compare with Apollo stopped: ${stop}`, calls: ctx.callCounter.count });
    }
    const items = [...metrics.qual.values()].filter(i => itemTrack(i));
    const { matched, apollo_only } = joinTiers({ items, records: await compareReads.records(supabase, businessId), domainOf: key => metrics.rowsOf(key).find(r => r.domain)?.domain, accounts });
    const credits = after == null ? null : before - after;
    const counts = { accounts: accounts.length, companies: items.length, ...compareCounts(items, matched), apollo_only, credits };
    const next = await saveState(supabase, businessId, cur => ({ names: cur.names, ...ledger, read_at: new Date(now).toISOString(), scored_on: accounts.map(a => a.scored_on).filter(Boolean).sort().pop() || null, counts, last_error: null, tiers: Object.fromEntries([...matched].map(([key, a]) => [key, pack(a)])) }));
    return reply(200, { ran: true, calls: ctx.callCounter.count, credits, ...compareSummary(next, now) });
  } catch (e) {
    console.error('[visits/apollo-compare]', e.message);
    return reply(500, { error: `Compare with Apollo failed: ${cleanText(String(e.message || 'failed'), 200)}` });
  } finally { inFlight.delete(businessId); }
}

// POST /goals/visits/tracks/apollo-compare (Member)
export async function runApolloCompareRoute(req, res) {
  const r = await runApolloCompare(getSupabase(), { businessId: req.params.businessId });
  res.status(r.status).json(r.body);
}

// POST /goals/visits/tracks/apollo-names (workspace owner)
export async function saveCompareNamesRoute(req, res) {
  if (!hasRole(req, req.params.businessId, 'owner')) { res.status(403).json({ error: 'Only the workspace owner sets the Apollo names' }); return; }
  const r = await saveCompareNames(getSupabase(), { businessId: req.params.businessId, body: req.body?.names });
  res.status(r.status).json(r.body);
}
