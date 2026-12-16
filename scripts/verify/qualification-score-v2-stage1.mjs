// qualification-score-v2 Stage 1 - live: ONE identified-visitor people pull on HomeLover, through the real function.
//   caffeinate -i node scripts/verify/qualification-score-v2-stage1.mjs
// DECLARED before it runs:
//   scope: 1 pull = at most 2 Apollo calls EVER (POST /mixed_people/api_search, 100 people each; the count is kept in
//          LEDGER and checked at the fetch seam, so a re-run cannot make a 3rd), 0 credits expected, NO balance read
//          (it would be a 3rd call) · about 12 table reads, under 5,000 rows · est. 30 s · cap 180 s
//   PAID: 0 Claude (the key is dropped) · sends 0
//   writes (KEPT, declared): sales_visitor_people_history rows (the pull's people + the hand list, imported once) and
//          the pull's state under sales_settings.visitor_filters.visitor_people_history. Any other write throws.
// Prints counts, classes and titles only - no name, no address is printed.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { watch } from './lib/watch.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
setTimeout(() => { console.log('ABORT 180 s cap'); process.exit(2); }, 180000).unref();

const STAGE = 'qualification-score-v2-stage1', APOLLO_CAP = 2;
const OUT = path.join(ROOT, '.screenshots/qualification-score-v2'), LEDGER = path.join(OUT, 'stage1-apollo-ledger.json'), REPORT = path.join(ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { calls: [] };
const supaHost = new URL(process.env.SUPABASE_URL).host;
const WRITABLE = ['/rest/v1/sales_visitor_people_history', '/rest/v1/sales_settings'];
const net = { reads: 0, writes: {} };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (url.host === supaHost) {
    if (['GET', 'HEAD'].includes(method)) { net.reads++; return realFetch(input, init); }
    if (!WRITABLE.includes(url.pathname) || method === 'DELETE') throw new Error(`guard: refused write ${method} ${url.pathname}`);
    net.writes[url.pathname] = (net.writes[url.pathname] || 0) + 1;
    return realFetch(input, init);
  }
  if (url.host === 'api.apollo.io') {
    if (method !== 'POST' || url.pathname !== '/api/v1/mixed_people/api_search') throw new Error(`guard: refused Apollo ${method} ${url.pathname}`);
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
const { runPeopleHistoryPull, historyState, pagesOf } = await import('../../api/sales/visitorPeopleHistory.js');
const { ROLE_CLASSES, roleClassStamp } = await import('../../api/sales/qualificationV2.js');

const lines = [], results = [];
const say = line => { console.log(line); lines.push(line); };
const check = (name, ok, detail = '') => { results.push(!!ok); say(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const perClass = rows => ROLE_CLASSES.map(c => `${c} ${rows.filter(r => r.role_class === c).length}`).join(' · ');
const HL = must(await svc.from('businesses').select('id').ilike('name', 'homelover'))[0].id;
const history = () => selectAllPages(() => svc.from('sales_visitor_people_history').select('*').eq('business_id', HL).order('id'));
const settingsRow = async () => must(await svc.from('sales_settings').select('*').eq('business_id', HL).maybeSingle());

say(`${STAGE} · declared: ONE pull, Apollo <= ${APOLLO_CAP} calls ever (made before this run: ${ledger.calls.length}), 0 credits, no balance read · 0 Claude · writes kept: the history rows + the pull's state · cap 180 s`);
const before = await settingsRow(), stateBefore = historyState(before);
say(`before: people_pull_pages ${before.people_pull_pages ?? 'NULL'} (= ${pagesOf(before)}) · qualification_version ${before.qualification_version ?? 'NULL'} · state ${JSON.stringify({ day: stateBefore.day || null, calls: stateBefore.calls || 0, last_pull_on: stateBefore.last_pull_on || null, hand_list_imported_on: stateBefore.hand_list_imported_on || null })} · history rows ${(await history()).length}`);
const tables = await watch(svc, ['sales_visitor_people_history', 'sales_qualification_runs', 'sales_people', 'partner_contacts', 'sales_flow_events', 'sales_settings', 'apollo_credit_spend', 'visit_pull_runs'].map(table => ({ table, where: q => q.eq('business_id', HL) })));

const callsBefore = ledger.calls.length;
const r = await runPeopleHistoryPull(svc, { businessId: HL });
const b = r.body || {};
const made = ledger.calls.length - callsBefore;
say(`pull: HTTP ${r.status} · ran ${b.ran} · Apollo calls ${made} (the function says ${b.calls ?? '-'}; ledger ${ledger.calls.length} of ${APOLLO_CAP}) · credits not measured (no balance read)${b.reason ? ` · ${b.reason}` : ''}${b.error ? ` · ${b.error}` : ''}`);
check('the pull ran', r.status === 200 && b.ran === true);
check(`Apollo calls <= ${APOLLO_CAP}`, ledger.calls.length <= APOLLO_CAP && made === (b.calls ?? made), `${made} this run`);
if (b.counts) {
  const c = b.counts;
  say(`PULL COUNTS: people ${c.people} · employers ${c.employers} · ${ROLE_CLASSES.map(k => `${k} ${c.per_class[k]}`).join(' · ')}`);
  say(`  Apollo total ${c.apollo_total} · pages ${c.pages} · new rows ${c.added} · seen again ${c.seen_again} · skipped (no id / first name / employer) ${c.skipped} · partial ${c.partial}`);
  if (b.hand_list) say(`HAND LIST (imported once): stored ${b.hand_list.stored} · rows ${b.hand_list.added} · skipped ${b.hand_list.skipped} · ${ROLE_CLASSES.map(k => `${k} ${b.hand_list.per_class[k]}`).join(' · ')}`);
}

const rows = await history();
const stamp = roleClassStamp();
say(`history now: ${rows.length} rows · ${new Set(rows.map(x => x.company_key)).size} employers · by source ${['apollo', 'hand_list', 'typed'].map(s => `${s} ${rows.filter(x => x.source === s).length}`).join(' · ')} · ${perClass(rows)}`);
check('no row carries an address or a number', !rows.some(x => /@/.test(JSON.stringify(x)) || /\d{3}[\s.-]\d{3}[\s.-]\d{4}/.test(`${x.first_name} ${x.title}`)));
check('no email / phone column came back', !Object.keys(rows[0] || {}).some(k => /mail|phone|mobile/i.test(k)), Object.keys(rows[0] || {}).length + ' columns');
check('every last name is one letter or empty', rows.every(x => x.last_name_initial == null || x.last_name_initial.length === 1));
check('every row carries today\'s class stamp', rows.every(x => x.role_class_version === stamp), stamp);
check('hand-list rows: seen_runs 0 unless the pull returned the person; first_seen = the filing day', rows.filter(x => x.source === 'hand_list').every(x => x.first_seen <= x.last_seen && (x.seen_runs === 0 ? x.first_seen === x.last_seen : x.seen_runs === 1)), `${rows.filter(x => x.source === 'hand_list' && x.seen_runs > 0).length} also in today's pull · filing days ${[...new Set(rows.filter(x => x.source === 'hand_list').map(x => x.first_seen))].sort().join(', ')}`);
check('apollo rows: first_seen = last_seen = today, seen_runs 1', rows.filter(x => x.source === 'apollo').every(x => x.first_seen === x.last_seen && x.seen_runs === 1));

say('THE FOUR COMPANIES (history rows; titles only)');
for (const want of ['flowserve', 'cloudflare', 'woodland gourmet', 'hilton']) {
  const mine = rows.filter(x => x.company_key === want || x.company_key.startsWith(`${want} `));
  say(`  ${want}: ${mine.length} · ${mine.map(x => `${x.title || 'no title'} [${x.role_class} · ${x.source} · first ${x.first_seen} · last ${x.last_seen} · runs ${x.seen_runs}]`).join('; ') || 'nobody on file'}`);
}

const after = await settingsRow(), stateAfter = historyState(after);
check('the ledger is on the settings row', stateAfter.day === stateAfter.last_pull_on && stateAfter.calls === (stateBefore.day === stateAfter.day ? stateBefore.calls || 0 : 0) + made, JSON.stringify({ day: stateAfter.day, calls: stateAfter.calls, last_pull_on: stateAfter.last_pull_on, hand_list_imported_on: stateAfter.hand_list_imported_on || null }));
const otherKeys = o => JSON.stringify(Object.fromEntries(Object.entries(o || {}).filter(([k]) => k !== 'visitor_people_history')));
check('settings: only the pull\'s state moved', otherKeys(before.visitor_filters) === otherKeys(after.visitor_filters) && JSON.stringify({ ...before, visitor_filters: 0, updated_at: 0 }) === JSON.stringify({ ...after, visitor_filters: 0, updated_at: 0 }));

const w = await tables.done({ kept: { sales_visitor_people_history: 'the people history, kept by the go' } });
say(w.tables);
say(`supabase: ${net.reads} reads · writes ${Object.entries(net.writes).map(([k, n]) => `${k.replace('/rest/v1/', '')} ${n}`).join(' · ') || 'none'} · Claude 0`);
say(w.line === 'restored: yes' ? 'restored: yes (declared kept: the history rows and the pull\'s state on the settings row)' : w.line);
say(`${results.filter(Boolean).length}/${results.length} PASS`);
fs.writeFileSync(REPORT, lines.join('\n') + '\n');
console.log(`report: audits/${STAGE}-live.txt`);
process.exit(results.every(Boolean) && w.restored ? 0 : 1);
