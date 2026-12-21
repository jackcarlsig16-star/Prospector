// category-scorecard-v1 Stage 0 (REVISION 3; run under REVISION 2, same steps) - READ-ONLY. 0 writes (any non-GET to Supabase throws), 0 Claude (the key
// is dropped), HomeLover only.
// DECLARED before it runs:
//   DB      about 20 reads: 5 one-row column probes, sales_verticals, the three record tables whole, the sequenced
//           accounts, the latest stored accounts snapshot (one row, about 1,700 accounts), 7 sync runs, the scorecard
//           tables' counts, the Fortune 500 import event. Under 8,000 rows, about 20 s, cap 3 min.
//   Apollo  2 calls, HARD cap 3 EVER (kept in LEDGER, checked at the fetch seam, so a re-run cannot pass 3; a re-run
//           reads the reduced answers from CACHE): GET /labels once + ONE POST /accounts/search per_page 5 on the
//           smallest PTR list. 0 credits. L10: an account is reduced to its field NAMES plus {organization_id,
//           account_id, domain, name, label_ids, typed_custom_fields} before anything is printed or kept.
// Usage: caffeinate -i node scripts/verify/category-scorecard-v1-stage0.mjs
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
setTimeout(() => { console.log('ABORT 3 min cap'); process.exit(2); }, 180000).unref();

const APOLLO_CAP = 3, DIR = path.join(ROOT, '.screenshots/category-scorecard-v1');
const LEDGER = path.join(DIR, 'apollo-ledger.json'), CACHE = path.join(DIR, 'apollo-reduced.json');
fs.mkdirSync(DIR, { recursive: true });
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
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { apolloRequest } = await import('../../api/sales/apolloClient.js');
const { normName } = await import('../../api/sales/normName.js');
const { classifyRecords } = await import('../../api/sales/planMath.js');
const { loadVerticals } = await import('../../api/sales/verticals.js');
const { watch } = await import('./lib/watch.mjs');

