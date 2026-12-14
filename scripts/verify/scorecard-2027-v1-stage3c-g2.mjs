// scorecard-2027-v1 Stage 3c - the G2 basis print (rulings Dec 12 12:40 AM, 1). READ-ONLY: 0 rows written, no server,
// no browser, 0 Claude, 0 Apollo. Per week, Oct 19 -> Dec 7: A+B lives and A+B+C lives of visiting companies, counted
// (a) today's way - page views added in the week (visitorMetrics.pageViewsInWeek; a first pull adds its total) - and (b) by the company's FIRST visit falling in the week, beside
// the weekly targets table's W1 figures. No definition changes: (a) is checked against weekMeasures digit for digit.
// DECLARED: 1 funnel read set (loadWeekInputs, about 50 SELECTs) + 1 paged web_visits read + 1 targets row; est. 30 s;
// cap 120 s; warn at 3x.   Usage: node scripts/verify/scorecard-2027-v1-stage3c-g2.mjs
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { loadWeekInputs, weekMeasures } = await import(ROOT + '/api/sales/weeklyTargets.js');
const { selectAllPages } = await import(ROOT + '/api/lib/selectAllPages.js');
const { notCountedReason, pageViewsInWeek } = await import(ROOT + '/src/utils/visitorMetrics.js');
const { inWeek, addDays } = await import(ROOT + '/src/utils/weeklyTargets.js');

const EST_MS = 30000, T0 = Date.now();
const cap = setTimeout(() => { console.error('STOP: over the 120 s cap'); process.exit(1); }, 120000);
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data: all } = await svc.from('businesses').select('id, features').order('created_at');
const B = all.find(b => b.features?.goals_sales).id;
const [inputs, firsts, w1] = await Promise.all([
  loadWeekInputs(svc, B),
  selectAllPages(() => svc.from('web_visits').select('id, company_key, first_visit, pulled_on').eq('business_id', B).order('id')),
  svc.from('sales_weekly_targets').select('week_start, qualified_lives_visiting, high_intent_lives').eq('business_id', B).eq('label', 'W1').maybeSingle().then(r => r.data),
]);
if (Date.now() - T0 > EST_MS * 3) console.log(`WARNING: the reads took ${Math.round((Date.now() - T0) / 1000)} s, over 3x the declared 30 s`);

const day = v => String(v || '').slice(0, 10);
const firstVisit = new Map(), firstPull = new Map();
const earlier = (m, k, d) => { if (d && (!m.has(k) || d < m.get(k))) m.set(k, d); };
for (const r of firsts) { earlier(firstVisit, r.company_key, day(r.first_visit)); earlier(firstPull, r.company_key, day(r.pulled_on)); }
const qual = new Map(inputs.qualItems.map(i => [i.key, i]));
const byKey = new Map();
for (const r of inputs.rows.visits || []) { if (!byKey.has(r.company_key)) byKey.set(r.company_key, []); byKey.get(r.company_key).push(r); }
const counted = [...byKey].filter(([key, list]) => !notCountedReason(qual.get(key)?.reason || null, { company_key: key, domain: list.find(r => r.domain)?.domain || null }, inputs.visitorSettings))
  .map(([key, list]) => ({ key, list, tier: qual.get(key)?.tier || null, employees: Number(qual.get(key)?.employees) || 0, first: firstVisit.get(key) || firstPull.get(key) || null, dated: firstVisit.has(key) }));

const lives = list => list.reduce((s, c) => s + c.employees, 0);
const AB = c => c.tier === 'A' || c.tier === 'B', ABC = c => ['A', 'B', 'C'].includes(c.tier);
const WEEKS = []; for (let w = '2026-10-19'; w <= '2026-12-07'; w = addDays(w, 7)) WEEKS.push(w);
const out = WEEKS.map(w => {
  const added = counted.filter(c => pageViewsInWeek(c.list, d => inWeek(d, w)) > 0);
  const fresh = counted.filter(c => c.first && inWeek(c.first, w));
  const built = weekMeasures(inputs, w).high_intent_lives;
  const row = { week: w, a: lives(added.filter(AB)), a_n: added.filter(AB).length, b: lives(fresh.filter(AB)), b_n: fresh.filter(AB).length, ca: lives(added.filter(ABC)), ca_n: added.filter(ABC).length, cb: lives(fresh.filter(ABC)), cb_n: fresh.filter(ABC).length };
  if (row.a !== built.value || row.ca !== built.detail.qualified_lives_visiting) { console.error(`STOP: week ${w} - this print's (a) ${row.a} / ${row.ca} is not G2's ${built.value} / ${built.detail.qualified_lives_visiting}`); process.exit(1); }
  return row;
});
const n = v => Math.round(v).toLocaleString('en-US');
const cell = (v, c) => `${n(v)} (${c})`.padStart(18);
const avg = (rows, k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
const closed = out.filter(r => r.week < '2026-12-07');
console.log(`G2 basis print - workspace ${B.slice(0, 8)} - lives (companies) - tiers as stored today`);
console.log(`${'week of'.padEnd(11)}${'(a) A+B added'.padStart(18)}${'(b) A+B first'.padStart(18)}${'(c) A+B+C added'.padStart(18)}${'(c) A+B+C first'.padStart(18)}`);
for (const r of out) console.log(`${r.week.padEnd(11)}${cell(r.a, r.a_n)}${cell(r.b, r.b_n)}${cell(r.ca, r.ca_n)}${cell(r.cb, r.cb_n)}`);
const line = (word, rows) => console.log(`${word.padEnd(11)}${['a', 'b', 'ca', 'cb'].map(k => n(avg(rows, k)).padStart(18)).join('')}`);
line('avg 7 wk', closed); line('avg 8 wk', out);
console.log(`${'the file'.padEnd(11)}${n(w1?.high_intent_lives ?? NaN).padStart(18)}${n(w1?.high_intent_lives ?? NaN).padStart(18)}${n(w1?.qualified_lives_visiting ?? NaN).padStart(18)}${n(w1?.qualified_lives_visiting ?? NaN).padStart(18)}   (W1 row, ${w1?.week_start})`);
const pulls = [...new Set(firsts.map(r => day(r.pulled_on)).filter(Boolean))].sort();
const ab = counted.filter(AB), abc = counted.filter(ABC);
console.log(`(a) checked against weekMeasures for all ${out.length} weeks: equal.`);
console.log(`visiting companies counted ${counted.length} of ${byKey.size} · A+B ${ab.length} (${n(lives(ab))} lives, ${ab.filter(c => !c.employees).length} headcount unknown) · A+B+C ${abc.length} (${n(lives(abc))} lives)`);
console.log(`once-per-company over the window: A+B first visit Oct 19 - Dec 13: ${n(out.reduce((s, r) => s + r.b, 0))} lives · A+B+C: ${n(out.reduce((s, r) => s + r.cb, 0))} lives`);
console.log(`first visit: ${counted.filter(c => c.dated).length} of ${counted.length} from web_visits.first_visit, ${counted.filter(c => !c.dated && c.first).length} fell back to the first pull · first visit before Oct 19: A+B ${ab.filter(c => c.first && c.first < '2026-10-19').length} (${n(lives(ab.filter(c => c.first && c.first < '2026-10-19')))} lives)`);
console.log(`pulls on file: ${pulls.length} days, ${pulls[0]} -> ${pulls[pulls.length - 1]} · web_visits rows ${firsts.length} · ${Math.round((Date.now() - T0) / 1000)} s · restored: yes (0 writes)`);
clearTimeout(cap);
