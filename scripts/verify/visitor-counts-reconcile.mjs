// AUDIT visitor-counts-reconcile - READ-ONLY (0 writes, 0 Claude, 0 Apollo unless --apollo). HomeLover only.
// Scope: web_visits (all rows of the workspace, ~1,500), visit_pull_runs, sales_people from web visits, and four
// narrow reads for one company (R4). Estimated 8 paged reads, under 30 s. Hard cap 120 s (exit 1).
// Prints companies, counts and dates. Never a person's name, an address or a phone.
// Usage: node scripts/verify/visitor-counts-reconcile.mjs [--companies=Hilton,Flowserve] [--apollo]
// FIX daily-visitor-email-accuracy-v1 R11 / R14 - the last two sections (R7, R14) are the check to rerun whenever a new
// discrepancy is suspected: per named company (default Hilton, Flowserve, Cloudflare, MetLife) every figure as
// visitorMetrics shows it beside the stored Apollo fields, one line per figure, then the email-scanner check.
// Adds: one more paged read of web_visits (~1,800 rows) + the qualification rows + delivered emails for the named
// companies' people (bounded by 100 ids per read). Still 0 writes, 0 Claude.
// R15 (FIX visitor-first-seen-v1): the counts each surface prints - the daily email's header, Home's Visiting companies
// and the gauge for this week and last, the Funnel's box for 7 weeks and this week. Adds ONE loadWeekInputs read set
// (about 55 SELECTs, paged), the targets and actuals rows, and the email's window reads (about 10). Est. 60 s in all.
// --apollo (off by default): DECLARED 3 Apollo calls, hard cap 4, 0 credits expected - balance, ONE website-visitor
// company search scoped to the named companies' domains, balance - and prints Apollo's own fields beside the stored ones.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { liveVisitRows } = await import('../../api/sales/funnelMath.js');
const { laMonday } = await import('../../api/sales/goalsShared.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const { normName } = await import('../../api/sales/normName.js');

const T0 = Date.now();
setTimeout(() => { console.log('CAP: 120 s - aborted'); process.exit(1); }, 120000).unref();
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(svc.from(table).select(cols).eq('business_id', HL)).order(order));
const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const f1 = n => (n == null ? '-' : Number(n).toFixed(1));

const [visits, runs, people] = await Promise.all([
  all('web_visits', 'id, company_key, company_name, domain, pulled_on, seen_from, seen_to, matched_type, matched_id, first_visit, last_visit, visits_1d, visits_7d, unique_visitors_7d, weekly, top_paths, noise_reason'),
  all('visit_pull_runs', 'id, la_date, kind, status, window_start, window_end'),
  all('sales_people', 'id, company_name, visit_id, opportunity_id, target_id, created_at, archived_at', b => b.eq('source_kind', 'web_visit')),
]);
console.log(`rows read: web_visits ${visits.length} · visit_pull_runs ${runs.length} · identified people ${people.length} · ${((Date.now() - T0) / 1000).toFixed(1)} s`);
const live = liveVisitRows(visits, runs);
const has = r => r.unique_visitors_7d != null && r.visits_7d != null;
const inc = live.filter(r => has(r) && r.unique_visitors_7d > r.visits_7d);
console.log(`live rows ${live.length} (backfill hidden ${visits.length - live.length}) · both fields present ${live.filter(has).length} · visitors > visits ${inc.length} rows · ${new Set(inc.map(r => r.company_key)).size} companies`);

