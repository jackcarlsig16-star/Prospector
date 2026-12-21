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
//              not code. The owner types the nine names (POST goals/visits/tracks/apollo-names); nothing is seeded.
//   The lookup rulings 1930 #2: SAVING the nine names looks them up at once - GET /labels + GET /typed_custom_fields
//              (exact name, case ignored) - and answers "found n of 9" with each name not found. DECLARED:
//              LOOKUP_CALLS Apollo calls a save, LOOKUPS_A_DAY saves an LA day, 0 credits. The ids are kept only
//              when every name is found; until then the read refuses and spends nothing. Fewer than nine names
//              typed = saved, no call. /typed_custom_fields is deprecated and may refuse the key: when it cannot be
//              read and the four lists are found, the ids are the lists alone and the read runs on list membership
//              (found.fields_readable false: no REVIEW bit, no weeks, no people count).
//   The read   POST goals/visits/tracks/apollo-compare (Member), on the button only - no scheduler calls this.
//              GET /users/api_profile before and after (the credit delta) + POST /accounts/search over the four tier
//              lists, 100 a page, paged to the end. DECLARED: at most MAX_CALLS Apollo calls an LA day, 0 credits.
//              6 pages = the after-balance is dropped; 7+ pages, or a page-1 account in none of the four lists (the
//              list filter was ignored, or the ids went stale: the owner saves the names again) = stop, nothing
//              stored. No write to Apollo.
//   The join   Apollo account id, else organization id, else domain, else normalised name (the Stage 4 report's join).
//   Agreeing   the same tier letter, or (ruling 2) our review track against an Apollo A / B whose reason opens REVIEW.
//   Kept       sales_settings.visitor_filters.apollo_tier_compare (jsonb): { names, ids, found, lookup, day, calls,
//              read_at, scored_on, counts, last_error, tiers: { company_key: "tier|review|weeks|identified" } }.
//              names and ids are both { lists: { A, B, C, NQ }, fields: { tier, reason, weeks, identified,
//              scored_on } }; found = { n, of, missing: [words], fields_readable }. day + calls is the read's call
//              ledger, lookup = { day, saves, calls } the lookup's. The reason field is read for its opening word
//              alone and never stored: its text can name a sender (ruling 5).
export const STATE_KEY = 'apollo_tier_compare';
export const MAX_CALLS = 7;
export const LOOKUP_CALLS = 2;
export const LOOKUPS_A_DAY = 3;
const MAX_PAGES = MAX_CALLS - 1;
export const NAMES_NOT_SET = 'names not set';
export const NAMES_NOT_FOUND = 'names not all found';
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
// A name is found when it is exactly one list / one account field. fields = null: the fields could not be read.
// -> { ids, found: { n, of, missing, fields_readable } }; ids is null unless every name that could be read is found.
export function resolveIds(names, { lists, fields }) {
  const ids = { lists: {}, fields: {} }, taken = new Map(), missing = [];
  let n = 0;
  for (const [group, key, what] of NAME_SLOTS) {
    if (group === 'fields' && !fields) continue;
    const kind = group === 'lists' ? 'account list' : 'account field', want = names[group][key];
    const hits = (group === 'lists' ? lists : fields).filter(x => sameName(x.name, want));
    if (hits.length !== 1) { missing.push(hits.length ? `${what}: Apollo has ${hits.length} ${kind}s named “${want}”` : `${what}: Apollo has no ${kind} named “${want}”`); continue; }
    if (taken.has(`${group}:${hits[0].id}`)) { missing.push(`${what}: “${want}” is also typed for ${taken.get(`${group}:${hits[0].id}`)}`); continue; }
    taken.set(`${group}:${hits[0].id}`, what);
    ids[group][key] = hits[0].id;
    n += 1;
  }
  const wanted = NAME_SLOTS.filter(([group]) => group === 'lists' || fields).length;
  return { ids: n === wanted ? ids : null, found: { n, of: NAME_SLOTS.length, missing, fields_readable: !!fields } };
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
// What the page says about the stored read. ready = the ids are on file, so the read can run.
const lookupsOn = (state, today) => (state.lookup?.day === today ? state.lookup : { saves: 0, calls: 0 });
export const compareSummary = (state, now = Date.now()) => {
  const today = laDateString(new Date(now));
  return {
    read_at: state.read_at || null, read_on: state.read_at ? laDateString(new Date(state.read_at)) : null, scored_on: state.scored_on || null, counts: state.counts || null,
    calls_left_today: MAX_CALLS - (state.day === today ? state.calls || 0 : 0), max_calls: MAX_CALLS, names_set: namesSet(state.names),
    found: state.found || null, ready: !!state.ids, lookup_calls: LOOKUP_CALLS, lookups_left_today: LOOKUPS_A_DAY - lookupsOn(state, today).saves,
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

// The owner's nine names: saved, then looked up at once. A save always drops the ids and the count found before it.
export async function saveCompareNames(supabase, { businessId, body, now = Date.now() }) {
  if (inFlight.has(businessId)) return reply(409, { error: 'Apollo is being read for this compare; save the names when it ends' });
  inFlight.add(businessId);
  try {
    const names = cleanNames(body), today = laDateString(new Date(now));
    const fresh = ({ ids, found, ...cur }) => ({ ...cur, names });
    if (!namesSet(names)) {
      const next = await saveState(supabase, businessId, fresh);
      return reply(200, { names: next.names, ...compareSummary(next, now) });
    }
    const row = must(await supabase.from('sales_settings').select('visitor_filters').eq('business_id', businessId).maybeSingle());
    const spent = lookupsOn(compareState(row?.visitor_filters), today);
    if (spent.saves >= LOOKUPS_A_DAY) return reply(429, { error: `Today’s ${LOOKUPS_A_DAY} lookups of the Apollo names are spent; the names were not saved` });
    const ctx = { callCounter: { count: 0, max: LOOKUP_CALLS }, endpointCounts: {} };
    let lists = null, fields = null, failed = null;
    try { lists = await compareReads.lists(ctx); } catch (e) { failed = cleanText(String(e.message || 'failed'), 200); }
    if (lists) try { fields = await compareReads.fields(ctx); } catch (e) { console.error('[visits/apollo-names] fields not readable:', e.message); }
    const lookup = { day: today, saves: spent.saves + 1, calls: (spent.calls || 0) + ctx.callCounter.count };
    if (failed) {
      await saveState(supabase, businessId, cur => ({ ...fresh(cur), lookup }));
      console.error('[visits/apollo-names]', failed);
      return reply(502, { error: `The names were saved, but Apollo’s lists could not be read: ${failed}`, calls: ctx.callCounter.count });
    }
    const { ids, found } = resolveIds(names, { lists, fields });
    const next = await saveState(supabase, businessId, cur => ({ ...fresh(cur), found, lookup, ...(ids ? { ids } : {}) }));
    return reply(200, { names: next.names, calls: ctx.callCounter.count, ...compareSummary(next, now) });
  } catch (e) { return reply(500, { error: `The names were not saved: ${cleanText(String(e.message || 'failed'), 200)}` }); }
  finally { inFlight.delete(businessId); }
}

// -> { ran: false, reason } | { ran: true, calls, credits, read_at, counts } | an error reply (never throws).
export async function runApolloCompare(supabase, { businessId, now = Date.now() }) {
  if (inFlight.has(businessId)) return reply(409, { error: 'A compare with Apollo is already running' });
  inFlight.add(businessId);
  try {
    const today = laDateString(new Date(now));
    const metrics = await loadVisitorMetrics(supabase, businessId);
    const state = compareState(metrics.filters);
    const spent = state.day === today ? state.calls || 0 : 0, cap = MAX_CALLS;
    if (!namesSet(state.names)) return reply(200, { ran: false, reason: `Apollo’s list and field ${NAMES_NOT_SET}: the workspace owner types them first`, ...compareSummary(state, now) });
    if (!state.ids) return reply(200, { ran: false, reason: `Apollo’s list and field ${NAMES_NOT_FOUND}: the workspace owner saves them again`, ...compareSummary(state, now) });
    if (state.read_at && laDateString(new Date(state.read_at)) === today) return reply(200, { ran: false, reason: 'Apollo’s tiers were already read today', ...compareSummary(state, now) });
    if (cap - spent < 3) return reply(200, { ran: false, reason: `Today’s ${cap} Apollo calls for this compare are spent`, ...compareSummary(state, now) });
    const ctx = { callCounter: { count: 0, max: cap - spent }, endpointCounts: {} };
    const accounts = [];
    const ids = state.ids;
    let before = null, after = null, stop = null;
    try {
      before = await compareReads.balance(ctx);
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
    const ledger = { day: today, calls: spent + ctx.callCounter.count };
    if (stop) {
      await saveState(supabase, businessId, cur => ({ ...cur, ...ledger, last_error: stop, last_error_at: new Date(now).toISOString() }));
      console.error('[visits/apollo-compare]', stop);
      return reply(502, { error: `Compare with Apollo stopped: ${stop}`, calls: ctx.callCounter.count });
    }
    const items = [...metrics.qual.values()].filter(i => itemTrack(i));
    const { matched, apollo_only } = joinTiers({ items, records: await compareReads.records(supabase, businessId), domainOf: key => metrics.rowsOf(key).find(r => r.domain)?.domain, accounts });
    const credits = after == null ? null : before - after;
    const counts = { accounts: accounts.length, companies: items.length, ...compareCounts(items, matched), apollo_only, credits };
    const next = await saveState(supabase, businessId, cur => ({ ...cur, ...ledger, read_at: new Date(now).toISOString(), scored_on: accounts.map(a => a.scored_on).filter(Boolean).sort().pop() || null, counts, last_error: null, tiers: Object.fromEntries([...matched].map(([key, a]) => [key, pack(a)])) }));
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
