// FIX intent-score-people - the before / after of F1 (no "uniques" term), F2 (People heat counts identified people) and
// F3 (one active-weeks count) on HomeLover. 0 Claude, 0 Apollo (any host but Supabase throws). Company names only.
//   default (DRY RUN)  read-only: any write throws. Reads the score run's inputs twice (the code at --base and this
//                      tree, about 20 table reads each, every table under 12,000 rows) + People heat's rows once.
//                      About 30 s, cap 3 min.
//   --apply            the ONE recompute through the score run (recomputeScores, the writer behind scores/recompute):
//                      sales_company_scores upserted for every live record (about 970 rows), today's
//                      sales_company_score_days rows, sales_visit_qualifications. Not restored - it is the score every
//                      page load writes. People heat rows are NOT written (the Apollo activity sync owns that writer).
// Usage: node scripts/verify/intent-score-people.mjs --base=<a checkout of the commit before this FIX> [--apply]
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY; delete process.env.APOLLO_API_KEY;
setTimeout(() => { console.log('ABORT 3 min cap'); process.exit(2); }, 180000).unref();
const arg = k => process.argv.find(x => x.startsWith(`--${k}=`))?.slice(k.length + 3) || null;
const APPLY = process.argv.includes('--apply'), BASE = arg('base');
if (!BASE) { console.log('--base=<checkout of the commit before this FIX> is required'); process.exit(1); }
const supaHost = new URL(process.env.SUPABASE_URL).host;
const net = { gets: 0, writes: 0, tables: new Set() };
let writesAllowed = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (url.host !== supaHost) throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
  if (['GET', 'HEAD'].includes(method)) net.gets++;
  else { if (!writesAllowed) throw new Error(`guard: refused write ${method} ${url.pathname}`); net.writes++; net.tables.add(`${method} ${url.pathname.split('/').pop()}`); }
  return realFetch(input, init);
};
const { createClient } = require('@supabase/supabase-js');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const load = async root => ({
  run: await import(path.join(root, 'api/sales/intentScoreRun.js')), qual: await import(path.join(root, 'api/sales/qualificationRun.js')),
  people: await import(path.join(root, 'api/sales/personActivity.js')),
});
const [was, is] = [await load(path.resolve(BASE)), await load(ROOT)];
const { isPinned } = await import('../../api/sales/pinState.js');
const { normName } = await import('../../api/sales/normName.js');
const { trackingStart, activeWeeks, companyFigures, mergeSettings, SETTINGS_KEY } = await import('../../src/utils/visitorMetrics.js');

const HL = (await svc.from('businesses').select('id').ilike('name', 'homelover')).data[0].id;
const now = Date.now();
const NAMED = ['Flowserve', 'Hilton', 'Cloudflare', 'MetLife'];
const num = n => Number(n || 0).toLocaleString('en-US');
const key = r => `${r.company_type}:${r.company_id}`;

async function book(mod) {
  const g = await mod.run.gatherInputs(svc, HL, { now });
  const b = mod.qual.qualifyBook({ inputs: g.inputs, visits: g.visits, settings: g.settings, now });
  const rows = g.inputs.map(i => ({ ...mod.run.scoreRow(i, g.weights, { businessId: HL, now, fitSettings: g.settings?.fit_settings || null }), ...b.columns(i), name: i.name }));
  return { g, rows, summary: b.summary, byKey: new Map(rows.map(r => [key(r), r])) };
}
const open = rows => rows.filter(r => !r.closed && !r.flagged_out && !r.duplicate_of);
const bands = rows => ['P1', 'P2', 'P3', 'P4'].map(b => `${b} ${open(rows).filter(r => r.band === b).length}`).join(' · ');
const tiers = s => ['A', 'B', 'C', 'NQ'].map(t => `${t} ${s.tiers[t].companies}`).join(' · ');
const qualLine = s => `Qualified (A+B): ${num(s.qualified.companies)} companies · ${num(s.qualified.lives)} lives (headcount known for ${s.qualified.known} of ${s.qualified.companies})`;
const top20 = rows => open(rows).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 20);
const tierOf = r => r?.qual_tier || '—';

const stored0 = await selectAllPages(() => svc.from('sales_company_scores').select('company_type, company_id, score, band, qual_tier, computed_at').eq('business_id', HL).order('company_id'));
const B = await book(was), A = await book(is);
console.log(`HomeLover · ${new Date(now).toISOString()} · ${APPLY ? 'APPLY (one recompute)' : 'DRY RUN (read-only)'}`);
console.log(`before = the code at ${BASE} · after = this tree · same inputs, same instant`);
const drift = stored0.filter(s => B.byKey.has(key(s)) && (B.byKey.get(key(s)).score !== s.score || (B.byKey.get(key(s)).qual_tier || null) !== (s.qual_tier || null))).length;
console.log(`stored rows ${stored0.length} (newest ${stored0.map(s => s.computed_at).sort().pop()}) · ${drift} differ from "before" by time alone (decay since they were written)`);