console.log('\nR1 field presence on live rows');
const cnt = f => live.filter(f).length;
console.log(`  visits_7d null ${cnt(r => r.visits_7d == null)} · 0 ${cnt(r => r.visits_7d === 0)} · unique_visitors_7d null ${cnt(r => r.unique_visitors_7d == null)} · 0 ${cnt(r => r.unique_visitors_7d === 0)} · visits_1d present ${cnt(r => r.visits_1d != null)}`);
console.log(`  weekly non-empty ${cnt(r => Array.isArray(r.weekly) && r.weekly.length)} · top_paths non-empty ${cnt(r => Array.isArray(r.top_paths) && r.top_paths.length)} · first_visit present ${cnt(r => r.first_visit)} · last_visit present ${cnt(r => r.last_visit)}`);
const wsum = r => (Array.isArray(r.weekly) ? r.weekly.reduce((n, w) => n + (w.count || 0), 0) : null);
const psum = r => (Array.isArray(r.top_paths) ? r.top_paths.reduce((n, p) => n + (p.visits || 0), 0) : null);
const withW = live.filter(r => Array.isArray(r.weekly) && r.weekly.length);
console.log(`  rows with weekly: Σweekly = visits_7d ${withW.filter(r => wsum(r) === r.visits_7d).length} · Σweekly > visits_7d ${withW.filter(r => wsum(r) > r.visits_7d).length} · Σweekly < visits_7d ${withW.filter(r => wsum(r) < (r.visits_7d ?? 0)).length} · Σweekly ≥ unique_visitors ${withW.filter(r => r.unique_visitors_7d != null && wsum(r) >= r.unique_visitors_7d).length} of ${withW.filter(r => r.unique_visitors_7d != null).length}`);
console.log(`  weekly spans: weeks per row median ${q(withW.map(r => r.weekly.length), 0.5)} · max ${q(withW.map(r => r.weekly.length), 1)} · rows whose weekly reaches back > 7 days before seen_to/pulled_on ${withW.filter(r => r.weekly[0].week_start < laMonday(shift(r.seen_to || r.pulled_on, -7))).length}`);
console.log(`  top_paths: Σpath visits > visits_7d ${live.filter(r => psum(r) != null && r.visits_7d != null && psum(r) > r.visits_7d).length} · Σpath visits ≥ unique_visitors ${live.filter(r => psum(r) != null && r.unique_visitors_7d != null && psum(r) >= r.unique_visitors_7d).length} of ${live.filter(r => psum(r) != null && r.unique_visitors_7d != null).length}`);
console.log(`  span first_visit..last_visit > 7 days ${cnt(r => r.first_visit && r.last_visit && daysBetween(r.first_visit, r.last_visit) > 7)} of ${cnt(r => r.first_visit && r.last_visit)} · first_visit earlier than the row's window start ${cnt(r => r.first_visit && r.first_visit < (r.seen_from || shift(r.pulled_on, -7)))}`);
function shift(day, n) { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function daysBetween(a, b) { return Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000); }

