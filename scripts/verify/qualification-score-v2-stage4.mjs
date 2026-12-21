// qualification-score-v2 Stage 4 - READ-ONLY diff: Prospector's stored v2 tier / track per visiting company against
// Apollo's HL Tier / HL Score fields and the four ALL-JC-SCORE tier lists the other chat's daily rescore writes.
// 0 writes (any non-GET to Supabase throws; Apollo is two read endpoints), 0 Claude (the key is dropped), HomeLover only.
// DECLARED before it runs:
//   DB      about 12 reads: web_visits whole (the page's own loader), the stored tiers (sales_company_scores +
//           sales_visit_qualifications through loadQualItems), the three record tables' id columns. Under 12,000
//           rows, about 30 s, cap 4 min.
//   Apollo  7 calls, HARD cap 7 EVER (LEDGER, counted at the fetch seam, retries included; a re-run reads the reduced
//           pages from CACHE): GET /users/api_profile before and after (the credit delta) + POST /accounts/search
//           { account_label_ids: the four tier lists, per_page 100 } paged to the end (498 accounts on Dec 21 = 5
//           pages). 6 pages = the after-balance is dropped and said; 7+ pages, or a page-1 account in none of the
//           four lists (the filter was ignored) = STOP. 0 credits.
//   L10     an account is reduced to { id, organization_id, name, domain, its tier lists, the six HL fields } before
//           anything is kept; HL Reason is cut to 60 characters and withheld when it could hold an address or number.
// Usage: caffeinate -i node scripts/verify/qualification-score-v2-stage4.mjs
// Report: audits/qualification-score-v2-stage4-report.txt · CSV (not committed): .screenshots/qualification-score-v2/stage4-diff.csv
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
setTimeout(() => { console.log('ABORT 4 min cap'); process.exit(2); }, 240000).unref();

const APOLLO_CAP = 7, DIR = path.join(ROOT, '.screenshots/qualification-score-v2');
const LEDGER = path.join(DIR, 'stage4-apollo-ledger.json'), CACHE = path.join(DIR, 'stage4-apollo-reduced.json');
const REPORT = path.join(ROOT, 'audits/qualification-score-v2-stage4-report.txt'), CSV = path.join(DIR, 'stage4-diff.csv');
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
    const call = `${method} ${url.pathname}`;
    if (!['GET /api/v1/users/api_profile', 'POST /api/v1/accounts/search'].includes(call)) throw new Error(`guard: refused ${call}`);
    if (ledger.calls.length >= APOLLO_CAP) throw new Error(`guard: Apollo call ${APOLLO_CAP + 1} refused - STOP`);
    ledger.calls.push({ at: new Date().toISOString(), call });
    fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
    return realFetch(input, init);
  }
  throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
};

const { createClient } = require('@supabase/supabase-js');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { apolloRequest, apolloBalance } = await import('../../api/sales/apolloClient.js');
const { normName } = await import('../../api/sales/normName.js');
const { loadVisitorMetrics } = await import('../../api/sales/visitorMetrics.js');
const { TRACKS, TRACK_SHORT, itemTrack, cannotPlace } = await import('../../src/utils/visitorTracks.js');
const { watch } = await import('./lib/watch.mjs');

