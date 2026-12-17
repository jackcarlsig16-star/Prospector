// qualification-score-v2 Stage 2 - live: v2 over HomeLover's book beside the Dec 14 hand run.
//   caffeinate -i node scripts/verify/qualification-score-v2-stage2.mjs            read-only (the default)
//   caffeinate -i node scripts/verify/qualification-score-v2-stage2.mjs --write    the ONE write run, then the checks
// DECLARED before it runs:
//   scope: ONE workspace (HomeLover) · the scores gatherer's one pass (about 20 table reads) + the people history +
//          the stored tiers, twice at most · under 30,000 rows · est. 40 s · cap 240 s
//   PAID: 0 Claude (the key is dropped) · 0 Apollo (every Apollo host is refused) · sends 0
//   writes: NONE without --write (every non-GET to Supabase throws). With --write: ONE scores recompute through the
//          real function - sales_company_scores + sales_company_score_days (what every recompute writes),
//          sales_visit_qualifications, sales_qualification_runs. Refused when the unexplained share is over 3 %.
// The hand run's rows are read from .screenshots/qualification-score-v2/hand-run-2026-12-14.tsv (Jack's Campaign
// Tracker sheet, tab "Web visitors (90d)": track | company | staff | weeks | people | score; gitignored).
// Prints company names, titles and counts only - no person's name, no address.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { watch } from './lib/watch.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
setTimeout(() => { console.log('ABORT 240 s cap'); process.exit(2); }, 240000).unref();

const STAGE = 'qualification-score-v2-stage2', WRITE = process.argv.includes('--write'), HAND_DAY = '2026-12-14', MAX_UNEXPLAINED = 0.03;
const HAND_FILE = path.join(ROOT, '.screenshots/qualification-score-v2/hand-run-2026-12-14.tsv'), REPORT = path.join(ROOT, 'audits', `${STAGE}-live.txt`);
const HAND_TOTALS = { A: 9, R: 6, B: 45, C: 220, P: 51, O: 302, all: 633 };
const supaHost = new URL(process.env.SUPABASE_URL).host;
const RUN_TABLES = ['sales_company_scores', 'sales_company_score_days', 'sales_visit_qualifications', 'sales_qualification_runs'];
const net = { reads: 0, writes: {}, open: false };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (url.host !== supaHost) throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
  if (['GET', 'HEAD'].includes(method)) { net.reads++; return realFetch(input, init); }
  const table = url.pathname.replace('/rest/v1/', '');
  if (!net.open || !RUN_TABLES.includes(table)) throw new Error(`guard: refused write ${method} ${url.pathname}`);
  net.writes[table] = (net.writes[table] || 0) + 1;
  return realFetch(input, init);
};

const { createClient } = require('@supabase/supabase-js');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { gatherInputs, recomputeScores, qualItemsAs } = await import('../../api/sales/intentScoreRun.js');
const { loadVerticals } = await import('../../api/sales/verticals.js');
const { qualifyBook, loadQualItems, versionOf } = await import('../../api/sales/qualificationRun.js');
const { normName } = await import('../../api/sales/normName.js');

