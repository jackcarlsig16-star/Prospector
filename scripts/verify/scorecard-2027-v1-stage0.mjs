// scorecard-2027-v1 Stage 0 - READ-ONLY. Declared: about 120 GETs, about 30,000 rows (the funnel's whole read set once,
// web_visits with its weekly buckets once, the daily counts, the stage log, the qualification rows), under 90 s; cap
// 240 s; warn past 3x. 0 writes, 0 Claude, 0 Apollo (the lib's guard refuses anything but a GET / HEAD to Supabase).
// Prints counts and company names only - never a person or an address.
import { svc, HL, cap, footer, net } from './homelover-data-model-v1-lib.mjs';
cap(240);
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { accountFunnel, isSigned } = await import('../../api/sales/accountFunnel.js');
const { touchIndex, OUR_KINDS, OUTREACH_KINDS } = await import('../../api/sales/touches.js');
const { liveStageEvents } = await import('../../api/sales/stageEvents.js');
const { compareStages } = await import('../../api/sales/pipelineStages.js');
const { loadQualItems } = await import('../../api/sales/qualificationRun.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const { replyAt } = await import('../../api/sales/replyTime.js');
const { normName } = await import('../../api/sales/normName.js');
const { AUTO_REPLY_CLASSES } = await import('../../api/sales/weekStripRoutes.js');
const { HEAT } = await import('../../api/sales/heatScore.js');
const { SETTINGS_KEY, mergeSettings, notCountedReason, pullPageViews, PAGE_VIEWS_TOTAL_COL } = await import('../../src/utils/visitorMetrics.js');

const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(svc.from(table).select(cols).eq('business_id', HL)).order(order));
const WEEKS = [['2026-11-30', '2026-12-06'], ['2026-12-07', '2026-12-13']];
const TODAY = laDateString(new Date());
const inWeek = (day, [a, b]) => !!day && day >= a && day <= b;
const la = iso => (iso ? laDateString(new Date(iso)) : null);
const num = n => Number(n || 0).toLocaleString('en-US');
const tally = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x) ?? 'none'; m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none'; };
const started = Date.now();

const rows = await loadAccountFunnelRows(svc, HL);
const [typedSources, stageLog, visits, settingsRow, qualItems, daily] = await Promise.all([
  all('sales_meeting_sources', 'meeting_table, meeting_id, source'),
  all('sales_opportunity_events', 'id, opportunity_id, event_type, from_stage, to_stage, changed_at', q => q, 'changed_at'),
  all('web_visits', `id, company_key, company_name, domain, pulled_on, seen_to, first_visit, last_visit, visits_7d, ${PAGE_VIEWS_TOTAL_COL}`),
  svc.from('sales_settings').select('*').eq('business_id', HL).maybeSingle().then(must),
  loadQualItems(svc, HL),
  all('sales_email_daily_counts', 'day, mailbox, sequence_id, step, delivered, hard_bounced, spam_blocked, opened, replied', q => q, 'day'),
]);
console.log(`today (LA) ${TODAY} · the week of Dec 7 is OPEN (to date)\nread set: delivered ${num(rows.delivered.length)} · messages ${num(rows.messages.length)} · activity ${num(rows.events.length)} · outlook ${num(rows.outlook.length)} · calendar ${num(rows.calEvents.length)} · web_visits ${num(visits.length)} · daily counts ${num(daily.length)} · stage log ${num(stageLog.length)} · qual items ${num(qualItems.length)}`);

