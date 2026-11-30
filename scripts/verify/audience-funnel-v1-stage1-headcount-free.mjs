// audience-funnel-v1 Stage 1, ruling Q3 - headcount-auto's FREE path once over HomeLover (name search -> domain; a
// Research number fills). maxLookups 0 = the enrich path (credits) cannot run. Declared Apollo calls: at most the name
// searches left today (NAME_SEARCH_DAILY_CAP 200) + 2 balance reads; declared credits 0 (the run records its measured
// delta in apollo_credit_spend). Writes: domain / domain_source on the companies found. 0 Claude. Hard cap 420 s.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { runHeadcountFill, stateOf } = await import('../../api/sales/headcountRun.js');
setTimeout(() => { console.log('CAP: 420 s - aborted'); process.exit(1); }, 420000).unref();
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
svc.db = true; // no background score recompute from this script
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const st = stateOf((await svc.from('sales_settings').select('*').eq('business_id', HL).maybeSingle()).data);
console.log(`before: today ${JSON.stringify(st.today || null)} · charged ${st.charged ? 'YES - ' + st.charged.message : 'no'}`);
if (process.argv.includes('--dry')) process.exit(0);
const r = await runHeadcountFill(svc, { businessId: HL, trigger: 'outreach_records', maxLookups: 0 });
const b = r.body;
console.log(`status ${r.status} · ran ${b.ran} · ${b.line || b.reason || b.error} `);
console.log(`counts ${JSON.stringify(b.counts || null)}`);
console.log(`Apollo calls ${b.calls} · credits ${b.credits} · balance ${b.balance_before} -> ${b.balance_after} · enrich lookups ${b.counts?.lookups}`);
process.exit(0);
