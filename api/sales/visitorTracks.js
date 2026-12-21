import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { loadVisitorMetrics } from './visitorMetrics.js';
import { touchesFor, TOUCH_KIND_WORD } from './touches.js';
import { loadMembers } from './teamEmails/send.js';
import { compareState, compareSummary, apolloOf, cleanNames, NAME_SLOTS } from './apolloTierCompare.js';
import { csvCell } from './visitorsExport.js';
import { hasPii } from './scrubText.js';
import { ACTIVE_WEEKS_HEAD, IDENTIFIED_HEAD } from '../../src/utils/visitorMetrics.js';
import { TRACKS, TRACK_WORD, TRACK_SHORT, trackOf, ofRun, itemTrack, cannotPlace, byScore, sizeBandWord, trackSummary } from '../../src/utils/visitorTracks.js';

// qualification-score-v2 Stage 3 - Pipeline › Web visitors by track, and the tier history's moves.
//   GET goals/visits/tracks              (Viewer) every visiting company with a stored tier, grouped A · review · B · C ·
//                                        partner · NQ, each group by score then employees; the row carries its score parts.
//   GET goals/visits/tracks/people?key=  (Viewer) one company's people history: first name, last initial, title, role
//                                        class, first / last seen. The table holds no email and no phone.
//   GET goals/visits/tracks/apollo-csv   (Viewer) Stage 4b: every company beside Apollo's tier from the stored read -
//                                        names, tiers, weeks, people counts. No HL Reason (rulings 1745, 5).
// A row's apollo = the other job's tier from the last "Compare with Apollo" read (apolloTierCompare.js), null when the
// company is in none of Apollo's tier lists or nothing was read yet.
// Everything is read from what the recompute stored (loadQualItems through loadVisitorMetrics) - nothing is graded
// here. Outreach is touches.js's count of OUR touches. 0 Apollo, 0 Claude, no write.
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const DAY = 864e5;
const dayOf = v => (v ? String(v).slice(0, 10) : null);
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export function trackRow(item, { pulls = [], figures = null, touch = null, nameOf = new Map() } = {}) {
  const p = item.parts || {}, size = p.size || {};
  return {
    company_key: item.key, name: item.name || 'Unnamed company', track: itemTrack(item), cannot_place: cannotPlace(item), tier: item.tier, score: item.points ?? null,
    employees: Number.isFinite(size.employees) ? size.employees : null, size_band: sizeBandWord(size),
    active_weeks: p.repeat?.weeks ?? figures?.active_weeks ?? 0, last_seen: pulls.map(r => dayOf(r.last_visit) || dayOf(r.pulled_on)).filter(Boolean).sort().pop() || null,
    page_views: figures?.since_start ?? 0, identified: p.people?.count ?? 0,
    buyer_titles: p.buyer_titles || p.decider?.titles || [], influencer_titles: p.influencer_titles || [],
    why: p.why || null, intent_level: p.intent_level || null, override_note: p.override_note || null,
    points: { fit: size.points ?? 0, weeks: p.repeat?.points ?? 0, people: p.people?.points ?? 0, role: p.decider?.points ?? 0 },
    record: item.record || null,
    touches: { count: touch?.count ?? 0, at: touch?.last?.at || null, what: touch?.last ? TOUCH_KIND_WORD[touch.last.kind] : null, by: (touch?.last?.by && nameOf.get(touch.last.by)) || null },
  };
}

export function groupTracks(rows) {
  return TRACKS.map(t => ({ track: t, word: TRACK_WORD[t], rows: rows.filter(r => r.track === t).sort((a, b) => Number(a.cannot_place) - Number(b.cannot_place) || byScore(a, b)) }));
}

export async function visitorTracks(supabase, businessId, { canSetNames = false } = {}) {
  const [metrics, members] = await Promise.all([loadVisitorMetrics(supabase, businessId), loadMembers(supabase, businessId)]);
  const items = [...metrics.qual.values()].filter(i => itemTrack(i));
  const touches = items.length ? await touchesFor(supabase, businessId, items.map(i => i.record || { name: i.name })) : [];
  const nameOf = new Map(members.map(m => [m.userId, m.firstName]));
  const compare = compareState(metrics.filters);
  const rows = items.map((i, n) => ({ ...trackRow(i, { pulls: metrics.rowsOf(i.key), figures: metrics.figuresOf(i.key), touch: touches[n], nameOf }), apollo: apolloOf(compare, i) }));
  return {
    apollo: { ...compareSummary(compare), names: cleanNames(compare.names), name_slots: NAME_SLOTS, can_set_names: canSetNames, matched: rows.filter(r => r.apollo).length, differ: rows.filter(r => r.apollo && !r.apollo.agrees).length },
    groups: groupTracks(rows), summary: trackSummary(items), page_views_since: metrics.start || null,
    tiers_as_of: items.map(i => i.computed_at).filter(Boolean).sort().pop() || null,
  };
}

