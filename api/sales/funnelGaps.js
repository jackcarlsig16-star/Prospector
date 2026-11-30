import { companyJoin, liveVisitRows, visitKeys, FUNNEL_SINCE } from './funnelMath.js';
import { laMonday } from './goalsShared.js';

// audience-funnel-v1 T9 - where the account funnel's own inputs are missing, as five lists, pure over the rows the
// funnel route loaded and the companies accountFunnel made of them (never a second funnel computation).
//   audience_unknown   approached companies with no headcount (partners: no reach) - Fill / Type it
//   touch_unknown      approached companies tied to their touches by name only, + the email rows that land on no record
//   visited_untouched  companies on the site since FUNNEL_SINCE that no approached company answers to - Draft / Add to-do
//   people_no_company  approached companies that are a name only: their emailed people have no record to sit on - Link
//   inconsistent       companies holding a visit row that stores more visitors than visits - read-only
// The first, second, fourth and fifth follow the cohort; visited_untouched is the whole workspace (it has no first touch).
export const GAP_KINDS = ['audience_unknown', 'touch_unknown', 'visited_untouched', 'people_no_company', 'inconsistent'];
export const GAP_WORD = {
  audience_unknown: 'Audience unknown', touch_unknown: 'Touch unknown', visited_untouched: 'Visited, never touched',
  people_no_company: 'People without a company', inconsistent: 'Inconsistent visits',
};
const row = c => ({ key: c.key, type: c.type, id: c.id, name: c.name, first_touch: c.first_touch, people_emailed: c.people_emailed });

export function funnelGaps(rows, companies, everyone = companies) {
  const { delivered = [], visits = [], runs = [], targets = [], opportunities = [] } = rows;
  const { companyOf } = companyJoin(rows);
  const oppIds = new Set(opportunities.map(o => o.id));
  const employerOf = new Map(targets.filter(t => t.employer_id && oppIds.has(t.employer_id)).map(t => [`target:${t.id}`, `employer:${t.employer_id}`]));
  const canon = key => employerOf.get(key) || key;
  const touched = new Set(everyone.flatMap(c => c.aliases));

  const site = new Map();
  for (const v of liveVisitRows(visits, runs)) {
    if (v.day < FUNNEL_SINCE) continue;
    const s = site.get(v.company_key) || { company_key: v.company_key, name: v.company_name || v.company_key, type: null, id: null, visit_id: v.id, last_visit: null, weeks: new Set(), noise: true, touched: false, day: '' };
    if (visitKeys(v).map(canon).some(k => touched.has(k))) s.touched = true;
    if (v.matched_type && v.matched_id) { const [type, id] = canon(`${v.matched_type}:${v.matched_id}`).split(':'); s.type = type; s.id = id; }
    if (!v.noise_reason) s.noise = false;
    if (v.day >= s.day) { s.day = v.day; s.visit_id = v.id; s.name = v.company_name || s.name; }
    const last = v.last_visit || v.day;
    if (!s.last_visit || last > s.last_visit) s.last_visit = last;
    s.weeks.add(laMonday(v.day));
    site.set(v.company_key, s);
  }
  const untouched = [...site.values()].filter(s => !s.touched)
    .map(s => ({ company_key: s.company_key, name: s.name, type: s.type, id: s.id, visit_id: s.visit_id, last_visit: s.last_visit, visit_weeks: s.weeks.size, noise: s.noise }))
    .sort((a, b) => Number(a.noise) - Number(b.noise) || b.visit_weeks - a.visit_weeks || String(b.last_visit).localeCompare(String(a.last_visit)) || a.name.localeCompare(b.name));

  const lists = {
    audience_unknown: companies.filter(c => (c.type === 'partner' ? !c.partner_reach : !c.employees)).map(c => ({ ...row(c), partner: c.type === 'partner' })),
    touch_unknown: companies.filter(c => !c.touch_by_id).map(row),
    visited_untouched: untouched,
    people_no_company: companies.filter(c => c.type === 'name').map(row).sort((a, b) => b.people_emailed - a.people_emailed || a.name.localeCompare(b.name)),
    inconsistent: companies.filter(c => c.inconsistent).map(c => ({ ...row(c), visit_weeks: c.visit_weeks, last_visit: c.last_visit })),
  };
  const counts = Object.fromEntries(GAP_KINDS.map(k => [k, lists[k].length]));
  return {
    since: FUNNEL_SINCE, lists, counts, total: GAP_KINDS.reduce((n, k) => n + counts[k], 0),
    email_rows_no_record: delivered.filter(d => { const c = companyOf(d); return !c || !c.id; }).length,
    visited_untouched_noise: untouched.filter(s => s.noise).length,
  };
}
