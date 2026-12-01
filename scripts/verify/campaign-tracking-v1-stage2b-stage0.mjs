// campaign-tracking-v1 Stage 2b - the Stage 0 counts, kept as the spec's before/after instrument. READ-ONLY.
//   node scripts/verify/campaign-tracking-v1-stage2b-stage0.mjs
// DECLARED before it runs: on the real HomeLover workspace, full reads of web_visits, sales_sequenced_accounts,
// sales_opportunities, sales_targets, sales_campaigns, sales_email_daily_counts, sales_email_activity, microsoft_events,
// sales_partner_events and sales_sequence_tags, the newest sequences / accounts / prospects snapshots and ONE load of the
// funnel's row set - about 10,500 rows, cap 30,000; ~40 s, run it under a 150 s cap. Writes 0 (seven table counts are
// read before and after). Claude 0 · Apollo 0. No session is opened, no workspace or user is created. Prints company and
// campaign names and counts only; an address in any printed value is masked.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const req = createRequire(ROOT + '/package.json');
req('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = req('@supabase/supabase-js');
const { selectAllPages } = await import(ROOT + '/api/lib/selectAllPages.js');
const { loadAccountFunnelRows } = await import(ROOT + '/api/sales/accountFunnelRoutes.js');
const { accountFunnel } = await import(ROOT + '/api/sales/accountFunnel.js');
const { classifyRecords } = await import(ROOT + '/api/sales/planMath.js');
const { normName } = await import(ROOT + '/api/sales/normName.js');
const { cohortForSequenceName, verticalForSequenceName } = await import(ROOT + '/api/sales/cohort.js');
const { compareStages } = await import(ROOT + '/api/sales/pipelineStages.js');
const s = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data: bz } = await s.from('businesses').select('id,name,features'); const W = bz.find(x => x.features?.goals_sales), B = W.id;
if (!/homelover/i.test(W.name)) throw new Error('not HomeLover');
let read = 0;
const all = async (t, cols = '*', order = 'id', build = q => q) => { const r = await selectAllPages(() => build(s.from(t).select(cols).eq('business_id', B)).order(order)); read += r.length; return r; };
const cnt = async (t, build = q => q) => (await build(s.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B))).count;
const WATCH = ['web_visits', 'sales_sequenced_accounts', 'sales_opportunities', 'sales_targets', 'sales_campaigns', 'sales_campaign_events', 'sales_week_goals'];
const snap0 = Object.fromEntries(await Promise.all(WATCH.map(async t => [t, await cnt(t)])));
const tally = (list, key) => { const m = {}; for (const x of list) { const k = key(x); m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · '); };
const P = (...a) => console.log(...a.map(x => String(x).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[address]')));

// (a) web_visits
const visits = await all('web_visits');
const has = (r, k) => r[k] != null && !(Array.isArray(r[k]) && !r[k].length) && r[k] !== '';
P(`(a) web_visits ${visits.length} rows. non-null: ${['domain', 'apollo_org_id', 'linkedin_url', 'naics_codes', 'sic_codes', 'revenue', 'headcount_growth', 'top_paths', 'apollo_intent', 'intent_score', 'matched_id', 'us_500'].map(k => `${k} ${visits.filter(r => has(r, k)).length}`).join(' · ')}`);
const paths = visits.filter(r => has(r, 'top_paths'));
const pathText = paths.map(r => JSON.stringify(r.top_paths));
P(`    top_paths shape: ${JSON.stringify(paths[0]?.top_paths).slice(0, 160).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '[address]')} · rows whose top_paths hold "utm_" ${pathText.filter(t => /utm_/i.test(t)).length} · a "?" query ${pathText.filter(t => /\?/.test(t)).length} · "ref" ${pathText.filter(t => /[?&]ref/i.test(t)).length}`);
P(`    apollo_intent shape: ${JSON.stringify(visits.find(r => has(r, 'apollo_intent'))?.apollo_intent || null).slice(0, 200)}`);
P(`    matched_type: ${tally(visits, r => r.matched_type || 'none')}`);

// (b) delivery status
P(`(b) sales_email_messages ${await cnt('sales_email_messages')} rows: bounced non-null ${await cnt('sales_email_messages', q => q.not('bounced', 'is', null))} · bounced = true ${await cnt('sales_email_messages', q => q.eq('bounced', true))}`);
const daily = await all('sales_email_daily_counts', 'day, sequence_id, delivered, hard_bounced, spam_blocked', 'day');
const sum = k => daily.reduce((t, r) => t + (r[k] || 0), 0);
P(`    sales_email_daily_counts ${daily.length} rows: delivered Σ ${sum('delivered')} · hard_bounced Σ ${sum('hard_bounced')} in ${daily.filter(r => r.hard_bounced > 0).length} rows · spam_blocked Σ ${sum('spam_blocked')} in ${daily.filter(r => r.spam_blocked > 0).length} rows · non-null hard_bounced ${daily.filter(r => r.hard_bounced != null).length} · non-null spam_blocked ${daily.filter(r => r.spam_blocked != null).length} · first day ${daily[0]?.day} · last ${daily[daily.length - 1]?.day}`);
const act = await all('sales_email_activity', 'event', 'id');
P(`    sales_email_activity ${act.length} rows by event: ${tally(act, r => r.event)}`);
P(`    sales_email_delivered ${await cnt('sales_email_delivered')} rows: no status column (a row exists only for a delivered email)`);

// (c) stored sequences / accounts / prospects
const newest = async entity => (await s.from('sales_raw_snapshots').select('payload, captured_at').eq('business_id', B).eq('entity', entity).order('captured_at', { ascending: false }).limit(1)).data?.[0];
const seq = await newest('sequences'), acc = await newest('accounts'), pro = await newest('prospects'); read += 3;
const camps = await all('sales_campaigns', 'id, sequence_id, name, vertical, status, started_on', 'created_at');
const mine = new Set(camps.map(c => c.sequence_id)), SQ = seq.payload;
P(`(c) sequences snapshot (${seq.captured_at.slice(0, 10)}): ${SQ.length} rows · keys ${[...new Set(SQ.flatMap(Object.keys))].join(', ')}`);
P(`    with a campaign row ${SQ.filter(x => mine.has(String(x.id))).length} · with NO stored send from our mailboxes ${SQ.filter(x => !mine.has(String(x.id))).length} (kept in the snapshot: yes) · active ${SQ.filter(x => x.active).length} · archived ${SQ.filter(x => x.archived).length} · created_at non-null ${SQ.filter(x => x.created_at).length} · num_steps non-null ${SQ.filter(x => x.num_steps != null).length}`);
P(`    snapshots kept per entity: sequences ${await cnt('sales_raw_snapshots', q => q.eq('entity', 'sequences'))} · accounts ${await cnt('sales_raw_snapshots', q => q.eq('entity', 'accounts'))}`);
const keysOf = p => [...new Set((Array.isArray(p) ? p : []).slice(0, 50).flatMap(Object.keys))].filter(k => !/email|phone/i.test(k)).join(', ');
P(`    accounts snapshot: ${acc.payload.length} rows · keys ${keysOf(acc.payload)}`);
P(`    prospects snapshot: ${Array.isArray(pro.payload) ? pro.payload.length : 'n/a'} rows · keys (address/phone keys not printed) ${keysOf(pro.payload)}`);
const tags = await all('sales_sequence_tags', 'sequence_id, is_partner, audience');
P(`    sales_sequence_tags ${tags.length} rows: is_partner ${tags.filter(t => t.is_partner).length} · audience ${tally(tags, t => t.audience || 'null')}`);

// the funnel
const rows = await loadAccountFunnelRows(s, B); read += 6000;
const companies = accountFunnel(rows);
const records = classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners });
const opps = await all('sales_opportunities', 'id, organization, cohort, employees, apollo_account_id, domain, apollo_firmographics, source_kind, stage, archived_at');
const tgts = await all('sales_targets', 'id, name, kind, employees, apollo_account_id, domain, apollo_firmographics, source_kind, suggested_category, employer_id, status');
const sa = await all('sales_sequenced_accounts', 'account_id, name, employees, sequence_id', 'account_id');
const recOf = key => { const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]; return type === 'employer' ? opps.find(o => o.id === id) : type === 'target' ? tgts.find(t => t.id === id) : null; };

// (d) approached, unknown headcount
const unknown = companies.filter(c => c.type !== 'partner' && !c.employees);
const saByAcct = new Map(sa.map(r => [r.account_id, r])), saByName = new Map(); for (const r of sa) { const k = normName(r.name || ''); if (!saByName.has(k)) saByName.set(k, []); saByName.get(k).push(r); }
let dSeq = 0, dConflict = 0, dRec = 0, dSeqRows = 0, dByAcct = 0, dByName = 0;
for (const c of unknown) {
  const recs = (c.aliases || [c.key]).map(recOf).filter(Boolean);
  const byA = recs.map(r => saByAcct.get(r.apollo_account_id)).filter(Boolean), byN = saByName.get(normName(c.name)) || [];
  const hits = [...new Map([...byA, ...byN].map(r => [r.account_id, r])).values()];
  if (hits.length) dSeqRows += 1;
  const vals = [...new Set(hits.map(r => r.employees).filter(v => v != null && v > 0))];
  if (vals.length) { dSeq += 1; if (byA.some(r => r.employees > 0)) dByAcct += 1; else dByName += 1; }
  if (vals.length > 1) dConflict += 1;
  if (recs.some(r => r.employees > 0)) dRec += 1;
}
P(`(d) approached companies ${companies.length} · employers/targets/no-record with unknown headcount ${unknown.length} (by type: ${tally(unknown, c => c.type)})`);
P(`    of the ${unknown.length}: a sales_sequenced_accounts row exists for ${dSeqRows} · sales_sequenced_accounts.employees non-null for ${dSeq} (joined by account id ${dByAcct} · by name only ${dByName}) · values conflict across rows for ${dConflict} · a member record's own employees non-null ${dRec}`);
P(`    sales_sequenced_accounts overall: ${sa.length} rows · employees non-null ${sa.filter(r => r.employees != null).length}`);
P(`    other stored rows with a headcount column: web_visits none (revenue ${visits.filter(r => has(r, 'revenue')).length} rows, headcount_growth only) · apollo_firmographics keys ${[...new Set([...opps, ...tgts].flatMap(r => Object.keys(r.apollo_firmographics || {})))].join(', ') || 'none'} · accounts snapshot none`);
const unkVisit = unknown.filter(c => visits.some(v => (c.aliases || []).includes(`${v.matched_type}:${v.matched_id}`)));
P(`    of the ${unknown.length}, matched to a web_visits row (revenue / NAICS only, no headcount): ${unkVisit.length} · with revenue ${unknown.filter(c => visits.some(v => (c.aliases || []).includes(`${v.matched_type}:${v.matched_id}`) && has(v, 'revenue'))).length}`);

// (e) employers with no industry
const employers = [...opps.map(r => ['employer', r, r.organization]), ...tgts.map(r => ['target', r, r.name])].filter(([type, r]) => records.get(`${type}:${r.id}`)?.kind === 'employer');
const noInd = employers.filter(([, r]) => !String(r.apollo_firmographics?.industry || '').trim());
const vByRec = new Map(), vByDom = new Map(), vByName = new Map();
for (const v of visits) { if (v.matched_id) { const k = `${v.matched_type}:${v.matched_id}`; if (!vByRec.has(k)) vByRec.set(k, []); vByRec.get(k).push(v); } if (v.domain) { const k = String(v.domain).toLowerCase(); if (!vByDom.has(k)) vByDom.set(k, []); vByDom.get(k).push(v); } const nk = normName(v.company_name || ''); if (nk) { if (!vByName.has(nk)) vByName.set(nk, []); vByName.get(nk).push(v); } }
const seqName = new Map(camps.map(c => [c.sequence_id, c.name]));
const coBySeq = new Map(camps.map(c => [c.sequence_id, new Set(accountFunnel(rows, { sequence: c.sequence_id }).flatMap(x => x.aliases || [x.key]))]));
let eNaics = 0, eSic = 0, eEither = 0, eVia = { record: 0, domain: 0, name: 0 }, eCohort = 0, eSeqWord = 0, eFirmo = 0, eAny = 0, eDomain = 0;
const seqWordTally = {};
for (const [type, r, name] of noInd) {
  const key = `${type}:${r.id}`;
  const a = vByRec.get(key) || [], b = r.domain ? vByDom.get(String(r.domain).toLowerCase()) || [] : [], c = vByName.get(normName(name || '')) || [];
  const src = a.some(v => has(v, 'naics_codes') || has(v, 'sic_codes')) ? 'record' : b.some(v => has(v, 'naics_codes') || has(v, 'sic_codes')) ? 'domain' : c.some(v => has(v, 'naics_codes') || has(v, 'sic_codes')) ? 'name' : null;
  const vs = [...a, ...b, ...c];
  if (vs.some(v => has(v, 'naics_codes'))) eNaics += 1; if (vs.some(v => has(v, 'sic_codes'))) eSic += 1;
  if (src) { eEither += 1; eVia[src] += 1; }
  const cohort = type === 'employer' && String(r.cohort || '').trim(); if (cohort) eCohort += 1;
  const words = [...coBySeq].filter(([, set]) => set.has(key)).map(([sid]) => cohortForSequenceName(seqName.get(sid))).filter(w => w !== 'Other');
  if (words.length) { eSeqWord += 1; for (const w of new Set(words)) seqWordTally[w] = (seqWordTally[w] || 0) + 1; }
  if (r.apollo_firmographics) eFirmo += 1; if (r.domain) eDomain += 1;
  if (src || cohort || words.length) eAny += 1;
}
P(`(e) employer records ${employers.length} · no industry stored ${noInd.length} (opportunities ${noInd.filter(x => x[0] === 'employer').length} · employer targets ${noInd.filter(x => x[0] === 'target').length})`);
P(`    of the ${noInd.length}: web_visits.naics_codes for ${eNaics} · web_visits.sic_codes for ${eSic} · either ${eEither} (joined by matched record ${eVia.record} · by domain ${eVia.domain} · by name only ${eVia.name}) · sales_opportunities.cohort text for ${eCohort} · in a campaign whose NAME hits a cohort keyword ${eSeqWord} (${Object.entries(seqWordTally).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}) · any of the three ${eAny}`);
P(`    of the ${noInd.length}: apollo_firmographics present but without an industry ${eFirmo} · a domain stored ${eDomain} · sales_sequenced_accounts / sales_people / sales_prospect_state carry no industry, keyword or NAICS column`);
P(`    NAICS 2-digit of the ${eNaics}: ${tally(noInd.flatMap(([type, r, name]) => { const vs = [...(vByRec.get(`${type}:${r.id}`) || []), ...(r.domain ? vByDom.get(String(r.domain).toLowerCase()) || [] : []), ...(vByName.get(normName(name || '')) || [])].filter(v => has(v, 'naics_codes')); return vs.length ? [String(vs[0].naics_codes[0]).slice(0, 2)] : []; }), x => x)}`);

{
  const un = noInd.filter(([type, r]) => !records.get(`${type}:${r.id}`).vertical);
  const hit = ([type, r, name]) => { const vs = [...(vByRec.get(`${type}:${r.id}`) || []), ...(r.domain ? vByDom.get(String(r.domain).toLowerCase()) || [] : []), ...(vByName.get(normName(name || '')) || [])]; const key = `${type}:${r.id}`;
    return { naics: vs.some(v => has(v, 'naics_codes') || has(v, 'sic_codes')), cohort: type === 'employer' && !!String(r.cohort || '').trim(), word: [...coBySeq].some(([sid, set]) => set.has(key) && cohortForSequenceName(seqName.get(sid)) !== 'Other'), inSeq: [...coBySeq].some(([, set]) => set.has(key)) }; };
  const H = un.map(hit);
  P(`    THE ${un.length} (no industry AND no vertical today; the other ${noInd.length - un.length} of the ${noInd.length} are filed by their cohort text or a typed vertical): NAICS or SIC in web_visits ${H.filter(x => x.naics).length} · cohort text ${H.filter(x => x.cohort).length} (${tally(un.filter(([type, r]) => type === 'employer' && String(r.cohort || '').trim()).map(([, r]) => r), r => String(r.cohort).trim())}) · in a campaign whose name hits a cohort keyword ${H.filter(x => x.word).length} · in any campaign ${H.filter(x => x.inSeq).length} · any of NAICS/SIC, cohort text, campaign keyword ${H.filter(x => x.naics || x.cohort || x.word).length} · none of them ${H.filter(x => !x.naics && !x.cohort && !x.word).length}`);
  P(`    prospects snapshot payload: ${Array.isArray(pro.payload) ? 'array' : typeof pro.payload} · top keys ${Object.keys(pro.payload || {}).slice(0, 12).join(', ')}`);
}
// (f) the 16 names against six would-be keywords (the words are the coder's, for the count only)
const WOULD = [['fitness', /fitness|\bgyms?\b/i], ['retail', /retail/i], ['healthcare', /health ?care|hospital|medical|clinic/i], ['tech', /\btech\b|saas|software/i], ['manufacturing', /manufactur/i], ['financial_services', /fintech|financ|\bbanks?\b|wealth|credit union/i]];
P(`(f) the ${camps.length} campaigns: name → today's cohort word · today's vertical keyword · would-be keyword`);
for (const c of camps) P(`    "${c.name}" → cohort ${cohortForSequenceName(c.name)} · vertical-by-name ${verticalForSequenceName(c.name) || 'none'} · filed ${c.vertical || 'unclassified'} · WOULD hit ${WOULD.filter(([, re]) => re.test(c.name)).map(([k]) => k).join(' + ') || 'none'}`);
P(`    would-be hits: ${WOULD.map(([k, re]) => `${k} ${camps.filter(c => re.test(c.name)).length}`).join(' · ')} · none ${camps.filter(c => !WOULD.some(([, re]) => re.test(c.name))).length} of ${camps.length}`);

// (g) meetings and first touch
const cal = await all('microsoft_events', 'id, ical_uid, graph_id, is_cancelled, start_at, external_domains, created_at_graph');
const pe = await all('sales_partner_events', 'id, event, touch_type, source');
P(`(g) microsoft_events ${cal.length} rows (not cancelled ${cal.filter(e => !e.is_cancelled).length} · distinct meetings ${new Set(cal.map(e => e.ical_uid || e.graph_id)).size}) · no source/origin column (organizer and attendee fields only)`);
P(`    sales_partner_events ${pe.length} rows: touch rows ${pe.filter(e => e.event === 'touch').length} by touch_type ${tally(pe.filter(e => e.event === 'touch'), e => e.touch_type || 'null')} · meeting touches ${pe.filter(e => e.event === 'touch' && e.touch_type === 'meeting').length} · source column over all rows: ${tally(pe, e => e.source || 'null')} · over meeting touches: ${tally(pe.filter(e => e.event === 'touch' && e.touch_type === 'meeting'), e => e.source || 'null') || 'none'}`);
P(`    sales_opportunities at stage meeting or later ${opps.filter(o => !o.archived_at && ['same', 'forward'].includes(compareStages('meeting', o.stage))).length} of ${opps.filter(o => !o.archived_at).length} live (a stage, no date, no source)`);
P(`    funnel: companies with a meeting ${companies.filter(c => c.meeting).length} by source ${tally(companies.filter(c => c.meeting).flatMap(c => c.meeting_sources), x => x)}`);
P(`    first touch kind over the ${companies.length} approached: ${tally(companies, c => c.first_touch_kind)} · the record's source_kind over the same: ${tally(companies, c => { const r = (c.aliases || []).map(recOf).find(Boolean); return r ? r.source_kind || 'not set' : c.type === 'partner' ? 'partner record' : 'no record'; })}`);
P(`    inbound before our first touch (a visit first): ${companies.filter(c => c.inbound_before).length} of ${companies.length}`);

// (h) visited, untouched n days: a base for the row
const approached = new Set(companies.flatMap(c => c.aliases || [c.key]));
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const ago = n => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const lastVisit = new Map(); for (const v of visits) { if (!v.matched_id || v.noise_reason) continue; const k = `${v.matched_type}:${v.matched_id}`, d = String(v.last_visit || v.pulled_on).slice(0, 10); if (!lastVisit.has(k) || lastVisit.get(k) < d) lastVisit.set(k, d); }
const never = [...lastVisit].filter(([k]) => !approached.has(k));
const lastTouch = new Map(); for (const c of companies) for (const a of c.aliases || [c.key]) lastTouch.set(a, c.last_touch);
const stale = n => [...lastVisit].filter(([k, d]) => approached.has(k) && d >= ago(30) && lastTouch.get(k) < d && lastTouch.get(k) <= ago(n)).length;
P(`(h) matched, non-noise visiting records ${lastVisit.size} · never approached ${never.length} (visited in the last 7 d ${never.filter(([, d]) => d >= ago(7)).length} · 14 d ${never.filter(([, d]) => d >= ago(14)).length} · 30 d ${never.filter(([, d]) => d >= ago(30)).length}) · approached, visited in the last 30 d after our last touch and untouched for 7+ d ${stale(7)} · 14+ d ${stale(14)} · 30+ d ${stale(30)}`);
P(`    unmatched visiting companies (no record): ${new Set(visits.filter(v => !v.matched_id && !v.noise_reason).map(v => v.company_key)).size} · noise rows ${visits.filter(v => v.noise_reason).length}`);

const snap1 = Object.fromEntries(await Promise.all(WATCH.map(async t => [t, await cnt(t)])));
P(`\nrows read about ${read} (cap 30,000) · writes 0: ${WATCH.map(t => `${t} ${snap0[t]} → ${snap1[t]}`).join(' · ')} · ${JSON.stringify(snap0) === JSON.stringify(snap1) ? 'no count moved' : 'A COUNT MOVED'}`);
P('restored: yes (nothing was written; no session was opened; Claude 0 · Apollo 0)');
