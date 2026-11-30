// audience-funnel-v1 Stage 0 - READ-ONLY (0 writes, 0 Claude, 0 Apollo). HomeLover only.
// Scope: one paged read each of the touch reader's read set (loadTouchRows, the whole workspace - the same reads the
// company window's touch line makes), the three record tables, web_visits, the backfill pull runs, identified people,
// calendar events and replied messages. Estimated 15-20 paged reads, under 60 s. Hard cap 150 s (exit 1).
// Prints counts; company names only in the three short named lists. Never an address or a phone.
// Usage: node scripts/verify/audience-funnel-v1-stage0.mjs
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const { laMonday } = await import('../../api/sales/goalsShared.js');
const { loadTouchRows, touchIndex } = await import('../../api/sales/touches.js');
const { companyJoin, FUNNEL_SINCE } = await import('../../api/sales/funnelMath.js');
const { coveredDays } = await import('../../api/sales/visitTrend.js');
const { normName } = await import('../../api/sales/normName.js');
const { HEAT } = await import('../../api/sales/heatScore.js');
const { STAGE_ORDER } = await import('../../api/sales/pipelineStages.js');

const T0 = Date.now();
setTimeout(() => { console.log('CAP: 150 s - aborted'); process.exit(1); }, 150000).unref();
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(svc.from(table).select(cols).eq('business_id', HL)).order(order));
const laDay = iso => (iso ? laDateString(new Date(iso)) : null);
const today = laDateString();
const pct = (n, d) => (d ? `${(100 * n / d).toFixed(1)} %` : '-');
const line = (label, n, base, baseWord) => console.log(`  ${label.padEnd(58)} ${String(n).padStart(6)}${base != null ? `   ${pct(n, base).padStart(7)} of ${baseWord}` : ''}`);

const [touchRows, opps, targets, partners, visits, runs, people, calEvents, messages] = await Promise.all([
  loadTouchRows(svc, HL),
  all('sales_opportunities', 'id, organization, stage, client_status, employees, employees_source, domain, archived_at'),
  all('sales_targets', 'id, name, employees, employees_source, domain, employer_id, status'),
  all('sales_goals', 'id, name, employees, employees_source, company_domain, archived_at', q => q.eq('goal_type', 'partnership')),
  all('web_visits', 'id, company_key, company_name, pulled_on, seen_from, seen_to, matched_type, matched_id, first_visit, last_visit, visits_7d, unique_visitors_7d, noise_reason'),
  all('visit_pull_runs', 'id, la_date, kind, status, window_start, window_end', q => q.eq('kind', 'backfill')),
  all('sales_people', 'id, company_name, opportunity_id, target_id, created_at', q => q.eq('source_kind', 'web_visit').is('archived_at', null)),
  all('microsoft_events', 'id, graph_id, ical_uid, external_domains, start_at, is_cancelled'),
  all('sales_email_messages', 'apollo_message_id, contact_id, replied, reply_class', q => q.eq('replied', true), 'apollo_message_id'),
]);
const rowsRead = Object.values(touchRows).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0) + opps.length + targets.length + partners.length + visits.length + runs.length + people.length + calEvents.length + messages.length;
console.log(`today ${today} (LA) · funnel since ${FUNNEL_SINCE} · rows read ${rowsRead} in ${((Date.now() - T0) / 1000).toFixed(1)} s`);
console.log(`read set: delivered ${touchRows.delivered.length} · messages ${touchRows.messages.length} · activity ${touchRows.events.length} · outlook sent ${touchRows.outlook.length} · partner events ${touchRows.partnerEvents.length} · stage moves ${touchRows.oppEvents.length} · to-dos ${touchRows.todos.length} · web_visits ${visits.length} · employers ${opps.length} · targets ${targets.length} · partners ${partners.length}`);

const oppById = new Map(opps.map(o => [o.id, o])), targetById = new Map(targets.map(t => [t.id, t])), partnerById = new Map(partners.map(g => [g.id, g]));
const { companyOf, keyOf } = companyJoin(touchRows);
const canon = key => { const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]; const t = type === 'target' && targetById.get(id); return t?.employer_id && oppById.has(t.employer_id) ? `employer:${t.employer_id}` : key; };