console.log('\nR2 the inconsistent rows');
const ratio = inc.filter(r => r.visits_7d > 0).map(r => r.unique_visitors_7d / r.visits_7d);
console.log(`  visits_7d = 0 among them ${inc.filter(r => r.visits_7d === 0).length} · ratio visitors ÷ visits (visits > 0, n ${ratio.length}): median ${f1(q(ratio, 0.5))} · p90 ${f1(q(ratio, 0.9))} · max ${f1(q(ratio, 1))}`);
const gap = inc.map(r => r.unique_visitors_7d - r.visits_7d);
console.log(`  gap visitors − visits: median ${q(gap, 0.5)} · p90 ${q(gap, 0.9)} · max ${q(gap, 1)}`);
const byPull = new Map();
for (const r of live) { const p = byPull.get(r.pulled_on) || { n: 0, inc: 0, win: new Set() }; p.n++; if (has(r) && r.unique_visitors_7d > r.visits_7d) p.inc++; p.win.add(`${r.seen_from || ''}..${r.seen_to || ''}`); byPull.set(r.pulled_on, p); }
console.log('  per pull (pulled_on · rows · inconsistent · share · windows):');
for (const [d, p] of [...byPull].sort()) console.log(`    ${d}  ${String(p.n).padStart(4)}  ${String(p.inc).padStart(4)}  ${(100 * p.inc / p.n).toFixed(0).padStart(3)} %  ${[...p.win].join(' | ')}`);
const byCo = new Map();
for (const r of live) { if (!byCo.has(r.company_key)) byCo.set(r.company_key, []); byCo.get(r.company_key).push(r); }
for (const l of byCo.values()) l.sort((a, b) => (a.pulled_on + (a.seen_to || '')).localeCompare(b.pulled_on + (b.seen_to || '')));
const multi = [...byCo.values()].filter(l => l.length >= 2);
let uvDec = 0, uvInc = 0, uvSame = 0, vDec = 0, vInc = 0, vSame = 0, coUvEverDec = 0, coVEverDec = 0;
for (const l of multi) {
  let d1 = false, d2 = false;
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i];
    if (a.unique_visitors_7d != null && b.unique_visitors_7d != null) { if (b.unique_visitors_7d < a.unique_visitors_7d) { uvDec++; d1 = true; } else if (b.unique_visitors_7d > a.unique_visitors_7d) uvInc++; else uvSame++; }
    if (a.visits_7d != null && b.visits_7d != null) { if (b.visits_7d < a.visits_7d) { vDec++; d2 = true; } else if (b.visits_7d > a.visits_7d) vInc++; else vSame++; }
  }
  if (d1) coUvEverDec++; if (d2) coVEverDec++;
}
console.log(`  companies with 2+ live rows ${multi.length}; pull-to-pull steps: unique_visitors down ${uvDec} · up ${uvInc} · same ${uvSame} (companies where it ever fell ${coUvEverDec}) | visits_7d down ${vDec} · up ${vInc} · same ${vSame} (companies where it ever fell ${coVEverDec})`);
const incCos = new Map();
for (const r of inc) incCos.set(r.company_key, (incCos.get(r.company_key) || 0) + 1);
const allRowsInc = [...incCos].filter(([k, n]) => n === byCo.get(k).length).length;
console.log(`  companies with an inconsistent row ${incCos.size}: every one of their rows inconsistent ${allRowsInc} · some rows only ${incCos.size - allRowsInc} · top 10 companies hold ${[...incCos.values()].sort((a, b) => b - a).slice(0, 10).reduce((a, b) => a + b, 0)} of the ${inc.length} rows`);
console.log(`  noise rows among the inconsistent ${inc.filter(r => r.noise_reason).length} · matched to a record ${inc.filter(r => r.matched_id).length}`);
console.log(`  on inconsistent rows: Σweekly ≥ unique_visitors ${inc.filter(r => wsum(r) != null && wsum(r) >= r.unique_visitors_7d).length} · Σweekly > visits_7d ${inc.filter(r => wsum(r) != null && wsum(r) > r.visits_7d).length} · first_visit older than 7 days before last pull day ${inc.filter(r => r.first_visit && daysBetween(r.first_visit, r.seen_to || r.pulled_on) > 7).length} of ${inc.length}`);
const cons = live.filter(r => has(r) && r.unique_visitors_7d <= r.visits_7d);
console.log(`  on consistent rows (${cons.length}): first_visit older than 7 days before the pull day ${cons.filter(r => r.first_visit && daysBetween(r.first_visit, r.seen_to || r.pulled_on) > 7).length}`);

console.log('\nR3 the 10 largest-gap companies, every live row in pull order (pulled_on [window] visits_7d / unique_visitors / Σweekly [weekly] first..last)');
const top = [...byCo].map(([k, l]) => [k, l, Math.max(...l.map(r => (has(r) ? r.unique_visitors_7d - r.visits_7d : 0)))]).sort((a, b) => b[2] - a[2]).slice(0, 10);
for (const [, l, g] of top) {
  console.log(`  ${l[0].company_name} (max gap ${g}, ${l.length} rows)`);
  for (const r of l) console.log(`    ${r.pulled_on} [${r.seen_from || '-'}..${r.seen_to || '-'}] ${r.visits_7d ?? '-'} / ${r.unique_visitors_7d ?? '-'} / ${wsum(r) ?? '-'} [${(r.weekly || []).map(w => `${w.week_start.slice(5)}:${w.count}`).join(' ')}] ${r.first_visit || '-'}..${r.last_visit || '-'}`);
}

