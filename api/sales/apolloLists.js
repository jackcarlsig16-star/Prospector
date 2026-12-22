import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { apolloRequest } from './apolloClient.js';
import * as accountsAdapter from './adapters/accounts.js';
import { RECORD_TABLE } from './leadSource.js';
import { normName } from './normName.js';
import { cleanText } from './scrubText.js';
import { laDateString } from './laDate.js';
import { loadVerticals, forgetVerticals } from './verticals.js';
import { forgetFunnel } from './accountFunnelRoutes.js';
import { fillText } from './verticalFill.js';
import { LIST_VIA } from '../../src/constants/verticals.js';
import { bareDomain } from '../../src/utils/weeklyTargets.js';

// category-scorecard-v1 Stage 2 (D6 + Stage 0 rulings 1-6) - MEMBERSHIP FROM APOLLO'S ACCOUNT LISTS, 0 credits.
// The lists are not searched one by one: the daily accounts pull (adapters/accounts.js, paged to the end) keeps each
// account's label_ids, and this step reads them. Its only Apollo call of its own is GET /labels, for the lists' names.
//   A vertical row names the lists it reads (sales_verticals.apollo_label_ids, the owner's choice - nothing is seeded).
//   An account in a mapped list is joined to Prospector's records by Apollo account id, else domain, else normalised
//   name; an account that reaches no record is counted, never created.
//   The record takes vertical = the row's key, vertical_via = 'apollo_list' - over nothing or over a fill, never over a
//   typed value (vertical set, via NULL). One vertical_fill flow event per write (before / after, undone through the
//   record's Activity). A record that left every mapped list keeps its vertical.
//   Several mapped lists on one account: a partner-kind vertical wins over employer-kind ones; two of the same kind =
//   no write, counted "in two lists".
//   On a match the account's organization_id is kept on the employer's own row where the slot is empty.
//   One sales_category_scorecard_events row per run (kind read_lists) is the ledger.
// planListRead is pure; runListRead loads and writes only when apply is true.
const CHUNK = 100;
export const LISTS_MAX_CALLS = accountsAdapter.ACCOUNTS_MAX_PAGES + 2;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const n = v => Number(v).toLocaleString('en-US');

export const accountLists = json => (Array.isArray(json) ? json : Array.isArray(json?.labels) ? json.labels : [])
  .filter(l => l && l.modality === 'accounts' && l.id).map(l => ({ id: String(l.id), name: cleanText(String(l.name || ''), 120), count: Number.isInteger(l.cached_count) ? l.cached_count : null }))
  .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

