// owners-and-verticals-v1 Stage 3 - the per-source timing print of the hub's one read (rulings 1500, choice 10).
//   node scripts/verify/owners-and-verticals-v1-stage3-timing.mjs [label]
// DECLARED before it runs: READ-ONLY on the real HomeLover workspace, no server, no browser, no write. Three passes
// over the hub's sources: (A) each source alone, cold, one after another; (B) loadMine cold as the route runs it;
// (C) loadMine again, warm - and once more for the second member; (D) each source alone, warm. About 4 cold loads of the funnel's row set
// (~20,000 rows each): ~80,000 rows, cap 200,000; ~90 s, run under a 240 s cap. Claude 0 · Apollo 0 · sends 0.
// Prints milliseconds and first names only.
import { createRequire } from 'module';
import path from 'path';
import { monitorEventLoopDelay } from 'perf_hooks';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const req = createRequire(ROOT + '/package.json');
req('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = req('@supabase/supabase-js');
const { loadMine, enrolRules } = await import(ROOT + '/api/sales/mine.js');
const { loadMembers } = await import(ROOT + '/api/sales/teamEmails/send.js');
const { loadOwners } = await import(ROOT + '/api/sales/owners.js');
const { hubCampaigns, forgetCampaigns } = await import(ROOT + '/api/sales/campaignRoutes.js');
const { recentAccountFunnel, forgetFunnel } = await import(ROOT + '/api/sales/accountFunnelRoutes.js');
const { loadVisitorAttention } = await import(ROOT + '/api/sales/visitorAttention.js');
const { loadVisitorMetrics } = await import(ROOT + '/api/sales/visitorMetrics.js');
const { loadToday } = await import(ROOT + '/api/sales/todayRoutes.js');
const { loadPulse } = await import(ROOT + '/api/sales/pulseRoutes.js');
const { selectAllPages } = await import(ROOT + '/api/lib/selectAllPages.js');

const label = process.argv[2] || 'run';
let queries = 0;
const counted = (...a) => { queries += 1; return fetch(...a); };
// A fresh client per pass: the verticals memo hangs off the client, so a new one is a cold loader.
const client = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false }, global: { fetch: counted } });
const cold = () => { forgetCampaigns(); forgetFunnel(); return client(); };
let s = client();
const { data: bz } = await s.from('businesses').select('id,name,features'); const W = bz.find(x => x.features?.goals_sales), B = W.id;
if (!/homelover/i.test(W.name)) throw new Error('not HomeLover');
const started = Date.now(), CAP_MS = 200000;
const over = () => { if (Date.now() - started > CAP_MS) { console.log(`ABORT: over the ${CAP_MS / 1000} s cap`); process.exit(2); } };
const timed = async fn => { const q = queries, h = monitorEventLoopDelay({ resolution: 10 }); h.enable(); const t = performance.now(); await fn(); const ms = Math.round(performance.now() - t); h.disable(); over(); return { ms, queries: queries - q, blocked: Math.round(h.max / 1e6) }; };
const line = (name, r) => console.log(`   ${name.padEnd(26)} ${String(r.ms).padStart(6)} ms   ${String(r.queries).padStart(3)} requests   longest block ${r.blocked} ms`);

const members = await loadMembers(s, B), now = Date.now();
const jack = members.find(m => /^jack/i.test(m.firstName || '')), cyrus = members.find(m => /^cyrus/i.test(m.firstName || ''));
if (!jack || !cyrus) throw new Error('members not found');
const SOURCES = (c, user) => [
  ['loadMembers', () => loadMembers(c, B)],
  ['loadOwners', () => loadOwners(c, B)],
  ['hubCampaigns', () => hubCampaigns(c, B, { now })],
  ['enrolRules', () => enrolRules(c, B)],
  ['loadToday', () => loadToday(c, B, { now })],
  ['recentAccountFunnel', () => recentAccountFunnel(c, B, { now })],
  ['loadVisitorAttention', () => loadVisitorAttention(c, B, { now })],
  ['loadVisitorMetrics', () => loadVisitorMetrics(c, B)],
  ['loadPulse (this week)', () => loadPulse(c, B, { period: 'this_week', owner: user }, new Date(now))],
  ['opportunities (owner)', () => selectAllPages(() => c.from('sales_opportunities').select('id, stage, owner_user_id, client_status, signed_date, employees, archived_at').eq('business_id', B).eq('owner_user_id', user).is('archived_at', null).order('id'))],
];

console.log(`HUB TIMING [${label}] · ${new Date().toISOString()} · HomeLover · read-only`);
console.log('A. each source ALONE, cold (memos forgotten before each), one after another:');
let sum = 0;
for (const [name, fn] of SOURCES(null, jack.userId).map(([n], i) => [n, async () => { const c = cold(); await SOURCES(c, jack.userId)[i][1](); }])) { const r = await timed(fn); sum += r.ms; line(name, r); }
console.log(`   ${'sum of the ten'.padEnd(26)} ${String(sum).padStart(6)} ms`);

console.log('B. loadMine as the route runs it, COLD:');
s = cold();
const mine = (c, m) => loadMine(c, B, { memberId: m.userId, viewerId: jack.userId, isOwner: true, now });
line(`loadMine · ${jack.firstName}`, await timed(async () => { const r = await mine(s, jack); if (r.status !== 200) throw new Error(`status ${r.status}`); }));
console.log('C. loadMine again, WARM (same process, memos held):');
line(`loadMine · ${jack.firstName}`, await timed(() => mine(s, jack)));
line(`loadMine · ${cyrus.firstName}`, await timed(() => mine(s, cyrus)));
console.log('D. each source alone, WARM:');
for (const [name, fn] of SOURCES(s, jack.userId)) line(name, await timed(fn));
console.log(`total ${Math.round((Date.now() - started) / 1000)} s · ${queries} requests · writes 0`);