const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const HL = must(await svc.from('businesses').select('id').ilike('name', 'homelover'))[0].id;
const all = (t, cols, build = q => q, order = 'id') => selectAllPages(() => build(svc.from(t).select(cols).eq('business_id', HL)).order(order));
const tally = (list, f) => { const m = new Map(); for (const x of list) { const k = String(f(x)); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
const words = pairs => pairs.map(([k, n]) => `${k} ${n}`).join(' · ') || 'none';
const say = (...a) => console.log(...a);
const dom = d => String(d || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').trim();
// L10: a value that could be an address or a phone number is never printed.
const safe = v => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s == null ? 'null' : /@|\d{7,}|\d{3}[-. )]\d{3}/.test(s) ? '[withheld]' : s.slice(0, 40); };

const WATCHED = ['sales_opportunities', 'sales_targets', 'sales_goals', 'sales_verticals', 'sales_vertical_events', 'sales_flow_events', 'sales_weekly_targets', 'sales_weekly_actuals', 'sales_settings'];
const tables = await watch(svc, WATCHED);
say(`watched before: ${Object.entries(tables.before).map(([t, n]) => `${t} ${n}`).join(' · ')}`);

// ── Apollo: 2 calls ─────────────────────────────────────────────────────────────────────────────────────────────────
let apollo = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : null;
if (!apollo) {
  const ctx = { callCounter: { count: 0, max: APOLLO_CAP }, endpointCounts: {} };
  const raw = await apolloRequest({ method: 'GET', path: '/labels', ctx });
  const list = Array.isArray(raw) ? raw : raw?.labels || [];
  const labels = list.map(l => ({ id: l.id, name: l.name, modality: l.modality, count: l.cached_count ?? null }));
  const label_keys = [...new Set(list.flatMap(l => Object.keys(l)))].sort();
  const ptr = labels.filter(l => l.modality === 'accounts' && /^PTR-/i.test(l.name || '') && l.count > 0).sort((a, b) => a.count - b.count || a.name.localeCompare(b.name))[0];
  let sample = null;
  if (ptr) {
    const json = await apolloRequest({ method: 'POST', path: '/accounts/search', body: { account_label_ids: [ptr.id], page: 1, per_page: 5 }, ctx });
    const accounts = json?.accounts || [];
    sample = {
      list: ptr, pagination: json?.pagination || null, top_keys: Object.keys(json || {}).sort(),
      account_keys: [...new Set(accounts.flatMap(a => Object.keys(a)))].sort(),
      accounts: accounts.map(a => ({ organization_id: a.organization_id ?? null, account_id: a.id ?? null, domain: a.domain ?? null, name: a.name ?? null, label_ids: a.label_ids ?? null, account_stage_id: a.account_stage_id ?? null, typed_custom_fields: Object.fromEntries(Object.entries(a.typed_custom_fields || {}).map(([k, v]) => [k, safe(v)])) })),
    };
  }
  apollo = { read_at: new Date().toISOString(), labels_total: list.length, label_keys, labels, sample, calls: ctx.callCounter.count };
  fs.writeFileSync(CACHE, JSON.stringify(apollo, null, 1));
}
say(`\n== APOLLO (read ${apollo.read_at}; ledger ${ledger.calls.length}/${APOLLO_CAP}: ${ledger.calls.map(c => c.call).join(' · ')}) ==`);
say(`labels: ${apollo.labels_total} in all · modalities ${words(tally(apollo.labels, l => l.modality))} · label fields: ${apollo.label_keys.join(', ')}`);
const acctLabels = apollo.labels.filter(l => l.modality === 'accounts').sort((a, b) => String(a.name).localeCompare(String(b.name)));
say(`account lists: ${acctLabels.length} · members summed ${acctLabels.reduce((n, l) => n + (l.count || 0), 0)}`);
for (const l of acctLabels) say(`  ${String(l.name).padEnd(44)} ${String(l.count).padStart(5)}  ${l.id}`);
if (apollo.sample) {
  const s = apollo.sample;
  say(`sample: list ${s.list.name} (${s.list.count}) · pagination ${JSON.stringify(s.pagination)} · response keys ${s.top_keys.join(', ')}`);
  say(`account field names (${s.account_keys.length}): ${s.account_keys.join(', ')}`);
  for (const a of s.accounts) say(`  reduced: ${JSON.stringify(a)}`);
} else say('sample: no PTR account list with a member');

// ── DB ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const keysOf = async t => Object.keys(must(await svc.from(t).select('*').eq('business_id', HL).limit(1))[0] || {});
const [oppKeys, tgtKeys, goalKeys, runKeys, settingKeys] = await Promise.all(['sales_opportunities', 'sales_targets', 'sales_goals', 'sales_sync_runs', 'sales_settings'].map(keysOf));
const ID_RE = /apollo|domain|organization_id|account_id/i;
say('\n== (c) id columns on the record tables ==');
say(`sales_opportunities: ${oppKeys.filter(k => ID_RE.test(k)).join(', ')}`);
say(`sales_targets:       ${tgtKeys.filter(k => ID_RE.test(k)).join(', ')}`);
say(`sales_goals:         ${goalKeys.filter(k => ID_RE.test(k)).join(', ')}`);
const pick = (keys, want) => want.filter(k => keys.includes(k)).join(', ');
const OPP = pick(oppKeys, ['id', 'organization', 'apollo_account_id', 'apollo_org_id', 'domain', 'stage', 'client_status', 'signed_date', 'archived_at', 'cohort', 'vertical', 'vertical_via', 'apollo_firmographics', 'fortune_500', 'employees']);
const TGT = pick(tgtKeys, ['id', 'name', 'apollo_account_id', 'apollo_org_id', 'employer_id', 'domain', 'status', 'suggested_category', 'kind', 'vertical', 'vertical_via', 'apollo_firmographics', 'fortune_500', 'archived_at']);
const GOAL = pick(goalKeys, ['id', 'name', 'apollo_account_id', 'apollo_org_id', 'company_domain', 'category', 'vertical', 'vertical_via', 'apollo_firmographics', 'pipeline_status', 'archived_at', 'strategic']);

const [vertRows, verticals, opps, targets, partners, sequenced, snap, runs, wt, wa, f500, settings] = await Promise.all([
  all('sales_verticals', 'key, label, short_code, code_source, kind, sort, archived_at', q => q, 'sort'),
  loadVerticals(svc, HL),
  all('sales_opportunities', OPP), all('sales_targets', TGT), all('sales_goals', GOAL, q => q.eq('goal_type', 'partnership')),
  all('sales_sequenced_accounts', 'account_id, name, first_sequenced_at, week_start, sequence_id', q => q, 'account_id'),
  svc.from('sales_raw_snapshots').select('payload, captured_at').eq('business_id', HL).eq('entity', 'accounts').order('captured_at', { ascending: false }).limit(1).maybeSingle().then(must),
  svc.from('sales_sync_runs').select('*').eq('business_id', HL).order(runKeys.includes('started_at') ? 'started_at' : 'id', { ascending: false }).limit(7).then(must),
  all('sales_weekly_targets', 'week_start', q => q, 'week_start'), all('sales_weekly_actuals', 'week_start, measure, source', q => q, 'week_start'),
  svc.from('sales_weekly_events').select('id, detail, at').eq('business_id', HL).eq('kind', 'import_fortune500').is('undone_at', null).order('at', { ascending: false }).limit(1).then(must),
  svc.from('sales_settings').select('*').eq('business_id', HL).maybeSingle().then(must),
]);

say('\n== (a) vertical coverage per record kind (stored columns) ==');
const live = { employer: opps.filter(o => !o.archived_at), target: targets.filter(t => !t.archived_at), partner: partners.filter(p => !p.archived_at) };
const classified = classifyRecords({ opportunities: live.employer, targets: live.target, partners: live.partner, verticals });
for (const [type, list] of Object.entries(live)) {
  const stored = list.filter(r => r.vertical), typed = stored.filter(r => !r.vertical_via), ruled = list.filter(r => classified.get(`${type}:${r.id}`)?.vertical);
  say(`${type.padEnd(8)} live ${list.length} · stored vertical ${stored.length} (typed, vertical_via NULL: ${typed.length} · filled: ${stored.length - typed.length}) · none stored ${list.length - stored.length} · the readers' rule gives a vertical to ${ruled.length} (${list.length ? Math.round(100 * ruled.length / list.length) : 0}%)`);
  say(`         vertical_via: ${words(tally(stored, r => r.vertical_via || 'NULL(typed)'))}`);
  say(`         by vertical (readers' rule): ${words(tally(list, r => classified.get(`${type}:${r.id}`)?.vertical || '(none)'))}`);
}
say(`archived, not counted: employer ${opps.length - live.employer.length} · target ${targets.length - live.target.length} · partner ${partners.length - live.partner.length}`);

say('\n== (b) sales_verticals rows ==');
for (const v of vertRows) say(`  ${String(v.key).padEnd(22)} ${String(v.label).padEnd(30)} ${String(v.short_code || '-').padEnd(5)} ${v.code_source.padEnd(10)} ${v.kind.padEnd(8)} ${v.archived_at ? 'ARCHIVED' : ''}`);
say('  short_code -> account lists whose name carries the code as a whole segment:');
for (const v of vertRows.filter(x => x.short_code)) {
  const hits = acctLabels.filter(l => String(l.name).toUpperCase().split(/[^A-Z0-9]+/).includes(v.short_code));
  say(`  ${v.short_code.padEnd(5)} ${String(v.key).padEnd(22)} ${hits.map(l => `${l.name} (${l.count})`).join(' · ') || '(no list)'}`);
}
const codes = new Set(vertRows.map(v => v.short_code).filter(Boolean));
say(`  account lists no short_code names: ${acctLabels.filter(l => !String(l.name).toUpperCase().split(/[^A-Z0-9]+/).some(seg => codes.has(seg))).map(l => `${l.name} (${l.count})`).join(' · ') || 'none'}`);

say('\n== (c) ids the records carry, and the join to Apollo\'s accounts (latest stored snapshot) ==');
const accounts = snap?.payload || [];
say(`snapshot: ${accounts.length} accounts · captured ${snap?.captured_at} · fields kept per account: ${Object.keys(accounts[0] || {}).join(', ')}`);
const snapIds = new Set(accounts.map(a => a.id)), snapDomains = new Set(accounts.map(a => dom(a.domain)).filter(Boolean)), snapNames = new Set(accounts.map(a => normName(a.name || '')).filter(Boolean));
say(`snapshot accounts with a domain: ${accounts.filter(a => dom(a.domain)).length} of ${accounts.length}`);
const joinLine = (type, list, nameCol, domCol) => {
  const withAcct = list.filter(r => r.apollo_account_id), withOrg = list.filter(r => r.apollo_org_id), withDom = list.filter(r => dom(r[domCol]));
  let byAcct = 0, byDomain = 0, byName = 0, none = 0;
  for (const r of list) { if (r.apollo_account_id && snapIds.has(r.apollo_account_id)) byAcct++; else if (dom(r[domCol]) && snapDomains.has(dom(r[domCol]))) byDomain++; else if (snapNames.has(normName(r[nameCol] || ''))) byName++; else none++; }
  say(`${type.padEnd(8)} live ${list.length} · apollo_account_id ${'apollo_account_id' in (list[0] || {}) ? withAcct.length : 'NO COLUMN'} · apollo_org_id ${'apollo_org_id' in (list[0] || {}) ? withOrg.length : 'NO COLUMN'} · ${domCol} ${withDom.length}`);
  say(`         joins an Apollo account by: account id ${byAcct} · else domain ${byDomain} · else name ${byName} · no Apollo account ${none}`);
};
joinLine('employer', live.employer, 'organization', 'domain'); joinLine('target', live.target, 'name', 'domain'); joinLine('partner', live.partner, 'name', 'company_domain');
const recAcct = new Set([...live.employer, ...live.target, ...live.partner].map(r => r.apollo_account_id).filter(Boolean));
const recDom = new Set([...live.employer.map(r => dom(r.domain)), ...live.target.map(r => dom(r.domain)), ...live.partner.map(r => dom(r.company_domain))].filter(Boolean));
const recName = new Set([...live.employer.map(r => normName(r.organization || '')), ...live.target.map(r => normName(r.name || '')), ...live.partner.map(r => normName(r.name || ''))].filter(Boolean));
let aId = 0, aDom = 0, aName = 0, aNone = 0;
for (const a of accounts) { if (recAcct.has(a.id)) aId++; else if (dom(a.domain) && recDom.has(dom(a.domain))) aDom++; else if (recName.has(normName(a.name || ''))) aName++; else aNone++; }
say(`the other way - of ${accounts.length} Apollo accounts: a record by account id ${aId} · else domain ${aDom} · else name ${aName} · in Apollo, not in Prospector ${aNone}`);
if (apollo.sample) for (const a of apollo.sample.accounts) say(`  sample account ${a.name}: record by account id ${recAcct.has(a.account_id)} · by domain ${recDom.has(dom(a.domain))} · by name ${recName.has(normName(a.name || ''))} · in the snapshot ${snapIds.has(a.account_id)}`);

say('\n== (d) page count for the D6 read ==');
const per = l => Math.max(1, Math.ceil((l.count || 0) / 100));
const mappedGuess = acctLabels.filter(l => /^(PTR|EMP|ALL)-/i.test(l.name || '') || true);
say(`every account list read on its own: ${acctLabels.length} lists -> ${acctLabels.reduce((n, l) => n + per(l), 0)} search calls + 1 labels call`);
say(`lists with 1+ members: ${acctLabels.filter(l => l.count > 0).length} -> ${acctLabels.filter(l => l.count > 0).reduce((n, l) => n + per(l), 0)} search calls`);
say(`lists over 100 members (2+ pages): ${mappedGuess.filter(l => l.count > 100).map(l => `${l.name} ${l.count}`).join(' · ') || 'none'}`);
say('the last 7 sync runs (calls against MAX_APOLLO_CALLS_PER_RUN = 50):');
for (const r of runs) say(`  ${String(r.started_at || r.created_at || '').slice(0, 16)} ${String(r.trigger).padEnd(9)} ${String(r.status).padEnd(10)} calls ${r.counts?.apollo_calls ?? '?'} · ${JSON.stringify(r.counts?.per_endpoint || {})}`);
say(`sales_sync_runs columns: ${runKeys.join(', ')}`);

say('\n== (e) sequence membership ==');
const days = sequenced.map(s => String(s.first_sequenced_at).slice(0, 10)).sort();
say(`sales_sequenced_accounts: ${sequenced.length} rows · first_sequenced_at ${days[0]} .. ${days[days.length - 1]} · NULL dates ${sequenced.filter(s => !s.first_sequenced_at).length}`);
say(`of them a live record by apollo_account_id: ${sequenced.filter(s => recAcct.has(s.account_id)).length} · else by name ${sequenced.filter(s => !recAcct.has(s.account_id) && recName.has(normName(s.name || ''))).length} · no record ${sequenced.filter(s => !recAcct.has(s.account_id) && !recName.has(normName(s.name || ''))).length}`);
say(`snapshot accounts with 1+ sequence id (contact_emailer_campaign_ids): ${accounts.filter(a => (a.contact_emailer_campaign_ids || []).length).length} · with an active contact: ${accounts.filter(a => (a.contact_campaign_status_tally?.active || 0) >= 1).length}`);
say(`  of those in a sequence, with a sales_sequenced_accounts row: ${accounts.filter(a => (a.contact_emailer_campaign_ids || []).length && sequenced.some(s => s.account_id === a.id)).length}`);

say('\n== (g) fortune500_reached source ==');
say(`fortune_500 = true: employers ${opps.filter(o => o.fortune_500).length} · targets ${targets.filter(t => t.fortune_500).length} · latest import_fortune500 event: ${f500[0] ? `${String(f500[0].at).slice(0, 10)} · ${Array.isArray(f500[0].detail?.rows) ? f500[0].detail.rows.length : f500[0].detail?.rows ?? '?'} rows · detail keys ${Object.keys(f500[0].detail || {}).join(', ')}` : 'NONE (no list imported)'}`);

say('\n== (h, D7) scorecard tables ==');
say(`sales_weekly_targets: ${wt.length} rows · week_start ${wt[0]?.week_start} .. ${wt[wt.length - 1]?.week_start}`);
say(`sales_weekly_actuals: ${wa.length} rows · weeks ${words(tally(wa, r => r.week_start))} · source ${words(tally(wa, r => r.source))}`);
say(`sales_settings columns naming scorecard / category / label: ${Object.keys(settings || {}).filter(k => /scorecard|category|label|list/i.test(k)).join(', ') || 'none'}`);

say('\n== (i) Prospector\'s signed side (D12) ==');
say(`employer stage: ${words(tally(live.employer, o => o.stage))}`);
say(`employer client_status: ${words(tally(live.employer, o => o.client_status || 'NULL'))}`);
for (const o of live.employer.filter(x => x.client_status || x.stage === 'launched')) say(`  ${o.organization} · stage ${o.stage} · client_status ${o.client_status} · signed ${o.signed_date || '-'} · apollo_account_id ${o.apollo_account_id ? 'yes' : 'no'} · apollo_org_id ${o.apollo_org_id ? 'yes' : 'no'} · vertical ${o.vertical || '-'}`);
say(`partner pipeline_status: ${words(tally(live.partner, p => p.pipeline_status || 'NULL'))}`);
say(`Apollo side: account_stage_id on the sample accounts: ${apollo.sample ? words(tally(apollo.sample.accounts, a => a.account_stage_id)) : 'n/a'} (the stage NAMES need GET /account_stages - not in this stage's declared calls)`);

say('\n== (j) inbox/category-targets-2027.csv ==');
const csv = path.join(ROOT, 'inbox/category-targets-2027.csv');
if (fs.existsSync(csv)) { const rows = fs.readFileSync(csv, 'utf8').split(/\r?\n/).filter(l => l.trim()); say(`present · header: ${rows[0]} · ${rows.length - 1} data rows`); } else say('NOT PRESENT');

const moved = await tables.done();
say(`\n${moved.tables}`); say(moved.line);
say(`Supabase GETs ${net.gets} · Apollo calls ever ${ledger.calls.length}/${APOLLO_CAP} · writes 0 (guarded)`);
process.exit(moved.restored ? 0 : 1);
