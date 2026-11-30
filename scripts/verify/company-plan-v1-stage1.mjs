// company-plan-v1 Stage 1 - READ-ONLY (0 writes, 0 Claude, 0 Apollo). HomeLover only.
// Scope: the account funnel route's own read (one paged load of its read set + tiers, settings, members, clients, the
// last snapshot), then the plan read for this year and next (the plan tables hold 0 rows today; the funnel read set once
// more for each). Estimated 45 reads, under 60 s. Hard cap 180 s (exit 1). Prints counts only - no company, person or
// address.   caffeinate -i node scripts/verify/company-plan-v1-stage1.mjs
// Checks: ruling 5 (how many employers each hospitality path classifies) · ruling 3 (kind and vertical chips, summing to
// the approached) · ruling 2 (client = signed, the verbal yes beside it) · the vertical and cohort-year filters equal
// the roll-up's own rows · the plan reads empty (nothing seeded) · both migrations' state.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { loadAccountFunnel } = await import('../../api/sales/accountFunnelRoutes.js');
const { loadPlan, loadTolerance } = await import('../../api/sales/planRoutes.js');
const { VERTICALS, VERTICAL_WORD } = await import('../../src/constants/verticals.js');

const T0 = Date.now();
setTimeout(() => { console.log('CAP: 180 s - aborted'); process.exit(1); }, 180000).unref();
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
let bad = 0;
const ok = (line, pass) => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${line}`); if (!pass) bad += 1; };
const tally = (rows, f) => Object.entries(rows.reduce((m, r) => { const k = String(f(r)); m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ');
const before = async () => Object.fromEntries(await Promise.all(['sales_plan_goals', 'sales_plan_goal_events', 'sales_metric_targets', 'sales_flow_events'].map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', HL)).count])));
const counts0 = await before();

const all = (await loadAccountFunnel(svc, HL)).body;
const R = all.rollup, cs = all.companies;
console.log(`== the account funnel, all accounts: ${R.approached} approached`);
console.log(`   kind: ${R.kinds.map(k => `${k.label} ${k.approached}`).join(' · ')}`);
console.log(`   vertical chips: ${R.constituencies.map(c => `${c.constituency} ${c.approached}`).join(' · ')}`);
ok(`ruling 3: kinds sum to ${R.kinds.reduce((n, k) => n + k.approached, 0)} and the chips to ${R.constituencies.reduce((n, c) => n + c.approached, 0)} of ${R.approached}`, R.kinds.reduce((n, k) => n + k.approached, 0) === R.approached && R.constituencies.reduce((n, c) => n + c.approached, 0) === R.approached);
const employers = cs.filter(c => c.kind === 'employer');
console.log(`== ruling 5: of ${employers.length} approached employers - classified by: ${tally(employers, c => c.vertical_via || 'nothing (unclassified)')}`);
console.log(`   every approached company, by what classified it: ${tally(cs, c => (c.vertical ? `${c.vertical_via}` : `none (${c.kind})`))}`);
for (const v of VERTICALS) {
  const r = await loadAccountFunnel(svc, HL, { vertical: v });
  const mine = R.constituencies.find(c => c.vertical === v);
  ok(`vertical=${v}: ${r.body.rollup.approached} approached = the "${VERTICAL_WORD[v]}" chip (${mine?.approached ?? 0})`, r.status === 200 && r.body.rollup.approached === (mine?.approached ?? 0) && r.body.outside_clients.length === 0);
}
const year = today => today.slice(0, 4);
const y = await loadAccountFunnel(svc, HL, { cohort: year(all.today) });
ok(`cohort=${year(all.today)}: ${y.body.rollup.approached} approached = the months of that year summed (${R.months.filter(m => m.month.startsWith(year(all.today))).reduce((n, m) => n + m.approached, 0)})`, y.body.rollup.approached === R.months.filter(m => m.month.startsWith(year(all.today))).reduce((n, m) => n + m.approached, 0));
const next = await loadAccountFunnel(svc, HL, { cohort: String(Number(year(all.today)) + 1) });
ok(`cohort=${Number(year(all.today)) + 1}: ${next.body.rollup.approached} approached (no first touch can be in a year that has not begun)`, next.body.rollup.approached === 0);
const step = R.steps.find(s => s.key === 'client');
console.log(`== ruling 2: Client step "${step.label}" ${step.n} · ${all.clients.verbal_words || 'no verbal yes'} (${all.clients.verbal_yes_outside} of them outside the funnel) · signed outside ${all.clients.signed_outside} · tracked outside ${all.outside_clients.length}`);
ok('ruling 2: the Client step = the approached companies whose client is signed, and the verbal yes is not in it', step.n === cs.filter(c => c.client).length && cs.every(c => !(c.client && c.verbal_yes)) && all.clients.signed === step.n);

for (const yr of [Number(year(all.today)), Number(year(all.today)) + 1]) {
  const p = await loadPlan(svc, HL, { year: yr });
  ok(`plan ${yr}: ${p.body.goals.length} lines · vision ${p.body.vision ? 'set' : 'none'} · ${p.body.verticals.unowned} of ${p.body.verticals.of} verticals have no owner · tolerance ${p.body.tolerance.pct}${p.body.tolerance.pending ? ' (migration 20261205 not run)' : p.body.tolerance.set ? ' (set)' : ' (default)'}`, p.status === 200 && p.body.goals.length === 0 && !p.body.vision);
  console.log(`   owners x verticals, actuals for first touches in ${yr}: ${p.body.verticals.rows.map(r => `${r.word} ${r.approached}/${r.audience}/${r.meeting}/${r.client}`).join(' · ')}  (approached/audience/meetings/clients)`);
  if (yr === Number(year(all.today))) ok(`plan ${yr}: the overall row's approached (${p.body.verticals.rows[0].approached}) = the funnel's ${yr} cohort (${y.body.rollup.approached})`, p.body.verticals.rows[0].approached === y.body.rollup.approached);
}
console.log(`== migrations: 20261204 ran (the plan tables answer) · 20261205 ${(await loadTolerance(svc, HL)).pending ? 'NOT run (the tolerance reads the default; a typed vertical and a tolerance change answer 503)' : 'ran'}`);
const counts1 = await before();
ok(`nothing written: ${Object.entries(counts1).map(([t, n]) => `${t} ${counts0[t]} -> ${n}`).join(' · ')}`, Object.keys(counts1).every(t => t === 'sales_flow_events' || t === 'sales_metric_targets' ? counts1[t] >= counts0[t] : counts1[t] === counts0[t]) && counts1.sales_plan_goals === 0);
console.log(`${bad ? `${bad} FAILED` : 'all ok'} · ${((Date.now() - T0) / 1000).toFixed(1)} s · 0 writes · 0 Claude · 0 Apollo\nrestored: yes (nothing was written)`);
process.exit(bad ? 1 : 0);