console.log('\nR4 Bass Pro Shops');
const bp = r => /bass\s*pro/i.test(r.company_name || '') || /basspro/i.test(r.domain || '') || /bass ?pro/i.test(r.company_key || '');
const bpVisits = visits.filter(bp);
console.log(`  web_visits rows (any, incl. backfill): ${bpVisits.length}${bpVisits.length ? ' · ' + bpVisits.map(r => `${r.pulled_on} key ${r.company_key} domain ${r.domain} ${r.visits_7d}/${r.unique_visitors_7d}`).join(' ; ') : ''}`);
const domRows = visits.filter(r => /basspro|cabelas/i.test(r.domain || ''));
console.log(`  rows whose domain is a Bass Pro / Cabela's domain under another company_key: ${domRows.filter(r => !bp(r)).length}${domRows.filter(r => !bp(r)).length ? ' · keys ' + [...new Set(domRows.filter(r => !bp(r)).map(r => r.company_key))].join(', ') : ''}`);
const [bpOpps, bpTargets, bpGoals] = await Promise.all([
  all('sales_opportunities', 'id, organization, domain, stage, archived_at', b => b.ilike('organization', '%bass pro%')),
  all('sales_targets', 'id, name, domain, status, employer_id', b => b.ilike('name', '%bass pro%')),
  all('sales_goals', 'id, name, company_domain', b => b.ilike('name', '%bass pro%')),
]);
console.log(`  records: employers ${bpOpps.length} (${bpOpps.map(o => `${o.organization} · domain ${o.domain || 'none'} · stage ${o.stage}${o.archived_at ? ' · archived' : ''}`).join(' ; ')}) · targets ${bpTargets.length} (${bpTargets.map(t => `${t.name} · ${t.domain || 'no domain'} · ${t.status}`).join(' ; ')}) · partner goals ${bpGoals.length}`);
const bpPeopleFromVisits = people.filter(p => /bass\s*pro/i.test(p.company_name || '') || bpOpps.some(o => o.id === p.opportunity_id) || bpTargets.some(t => t.id === p.target_id));
console.log(`  People rows identified on the site for it: ${bpPeopleFromVisits.length}`);
const ps = await selectAllPages(() => svc.from('sales_prospect_state').select('*').eq('business_id', HL).ilike('company', '%bass pro%').order('contact_id'));
const keys = ps.map(p => `prospect:${p.contact_id}`);
let act = [];
for (let i = 0; i < keys.length; i += 100) { const r = await svc.from('sales_person_activity').select('person_key, sent, opened_h, clicked, last_click_at').eq('business_id', HL).in('person_key', keys.slice(i, i + 100)); act = act.concat(r.data || []); }
const clickers = act.filter(a => a.clicked > 0);
console.log(`  emailed people at it (prospect rows) ${ps.length} · with activity rows ${act.length} · Σ sent ${act.reduce((n, a) => n + a.sent, 0)} · people with a human click ${clickers.length} · Σ clicks ${clickers.reduce((n, a) => n + a.clicked, 0)} · click days ${[...new Set(clickers.map(a => (a.last_click_at ? laDateString(new Date(a.last_click_at)) : null)).filter(Boolean))].sort().join(', ') || '-'}`);
const clickDays = clickers.map(a => (a.last_click_at ? laDateString(new Date(a.last_click_at)) : null)).filter(Boolean).sort();
if (clickDays.length) {
  const okRuns = runs.filter(r => r.status === 'ok').map(r => r.la_date).sort();
  console.log(`  ok pull runs on or after the first click day (${clickDays[0]}): ${okRuns.filter(d => d >= clickDays[0]).length} · pulls total ${okRuns.length} (${okRuns[0]}..${okRuns[okRuns.length - 1]})`);
}

