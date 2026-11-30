// audience-funnel-v1 Stage 1 - READ-ONLY (0 writes, 0 Claude, 0 Apollo). HomeLover. One call of loadAccountFunnel (the
// route's function: the touch read set + records + visits + people + calendar + replies + tiers, about 10k rows, < 30 s)
// per cohort asked. Prints the roll-up. Hard cap 120 s. Usage: node scripts/verify/audience-funnel-v1-stage1-read.mjs [cohort]
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { loadAccountFunnel } = await import('../../api/sales/accountFunnelRoutes.js');
setTimeout(() => { console.log('CAP: 120 s - aborted'); process.exit(1); }, 120000).unref();
const T0 = Date.now();
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const r = await loadAccountFunnel(svc, HL, { cohort: process.argv[2] || 'all' });
if (r.status !== 200) { console.log(r.status, r.body); process.exit(1); }
const b = r.body, R = b.rollup, n = v => v.toLocaleString('en-US');
const pct = p => (p.d ? `${(100 * p.n / p.d).toFixed(1)} %` : '-');
console.log(`cohort ${b.cohort} · today ${b.today} · cohorts ${b.cohorts.join(', ')}`);
console.log(`approached ${R.approached} · by type ${['employer', 'target', 'partner', 'name'].map(t => `${t} ${b.companies.filter(c => c.type === t).length}`).join(' · ')} · folded by name ${R.gaps.folded}`);
console.log(`employer audience ${n(R.audience.sum)} over ${R.audience.known} companies · ${R.audience.unknown} unknown headcount (of ${R.audience.companies})`);
console.log(`partner reach (channel) ${n(R.partner_reach.sum)} over ${R.partner_reach.known} partners · ${R.partner_reach.unknown} unknown (of ${R.partner_reach.companies})`);
console.log(`people emailed ${R.people_emailed} · people identified after touch ${R.people_identified}`);
for (const s of R.steps) console.log(`  ${s.label.padEnd(34)} ${String(s.n).padStart(5)}  ${pct(s.of_previous).padStart(7)} of previous  ${pct(s.of_approached).padStart(7)} of approached  audience ${n(s.audience.sum)} (${s.audience.unknown} unknown)  partner reach ${n(s.partner_reach.sum)} (${s.partner_reach.unknown} unknown)`);
console.log(`returned of visited ${R.returned_of_visited.n}/${R.returned_of_visited.d} · replied any class ${R.replied_any} · meeting by source ${JSON.stringify(R.meeting_sources)}`);
console.log(`visitors (pending the audit): 2+ ${R.visitors.two_plus} · 3+ ${R.visitors.three_plus} · inconsistent companies ${R.visitors.inconsistent_companies} · visited with no consistent count ${R.visitors.no_consistent_count}`);
console.log(`inbound before outreach ${JSON.stringify(R.inbound_before)}`);
console.log(`gaps ${JSON.stringify(R.gaps)}`);
console.log(`partial history: ${R.partial_history ? `${R.partial_history.companies} companies · "${R.partial_history.note}"` : 'none'}`);
console.log('by first-touch month:');
for (const m of R.months) console.log(`  ${m.month}  approached ${String(m.approached).padStart(4)} · audience ${n(m.audience.sum).padStart(10)} (${m.audience.unknown} unknown) · ${m.steps.map(s => `${s.key} ${s.n}`).join(' · ')}`);
console.log(`tiers: rows ${b.tiers.rows.length} · untiered ${b.tiers.untiered} · model ${b.tiers.model ? 'present' : 'none (no tier typed)'} · suggested shapes ${b.suggested_tiers.length} · last snapshot ${b.last_snapshot?.taken_on || 'none'}`);
for (const name of ['Hilton', 'MetLife']) for (const c of b.companies.filter(x => new RegExp(name, 'i').test(x.name))) console.log(`  ${c.name} [${c.type}${c.folded ? ` +${c.folded} folded` : ''}] first touch ${c.first_touch} (${c.first_touch_kind}) · touches ${c.touches} · emailed ${c.people_emailed} · employees ${c.employees ?? 'unknown'} · visited ${c.visited_after_touch} · days ${c.visit_days} · weeks ${c.visit_weeks} · returned ${c.returned} · visitors ${c.distinct_visitors ?? 'unknown'}${c.inconsistent ? ' (inconsistent)' : ''} · identified ${c.people_identified} · replied ${c.replied} · meeting ${c.meeting}${c.meeting_sources.length ? ` (${c.meeting_sources.join(', ')})` : ''} · stage ${c.stage || '-'} · client ${c.client}`);
const big = b.companies.filter(c => c.returned && c.employees && c.type !== 'partner').sort((x, y) => y.employees - x.employees).slice(0, 10);
console.log(`ten largest audiences that returned: ${big.map(c => `${c.name} ${n(c.employees)}`).join(' · ') || 'none'}`);
console.log(`names with '@': ${b.companies.filter(c => /@/.test(JSON.stringify(c))).length} · ${((Date.now() - T0) / 1000).toFixed(1)} s · writes 0 · Claude 0 · Apollo 0 · restored: yes (nothing changed)`);
process.exit(0);
