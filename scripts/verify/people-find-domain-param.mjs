// FIX people-find-domain-param (rulings 2026-12-15-0940 #1 + #2) - READ-ONLY. 0 writes (any non-GET to Supabase throws),
// 0 Claude (the key is dropped), HomeLover only.
// DECLARED: Supabase 6 small reads (under 100 rows) · Apollo 3 HTTP calls EVER, 0 credits expected (the count is kept in
// LEDGER and checked at the fetch seam, so a re-run or a retry cannot make a 4th) · about 10 s · cap 2 min.
//   call 1  the one-domain People find exactly as prod builds it (peopleSearchRequest + buyer_titles): the count
//   call 2  page 2 of Stage 0's identified-people search (the SAME body as its call 6, page 2): the true total and
//           the four-company table settled against Stage 0's page-1 counts
//   call 3  the balance
// Counts and titles only - no name, no address is printed or kept.
// Usage: node scripts/verify/people-find-domain-param.mjs [--apollo]     (without --apollo: the reads only)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const APOLLO = process.argv.includes('--apollo');
if (!APOLLO) delete process.env.APOLLO_API_KEY;
setTimeout(() => { console.log('ABORT 2 min cap'); process.exit(2); }, 120000).unref();

const APOLLO_CAP = 3, LEDGER = path.join(ROOT, '.screenshots/people-find-domain-param/apollo-ledger.json');
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { calls: [] };
const supaHost = new URL(process.env.SUPABASE_URL).host;
const net = { gets: 0 };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (url.host === supaHost) {
    if (!['GET', 'HEAD'].includes(method)) throw new Error(`guard: refused write ${method} ${url.pathname}`);
    net.gets++;
    return realFetch(input, init);
  }
  if (APOLLO && url.host === 'api.apollo.io') {
    if (ledger.calls.length >= APOLLO_CAP) throw new Error(`guard: Apollo call ${APOLLO_CAP + 1} refused - STOP`);
    ledger.calls.push({ at: new Date().toISOString(), call: `${method} ${url.pathname}` });
    fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
    fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
    return realFetch(input, init);
  }
  throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
};

const { createClient } = require('@supabase/supabase-js');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { normName } = await import('../../api/sales/normName.js');
const { VISITOR_DOMAINS } = await import('../../api/sales/visitRules.js');
const { peopleSearchRequest } = await import('../../api/sales/peopleFind.js');

const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const HL = must(await svc.from('businesses').select('id').ilike('name', 'homelover'))[0].id;
const titles = must(await svc.from('sales_settings').select('buyer_titles').eq('business_id', HL).maybeSingle())?.buyer_titles || [];
// Stage 0's table (audits/qualification-score-v2-stage0-report.txt (b)): Apollo page 1 of 2 = 100 of 152.
const FOUR = [['flowserve', 1], ['cloudflare', 0], ['woodland gourmet', 0], ['hilton', 0]];
const four = [];
for (const [want, page1] of FOUR) {
  const rows = must(await svc.from('web_visits').select('company_name, domain, pulled_on').eq('business_id', HL).ilike('company_name', `${want}%`).not('domain', 'is', null).order('pulled_on', { ascending: false }).limit(20));
  const hit = rows.find(r => normName(r.company_name || '') === want) || rows[0];
  four.push({ want, page1, domain: hit?.domain || null });
}
console.log(`HomeLover · buyer titles ${titles.length} · the four: ${four.map(f => `${f.want} [${f.domain || 'NO DOMAIN'}]`).join(' · ')}`);
const FIND = four.find(f => f.want === 'hilton');
if (!titles.length || four.some(f => !f.domain)) { console.log('STOP: no buyer titles or a domain missing - no Apollo call made'); process.exit(1); }

if (APOLLO) {
  const { apolloRequest, apolloBalance } = await import('../../api/sales/apolloClient.js');
  const ctx = { callCounter: { count: ledger.calls.length, max: APOLLO_CAP }, endpointCounts: {} };
  const tally = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };

  const req = peopleSearchRequest({ domain: FIND.domain, titles });
  try {
    const json = await apolloRequest({ method: req.method, path: req.path, body: req.body, ctx });
    const rows = json?.people || [];
    console.log(`call 1 one-domain find [${FIND.domain}] ${Object.keys(req.body).join(' + ')} (${req.body.person_titles.length} titles, per_page ${req.body.per_page}): HTTP 200 · total ${json?.total_entries ?? json?.pagination?.total_entries ?? null} · returned ${rows.length} · employers ${tally(rows, p => p.organization?.name || '?').map(([k, n]) => `${k} ${n}`).join(', ') || '-'} · titles: ${rows.map(p => p.title || 'no title').join('; ') || '-'}`);
  } catch (e) { console.log(`call 1: ${String(e.message).slice(0, 240)}`); }

  const body = { website_visitors_from_domains: VISITOR_DOMAINS, website_visitors_people_from_domains: VISITOR_DOMAINS, website_visitors_people_from_past: 90, per_page: 100, page: 2 };
  try {
    const json = await apolloRequest({ method: 'POST', path: '/mixed_people/api_search', ctx, body });
    const rows = [...(json?.people || []), ...(json?.contacts || [])];
    const total = json?.pagination?.total_entries ?? json?.total_entries ?? null;
    console.log(`call 2 identified people, page 2 (${Object.keys(body).join(' + ')}): HTTP 200 · total ${total} · returned ${rows.length} · read over both pages ${100 + rows.length} · employers on page 2 ${new Set(rows.map(p => p.organization?.name || '?')).size}`);
    const orgOf = p => { const o = p.organization || p.account || {}; return { name: o.name || p.organization_name || null, domain: String(o.primary_domain || o.domain || o.website_url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '').toLowerCase() || null }; };
    for (const f of four) {
      const mine = rows.filter(p => { const o = orgOf(p); return o.domain === f.domain || normName(o.name || '') === f.want || normName(o.name || '').startsWith(`${f.want} `); });
      console.log(`  ${f.want}: page 1 ${f.page1} + page 2 ${mine.length} = ${f.page1 + mine.length}${mine.length ? ` · page-2 titles: ${mine.map(p => p.title || 'no title').join('; ')}` : ''}`);
    }
  } catch (e) { console.log(`call 2: ${String(e.message).slice(0, 240)}`); }

  try { console.log(`call 3 balance ${await apolloBalance(ctx)} (Stage 0 read 8042 before and after its calls 2-4)`); }
  catch (e) { console.log(`call 3: ${String(e.message).slice(0, 240)}`); }
}
console.log(`\nSupabase reads ${net.gets} · writes 0 · Claude 0 · Apollo calls ever ${ledger.calls.length} of ${APOLLO_CAP} · restored: yes (nothing was written)`);
process.exit(0);