console.log('\nR5 what holds per row');
const peopleByVisit = new Map();
for (const p of people) if (p.visit_id) peopleByVisit.set(p.visit_id, (peopleByVisit.get(p.visit_id) || 0) + 1);
const coPeople = new Map();
const keyOfVisit = new Map(visits.map(v => [v.id, v.company_key]));
for (const p of people) { const k = keyOfVisit.get(p.visit_id); if (k) coPeople.set(k, (coPeople.get(k) || 0) + 1); }
console.log(`  identified people ${people.length} (archived ${people.filter(p => p.archived_at).length}) · tied to a visit row ${people.filter(p => p.visit_id).length} · companies with identified people ${coPeople.size}`);
let pOverUv = 0, pOverV = 0, cmp = 0;
for (const [k, n] of coPeople) { const l = byCo.get(k); if (!l) continue; cmp++; const mu = Math.max(...l.map(r => r.unique_visitors_7d || 0)), mv = Math.max(...l.map(r => r.visits_7d || 0)); if (n > mu) pOverUv++; if (n > mv) pOverV++; }
console.log(`  of ${cmp} such companies with live rows: identified people > max unique_visitors ${pOverUv} · identified people > max visits_7d ${pOverV}`);
const weeksOf = l => new Set(l.map(r => laMonday(r.day)));
const weeklyWeeksOf = l => new Set(l.flatMap(r => (r.weekly || []).filter(w => w.count > 0).map(w => w.week_start)));
let same = 0, rowMore = 0, weeklyMore = 0;
for (const l of byCo.values()) { const a = weeksOf(l).size, b = weeklyWeeksOf(l).size; if (a === b) same++; else if (a > b) rowMore++; else weeklyMore++; }
console.log(`  visit weeks per company, two ways (weeks of the rows' attributed day vs weeks named in weekly with count > 0): equal ${same} · rows give more ${rowMore} · weekly gives more ${weeklyMore} (of ${byCo.size})`);
const dayMissing = live.filter(r => !r.seen_from || !r.seen_to).length;
console.log(`  rows with no seen_from/seen_to (day = pulled_on) ${dayMissing} · rows whose last_visit falls outside [seen_from, seen_to] ${live.filter(r => r.seen_from && r.seen_to && r.last_visit && (r.last_visit < r.seen_from || r.last_visit > r.seen_to)).length} of ${live.filter(r => r.seen_from && r.seen_to && r.last_visit).length}`);
const wkMonday = live.filter(r => Array.isArray(r.weekly)).flatMap(r => r.weekly.map(w => new Date(`${w.week_start}T12:00:00Z`).getUTCDay()));
console.log(`  weekly week_start weekday histogram (0 = Sun): ${[0, 1, 2, 3, 4, 5, 6].map(d => `${d}:${wkMonday.filter(x => x === d).length}`).join(' ')}`);
// same week reported by two pulls: does the count for a finished week stay put?
let wkPairs = 0, wkStable = 0, wkGrew = 0, wkShrank = 0;
for (const l of byCo.values()) {
  const seen = new Map();
  for (const r of l) for (const w of r.weekly || []) {
    if (seen.has(w.week_start)) { wkPairs++; const p = seen.get(w.week_start); if (p === w.count) wkStable++; else if (w.count > p) wkGrew++; else wkShrank++; }
    seen.set(w.week_start, w.count);
  }
}
console.log(`  the same week reported again by a later pull: ${wkPairs} pairs · same count ${wkStable} · grew ${wkGrew} · shrank ${wkShrank}`);

