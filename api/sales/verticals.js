import { DEFAULT_VERTICALS, CODE_VERTICALS, verticalTable } from '../../src/constants/verticals.js';
import { selectAllPages } from '../lib/selectAllPages.js';

// owners-and-verticals-v1 V1 - the ONE loader of a workspace's verticals. Every server read of a vertical (the funnel,
// the plan, the campaigns, the fills, the company panel) takes its table from here; no screen keeps a list of its own.
// First read of a workspace with no row: the default set (src/constants/verticals.js - the code table's own rows, with
// Education and Rental rewards) is copied in, each row with a 'default' event. Nothing else is ever written here.
// One table per workspace per VERTICALS_MEMO_MS in this server process, dropped by every vertical write.
export const VERTICALS_MEMO_MS = 10 * 60e3;
export const VERTICALS_PENDING_ERROR = 'Run supabase/migrations/20261215_owners_and_verticals_v1.sql first (the vertical and owner tables are not set up)';
export const verticalsMissing = e => ['42P01', 'PGRST205'].includes(e?.code) || /sales_(verticals|vertical_owners|responsibility_owners|owner_events|vertical_events)/.test(String(e?.message || ''));
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };
const memo = new WeakMap();
const cache = supabase => { if (!memo.has(supabase)) memo.set(supabase, new Map()); return memo.get(supabase); };
export const forgetVerticals = (supabase, businessId) => cache(supabase).delete(businessId);

const rowOf = r => ({ id: r.id, key: r.key, label: r.label, short_code: r.short_code || null, code_source: r.code_source, kind: r.kind, play: r.play || null, promise: r.promise ?? null, fit: r.fit ?? null,
  rules: r.rules_json || {}, sort: r.sort, archived: !!r.archived_at, archived_at: r.archived_at || null, updated_at: r.updated_at,
  apollo_label_ids: r.apollo_label_ids || [], apollo_label_names: r.apollo_label_names || [], lives_via_channel: r.lives_via_channel == null ? null : Number(r.lives_via_channel), lives_basis: r.lives_basis || null, channel_key: r.channel_key || null });
const read = (supabase, businessId) => selectAllPages(() => supabase.from('sales_verticals').select('*').eq('business_id', businessId).order('sort').order('key'));

async function build(supabase, businessId, now) {
  let rows;
  try { rows = await read(supabase, businessId); } catch (e) { if (verticalsMissing(e)) return CODE_VERTICALS; throw e; }
  if (!rows.length) {
    const at = new Date(now).toISOString();
    // Two first reads at once: the key is unique per workspace, so the second copies nothing.
    const made = must(await supabase.from('sales_verticals').upsert(DEFAULT_VERTICALS.map((d, i) => ({ business_id: businessId, key: d.key, label: d.label, short_code: d.short_code, code_source: d.code_source || 'standard', kind: d.kind, rules_json: d.rules, sort: i, created_at: at, updated_at: at })),
      { onConflict: 'business_id,key', ignoreDuplicates: true }).select('id, key, label, short_code, kind'));
    if (made.length) must(await supabase.from('sales_vertical_events').insert(made.map(v => ({ business_id: businessId, vertical_id: v.id, kind: 'default', after: { key: v.key, label: v.label, short_code: v.short_code, kind: v.kind }, origin: 'system', at }))).select('id'));
    rows = await read(supabase, businessId);
  }
  return verticalTable(rows.map(rowOf));
}

export function loadVerticals(supabase, businessId, { now = Date.now() } = {}) {
  const c = cache(supabase), hit = c.get(businessId);
  if (hit && now - hit.at < VERTICALS_MEMO_MS) return hit.table;
  const table = build(supabase, businessId, now);
  c.set(businessId, { at: now, table });
  table.catch(() => c.delete(businessId));
  return table;
}
