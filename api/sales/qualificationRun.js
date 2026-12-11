import { selectAllPages } from '../lib/selectAllPages.js';
import { CODE_VERTICALS } from '../../src/constants/verticals.js';
import { qualify, mergeRules, qualSummary } from './qualification.js';
import { SETTINGS_KEY, mergeSettings, trackingStart } from '../../src/utils/visitorMetrics.js';

// qualification-score-v1 D5 - the qualification pass inside the scores recompute. A record is scored when it has a
// visit row; every visiting company with no record is scored from its visit rows alone into sales_visit_qualifications
// (keyed by company_key), so the tier counts cover every visiting company. One company counts once in the summary.
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const NULL_COLS = { qual_tier: null, qual_points: null, qual_parts: null, qual_reason: null, qual_always_on: null, qual_computed_at: null };

function placeOf(rows) {
  const byNew = [...rows].sort((a, b) => String(b.pulled_on).localeCompare(String(a.pulled_on)));
  const placed = byNew.find(r => r.hq_country);
  return { hq_country: placed?.hq_country || null, size_band: byNew.find(r => r.size_band)?.size_band || null, place_known: !!placed, naics: byNew.find(r => r.naics_codes?.length)?.naics_codes[0] || null };
}

export function qualifyBook({ inputs, visits, settings, verticals: { nameVertical } = CODE_VERTICALS, now = Date.now() }) {
  const rules = mergeRules(settings?.qualification_rules);
  const stamp = new Date(now).toISOString();
  const start = trackingStart(visits, mergeSettings(settings?.visitor_filters?.[SETTINGS_KEY]));
  const rowsByKey = new Map();
  for (const v of visits) { if (!rowsByKey.has(v.company_key)) rowsByKey.set(v.company_key, []); rowsByKey.get(v.company_key).push(v); }
  const byInput = new Map(), items = new Map(), claimed = new Set();
  for (const i of inputs) {
    const key = i.visit?.company_key;
    if (!key || !rowsByKey.has(key)) continue;
    const rows = rowsByKey.get(key);
    const q = qualify({
      name: i.name, kind: i.kind, vertical: i.vertical || nameVertical(i.name, i.kind), industry: i.industry, owner_team: i.owner_team, employees: i.employees,
      ...placeOf(rows), visits: rows, people: i.people,
    }, rules, { now, start });
    byInput.set(`${i.type}:${i.id}`, { ...q, key });
    claimed.add(key);
    if (!i.duplicate_of && !items.has(key)) items.set(key, { name: i.name, tier: q.tier, points: q.points, parts: q.parts, reason: q.gate.reason, always_on: q.always_on, employees: i.employees });
  }
  const siblings = [];
  for (const [key, rows] of rowsByKey) {
    if (claimed.has(key)) continue;
    const name = [...rows].sort((a, b) => String(b.pulled_on).localeCompare(String(a.pulled_on)))[0].company_name;
    const q = qualify({ name, kind: null, vertical: nameVertical(name), owner_team: null, employees: null, ...placeOf(rows), visits: rows, people: [] }, rules, { now, start });
    items.set(key, { name, tier: q.tier, points: q.points, parts: q.parts, reason: q.gate.reason, always_on: q.always_on, employees: null });
    siblings.push({ company_key: key, company_name: name, qual_tier: q.tier, qual_points: q.points, qual_parts: { ...q.parts, why: q.why, company_key: key }, qual_reason: q.gate.reason, qual_always_on: q.always_on, qual_computed_at: stamp, archived_at: null });
  }
  return {
    rules,
    summary: qualSummary([...items.values()]),
    columns(i) {
      const q = byInput.get(`${i.type}:${i.id}`);
      if (!q) return NULL_COLS;
      return { qual_tier: q.tier, qual_points: q.points, qual_parts: { ...q.parts, why: q.why, company_key: q.key }, qual_reason: q.gate.reason, qual_always_on: q.always_on, qual_computed_at: stamp };
    },
    // Upsert the no-record companies; a company that now has a record keeps its sibling row, archived (never deleted).
    async writeSiblings(supabase, businessId) {
      const rows = siblings.map(r => ({ business_id: businessId, ...r }));
      for (let n = 0; n < rows.length; n += 200) must(await supabase.from('sales_visit_qualifications').upsert(rows.slice(n, n + 200), { onConflict: 'business_id,company_key' }).select('company_key'));
      const live = new Set(siblings.map(r => r.company_key));
      const open = await selectAllPages(() => supabase.from('sales_visit_qualifications').select('company_key').eq('business_id', businessId).is('archived_at', null).order('company_key'));
      const gone = open.map(r => r.company_key).filter(k => !live.has(k));
      for (let n = 0; n < gone.length; n += 100) must(await supabase.from('sales_visit_qualifications').update({ archived_at: stamp }).eq('business_id', businessId).in('company_key', gone.slice(n, n + 100)).select('company_key'));
      return { upserted: rows.length, archived: gone.length };
    },
  };
}

// The readers (summary + CSV): record rows from sales_company_scores and the live sibling rows, one item per company.
export async function loadQualItems(supabase, businessId) {
  const [scores, siblings] = await Promise.all([
    selectAllPages(() => supabase.from('sales_company_scores').select('company_type, company_id, components, duplicate_of, qual_tier, qual_points, qual_parts, qual_reason, qual_always_on, qual_computed_at').eq('business_id', businessId).not('qual_tier', 'is', null).order('company_id')),
    selectAllPages(() => supabase.from('sales_visit_qualifications').select('company_key, company_name, qual_tier, qual_points, qual_parts, qual_reason, qual_always_on, qual_computed_at').eq('business_id', businessId).is('archived_at', null).order('company_key')),
  ]);
  const items = new Map();
  for (const s of scores) {
    const key = s.qual_parts?.company_key || `${s.company_type}:${s.company_id}`;
    if (s.duplicate_of || items.has(key)) continue;
    items.set(key, { key, name: s.components?.meta?.name || '', tier: s.qual_tier, points: s.qual_points, parts: s.qual_parts, reason: s.qual_reason, always_on: s.qual_always_on, employees: s.qual_parts?.size?.employees ?? null, computed_at: s.qual_computed_at });
  }
  for (const s of siblings) if (!items.has(s.company_key)) items.set(s.company_key, { key: s.company_key, name: s.company_name, tier: s.qual_tier, points: s.qual_points, parts: s.qual_parts, reason: s.qual_reason, always_on: s.qual_always_on, employees: null, computed_at: s.qual_computed_at });
  return [...items.values()];
}