const lines = [];
const say = (...a) => { const s = a.join(' '); console.log(s); lines.push(s); };
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const tally = (list, f) => { const m = new Map(); for (const x of list) { const k = String(f(x)); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
const words = pairs => pairs.map(([k, n]) => `${k} ${n}`).join(' · ') || 'none';
const dom = d => String(d || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').trim();
const safe = v => { const s = v == null ? '' : String(v); return /@|\d{7,}|\d{3}[-. )]\d{3}/.test(s) ? '[withheld]' : s.slice(0, 60); };
const pct = (n, d) => (d ? `${Math.round(1000 * n / d) / 10}%` : 'n/a');

// The ids of the Dec 21 one-off read, kept as its record. A later run reads the ids the names lookup left on the
// settings row (rulings 1930 #3a); HL Score is not one of the nine names, so its id stays this one.
const DEC21_LISTS = { A: '6b106ddbb94c900010fca0ee', B: '6b106ddbec2ef00014858099', C: '6b106ddc21d8810018fd8288', NQ: '6b106ddc152216002092dafd' };
const DEC21_FIELD = { score: '6b106dccb4beef0020b06d08', tier: '6b106ddab94c900010fca0e6', reason: '6b106dda3679f0001c7a3170', weeks: '6b106ddaf76583001c3e9898', identified: '6b106ddb3679f0001c7a3172', scored_on: '6b106ddbf76583001c3e989a' };
const REFERENCE = { A: 5, B: 28, C: 136, NQ: 329 };
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
// "A – Hot" · "B – Qualified" · "C – Watch" · "NQ" -> A | B | C | NQ.
const fieldTier = v => { const m = /^\s*(NQ|A|B|C)\b/i.exec(String(v || '')); return m ? m[1].toUpperCase() : null; };
const reduce = a => {
  const f = a.typed_custom_fields || {};
  return {
    id: a.id, organization_id: a.organization_id || null, name: a.name || null, domain: dom(a.domain || a.primary_domain) || null,
    lists: (a.label_ids || []).map(id => LIST_TIER[id]).filter(Boolean),
    hl: { tier: f[FIELD.tier] ?? null, score: num(f[FIELD.score]), reason: safe(f[FIELD.reason]), weeks: num(f[FIELD.weeks]), identified: num(f[FIELD.identified]), scored_on: f[FIELD.scored_on] ? String(f[FIELD.scored_on]).slice(0, 10) : null },
  };
};

const HL = must(await svc.from('businesses').select('id').ilike('name', 'homelover'))[0].id;
const storedIds = must(await svc.from('sales_settings').select('visitor_filters').eq('business_id', HL).maybeSingle())?.visitor_filters?.apollo_tier_compare?.ids;
const LISTS = storedIds?.lists || DEC21_LISTS;
const FIELD = storedIds ? { score: DEC21_FIELD.score, ...storedIds.fields } : DEC21_FIELD;
const LIST_TIER = Object.fromEntries(Object.entries(LISTS).map(([t, id]) => [id, t]));
const WATCHED = ['web_visits', 'sales_company_scores', 'sales_visit_qualifications', 'sales_qualification_runs', 'sales_visitor_people_history'];
const tables = await watch(svc, WATCHED);
say(`qualification-score-v2 Stage 4 - Prospector v2 tracks vs Apollo's HL Tier / HL Score and the four tier lists · run ${new Date().toISOString()}`);
say(`Apollo ids: ${storedIds ? `the settings row (apollo_tier_compare.ids${Object.keys(storedIds.fields || {}).length ? '' : '; lists only, the fields were not readable'})` : 'the Dec 21 one-off constants (no ids on the settings row)'}`);
say(`watched before: ${Object.entries(tables.before).map(([t, n]) => `${t} ${n}`).join(' · ')}`);

// ── Apollo ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const apollo = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : { pages: {}, total_pages: null, total_entries: null, balance_before: null, balance_after: null, read_at: null };
const keep = () => fs.writeFileSync(CACHE, JSON.stringify(apollo, null, 1));
const ctx = { callCounter: { count: 0, max: APOLLO_CAP }, endpointCounts: {} };
let stop = null;
if (apollo.balance_before == null) { apollo.balance_before = await apolloBalance(ctx); keep(); }
for (let page = 1; !stop && (apollo.total_pages == null || page <= apollo.total_pages); page++) {
  if (apollo.pages[page]) continue;
  const json = await apolloRequest({ method: 'POST', path: '/accounts/search', body: { account_label_ids: Object.values(LISTS), page, per_page: 100 }, ctx });
  const accounts = (json?.accounts || []).map(reduce);
  if (page === 1) {
    apollo.total_pages = json?.pagination?.total_pages ?? 1; apollo.total_entries = json?.pagination?.total_entries ?? accounts.length; apollo.read_at = new Date().toISOString();
    const outside = accounts.filter(a => !a.lists.length).length;
    if (outside) stop = `page 1 holds ${outside} of ${accounts.length} accounts in none of the four lists - the list filter was not applied`;
    else if (apollo.total_pages > 6) stop = `${apollo.total_entries} accounts = ${apollo.total_pages} pages; the 7-call cap admits 6`;
    else if (!accounts.length) stop = 'page 1 came back empty (the four ids together match nothing)';
  }
  if (!stop) apollo.pages[page] = accounts;
  keep();
}
const pagesRead = Object.keys(apollo.pages).length;
if (!stop && apollo.balance_after == null && ledger.calls.length < APOLLO_CAP) { apollo.balance_after = await apolloBalance(ctx); keep(); }
const accounts = Object.values(apollo.pages).flat();
say(`\n== APOLLO (read ${apollo.read_at}) ==`);
say(`calls ever ${ledger.calls.length}/${APOLLO_CAP}: ${words(tally(ledger.calls, c => c.call))}`);
say(`credit balance before ${apollo.balance_before} · after ${apollo.balance_after ?? 'not read (the 7th call went to a page)'} · delta ${apollo.balance_after == null ? 'unverified' : apollo.balance_before - apollo.balance_after}`);
if (stop) { say(`STOP: ${stop}`); fs.writeFileSync(REPORT, lines.join('\n') + '\n'); process.exit(3); }
say(`accounts in the four tier lists: ${accounts.length} read of ${apollo.total_entries} (${pagesRead} of ${apollo.total_pages} pages) · distinct ids ${new Set(accounts.map(a => a.id)).size}`);
const inList = t => accounts.filter(a => a.lists.includes(t));
say(`by list: ${Object.keys(LISTS).map(t => `${t} ${inList(t).length} (reference this morning ${REFERENCE[t]})`).join(' · ')}`);
say(`in more than one tier list: ${accounts.filter(a => a.lists.length > 1).length}`);
say(`HL Tier field: ${words(tally(accounts, a => a.hl.tier ?? '(empty)'))}`);
say(`HL Score (0-7): ${words(tally(accounts, a => a.hl.score ?? '(empty)').sort((a, b) => String(b[0]).localeCompare(String(a[0]))))}`);
say(`HL Scored on: ${words(tally(accounts, a => a.hl.scored_on ?? '(empty)').sort((a, b) => String(b[0]).localeCompare(String(a[0]))))}`);
const apTier = a => fieldTier(a.hl.tier) || a.lists[0] || null;
const fieldVsList = accounts.filter(a => a.lists.length === 1 && fieldTier(a.hl.tier) && fieldTier(a.hl.tier) !== a.lists[0]);
say(`HL Tier field disagrees with the list the account sits in: ${fieldVsList.length}${fieldVsList.length ? ` - ${fieldVsList.slice(0, 10).map(a => `${a.name} (field ${fieldTier(a.hl.tier)}, list ${a.lists[0]})`).join(' · ')}` : ''}`);
say(`HL Score outside its tier's range (A 6-7 · B 4-5 · C 2-3): ${accounts.filter(a => { const t = fieldTier(a.hl.tier), s = a.hl.score; return s != null && ((t === 'A' && s < 6) || (t === 'B' && (s < 4 || s > 5)) || (t === 'C' && (s < 2 || s > 3))); }).length}`);
const reasonHead = a => (a.hl.reason ? a.hl.reason.split(/[:|]/)[0].trim().slice(0, 28) || '(blank)' : '(empty)');
say(`HL Reason opens with: ${words(tally(accounts, reasonHead).slice(0, 14))}`);
say(`ids: organization_id on ${accounts.filter(a => a.organization_id).length} · domain on ${accounts.filter(a => a.domain).length} of ${accounts.length}`);

// ── Prospector ──────────────────────────────────────────────────────────────────────────────────────────────────────
const metrics = await loadVisitorMetrics(svc, HL);
const items = [...metrics.qual.values()].filter(i => itemTrack(i));
const keysOf = async t => Object.keys(must(await svc.from(t).select('*').eq('business_id', HL).limit(1))[0] || {});
const TABLE = { employer: ['sales_opportunities', 'organization', 'domain'], target: ['sales_targets', 'name', 'domain'], partner: ['sales_goals', 'name', 'company_domain'] };
const records = new Map();
for (const [type, [table, nameCol, domCol]] of Object.entries(TABLE)) {
  const have = await keysOf(table), cols = ['id', nameCol, domCol, 'apollo_account_id', 'apollo_org_id'].filter(c => have.includes(c));
  for (const r of await selectAllPages(() => svc.from(table).select(cols.join(', ')).eq('business_id', HL).order('id'))) records.set(`${type}:${r.id}`, { name: r[nameCol], domain: dom(r[domCol]), account_id: r.apollo_account_id || null, org_id: r.apollo_org_id || null });
}
say('\n== PROSPECTOR (stored v2 tiers, the Web visitors page\'s own reader) ==');
say(`tiers as of ${items.map(i => i.computed_at).filter(Boolean).sort().pop()} · version ${words(tally(items, i => i.parts?.version || 'v1'))}`);
say(`visiting companies with a tier: ${items.length} · by track: ${TRACKS.map(t => `${TRACK_SHORT[t]} ${items.filter(i => itemTrack(i) === t).length}`).join(' · ')} · cannot place (inside NQ) ${items.filter(cannotPlace).length}`);
say(`by tier: ${['A', 'B', 'C', 'NQ'].map(t => `${t} ${items.filter(i => i.tier === t).length}`).join(' · ')}`);
say(`with a record: ${items.filter(i => i.record).length} (${words(tally(items.filter(i => i.record), i => i.record.type))}) · record not found ${items.filter(i => i.record && !records.has(`${i.record.type}:${i.record.id}`)).length}`);

// ── The join ────────────────────────────────────────────────────────────────────────────────────────────────────────
const index = f => { const m = new Map(); for (const a of accounts) { const k = f(a); if (k && !m.has(k)) m.set(k, a); } return m; };
const byId = index(a => a.id), byOrg = index(a => a.organization_id), byDomain = index(a => a.domain), byName = index(a => normName(a.name || ''));
const claimed = new Map();
const rows = items.map(i => {
  const rec = i.record ? records.get(`${i.record.type}:${i.record.id}`) : null;
  const visitDomain = dom(metrics.rowsOf(i.key).find(r => r.domain)?.domain);
  const tries = [['account id', rec?.account_id && byId.get(rec.account_id)], ['organization id', rec?.org_id && byOrg.get(rec.org_id)], ['domain', (rec?.domain && byDomain.get(rec.domain)) || (visitDomain && byDomain.get(visitDomain))], ['name', byName.get(normName(i.name || '')) || byName.get(i.key)]];
  const hit = tries.find(t => t[1]);
  const a = hit?.[1] || null;
  if (a) { if (!claimed.has(a.id)) claimed.set(a.id, []); claimed.get(a.id).push(i.name); }
  const p = i.parts || {};
  return { item: i, track: itemTrack(i), cannot: cannotPlace(i), a, via: hit?.[0] || null, weeks: p.repeat?.weeks ?? null, people: p.people?.count ?? null, domain: rec?.domain || visitDomain || null };
});
const matched = rows.filter(r => r.a), unmatched = rows.filter(r => !r.a), apolloOnly = accounts.filter(a => !claimed.has(a.id));
const twice = [...claimed].filter(([, names]) => names.length > 1);
say('\n== THE JOIN ==');
say(`Prospector companies ${rows.length}: in Apollo's tier lists ${matched.length} (by ${words(tally(matched, r => r.via))}) · not in any tier list ${unmatched.length}`);
say(`Apollo tier-list accounts ${accounts.length}: a Prospector visiting company ${claimed.size} · none ${apolloOnly.length} · one account claimed by two Prospector companies ${twice.length}${twice.length ? ` (${twice.slice(0, 6).map(([, n]) => n.join(' = ')).join(' · ')})` : ''}`);
say(`not in Apollo's lists, by track: ${TRACKS.map(t => `${TRACK_SHORT[t]} ${unmatched.filter(r => r.track === t).length}`).join(' · ')} · of them cannot place ${unmatched.filter(r => r.cannot).length} · with no domain on file ${unmatched.filter(r => !r.domain).length}`);
say(`in Apollo's lists, not a Prospector visiting company, by HL tier: ${['A', 'B', 'C', 'NQ'].map(t => `${t} ${apolloOnly.filter(a => apTier(a) === t).length}`).join(' · ')}`);

// ── The diff ────────────────────────────────────────────────────────────────────────────────────────────────────────
const TIERS = ['A', 'B', 'C', 'NQ'];
const cell = (list, w = 6) => String(list.length).padStart(w);
say('\n== TRACK (Prospector, rows) x HL TIER (Apollo, columns) ==');
say(`${'track'.padEnd(10)}${TIERS.map(t => t.padStart(6)).join('')}${'not in lists'.padStart(14)}${'total'.padStart(7)}`);
for (const t of TRACKS) { const of = rows.filter(r => r.track === t); say(`${TRACK_SHORT[t].padEnd(10)}${TIERS.map(c => cell(of.filter(r => r.a && apTier(r.a) === c))).join('')}${cell(of.filter(r => !r.a), 14)}${cell(of, 7)}`); }
say(`${'no company'.padEnd(10)}${TIERS.map(c => cell(apolloOnly.filter(a => apTier(a) === c))).join('')}${''.padStart(14)}${cell(apolloOnly, 7)}`);
say(`${'total'.padEnd(10)}${TIERS.map(c => cell(accounts.filter(a => apTier(a) === c))).join('')}${cell(unmatched, 14)}`);
const same = matched.filter(r => r.item.tier === apTier(r.a)), differ = matched.filter(r => r.item.tier !== apTier(r.a));
say(`\nmatched pairs ${matched.length}: same tier ${same.length} (${pct(same.length, matched.length)}) · different ${differ.length} (${pct(differ.length, matched.length)})`);
const hi = t => t === 'A' || t === 'B';
say(`"high intent" (A + B): Prospector ${rows.filter(r => hi(r.item.tier)).length} · Apollo ${accounts.filter(a => hi(apTier(a))).length} · both ${matched.filter(r => hi(r.item.tier) && hi(apTier(r.a))).length} · Prospector only ${rows.filter(r => hi(r.item.tier) && !(r.a && hi(apTier(r.a)))).length} · Apollo only ${accounts.filter(a => hi(apTier(a)) && !rows.some(r => r.a === a && hi(r.item.tier))).length}`);

// What can be read off the two rows about why they differ (facts, not a verdict).
const notes = r => {
  const p = r.item.parts || {}, out = [];
  if (r.track === 'partner') out.push('partner track here');
  if (r.cannot) out.push('cannot place here (no headcount / country)');
  else if (r.item.tier === 'NQ') out.push(`gate here: ${p.gate_reason || r.item.reason || '?'}`);
  if (r.track === 'review') out.push('review flag here');
  if (p.intent_level === 'BUYER_SEEN') out.push(`buyer title here (${(p.buyer_titles || []).slice(0, 2).join('; ')})`);
  if (p.intent_level === 'INFLUENCER_SEEN') out.push(`influencer title here (${(p.influencer_titles || []).slice(0, 2).join('; ')})`);
  if (r.a && r.a.hl.weeks != null && r.weeks != null && r.a.hl.weeks !== r.weeks) out.push(`weeks ${r.weeks} here / ${r.a.hl.weeks} Apollo`);
  if (r.a && r.a.hl.identified != null && r.people != null && r.a.hl.identified !== r.people) out.push(`people ${r.people} here / ${r.a.hl.identified} Apollo`);
  if (r.a && /^REVIEW/i.test(r.a.hl.reason || '') && r.track !== 'review') out.push('REVIEW in Apollo only');
  return out.join(' · ') || 'same weeks and people on both sides';
};
const line = r => `  ${String(r.item.name).slice(0, 34).padEnd(34)} here ${TRACK_SHORT[r.track].padEnd(7)} score ${String(r.item.points ?? '-').padStart(2)} · Apollo ${r.a ? `${apTier(r.a).padEnd(2)} score ${String(r.a.hl.score ?? '-').padStart(2)} (${reasonHead(r.a)})` : 'not in a tier list'} · ${notes(r)}`;
const order = (a, b) => TRACKS.indexOf(a.track) - TRACKS.indexOf(b.track) || (b.item.points ?? -1) - (a.item.points ?? -1) || String(a.item.name).localeCompare(String(b.item.name));
const section = (title, list, cap = 400) => { say(`\n-- ${title}: ${list.length} --`); for (const r of [...list].sort(order).slice(0, cap)) say(line(r)); if (list.length > cap) say(`  ... ${list.length - cap} more in the CSV`); };
say('\n== EVERY COMPANY THAT DIFFERS WHERE EITHER SIDE SAYS A OR B ==');
section('Prospector A, Apollo not A', rows.filter(r => r.item.tier === 'A' && !(r.a && apTier(r.a) === 'A')));
section('Apollo A, Prospector not A', matched.filter(r => apTier(r.a) === 'A' && r.item.tier !== 'A'));
section('Prospector B, Apollo not B (and not A)', rows.filter(r => r.item.tier === 'B' && !(r.a && hi(apTier(r.a)))));
section('Apollo B, Prospector not B (and not A)', matched.filter(r => apTier(r.a) === 'B' && !hi(r.item.tier)));
say('\n== THE REST (C <-> NQ), counted; first 15 each; all in the CSV ==');
section('Prospector C (incl. review), Apollo NQ', matched.filter(r => r.item.tier === 'C' && apTier(r.a) === 'NQ'), 15);
section('Prospector NQ (incl. partner), Apollo C', matched.filter(r => r.item.tier === 'NQ' && apTier(r.a) === 'C'), 15);
say(`\ncauses read off the ${differ.length} differing pairs (a pair can carry several): ${words(tally(differ.flatMap(r => notes(r).split(' · ').map(n => n.replace(/\(.*\)|\d+ here \/ \d+ Apollo|: .*/g, '').trim())), x => x))}`);
say(`review: flagged here ${rows.filter(r => r.track === 'review').length} · "REVIEW" opens HL Reason on ${accounts.filter(a => /^REVIEW/i.test(a.hl.reason || '')).length} · both ${matched.filter(r => r.track === 'review' && /^REVIEW/i.test(r.a.hl.reason || '')).length}`);
say(`active weeks, matched pairs with both figures: same ${matched.filter(r => r.weeks != null && r.a.hl.weeks != null && r.weeks === r.a.hl.weeks).length} · different ${matched.filter(r => r.weeks != null && r.a.hl.weeks != null && r.weeks !== r.a.hl.weeks).length}`);
say(`identified people, matched pairs with both figures: same ${matched.filter(r => r.people != null && r.a.hl.identified != null && r.people === r.a.hl.identified).length} · different ${matched.filter(r => r.people != null && r.a.hl.identified != null && r.people !== r.a.hl.identified).length}`);
if (apolloOnly.filter(a => hi(apTier(a))).length) say(`Apollo A / B accounts with no Prospector visiting company: ${apolloOnly.filter(a => hi(apTier(a))).map(a => `${a.name} (${apTier(a)} ${a.hl.score ?? '-'})`).join(' · ')}`);

const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
const head = ['company', 'company_key', 'domain', 'joined_by', 'prospector_tier', 'prospector_track', 'score_v2', 'cannot_place', 'intent_level', 'weeks_here', 'people_here', 'why_here', 'apollo_account_id', 'hl_tier', 'apollo_list', 'hl_score', 'hl_reason', 'hl_weeks', 'hl_identified', 'hl_scored_on', 'same_tier', 'notes'];
const csvRows = [...rows].sort(order).map(r => [r.item.name, r.item.key, r.domain, r.via, r.item.tier, TRACK_SHORT[r.track], r.item.points, r.cannot ? 'yes' : '', r.item.parts?.intent_level, r.weeks, r.people, r.item.parts?.why, r.a?.id, r.a?.hl.tier, r.a?.lists.join('+'), r.a?.hl.score, r.a?.hl.reason, r.a?.hl.weeks, r.a?.hl.identified, r.a?.hl.scored_on, r.a ? (r.item.tier === apTier(r.a) ? 'yes' : 'no') : 'not in Apollo lists', notes(r)]);
for (const a of apolloOnly) csvRows.push([a.name, '', a.domain, '', '', '', '', '', '', '', '', '', a.id, a.hl.tier, a.lists.join('+'), a.hl.score, a.hl.reason, a.hl.weeks, a.hl.identified, a.hl.scored_on, 'not a Prospector visiting company', '']);
fs.writeFileSync(CSV, [head, ...csvRows].map(r => r.map(q).join(',')).join('\n') + '\n');
say(`\nCSV: ${path.relative(ROOT, CSV)} · ${csvRows.length} rows (not committed: .screenshots/ is ignored)`);

const moved = await tables.done();
say(moved.tables); say(moved.line);
say(`Supabase GETs ${net.gets} · Apollo calls ever ${ledger.calls.length}/${APOLLO_CAP} · credits ${apollo.balance_after == null ? 'delta unverified' : apollo.balance_before - apollo.balance_after} · Claude 0 · writes 0 (guarded)`);
fs.writeFileSync(REPORT, lines.join('\n') + '\n');
process.exit(moved.restored ? 0 : 1);
