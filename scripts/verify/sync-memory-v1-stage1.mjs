// sync-memory-v1 Stage 1 - the campaigns step alone, over the real sales workspace's rows, with every write held back.
//   caffeinate -i node scripts/verify/sync-memory-v1-stage1.mjs --label before|after     the step, memory + its writes
//   caffeinate -i node scripts/verify/sync-memory-v1-stage1.mjs --sizes                  what the step reads, by table
// DECLARED before it runs:
//   scope  the one sales workspace, READ-ONLY: one syncCampaigns per run through a client that answers every insert /
//          update / upsert / delete itself (nothing is sent; each is recorded). Reads = the step's own (the funnel row
//          set, sales_email_daily_counts, the snapshot, sales_campaigns, its events): one sync step's worth per run.
//   cost   about 30 s a run · cap 240 s · Apollo 0 · Claude 0 · sends 0 · writes 0
// out: <dir>/<label>.json = the memory marks and every write the step would have made, in order (--out <dir>).
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { memoryLog } from '../../api/lib/memory.js';

const arg = name => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const LABEL = arg('--label') || 'run', OUT = arg('--out'), SIZES = process.argv.includes('--sizes');
const NOW = arg('--now') ? Number(arg('--now')) : Date.now();
setTimeout(() => { console.log('CAP 240 s passed: stopped'); process.exit(2); }, 240000).unref();

const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const ids = (process.env.SALES_ANALYTICS_BUSINESS_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
const { data: spaces, error } = await svc.from('businesses').select('id, features').in('id', ids);
if (error) throw new Error(error.message);
const B = spaces.find(b => b.features?.goals_sales)?.id;
if (!B) throw new Error('no sales workspace');

const writes = [];
const held = (table, op, payload) => {
  const w = { table, op, payload, filters: [] };
  writes.push(w);
  let single = false;
  const rows = () => (Array.isArray(payload) ? payload : [payload || {}]).map((r, i) => ({ ...r, id: r.id || `held-${writes.length}-${i}` }));
  const chain = new Proxy({}, { get: (_, key) => {
    if (key === 'then') return (ok, no) => Promise.resolve({ data: single ? rows()[0] : rows(), error: null }).then(ok, no);
    if (key === 'single' || key === 'maybeSingle') return () => { single = true; return chain; };
    return (...a) => { if (key !== 'select') w.filters.push([key, ...a]); return chain; };
  } });
  return chain;
};
const readOnly = new Proxy(svc, { get: (t, key) => (key !== 'from' ? t[key] : table => new Proxy(t.from(table), { get: (b, k) => (['insert', 'update', 'upsert', 'delete'].includes(k) ? (payload, ...rest) => held(table, k, payload, rest) : typeof b[k] === 'function' ? b[k].bind(b) : b[k]) })) });

const routes = await import('../../api/sales/campaignRoutes.js');

if (SIZES) {
  const mb = v => (JSON.stringify(v).length / 1048576).toFixed(1);
  const rows = await routes.campaignReads.rows(svc, B);
  console.log('the funnel row set, by key (rows · MB as JSON):');
  for (const [k, v] of Object.entries(rows).sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)) console.log(`  ${k.padEnd(18)} ${String(Array.isArray(v) ? v.length : '-').padStart(7)}  ${mb(v).padStart(6)}`);
  const daily = [];
  for (let from = 0; ; from += 1000) { const r = await svc.from('sales_email_daily_counts').select('day, mailbox, sequence_id, step, delivered, hard_bounced, spam_blocked, opened, replied').eq('business_id', B).order('day').order('mailbox').order('sequence_id').order('step').range(from, from + 999); if (r.error) throw new Error(r.error.message); daily.push(...r.data); if (r.data.length < 1000) break; }
  const camps = (await svc.from('sales_campaigns').select('started_on, status').eq('business_id', B)).data;
  const first = camps.map(c => c.started_on).filter(Boolean).sort()[0];
  console.log(`sales_email_daily_counts: ${daily.length} rows · ${mb(daily)} MB · days ${daily[0]?.day} → ${daily[daily.length - 1]?.day} · no sequence_id ${daily.filter(r => !r.sequence_id).length} · before the first campaign's started_on (${first}) ${daily.filter(r => r.day < first).length} · sequences ${new Set(daily.map(r => r.sequence_id).filter(Boolean)).size}`);
  console.log(`sales_campaigns: ${camps.length} filed · ${camps.filter(c => !c.started_on).length} with no started_on`);
  process.exit(0);
}

const memory = memoryLog();
const out = await routes.syncCampaigns(readOnly, { businessId: B, now: NOW, memory });
memory.mark('step_done');
const m = memory.done();
console.log(`${LABEL} · now ${NOW}`);
for (const [i, s] of m.steps.entries()) console.log(`  ${s.step.padEnd(18)} rss ${String(s.rss).padStart(4)}  heapUsed ${String(s.heapUsed).padStart(4)}  heapTotal ${String(s.heapTotal).padStart(4)}${i ? `  (${s.rss - m.steps[i - 1].rss >= 0 ? '+' : ''}${s.rss - m.steps[i - 1].rss})` : ''}`);
console.log(`  peak rss ${m.peak_rss} · peak heapUsed ${m.peak_heap_used} · step delta (peak - start) ${m.peak_rss - m.steps[0].rss} MB`);
console.log(`  answer: created ${out.created.length} · updated ${out.updated.length} · unchanged ${out.unchanged} · not_ours ${out.not_ours} · drafts ${out.drafts} · archived ${out.archived.length} · restored ${out.restored.length} · writes held ${writes.length}`);
if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, `${LABEL}.json`), JSON.stringify({ out, writes }, null, 1)); console.log(`  wrote ${path.join(OUT, `${LABEL}.json`)}`); }
console.log('writes sent: 0 · restored: yes (nothing was written)');
process.exit(0);
