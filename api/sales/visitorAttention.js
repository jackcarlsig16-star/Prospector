import { getSupabase, laMonday, addDays } from './goalsShared.js';
import { recentAccountFunnel } from './accountFunnelRoutes.js';
import { loadThresholds } from './campaignRoutes.js';

// campaign-tracking-v1 Stage 2b.2 K9 - the visitors nobody answered, read off the account funnel's own body (its
// companies and its "visited, never touched" gap) - no second funnel, no second visit rule.
//   never    a matched, non-noise record that visited inside the window and that we have never approached
//   since    an approached company whose last visit is after our last touch, and that touch is `days` old or older
//   within   the 48-hour measure: of the records that visited this week, the ones we touched on or after that visit
//            and no more than `days` later ("contacted within 48 h · n of m this week")
// The window and the days are the owner's two Settings rows (visitor_window_days, visitor_untouched_days).
export const ATTENTION_KINDS = ['visited_never', 'visited_since'];
const rec = r => ({ key: `${r.type}:${r.id}`, type: r.type, id: r.id, name: r.name, last_visit: r.last_visit, last_touch: r.last_touch || null });
export function visitorAttention({ companies = [], untouched = [], today, windowDays, untouchedDays }) {
  const from = addDays(today, -windowDays), stale = addDays(today, -untouchedDays), monday = laMonday(today);
  const day = v => String(v || '').slice(0, 10);
  const never = untouched.filter(s => !s.noise && s.id && day(s.last_visit) >= from).map(rec);
  const visitedAfter = companies.filter(c => c.id && c.last_visit && day(c.last_visit) > c.last_touch);
  const since = visitedAfter.filter(c => c.last_touch <= stale).map(rec);
  const week = [...untouched.filter(s => !s.noise && s.id && day(s.last_visit) >= monday).map(s => ({ visit: day(s.last_visit), touch: null })), ...companies.filter(c => c.id && c.last_visit && day(c.last_visit) >= monday).map(c => ({ visit: day(c.last_visit), touch: c.last_touch }))];
  const answered = week.filter(w => w.touch && w.touch >= w.visit && w.touch <= addDays(w.visit, untouchedDays)).length;
  const hours = untouchedDays * 24;
  return {
    window_days: windowDays, untouched_days: untouchedDays,
    visited_never: { n: never.length, title: `Visited, never approached · ${never.length} in ${windowDays} days`, rows: never },
    visited_since: { n: since.length, title: `Visited since our last touch, untouched ≥ ${untouchedDays} ${untouchedDays === 1 ? 'day' : 'days'} · ${since.length}`, rows: since },
    within: { n: answered, of: week.length, hours, week_start: monday, words: `contacted within ${hours} h · ${answered} of ${week.length} this week` },
  };
}

export async function loadVisitorAttention(supabase, businessId, { now = Date.now() } = {}) {
  const [body, t] = await Promise.all([recentAccountFunnel(supabase, businessId, { now }), loadThresholds(supabase, businessId)]);
  return visitorAttention({ companies: body.companies, untouched: body.gaps.lists.visited_untouched, today: body.today, windowDays: t.visitor_window_days, untouchedDays: t.visitor_untouched_days });
}
// GET goals/visitors/attention (Viewer+): the two lists, record keys and names only - what the Companies filter reads.
export async function visitorAttentionRoute(req, res) {
  try { res.json(await loadVisitorAttention(getSupabase(), req.params.businessId)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
}