const lines = [], results = [];
const say = line => { console.log(line); lines.push(line); };
const check = (name, ok, detail = '') => { results.push(!!ok); say(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const num = n => Number(n).toLocaleString('en-US');
const HL = must(await svc.from('businesses').select('id').ilike('name', 'homelover'))[0].id;

say(`${STAGE} · ${WRITE ? 'WRITE run (ONE recompute)' : 'read-only'} · declared: 1 workspace, under 30,000 rows, cap 240 s · 0 Claude · 0 Apollo${WRITE ? ` · writes: ${RUN_TABLES.join(', ')}` : ' · 0 writes'}`);
const tables = await watch(svc, [...RUN_TABLES, 'sales_visitor_people_history', 'web_visits', 'sales_settings', 'sales_flow_events', 'apollo_credit_spend'].map(table => ({ table, where: q => q.eq('business_id', HL) })));
const now = Date.now();
const { inputs, settings, visits } = await gatherInputs(svc, HL, { now });
const verticals = await loadVerticals(svc, HL);
const history = await selectAllPages(() => svc.from('sales_visitor_people_history').select('company_key, title, last_seen, first_seen, source, archived_at').eq('business_id', HL).is('archived_at', null).order('id'));
const book = qualifyBook({ inputs, visits, settings, history, version: 'v2', verticals, now });
const v1 = qualifyBook({ inputs, visits, settings, version: 'v1', verticals, now });
say(`book: ${book.items.length} visiting companies · ${visits.length} visit rows · people history ${history.length} rows / ${new Set(history.map(h => h.company_key)).size} employers (${['apollo', 'hand_list', 'typed'].map(s => `${s} ${history.filter(h => h.source === s).length}`).join(' · ')}) · settings version ${settings?.qualification_version ?? 'NULL'} (= ${versionOf(settings)})`);

// One track per company, the hand run's six + "cannot place".
const trackOf = i => (i.parts.cannot_place ? 'X' : i.reason === 'partner_kind' ? 'P' : i.reason ? 'O' : i.parts.flags.review ? 'R' : i.tier);
const WORD = { A: 'A', R: 'Review', B: 'B', C: 'C', P: 'Partner', O: 'Out', X: 'Cannot place', '-': 'not in the book' };
const count = (items, t) => items.filter(i => trackOf(i) === t).length;
const livesOf = list => { const known = list.filter(i => Number.isFinite(i.employees)); return `${num(known.reduce((n, i) => n + i.employees, 0))} lives (known for ${known.length} of ${list.length})`; };
const lastVisit = new Map();
for (const v of visits) { const d = v.last_visit || v.seen_to || null; if (d && d > (lastVisit.get(v.company_key) || '')) lastVisit.set(v.company_key, d); }
const moved = i => (lastVisit.get(i.key) || '') > HAND_DAY;
const still = book.items.filter(i => !moved(i));

say('');
say('TRACK COUNTS - v2 on today\'s book beside the Dec 14 hand run');
say('  track          hand run   v2 today   v2 without the after-Dec-14 movers   v1 today (tier)');
const v1Tier = t => v1.items.filter(i => i.tier === t).length;
const rowsOut = [['A', v1Tier('A')], ['R', `always-on ${v1.items.filter(i => i.always_on).length}`], ['B', v1Tier('B')], ['C', v1Tier('C')], ['P', v1.items.filter(i => i.reason === 'partner_kind').length], ['O', `NQ ${v1Tier('NQ')} in all`], ['X', '-']];
for (const [t, old] of rowsOut) say(`  ${WORD[t].padEnd(14)} ${String(HAND_TOTALS[t] ?? '-').padStart(8)}   ${String(count(book.items, t)).padStart(8)}   ${String(count(still, t)).padStart(8)}                              ${old}`);
say(`  ${'total'.padEnd(14)} ${String(HAND_TOTALS.all).padStart(8)}   ${String(book.items.length).padStart(8)}   ${String(still.length).padStart(8)}                              ${v1.items.length}`);
const out = book.items.filter(i => trackOf(i) === 'O');
say(`  Out today = Non-US ${out.filter(i => i.reason === 'non_us').length} + Under 20 staff ${out.filter(i => i.reason === 'under_20').length} + Upside-owned or joint ${out.filter(i => i.reason === 'upside').length} (hand run: 244 + 58, no Upside rule)`);
const A = book.items.filter(i => trackOf(i) === 'A');
say(`A SPLIT: BUYER_SEEN ${A.filter(i => i.parts.intent_level === 'BUYER_SEEN').length} · INFLUENCER_SEEN + 2 active weeks ${A.filter(i => i.parts.intent_level === 'INFLUENCER_SEEN').length}`);
for (const i of A.sort((a, b) => b.points - a.points)) say(`  A ${i.points}  ${i.name} · ${i.employees ?? 'band ' + i.parts.size.band} staff · ${i.parts.why}`);
const R = book.items.filter(i => trackOf(i) === 'R');
say(`REVIEW (always-on): ${R.map(i => `${i.name} (${i.parts.repeat.weeks} wk)`).join(' · ') || 'none'}`);
const highIntent = book.items.filter(i => i.tier === 'A' || i.tier === 'B');
say(`HIGH INTENT (tier A + B; review-flagged companies sit on tier C, outside it): ${highIntent.length} companies · ${livesOf(highIntent)}`);

// The hand run, company by company.
const hand = fs.readFileSync(HAND_FILE, 'utf8').split('\n').filter(Boolean).map(l => { const [track, name, staff, weeks, people, score] = l.split('|'); return { track, name, staff: Number(staff), weeks: Number(weeks), people: Number(people), score: Number(score) }; });
const byKey = new Map(book.items.map(i => [i.key, i]));
// The sheet's short names for four companies Prospector stores under Apollo's long ones (looked up by hand, Dec 16).
const ALIAS = { 'UNC Chapel Hill': 'The University of North Carolina at Chapel Hill', DTCC: 'The Depository Trust & Clearing Corporation (DTCC)', 'Progress Domo': 'Domo', 'NARA Northwest': 'Native American Rehabilitation Association of the Northwest, Inc. (NARA)' };
const find = name => {
  const k = normName(ALIAS[name] || name);
  if (byKey.has(k)) return byKey.get(k);
  const near = book.items.filter(i => k.length >= 5 && (i.key.startsWith(`${k} `) || k.startsWith(`${i.key} `)));
  return near.length === 1 ? near[0] : null;
};
const sizeClass = n => (n == null ? null : n < 20 ? 'under 20' : n < 500 ? '20-499' : '500+');
const diffs = [], movers = [], same = [];
for (const h of hand) {
  const i = find(h.name);
  const mine = i ? trackOf(i) : '-';
  if (i && moved(i)) { movers.push({ h, i, mine }); continue; }
  if (mine === h.track) { same.push(h); continue; }
  const ourWeeks = i?.parts.repeat.weeks, ourPeople = i?.parts.people.count;
  const cause = !i ? null
    : mine === 'X' ? `no headcount in Prospector (${i.parts.why.replace('Cannot place: ', '')}); the hand run read ${num(h.staff)} staff from Apollo`
    : i.reason === 'upside' ? 'Upside-owned or joint in Prospector: v1\'s exclusion kept (ruling 4); the hand run had no Upside rule'
    : h.track === 'P' && i.parts.override_note ? 'employer by override - the hand run listed it under Partner "(employer override)"'
    : h.track === 'P' ? 'not partner track under Prospector\'s rules (v1\'s lists + the 13 domains): no partner record, vertical, name word, industry or NAICS 531'
    : mine === 'P' ? `partner track in Prospector (${i.parts.size.employees == null ? 'record / name / industry rule' : 'record, vertical, name word or industry'}); the hand run graded it an employer`
    : mine === 'O' && i.reason === 'non_us' ? 'Prospector\'s stored HQ country is outside the US'
    : sizeClass(i.employees) && sizeClass(i.employees) !== sizeClass(h.staff) ? `headcount: Prospector ${num(i.employees)} vs the hand run's ${num(h.staff)} (${sizeClass(i.employees)} vs ${sizeClass(h.staff)})`
    : ourWeeks !== h.weeks ? `active weeks: Prospector ${ourWeeks} vs the hand run's ${h.weeks}, no visit after Dec 14`
    : ourPeople !== h.people ? `people on file: Prospector ${ourPeople} vs the hand run's ${h.people} (stored history vs Apollo's Dec 14 list)`
    : (i.parts.buyer_titles.length || i.parts.influencer_titles.length) && ['B', 'C', 'R'].includes(h.track) ? `a buyer / influencer title on file the hand run did not have: ${[...i.parts.buyer_titles, ...i.parts.influencer_titles].join('; ')}`
    : ['A'].includes(h.track) ? 'the hand run saw a buyer / influencer title that is not in the stored history'
    : null;
  diffs.push({ h, i, mine, cause });
}
const unexplained = diffs.filter(d => !d.cause);
const base = hand.length - movers.length;
const share = base ? unexplained.length / base : 0;
say('');
say(`HAND RUN, COMPANY BY COMPANY: ${hand.length} listed (A 9 · Review 6 · B 45 · C ${hand.filter(h => h.track === 'C').length} · Partner 51; its 302 Out are a count, not a list) · movers after Dec 14 excluded ${movers.length} · compared ${base} · same track ${same.length} · different ${diffs.length} · unexplained ${unexplained.length} = ${(share * 100).toFixed(1)} % of ${base}`);
const causes = new Map();
for (const d of diffs.filter(x => x.cause)) { const k = d.cause.replace(/\(.*?\)|[\d,]+/g, '').replace(/\s+/g, ' ').slice(0, 60); causes.set(k, (causes.get(k) || 0) + 1); }
say(`  by cause: ${[...causes].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k.trim()}`).join(' | ')}`);
say('DIFFERENT TRACK, WITH THE CAUSE (hand -> v2)');
for (const d of diffs.sort((a, b) => 'ARBCP'.indexOf(a.h.track) - 'ARBCP'.indexOf(b.h.track))) say(`  ${WORD[d.h.track]} -> ${WORD[d.mine]}  ${d.h.name}: ${d.cause || (d.i ? `UNEXPLAINED - same size class, weeks ${d.h.weeks}, people ${d.h.people}; v2 says "${d.i.parts.why}"` : 'UNEXPLAINED - no visiting company under this name in Prospector')}`);
say(`MOVERS (a visit after Dec 14; listed apart, not in the rate): ${movers.length}`);
for (const m of movers) say(`  ${WORD[m.h.track]} -> ${WORD[m.mine]}  ${m.h.name} · last visit ${lastVisit.get(m.i.key)} · weeks ${m.h.weeks} -> ${m.i.parts.repeat.weeks}`);
const cannot = book.items.filter(i => trackOf(i) === 'X').sort((a, b) => String(a.name).localeCompare(String(b.name)));
const withTitle = cannot.filter(i => i.parts.buyer_titles.length || i.parts.influencer_titles.length);
say('');
say(`CANNOT PLACE: ${cannot.length} companies, lives unknown (no headcount: ${cannot.filter(i => i.reason === 'size_unknown').length} · no HQ country: ${cannot.filter(i => i.reason === 'country_unknown').length}); ${withTitle.length} of them have a buyer / influencer title on file`);
for (const i of withTitle) say(`  title on file: ${i.name} · ${[...i.parts.buyer_titles, ...i.parts.influencer_titles].join('; ')} · ${i.parts.repeat.weeks} active wk`);
for (let n = 0; n < cannot.length; n += 8) say(`  ${cannot.slice(n, n + 8).map(i => i.name).join(' · ')}`);
say('');
check('unexplained differences within 3 %', share <= MAX_UNEXPLAINED, `${unexplained.length} of ${base}`);
check('every v2 reason is in words', book.items.every(i => typeof i.parts.why === 'string' && i.parts.why.length > 3));
check('every tier is one of the four', book.items.every(i => ['A', 'B', 'C', 'NQ'].includes(i.tier)));
check('no address in a reason or a title', !book.items.some(i => /@/.test(JSON.stringify(i.parts))));

if (WRITE) {
  if (share > MAX_UNEXPLAINED) { say('STOP - over 3 % unexplained: no write.'); }
  else {
    net.open = true;
    const r = await recomputeScores(svc, { businessId: HL, trigger: 'manual', now: Date.now() });
    net.open = false;
    say(`WRITE RUN: ran ${r.ran} · computed_at ${r.computed_at} · score rows ${r.counts.companies} · tiers ${['A', 'B', 'C', 'NQ'].map(t => `${t} ${r.qualification.tiers[t].companies}`).join(' · ')} · always-on ${r.qualification.always_on}`);
  }
}

const stored = await loadQualItems(svc, HL);
const storedV2 = stored.filter(i => i.parts?.version === 'v2');
const runs = await selectAllPages(() => svc.from('sales_qualification_runs').select('company_key, run_at, version, tier').eq('business_id', HL).order('run_at', { ascending: false }).order('company_key'));
say(`STORED NOW: ${stored.length} companies · v2 rows ${storedV2.length} · ${['A', 'B', 'C', 'NQ'].map(t => `${t} ${stored.filter(i => i.tier === t).length}`).join(' · ')} · tier history ${runs.length} rows${runs.length ? `, newest run ${runs[0].run_at} (${runs.filter(x => x.run_at === runs[0].run_at).length} companies)` : ''}`);
if (WRITE || storedV2.length) {
  const tierBy = new Map(book.items.map(i => [i.key, i.tier]));
  const off = stored.filter(i => tierBy.has(i.key) && tierBy.get(i.key) !== i.tier);
  check('the stored tiers are v2\'s', storedV2.length === stored.length && stored.length === book.items.length && off.length === 0, `${storedV2.length} of ${stored.length} v2 · ${off.length} differ from this read${off.length ? ` (${off.slice(0, 5).map(i => i.name).join(', ')})` : ''}`);
  const reasons = must(await svc.from('sales_company_scores').select('qual_reason').eq('business_id', HL).not('qual_tier', 'is', null).limit(1000));
  check('no scored record has an empty qual_reason', reasons.length > 0 && reasons.every(x => typeof x.qual_reason === 'string' && x.qual_reason.length > 3), `${reasons.length} rows`);
  check('one history row per company for the newest full run', runs.length >= book.items.length && new Set(runs.map(x => x.company_key)).size === book.items.length, `${new Set(runs.map(x => x.company_key)).size} companies`);
  const asV1 = await qualItemsAs(svc, HL, 'v1');
  check('?version=v1 still grades the book the old way, nothing written', asV1.length === book.items.length && asV1.every(i => i.parts.version === undefined), ['A', 'B', 'C', 'NQ'].map(t => `${t} ${asV1.filter(i => i.tier === t).length}`).join(' · '));
}

const kept = WRITE ? Object.fromEntries(RUN_TABLES.map(t => [t, 'the one declared write run'])) : {};
const w = await tables.done({ kept });
say(w.tables);
say(`supabase: ${net.reads} reads · writes ${Object.entries(net.writes).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none'} · Claude 0 · Apollo 0`);
say(w.line === 'restored: yes' && WRITE ? 'restored: yes (declared kept: the write run\'s tiers and tier history)' : w.line);
say(`${results.filter(Boolean).length}/${results.length} PASS`);
fs.writeFileSync(REPORT.replace('-live.txt', WRITE ? '-write.txt' : '-live.txt'), lines.join('\n') + '\n');
process.exit(results.every(Boolean) && w.restored ? 0 : 1);