console.log(`\nINTENT SCORE bands (open records: not closed, not live, not a duplicate; base ${open(B.rows).length} → ${open(A.rows).length})`);
console.log(`  before  ${bands(B.rows)}\n  after   ${bands(A.rows)}`);
const moved = A.rows.filter(r => B.byKey.get(key(r)) && B.byKey.get(key(r)).score !== r.score);
const delta = moved.map(r => r.score - B.byKey.get(key(r)).score);
console.log(`  ${moved.length} of ${A.rows.length} scores change · largest drop ${Math.min(0, ...delta)} · largest rise ${Math.max(0, ...delta)} · band changes ${A.rows.filter(r => B.byKey.get(key(r)) && B.byKey.get(key(r)).band !== r.band).length}`);
console.log(`\nQUALIFICATION tiers (every visiting company, counted once; base ${B.summary.companies} → ${A.summary.companies})`);
console.log(`  before  ${tiers(B.summary)} · always-on ${B.summary.always_on}\n  after   ${tiers(A.summary)} · always-on ${A.summary.always_on}`);
console.log(`  before  ${qualLine(B.summary)}\n  after   ${qualLine(A.summary)}`);

console.log('\nTOP 20 by intent score, before → after');
const tb = top20(B.rows), ta = top20(A.rows);
for (let i = 0; i < 20; i++) console.log(`  ${String(i + 1).padStart(2)}. ${`${tb[i]?.name || ''} ${tb[i]?.score ?? ''}`.padEnd(44)} → ${ta[i]?.name || ''} ${ta[i]?.score ?? ''}`);
const names = rows => new Set(rows.map(key));
console.log(`  left the top 20: ${tb.filter(r => !names(ta).has(key(r))).map(r => r.name).join(', ') || 'none'} · joined: ${ta.filter(r => !names(tb).has(key(r))).map(r => r.name).join(', ') || 'none'}`);

console.log('\nFOUR NAMED companies (score · band · tier · qualification points · active weeks), before → after');
const sib = async name => (await svc.from('sales_visit_qualifications').select('company_name, qual_tier, qual_points, qual_parts').eq('business_id', HL).is('archived_at', null).ilike('company_name', `${name}%`)).data?.[0] || null;
const line = r => (r ? `${r.score} · ${r.band} · ${tierOf(r)} · ${r.qual_points ?? '—'} pts · ${r.qual_parts?.repeat?.weeks ?? '—'} wk · page-view pts ${r.components.visits.points}` : 'no record');
for (const n of NAMED) {
  const a = A.rows.filter(r => !r.duplicate_of && normName(r.name).startsWith(normName(n))).sort((x, y) => y.score - x.score)[0];
  if (a) console.log(`  ${a.name} (${a.company_type})\n    before  ${line(B.byKey.get(key(a)))}\n    after   ${line(a)}`);
  else { const s = await sib(n); console.log(`  ${n}: no scored record${s ? ` · stored visit qualification ${s.qual_tier} · ${s.qual_points} pts · ${s.qual_parts?.repeat?.weeks} wk` : ''}`); }
}

console.log('\nTIER CHANGES (every record whose tier differs; the active-weeks count is the only tier input that changed)');
const flips = A.rows.filter(r => !r.duplicate_of && B.byKey.get(key(r)) && tierOf(B.byKey.get(key(r))) !== tierOf(r));
for (const r of flips) { const b = B.byKey.get(key(r)); console.log(`  ${r.name}: ${tierOf(b)} → ${tierOf(r)} (active weeks ${b.qual_parts?.repeat?.weeks} → ${r.qual_parts?.repeat?.weeks}, points ${b.qual_points} → ${r.qual_points})`); }
if (!flips.length) console.log('  none');
const weekMoves = A.rows.filter(r => !r.duplicate_of && r.qual_parts && B.byKey.get(key(r))?.qual_parts && B.byKey.get(key(r)).qual_parts.repeat.weeks !== r.qual_parts.repeat.weeks);
console.log(`  active weeks changed on ${weekMoves.length} records: ${weekMoves.map(r => `${r.name} ${B.byKey.get(key(r)).qual_parts.repeat.weeks}→${r.qual_parts.repeat.weeks}`).join(' · ') || 'none'}`);