// verticals: the table's rows (key, kind, archived, apollo_label_ids). -> the writes and the run's counts.
export function planListRead({ accounts = [], verticals = [], labels = [], opportunities = [], targets = [], partners = [], sequenced = [] }) {
  const labelName = new Map(labels.map(l => [l.id, l.name]));
  const rowsOfList = new Map();
  for (const v of verticals) { if (v.archived) continue; for (const id of v.apollo_label_ids || []) { if (!rowsOfList.has(id)) rowsOfList.set(id, []); rowsOfList.get(id).push(v); } }

  const byAccount = new Map(), byDomain = new Map(), byName = new Map();
  const push = (map, key, rec) => { if (!key) return; if (!map.has(key)) map.set(key, []); map.get(key).push(rec); };
  const recs = [
    ...opportunities.filter(r => !r.archived_at).map(r => ({ type: 'employer', r, name: r.organization, domain: r.domain })),
    ...targets.map(r => ({ type: 'target', r, name: r.name, domain: r.domain })),
    ...partners.map(r => ({ type: 'partner', r, name: r.name, domain: r.company_domain })),
  ];
  for (const rec of recs) { push(byAccount, rec.r.apollo_account_id || null, rec); push(byDomain, bareDomain(rec.domain), rec); push(byName, normName(rec.name || '') || null, rec); }
  const match = a => {
    const tiers = [['account_id', byAccount.get(a.id)], ['domain', byDomain.get(bareDomain(a.domain))], ['name', byName.get(normName(a.name || '') || null)]];
    const hit = tiers.find(([, list]) => list && list.length);
    return hit ? { by: hit[0], records: hit[1] } : null;
  };

  const perList = new Map([...rowsOfList.keys()].map(id => [id, { id, name: labelName.get(id) || null, verticals: rowsOfList.get(id).map(v => v.key), accounts: 0, not_in_prospector: 0 }]));
  const counts = { in_lists: 0, matched_by: { account_id: 0, domain: 0, name: 0 }, two_lists: 0, not_in_prospector: 0, kept_typed: 0, unchanged: 0 };
  const chosen = new Map(), clash = new Set(), orgIds = new Map();
  for (const a of accounts) {
    const mapped = (a.label_ids || []).filter(id => rowsOfList.has(id));
    if (!mapped.length) continue;
    counts.in_lists += 1;
    for (const id of mapped) perList.get(id).accounts += 1;
    const rows = [...new Map(mapped.flatMap(id => rowsOfList.get(id).map(v => [v.key, { v, list: id }]))).values()];
    const partnerKind = rows.filter(x => x.v.kind === 'partner');
    const pick = rows.length === 1 ? rows[0] : partnerKind.length === 1 ? partnerKind[0] : null;
    if (!pick) { counts.two_lists += 1; continue; }
    const m = match(a);
    if (!m) { counts.not_in_prospector += 1; for (const id of mapped) perList.get(id).not_in_prospector += 1; continue; }
    counts.matched_by[m.by] += 1;
    for (const rec of m.records) {
      const key = `${rec.type}:${rec.r.id}`;
      if (rec.type === 'employer' && a.organization_id && !rec.r.apollo_org_id && !orgIds.has(rec.r.id)) orgIds.set(rec.r.id, a.organization_id);
      if (clash.has(key)) continue;
      const had = chosen.get(key);
      if (had && had.vertical !== pick.v.key) { chosen.delete(key); clash.add(key); continue; }
      if (!had) chosen.set(key, { type: rec.type, id: rec.r.id, name: rec.name, vertical: pick.v.key, via: LIST_VIA, why: labelName.get(pick.list) || pick.list, was: rec.r.vertical || null, was_via: rec.r.vertical_via || null, by: m.by });
    }
  }
  counts.two_lists += clash.size;
  const writes = [];
  for (const w of chosen.values()) {
    if (w.was && !w.was_via) counts.kept_typed += 1;
    else if (w.was === w.vertical && w.was_via === LIST_VIA) counts.unchanged += 1;
    else writes.push(w);
  }
  const hasAccount = new Set([...byAccount.keys()]);
  const sequencedOut = sequenced.filter(s => !hasAccount.has(s.account_id) && !byName.has(normName(s.name || '') || null)).length;
  return { writes, org_ids: [...orgIds].map(([id, apollo_org_id]) => ({ id, apollo_org_id })), lists: [...perList.values()], counts: { ...counts, lists: rowsOfList.size, sequenced_not_in_prospector: sequencedOut } };
}

export const ledgerLine = (d, at) => `Read ${laDateString(new Date(at))} · ${n(d.lists)} ${d.lists === 1 ? 'list' : 'lists'} · ${n(d.matched)} matched · ${n(d.written)} written`;

// Tests swap these.
export const listReads = {
  records: async (supabase, businessId) => {
    const all = (table, cols, build = q => q) => selectAllPages(() => build(supabase.from(table).select(cols).eq('business_id', businessId)).order('id'));
    const [opportunities, targets, partners, sequenced] = await Promise.all([
      all('sales_opportunities', 'id, organization, apollo_account_id, apollo_org_id, domain, archived_at, vertical, vertical_via'),
      all('sales_targets', 'id, name, apollo_account_id, domain, vertical, vertical_via'),
      all('sales_goals', 'id, name, company_domain, vertical, vertical_via', q => q.eq('goal_type', 'partnership')),
      selectAllPages(() => supabase.from('sales_sequenced_accounts').select('account_id, name').eq('business_id', businessId).order('account_id')),
    ]);
    return { opportunities, targets, partners, sequenced };
  },
  labels: async ctx => accountLists(await apolloRequest({ method: 'GET', path: '/labels', ctx })),
};

