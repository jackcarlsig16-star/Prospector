import { selectAllPages } from '../lib/selectAllPages.js';
import { touchIndex, summarize, keyOfRecord, RECORD_TYPES } from './touches.js';
import { visitorMetricsBody, VISIT_COLS } from './visitorMetrics.js';
import { inWeek } from '../../src/utils/weeklyTargets.js';
import { notCountedReason, pageViewsInWeek, companyFigures, visitingWhy } from '../../src/utils/visitorMetrics.js';
import { DEFAULT_RULES } from './qualification.js';
import { trackFlag } from '../../src/utils/visitorTracks.js';

// home-top-visiting-v1 (H27-H37) + dashboard-rev-v1 D3 - Home › Overview's "Visiting companies this week": every
// visiting company of the running week (the High-intent lives gauge's own test, so n here = that gauge's
// visiting_companies) with its stored tier: A, B, C, NQ, then the untiered, each by page views.
// It rides the Monday read (inputs = weeklyTargets' read set): no second pass over the funnel tables. What it adds is
// those companies' own pull rows (active weeks need the weekly buckets) and their records' owners.
// No person's name, address or phone is read here: identified people is the stored count.
const TIER_RANK = { A: 0, B: 1, C: 2, NQ: 3 }, UNTIERED = 4;
// Keys per .in(): a list this long stays inside a GET's URL.
const CHUNK = 100;
const chunks = list => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));
const BANDS = { min: DEFAULT_RULES.gate.min_employees, largeOver: DEFAULT_RULES.points.size.large_over };
const OWNER_TABLE = { employer: 'sales_opportunities', target: 'sales_targets', partner: 'sales_goals' };
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const newestFirst = (a, b) => String(b.pulled_on).localeCompare(String(a.pulled_on));

// Pure: -> { n, picked (every visiting company of the week, ranked), last_pull }.
export function rankVisiting(inputs, weekStart) {
  const { rows, qualItems = [], visitorSettings } = inputs;
  const here = d => inWeek(d, weekStart);
  const qual = new Map(qualItems.map(i => [i.key, i]));
  const byKey = new Map(); let lastPull = null;
  for (const r of rows.visits || []) {
    if (!byKey.has(r.company_key)) byKey.set(r.company_key, []);
    byKey.get(r.company_key).push(r);
    if (r.pulled_on && (!lastPull || String(r.pulled_on) > lastPull)) lastPull = String(r.pulled_on).slice(0, 10);
  }
  const visiting = [];
  for (const [key, list] of byKey) {
    const q = qual.get(key) || null;
    if (notCountedReason(q?.reason || null, { company_key: key, domain: list.find(r => r.domain)?.domain || null }, visitorSettings)) continue;
    const views = pageViewsInWeek(list, here);
    if (!views) continue;
    const pulls = [...list].sort(newestFirst), matched = pulls.find(r => RECORD_TYPES.includes(r.matched_type) && r.matched_id);
    visiting.push({
      company_key: key, name: pulls[0].company_name || q?.name || 'Unnamed company', tier: q?.tier || null, flag: trackFlag(q), size: q?.parts?.size || null, page_views: views,
      identified: Number(q?.parts?.people?.count) || 0, always_on: !!q?.always_on, record: matched ? { type: matched.matched_type, id: matched.matched_id } : null,
    });
  }
  const rank = v => TIER_RANK[v.tier] ?? UNTIERED;
  const picked = visiting.sort((a, b) => rank(a) - rank(b) || b.page_views - a.page_views || a.name.localeCompare(b.name));
  return { n: visiting.length, picked, last_pull: lastPull };
}

export async function loadTopVisiting(supabase, businessId, { inputs, weekStart }) {
  const { n, picked, last_pull } = rankVisiting(inputs, weekStart);
  if (!picked.length) return { week_start: weekStart, n, rows: [], last_pull };
  const ids = type => picked.filter(p => p.record?.type === type).map(p => p.record.id);
  const [metrics, visits, ...owned] = await Promise.all([
    visitorMetricsBody(supabase, businessId),
    Promise.all(chunks(picked.map(p => p.company_key)).map(keys => selectAllPages(() => supabase.from('web_visits').select(VISIT_COLS).eq('business_id', businessId).in('company_key', keys).order('id')))),
    ...RECORD_TYPES.flatMap(type => chunks(ids(type)).map(part => supabase.from(OWNER_TABLE[type]).select('id, owner_user_id').eq('business_id', businessId).in('id', part).then(must))),
  ]);
  const ownerOf = new Map(owned.flat().map(r => [r.id, r.owner_user_id || null]));
  const pullsOf = new Map();
  for (const v of visits.flat()) { if (!pullsOf.has(v.company_key)) pullsOf.set(v.company_key, []); pullsOf.get(v.company_key).push(v); }
  const touches = touchIndex(inputs.rows);
  return {
    week_start: weekStart, n, last_pull,
    rows: picked.map(p => {
      const figures = companyFigures(pullsOf.get(p.company_key) || [], { start: metrics.start, identified: p.identified, alwaysOn: p.always_on });
      return {
        company_key: p.company_key, name: p.name, tier: p.tier, flag: p.flag, why: visitingWhy({ size: p.size, active_weeks: figures.active_weeks, weeks_total: figures.weeks_total, identified: p.identified }, BANDS), page_views: p.page_views, active_weeks: figures.active_weeks, weeks_total: figures.weeks_total, identified: p.identified,
        record: p.record, owner_user_id: p.record ? ownerOf.get(p.record.id) ?? null : null, touches: summarize(touches.get(keyOfRecord(p.record || { name: p.name })) || null).count,
      };
    }),
  };
}
