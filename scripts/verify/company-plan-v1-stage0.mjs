// company-plan-v1 Stage 0 (f) + polish ruling G1 - READ-ONLY (0 writes, 0 Claude, 0 Apollo). HomeLover only.
// Scope: one paged load of the account funnel's read set (~10k rows, the route's own loader), sales_sequenced_accounts,
// the sequence names, one row of each record table to list its columns, sales_metric_targets and sales_funnel_snapshots
// counts. Estimated 15 reads, under 30 s. Hard cap 120 s (exit 1). Prints counts and category names; company names only
// in two short samples. Never a person, an address or a phone.   node scripts/verify/company-plan-v1-stage0.mjs
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { accountFunnel } = await import('../../api/sales/accountFunnel.js');
const { cohortForSequenceName } = await import('../../api/sales/cohort.js');
const { normName } = await import('../../api/sales/normName.js');
const { INDUSTRIES } = await import('../../src/constants/industries.js').catch(() => ({ INDUSTRIES: null }));

const T0 = Date.now();
setTimeout(() => { console.log('CAP: 120 s - aborted'); process.exit(1); }, 120000).unref();
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(svc.from(table).select(cols).eq('business_id', HL)).order(order));
const tally = (rows, f) => Object.entries(rows.reduce((m, r) => { const k = String(typeof f === 'function' ? f(r) : r[f] ?? 'null'); m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
const show = t => t.map(([k, n]) => `${k} ${n}`).join(' · ');
const colsOf = async t => { const r = await svc.from(t).select('*').eq('business_id', HL).limit(1); return r.error ? `ERROR ${r.error.message}` : Object.keys(r.data[0] || {}); };
const LIKE = /industr|naics|sic_|vertical|categor|segment|keyword|sector|kind$|^kind|channel|cohort/i;

console.log('== columns that could say what a company is (one row read per table)');
for (const t of ['sales_opportunities', 'sales_targets', 'sales_goals', 'sales_sequenced_accounts', 'sales_prospect_state', 'web_visits']) {
  const c = await colsOf(t);
  console.log(`  ${t}: ${Array.isArray(c) ? (c.filter(x => LIKE.test(x)).join(', ') || '(none)') : c}${Array.isArray(c) && c.includes('vertical') ? '  <- vertical exists' : ''}`);
}

const rows = await loadAccountFunnelRows(svc, HL);
const companies = accountFunnel(rows);
console.log(`\n== the funnel today: ${companies.length} approached · by type ${show(tally(companies, 'type'))}`);
console.log(`  constituency as built (Stage 2, A1): ${show(tally(companies, 'constituency'))}`);

// G1: an approached employer IS the employer constituency. Employer records and employer-kind targets read 'Employer'.
const targetById = new Map((await all('sales_targets', 'id, kind, suggested_category, source, source_kind, channel, apollo_account_id, name')).map(t => [t.id, t]));
const partnerById = new Map(rows.partners.map(g => [g.id, g]));
const g1 = c => {
  if (c.type === 'employer') return 'Employer';
  if (c.type === 'target') { const t = targetById.get(c.id); return t?.suggested_category ? c.constituency : t?.kind === 'partner' ? 'Partner · kind unknown' : 'Employer'; }
  if (c.type === 'partner') return partnerById.get(c.id)?.category ? c.constituency : 'Partner · kind unknown';
  return 'No record (name only)';
};
console.log(`\n== G1: if every approached employer record (and employer-kind target) reads Employer`);
console.log(`  ${show(tally(companies, g1))}`);
const unc = companies.filter(c => c.constituency === 'Unclassified');
console.log(`  the ${unc.length} Unclassified today are: ${show(tally(unc, c => (c.type === 'target' ? `target kind ${targetById.get(c.id)?.kind}` : c.type)))}`);
console.log(`  after G1, "Unclassified" in the spec's sense (a partner of unknown kind): ${companies.filter(c => g1(c) === 'Partner · kind unknown').length} · and with no record at all: ${companies.filter(c => c.type === 'name').length}`);

// The outreach targets: what do their Apollo account rows carry?
const outreach = [...targetById.values()].filter(t => t.source === 'outreach' || t.source_kind === 'homelover_outreach');
const seq = await all('sales_sequenced_accounts', '*', q => q, 'account_id');
const seqBy = new Map(seq.map(a => [a.account_id, a]));
const withRow = outreach.filter(t => t.apollo_account_id && seqBy.has(t.apollo_account_id));
console.log(`\n== the outreach targets: ${outreach.length} (source ${show(tally(outreach, 'source'))} · kind ${show(tally(outreach, 'kind'))} · with a category ${outreach.filter(t => t.suggested_category).length})`);
console.log(`  with an Apollo account id ${outreach.filter(t => t.apollo_account_id).length} · whose sales_sequenced_accounts row exists ${withRow.length}`);
console.log(`  sales_sequenced_accounts columns: ${seq[0] ? Object.keys(seq[0]).join(', ') : '(no rows)'}`);
console.log(`  -> an industry on those rows: ${seq[0] && Object.keys(seq[0]).some(k => /industr|naics|sic/i.test(k)) ? 'YES' : 'NO - the table holds no industry, NAICS or SIC column'}`);

// cohort.js: a keyword map over SEQUENCE NAMES. Which approached companies does it reach?
const seqCols = await colsOf('sales_sequences');
let names = new Map();
if (Array.isArray(seqCols)) { const s = await svc.from('sales_sequences').select('*').eq('business_id', HL); for (const r of s.data || []) names.set(String(r.sequence_id ?? r.id), r.name || ''); }
console.log(`\n== cohort.js (keywords over sequence names): sales_sequences ${Array.isArray(seqCols) ? `${names.size} rows` : seqCols}`);
if (names.size) {
  console.log(`  sequences by cohort: ${show(tally([...names.values()], n => cohortForSequenceName(n)))}`);
  const cohortOfAccount = a => (a.sequence_id && names.has(String(a.sequence_id)) ? cohortForSequenceName(names.get(String(a.sequence_id))) : 'no sequence name');
  console.log(`  sequenced accounts by their sequence's cohort (${seq.length}): ${show(tally(seq, cohortOfAccount))}`);
  const byAccount = new Map(seq.map(a => [a.account_id, cohortOfAccount(a)]));
  const recAccount = c => (c.type === 'target' ? targetById.get(c.id)?.apollo_account_id : c.type === 'employer' ? rows.opportunities.find(o => o.id === c.id)?.apollo_account_id : null);
  const byName = new Map(seq.filter(a => a.name).map(a => [normName(a.name), cohortOfAccount(a)]));
  const reach = c => byAccount.get(recAccount(c)) || byName.get(normName(c.name)) || 'not reached by a sequence name';
  console.log(`  approached companies by the cohort of the sequence that emailed them: ${show(tally(companies, reach))}`);
  console.log(`  -> Hospitality by that rule: ${companies.filter(c => reach(c) === 'Hospitality').length} · of them Unclassified today ${companies.filter(c => reach(c) === 'Hospitality' && c.constituency === 'Unclassified').length}`);
}

// NAICS on the visit rows is the only stored industry signal: how many approached companies have one?
const visits = await all('web_visits', 'company_key, matched_type, matched_id, naics_codes');
const naicsBy = new Map();
for (const v of visits) if ((v.naics_codes || []).length) { naicsBy.set(`name:${v.company_key}`, v.naics_codes[0]); if (v.matched_id) naicsBy.set(`${v.matched_type}:${v.matched_id}`, v.naics_codes[0]); }
const naicsOf = c => naicsBy.get(c.key) || naicsBy.get(`name:${normName(c.name)}`) || null;
const withNaics = companies.filter(naicsOf);
console.log(`\n== NAICS (web_visits, stored by the visitor pull): approached companies with a code ${withNaics.length} of ${companies.length} · 2-digit sectors ${show(tally(withNaics, c => String(naicsOf(c)).slice(0, 2)).slice(0, 10))}`);

// Partner categories against the seven verticals: the stored list, with counts (all partners, and the approached ones).
console.log(`\n== partner categories as stored (${rows.partners.length} partners): ${show(tally(rows.partners, 'category'))}`);
console.log(`  approached partners (${companies.filter(c => c.type === 'partner').length}) by category: ${show(tally(companies.filter(c => c.type === 'partner'), c => partnerById.get(c.id)?.category ?? 'null'))}`);
console.log(`  targets carrying a category (${[...targetById.values()].filter(t => t.suggested_category).length}): ${show(tally([...targetById.values()].filter(t => t.suggested_category), 'suggested_category'))}`);
console.log(`\n== src/constants/industries.js (the account-card taxonomy): ${INDUSTRIES ? INDUSTRIES.join(' · ') : 'not importable from node'}`);
console.log('  used by a sales record? see the column list above (no sales table carries an industry column).');

const mt = await svc.from('sales_metric_targets').select('*').eq('business_id', HL);
console.log(`\n== sales_metric_targets: ${mt.error ? `ERROR ${mt.error.message}` : `${mt.data.length} rows · columns ${Object.keys(mt.data[0] || {}).join(', ')} · by period ${show(tally(mt.data, r => r.period ?? r.period_kind ?? '?'))}`}`);
const snap = await svc.from('sales_funnel_snapshots').select('taken_on, cohort', { count: 'exact' }).eq('business_id', HL);
console.log(`== sales_funnel_snapshots: ${snap.error ? `ERROR ${snap.error.message}` : `${snap.count} rows`}`);
console.log(`\ndone in ${((Date.now() - T0) / 1000).toFixed(1)} s · writes 0 · Claude 0 · Apollo 0`);
process.exit(0);
