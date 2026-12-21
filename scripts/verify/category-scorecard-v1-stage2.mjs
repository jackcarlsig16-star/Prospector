// category-scorecard-v1 Stage 2 - the live check of the API. 0 Claude (the key is dropped), no browser (Stage 2 has no screen).
// DECLARED before it runs:
//   Apollo  0 credits. The accounts pull paged to the end (18 pages expected for about 1,735 accounts; the adapter's
//           own cap is 25) + GET /labels x1 + ruling 10's GET /account_stages x1 = 20 expected. Ruling 10's second
//           call (a filtered accounts search) is NOT made: the widened pull already carries account_stage_id.
//           HARD cap 28 EVER, kept in the ledger and checked at the fetch seam; the reduced answers are cached, so a
//           re-run makes 0 calls. L10: an account is reduced by the adapter before anything is kept or printed.
//   DB      HomeLover is READ-ONLY: a non-GET that does not name the temp workspace is refused at the fetch seam.
//           One full read set (about 25 paged selects), the account funnel once, the latest accounts + sequences
//           snapshots (2 rows), about 30 small reads. Est. 60 s, cap 5 min.
//   Temp    ONE temp workspace ("ZZ CS2 …") for the writes, so the real CHECK constraints are exercised: 16 default
//           verticals, 2 employers, 3 imported targets, 102 actuals x 2 runs, 1 list read. Deleted at the end
//           (ON DELETE CASCADE), also on abort.
// Usage: caffeinate -i node scripts/verify/category-scorecard-v1-stage2.mjs
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const tempGuard = require(ROOT + '/scripts/verify/lib/tempGuard.cjs');

const APOLLO_CAP = 28, DIR = path.join(ROOT, '.screenshots/category-scorecard-v1'), REPORT = path.join(ROOT, 'audits/category-scorecard-v1-stage2-live.txt');
const LEDGER = path.join(DIR, 'stage2-apollo-ledger.json'), CACHE = path.join(DIR, 'stage2-apollo-reduced.json');
fs.mkdirSync(DIR, { recursive: true });
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { calls: [] };
const supaHost = new URL(process.env.SUPABASE_URL).host;
const net = { gets: 0, tempWrites: 0 }, temp = { id: null, allow: new Set() };
const MARK = 'ZZ CS2 ';
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (url.host === supaHost) {
    if (['GET', 'HEAD'].includes(method)) { net.gets++; return realFetch(input, init); }
    const text = `${decodeURIComponent(url.search)} ${typeof init.body === 'string' ? init.body : ''}`;
    const ok = (temp.id && text.includes(temp.id)) || (url.pathname.endsWith('/businesses') && method === 'POST' && text.includes(MARK)) || [...temp.allow].some(x => text.includes(x));
    if (!ok) throw new Error(`guard: refused write ${method} ${url.pathname} (not the temp workspace)`);
    net.tempWrites++;
    return realFetch(input, init);
  }
  if (url.host === 'api.apollo.io') {
    if (ledger.calls.length >= APOLLO_CAP) throw new Error(`guard: Apollo call ${APOLLO_CAP + 1} refused - STOP`);
    ledger.calls.push({ at: new Date().toISOString(), call: `${method} ${url.pathname}` });
    fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
    return realFetch(input, init);
  }
  throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
};

const { createClient } = require('@supabase/supabase-js');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { apolloRequest } = await import('../../api/sales/apolloClient.js');
const accountsAdapter = await import('../../api/sales/adapters/accounts.js');
const lists = await import('../../api/sales/apolloLists.js');
const cat = await import('../../api/sales/categoryScorecard.js');
const { loadVerticals } = await import('../../api/sales/verticals.js');
const { loadAccountFunnel } = await import('../../api/sales/accountFunnelRoutes.js');
const { undoFlow } = await import('../../api/sales/flowEvents.js');
const { salesTools } = await import('../../api/sales/scoutTools.js');
const { normName } = await import('../../api/sales/normName.js');
const { bareDomain } = await import('../../src/utils/weeklyTargets.js');
const { CATEGORY_MEASURES, EXPORT_HEADER, UNCATEGORISED } = await import('../../src/utils/categoryScorecard.js');
const { watch } = await import('./lib/watch.mjs');