const companies = accountFunnel(rows);
const typed = new Map(typedSources.map(r => [`${r.meeting_table}:${r.meeting_id}`, r.source]));
const firstMeetingStage = new Map();
for (const e of liveStageEvents(stageLog)) {
  if (e.event_type !== 'stage_change' || !['same', 'forward'].includes(compareStages('meeting', e.to_stage))) continue;
  if (!firstMeetingStage.has(e.opportunity_id)) firstMeetingStage.set(e.opportunity_id, la(e.changed_at));
}
const meetings = companies.flatMap(c => c.meeting_refs.map(ref => {
  const own = typed.get(`${ref.table}:${ref.id}`) || null;
  const stageDay = ref.kind === 'stage' ? firstMeetingStage.get(ref.id) || null : null;
  return { company: c.name, type: c.type, counted: c.meeting, where: ref.kind, day: ref.day || stageDay, dated_by: ref.day ? 'own' : stageDay ? 'stage log' : null, engine: c.engine || 'none', source: own || c.engine || 'none', typed: !!own };
}));
const firstOf = new Map();
for (const m of meetings) if (m.day && (!firstOf.has(m.company) || m.day < firstOf.get(m.company))) firstOf.set(m.company, m.day);
console.log(`\n(a) THE MEETING READER - every meeting the funnel counts: ${meetings.length} over ${new Set(meetings.map(m => m.company)).size} companies · where: ${tally(meetings, m => m.where)} · typed sources on file: ${typedSources.filter(r => r.source).length}`);
console.log(`    stage meetings: ${meetings.filter(m => m.where === 'stage').length} · dated from the stage log: ${meetings.filter(m => m.dated_by === 'stage log').length} · no date anywhere: ${meetings.filter(m => !m.day).length}`);
for (const w of WEEKS) {
  const list = meetings.filter(m => inWeek(m.day, w));
  const firsts = [...firstOf].filter(([, d]) => inWeek(d, w)).map(([n]) => n);
  console.log(`    week of ${w[0]}: meetings ${list.length} · companies ${new Set(list.map(m => m.company)).size} · companies whose FIRST dated meeting is this week ${firsts.length}`);
  console.log(`      where: ${tally(list, m => m.where)}\n      engine (derived): ${tally(list, m => m.engine)}\n      source (typed, else engine): ${tally(list, m => m.source)} · typed ${list.filter(m => m.typed).length}\n      record type: ${tally(list, m => m.type)} · taken out by a member's check: ${list.filter(m => !m.counted).length}`);
  for (const m of list) console.log(`        ${m.day} · ${m.where}${m.dated_by === 'stage log' ? ' (stage log)' : ''} · ${m.company} (${m.type}) · ${m.source}${m.typed ? ' typed' : ''}${firsts.includes(m.company) && firstOf.get(m.company) === m.day ? ' · first' : ''}`);
}

const settings = mergeSettings(settingsRow?.visitor_filters?.[SETTINGS_KEY]);
const qual = new Map(qualItems.map(i => [i.key, i]));
const byKey = new Map();
for (const r of visits) { if (!byKey.has(r.company_key)) byKey.set(r.company_key, []); byKey.get(r.company_key).push(r); }
console.log(`\n(b) A/B LIVES VISITING - web_visits companies ${byKey.size} · newest pull ${visits.map(r => r.pulled_on).sort().pop()} · stored tiers: ${tally(qualItems, i => i.tier)} · tiers are today's (no tier history is stored; newest qual_computed_at ${String(qualItems.map(i => i.computed_at).sort().pop()).slice(0, 10)})`);
const livesB = {};
for (const w of WEEKS) {
  const out = { step: [], last: [], not: 0 };
  for (const [key, list] of byKey) {
    const reason = notCountedReason(qual.get(key)?.reason || null, { company_key: key, domain: list.find(r => r.domain)?.domain || null }, settings);
    const step = pullPageViews(list).some(p => inWeek(p.row.pulled_on, w) && p.span !== 'week' && p.views > 0);
    const last = list.some(r => inWeek(r.last_visit, w));
    if (reason) { if (step || last) out.not += 1; continue; }
    const item = { key, name: list.find(r => r.company_name)?.company_name || key, tier: qual.get(key)?.tier || 'no tier', employees: qual.get(key)?.employees ?? null };
    if (step) out.step.push(item);
    if (last) out.last.push(item);
  }
  const line = (label, list) => {
    const ab = list.filter(i => ['A', 'B'].includes(i.tier));
    console.log(`      ${label}: visiting companies ${list.length} (${tally(list, i => i.tier)}) · A+B ${ab.length} · lives ${num(ab.reduce((s, i) => s + (i.employees || 0), 0))} · headcount unknown ${ab.filter(i => !i.employees).length}`);
    return ab;
  };
  console.log(`    week of ${w[0]}: not counted (partner track / outside the US / excluded) with activity ${out.not}`);
  const ab = line('page views added on a pull in the week (the stored total stepped up)', out.step);
  line('a stored last visit day inside the week', out.last);
  livesB[w[0]] = { lives: ab.reduce((s, i) => s + (i.employees || 0), 0), companies: ab.length, unknown: ab.filter(i => !i.employees).length };
  console.log(`      A+B by the first rule: ${ab.map(i => `${i.name} ${i.tier} ${i.employees ? num(i.employees) : 'unknown'}`).join(' · ') || 'none'}`);
}