// The step ran today (LA) when a read_lists row of today is on file.
export async function listsRanToday(supabase, businessId, now = Date.now()) {
  const last = must(await supabase.from('sales_category_scorecard_events').select('at').eq('business_id', businessId).eq('kind', 'read_lists').order('at', { ascending: false }).limit(1))[0];
  return !!last && laDateString(new Date(last.at)) === laDateString(new Date(now));
}

// accounts: the pull's reduced records (label_ids kept). ctx: the call counter GET /labels counts on. pull: how far
// the accounts pull got (ctx.accountsPull). verticals: a mapping to read instead of the stored one (a dry run only).
export async function runListRead(supabase, { businessId, accounts, ctx, pull = null, apply = true, verticals = null, source = 'sync', origin = 'system', userId = null, now = Date.now() }) {
  if (verticals && apply) throw new Error('a mapping passed in is read dry: nothing is written from it');
  const before = ctx.callCounter.count;
  const [labels, table, records] = await Promise.all([listReads.labels(ctx), verticals ? null : loadVerticals(supabase, businessId), listReads.records(supabase, businessId)]);
  const rows = verticals || table.rows;
  const plan = planListRead({ accounts, verticals: rows, labels, ...records });
  const c = plan.counts, at = new Date(now).toISOString();
  const wrote = { vertical: 0, events: 0, org_ids: 0, names: 0 };

  if (apply) {
    const V = table;
    const groups = new Map();
    for (const w of plan.writes) { const k = `${w.type}|${w.vertical}|${w.was}|${w.was_via}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w); }
    for (const list of groups.values()) {
      const { type, vertical, was, was_via } = list[0];
      for (let i = 0; i < list.length; i += CHUNK) {
        const part = list.slice(i, i + CHUNK), byId = new Map(part.map(w => [w.id, w]));
        // Only a record still in the state the plan read takes the write: a vertical typed since then stays.
        const base = supabase.from(RECORD_TABLE[type]).update({ vertical, vertical_via: LIST_VIA }).eq('business_id', businessId).in('id', part.map(w => w.id));
        const done = must(await (was ? base.eq('vertical', was).eq('vertical_via', was_via) : base.is('vertical', null)).select('id'));
        wrote.vertical += done.length;
        if (!done.length) continue;
        wrote.events += must(await supabase.from('sales_flow_events').insert(done.map(r => { const w = byId.get(r.id); return {
          business_id: businessId, record_type: type, record_id: String(r.id), kind: 'vertical_fill',
          text: cleanText(`${fillText(w, V)}${was ? ` (was ${V.VERTICAL_WORD[was] || was})` : ''}`, 300),
          prev: { vertical: was, vertical_via: was_via }, meta: { source: LIST_VIA, why: w.why, matched_by: w.by, set: { vertical, vertical_via: LIST_VIA } }, by_user: null, at,
        }; })).select('id')).length;
      }
    }
    for (const o of plan.org_ids) wrote.org_ids += must(await supabase.from('sales_opportunities').update({ apollo_org_id: o.apollo_org_id }).eq('business_id', businessId).eq('id', o.id).is('apollo_org_id', null).select('id')).length;
    // The lists' names as last read - display only.
    const nameOf = new Map(labels.map(l => [l.id, l.name]));
    for (const v of rows.filter(r => (r.apollo_label_ids || []).length)) {
      const names = v.apollo_label_ids.map(id => nameOf.get(id) || '');
      if (JSON.stringify(names) === JSON.stringify(v.apollo_label_names || [])) continue;
      wrote.names += must(await supabase.from('sales_verticals').update({ apollo_label_names: names }).eq('business_id', businessId).eq('key', v.key).select('id')).length;
    }
    if (wrote.names) forgetVerticals(supabase, businessId);
    if (wrote.vertical) {
      forgetFunnel(businessId);
      // A vertical moved, so a company's derived channel may have: the stored derived memberships follow (never over a
      // typed row). Its failure is said in the ledger and never fails the read.
      wrote.memberships = await import('./categoryScorecard.js').then(async m => m.syncDerivedChannels(supabase, { businessId, inputs: await m.categoryReads.inputs(supabase, businessId), now })).catch(e => ({ error: String(e.message || e).slice(0, 200) }));
    }
  }

  const matched = c.matched_by.account_id + c.matched_by.domain + c.matched_by.name;
  const detail = {
    source, pages: pull?.pages ?? null, pages_in_apollo: pull?.total_pages ?? null, truncated: !!pull?.truncated, accounts: accounts.length,
    lists: c.lists, in_lists: c.in_lists, matched, matched_by: c.matched_by, written: apply ? wrote.vertical : plan.writes.length, two_lists: c.two_lists,
    not_in_prospector: c.not_in_prospector, sequenced_not_in_prospector: c.sequenced_not_in_prospector, kept_typed: c.kept_typed, unchanged: c.unchanged,
    org_ids_stored: apply ? wrote.org_ids : plan.org_ids.length, ...(wrote.memberships ? { memberships: wrote.memberships } : {}), labels_calls: ctx.callCounter.count - before, main_counter: ctx.callCounter.count, by_list: plan.lists,
  };
  const line = ledgerLine(detail, at);
  if (!apply) return { applied: false, ledger: detail, line, labels, plan };
  const event = must(await supabase.from('sales_category_scorecard_events').insert({ business_id: businessId, kind: 'read_lists', after: { labels }, detail: { ...detail, line }, by_user: userId, origin, at }).select('id, at').single());
  return { applied: true, ledger: detail, line, labels, event };
}

export const latestRead = async (supabase, businessId) => must(await supabase.from('sales_category_scorecard_events').select('id, at, after, detail, origin').eq('business_id', businessId).eq('kind', 'read_lists').order('at', { ascending: false }).limit(1))[0] || null;

// GET goals/category-scorecard/lists (Viewer): the account lists as last read (for the mapping select), each vertical
// row's mapping and the latest ledger.
export async function listsState(supabase, businessId) {
  const [last, table] = await Promise.all([latestRead(supabase, businessId), loadVerticals(supabase, businessId)]);
  const labels = last?.after?.labels || [], mapped = new Set(table.rows.flatMap(v => v.apollo_label_ids || []));
  return reply(200, {
    last_read: last ? { at: last.at, line: last.detail?.line || null, detail: last.detail } : null,
    labels: labels.map(l => ({ ...l, mapped: mapped.has(l.id) })),
    verticals: table.rows.map(v => ({ key: v.key, label: v.label, short_code: v.short_code, kind: v.kind, archived: v.archived, apollo_label_ids: v.apollo_label_ids || [], apollo_label_names: v.apollo_label_names || [], lives_via_channel: v.lives_via_channel ?? null, lives_basis: v.lives_basis ?? null })),
  });
}

// POST goals/category-scorecard/read-lists (Owner) - "Read Apollo lists now" (L7). Today's stored accounts snapshot is
// read when it carries the lists (0 account calls); otherwise the accounts are pulled, on this button's own counter.
export async function readListsNow(supabase, { businessId, userId, now = Date.now(), fetchAccounts = accountsAdapter.fetchRecords }) {
  const ctx = { callCounter: { count: 0, max: LISTS_MAX_CALLS }, endpointCounts: {} };
  const snap = must(await supabase.from('sales_raw_snapshots').select('payload, captured_at').eq('business_id', businessId).eq('entity', 'accounts').order('captured_at', { ascending: false }).limit(1))[0];
  const fresh = snap && laDateString(new Date(snap.captured_at)) === laDateString(new Date(now)) && Array.isArray(snap.payload) && snap.payload.some(a => Array.isArray(a.label_ids));
  const accounts = fresh ? snap.payload : await fetchAccounts(ctx);
  const r = await runListRead(supabase, { businessId, accounts, ctx, pull: fresh ? null : ctx.accountsPull, source: fresh ? 'snapshot' : 'button', origin: 'manual', userId, now });
  return reply(200, { line: r.line, ledger: r.ledger, event: r.event });
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.name === 'CallCapError' ? 429 : 500).json({ error: e.message }); } };
export const listsStateRoute = guard(req => listsState(getSupabase(), req.params.businessId));
export const readListsRoute = guard(req => (hasRole(req, req.params.businessId, 'owner') ? readListsNow(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id }) : reply(403, { error: 'The workspace owner reads the Apollo lists' })));