const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const T0 = Date.now(), lines = [], results = [];
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${String(e.message).split('\n')[0]}`); }
};
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };

const HL = must(await svc.from('businesses').select('id').ilike('name', 'homelover'))[0].id;
const removeTemp = async () => {
  if (!temp.id) return;
  must(await svc.from('businesses').delete().eq('id', temp.id).select('id'));
  say(`temp workspace removed (${temp.id.slice(0, 8)})`);
  temp.id = null;
};
const cleanup = tempGuard(removeTemp, { capMs: 300000 });
const mine = q => q.eq('business_id', HL);
const WATCHED = ['sales_opportunities', 'sales_targets', 'sales_goals', 'sales_verticals', 'sales_vertical_events', 'sales_flow_events', 'sales_category_weekly_targets', 'sales_category_weekly_actuals', 'sales_category_scorecard_events', 'sales_settings', 'sales_settings_events', 'sales_raw_snapshots', 'sales_metrics_daily']
  .map(table => ({ table, where: mine }));
const tables = await watch(svc, [...WATCHED, 'businesses']);
say(`category-scorecard-v1-stage2 · declared: Apollo 20 expected / hard cap ${APOLLO_CAP}, 0 credits · HomeLover read-only · one temp workspace · cap 5 min`);

try {
  // ── Apollo: the widened pull, the lists, the account stages ───────────────────────────────────────────────────────
  let apollo = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : null;
  if (!apollo) {
    const ctx = { callCounter: { count: 0, max: APOLLO_CAP }, endpointCounts: {} };
    const accounts = await accountsAdapter.fetchRecords(ctx);
    const pull = ctx.accountsPull, afterPull = ctx.callCounter.count;
    const labels = await lists.listReads.labels(ctx);
    const stagesRaw = await apolloRequest({ method: 'GET', path: '/account_stages', ctx });
    const stages = (stagesRaw?.account_stages || []).map(s => ({ id: s.id, name: s.name }));
    apollo = { read_at: new Date().toISOString(), accounts, pull, labels, stages, calls: { accounts: afterPull, labels: 1, account_stages: 1, total: ctx.callCounter.count } };
    fs.writeFileSync(CACHE, JSON.stringify(apollo));
  }
  say(`Apollo (read ${apollo.read_at}): ledger ${ledger.calls.length}/${APOLLO_CAP} calls ever · this read ${apollo.calls.total} = accounts ${apollo.calls.accounts} + labels 1 + account_stages 1 · 0 credits`);

  const [snapBefore, seqSnap] = await Promise.all([
    svc.from('sales_raw_snapshots').select('payload, captured_at').eq('business_id', HL).eq('entity', 'accounts').order('captured_at', { ascending: false }).limit(1).maybeSingle().then(must),
    svc.from('sales_raw_snapshots').select('payload').eq('business_id', HL).eq('entity', 'sequences').order('captured_at', { ascending: false }).limit(1).maybeSingle().then(must),
  ]);
  await check('accounts pull: paged to the end under the declared cap, label_ids + account_stage_id kept, nothing else added', async () => {
    const a = apollo.accounts, p = apollo.pull;
    ok(!p.truncated && p.pages === p.total_pages && p.pages <= accountsAdapter.ACCOUNTS_MAX_PAGES, `pages ${p.pages} of ${p.total_pages}`);
    ok(a.length === p.total_entries, `${a.length} read, Apollo says ${p.total_entries}`);
    const keys = [...new Set(a.flatMap(x => Object.keys(x)))].sort().join(', ');
    ok(keys === 'account_stage_id, contact_campaign_status_tally, contact_emailer_campaign_ids, domain, id, label_ids, name, num_contacts, organization_id', `kept fields: ${keys}`);
    return `${a.length} accounts in ${p.pages} pages (cap ${accountsAdapter.ACCOUNTS_MAX_PAGES}) · with a list ${a.filter(x => x.label_ids.length).length} · with a stage ${a.filter(x => x.account_stage_id).length} · with organization_id ${a.filter(x => x.organization_id).length}`;
  });
  await check('the 1,000-account truncation, before / after (the same toMetrics, the same sequences)', async () => {
    const cohortById = Object.fromEntries((seqSnap?.payload || []).map(s => [s.id, s.cohort]));
    const m = records => accountsAdapter.toMetrics(records, 'x', { sequenceCohortById: cohortById }).rows;
    const before = m(snapBefore.payload), after = m(apollo.accounts);
    const all = (rows, key) => rows.find(r => r.metric_key === key && r.dim_type === 'all')?.value;
    const cohorts = rows => rows.filter(r => r.dim_type === 'cohort');
    say(`    before (stored snapshot of ${String(snapBefore.captured_at).slice(0, 16)}Z): accounts ${all(before, 'accounts_total')} · companies in cadence ${all(before, 'companies_in_cadence')} · cohort rows ${cohorts(before).length} (${cohorts(before).reduce((s, r) => s + r.value, 0)} company-cohort counts)`);
    say(`    after  (paged to the end):                          accounts ${all(after, 'accounts_total')} · companies in cadence ${all(after, 'companies_in_cadence')} · cohort rows ${cohorts(after).length} (${cohorts(after).reduce((s, r) => s + r.value, 0)} company-cohort counts)`);
    const names = [...new Set([...cohorts(before), ...cohorts(after)].map(r => r.dim_value))].sort();
    for (const c of names) { const b = cohorts(before).find(r => r.dim_value === c)?.value ?? 0, a = cohorts(after).find(r => r.dim_value === c)?.value ?? 0; if (a !== b) say(`      ${c}: ${b} -> ${a}`); }
    ok(all(after, 'accounts_total') >= all(before, 'accounts_total'), 'the full pull holds fewer accounts than the truncated one');
    return `accounts ${all(before, 'accounts_total')} -> ${all(after, 'accounts_total')} · in cadence ${all(before, 'companies_in_cadence')} -> ${all(after, 'companies_in_cadence')} · cohort rows ${cohorts(before).length} -> ${cohorts(after).length}`;
  });

  // ── the list read, DRY, on a mapping held in memory (the owner's mapping does not exist until Stage 3) ───────────────
  const table = await loadVerticals(svc, HL);
  const code = c => new RegExp(`(^|[-\\s])${c}([-\\s|]|$)`);
  const mapped = table.rows.map(v => ({ ...v, apollo_label_ids: v.short_code ? apollo.labels.filter(l => code(v.short_code).test(l.name)).map(l => l.id) : [] }));
  const swapLabels = lists.listReads.labels;
  await check('list read (dry run, mapping by short code in memory, nothing written): the ledger', async () => {
    ok(table.rows.every(v => !(v.apollo_label_ids || []).length), 'a mapping is stored already - read it for real instead');
    lists.listReads.labels = async () => apollo.labels;
    const ctx = { callCounter: { count: apollo.calls.total, max: 50 }, endpointCounts: {} };
    const r = await lists.runListRead(svc, { businessId: HL, accounts: apollo.accounts, ctx, pull: apollo.pull, apply: false, verticals: mapped });
    const d = r.ledger;
    ok(!r.applied && d.pages <= 25, 'not a dry run');
    for (const l of d.by_list.sort((a, b) => String(a.name).localeCompare(String(b.name)))) say(`    ${String(l.name).slice(0, 44).padEnd(44)} -> ${l.verticals.join(', ').padEnd(22)} accounts ${String(l.accounts).padStart(4)} · not in Prospector ${l.not_in_prospector}`);
    say(`    would write ${d.written}: ${Object.entries(r.plan.writes.reduce((m, w) => { const k = `${w.type} -> ${w.vertical}${w.was ? ` (over ${w.was_via})` : ''}`; m[k] = (m[k] || 0) + 1; return m; }, {})).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none'}`);
    return `pages ${d.pages} · accounts ${d.accounts} · lists ${d.lists} · in a mapped list ${d.in_lists} · matched ${d.matched} (account id ${d.matched_by.account_id} · domain ${d.matched_by.domain} · name ${d.matched_by.name}) · would write ${d.written} · kept typed ${d.kept_typed} · two lists ${d.two_lists} · not in Prospector ${d.not_in_prospector} · sequenced not in Prospector ${d.sequenced_not_in_prospector} · organization ids to store ${d.org_ids_stored} · main counter ${d.main_counter}`;
  });
  lists.listReads.labels = swapLabels;

  // ── ruling 10: Apollo's Current Client against Prospector's client states ───────────────────────────────────────────
  await check('D12 / ruling 10: Apollo stage Current Client vs Prospector (a line, never a write)', async () => {
    const stage = apollo.stages.find(s => /current client/i.test(s.name || ''));
    ok(stage, `no Current Client stage among: ${apollo.stages.map(s => s.name).join(', ')}`);
    const theirs = apollo.accounts.filter(a => a.account_stage_id === stage.id);
    const opps = must(await svc.from('sales_opportunities').select('id, organization, domain, apollo_account_id, client_status, stage').eq('business_id', HL).is('archived_at', null).not('client_status', 'is', null));
    say(`    Apollo stages: ${apollo.stages.map(s => `${s.name} ${apollo.accounts.filter(a => a.account_stage_id === s.id).length}`).join(' · ')}`);
    for (const a of theirs) {
      const o = opps.find(x => x.apollo_account_id === a.id) || opps.find(x => bareDomain(x.domain) && bareDomain(x.domain) === bareDomain(a.domain)) || opps.find(x => normName(x.organization || '') === normName(a.name || ''));
      say(`    Apollo Current Client: ${a.name} -> ${o ? `Prospector ${o.organization}: client_status ${o.client_status}, stage ${o.stage}${['signed', 'launched'].includes(o.client_status) ? ' (agree)' : ' (DISAGREE: not signed in Prospector)'}` : 'no Prospector employer with a client status (DISAGREE)'}`);
    }
    for (const o of opps) if (!theirs.some(a => a.id === o.apollo_account_id || normName(a.name || '') === normName(o.organization || ''))) say(`    Prospector ${o.organization}: client_status ${o.client_status} -> not at Current Client in Apollo`);
    return `Apollo Current Client ${theirs.length} · Prospector employers with a client status ${opps.length} (signed or launched ${opps.filter(o => ['signed', 'launched'].includes(o.client_status)).length})`;
  });

  // ── the reader on HomeLover: one read set, reused ───────────────────────────────────────────────────────────────────
  const loadOnce = cat.categoryReads.inputs; let hlInputs = null;
  cat.categoryReads.inputs = (sb, b, base) => (b === HL ? (hlInputs ||= loadOnce(sb, b, base)) : loadOnce(sb, b, base));
  let body12 = null;
  await check('GET goals/category-scorecard: week, ytd and 12m; one row per vertical with any fact', async () => {
    const [w, y, m] = await Promise.all(['week', 'ytd', '12m'].map(window => cat.loadCategoryScorecard(svc, HL, { window })));
    ok([w, y, m].every(r => r.status === 200), `status ${[w, y, m].map(r => r.status)}`);
    body12 = m.body;
    const keys = b => b.rows.map(r => r.vertical_key).join(',');
    ok(keys(w.body) === keys(y.body) && keys(y.body) === keys(m.body), 'the three windows list different rows');
    ok(m.body.rows.every(r => r.companies.length > 0), 'a row with no company');
    ok(new Set(m.body.rows.map(r => r.vertical_key)).size === m.body.rows.length, 'a vertical twice');
    say(`    start ${y.body.start} (${y.body.start_from}) · to date started: ${y.body.started} · last synced ${y.body.last_synced || 'not yet synced'} · gaps ${JSON.stringify(m.body.gaps)}`);
    say(`    12 months, actuals:   ${m.body.measures.map(x => x.label).join(' · ')} · companies`);
    for (const r of m.body.rows) say(`      ${r.label.padEnd(30)} ${CATEGORY_MEASURES.map(k => String(r.cells[k].actual).padStart(5)).join(' ')}  ${String(r.companies.length).padStart(4)}${r.no_list ? '  no list' : ''}`);
    return `${m.body.rows.length} rows (${m.body.rows.filter(r => r.vertical_key !== UNCATEGORISED).length} verticals${m.body.rows.some(r => r.vertical_key === UNCATEGORISED) ? ' + Uncategorised' : ''}) · this week contacted ${w.body.rows.reduce((s, r) => s + r.cells.contacted.actual, 0)} · every cell "no target" (none imported): ${m.body.rows.every(r => Object.values(r.cells).every(c => c.text === 'no target'))}`;
  });
  await check('one category hand-checked against the Explorer’s list (the account funnel’s vertical filter), same company ids', async () => {
    const row = [...body12.rows].filter(r => r.vertical_key !== UNCATEGORISED).sort((a, b) => b.companies.length - a.companies.length)[0];
    const f = await loadAccountFunnel(svc, HL, { vertical: row.vertical_key });
    ok(f.status === 200, `funnel ${f.status}`);
    const funnelIds = f.body.companies.filter(c => c.id).map(c => c.key).sort(), drawerIds = row.companies.map(c => c.key).sort();
    const missing = funnelIds.filter(k => !drawerIds.includes(k)), extra = drawerIds.filter(k => !funnelIds.includes(k));
    ok(!missing.length, `${missing.length} funnel companies are not in the drawer: ${missing.slice(0, 3).join(', ')}`);
    say(`    ${row.label}: first ids ${drawerIds.slice(0, 3).map(k => k.slice(0, 17)).join(' · ')} …`);
    return `${row.label}: funnel ${funnelIds.length} companies with a record (+ ${f.body.companies.length - funnelIds.length} with none, in no row) · drawer ${drawerIds.length} · same ids ${funnelIds.length - missing.length} · drawer only ${extra.length} (signed or sequenced, never approached)`;
  });
  await check('export: D11 columns, byte-stable', async () => {
    const a = await cat.exportCategoryScorecard(svc, HL, { window: '12m' }), b = await cat.exportCategoryScorecard(svc, HL, { window: '12m' }), y = await cat.exportCategoryScorecard(svc, HL, { window: 'ytd' });
    const head = a.body.csv.split('\n')[0];
    ok(head === EXPORT_HEADER.join(',') && head === 'category,week_start,measure,target,actual,ytd_target,ytd_actual,lives_via_channel,basis', `header ${head}`);
    ok(a.body.csv === b.body.csv, 'two exports differ');
    ok(!/@/.test(a.body.csv), 'an @ in the export');
    return `12m ${a.body.lines} lines · ytd ${y.body.lines} lines (the to-date window opens ${hlInputs ? (await hlInputs).start : '?'})`;
  });
  await check('Scout tool category_scorecard: read-only, the pill', async () => {
    const tool = salesTools.find(t => t.name === 'category_scorecard');
    const r = await tool.run(svc, { businessId: HL, now: Date.now() }, { window: '12m' });
    ok(tool.pill?.text === 'how is each category tracking', 'pill');
    ok(r.items.length === body12.rows.length + 1, `${r.items.length} items`);
    say(`    ${r.items[0].text}`);
    say(`    ${r.items[1].text.slice(0, 300)}`);
    return r.read;
  });
  cat.categoryReads.inputs = loadOnce;

  // ── the writes, in a temp workspace on the real database ────────────────────────────────────────────────────────────
  const tag = `${MARK}${Date.now().toString(36)}`;
  temp.id = must(await svc.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id;
  const tv = await loadVerticals(svc, T);
  const NOW = Date.now();
  await check('temp: targets import on a 3-row fixture - plan lists 3 and writes 0, act writes 3, Undo removes 3', async () => {
    const csv = `category,week_start,month,measure,target\n${tv.rows[0].short_code},2027-01-04,,contacted,12\n${tv.rows[1].label},2027-01-04,,replied,3\n${tv.rows[2].key},,2027-01,first_meeting,4\nNorthwind Invented,2027-01-04,,signed,1\n`;
    const count = async () => must(await svc.from('sales_category_weekly_targets').select('id').eq('business_id', T)).length;
    const plan = await cat.planTargetsImport(svc, { businessId: T, body: { csv } });
    ok(plan.status === 200 && plan.body.unmapped.join() === 'Northwind Invented', `plan ${plan.status} ${JSON.stringify(plan.body.unmapped || plan.body.error)}`);
    const csv3 = csv.replace(',,2027-01,first_meeting', ',2027-01-11,,first_meeting');
    const p3 = await cat.planTargetsImport(svc, { businessId: T, body: { csv: csv3 } });
    ok(p3.body.writes === 3 && (await count()) === 0, `plan writes ${p3.body.writes}, stored ${await count()}`);
    const act = await cat.actTargetsImport(svc, { businessId: T, userId: null, body: { csv: csv3, filename: 'fixture.csv', expect: 3 }, now: NOW });
    ok(act.status === 200 && act.body.written === 3 && (await count()) === 3, `act ${act.status} wrote ${act.body.written}`);
    const month = await cat.planTargetsImport(svc, { businessId: T, body: { csv } });
    const undo = await cat.undoTargetsImport(svc, { businessId: T, userId: null, eventId: act.body.event.id, now: NOW + 1000 });
    ok(undo.status === 200 && undo.body.removed === 3 && (await count()) === 0, `undo ${undo.status} removed ${undo.body.removed}, left ${await count()}`);
    return `${p3.body.line} · act wrote 3 · undo removed 3 · the month row splits over ${month.body.from_month} Mondays (${month.body.line})`;
  });
  await check('temp: Monday write-now - exactly verticals x measures rows for the closed week, idempotent', async () => {
    const count = async () => must(await svc.from('sales_category_weekly_actuals').select('id').eq('business_id', T)).length;
    const a = await cat.writeCategoryActuals(svc, { businessId: T, origin: 'system', now: NOW });
    ok(a.status === 200, `write ${a.status} ${a.body.error || ''}`);
    const want = (tv.rows.length + 1) * CATEGORY_MEASURES.length, first = await count();
    const b = await cat.writeCategoryActuals(svc, { businessId: T, origin: 'manual', confirm: true, now: NOW + 1000 });
    const ask = await cat.writeCategoryActuals(svc, { businessId: T, origin: 'manual', now: NOW + 2000 });
    ok(first === want && (await count()) === want && b.body.written === want && ask.status === 409, `rows ${first} then ${await count()}, want ${want}; by hand without confirm ${ask.status}`);
    return `week ${a.body.week_start} · (${tv.rows.length} verticals + Uncategorised) x ${CATEGORY_MEASURES.length} measures = ${want} rows · second run ${want} rows still · by hand it asks first (409)`;
  });
  await check('temp: a list read that writes - apollo_list on the record, a typed vertical kept, ran-today guard, Undo restores', async () => {
    const [v0, v1, v2] = tv.rows.filter(v => v.kind === 'employer');
    const made = must(await svc.from('sales_opportunities').insert([
      { business_id: T, organization: `${tag} Filled`, apollo_account_id: 'zz-acc-1', vertical: v1.key, vertical_via: 'naics' },
      { business_id: T, organization: `${tag} Typed`, apollo_account_id: 'zz-acc-2', vertical: v2.key, vertical_via: null },
    ]).select('id, organization'));
    must(await svc.from('sales_verticals').update({ apollo_label_ids: ['zz-list-1'] }).eq('business_id', T).eq('key', v0.key).select('id'));
    const { forgetVerticals } = await import('../../api/sales/verticals.js'); forgetVerticals(svc, T);
    lists.listReads.labels = async ctx => { ctx.callCounter.count += 0; return [{ id: 'zz-list-1', name: 'ZZ-TEMP-LIST', count: 2 }]; };
    const accounts = [{ id: 'zz-acc-1', name: 'x', domain: null, organization_id: 'zz-org-1', label_ids: ['zz-list-1'] }, { id: 'zz-acc-2', name: 'y', domain: null, organization_id: null, label_ids: ['zz-list-1'] }];
    ok(!(await lists.listsRanToday(svc, T)), 'ran today before any run');
    const r = await lists.runListRead(svc, { businessId: T, accounts, ctx: { callCounter: { count: 0, max: 5 }, endpointCounts: {} }, pull: { pages: 1, total_pages: 1, truncated: false } });
    const rows = must(await svc.from('sales_opportunities').select('id, vertical, vertical_via, apollo_org_id').eq('business_id', T).order('organization'));
    ok(r.ledger.written === 1 && r.ledger.kept_typed === 1, `written ${r.ledger.written}, kept typed ${r.ledger.kept_typed}`);
    ok(rows[0].vertical === v0.key && rows[0].vertical_via === 'apollo_list' && rows[0].apollo_org_id === 'zz-org-1' && rows[1].vertical === v2.key && rows[1].vertical_via === null, `rows ${JSON.stringify(rows)}`);
    ok(await lists.listsRanToday(svc, T), 'the ledger row did not mark today as run');
    const ev = must(await svc.from('sales_flow_events').select('id, text').eq('business_id', T).eq('kind', 'vertical_fill'));
    ok(ev.length === 1, `${ev.length} flow events`);
    temp.allow.add(ev[0].id);
    const u = await undoFlow(svc, { businessId: T, eventId: ev[0].id, byUser: null });
    const back = must(await svc.from('sales_opportunities').select('vertical, vertical_via').eq('business_id', T).eq('id', made.find(m => / Filled$/.test(m.organization)).id))[0];
    ok(u.status === 200 && back.vertical === v1.key && back.vertical_via === 'naics', `undo ${u.status} ${JSON.stringify(u.body)} -> ${JSON.stringify(back)}`);
    return `${r.line} · "${ev[0].text}" · Undo -> ${back.vertical} / ${back.vertical_via} · the second read of the day is skipped by the guard (the sync asks listsRanToday first)`;
  });
  lists.listReads.labels = swapLabels;
} catch (e) {
  results.push(false); say(`FAIL (script) - ${e.message}`);
} finally {
  await cleanup();
}

const w = await tables.done();
say(w.tables);
say(`net: ${net.gets} DB reads · ${net.tempWrites} writes, every one inside the temp workspace · Apollo ledger ${ledger.calls.length}/${APOLLO_CAP}: ${Object.entries(ledger.calls.reduce((m, c) => { m[c.call] = (m[c.call] || 0) + 1; return m; }, {})).map(([k, n]) => `${k} x${n}`).join(' · ') || 'none'}`);
say(`${results.filter(Boolean).length}/${results.length} PASS · ${w.line}`);
fs.writeFileSync(REPORT, lines.join('\n') + '\n');
console.log(`report: audits/category-scorecard-v1-stage2-live.txt`);
process.exit(results.every(Boolean) && w.restored ? 0 : 1);