// Every delivered / engaged message through the K3 join: the key it lands on, how it matched, the display name.
const nameOfKey = new Map(), idEvidence = new Set();
const sentKey = new Map();
let rowsNoCompany = 0, rowsNameNoRecord = 0, rowsNameToRecord = 0, rowsById = 0;
const contactRows = new Map();
for (const d of touchRows.delivered) {
  const c = companyOf(d), key = c ? canon(keyOf(c)) : null;
  sentKey.set(d.apollo_message_id, key);
  if (key && !nameOfKey.has(key)) nameOfKey.set(key, c.name);
  if (c?.matched_by === 'id') idEvidence.add(key);
  if (laDay(d.delivered_at) >= FUNNEL_SINCE) {
    if (!c) rowsNoCompany++; else if (!c.id) rowsNameNoRecord++; else if (c.matched_by === 'name') rowsNameToRecord++; else rowsById++;
    if (!contactRows.has(d.contact_id)) contactRows.set(d.contact_id, []);
    contactRows.get(d.contact_id).push(!c ? 'none' : !c.id ? 'name' : 'record');
  }
}
for (const m of touchRows.messages) if (m.delivered_at && !sentKey.has(m.apollo_message_id)) { const c = companyOf({ account_id: null, contact_id: m.contact_id }); const key = c ? canon(keyOf(c)) : null; sentKey.set(m.apollo_message_id, key); if (key && !nameOfKey.has(key)) nameOfKey.set(key, c.name); if (c?.matched_by === 'id') idEvidence.add(key); }

// Companies from the touch reader, a promoted target folded into its employer.
const index = touchIndex(touchRows);
const companies = new Map();
let folded = 0;
for (const [rawKey, entry] of index) {
  const key = canon(rawKey);
  if (key !== rawKey) folded++;
  if (!companies.has(key)) companies.set(key, { key, ours: [], theirs: [], aliases: new Set([key]) });
  const c = companies.get(key);
  c.ours.push(...entry.ours); c.theirs.push(...entry.theirs); c.aliases.add(rawKey);
}
const OUTREACH = ['email', 'call', 'meeting', 'linkedin'];
for (const c of companies.values()) {
  const [type, id] = [c.key.slice(0, c.key.indexOf(':')), c.key.slice(c.key.indexOf(':') + 1)];
  const rec = type === 'employer' ? oppById.get(id) : type === 'target' ? targetById.get(id) : type === 'partner' ? partnerById.get(id) : null;
  c.type = rec ? type : type === 'name' ? 'name' : `${type} (record gone)`;
  c.rec = rec || null;
  c.name = rec?.organization || rec?.name || nameOfKey.get(c.key) || id;
  if (normName(c.name)) c.aliases.add(`name:${normName(c.name)}`);
  for (const a of [...c.aliases]) if (a.startsWith('target:')) { const t = targetById.get(a.slice(7)); if (t?.name && normName(t.name)) c.aliases.add(`name:${normName(t.name)}`); }
  c.employees = Number.isFinite(Number(rec?.employees)) && Number(rec?.employees) > 0 ? Number(rec.employees) : null;
  c.employees_source = c.employees ? rec.employees_source || 'no source' : null;
  c.domain = String(rec?.domain || rec?.company_domain || '').trim().toLowerCase() || null;
  if (c.ours.some(t => !(t.kind === 'email' && t.what === 'Apollo'))) idEvidence.add(c.key);
}

// Visits: funnelMath's attribution (a pull's rows land on its window's last covered day; a backfill pull is hidden).
const backfill = new Set(runs.filter(r => r.status === 'ok' && r.window_start).map(r => `${r.la_date}|${r.window_start}|${r.window_end}`));
const visitsBy = new Map();
const live = [];
for (const v of visits) {
  if (backfill.has(`${v.pulled_on}|${v.seen_from}|${v.seen_to}`)) continue;
  const days = v.seen_from && v.seen_to ? coveredDays(v.seen_from, v.seen_to) : [v.pulled_on];
  const row = { ...v, day: days[days.length - 1], inconsistent: v.unique_visitors_7d != null && v.visits_7d != null && v.unique_visitors_7d > v.visits_7d };
  live.push(row);
  for (const k of [`name:${v.company_key}`, v.matched_type && v.matched_id ? canon(`${v.matched_type}:${v.matched_id}`) : null]) { if (!k) continue; if (!visitsBy.has(k)) visitsBy.set(k, []); visitsBy.get(k).push(row); }
}
const visitRowsOf = c => [...new Map([...c.aliases].flatMap(a => visitsBy.get(a) || []).map(r => [r.id, r])).values()];