console.log('\nR6 data for the fix');
console.log(`  rows carrying weekly (per-week counts with their own week_start) ${withW.length} of ${live.length} · rows carrying seen_from/seen_to ${live.length - dayMissing} · identified people with created_at ${people.filter(p => p.created_at).length} of ${people.length} · companies with live rows ${byCo.size} · with identified people ${cmp} (${(100 * cmp / byCo.size).toFixed(0)} %)`);
console.log('\nADDENDUM what the stored "unique visitors" equals');
console.log(`  unique_visitors_7d = Σweekly exactly ${live.filter(r => wsum(r) === r.unique_visitors_7d).length} of ${live.length} · unique_visitors_7d = visits_7d ${live.filter(r => r.unique_visitors_7d === r.visits_7d).length} · visits_7d = the last weekly bucket ${withW.filter(r => r.weekly[r.weekly.length - 1].count === r.visits_7d).length} of ${withW.length}`);
console.log(`  earliest first_visit on any row ${live.map(r => r.first_visit).sort()[0]} · earliest week with a count > 0 ${live.flatMap(r => r.weekly.filter(w => w.count > 0).map(w => w.week_start)).sort()[0]} · rows whose weekly starts 12 weeks before its last bucket ${withW.filter(r => daysBetween(r.weekly[0].week_start, r.weekly[r.weekly.length - 1].week_start) === 84).length}`);
console.log(`  last bucket's week_start = the row's seen_to/pulled_on minus: ${Object.entries(withW.reduce((m, r) => { const d = daysBetween(r.weekly[r.weekly.length - 1].week_start, r.pulled_on); m[d] = (m[d] || 0) + 1; return m; }, {})).map(([d, n]) => `${d} d:${n}`).join(' ')}`);
const pBy = new Map();
for (const p of people) { const k = p.opportunity_id ? `opportunity:${p.opportunity_id}` : p.target_id ? `target:${p.target_id}` : `name:${normName(p.company_name || '')}`; pBy.set(k, (pBy.get(k) || 0) + 1); }
let pc = 0, pNoRows = 0, pGtUv = 0, pGtWeeklyMax = 0, pGtV = 0;
for (const [k, n] of pBy) {
  const l = live.filter(r => (r.matched_type && `${r.matched_type}:${r.matched_id}` === k) || `name:${r.company_key}` === k);
  pc++;
  if (!l.length) { pNoRows++; continue; }
  if (n > Math.max(...l.map(r => r.unique_visitors_7d))) pGtUv++;
  if (n > Math.max(...l.map(r => r.visits_7d))) pGtV++;
  if (n > Math.max(...l.flatMap(r => r.weekly.map(w => w.count)))) pGtWeeklyMax++;
}
console.log(`  identified people by company (record id, else name): ${pc} companies · with no live visit row ${pNoRows} · people > the stored unique visitors ${pGtUv} · people > max visits_7d ${pGtV} · people > the largest single week ${pGtWeeklyMax}`);
console.log(`  identified people: with opportunity_id ${people.filter(p => p.opportunity_id).length} · target_id ${people.filter(p => p.target_id).length} · name only ${people.filter(p => !p.opportunity_id && !p.target_id).length} · created_at days ${new Set(people.map(p => laDateString(new Date(p.created_at)))).size} (${people.map(p => laDateString(new Date(p.created_at))).sort()[0]}..${people.map(p => laDateString(new Date(p.created_at))).sort().pop()})`);

