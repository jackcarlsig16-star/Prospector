// owners-and-verticals-v1 Stage 1 - live on the REAL HomeLover workspace, no server and no browser (Stage 1 has no UI).
//   node scripts/verify/owners-and-verticals-v1-stage1.mjs
// DECLARED before it runs: the loader's first read (the ONLY write: 16 sales_verticals rows + 16 'default' events, and
// only when the workspace holds no vertical row yet - a second run writes nothing); then read-only: the campaign list
// (one load of the funnel's row set), the same row set once more for the dry filing of every stored campaign by parser
// v2 (deriveCampaign - NO sync is run, no campaign row changes), the Owners board, the 2027 plan. About 20,000 rows,
// cap 60,000; ~60 s, run under a 240 s cap. Ten table counts are read before and after. Claude 0 · Apollo 0 · sends 0.
// No session, no workspace, no user. Campaign, vertical and member first names and counts only.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const req = createRequire(ROOT + '/package.json');
req('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = req('@supabase/supabase-js');
const { loadVerticals } = await import(ROOT + '/api/sales/verticals.js');
const { listCampaigns } = await import(ROOT + '/api/sales/campaignRoutes.js');
const { loadAccountFunnelRows } = await import(ROOT + '/api/sales/accountFunnelRoutes.js');
const { accountFunnel } = await import(ROOT + '/api/sales/accountFunnel.js');
const { deriveCampaign, familyGroups } = await import(ROOT + '/api/sales/campaignMath.js');
const { listOwners } = await import(ROOT + '/api/sales/ownerRoutes.js');
const { loadInitials, RESPONSIBILITY_WORD } = await import(ROOT + '/api/sales/owners.js');
const { loadPlan } = await import(ROOT + '/api/sales/planRoutes.js');
const { DEFAULT_VERTICALS } = await import(ROOT + '/src/constants/verticals.js');
const s = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data: bz } = await s.from('businesses').select('id,name,features'); const W = bz.find(x => x.features?.goals_sales), B = W.id;
if (!/homelover/i.test(W.name)) throw new Error('not HomeLover');
const P = (...a) => console.log(...a.map(x => String(x).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[address]')));
const cnt = async t => (await s.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count;
const WATCH = ['sales_verticals', 'sales_vertical_events', 'sales_vertical_owners', 'sales_responsibility_owners', 'sales_owner_events', 'sales_campaigns', 'sales_campaign_events', 'sales_settings_events', 'sales_flow_events', 'sales_plan_goals'];
const snap = async () => Object.fromEntries(await Promise.all(WATCH.map(async t => [t, await cnt(t)])));
const before = await snap(); let fails = 0;
// jsonb does not keep key order: compare by sorted keys.
const canon = v => (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${k}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v));
const ok = (cond, what) => { if (!cond) fails += 1; P(`  ${cond ? 'ok  ' : 'FAIL'} ${what}`); };

// 1 ── the 16 rows read back
const V = await loadVerticals(s, B);
const stored = (await s.from('sales_verticals').select('key, label, short_code, code_source, kind, play, promise, fit, rules_json, sort, archived_at').eq('business_id', B).order('sort')).data;
P(`1. THE 16 ROWS (sales_verticals, read back): was ${before.sales_verticals} rows before this run`);
for (const r of stored) P(`   ${String(r.sort).padStart(2)}  ${r.short_code.padEnd(4)}${r.code_source === 'prospector' ? '*' : ' '} ${r.label.padEnd(32)} ${r.kind.padEnd(9)} play ${r.play || '-'} · promise ${r.promise ?? '-'} · fit ${r.fit ?? '-'} · rules ${Object.values(r.rules_json.industries || {}).flat().length} industries / ${Object.values(r.rules_json.naics || {}).flat().length} NAICS / ${Object.values(r.rules_json.name || {}).flat().length} words`);
P('   * = Prospector-assigned, not in the Apollo standard');
const by = Object.fromEntries(stored.map(r => [r.key, r]));
ok(stored.length === 16 && new Set(stored.map(r => r.short_code)).size === 16, '16 rows, 16 distinct codes');
ok(DEFAULT_VERTICALS.every((d, i) => by[d.key] && by[d.key].label === d.label && by[d.key].short_code === d.short_code && by[d.key].kind === d.kind && by[d.key].sort === i && canon(by[d.key].rules_json) === canon(d.rules)), 'every row equals its default (label, code, kind, order, rules)');
ok(by.membership.code_source === 'prospector' && by.general.code_source === 'prospector' && stored.filter(r => r.code_source === 'prospector').length === 2, 'MEM and GEN are tagged prospector, the other 14 standard');
ok(by.government.kind === 'employer' && by.rental_rewards.kind === 'partner' && by.manufacturing.short_code === 'AER', 'Government = employer · Rental rewards = partner · AER = Manufacturing');
ok(stored.every(r => r.play == null && r.promise == null && r.fit == null && !r.archived_at), 'play / promise / fit empty on all 16; none archived');
ok(V.VERTICALS.length === 16 && V.rows.every(r => r.id), 'the loader returns the rows (16 live, each with its id)');

// 2 ── campaigns filed by code, dry (parser v2 over the stored names; no sync)
const [list, rows, initials] = [await listCampaigns(s, B), await loadAccountFunnelRows(s, B), await loadInitials(s, B)];
const all = [...list.body.campaigns, ...list.body.drafts];
const dry = all.map(c => ({ c, d: deriveCampaign({ name: c.name, companies: c.status === 'draft' ? [] : accountFunnel(rows, { sequence: c.sequence_id }), verticals: V, initials }) }));
const std = dry.filter(x => x.d.family), legacy = dry.filter(x => x.d.bucket_code && !x.d.family), shaped = dry.filter(x => !x.d.bucket_code && x.d.code_owner), none = dry.filter(x => !x.d.bucket_code && !x.d.code_owner);
P(`2. CAMPAIGNS FILED BY CODE (dry - what the next sync will store): ${all.length} campaigns · new format ${std.length} · legacy ${legacy.length} · no code ${shaped.length + none.length} (${shaped.length} written "CODE | OWNER |" that do not parse)`);
for (const { c, d } of std) P(`   new     ${d.bucket_code.padEnd(24)} ${String(d.code_owner).padEnd(3)} owner ${d.code_owner_user_id ? 'mapped' : 'unknown (initials not on the map)'} · vertical ${d.vertical ? V.VERTICAL_WORD[d.vertical] : 'none'}${d.vertical_via ? ` (${d.vertical_via})` : ''} · engine ${d.engine} · play ${d.play} · ${c.status} · “${c.name.split('|').pop().trim()}”`);
P(`   legacy  ${[...new Set(legacy.map(x => x.d.bucket_code))].sort().map(code => `${code} ${legacy.filter(x => x.d.bucket_code === code).length}`).join(' · ')}`);
for (const { c, d } of shaped) P(`   no code ${c.name.split('|')[0].trim().padEnd(24)} ${d.code_owner} · ${d.no_code_why} · filed ${d.vertical ? `${V.VERTICAL_WORD[d.vertical]} (${d.vertical_via})` : 'unclassified'} · ${c.status}`);
ok(legacy.every(x => x.d.bucket_code === x.c.bucket_code) && legacy.length === all.filter(c => c.bucket_code).length, `the legacy map files the same ${legacy.length} campaigns by the same codes as stored today`);
ok(dry.filter(x => !x.d.family).every(x => (x.d.vertical || null) === (x.c.vertical_typed ? x.d.vertical : x.c.vertical || null) || x.c.vertical_typed), 'every campaign outside the new format keeps the vertical it holds today');
const moved = std.filter(x => !x.c.vertical_typed && (x.d.vertical || null) !== (x.c.vertical || null));
P(`   new-format campaigns whose vertical changes at the next sync: ${moved.length}${moved.map(x => ` · “${x.c.name.split('|').pop().trim()}” ${x.c.vertical || 'none'} -> ${x.d.vertical || 'none'}`).join('')}`);

// 3 ── family groups
const fam = familyGroups(dry.map(({ c, d }) => ({ ...c, family: d.family, version: d.version, play: d.play })).filter(c => c.metrics), dry.map(({ c, d }) => ({ ...c, family: d.family, version: d.version, play: d.play })).filter(c => !c.metrics));
P(`3. FAMILY GROUPS (dry): ${fam.length}`);
for (const f of fam) P(`   ${f.family.padEnd(22)} ${f.versions.map(v => `v${v.version} ${v.owner?.name || 'no owner'} ${v.status}${v.people != null ? ` ${v.replies}/${v.people} replies` : ''} ${v.verdict_word || ''}`.trim()).join('  |  ')}${f.best ? `  · best v${f.best.version}` : '  · no version sent yet'}`);
P(`   stored families on the list today (bucket_code not yet re-written by a sync): ${list.body.families.length}`);

// 4 ── attribution before / after, per campaign
const cr = list.body.credit, sent = list.body.campaigns;
P(`4. ATTRIBUTION (window ${cr.window_days} d) - meetings per campaign: BEFORE = every campaign that touched the company · AFTER = credited once (last delivered touch)`);
for (const c of sent.filter(x => x.metrics.touched.meetings || x.metrics.meetings.n || x.metrics.clients.n || x.metrics.opportunities.n)) P(`   ${c.name.slice(0, 58).padEnd(58)} meetings ${c.metrics.touched.meetings} -> ${c.metrics.meetings.n} · opps ${c.metrics.opportunities.n} · signed ${c.metrics.touched.clients} -> ${c.metrics.clients.n} · lives ${c.dictionary.lives.value}${c.dictionary.lives.unknown ? ` (+${c.dictionary.lives.unknown} unknown)` : ''}`);
const sumB = sent.reduce((t, c) => t + c.metrics.touched.meetings, 0), sumA = sent.reduce((t, c) => t + c.metrics.meetings.n, 0);
P(`   campaigns with no meeting either way: ${sent.filter(x => !x.metrics.touched.meetings && !x.metrics.meetings.n).length} of ${sent.length} · Σ meetings before ${sumB} -> after ${sumA}`);
for (const o of list.body.outlook_rows) P(`   ${o.name.padEnd(58)} (computed, never stored) companies ${o.companies} · meetings ${o.meetings} · opps ${o.opportunities} · signed ${o.signed}`);
P(`   by engine: ${Object.entries(cr.by_engine).map(([e, v]) => `${e} ${v.meetings}/${v.opportunities}/${v.signed}`).join(' · ')} (meetings/opps/signed) · totals ${cr.totals.meetings}/${cr.totals.opportunities}/${cr.totals.signed} · undated ${cr.undated}`);
const olM = list.body.outlook_rows.reduce((t, o) => t + o.meetings, 0), engM = Object.values(cr.by_engine).reduce((t, v) => t + v.meetings, 0);
ok(sumA + olM + engM === cr.totals.meetings, `every meeting is credited exactly once: campaigns ${sumA} + Outlook ${olM} + engines ${engM} = ${cr.totals.meetings}`);
ok(sent.every(c => c.dictionary.enrolled.value === null && c.dictionary.replies_per_100.base === 'people emailed'), 'the dictionary: enrolled not held on every row, replies per 100 people emailed');

// 5 ── the Owners board and the plan's lines
const o = (await listOwners(s, B)).body;
P(`5. OWNERS: members ${o.members.map(m => `${m.name} (${m.role})`).join(' · ')} · verticals with no lead ${o.unassigned.verticals} of ${o.verticals.length} · responsibilities with no lead ${o.unassigned.responsibilities} of ${o.responsibilities.length} · initials mapped ${o.initials.length}`);
const E = { inbound_visitors: 'Jack', outbound: 'Jack, Cyrus support', brokers_consultants: 'Jack', marketplaces_peos: 'Jack', partner_intros: 'Jack', real_estate: 'Claire, not a member', government: 'unset', credit_unions_banks: 'unset' };
for (const r of o.responsibilities) P(`   ${RESPONSIBILITY_WORD[r.key].padEnd(24)} board: ${r.lead ? r.lead.name : 'Unassigned'}${r.support.length ? ` + ${r.support.map(x => x.name).join(', ')}` : ''}   | the plan's table: ${E[r.key]}`);
ok(o.unassigned.verticals === 16 - o.verticals.filter(v => v.lead).length && before.sales_vertical_owners + before.sales_responsibility_owners === o.verticals.filter(v => v.lead).length + o.verticals.reduce((t, v) => t + v.support.length, 0) + o.responsibilities.filter(r => r.lead).length + o.responsibilities.reduce((t, r) => t + r.support.length, 0), 'the board is the stored owner rows, nothing more');
const plan = (await loadPlan(s, B, { year: 2027 })).body;
P(`   plan lines with a vertical (2027): ${plan.goals.filter(g => g.vertical).map(g => `${g.vertical_word} -> owner ${g.owner?.name || 'none'}${g.lead ? ` · lead ${g.lead.name}` : ' · no lead'}${g.lead_is ? ` · "${g.lead_is}"` : ''}`).join(' | ')}`);
P(`   the plan's vertical card: ${plan.verticals.of} verticals · ${plan.verticals.unowned} with no line owner`);

const after = await snap();
const diff = WATCH.filter(t => before[t] !== after[t]).map(t => `${t} ${before[t]} -> ${after[t]}`);
const allowed = before.sales_verticals === 0 ? ['sales_verticals 0 -> 16', 'sales_vertical_events 0 -> 16'] : [];
ok(diff.every(d => allowed.includes(d)) && (before.sales_verticals !== 0 || diff.length === 2), `writes: ${diff.length ? diff.join(' · ') : 'none'} (allowed: the loader's defaults only)`);
P(`${fails ? `FAILED ${fails}` : 'ALL OK'} · Claude 0 · Apollo 0 · restored: yes (the 16 default rows and their 16 events stay by design; nothing else written)`);
process.exit(fails ? 1 : 0);
