// facade-v1 Stage 3 follow-up (Dec 10 rulings, choice 8) - partner touch counts through the one reader (touches.js).
// READ-ONLY: SELECTs only, service key, the one sales workspace. 0 writes, 0 Claude, 0 Apollo.
// DECLARED: 14 tables read once each (paged), about 25,000 rows; est. 30 s; cap 120 s.
// Usage: node scripts/verify/facade-v1-stage3-followup-touches.mjs <out.json> [before.json]
//   with before.json (a run of this script on the commit before): prints every partner whose count changed.
import fs from 'fs';
import { createRequire } from 'module';
import { loadTouchRows, touchIndex, summarize } from '../../api/sales/touches.js';
const require = createRequire(import.meta.url);
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const cap = setTimeout(() => { console.error('STOP: over the 120 s cap'); process.exit(2); }, 120000);
const T0 = Date.now();
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const ids = String(process.env.SALES_ANALYTICS_BUSINESS_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
const { data: biz } = await sb.from('businesses').select('id, features').in('id', ids);
const B = biz.find(b => b.features?.goals_sales).id;
const rows = await loadTouchRows(sb, B);
const read = Object.values(rows).reduce((n, r) => n + (Array.isArray(r) ? r.length : 0), 0);
const index = touchIndex(rows);
const out = {};
for (const g of rows.partners) { const s = summarize(index.get(`partner:${g.id}`) || null); out[g.id] = { name: g.name, count: s.count, kinds: s.kinds, last: s.last && { at: s.last.at, kind: s.last.kind } }; }
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
const total = o => Object.values(o).reduce((n, p) => n + p.count, 0);
console.log(`rows read ${read.toLocaleString('en-US')} · partners ${rows.partners.length} · status events ${rows.partnerEvents.filter(e => e.event === 'status').length} · touches ${total(out)} · ${Math.round((Date.now() - T0) / 1000)} s`);
if (process.argv[3]) {
  const before = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const moved = Object.entries(out).filter(([id, p]) => before[id] && before[id].count !== p.count).sort((a, b) => a[1].name.localeCompare(b[1].name));
  console.log(`partner touches before -> after: ${total(before)} -> ${total(out)} · ${moved.length} of ${Object.keys(out).length} partners changed`);
  for (const [id, p] of moved) console.log(`  ${p.name}: ${before[id].count} -> ${p.count}${before[id].last?.kind !== p.last?.kind || before[id].last?.at !== p.last?.at ? ` · last ${before[id].last?.kind || 'none'} -> ${p.last?.kind || 'none'}` : ''}`);
  const up = moved.filter(([id, p]) => p.count > before[id].count);
  console.log(up.length ? `WENT UP (unexpected): ${up.map(([, p]) => p.name).join(', ')}` : 'none went up');
}
clearTimeout(cap);
