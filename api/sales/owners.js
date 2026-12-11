import { loadVerticals, verticalsMissing } from './verticals.js';

// owners-and-verticals-v1 V2 - who leads what, as every reader takes it. A vertical has ONE lead and any number of
// support members; so has each of the eight responsibilities (a fixed code table of keys - the labels are a settings
// value the owner may change). A vertical or a responsibility with no row is unassigned. Nothing here writes.
export const RESPONSIBILITIES = ['inbound_visitors', 'outbound', 'brokers_consultants', 'marketplaces_peos', 'credit_unions_banks', 'real_estate', 'government', 'partner_intros'];
export const RESPONSIBILITY_WORD = { inbound_visitors: 'Inbound visitors', outbound: 'Outbound', brokers_consultants: 'Brokers & consultants', marketplaces_peos: 'Marketplaces & PEOs', credit_unions_banks: 'Credit unions & banks', real_estate: 'Real estate', government: 'Government', partner_intros: 'Partner intros' };
export const OWNER_ROLES = ['lead', 'support'];
export const INITIALS = /^[A-Z]{2,4}$/;
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };
const settingsMissing = e => ['42703', 'PGRST204'].includes(e?.code) || /owner_initials|responsibility_labels/.test(String(e?.message || ''));

// { JC: <user id> } as Settings › Owners holds it. Initials that are not on the map belong to nobody yet.
export async function loadOwnerSettings(supabase, businessId) {
  const r = await supabase.from('sales_settings').select('owner_initials, responsibility_labels').eq('business_id', businessId).maybeSingle();
  if (r.error) { if (settingsMissing(r.error)) return { initials: {}, labels: {} }; throw new Error(r.error.message); }
  const map = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { initials: Object.fromEntries(Object.entries(map(r.data?.owner_initials)).filter(([k, v]) => INITIALS.test(k) && typeof v === 'string')), labels: map(r.data?.responsibility_labels) };
}
export const loadInitials = async (supabase, businessId) => (await loadOwnerSettings(supabase, businessId)).initials;

const setOf = rows => ({ lead: rows.find(r => r.role === 'lead')?.user_id || null, support: rows.filter(r => r.role === 'support').map(r => r.user_id).sort() });
// -> { verticals (the table), byVertical: Map vertical id -> { lead, support }, byResponsibility: Map key -> the same,
//      initials, labels }. A table that is not there yet (the migration has not run) reads as "nobody leads anything".
export async function loadOwners(supabase, businessId) {
  const verticals = await loadVerticals(supabase, businessId);
  const read = async table => { const r = await supabase.from(table).select('*').eq('business_id', businessId); if (r.error && verticalsMissing(r.error)) return []; return must(r); };
  const [v, r, settings] = await Promise.all([read('sales_vertical_owners'), read('sales_responsibility_owners'), loadOwnerSettings(supabase, businessId)]);
  const group = (rows, key) => { const m = new Map(); for (const x of rows) { if (!m.has(x[key])) m.set(x[key], []); m.get(x[key]).push(x); } return new Map([...m].map(([k, list]) => [k, setOf(list)])); };
  return { verticals, byVertical: group(v, 'vertical_id'), byResponsibility: group(r, 'key'), ...settings };
}
// Map vertical key -> the lead's user id (the plan's lines, the hub).
export async function loadLeads(supabase, businessId) {
  const o = await loadOwners(supabase, businessId);
  return new Map(o.verticals.rows.filter(row => o.byVertical.get(row.id)?.lead).map(row => [row.key, o.byVertical.get(row.id).lead]));
}