const peopleBy = new Map();
for (const p of people) {
  const t = p.target_id && targetById.get(p.target_id);
  const key = p.opportunity_id ? `employer:${p.opportunity_id}` : t ? canon(`target:${t.id}`) : normName(p.company_name || '') ? `name:${normName(p.company_name)}` : null;
  if (!key) continue;
  if (!peopleBy.has(key)) peopleBy.set(key, []);
  peopleBy.get(key).push(laDay(p.created_at));
}
const meetingsBy = new Map(), seenEvent = new Set();
for (const e of calEvents) {
  const id = e.ical_uid || e.graph_id || e.id;
  if (seenEvent.has(id) || e.is_cancelled) continue;
  seenEvent.add(id);
  for (const d of new Set((e.external_domains || []).map(x => String(x).toLowerCase()))) { if (!meetingsBy.has(d)) meetingsBy.set(d, []); meetingsBy.get(d).push(laDay(e.start_at)); }
}
const countedReply = new Set(), anyReply = new Set();
for (const m of messages) { const k = sentKey.get(m.apollo_message_id) ?? (() => { const c = companyOf({ account_id: null, contact_id: m.contact_id }); return c ? canon(keyOf(c)) : null; })(); if (!k) continue; anyReply.add(k); if (!HEAT.excludedReplyClasses.includes(m.reply_class)) countedReply.add(k); }

const stageAtLeast = (stage, floor) => STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf(floor) && STAGE_ORDER.indexOf(stage) !== -1;

