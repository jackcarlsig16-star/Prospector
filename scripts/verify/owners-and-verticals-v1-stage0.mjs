// owners-and-verticals-v1 Stage 0 - the spec's (a)-(g) counts. READ-ONLY.
//   node scripts/verify/owners-and-verticals-v1-stage0.mjs
// DECLARED before it runs: on the real HomeLover workspace, full reads of partner_contacts (4 columns), sales_campaigns,
// sales_sequenced_accounts, sales_opportunities, sales_targets, sales_goals, microsoft_messages (sent, 4 columns),
// business_members, sales_mailbox_owners and sales_plan_goals, plus the newest sequences / accounts / prospects
// snapshots - about 6,000 rows, cap 30,000; ~20 s, run under a 120 s cap. Writes 0 (five table counts are read before
// and after). Claude 0 · Apollo 0. No session, no workspace, no user. Names, domains and counts only; an address in any
// printed value is masked.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const req = createRequire(ROOT + '/package.json');
req('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = req('@supabase/supabase-js');
const { selectAllPages } = await import(ROOT + '/api/lib/selectAllPages.js');
const { VERTICAL_WORD } = await import(ROOT + '/src/constants/verticals.js');
const s = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data: bz } = await s.from('businesses').select('id,name,features'); const W = bz.find(x => x.features?.goals_sales), B = W.id;
if (!/homelover/i.test(W.name)) throw new Error('not HomeLover');
const CAP = 30000; let read = 0;
const all = async (t, cols = '*', order = 'id', build = q => q) => { const r = await selectAllPages(() => build(s.from(t).select(cols).eq('business_id', B)).order(order)); read += r.length; if (read > CAP) throw new Error(`over the ${CAP}-row cap`); return r; };
const cnt = async (t, build = q => q) => (await build(s.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B))).count;
const WATCH = ['sales_campaigns', 'sales_campaign_events', 'sales_plan_goals', 'sales_mailbox_owners', 'microsoft_messages'];
const snap = async () => Object.fromEntries(await Promise.all(WATCH.map(async t => [t, await cnt(t)])));
const before = await snap();
const tally = (list, key) => { const m = {}; for (const x of list) { const k = key(x); m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · '); };
const P = (...a) => console.log(...a.map(x => String(x).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[address]')));
const newest = async entity => { read += 1; return (await s.from('sales_raw_snapshots').select('payload, captured_at').eq('business_id', B).eq('entity', entity).order('captured_at', { ascending: false }).limit(1)).data?.[0] || null; };
const keysOf = p => [...new Set((Array.isArray(p) ? p : []).slice(0, 200).flatMap(Object.keys))].filter(k => !/email|phone/i.test(k) || /campaign/i.test(k));

// (a) per-contact sequence rows · enrolled
const pc = await all('partner_contacts', 'id, sequence_status, sequence_added_at, sequence_finished_at');
P(`(a) partner_contacts ${pc.length} rows: sequence_status non-null ${pc.filter(r => r.sequence_status).length} (${tally(pc.filter(r => r.sequence_status), r => r.sequence_status) || 'none'}) - the LATEST status only, no sequence id on the row`);
const seq = await newest('sequences'), acc = await newest('accounts'), pro = await newest('prospects');
const SQ = seq?.payload || [];
P(`    sequences snapshot (${seq?.captured_at?.slice(0, 10)}): ${SQ.length} rows · keys ${keysOf(SQ).join(', ')}`);
const num = v => (typeof v === 'number' ? v : 0);
const counters = keysOf(SQ).filter(k => /^unique_/.test(k));
P(`    unique_* counters: ${counters.map(k => `${k} Σ ${SQ.reduce((t, x) => t + num(x[k]), 0)}`).join(' · ')}`);
P(`    accounts snapshot (${acc?.captured_at?.slice(0, 10)}): ${Array.isArray(acc?.payload) ? acc.payload.length : 'not a list'} rows · keys ${keysOf(acc?.payload).join(', ')}`);
const AC = Array.isArray(acc?.payload) ? acc.payload : [];
const perSeq = new Map(); for (const a of AC) for (const id of a.contact_emailer_campaign_ids || []) perSeq.set(id, (perSeq.get(id) || 0) + 1);
P(`    accounts carrying contact_emailer_campaign_ids ${AC.filter(a => (a.contact_emailer_campaign_ids || []).length).length} · sequences named there ${perSeq.size} (ACCOUNTS per sequence, not contacts) · a status tally on ${AC.filter(a => a.contact_campaign_status_tally && Object.keys(a.contact_campaign_status_tally).length).length} accounts, shape ${JSON.stringify(AC.find(a => a.contact_campaign_status_tally && Object.keys(a.contact_campaign_status_tally).length)?.contact_campaign_status_tally || null).slice(0, 160)}`);
P(`    prospects snapshot (${pro?.captured_at?.slice(0, 10)}): ${JSON.stringify(pro?.payload).slice(0, 200)}`);
const camps = await all('sales_campaigns', 'id, sequence_id, name, vertical, vertical_via, bucket_code, engine, verdict, status, owner_user_id, archived_at', 'created_at');
const byId = new Map(SQ.map(x => [String(x.id), x]));
P(`    sales_campaigns ${camps.length} (${tally(camps, c => c.status)}) · with a snapshot row ${camps.filter(c => byId.has(c.sequence_id)).length} · filed by code ${camps.filter(c => c.bucket_code).length} · via: ${tally(camps, c => c.vertical_via || 'none')} · owner set ${camps.filter(c => c.owner_user_id).length}`);
const STD = /^\s*[A-Z]{2,4}-(LEAD|PUSH|HARVEST|LATER|PARTNER)-(COLD|WARM|VISIT|SIGNAL|PARTNER|EVENT|REFERRAL)-v\d+\s*\|/i;
P(`    names in the Coder Standard shape: campaigns ${camps.filter(c => STD.test(c.name)).length} of ${camps.length} · snapshot sequences ${SQ.filter(x => STD.test(x.name || '')).length} of ${SQ.length} · names holding a "|" ${SQ.filter(x => /\|/.test(x.name || '')).length}`);

// (b) downloaded_email · Outlook touches
const ol = await all('microsoft_messages', 'user_id, external_domains, occurred_at, internet_message_id', 'occurred_at', q => q.eq('direction', 'sent'));
const opps = await all('sales_opportunities', 'id, domain, employees, vertical, owner_user_id', 'id');
const tgts = await all('sales_targets', 'id, domain, employees, vertical', 'id');
const dom = new Set([...opps, ...tgts].map(r => String(r.domain || '').toLowerCase()).filter(Boolean));
const hit = ol.filter(m => (m.external_domains || []).some(d => dom.has(String(d).toLowerCase())));
P(`(b) "downloaded_email": in no file under api/ src/ scripts/ supabase/ (grep) - not ingested.`);
P(`    Outlook mail lands in microsoft_messages: ${ol.length} sent rows · user_id (the owner) on ${ol.filter(m => m.user_id).length} · NO account id column - joined at read time by external_domains -> an employer's / target's domain (touches.js) · rows reaching a known domain ${hit.length} · distinct known domains reached ${new Set(hit.flatMap(m => (m.external_domains || []).map(d => String(d).toLowerCase()).filter(d => dom.has(d)))).size} · senders ${new Set(ol.map(m => m.user_id)).size}`);
P(`    a partner's Outlook mail lands as sales_partner_events touch rows (goal_id + by_user): ${await cnt('sales_partner_events', q => q.eq('event', 'touch'))} touch rows`);

// (c) headcount
const sa = await all('sales_sequenced_accounts', 'account_id, employees', 'account_id');
const goals = await all('sales_goals', 'id, reach_employees, vertical', 'id');
const nn = (l, k) => `${l.filter(r => r[k] != null).length} of ${l.length}`;
P(`(c) estimated_num_employees is not a column; the value is kept as "employees": sales_opportunities ${nn(opps, 'employees')} · sales_targets ${nn(tgts, 'employees')} · sales_sequenced_accounts ${nn(sa, 'employees')} · sales_goals.reach_employees ${nn(goals, 'reach_employees')}`);

// (e) members · mailbox map
const mem = await all('business_members', 'user_id, name, role, created_at', 'created_at');
const boxes = (await s.from('sales_mailbox_owners').select('mailbox_email, user_id').eq('business_id', B)).data || []; read += boxes.length;
const nameOf = new Map(mem.filter(m => m.user_id).map(m => [m.user_id, m.name]));
P(`(e) business_members ${mem.length} rows (${mem.filter(m => m.user_id).length} signed in): ${mem.map(m => `${m.name} ${m.role}${m.user_id ? '' : ' (no user yet)'}`).join(' · ')}`);
P(`    sales_mailbox_owners ${boxes.length} rows: ${mem.filter(m => m.user_id).map(m => { const mine = boxes.filter(b => b.user_id === m.user_id); return `${m.name} ${mine.length}${mine.length ? ` (${[...new Set(mine.map(b => b.mailbox_email.split('@')[1]))].join(', ')})` : ''}`; }).join(' · ')}`);

// (g) the plan's vertical lines
const lines = await all('sales_plan_goals', 'id, year, level, name, vertical, owner_user_id, parent_id, archived_at', 'created_at');
const vl = lines.filter(l => l.vertical && !l.archived_at);
P(`(g) sales_plan_goals ${lines.length} rows · owner column owner_user_id · live lines with a vertical ${vl.length}:`);
for (const l of vl) P(`    ${l.year} ${l.level} · ${VERTICAL_WORD[l.vertical] || l.vertical} · "${l.name}" · owner ${l.owner_user_id ? nameOf.get(l.owner_user_id) || 'a former member' : 'none'}`);
P(`    stored verticals: employers ${tally(opps.filter(r => r.vertical), r => r.vertical) || 'none'} | targets ${tally(tgts.filter(r => r.vertical), r => r.vertical) || 'none'} | partners ${tally(goals.filter(r => r.vertical), r => r.vertical) || 'none'} | campaigns ${tally(camps.filter(r => r.vertical), r => r.vertical) || 'none'}`);

const after = await snap();
P(`rows read ${read} (cap ${CAP}) · table counts before = after: ${WATCH.every(t => before[t] === after[t])} ${JSON.stringify(after)} · writes 0 · restored: yes (nothing written)`);
