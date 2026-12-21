import { selectAllPages } from '../lib/selectAllPages.js';
import { getSupabase } from './goalsShared.js';
import { loadQualItems } from './qualificationRun.js';
import { SETTINGS_KEY, mergeSettings, trackingStart, companyFigures, notCountedReason, pageViewsInWeek, PAGE_VIEWS_TOTAL_COL, footnote, GLOSSARY } from '../../src/utils/visitorMetrics.js';

// FIX daily-visitor-email-accuracy-v1 R7 - the loader beside the definitions (src/utils/visitorMetrics.js): the one
// place that reads the stored Apollo totals for display. Every surface gets a company's figures from figuresOf().
//   settings     sales_settings.visitor_filters.visitor_metrics merged over the code defaults (R9; exclusions R10)
//   start        the tracking start, computed from every stored weekly bucket (never a constant)
//   last_added   the newest day a person was filed from the Apollo visitor list - the identified-people source
//   qual         the stored qualification per company_key (R1 / R2): identified people, always-on, the gate reason
export const VISIT_COLS = `id, company_key, domain, pulled_on, seen_to, first_visit, last_visit, visits_7d, weekly, ${PAGE_VIEWS_TOTAL_COL}`;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };

export async function loadVisitorMetrics(supabase, businessId) {
  const [rows, settingsRow, lastPerson, qualItems] = await Promise.all([
    selectAllPages(() => supabase.from('web_visits').select(VISIT_COLS).eq('business_id', businessId).order('id')),
    supabase.from('sales_settings').select('visitor_filters').eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('sales_people').select('created_at').eq('business_id', businessId).eq('source_kind', 'web_visit').is('archived_at', null).order('created_at', { ascending: false }).limit(1).then(must),
    loadQualItems(supabase, businessId),
  ]);
  const settings = mergeSettings(settingsRow?.visitor_filters?.[SETTINGS_KEY]);
  const byKey = new Map();
  for (const r of rows) { if (!byKey.has(r.company_key)) byKey.set(r.company_key, []); byKey.get(r.company_key).push(r); }
  const qual = new Map(qualItems.map(i => [i.key, i]));
  const start = trackingStart(rows, settings);
  const lastAdded = lastPerson[0]?.created_at ? String(lastPerson[0].created_at).slice(0, 10) : null;
  const notCounted = key => notCountedReason(qual.get(key)?.reason || null, { company_key: key, domain: byKey.get(key)?.find(r => r.domain)?.domain || null }, settings);
  return {
    settings, filters: settingsRow?.visitor_filters || {}, start, last_added: lastAdded, qual, notCounted, rowsOf: key => byKey.get(key) || [],
    // The ONE visiting-company test over a caller's own window (inWindow = a test on a pull's day): counted, and page
    // views added on a pull in it. The gauge, Home and the Funnel run the same pageViewsInWeek over their weeks.
    visiting: (key, inWindow) => !notCounted(key) && pageViewsInWeek(byKey.get(key) || [], inWindow) > 0,
    figuresOf: (key, { asOf = null } = {}) => companyFigures(byKey.get(key) || [], { start, identified: qual.get(key)?.parts?.people?.count ?? 0, alwaysOn: !!qual.get(key)?.always_on, asOf }),
    excluded: [...byKey.keys()].filter(k => String(notCounted(k) || '').startsWith('excluded')).length,
    footnote() { return footnote({ start, lastAdded, excluded: this.excluded }, settings); },
  };
}

// GET /goals/visitor-metrics (Viewer) - the footnote and glossary a page shows beside any page-view or identified-people
// figure. The start needs every stored bucket, so the answer is kept for an hour per workspace.
const TTL_MS = 60 * 60e3;
const cache = new Map();
export async function visitorMetricsBody(supabase, businessId) {
  const hit = cache.get(businessId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.body;
  const m = await loadVisitorMetrics(supabase, businessId);
  const body = { start: m.start, last_added: m.last_added, excluded: m.excluded, footnote: m.footnote(), glossary: GLOSSARY.filter(g => g.shown !== false).map(g => ({ term: g.term, means: g.means })) };
  cache.set(businessId, { at: Date.now(), body });
  return body;
}
export async function visitorMetricsRoute(req, res) {
  try { res.status(200).json(await visitorMetricsBody(getSupabase(), req.params.businessId)); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
