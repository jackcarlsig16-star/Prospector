// qualification-score-v1 Stage 1 - ONE backfill of web_visits.hq_country / hq_city / hq_state / size_band over the
// tracking window (since Oct 16), for rows the daily pull will not write again. Declared cap: MAX_CALLS Apollo calls
// (balance before + after included), 0 credits - a measured delta above 0 stops before any web_visits write.
// Writes: only NULL hq_* / size_band cells on existing web_visits rows (never a new row, signal, record or person),
// plus the usual apollo_credit_spend ledger row. Run: node scripts/backfill/qualification-place-band.mjs [--days 47] [--cap 10]
// --missing (rulings 1330 #2): only the companies with no HQ place yet, by their domains (q_organization_domains_list).
import { createRequire } from 'module';
const require = createRequire(new URL('../../package.json', import.meta.url).pathname);
require('dotenv').config({ path: new URL('../../.env', import.meta.url).pathname });
delete process.env.ANTHROPIC_API_KEY;
const { createClient } = require('@supabase/supabase-js');
const { apolloRequest, apolloBalance } = await import('../../api/sales/apolloClient.js');
const { VISITOR_DOMAINS, SIZE_BAND_FILTERS, SIZE_BANDS, mergeResults, toVisit } = await import('../../api/sales/visitRules.js');
const { laDateString } = await import('../../api/sales/laDate.js');

const arg = (name, dflt) => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) || dflt : dflt);
const MAX_CALLS = arg('--cap', 10);
const days = arg('--days', 47);
const MISSING = process.argv.includes('--missing');
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const HL = must(await sb.from('businesses').select('id').ilike('name', '%homelover%'))[0].id;
const ctx = { callCounter: { count: 0, max: MAX_CALLS }, endpointCounts: {} };
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const visitRows = await selectAllPages(() => sb.from('web_visits').select('id, company_key, domain, hq_country').eq('business_id', HL).order('id'));
const placed = new Set(visitRows.filter(r => r.hq_country).map(r => r.company_key));
const missingKeys = new Set(visitRows.filter(r => !placed.has(r.company_key)).map(r => r.company_key));
const missingDomains = [...new Set(visitRows.filter(r => missingKeys.has(r.company_key) && r.domain).map(r => r.domain))];
const scope = MISSING ? { q_organization_domains_list: missingDomains } : {};
if (MISSING) console.log(`missing place: ${missingKeys.size} companies · ${missingDomains.length} domains to ask for`);

// Pages until done or until one call is left for the closing balance read; what was fetched is kept.
async function pages(filters) {
  const raw = { organizations: [], accounts: [] };
  let complete = false;
  for (let page = 1; ctx.callCounter.count < MAX_CALLS - 1; page++) {
    const json = await apolloRequest({ method: 'POST', path: '/mixed_companies/search', ctx, body: { website_visitors_from_domains: VISITOR_DOMAINS, website_visitors_from_past: days, per_page: 100, page, ...scope, ...filters } });
    raw.organizations.push(...(json?.organizations || [])); raw.accounts.push(...(json?.accounts || []));
    if (!json?.pagination || page >= json.pagination.total_pages) { complete = true; break; }
  }
  return { rows: mergeResults(raw), complete };
}

const before = await apolloBalance(ctx);
const band = new Map(), place = new Map(), done = {};
for (const b of [...SIZE_BANDS].reverse()) {
  const r = await pages(SIZE_BAND_FILTERS[b]);
  done[b] = r.complete;
  for (const row of r.rows) { const v = toVisit(row, b); band.set(v.company_key, b); if (v.hq_country) place.set(v.company_key, v); }
}
const all = await pages({});
done.all = all.complete;
for (const row of all.rows) { const v = toVisit(row, null); if (v.hq_country && !place.has(v.company_key)) place.set(v.company_key, v); }
const after = await apolloBalance(ctx);
const credits = before - after;
must(await sb.from('apollo_credit_spend').insert({ business_id: HL, la_month: laDateString(new Date()).slice(0, 7), endpoint: '/mixed_companies/search', ref: `qualification_backfill:${laDateString(new Date())}`, credits, balance_before: before, balance_after: after }));
console.log(`Apollo calls ${ctx.callCounter.count} of ${MAX_CALLS} · credits ${credits} · searches complete ${JSON.stringify(done)}`);
if (credits > 0) { console.log('STOP: the searches spent credits - no web_visits write.'); process.exit(1); }

const group = (entries, f) => { const m = new Map(); for (const [k, v] of entries) { const g = f(v); if (!m.has(g)) m.set(g, []); m.get(g).push(k); } return m; };
let placeRows = 0, bandRows = 0, requests = 0;
for (const [g, keys] of group([...place], v => JSON.stringify([v.hq_country, v.hq_city, v.hq_state]))) {
  const [hq_country, hq_city, hq_state] = JSON.parse(g);
  for (let n = 0; n < keys.length; n += 100) { requests++; placeRows += must(await sb.from('web_visits').update({ hq_country, hq_city, hq_state }).eq('business_id', HL).is('hq_country', null).in('company_key', keys.slice(n, n + 100)).select('id')).length; }
}
for (const [b, keys] of group([...band], v => v)) {
  for (let n = 0; n < keys.length; n += 100) { requests++; bandRows += must(await sb.from('web_visits').update({ size_band: b }).eq('business_id', HL).is('size_band', null).in('company_key', keys.slice(n, n + 100)).select('id')).length; }
}
const keys = MISSING ? missingKeys : new Set(visitRows.map(r => r.company_key));
console.log(`companies: ${keys.size} ${MISSING ? 'missing a place' : 'visiting'} · place found ${[...keys].filter(k => place.has(k)).length} · band ${SIZE_BANDS.map(b => `${b} ${[...band].filter(([k, x]) => keys.has(k) && x === b).length}`).join(' · ')}`);
console.log(`web_visits rows filled: place ${placeRows} · size_band ${bandRows} · ${requests} update requests`);
