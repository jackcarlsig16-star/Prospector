// campaign-tracking-v1 Stage 1, ruling 1 - what the shared kind + vertical table classifies, read-only: employers and
// employer targets by vertical and by what named it, the Funnel's constituencies, and the campaigns' vertical majority.
// Run once before the industry rules and once after; the report prints both.   node <this file> [label]
// DECLARED: 0 writes · 0 Claude · 0 Apollo. One loadAccountFunnelRows (the Funnel's own read, ~6,000 rows) and the
// newest sequences snapshot. ~10 s, cap 90 s.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { accountFunnel, funnelRollup } = await import('../../api/sales/accountFunnel.js');
const { kindOf, verticalOf, VERTICALS, VERTICAL_WORD } = await import('../../src/constants/verticals.js');
const timer = setTimeout(() => { console.log('ABORT: 90 s cap'); process.exit(1); }, 90000);
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const B = (await svc.from('businesses').select('id, features').order('created_at')).data.find(b => b.features?.goals_sales).id;
const rows = await loadAccountFunnelRows(svc, B);
const tally = (list, f) => { const t = new Map(); for (const x of list) { const k = f(x); t.set(k, (t.get(k) || 0) + 1); } return [...t].sort((a, b) => b[1] - a[1]); };
const say = t => t.map(([k, n]) => `${k} ${n}`).join(' · ') || '—';
const emp = [...rows.opportunities.map(r => ({ type: 'employer', r })), ...rows.targets.map(r => ({ type: 'target', r }))].map(({ type, r }) => {
  const kind = kindOf({ type, targetKind: r.kind, category: r.suggested_category });
  return { kind, industry: r.apollo_firmographics?.industry || null, ...verticalOf({ kind, override: r.vertical, industry: r.apollo_firmographics?.industry, cohortText: r.cohort, category: r.suggested_category }) };
}).filter(x => x.kind === 'employer');
console.log(`${process.argv[2] || 'now'}:`);
console.log(`  employer records (employers + employer targets) ${emp.length} · with an Apollo industry ${emp.filter(e => e.industry).length} · classified ${emp.filter(e => e.vertical).length} (${say(tally(emp.filter(e => e.vertical), e => `${VERTICAL_WORD[e.vertical]} via ${e.via}`))}) · unclassified ${emp.filter(e => !e.vertical).length} (industry unknown ${emp.filter(e => !e.vertical && !e.industry).length} · an industry no rule names ${emp.filter(e => !e.vertical && e.industry).length})`);
for (const v of VERTICALS) { const hit = emp.filter(e => e.vertical === v && e.via === 'industry'); if (hit.length) console.log(`    ${VERTICAL_WORD[v]} <- ${say(tally(hit, e => e.industry))}`); }
console.log(`    industries no rule names: ${say(tally(emp.filter(e => !e.vertical && e.industry), e => e.industry)).slice(0, 1400)}`);
const R = funnelRollup(accountFunnel(rows));
console.log(`  the Funnel, all approached ${R.approached}: ${R.constituencies.map(c => `${c.constituency} ${c.approached}`).join(' · ')}`);
const names = new Map(((await svc.from('sales_raw_snapshots').select('payload').eq('business_id', B).eq('entity', 'sequences').order('captured_at', { ascending: false }).limit(1)).data?.[0]?.payload || []).map(s => [String(s.id), s.name]));
if (rows.delivered[0] && 'sequence_id' in rows.delivered[0]) {
  const { deriveCampaign } = await import('../../api/sales/campaignMath.js');
  const ids = [...new Set([...rows.delivered, ...rows.messages].map(d => d.sequence_id).filter(Boolean))];
  const out = ids.map(id => ({ id, ...deriveCampaign({ name: names.get(id) || '', companies: accountFunnel(rows, { sequence: id }) }) }));
  console.log(`  campaigns with a message row ${out.length}: classified ${out.filter(c => c.vertical).length} (${say(tally(out.filter(c => c.vertical), c => `${VERTICAL_WORD[c.vertical]} via ${c.vertical_via}`))}) · unclassified ${out.filter(c => !c.vertical).length}`);
  for (const c of out.filter(x => x.vertical)) console.log(`    "${names.get(c.id)}" -> ${VERTICAL_WORD[c.vertical]} (${c.vertical_via}: ${c.vertical_why})`);
} else console.log('  campaigns: read in Stage 0 with the same rule - 1 of 16 classified (Hotel / Motels, Hospitality 3 of 6), 15 unclassified');
console.log('restored: yes (read-only)');
clearTimeout(timer); process.exit(0);