console.log(`\n(c) EMAIL, REPLIES, ACCOUNTS TOUCHED - daily counts run ${daily[0]?.day} .. ${daily[daily.length - 1]?.day}`);
const oppById = new Map(rows.opportunities.map(o => [o.id, o])), targetById = new Map(rows.targets.map(t => [t.id, t])), partnerById = new Map(rows.partners.map(g => [g.id, g]));
const companyOfKey = key => {
  const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (type === 'name') return { norm: id, type };
  const t = type === 'target' ? targetById.get(id) : null;
  const rec = t?.employer_id && oppById.has(t.employer_id) ? oppById.get(t.employer_id) : type === 'employer' ? oppById.get(id) : type === 'target' ? t : partnerById.get(id);
  return { norm: normName(rec?.organization || rec?.name || '') || key, type: t?.employer_id && oppById.has(t.employer_id) ? 'employer' : type };
};
const index = touchIndex(rows);
const actual = {};
for (const w of WEEKS) {
  const d = daily.filter(r => inWeek(String(r.day).slice(0, 10), w));
  const sum = k => d.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const deliveredRows = rows.delivered.filter(r => inWeek(String(r.delivered_day || la(r.delivered_at)).slice(0, 10), w)).length;
  const replies = rows.messages.filter(m => m.replied && inWeek(la(replyAt(m)), w));
  const human = replies.filter(m => !AUTO_REPLY_CLASSES.includes(m.reply_class));
  const touched = new Map(), kinds = new Map();
  for (const [key, entry] of index) for (const t of entry.ours) {
    if (!inWeek(la(t.at), w)) continue;
    const c = companyOfKey(key);
    if (!touched.has(c.norm)) touched.set(c.norm, { type: c.type, kinds: new Set(), apollo: false });
    touched.get(c.norm).kinds.add(t.kind); if (t.what === 'Apollo') touched.get(c.norm).apollo = true;
    kinds.set(t.kind, (kinds.get(t.kind) || 0) + 1);
  }
  const list = [...touched.values()];
  const reach = list.filter(c => [...c.kinds].some(k => OUTREACH_KINDS.includes(k)));
  const fresh = companies.filter(c => inWeek(c.first_touch, w));
  const signed = rows.opportunities.filter(o => isSigned(o.client_status) && inWeek(String(o.signed_date || '').slice(0, 10), w));
  console.log(`    week of ${w[0]}: delivered ${num(sum('delivered'))} (sales_email_delivered rows ${num(deliveredRows)}) · hard bounced ${sum('hard_bounced')} · spam blocked ${sum('spam_blocked')} · opened ${num(sum('opened'))} · replied by delivery day ${sum('replied')} · days with rows ${new Set(d.map(r => String(r.day).slice(0, 10))).size}`);
  console.log(`      replies landing in the week (Apollo messages, by reply day): ${replies.length} · classes: ${tally(replies, m => m.reply_class || 'unclassified')} · not auto (the week strip's rule) ${human.length} · counted by the funnel (not ${HEAT.excludedReplyClasses.join(' / ')}) ${replies.filter(m => !HEAT.excludedReplyClasses.includes(m.reply_class)).length}`);
  console.log(`      accounts touched (touches.js, ours, any of ${OUR_KINDS.join(' / ')}): ${list.length} companies (${tally(list, c => c.type)}) · with an outreach kind (${OUTREACH_KINDS.join(' / ')}) ${reach.length} · with an Apollo email ${list.filter(c => c.apollo).length}`);
  console.log(`      touches by kind: ${[...kinds].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none'}`);
  console.log(`      companies first touched in the week ${fresh.length} (not partners ${fresh.filter(c => c.type !== 'partner').length} · of those 500+ staff ${fresh.filter(c => c.type !== 'partner' && (c.employees || 0) >= 500).length} · size unknown ${fresh.filter(c => c.type !== 'partner' && !c.employees).length})`);
  console.log(`      signed in the week: ${signed.length} clients · lives ${num(signed.reduce((s, o) => s + (Number(o.employees) || 0), 0))}`);
  actual[w[0]] = { delivered: sum('delivered'), replies: human.length, replies_all: replies.length, touched: list.length, touched_reach: reach.length, touched_apollo: list.filter(c => c.apollo).length, linkedin: kinds.get('linkedin') || 0, signed: signed.reduce((s, o) => s + (Number(o.employees) || 0), 0), signed_n: signed.length };
}

