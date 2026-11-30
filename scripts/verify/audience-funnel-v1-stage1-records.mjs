// audience-funnel-v1 Stage 1, ruling Q3 - a target per emailed Apollo account with no record. HomeLover only.
// Default = DRY RUN (reads only: the touch read set, sales_sequenced_accounts, the dupe context - about 10k rows, < 30 s).
// --apply writes: one sales_targets row + one sales_source_events row per company (declared cap = --cap, default the
// plan's count), stamps matching unmatched web_visits rows with the new record, and writes the ledger of created ids to
// audits/ (undo = set those targets' status to 'rejected'; nothing is deleted). 0 Claude, 0 Apollo (the background
// first-sight headcount run is switched off here; the free path runs once, separately). Hard cap 420 s.
// Usage: node scripts/verify/audience-funnel-v1-stage1-records.mjs [--apply] [--cap=N]
import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { loadOutreachPlan, applyOutreachRecords } = await import('../../api/sales/outreachRecords.js');

const APPLY = process.argv.includes('--apply');
const capArg = process.argv.find(a => a.startsWith('--cap='));
const T0 = Date.now();
setTimeout(() => { console.log('CAP: 420 s - aborted'); process.exit(1); }, 420000).unref();
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const count = async () => (await svc.from('sales_targets').select('id', { count: 'exact' }).eq('business_id', HL).limit(1)).count;

const { plan, dupeCtx } = await loadOutreachPlan(svc, HL);
const before = await count();
console.log(`plan: create ${plan.create.length} · with a headcount from the Apollo account ${plan.create.filter(c => c.employees).length} (Σ ${plan.create.reduce((n, c) => n + (c.employees || 0), 0).toLocaleString('en-US')}) · names on 2+ Apollo accounts folded ${plan.folded.length} · already a record ${plan.already.length} · refused ${plan.refused.length} · companies with no Apollo account id (not created) ${plan.no_account}`);
console.log(`emails those ${plan.create.length} carry: ${plan.create.reduce((n, c) => n + c.emails, 0)} · first email ${plan.create.map(c => c.first_day).sort()[0]} .. ${plan.create.map(c => c.first_day).sort().pop()} · targets now ${before}`);
if (plan.folded.length) console.log(`folded: ${plan.folded.map(f => `${f.name} (${f.accounts})`).join(' · ')}`);
if (plan.already.length) console.log(`already: ${plan.already.map(f => `${f.name} [${f.type}]`).join(' · ')}`);
if (plan.refused.length) console.log(`refused: ${plan.refused.length} (names not printed)`);
console.log(`sample: ${plan.create.slice(0, 12).map(c => c.name).join(' · ')}`);
if (!APPLY) { console.log(`\nDRY RUN · writes: 0 · Claude 0 · Apollo 0 · restored: yes (nothing changed) · ${((Date.now() - T0) / 1000).toFixed(1)} s`); process.exit(0); }

const cap = capArg ? Number(capArg.slice(6)) : plan.create.length;
// The in-memory marker scheduleHeadcountFill reads: no background Apollo name search from this script.
svc.db = true;
const r = await applyOutreachRecords(svc, { businessId: HL, plan, dupeCtx, cap });
const after = await count();
const ledger = path.join(ROOT, 'audits', `audience-funnel-v1-stage1-records-apply-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(ledger, JSON.stringify({ business: 'HomeLover', at: new Date().toISOString(), cap, targets_before: before, targets_after: after, created: r.created, already: r.already, failed: r.failed }, null, 1));
console.log(`\nAPPLIED · created ${r.created.length} of cap ${cap} · already ${r.already.length} · failed ${r.failed.length} · targets ${before} -> ${after} · visit rows matched ${r.created.reduce((n, c) => n + c.visits_matched, 0)} · parked people moved ${r.created.reduce((n, c) => n + c.people_moved, 0)}`);
if (r.failed.length) console.log(`failed: ${r.failed.slice(0, 5).map(f => `${f.name}: ${f.error}`).join(' | ')}`);
console.log(`ledger ${path.relative(ROOT, ledger)} · Claude 0 · Apollo 0 · ${((Date.now() - T0) / 1000).toFixed(1)} s`);
process.exit(0);