function funnel(label, kinds) {
  const rows = [];
  let before = 0, none = 0;
  for (const c of companies.values()) {
    const ours = kinds ? c.ours.filter(t => kinds.includes(t.kind)) : c.ours;
    if (!ours.length) { none++; continue; }
    const first = ours.map(t => laDay(t.at)).sort()[0];
    if (first < FUNNEL_SINCE) { before++; continue; }
    const vr = visitRowsOf(c);
    const after = vr.filter(r => r.day >= first), pre = vr.filter(r => r.day < first);
    const weeks = new Set(after.map(r => laMonday(r.day)));
    const consistent = after.filter(r => !r.inconsistent);
    const visitors = consistent.reduce((m, r) => Math.max(m, r.unique_visitors_7d || 0), 0);
    const identified = [...c.aliases].flatMap(a => peopleBy.get(a) || []).filter(d => d >= first).length;
    const calMeeting = c.domain ? (meetingsBy.get(c.domain) || []).some(d => d >= first) : false;
    const loggedMeeting = c.ours.some(t => t.kind === 'meeting');
    const stageMeeting = c.type === 'employer' && stageAtLeast(c.rec.stage, 'meeting');
    rows.push({
      c, first, visited: after.length > 0, visitedByLastVisit: vr.some(r => r.last_visit && r.last_visit >= first), preVisit: pre.length > 0,
      returned: weeks.size >= 2, visitors, inconsistent: after.some(r => r.inconsistent), identified,
      repliedAny: [...c.aliases].some(a => anyReply.has(a)), replied: [...c.aliases].some(a => countedReply.has(a)),
      calMeeting, loggedMeeting, stageMeeting, meeting: calMeeting || loggedMeeting || stageMeeting,
      client: c.type === 'employer' && !!c.rec.client_status, idLinked: idEvidence.has(c.key),
    });
  }
  const n = rows.length, known = rows.filter(r => r.c.employees);
  const sum = list => list.reduce((s, r) => s + (r.c.employees || 0), 0);
  const visited = rows.filter(r => r.visited);
  console.log(`\n===== ${label} =====`);
  console.log(`(a) companies with a first touch since ${FUNNEL_SINCE}`);
  line('companies approached (first touch on or after Oct 26)', n);
  for (const t of ['employer', 'target', 'partner', 'name']) { const l = rows.filter(r => r.c.type === t); console.log(`      ${t === 'name' ? 'no record (name only)' : t}`.padEnd(46) + `${String(l.length).padStart(6)} · employees known ${String(l.filter(r => r.c.employees).length).padStart(4)} · audience ${sum(l).toLocaleString('en-US')}`); }
  line('employees known', known.length, n, 'approached');
  line('employees unknown (excluded from the audience sum)', n - known.length, n, 'approached');
  console.log(`  audience sum (Σ employees, known only)`.padEnd(61) + sum(rows).toLocaleString('en-US').padStart(12));
  const src = {}; for (const r of known) src[r.c.employees_source] = (src[r.c.employees_source] || 0) + 1;
  console.log(`      employees_source: ${Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}`);
  console.log(`      not in the cohort: first touch before ${FUNNEL_SINCE}: ${before} · records with no touch of these kinds: ${none}`);
  const months = {}; for (const r of rows) months[r.first.slice(0, 7)] = (months[r.first.slice(0, 7)] || 0) + 1;
  console.log(`      by first-touch month: ${Object.entries(months).sort().map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  const firstKind = {}; for (const r of rows) { const o = (kinds ? r.c.ours.filter(t => kinds.includes(t.kind)) : r.c.ours).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)))[0]; firstKind[o.kind] = (firstKind[o.kind] || 0) + 1; }
  console.log(`      kind of the first touch: ${Object.entries(firstKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}`);

  console.log(`(b) of those`);
  line('visited after touch (a visit day >= first touch)', visited.length, n, 'approached');
  console.log(`      audience that visited (Σ employees of those)`.padEnd(61) + sum(visited).toLocaleString('en-US').padStart(12) + `   · ${visited.filter(r => !r.c.employees).length} visited companies with unknown headcount`);
  console.log(`      cross-check by the row's last_visit >= first touch: ${rows.filter(r => r.visitedByLastVisit).length}`);
  const returned = rows.filter(r => r.returned);
  line('returned (visit days on 2+ distinct weeks after touch)', returned.length, n, 'approached');
  console.log(`      = ${pct(returned.length, visited.length)} of visited · audience ${sum(returned).toLocaleString('en-US')}`);
  line('2+ distinct visitors (max across pulls after touch)', rows.filter(r => r.visitors >= 2).length, n, 'approached');
  line('3+ distinct visitors', rows.filter(r => r.visitors >= 3).length, n, 'approached');
  line('people identified on the site after touch (people)', rows.reduce((s, r) => s + r.identified, 0));
  line('  companies with 1+ identified person', rows.filter(r => r.identified).length, n, 'approached');
  line('replied (counted: not_interested / unsubscribe out)', rows.filter(r => r.replied).length, n, 'approached');
  line('  replied, any class', rows.filter(r => r.repliedAny).length, n, 'approached');
  line('meeting (any of the three signals below)', rows.filter(r => r.meeting).length, n, 'approached');
  console.log(`      calendar event with the record's domain on/after first touch ${rows.filter(r => r.calMeeting).length} · a logged meeting touch ${rows.filter(r => r.loggedMeeting).length} · employer stage at or past 'meeting' ${rows.filter(r => r.stageMeeting).length}`);
  line('client (employer row with client_status set)', rows.filter(r => r.client).length, n, 'approached');
  const st = {}; for (const r of rows.filter(x => x.c.type === 'employer')) st[r.c.rec.stage] = (st[r.c.rec.stage] || 0) + 1;
  console.log(`      employer stages in the cohort: ${[...STAGE_ORDER, 'lost', 'nurture', 'on_hold'].filter(s => st[s]).map(s => `${s} ${st[s]}`).join(' · ') || 'none'}`);

  console.log(`(c) flags`);
  line('cohort companies with an inconsistent row after touch', rows.filter(r => r.inconsistent).length);
  line('  of those, left with no consistent visitor count', rows.filter(r => r.inconsistent && !r.visitors).length);
  line('inbound before outreach (a visit day < first touch)', rows.filter(r => r.preVisit).length, n, 'approached');
  line('  of those, also visited after touch', rows.filter(r => r.preVisit && r.visited).length);
  line('  of those, only before', rows.filter(r => r.preVisit && !r.visited).length);

  console.log(`(d) first-touch coverage`);
  line('with a dated first touch', n, n, 'approached');
  line('  tied to a record by id (K3 id, or a non-Apollo touch)', rows.filter(r => r.idLinked && r.c.type !== 'name').length, n, 'approached');
  line('  a record, reached by a name match only', rows.filter(r => !r.idLinked && r.c.type !== 'name').length, n, 'approached');
  line('  no record at all (name only)', rows.filter(r => r.c.type === 'name').length, n, 'approached');
  return rows;
}

const A = funnel('COHORT A - first touch = any of OURS (email · call · meeting · LinkedIn · note · to-do · stage · contacted)', null);
const B = funnel('COHORT B - first touch = outreach only (email · call · meeting · LinkedIn)', OUTREACH);

console.log(`\n===== (c) web_visits, the whole table =====`);
const inc = live.filter(r => r.inconsistent);
console.log(`  live rows ${live.length} (backfill hidden ${visits.length - live.length}) · inconsistent rows (unique_visitors_7d > visits_7d) ${inc.length} · companies with one ${new Set(inc.map(r => r.company_key)).size}`);

console.log(`\n===== (e) how a client is identified =====`);
const cl = opps.filter(o => o.client_status && !o.archived_at);
const byStatus = {}, stageOf = {};
for (const o of cl) { byStatus[o.client_status] = (byStatus[o.client_status] || 0) + 1; stageOf[`${o.client_status}->${o.stage}`] = (stageOf[`${o.client_status}->${o.stage}`] || 0) + 1; }
console.log(`  employers with client_status set (not archived): ${cl.length} · ${Object.entries(byStatus).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}`);
console.log(`  status -> stage as stored: ${Object.entries(stageOf).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'}`);
console.log(`  employers at stage verbal / contract / launched with NO client_status: ${opps.filter(o => !o.archived_at && !o.client_status && ['verbal', 'contract', 'launched'].includes(o.stage)).length}`);
console.log(`  clients in cohort A ${A.filter(r => r.client).length} · in cohort B ${B.filter(r => r.client).length} · clients whose first touch is before ${FUNNEL_SINCE} or absent ${cl.length - A.filter(r => r.client).length}`);

console.log(`\n===== T9 gaps (cohort A) =====`);
console.log(`  (a) AUDIENCE unknown - approached companies with no headcount: ${A.filter(r => !r.c.employees).length} (with a record ${A.filter(r => !r.c.employees && r.c.type !== 'name').length} · no record ${A.filter(r => r.c.type === 'name').length})`);
console.log(`  (b) TOUCH unknown - approached companies whose touch is a name match only: ${A.filter(r => !r.idLinked).length} (a record by name ${A.filter(r => !r.idLinked && r.c.type !== 'name').length} · no record ${A.filter(r => r.c.type === 'name').length}); no dated touch: 0 (the reader keeps only dated touches)`);
console.log(`      delivered email rows since ${FUNNEL_SINCE}: by id ${rowsById} · name -> a record ${rowsNameToRecord} · name, NO record ${rowsNameNoRecord} · no company at all ${rowsNoCompany}`);
const touchedAlias = new Set();
for (const c of companies.values()) if (c.ours.length) for (const a of c.aliases) touchedAlias.add(a);
const siteCos = new Map();
for (const r of live) { if (r.day < FUNNEL_SINCE) continue; if (!siteCos.has(r.company_key)) siteCos.set(r.company_key, { matched: false, noise: true, touched: false }); const s = siteCos.get(r.company_key); if (r.matched_type && r.matched_id) { s.matched = true; if (touchedAlias.has(canon(`${r.matched_type}:${r.matched_id}`))) s.touched = true; } if (!r.noise_reason) s.noise = false; if (touchedAlias.has(`name:${r.company_key}`)) s.touched = true; }
const never = [...siteCos.values()].filter(s => !s.touched);
console.log(`  (c) VISITED, NEVER TOUCHED - companies on the site since ${FUNNEL_SINCE} with no touch of ours: ${never.length} of ${siteCos.size} (matched to a record ${never.filter(s => s.matched).length} · no record ${never.filter(s => !s.matched).length}; marked noise ${never.filter(s => s.noise).length} · not noise ${never.filter(s => !s.noise).length})`);
const orphan = [...contactRows.values()].filter(l => l.every(x => x !== 'record'));
console.log(`  (d) PEOPLE WITHOUT A COMPANY - emailed contacts since ${FUNNEL_SINCE} whose mail matched no record: ${orphan.length} of ${contactRows.size} (a company name, no record ${orphan.filter(l => l.includes('name')).length} · no company at all ${orphan.filter(l => !l.includes('name')).length})`);
console.log(`  (e) INCONSISTENT VISITS - rows with visitors > visits: ${inc.length} rows · ${new Set(inc.map(r => r.company_key)).size} companies · ${A.filter(r => r.inconsistent).length} of them in cohort A after touch`);

const names = (list, n = 15) => { const s = list.map(r => r.c.name).sort((a, b) => a.localeCompare(b)); return s.slice(0, n).join(' · ') + (s.length > n ? ` · +${s.length - n} more` : ''); };
console.log(`\n===== named rows (cohort A, company names only) =====`);
console.log(`  returned AND 3+ distinct visitors (${A.filter(r => r.returned && r.visitors >= 3).length}): ${names(A.filter(r => r.returned && r.visitors >= 3)) || 'none'}`);
console.log(`  clients (${A.filter(r => r.client).length}): ${names(A.filter(r => r.client)) || 'none'}`);
const big = A.filter(r => r.returned && r.c.employees).sort((a, b) => b.c.employees - a.c.employees).slice(0, 10);
console.log(`  ten largest audiences that returned: ${big.map(r => `${r.c.name} ${r.c.employees.toLocaleString('en-US')}`).join(' · ') || 'none'}`);
console.log(`  promoted-target touch keys folded into their employer: ${folded}`);

console.log(`\n===== checks =====`);
const dupes = new Map(); for (const r of A) { const k = normName(r.c.name); if (!dupes.has(k)) dupes.set(k, []); dupes.get(k).push(r); }
const dl = [...dupes.values()].filter(l => l.length > 1);
console.log(`  one company name on 2+ cohort rows: ${dl.length} names · ${dl.reduce((n, l) => n + l.length, 0)} rows · audience counted twice ${dl.reduce((n, l) => n + l.slice(1).reduce((s, r) => s + (r.c.employees || 0), 0), 0).toLocaleString('en-US')}`);
for (const l of dl.slice(0, 8)) console.log(`      ${l[0].c.name}: ${l.map(r => `${r.c.type} (first touch ${r.first})`).join(' + ')}`);
console.log(`  replied messages in the workspace, all time: ${messages.length} · that land on a company key ${messages.filter(m => sentKey.get(m.apollo_message_id)).length} · on a cohort-A company ${A.filter(r => r.repliedAny).length}`);
const repliedKeys = new Set(messages.map(m => sentKey.get(m.apollo_message_id)).filter(Boolean));
console.log(`      companies with a reply whose first touch is before ${FUNNEL_SINCE}: ${[...companies.values()].filter(c => [...c.aliases].some(a => repliedKeys.has(a)) && c.ours.length && c.ours.map(t => laDay(t.at)).sort()[0] < FUNNEL_SINCE).length}`);
const anyUv = r => visitRowsOf(r.c).filter(v => v.day >= r.first).reduce((m, v) => Math.max(m, v.unique_visitors_7d || 0), 0);
console.log(`  if the inconsistent rows' visitor numbers were taken as stored (NOT the spec's rule): 2+ visitors ${A.filter(r => anyUv(r) >= 2).length} · 3+ visitors ${A.filter(r => anyUv(r) >= 3).length}`);
for (const c of companies.values()) {
  if (!/hilton/i.test(c.name)) continue;
  const first = c.ours.length ? c.ours.map(t => laDay(t.at)).sort()[0] : null, vr = visitRowsOf(c);
  const kinds = {}; for (const t of c.ours) kinds[t.kind] = (kinds[t.kind] || 0) + 1;
  console.log(`  ${c.name} [${c.type}]: first touch ${first || 'none'} (${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(' · ') || 'no touch of ours'}) · employees ${c.employees ?? 'unknown'} · visit rows ${vr.length} (days ${[...new Set(vr.map(v => v.day))].sort().slice(0, 1)}..${[...new Set(vr.map(v => v.day))].sort().pop() || ''}, ${new Set(vr.map(v => laMonday(v.day))).size} weeks) · max visitors stored ${vr.reduce((m, v) => Math.max(m, v.unique_visitors_7d || 0), 0)} · max visits_7d ${vr.reduce((m, v) => Math.max(m, v.visits_7d || 0), 0)} · inconsistent rows ${vr.filter(v => v.inconsistent).length}`);
}
const hv = live.filter(v => /hilton/i.test(v.company_name || ''));
console.log(`  web_visits rows named like Hilton: ${hv.length} · company keys ${new Set(hv.map(v => v.company_key)).size} · matched to a record ${hv.filter(v => v.matched_id).length}`);

console.log(`\nruntime ${((Date.now() - T0) / 1000).toFixed(1)} s · writes: 0 · Claude 0 · Apollo 0 · restored: yes (nothing changed)`);
process.exit(0);
