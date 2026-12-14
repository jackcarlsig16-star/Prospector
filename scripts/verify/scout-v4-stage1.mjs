// scout-v4 Stage 1 - on the REAL HomeLover workspace.
//   caffeinate -i node scripts/verify/scout-v4-stage1.mjs --tools      (0 Claude)
//   caffeinate -i node scripts/verify/scout-v4-stage1.mjs --battery    (the paid battery)
// DECLARED before it runs:
//   --tools [--pairs]  in process, as Jack (the platform owner's auth object, no session): each of the 27 tools run ONCE or
//     twice through tools.js runTool with the arguments the battery is expected to plan (about 40 calls, each a read
//     the screens already make, ~1-4 MB of rows a call, ~90 MB in all; cap 200 MB). ~3 min, HARD cap 8 min. 0 Claude.
//   --battery  a local server (schedulers off, no Apollo key), ONE owner session, THE BATTERY: the audit's 16 asks +
//     Jack's #17, each ONCE through POST /api/scout/ask. HARD CAPS, checked BEFORE every ask from the usage rows this
//     run added: Claude <= 20 STANDARD answers (scout_ask rows) + <= 40 FAST plans (scout_plan rows); $0.95 in all =
//     STOP; the 18th battery ask = STOP (the list holds 17 and the ledger refuses more). A failed ask is not re-sent.
//     ~8 min, cap 15. /plan, /act and /undo are never called.
//     --run 2 = the re-run Jack chose on Dec 14 after run 1 missed acceptance: 17 asks, 17 answers, 34 plans, $0.95 for
//     both runs together (run 1 spent $0.2907).
//   Apollo 0 · sends 0 · writes = this run's own rows only: the stored asks (sales_scout_asks), the usage rows and
//   the sign-in row - all kept by rule, declared. Six watched tables counted before and after. Prints names, titles
//   and companies only.
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
process.env.APOLLO_API_KEY = ''; process.env.HK_SCHEDULER = ''; process.env.HOMELOVER_SCHEDULER = '';
const { createClient } = require('@supabase/supabase-js');
const tempGuard = require(ROOT + '/scripts/verify/lib/tempGuard.cjs');
const OUT = path.join(ROOT, '.screenshots', 'scout-v4-stage1');
fs.mkdirSync(OUT, { recursive: true });
const save = (name, data) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 1));
const T0 = Date.now(), log = s => console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${s}`);
const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);

export const BATTERY = [
  'what should I do today', 'who should I email this afternoon and why', 'which of my pinned companies went quiet', 'summarize what happened with Hilton',
  "find me 5 benefits brokers in Chicago we haven't touched", 'what did Seif and I agree on last call', 'write a follow-up to the Cloudflare person who clicked twice', 'compare Bass Pro and Hilton',
  "what's our best performing email angle", "who visited this week that we've never emailed", "what's blocking the Upside deal", 'give me a Monday plan for Cyrus',
  "who's our hottestperson visiting the website", 'pull me 5 most important prospects who are visiting and hot and show 5 most important tasks', 'tell me about greyorange and who owns', "what's on the agenda for next week",
  'who are the top 5 targets to send custom emails to',
];
// Run 1 (Dec 14, the go's caps: 20 answers, 40 plans, $0.95, the 18th ask = STOP) sent 17 asks for $0.2907 and did not
// meet acceptance. Run 2 is Jack's answer of Dec 14 ("Full battery again"): the same 17 once more on the fixed code,
// with its own caps - 17 asks, 17 answers, 34 plans, and $0.95 for both runs together.
const RUN = process.argv.includes('--run') ? Number(process.argv[process.argv.indexOf('--run') + 1]) : 1;
const RUN1_USD = 0.2907;
const CAP = RUN === 2 ? { answers: 17, plans: 34, usd: 0.95 - RUN1_USD, asks: 17 } : { answers: 20, plans: 40, usd: 0.95, asks: 17 };

const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data: all } = await svc.from('businesses').select('id, name, features').order('created_at');
const W = all.find(b => b.features?.goals_sales);
if (!W || !/homelover/i.test(W.name)) { console.log('ABORT: the sales workspace is not HomeLover'); process.exit(1); }
const B = W.id;
const WATCHED = ['sales_goals', 'sales_targets', 'sales_opportunities', 'sales_flow_events', 'sales_partner_events', 'sales_call_notes'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));

if (process.argv.includes('--tools')) {
  const cleanup = tempGuard(async () => {}, { capMs: 8 * 60e3 });
  const { ensureRegistry, getScoutSupabase } = await imp('api/scout/registry.js');
  const { prepare, buildPack } = await imp('api/scout/retrieve.js');
  const { runTool } = await imp('api/scout/tools.js');
  const { authForUser } = await imp('api/lib/requireAuth.js');
  const registry = await ensureRegistry([path.join(ROOT, 'api/sales/scoutEntities.js'), path.join(ROOT, 'api/hk/scoutEntities.js')]);
  const sb = await getScoutSupabase();
  const { data: owners } = await svc.from('profiles').select('id, email').eq('is_platform_owner', true);
  if (owners?.length !== 1) throw new Error('expected one platform owner');
  const { auth } = await authForUser(svc, { id: owners[0].id, email: owners[0].email });
  const before = await counts(), now = Date.now();
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
  try {
    const t = Date.now(), pre = await prepare(sb, registry, { auth, scope: B, now });
    log(`prepare ${Date.now() - t} ms · ${pre.tools.size} tools · glossary ${pre.glossary.length} lines`);
    const day = n => new Date(now + n * 864e5).toISOString().slice(0, 10);
    const CALLS = [
      ['agenda', { owner: 'me', from: pre.today, to: pre.today }], ['agenda', { owner: 'Cyrus', from: pre.today, to: pre.today }], ['agenda', { owner: 'me', from: day(7), to: day(13) }],
      ['top_targets', { limit: 5 }], ['top_targets', { owner: 'me', pinned_only: true, not_touched_since: 14 }], ['top_targets', { company: 'Hilton' }],
      ['find_company', { name: 'Upside' }], ['find_company', { name: 'nothingco zzz' }], ['company_brief', { name: 'Hilton' }], ['company_brief', { name: 'Flowserve' }], ['company_brief', { name: 'Upside' }], ['company_brief', { name: 'greyorange' }],
      ['person', { name: 'Danilea Mayer' }], ['people', { heat: 'hot', limit: 5 }], ['people', { visiting_only: true, heat: 'hot', limit: 5 }], ['people', { company: 'Cloudflare', engaged: 'clicked' }],
      ['open_todos', { limit: 5 }], ['open_todos', { owner: 'Cyrus' }], ['visitors', { window_days: 7 }], ['visitors_not_emailed', { window_days: 7, limit: 15 }],
      ['scores', { band: 'P1', limit: 5 }], ['scores', { partner_category: 'benefits brokers', never_emailed: true }], ['scores', { source: 'upside', sort: 'longest_untouched', limit: 5 }],
      ['pins_gone_quiet', { owner: 'me' }], ['partners_by_category_untouched', { category: 'benefits brokers', limit: 5 }],
      ['weekly_funnel', {}], ['weekly_funnel', { member: 'all', metric: 'open rate' }], ['targets_gauges', {}], ['plan', {}], ['email_to_site', {}], ['email_pulse', {}],
      ['campaigns', { sort: 'replies', limit: 5 }], ['campaign_results', { limit: 5 }], ['account_funnel', { returned_only: true }], ['account_funnel', { company: 'Flowserve' }], ['sources_funnel', {}], ['attention', {}], ['clients', {}],
      ['calls_log', { limit: 3 }], ['call_notes', { term: 'Seif', limit: 1 }], ['call_notes', { part: 'ideas' }], ['company_context', { kind: 'proof_point' }], ['search_records', { q: 'onboarding' }],
    ].filter(c => !only || c[0] === only);
    const shared = new Map(), rows = [];
    for (const [name, args] of CALLS) {
      // a fresh memo per call: each line is one tool's own cost, as a one-tool ask would pay it
      shared.clear();
      const base = { auth, today: pre.today, now, names: pre.names, vocab: pre.vocab, sharedFor: id => shared.get(id) || shared.set(id, {}).get(id) };
      const r = await runTool(sb, pre.tools.get(name), args, base);
      const pack = buildPack([r], registry);
      rows.push({ name, args, read: r.read, items: r.items.length, total: r.total, ms: r.ms, dropped_pii: r.dropped_pii, cut: r.cut, truncated: pack.stats.truncated, chars: pack.stats.chars, needs_more: r.needs_more, missing: r.missing?.reason || null, lines: pack.lines });
      log(`${name} ${JSON.stringify(args)} · ${r.items.length} rows · ${r.ms} ms${r.dropped_pii ? ` · ${r.dropped_pii} DROPPED (pii shape)` : ''}${r.cut ? ` · ${r.cut} over 40` : ''}${pack.stats.truncated ? ` · ${pack.stats.truncated} cut by the pack` : ''}${r.needs_more ? ` · NEEDS MORE: ${r.needs_more.reason}` : ''} · ${r.read}`);
    }
    save('tools.json', rows);
    // --pairs: the battery's plans that timed out on Dec 14, each as ONE ask's tools run in parallel on one memo
    if (process.argv.includes('--pairs')) for (const set of [[['agenda', { owner: 'me', from: pre.today, to: pre.today }], ['people', { owner: 'me', limit: 10 }]], [['visitors', { band: 'P1', limit: 5 }], ['agenda', { owner: 'me' }]], [['company_brief', { name: 'Bass Pro' }], ['company_brief', { name: 'Hilton' }]], [['people', { visiting_only: true, heat: 'hot', limit: 5 }], ['open_todos', { limit: 5 }]], [['company_brief', { name: 'GreyOrange' }]], [['top_targets', { limit: 5 }], ['people', { limit: 5 }], ['visitors_not_emailed', {}]]]) {
      shared.clear();
      const base = { auth, today: pre.today, now, names: pre.names, vocab: pre.vocab, sharedFor: id => shared.get(id) || shared.set(id, {}).get(id) };
      const t = Date.now(), rs = await Promise.all(set.map(([n, a]) => runTool(sb, pre.tools.get(n), a, base)));
      log(`PAIR ${set.map(c => c[0]).join(' + ')} · ${Date.now() - t} ms in all · ${rs.map(r => `${r.name} ${r.ms} ms ${r.items.length} rows${r.needs_more ? ` NEEDS MORE ${r.needs_more.reason}` : ''}`).join(' · ')}`);
    }
    const after = await counts();
    log(`${rows.length} calls · slowest ${[...rows].sort((a, b) => b.ms - a.ms).slice(0, 4).map(r => `${r.name} ${r.ms} ms`).join(' · ')} · timed out ${rows.filter(r => r.needs_more?.reason === 'timed out').length} · watched tables ${JSON.stringify(before) === JSON.stringify(after) ? 'unchanged' : 'MOVED'}`);
  } catch (e) { log(`run error: ${e.stack?.split('\n').slice(0, 5).join(' | ')}`); } finally { await cleanup(); }
  process.exit(0);
}

// --truth (0 Claude): the raw rows the battery's verdicts are judged against, read WITHOUT Scout's tools where a join is
// claimed (the account funnel's own first touch stands for "emailed"; the tables for the rest). About 10 reads once
// (~10 MB), ~1 min, cap 4.
if (process.argv.includes('--truth')) {
  const cleanup = tempGuard(async () => {}, { capMs: 4 * 60e3 });
  const { getScoutSupabase } = await imp('api/scout/registry.js');
  const { authForUser } = await imp('api/lib/requireAuth.js');
  const { laDateString } = await imp('api/sales/laDate.js');
  const { addDays } = await imp('api/sales/goalsShared.js');
  const { normName } = await imp('api/sales/normName.js');
  const { salesReads: R, findCompany } = await imp('api/sales/scoutTools.js');
  const sb = await getScoutSupabase();
  const { data: owners } = await svc.from('profiles').select('id, email').eq('is_platform_owner', true);
  const { auth } = await authForUser(svc, { id: owners[0].id, email: owners[0].email });
  const now = Date.now(), today = laDateString(new Date(now)), day = v => (v ? String(v).slice(0, 10) : null), ago = v => (v ? Math.floor((now - Date.parse(`${day(v)}T12:00:00Z`)) / 864e5) : null);
  const out = { today };
  try {
    const members = (await svc.from('business_members').select('user_id, name, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', B).not('user_id', 'is', null)).data.map(m => ({ userId: m.user_id, firstName: ((m.profile?.display_name || m.name || '').trim().split(/\s+/)[0]) || 'Member' }));
    const af = (await R.loadAccountFunnel(sb, B, { cohort: 'all', now })).body.companies, afBy = new Map(af.map(c => [normName(c.name), c]));
    const reached = name => afBy.get(normName(name)) || null;
    // #1 / #12 to-dos
    const todos = async id => { const r = await R.openTodosFor(sb, B, id); return { open: r.total, overdue: r.rows.filter(x => x.due_date && day(x.due_date) < today).length, due_today: r.rows.filter(x => day(x.due_date) === today).length, undated: r.rows.filter(x => !x.due_date).length }; };
    const cy = members.find(m => m.firstName === 'Cyrus');
    out.todos = { jack: await todos(auth.user.id), cyrus: cy ? await todos(cy.userId) : null };
    // #2 / #13 / #14 people
    const ppl = (await R.peopleActivity(sb, B, { window: 'all' })).body.rows;
    out.people = { n: ppl.length, hot: ppl.filter(p => p.heat_band === 'hot').map(p => `${p.name} (${p.company?.name || 'no company'}) heat ${p.heat}`), top: [...ppl].sort((a, b) => (b.heat ?? -1) - (a.heat ?? -1)).slice(0, 8).map(p => `${p.name} · ${p.company?.name || '-'} · ${p.heat} ${p.heat_band} · replied ${p.emails.replied} · clicked ${p.emails.clicked}`) };
    const ppl7 = (await R.peopleActivity(sb, B, { window: '7' })).body.rows.filter(p => p.visits?.visits_7d > 0).sort((a, b) => (b.heat ?? -1) - (a.heat ?? -1));
    out.people_visiting = ppl7.slice(0, 6).map(p => `${p.name} · ${p.company?.name || '-'} · ${p.heat} ${p.heat_band}`);
    // #3 / #17 pins and top targets, with the funnel's last outreach
    const top = (await R.topTargets(sb, B, { limit: 1000 }, { now, meId: auth.user.id })).body.rows;
    const withTouch = x => { const f = reached(x.name); return `${x.name} (${x.type}) · owner ${x.owner || '-'} · ${x.pin ? `pinned ${x.pin.days_left} d left` : x.pin_expired ? 'pin ran out' : 'no pin'} · funnel: ${f ? `${f.touches} outreach, last ${f.last_touch}, ${ago(f.last_touch)} d ago` : 'not approached'} · next ${x.next ? x.next.text.slice(0, 50) : 'none'}`; };
    out.pins_jack = top.filter(x => x.owner_user_id === auth.user.id && (x.pin || x.pin_expired)).map(withTouch);
    out.top5 = top.slice(0, 5).map(withTouch);
    // #5 brokers
    const goals = (await svc.from('sales_goals').select('id, name, category, last_touch_at').eq('business_id', B).eq('goal_type', 'partnership').is('archived_at', null).limit(1000)).data || [];
    const ev = (await svc.from('sales_partner_events').select('goal_id, event, at, touch_type').eq('business_id', B).in('event', ['touch', 'note']).limit(5000)).data || [];
    out.brokers = goals.filter(g => /broker/i.test(String(g.category || ''))).map(g => { const mine = ev.filter(e => e.goal_id === g.id); const f = reached(g.name); return `${g.name} · ${g.category} · events ${mine.length}${mine.length ? ` (last ${day(mine.map(e => e.at).sort().pop())})` : ''} · stamp ${day(g.last_touch_at) || 'none'} · funnel ${f ? `${f.touches} outreach` : 'not approached'}`; });
    out.city_columns = Object.keys((await svc.from('sales_goals').select('*').eq('business_id', B).limit(1)).data?.[0] || {}).filter(c => /city|state|location|hq|region|address/i.test(c));
    // #6 the newest notes that mention Seif
    const notes = (await svc.from('sales_call_notes').select('id, title, call_date, accepted_at, extract, text').eq('business_id', B).order('call_date', { ascending: false }).limit(40)).data;
    const seif = notes.filter(n => /\bseif\b/i.test(`${n.title} ${n.text}`))[0];
    out.seif = seif ? { title: seif.title, date: day(seif.call_date), accepted: !!seif.accepted_at, decisions: (seif.extract?.decisions || []).map(d => String(d.text || '').slice(0, 160)) } : null;
    // #9 campaigns
    const camp = (await R.listCampaigns(sb, B, { now })).body.campaigns;
    out.campaigns = { n: camp.length, with_angle: camp.filter(c => c.angle).length, top_by_replies: [...camp].sort((a, b) => b.metrics.replies.n - a.metrics.replies.n).slice(0, 4).map(c => `${c.name} · delivered ${c.metrics.delivered} · replies ${c.metrics.replies.n} · opens ${c.metrics.human_opens.n} · ${c.verdict_line || 'no verdict'}`) };
    // #10 visitors of the last 7 days x the funnel's approached companies
    const metrics = await R.loadVisitorMetrics(sb, B), first = addDays(today, -7), last = addDays(today, -1), days = [];
    for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
    const vis = (await R.loadVisitorData(sb, B, { window: { date: today, days, first, last }, members, metrics })).filter(c => !c.not_counted);
    const hit = vis.filter(c => reached(c.company));
    out.visitors = { window: `${first} to ${last}`, visiting: vis.length, approached: hit.length, never: vis.length - hit.length, approached_names: hit.map(c => `${c.company} (${reached(c.company).touches}, last ${reached(c.company).last_touch})`), top_never: vis.filter(c => !reached(c.company)).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 12).map(c => `${c.company} ${c.band || ''} ${c.score ?? ''}`) };
    // #11 Upside, #4 / #8 / #15 the records
    for (const name of ['Upside', 'Hilton', 'Bass Pro', 'greyorange', 'Cloudflare']) {
      const c = await findCompany(sb, B, name); if (!c) { out[`rec_${name}`] = null; continue; }
      const b = (await R.companyBrief(sb, { businessId: B, type: c.type, id: c.id })).body, f = reached(b.company.name);
      out[`rec_${name}`] = { record: `${b.company.name} (${c.type})`, owner: b.company.owner, score: b.score ? `${b.score.score} ${b.score.band}` : null, next: b.next_step, funnel: f ? `${f.touches} outreach, last ${f.last_touch}` : 'not approached', lines: b.lines.filter(l => ['company', 'task', 'done', 'call', 'next', 'visit'].includes(l.kind)).map(l => `${l.kind}: ${l.text.slice(0, 150)}`) };
    }
    save('truth.json', out);
    console.log(JSON.stringify(out, null, 1));
  } catch (e) { log(`run error: ${e.stack?.split('\n').slice(0, 5).join(' | ')}`); } finally { await cleanup(); }
  process.exit(0);
}

if (process.argv.includes('--battery')) {
  const PORT = 3987, BASE = `http://localhost:${PORT}`;
  const { ownerSession } = await imp('scripts/verify/lib/ownerSession.mjs');
  const { SESSION_COOKIE } = await imp('api/lib/authUser.js');
  let srv, owner;
  const cleanup = tempGuard(async () => { if (srv) srv.kill(); if (owner) console.log(await owner.release()); }, { capMs: 15 * 60e3 });
  const LEDGER = path.join(OUT, `ledger-run${RUN}.json`);
  const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { asks: [] };
  const write = () => fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
  try {
    owner = await ownerSession(svc);
    ledger.started_at ??= new Date().toISOString(); write();
    // what this run has spent, read from the usage rows themselves (never from the responses)
    const spent = async () => { const { data, error } = await svc.from('business_anthropic_usage').select('call_type, cost_usd, input_tokens, output_tokens').eq('user_id', owner.userId).in('call_type', ['scout_ask', 'scout_plan']).gte('created_at', ledger.started_at); if (error) throw new Error(error.message); return { answers: data.filter(r => r.call_type === 'scout_ask').length, plans: data.filter(r => r.call_type === 'scout_plan').length, usd: data.reduce((n, r) => n + Number(r.cost_usd || 0), 0) }; };
    const asksStored = async () => (await svc.from('sales_scout_asks').select('*', { count: 'exact', head: true }).eq('user_id', owner.userId).gte('asked_at', ledger.started_at)).count;
    const before = await counts();
    srv = spawn('node', ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), BASIC_AUTH_ENABLED: 'false', HK_SCHEDULER: '', HOMELOVER_SCHEDULER: '', APOLLO_API_KEY: '' }, stdio: ['ignore', 'ignore', 'inherit'] });
    for (let i = 0; i < 80; i++) { try { await fetch(`${BASE}/`); break; } catch { await new Promise(r => setTimeout(r, 250)); } }
    const cookie = `${SESSION_COOKIE}=${encodeURIComponent(owner.session.access_token)}`;
    const post = async (p, body) => { const r = await fetch(`${BASE}${p}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(200000) }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* kept as text */ } return { status: r.status, body: json, text: json ? null : text.slice(0, 300) }; };
    for (const [i, q] of BATTERY.entries()) {
      const n = i + 1;
      if (n > CAP.asks) { log(`STOP: ask ${n} is past the battery of ${CAP.asks}`); break; }
      // an ask is sent once; one that failed before any model call was paid for (no usage row) may be sent once more
      const prior = ledger.asks.filter(a => a.n === n);
      if (prior.some(a => !a.unpaid) || prior.length >= 2) { log(`ask ${n}: already sent - not sent again`); continue; }
      const s = await spent();
      if (s.usd >= CAP.usd - 0.06) { log(`STOP: $${s.usd.toFixed(4)} spent - the next ask could pass the cap of $${CAP.usd}`); break; }
      if (s.answers >= CAP.answers || s.plans + 2 > CAP.plans) { log(`STOP: ${s.answers} answers / ${s.plans} plans - at the cap (${CAP.answers} / ${CAP.plans})`); break; }
      const entry = { n, q, pending: true, at: new Date().toISOString() }; ledger.asks.push(entry); write();
      const t = Date.now();
      let r; try { r = await post('/api/scout/ask', { q, scope: B }); } catch (e) { r = { status: 0, body: null, text: e.message }; }
      const b = r.body || {}, u = b.usage || {};
      Object.assign(entry, { pending: false, status: r.status, elapsed_ms: Date.now() - t, error: b.error || r.text || null, plan: b.context_stats?.plan || null, rounds: b.context_stats?.rounds ?? null, tool_ms: b.context_stats?.tool_ms || null, reads: b.context_stats?.reads || null, rows: b.context_stats ? Object.values(b.context_stats.rows_by_entity || {}).reduce((x, y) => x + y, 0) : null, lines: b.context_stats?.lines ?? null, truncated: b.context_stats?.truncated ?? null, dropped_pii: b.context_stats?.dropped_pii ?? null,
        usage: u, read_line: b.read_line || null, withheld: b.withheld ?? null, cant: b.cant?.reason || null, unverified: b.unverified || null, try: b.try || null, sections: (b.sections || []).map(x => `${x.title} (${x.rows.length})`), answer_md: b.answer_md || null, ask_id: b.ask_id || null });
      write();
      if (r.status !== 200) { const s2 = await spent(); entry.unpaid = s2.answers === s.answers && s2.plans === s.plans; write(); log(`ask ${n}: HTTP ${r.status} ${entry.error || ''} · ${entry.unpaid ? 'no model call was paid for' : 'a model call WAS paid for'} - STOP, nothing more is sent`); break; }
      const plan = (entry.plan || []).map(p => `${p.round > 1 ? 'r2 ' : ''}${p.tool}${Object.keys(p.args).length ? JSON.stringify(p.args) : ''}`).join(' + ') || '-';
      log(`ask ${n}: HTTP ${r.status} · ${plan} · ${entry.rows ?? '?'} rows · plan ${u.plan?.input_tokens ?? '?'} in (${u.plan?.cached_tokens ?? 0} cached, ${(u.plan?.input_tokens ?? 0) - (u.plan?.cached_tokens ?? 0)} uncached) x${u.plan_calls ?? '?'} · answer ${u.answer?.input_tokens ?? '-'} in / ${u.answer?.output_tokens ?? '-'} out · $${Number(u.cost_usd || 0).toFixed(4)} · ${Math.round((Date.now() - t) / 100) / 10} s${entry.error ? ` · ERROR ${entry.error}` : ''}`);
      log(`   ${String(entry.answer_md || entry.cant || '').replace(/\s+/g, ' ').split(' ').slice(0, 60).join(' ')}`);
    }
    const s = await spent(), after = await counts(), stored = await asksStored();
    ledger.totals = { ...s, asks_sent: ledger.asks.length, asks_stored: stored, watched: JSON.stringify(before) === JSON.stringify(after) ? 'unchanged' : { before, after } }; write();
    log(`TOTAL: ${ledger.asks.length} asks sent · ${s.answers} STANDARD answers · ${s.plans} FAST plans · $${s.usd.toFixed(4)} (from the usage rows) · ${stored} asks stored · watched tables ${JSON.stringify(before) === JSON.stringify(after) ? 'unchanged' : `MOVED ${JSON.stringify(before)} -> ${JSON.stringify(after)}`}`);
  } catch (e) { log(`run error: ${e.stack?.split('\n').slice(0, 4).join(' | ')}`); } finally { await cleanup(); }
  process.exit(0);
}