const pinTables = [['partner', 'sales_goals', 'name'], ['employer', 'sales_opportunities', 'organization'], ['target', 'sales_targets', 'name']];
const pinned = [];
for (const [type, table, col] of pinTables) for (const r of await selectAllPages(() => svc.from(table).select(`id, ${col}, pinned_until`).eq('business_id', HL).not('pinned_until', 'is', null).order('id'))) if (isPinned(r, now)) pinned.push({ k: `${type}:${r.id}`, name: r[col] });
console.log(`\nPINNED companies (${pinned.length}), band · tier before → after`);
let pinnedFlip = 0;
for (const p of pinned) {
  const b = B.byKey.get(p.k), a = A.byKey.get(p.k);
  if (!a || !b) { console.log(`  ${p.name}: not scored`); continue; }
  const flip = tierOf(b) !== tierOf(a); if (flip) pinnedFlip++;
  console.log(`  ${p.name}: ${b.score} ${b.band} · ${tierOf(b)} → ${a.score} ${a.band} · ${tierOf(a)}${flip ? '   <-- TIER FLIP' : ''}${b.band !== a.band ? '   (band changes)' : ''}`);
}
console.log(pinnedFlip ? `STOP: ${pinnedFlip} pinned compan${pinnedFlip === 1 ? 'y' : 'ies'} change tier` : '  no pinned company changes tier');

const start = trackingStart(A.g.visits, mergeSettings(A.g.settings?.visitor_filters?.[SETTINGS_KEY]));
const byCompany = new Map();
for (const v of A.g.visits) byCompany.set(v.company_key, [...(byCompany.get(v.company_key) || []), v]);
const short = A.rows.filter(r => r.qual_always_on && r.qual_parts?.company_key).map(r => ({ name: r.name, f: companyFigures(byCompany.get(r.qual_parts.company_key), { start }) })).filter(x => x.f.active_weeks < x.f.weeks_total);
console.log(`\ntracking start ${start} · always-on records whose active weeks are under the weeks tracked: ${short.map(x => `${x.name} ${x.f.active_weeks} of ${x.f.weeks_total}`).join(' · ') || 'none'}`);
console.log(`one function: every record's stored-to-be active weeks = visitorMetrics.activeWeeks: ${A.rows.every(r => !r.qual_parts?.company_key || r.qual_parts.repeat.weeks === activeWeeks(byCompany.get(r.qual_parts.company_key), start)) ? 'PASS' : 'FAIL'}`);

const pr = await is.people.loadPersonActivityRows(svc, HL);
const oldVisits = await selectAllPages(() => svc.from('web_visits').select('*').eq('business_id', HL).order('id'));
const hb = was.people.buildPersonActivity({ ...pr, visits: oldVisits, now }), ha = is.people.buildPersonActivity({ ...pr, now });
const heatBands = rows => ['hot', 'warm', 'cold'].map(b => `${b} ${rows.filter(r => r.heat_band === b).length}`).join(' · ');
const hbBy = new Map(hb.map(r => [r.person_key, r]));
const hMoved = ha.filter(r => hbBy.get(r.person_key) && hbBy.get(r.person_key).heat !== r.heat);
console.log(`\nPEOPLE HEAT (F2; people with a row ${hb.length} → ${ha.length}; counts only)`);
console.log(`  before  ${heatBands(hb)}\n  after   ${heatBands(ha)}`);
console.log(`  ${hMoved.length} people change heat (largest drop ${Math.min(0, ...hMoved.map(r => r.heat - hbBy.get(r.person_key).heat))}) · band changes ${ha.filter(r => hbBy.get(r.person_key) && hbBy.get(r.person_key).heat_band !== r.heat_band).length} · visit points: before max ${Math.max(0, ...hb.map(r => r.points.visit))}, after max ${Math.max(0, ...ha.map(r => r.points.visit))}`);

if (APPLY) {
  if (pinnedFlip) { console.log('not applied: a pinned company changes tier'); process.exit(3); }
  writesAllowed = true;
  const out = await is.run.recomputeScores(svc, { businessId: HL, trigger: 'manual' });
  writesAllowed = false;
  console.log(`\nRECOMPUTE ran: ${JSON.stringify(out.counts)}`);
  const stored = await selectAllPages(() => svc.from('sales_company_scores').select('company_type, company_id, score, band, qual_tier, qual_parts, components').eq('business_id', HL).order('company_id'));
  const sBy = new Map(stored.map(r => [key(r), r]));
  const same = A.rows.filter(r => sBy.get(key(r))?.score === r.score && (sBy.get(key(r))?.qual_tier || null) === (r.qual_tier || null)).length;
  console.log(`stored after = the dry run's "after" on ${same} of ${A.rows.length} records (${A.rows.length - same} differ: rows a teammate changed in between)`);
  console.log(`stored rows whose page-view component still names another input: ${stored.filter(r => !('page_views_7d' in (r.components?.visits?.inputs || {})) || Object.keys(r.components.visits.inputs).some(k => /unique|uniques/.test(k))).length}`);
  console.log(`stored summary  ${qualLine(out.qualification)} · ${tiers(out.qualification)}`);
}
console.log(`\nnetwork: ${net.gets} reads · ${net.writes} writes${net.writes ? ` (${[...net.tables].join(', ')})` : ''} · 0 Claude · 0 Apollo`);
console.log(APPLY ? 'restored: not applicable - the recompute is the score every page load writes; nothing else was written' : 'restored: yes (nothing was written)');
process.exit(0);