// --- R7: the figures, stored vs shown (vs Apollo with --apollo) --------------------------------------------------------
const { loadVisitorMetrics } = await import('../../api/sales/visitorMetrics.js');
const { figuresLine, pageViewsSinceStart, ALWAYS_ON_TAG } = await import('../../src/utils/visitorMetrics.js');
const arg = k => process.argv.find(x => x.startsWith(`--${k}=`))?.slice(k.length + 3) || null;
const NAMED = (arg('companies') || 'Hilton,Flowserve,Cloudflare,MetLife').split(',').map(x => x.trim()).filter(Boolean);
const metrics = await loadVisitorMetrics(svc, HL);
console.log(`\nR7 figures as visitorMetrics shows them (tracking start ${metrics.start}, computed · identified people = our Apollo visitor list, last added ${metrics.last_added || 'never'} · excluded ${metrics.excluded})`);
const newestOf = l => [...l].sort((a, b) => `${a.pulled_on}${a.seen_to || ''}`.localeCompare(`${b.pulled_on}${b.seen_to || ''}`)).pop();
const named = NAMED.map(name => {
  const want = normName(name);
  const key = byCo.has(want) ? want : [...byCo.keys()].find(k => k.startsWith(want)) || null;
  return { name, key, rows: key ? byCo.get(key) : [] };
});
let apollo = null, apolloCalls = 0, credits = 0;
if (process.argv.includes('--apollo')) {
  const { apolloRequest, apolloBalance } = await import('../../api/sales/apolloClient.js');
  const { VISITOR_DOMAINS, mergeResults, toVisit } = await import('../../api/sales/visitRules.js');
  const ctx = { callCounter: { count: 0, max: 4 }, endpointCounts: {} };
  const domains = [...new Set(named.flatMap(c => c.rows.map(r => r.domain)).filter(Boolean))];
  console.log(`  Apollo: DECLARED 3 calls (cap 4), 0 credits expected · ${domains.length} domains`);
  const before = await apolloBalance(ctx);
  const json = domains.length ? await apolloRequest({ method: 'POST', path: '/mixed_companies/search', ctx, body: { website_visitors_from_domains: VISITOR_DOMAINS, website_visitors_from_past: 90, q_organization_domains_list: domains, per_page: 100, page: 1 } }) : {};
  const after = await apolloBalance(ctx);
  apollo = new Map(mergeResults(json).map(r => toVisit(r, true)).map(v => [v.company_key, v]));
  apolloCalls = ctx.callCounter.count; credits = before - after;
  console.log(`  Apollo: calls ${apolloCalls} · balance ${before} -> ${after} · credits ${credits} · companies returned ${apollo.size}`);
}
const vsApollo = (a, b) => (b == null ? '' : a === b ? ' = Apollo' : ` ≠ Apollo ${b}`);
for (const c of named) {
  if (!c.key) { console.log(`  ${c.name}: no live web_visits row`); continue; }
  const r = newestOf(c.rows), f = metrics.figuresOf(c.key), a = apollo?.get(c.key) || null, q = metrics.qual.get(c.key);
  console.log(`  ${r.company_name} (newest pull ${r.pulled_on}, window ${r.seen_from || '-'}..${r.seen_to || '-'})`);
  console.log(`    shown: ${figuresLine(f, metrics.settings)}${f.always_on ? ` · ${ALWAYS_ON_TAG}` : ''}${metrics.notCounted(c.key) ? ` · NOT COUNTED (${metrics.notCounted(c.key)})` : ''}`);
  console.log(`    page views this week   shown ${f.this_week} · stored visits_7d (Apollo seven_day_count) ${r.visits_7d}${vsApollo(r.visits_7d, a?.visits_7d)}`);
  console.log(`    page views since start shown ${f.since_start} · stored Σ weekly ${wsum(r)} · stored all-time total (Apollo total_visits = unique_visitors) ${pageViewsSinceStart(r)}${a ? vsApollo(wsum(r), a.weekly.reduce((n, w) => n + w.count, 0)) : ''}`);
  console.log(`    active weeks           shown ${f.active_weeks} of ${f.weeks_total} · newest pull's buckets with a count since ${metrics.start}: ${(r.weekly || []).filter(w => w.count > 0).length} · stored qualification weeks ${q?.parts?.repeat?.weeks ?? '-'}`);
  console.log(`    identified people      shown ${f.identified} · stored qual_parts.people.count ${q?.parts?.people?.count ?? '-'} · Apollo's own count: not readable by API yet (AUDIT visitor-people-pull)`);
  console.log(`    always-on              shown ${f.always_on} · stored qual_always_on ${q?.always_on ?? '-'} · tier ${q?.tier ?? '-'} · gate reason ${q?.reason ?? 'none'}`);
}