console.log('\n(d)(e) SCHEMA PROBES (a SELECT of a column that is not there answers 42703)');
const probe = async (table, col) => { const r = await svc.from(table).select(col).limit(1); return r.error ? `absent (${r.error.code})` : 'EXISTS'; };
for (const [t, c] of [['sales_opportunities', 'fortune_500'], ['sales_targets', 'fortune_500'], ['sales_goals', 'strategic'], ['sales_goals', 'strategic_lives'], ['sales_weekly_targets', 'id'], ['sales_weekly_actuals', 'id'], ['sales_weekly_events', 'id']]) console.log(`    ${t}.${c}: ${await probe(t, c)}`);
console.log(`    sales_settings columns today: ${Object.keys(settingsRow || {}).length} · any named scorecard_* / *_cap* / engine_target*: ${Object.keys(settingsRow || {}).filter(k => /scorecard|cap|engine_target/.test(k)).join(', ') || 'none'}`);
console.log(`    signed clients on file: ${rows.opportunities.filter(o => isSigned(o.client_status)).length} · partners ${rows.partners.length}`);

const w = WEEKS[1][0], a = actual[w], m = meetings.filter(x => inWeek(x.day, WEEKS[1]));
console.log(`\nTHE EIGHT ACTUALS, week of ${w} (to date, ${TODAY}) - Prospector | the CSV's Actual row`);
console.log(`    first meetings       ${m.length} (companies ${new Set(m.map(x => x.company)).size}) | blank`);
console.log(`    lives signed         ${num(a.signed)} (${a.signed_n} clients) | blank`);
console.log(`    emails delivered     ${num(a.delivered)} | 167`);
console.log(`    Fortune 500 reached  no flag, no list | blank in the file (the go says 4)`);
console.log(`    high-intent lives    ${num(livesB[w].lives)} over ${livesB[w].companies} A+B companies, ${livesB[w].unknown} unknown | blank`);
console.log(`    replies              ${a.replies} not auto (${a.replies_all} of any class) | 1`);
console.log(`    LinkedIn tasks       ${a.linkedin} logged LinkedIn touches (no task source) | 61`);
console.log(`    accounts touched     ${a.touched} any kind · ${a.touched_reach} outreach kinds · ${a.touched_apollo} Apollo email | 101`);
const secs = Math.round((Date.now() - started) / 1000);
console.log(`\nran ${secs} s (declared under 90 s)${secs > 270 ? ' · OVER 3x THE DECLARED RUNTIME' : ''} · requests ${net.requests} (declared about 120)${net.requests > 360 ? ' · OVER 3x THE DECLARED REQUESTS' : ''}`);
footer();