const PEOPLE_COLS = 'id, first_name, last_name_initial, title, role_class, first_seen, last_seen, seen_runs, source';
export async function trackPeople(supabase, businessId, key) {
  const rows = await selectAllPages(() => supabase.from('sales_visitor_people_history').select(PEOPLE_COLS).eq('business_id', businessId).eq('company_key', key).is('archived_at', null).order('last_seen', { ascending: false }).order('id'));
  return { company_key: key, people: rows };
}

// The tier history between two LA days, from sales_qualification_runs rows (every company on a day's first full run,
// then movers only). before = a company's earliest row on fromDay (what that morning's email saw), else its latest
// row before it; after = its latest row up to toDay. A company with no earlier row is new (from = null). Until the
// history holds a row on or before fromDay there is nothing to compare, and no move is reported.
// since = when the company's current track began, as far back as the rows read go.
export function tierMoves(runs, { fromDay, toDay = null }) {
  const byKey = new Map();
  let starts = null, history = false;
  for (const r of runs) {
    const day = laDateString(new Date(r.run_at));
    if (!starts || day < starts) starts = day;
    if (day <= fromDay) history = true;
    if (toDay && day > toDay) continue;
    if (!byKey.has(r.company_key)) byKey.set(r.company_key, []);
    byKey.get(r.company_key).push({ day, at: r.run_at, track: trackOf(ofRun(r)) });
  }
  const moves = [], now = new Map();
  for (const [key, list] of byKey) {
    list.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const after = list[list.length - 1];
    let n = list.length - 1;
    while (n > 0 && list[n - 1].track === after.track) n--;
    now.set(key, { track: after.track, since: list[n].at });
    const before = list.find(r => r.day === fromDay) || [...list].reverse().find(r => r.day < fromDay) || null;
    if (history && before !== after && before?.track !== after.track) moves.push({ company_key: key, from: before?.track || null, to: after.track, at: after.at });
  }
  return { has_history: history, starts, moves, now };
}

// Weekdays after fromDay up to and including toDay.
export function businessDaysBetween(fromDay, toDay) {
  let n = 0;
  for (let d = addDays(fromDay, 1); d <= toDay; d = addDays(d, 1)) if (![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) n++;
  return n;
}

export const RUN_LOOKBACK_DAYS = 7;
export async function loadRuns(supabase, businessId, { fromDay, lookback = RUN_LOOKBACK_DAYS }) {
  return selectAllPages(() => supabase.from('sales_qualification_runs').select('company_key, run_at, tier, flags').eq('business_id', businessId).gte('run_at', `${addDays(fromDay, -lookback)}T00:00:00Z`).order('run_at').order('company_key'));
}

export const APOLLO_CSV_COLUMNS = ['Company', 'Track', 'Tier', 'Score', ACTIVE_WEEKS_HEAD, IDENTIFIED_HEAD, 'Apollo tier', 'Apollo review', `Apollo ${ACTIVE_WEEKS_HEAD.toLowerCase()}`, `Apollo ${IDENTIFIED_HEAD.toLowerCase()}`, 'Agrees', 'Apollo read'];
export function apolloCsv(body) {
  const read = body.apollo.read_on || '';
  const rows = body.groups.flatMap(g => g.rows).map(r => [r.name, TRACK_SHORT[r.track], r.tier, r.score ?? '', r.active_weeks, r.identified, r.apollo?.tier ?? '', r.apollo ? (r.apollo.review ? 'yes' : 'no') : '', r.apollo?.weeks ?? '', r.apollo?.identified ?? '', r.apollo ? (r.apollo.agrees ? 'yes' : 'no') : 'not in Apollo’s tier lists', r.apollo ? read : '']);
  return [APOLLO_CSV_COLUMNS, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

export async function apolloCsvRoute(req, res) {
  try {
    const body = await visitorTracks(getSupabase(), req.params.businessId);
    if (!body.apollo.read_at) { res.status(409).json({ error: 'Apollo’s tiers have not been read yet' }); return; }
    const csv = apolloCsv(body);
    if (hasPii(csv)) { res.status(422).json({ error: 'Export refused: a cell looks like an email address or phone number' }); return; }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tracks-vs-apollo-${body.apollo.read_on}.csv"`);
    res.send(csv);
  } catch (e) { res.status(500).json({ error: e.message }); }
}
export async function visitorTracksRoute(req, res) {
  try { res.status(200).json(await visitorTracks(getSupabase(), req.params.businessId, { canSetNames: hasRole(req, req.params.businessId, 'owner') })); } catch (e) { res.status(500).json({ error: e.message }); }
}
export async function trackPeopleRoute(req, res) {
  const key = String(req.query.key || '');
  if (!key || key.length > 200) { res.status(400).json({ error: 'key is required' }); return; }
  try { res.status(200).json(await trackPeople(getSupabase(), req.params.businessId, key)); } catch (e) { res.status(500).json({ error: e.message }); }
}