// --- R15: the counts each surface prints, from the functions the surfaces call ------------------------------------------
{
  const { loadWeekInputs, weekMeasures, targetRows, actualRows } = await import('../../api/sales/weeklyTargets.js');
  const { loadTiers } = await import('../../api/sales/accountFunnelRoutes.js');
  const { buildFunnelInOut } = await import('../../api/sales/funnelInOut.js');
  const { rankVisiting } = await import('../../api/sales/topVisiting.js');
  const { loadVisitorData, dayWindowFor, buildVisitorEmail } = await import('../../api/sales/teamEmails/visitorEmail.js');
  const { loadMembers } = await import('../../api/sales/teamEmails/send.js');
  const { mondayOf, addDays } = await import('../../src/utils/weeklyTargets.js');
  const today = laDateString(new Date()), current = mondayOf(today), last = addDays(current, -7);
  const [inputs, targets, actuals, tiers, members] = await Promise.all([loadWeekInputs(svc, HL), targetRows(svc, HL), actualRows(svc, HL), loadTiers(svc, HL), loadMembers(svc, HL)]);
  const w = dayWindowFor(today);
  const mail = buildVisitorEmail(await loadVisitorData(svc, HL, { window: w, members, metrics }), { date: today, window: w, metrics: { footnote: metrics.footnote(), settings: metrics.settings } });
  const n = v => Number(v).toLocaleString('en-US');
  console.log(`\nR15 the counts each surface prints (today ${today}, this week from ${current})`);
  console.log(`  daily email header (window ${w.first}..${w.last}): ${mail.visited} visited · ${mail.new} new · ${mail.returning} returning · ${mail.qualified} worth a look · ${mail.not_counted} not counted`);
  for (const [word, ws] of [['this week', current], ['last week', last]]) {
    const g = weekMeasures(inputs, ws).high_intent_lives;
    console.log(`  Home, ${word} (${ws}): Visiting companies ${rankVisiting(inputs, ws).n} · the gauge's visiting_companies ${g.detail.visiting_companies} · A+B ${g.detail.companies} companies, ${n(g.value)} lives · A+B+C ${g.detail.qualified_companies} companies, ${n(g.detail.qualified_lives_visiting)} lives`);
  }
  for (const key of ['7w', 'week']) {
    const v = buildFunnelInOut({ inputs, targets, actuals, tiers, window: key, today }).boxes.visiting;
    console.log(`  Funnel, ${key} (${v.from}..${v.to}): visiting ${v.n} · qualified ${v.qualified.companies} companies, ${n(v.qualified.lives)} lives · high intent ${v.high_intent.companies} companies, ${n(v.high_intent.lives)} lives · new ${v.fresh.companies}`);
  }
}

// --- R14: could email-security scanners be part of it? ------------------------------------------------------------------
// The ruling asks for a page view within 10 minutes after a delivered email. Apollo's company data carries days, not
// times (first_visit / last_visit are dates, weekly is a week), so 10 minutes cannot be tested from what is stored. What
// can be: the days a delivered email reached the company, beside the days a pull last saw the company on the site.
console.log('\nR14 email-scanner check (same LA day; the stored page views have no time of day - a 10-minute test needs our own site log, first-party-visits-v1)');
for (const c of named) {
  if (!c.key) continue;
  const name = newestOf(c.rows).company_name;
  const ps = await selectAllPages(() => svc.from('sales_prospect_state').select('contact_id, company').eq('business_id', HL).ilike('company', `%${c.name}%`).order('contact_id'));
  const ids = ps.map(p => p.contact_id);
  let delivered = [];
  for (let i = 0; i < ids.length; i += 100) { const d = await svc.from('sales_email_delivered').select('contact_id, delivered_day').eq('business_id', HL).in('contact_id', ids.slice(i, i + 100)); delivered = delivered.concat(d.data || []); }
  const mailDays = new Set(delivered.map(d => d.delivered_day).filter(Boolean));
  const siteDays = new Set(c.rows.map(r => r.last_visit).filter(Boolean));
  const both = [...mailDays].filter(d => siteDays.has(d)).sort();
  const dayAfter = [...mailDays].filter(d => siteDays.has(shift(d, 1)) && !siteDays.has(d)).sort();
  console.log(`  ${name}: people emailed ${ids.length} · delivered emails ${delivered.length} on ${mailDays.size} days · days last seen on the site ${siteDays.size} · same day ${both.length}${both.length ? ` (${both.join(', ')})` : ''} · next day only ${dayAfter.length}`);
}
console.log(`\ndone in ${((Date.now() - T0) / 1000).toFixed(1)} s · writes 0 · Claude 0 · Apollo calls ${apolloCalls} · credits ${credits}`);
process.exit(0);
