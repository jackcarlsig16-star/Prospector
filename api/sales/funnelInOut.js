import { selectAllPages } from '../lib/selectAllPages.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { weeklyReads, weekBody, weekMeasures, firstMeetings, toDateReads, targetRows, actualRows, pendingError } from './weeklyTargets.js';
import { isSigned, funnelRollup } from './accountFunnel.js';
import { loadTiers, ruleGaps } from './accountFunnelRoutes.js';
import { tierTable } from './funnelTiers.js';
import { trackFlag } from '../../src/utils/visitorTracks.js';
import { funnelGaps, GAP_WORD } from './funnelGaps.js';
import { funnelContext, funnelWindow } from './funnelMath.js';
import { companyFold } from './touches.js';
import { liveStageEvents } from './stageEvents.js';
import { loadMembers } from './teamEmails/send.js';
import { notCountedReason, pageViewsInWeek } from '../../src/utils/visitorMetrics.js';
import { mondayOf, addDays, emailCapacity, NOT_TYPED, NO_LIST } from '../../src/utils/weeklyTargets.js';

// funnel-in-out-v1 F1 - Home › Funnel as ONE read: GET goals/funnel-in-out?window=7w|week|pace&who=<member user id>.
// Every figure is read here from Prospector's own rows through the functions the other surfaces use - never typed:
//   emails            sales_email_delivered (touches' read set), the week's count and cap = the gauges' body (weekBody)
//   visiting          a counted company (visitorMetrics.notCountedReason) that added page views on a pull in the window
//                     (the gauge's test, pageViewsInWeek; a first pull adds its total); each company once. Tiers as stored:
//                     qualified = A, B, C · high intent = A, B; lives = the qualifier's stored headcount
//   new               a company whose FIRST visit (web_visits.first_visit, else its first pull) falls in the window
//   where they meet   each visiting company against the account funnel's company (touches.js's per-company fold):
//                     no outreach touch · the first one an Outlook email · first touch on or before the first visit ·
//                     first visit before the first touch. Four buckets, one company in exactly one.
//   first meetings    the scorecard's reader (weeklyTargets.firstMeetings), over the window instead of a week
//   deals             an employer past Meeting (DEAL_STAGES) that is not a signed client
//   customers         the scorecard's G6 (toDateReads): signed clients x headcount + strategic partners at Live
//   model rates       the weekly targets file's own columns, summed and divided (never a constant), tagged MODEL
//   measured rates    the reads above, tagged MEASURED
// window: 7w = the seven Mon-Sun weeks that have closed · week = this week to date · pace = 7w's reads with the lives
// table led by the file's row for this week. who narrows every read to one member: emails by the sending mailbox's
// owner, companies and visits by their record's owner (a visiting company with no record has no owner and drops out).
// 0 Apollo, 0 Claude, no write.
export const WINDOWS = ['7w', 'week', 'pace'];
export const MEASURED = 'measured', MODEL = 'model · from the plan file';
export const DEAL_STAGES = ['proposal_pilot', 'verbal', 'contract'];
export const STALL_DAYS = 30, BIG_STAFF = 100000, WEEKS_IN_YEAR = 52, CLOSED_WEEKS = 7, AVERAGE_WEEKS = 4, ACTIVE_WEEKS_MIN = 3;
export const APOLLO_DEALS = 'Apollo deals not read';
export const NO_FILE_FIGURE = 'no figure in the plan file';
export const NO_REGISTERED_READ = 'no read yet';
export const MEET_KEYS = ['emailed_then_visited', 'visited_then_followed', 'outlook', 'not_emailed'];
export const MEET_WORD = { emailed_then_visited: 'emailed, then visited', visited_then_followed: 'visited, then we followed up', outlook: 'emailed from Outlook', not_emailed: 'not emailed' };
const OWNER_TABLE = { employer: 'sales_opportunities', target: 'sales_targets', partner: 'sales_goals' };
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const day = v => String(v || '').slice(0, 10);
const la = iso => (iso ? laDateString(new Date(iso)) : null);
const sum = (list, f) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const ratio = (n, d) => (d > 0 ? n / d : null);
const within = (from, to) => d => !!d && d >= from && d <= to;
const lives = list => ({ companies: list.length, lives: sum(list, c => c.employees), headcount_unknown: list.filter(c => !c.employees).length });
const AB = c => c.tier === 'A' || c.tier === 'B', ABC = c => ['A', 'B', 'C'].includes(c.tier);

export function windowOf(key, today) {
  const current = mondayOf(today);
  if (key === 'week') return { key, from: current, to: today, weeks: 1, closed: false };
  return { key, from: addDays(current, -7 * CLOSED_WEEKS), to: addDays(current, -1), weeks: CLOSED_WEEKS, closed: true };
}

// The read set narrowed to one member. owners: Map 'type:id' -> owner_user_id.
export function narrowTo(inputs, who, owners) {
  const { rows } = inputs, { canon } = companyFold(rows);
  const mine = key => owners.get(canon(key)) === who;
  const boxes = new Set((rows.mailboxes || []).filter(m => m.user_id === who).map(m => String(m.mailbox_email || '').toLowerCase()));
  const delivered = (rows.delivered || []).filter(d => boxes.has(d.mailbox));
  const sent = new Set(delivered.map(d => d.apollo_message_id));
  return {
    ...inputs,
    companies: inputs.companies.filter(c => c.id && mine(`${c.type}:${c.id}`)),
    strategicPartners: (inputs.strategicPartners || []).filter(p => mine(`partner:${p.id}`)),
    rows: {
      ...rows, delivered, messages: (rows.messages || []).filter(m => sent.has(m.apollo_message_id)),
      opportunities: (rows.opportunities || []).filter(o => mine(`employer:${o.id}`)),
      visits: (rows.visits || []).filter(v => v.matched_type && v.matched_id && mine(`${v.matched_type}:${v.matched_id}`)),
    },
  };
}

// The partner-track companies the count below leaves out: their pull rows, for the pill beside it.
export function partnerVisitors({ rows, qualItems = [] }) {
  const partner = new Set(qualItems.filter(i => trackFlag(i) === 'partner').map(i => i.key)), byKey = new Map();
  for (const r of rows.visits || []) if (partner.has(r.company_key)) { if (!byKey.has(r.company_key)) byKey.set(r.company_key, []); byKey.get(r.company_key).push(r); }
  return [...byKey.values()];
}

// Every counted visiting company (partners, non-US and exclusions out), with its tier, headcount, first visit and the
// approached company it answers to, if any.
export function visitors(inputs) {
  const { rows, qualItems = [], companies = [], visitorSettings } = inputs, { canon } = companyFold(rows);
  const qual = new Map(qualItems.map(i => [i.key, i]));
  const approached = new Map();
  for (const c of companies) for (const a of c.aliases || [c.key]) if (!approached.has(a)) approached.set(a, c);
  const byKey = new Map();
  for (const r of rows.visits || []) { if (!byKey.has(r.company_key)) byKey.set(r.company_key, []); byKey.get(r.company_key).push(r); }
  const out = [];
  for (const [key, list] of byKey) {
    const q = qual.get(key);
    if (notCountedReason(q?.reason || null, { company_key: key, domain: list.find(r => r.domain)?.domain || null }, visitorSettings)) continue;
    const firstVisit = list.map(r => day(r.first_visit)).filter(Boolean).sort()[0], firstPull = list.map(r => day(r.pulled_on)).filter(Boolean).sort()[0];
    const matched = list.find(r => r.matched_type && r.matched_id);
    out.push({
      key, list, name: q?.name || list.find(r => r.company_name)?.company_name || key, tier: q?.tier || null, flag: trackFlag(q), employees: Number(q?.employees) || 0,
      active_weeks: q?.parts?.repeat?.weeks ?? null, first: firstVisit || firstPull || null,
      company: approached.get(`name:${key}`) || (matched ? approached.get(canon(`${matched.matched_type}:${matched.matched_id}`)) : null) || null,
    });
  }
  return out;
}

export function meetBucket(v) {
  const c = v.company;
  if (!c) return 'not_emailed';
  if (c.first_touch_kind === 'email' && c.first_touch_sequence === false) return 'outlook';
  return v.first && c.first_touch <= v.first ? 'emailed_then_visited' : 'visited_then_followed';
}

// The file's own ratios: a column's sum over every week that carries the base column, divided by the base's sum.
export const fileRatio = (targets, a, b) => { const rows = targets.filter(r => Number(r[b]) > 0); return { rate: ratio(sum(rows, r => r[a]), sum(rows, r => r[b])), weeks: rows.length }; };
export function modelRates(targets) {
  const both = (a, b) => fileRatio(targets, a, b);
  return {
    high_intent: both('high_intent_lives', 'qualified_lives_visiting'), meet: both('lives_in_first_meetings', 'high_intent_lives'),
    sign: both('lives_signed_direct', 'lives_in_first_meetings'), register: both('registered_users', 'lives_signed_total'),
  };
}

// Pure: the read set -> the page. inputs = loadWeekInputs' (already narrowed when who is set); gapInputs = the
// workspace's own (the gaps are never narrowed).
export function buildFunnelInOut({ inputs, gapInputs = inputs, targets = [], actuals = [], tiers = [], window: key = '7w', today, now = Date.now(), who = null }) {
  const w = windowOf(key, today), current = mondayOf(today), inW = within(w.from, w.to), { rows } = inputs;
  const sorted = [...targets].sort((a, b) => day(a.week_start).localeCompare(day(b.week_start)));
  const row = sorted.find(t => day(t.week_start) === current) || null;
  const model = modelRates(sorted);
  const week = weekBody({ inputs, targets, actuals, week: current, today, now });
  const measure = m => week.measures.find(x => x.measure === m) || {};

  const counted = visitors(inputs);
  const visiting = counted.filter(v => pageViewsInWeek(v.list, inW) > 0);
  const qualified = visiting.filter(ABC), high = visiting.filter(AB);
  const fresh = counted.filter(v => inW(v.first));
  const freshWeek = counted.filter(v => within(current, today)(v.first));
  const closedFrom = addDays(current, -7 * CLOSED_WEEKS), freshClosed = counted.filter(v => within(closedFrom, addDays(current, -1))(v.first));

  const delivered = (rows.delivered || []).filter(d => inW(day(d.delivered_day || la(d.delivered_at))));
  const site = funnelWindow(funnelContext({ ...rows, people: [] }), w.from, w.to);
  const capGauge = week.gauges.find(g => g.key === 'G3');
  const nowTarget = row?.emails_delivered == null ? null : Number(row.emails_delivered);
  const step = nowTarget == null ? null : sorted.find(t => day(t.week_start) > current && t.emails_delivered != null && Number(t.emails_delivered) !== nowTarget) || null;

  const met = firstMeetings(inputs, null, inW), metToDate = firstMeetings(inputs, null, d => !!d && d <= today);
  const metKeys = new Set(metToDate.firsts.map(f => f.company.key));
  const peak = sorted.filter(t => Number(t.first_meetings) > 0).sort((a, b) => Number(b.first_meetings) - Number(a.first_meetings) || day(a.week_start).localeCompare(day(b.week_start)))[0] || null;

  const open = (rows.opportunities || []).filter(o => !o.archived_at && DEAL_STAGES.includes(o.stage) && !isSigned(o.client_status));
  const moved = new Map();
  for (const e of liveStageEvents(inputs.stageLog || [])) if (e.event_type === 'stage_change' && String(e.changed_at) > String(moved.get(e.opportunity_id) || '')) moved.set(e.opportunity_id, e.changed_at);
  const stallCut = addDays(today, -STALL_DAYS);
  const dealIds = new Set((rows.opportunities || []).filter(o => DEAL_STAGES.includes(o.stage) || isSigned(o.client_status)).map(o => `employer:${o.id}`));

  const toDate = toDateReads(inputs, current), cov = toDate.covered_lives;
  const q1 = [...sorted].reverse().find(t => /^Q1 /.test(t.quarter || '') && t.lives_to_date != null) || null;
  const yearEnd = [...sorted].reverse().find(t => t.lives_to_date != null) || null;
  const signedIn = (rows.opportunities || []).filter(o => isSigned(o.client_status) && inW(day(o.signed_date)));

  const buckets = Object.fromEntries(MEET_KEYS.map(k => [k, []]));
  for (const v of visiting) buckets[meetBucket(v)].push(v);

  const qualifiedLives = lives(qualified), highLives = lives(high);
  const perWeek = n => (n == null ? null : n / w.weeks), perYear = n => (n == null ? null : (n / w.weeks) * WEEKS_IN_YEAR);
  const times = (n, r) => (n == null || r == null ? null : n * r);
  const meetModel = times(highLives.lives, model.meet.rate), signModel = times(meetModel, model.sign.rate), registerModel = times(signModel, model.register.rate);
  const metLives = lives(met.firsts.map(f => ({ employees: f.company.type === 'partner' ? 0 : f.company.employees })));
  const pace = k => (row && row[k] != null ? Number(row[k]) : null);
  const stage = (id, label, sub, tag, value, companies, paceKey, rate, extra = {}) => ({ key: id, label, sub, tag, lives: value, companies, a_week: perWeek(value), a_year: perYear(value), pace: pace(paceKey), rate_in: rate, ...extra });
  const typed = tierTable(inputs.companies, tiers).model;
  const active3 = high.filter(v => (v.active_weeks ?? 0) >= ACTIVE_WEEKS_MIN);
  const table = [
    stage('qualified', 'Qualified employer audience', 'employees at visiting companies that pass the gate', MEASURED, qualifiedLives.lives, qualifiedLives.companies, 'qualified_lives_visiting',
      { n: qualifiedLives.companies, d: visiting.length, rate: ratio(qualifiedLives.companies, visiting.length), unit: 'visiting companies pass' }, { headcount_unknown: qualifiedLives.headcount_unknown }),
    stage('high_intent', 'High-intent audience', 'qualified employers in tier A or B', MEASURED, highLives.lives, highLives.companies, 'high_intent_lives',
      { n: highLives.lives, d: qualifiedLives.lives, rate: ratio(highLives.lives, qualifiedLives.lives), unit: 'of qualified lives' },
      { headcount_unknown: highLives.headcount_unknown, active_weeks: { min: ACTIVE_WEEKS_MIN, ...lives(active3) } }),
    stage('first_meetings', 'In first meetings', 'high-intent lives that reach a first meeting', MODEL, meetModel, null, 'lives_in_first_meetings',
      { rate: model.meet.rate, unit: 'meet', weeks: model.meet.weeks }, { actual: { lives: metLives.lives, companies: met.firsts.length, headcount_unknown: metLives.headcount_unknown } }),
    stage('sign', 'Expected to sign', 'lives at employers that sign', MODEL, signModel, null, 'lives_signed_direct',
      { rate: model.sign.rate, unit: 'of lives in first meetings sign', weeks: model.sign.weeks },
      { actual: { lives: sum(signedIn, o => o.employees), companies: signedIn.length, headcount_unknown: signedIn.filter(o => !Number(o.employees)).length }, typed_tiers: typed ? { clients: typed.clients, audience: typed.audience, tiers: typed.tiers_typed, label: typed.label } : null }),
    stage('registered', 'Registered users', 'employees who sign up in the product', MODEL, registerModel, null, 'registered_users',
      { rate: model.register.rate, unit: 'of signed lives register', weeks: model.register.weeks }, { actual: null, actual_text: NO_REGISTERED_READ }),
  ];

  const closedWeeks = Array.from({ length: AVERAGE_WEEKS }, (_, i) => addDays(current, -7 * (i + 1)));
  const weekly = closedWeeks.map(ws => weekMeasures(inputs, ws, { now }).high_intent_lives);
  const big = high.filter(v => v.employees >= BIG_STAFF), largest = [...high].sort((a, b) => b.employees - a.employees)[0] || null;
  const strategicPlan = sum(sorted, t => t.lives_signed_strategic), goal = yearEnd ? Number(yearEnd.lives_to_date) : null;
  const emailedHigh = high.filter(v => v.company);
  const target = k => (row && row[k] != null ? Number(row[k]) : null);
  const line = (id, label, value, extra = {}) => ({ key: id, label, value, ...extra });
  const f500 = measure('fortune500_reached'), linkedin = measure('linkedin_tasks');
  const everyone = gapInputs.companies, rollup = funnelRollup(everyone, gapInputs.rows.verticals);

  return {
    today, window: w, who, week_start: current, target_row: row ? { label: row.label, week_start: day(row.week_start), quarter: row.quarter } : null, tags: { measured: MEASURED, model: MODEL },
    boxes: {
      emails: {
        n: delivered.length, from: w.from, to: w.to, this_week: { n: measure('emails_delivered').value ?? null, cap: capGauge?.cap ?? emailCapacity(current, inputs.settings) },
        next_target: step ? { from: day(step.week_start), value: Number(step.emails_delivered) } : null, target_now: nowTarget,
        per_meeting: met.firsts.length ? delivered.length / met.firsts.length : null,
      },
      visiting: {
        n: visiting.length, from: w.from, to: w.to, qualified: qualifiedLives, high_intent: highLives,
        flags: { review: visiting.filter(v => v.flag === 'review').length, partner: partnerVisitors(inputs).filter(list => pageViewsInWeek(list, inW) > 0).length },
        fresh: { companies: fresh.length, a_week: fresh.length / w.weeks },
        tiers_as_of: day(inputs.qualItems.map(i => i.computed_at).filter(Boolean).sort().pop()) || null,
      },
      meet: {
        of: visiting.length, buckets: MEET_KEYS.map(k => ({ key: k, label: MEET_WORD[k], ...lives(buckets[k]) })),
        email_to_site: { emailed: site.companies_emailed, visited: site.companies_visited },
      },
      meetings: {
        n: met.firsts.length, taken_out: met.takenOut, to_date: metToDate.firsts.length, a_week: met.firsts.length / w.weeks, apollo: APOLLO_DEALS,
        last: metToDate.firsts.map(f => f.day).sort().pop() || null,
        target_now: target('first_meetings'), peak: peak ? { value: Number(peak.first_meetings), label: peak.label, week_start: day(peak.week_start) } : null,
      },
      deals: {
        n: open.length, lives: sum(open, o => o.employees), headcount_unknown: open.filter(o => !Number(o.employees)).length,
        stalled: open.filter(o => moved.has(o.id) && la(moved.get(o.id)) <= stallCut).length, undated: open.filter(o => !moved.has(o.id)).length, stall_days: STALL_DAYS,
        from_meetings: { n: metToDate.firsts.filter(f => (f.company.aliases || [f.company.key]).some(a => dealIds.has(a))).length, d: metToDate.firsts.length },
      },
      customers: {
        n: cov.detail.clients + toDate.strategic_partners.value, clients: cov.detail.clients, strategic_partners: toDate.strategic_partners.value,
        covered_lives: cov.value, direct: cov.detail.direct, strategic: cov.detail.strategic, headcount_unknown: cov.detail.headcount_unknown,
        launched: (rows.opportunities || []).filter(o => o.client_status === 'launched' && !o.archived_at).length,
        q1: q1 ? { value: Number(q1.lives_to_date), label: q1.label, week_start: day(q1.week_start) } : null,
        year: yearEnd ? { value: goal, label: yearEnd.label, week_start: day(yearEnd.week_start) } : null,
        registered: { actual_text: NO_REGISTERED_READ, plan_to_date: sorted.some(t => t.registered_users != null) ? sum(sorted.filter(t => day(t.week_start) <= current), t => t.registered_users) : null },
      },
    },
    rates: [
      { key: 'inputs', tag: MEASURED, parts: [
        { n: qualifiedLives.companies, d: visiting.length, rate: ratio(qualifiedLives.companies, visiting.length), text: 'of visiting companies qualify' },
        { n: highLives.lives, d: qualifiedLives.lives, rate: ratio(highLives.lives, qualifiedLives.lives), text: 'of qualified lives are high intent', lives: true, plan: model.high_intent.rate },
      ] },
      { key: 'meet', tag: MODEL, rate: model.meet.rate, text: 'of high-intent lives meet', actual: { n: high.filter(v => v.company && metKeys.has(v.company.key)).length, d: high.length, text: 'high-intent companies have had a first meeting' } },
      { key: 'sign', tag: MODEL, rate: model.sign.rate, text: 'of lives in first meetings sign', actual: { n: metToDate.firsts.filter(f => f.company.client).length, d: metToDate.firsts.length, text: 'companies with a first meeting have signed' } },
      { key: 'register', tag: MODEL, rate: model.register.rate, text: 'of signed lives register', actual: null, actual_text: `registered users: ${NO_REGISTERED_READ}` },
    ],
    lives: { rows: table, model_from: 'first_meetings', scale: key === 'pace' ? 'pace' : 'window' },
    cautions: {
      direct: { a_year: perYear(signModel), goal, share: ratio(perYear(signModel), goal), strategic_plan: strategicPlan || null },
      concentration: { threshold: BIG_STAFF, lives: sum(big, v => v.employees), companies: big.length, share: ratio(sum(big, v => v.employees), highLives.lives), largest: largest && largest.employees ? { name: largest.name, lives: largest.employees, share: ratio(largest.employees, highLives.lives) } : null },
      average: { weeks: AVERAGE_WEEKS, from: closedWeeks[closedWeeks.length - 1], to: addDays(current, -1), high_intent: sum(weekly, m => m.value) / AVERAGE_WEEKS, qualified: sum(weekly, m => m.detail.qualified_lives_visiting) / AVERAGE_WEEKS },
    },
    inputs: [
      line('emails_delivered', 'Emails delivered', measure('emails_delivered').value ?? null, { target: target('emails_delivered'), next_target: step ? { from: day(step.week_start), value: Number(step.emails_delivered) } : null }),
      line('new_employers_reached', 'New employers reached', measure('new_employers_reached').value ?? null, { target: target('new_employers_reached') }),
      line('fortune500_reached', 'Fortune 500 reached', f500.value ?? null, { text: f500.value == null ? NO_LIST : null, target: target('fortune500_reached'), to_date: f500.detail?.to_date ?? null, to_date_target: target('fortune500_to_date') }),
      line('linkedin_tasks', 'LinkedIn tasks', linkedin.value ?? null, { text: linkedin.value == null ? NOT_TYPED : null, target: target('linkedin_tasks') }),
      line('high_intent_emailed', 'High-intent employers emailed', emailedHigh.length, { of: high.length, lives_share: ratio(sum(emailedHigh, v => v.employees), highLives.lives), window: w.key === 'week' ? 'week' : '7w' }),
    ],
    outputs: [
      line('replies', 'Replies', measure('replies').value ?? null, { target: null }),
      line('new_qualified_lives', 'New qualified lives this week', sum(freshWeek.filter(ABC), v => v.employees), { companies: freshWeek.filter(ABC).length, target: target('qualified_lives_visiting') }),
      line('new_high_intent_lives', 'New high-intent lives this week', sum(freshWeek.filter(AB), v => v.employees), { companies: freshWeek.filter(AB).length, target: target('high_intent_lives'), pace: { weeks: CLOSED_WEEKS, a_week: sum(freshClosed.filter(AB), v => v.employees) / CLOSED_WEEKS } }),
      line('first_meetings', 'First meetings', measure('first_meetings').value ?? null, { target: target('first_meetings') }),
      line('lives_signed', 'Covered lives signed', measure('lives_signed').value ?? null, { target: target('lives_signed_total') }),
    ],
    gaps: { ...funnelGaps(gapInputs.rows, everyone), rules: ruleGaps(gapInputs.rows) }, gap_words: GAP_WORD,
    rollup: { approached: rollup.approached, audience: rollup.audience, people_emailed: rollup.people_emailed },
  };
}

async function recordOwners(supabase, businessId) {
  const lists = await Promise.all(Object.entries(OWNER_TABLE).map(([type, table]) => selectAllPages(() => supabase.from(table).select('id, owner_user_id').eq('business_id', businessId).order('id')).then(list => list.map(r => [`${type}:${r.id}`, r.owner_user_id || null]))));
  return new Map(lists.flat());
}

export async function loadFunnelInOut(supabase, businessId, { window = '7w', who = null, now = Date.now() } = {}) {
  if (!WINDOWS.includes(window)) return reply(400, { error: `window must be one of ${WINDOWS.join(', ')}` });
  const [workspace, targets, actuals, tiers, members, owners] = await Promise.all([
    weeklyReads.inputs(supabase, businessId), targetRows(supabase, businessId), actualRows(supabase, businessId), loadTiers(supabase, businessId),
    loadMembers(supabase, businessId), who ? recordOwners(supabase, businessId) : null,
  ]);
  const member = who ? members.find(m => m.userId === who) : null;
  if (who && !member) return reply(400, { error: 'who must be a member of this workspace' });
  const body = buildFunnelInOut({ inputs: who ? narrowTo(workspace, who, owners) : workspace, gapInputs: workspace, targets, actuals, tiers, window, today: laDateString(new Date(now)), now, who });
  return reply(200, { ...body, who: member ? { id: member.userId, name: member.firstName || 'A member' } : null, members: members.map(m => ({ id: m.userId, name: m.firstName || 'A member' })) });
}

export async function funnelInOutRoute(req, res) {
  try {
    const r = await loadFunnelInOut(getSupabase(), req.params.businessId, { window: req.query.window ? String(req.query.window) : '7w', who: req.query.who ? String(req.query.who) : null });
    res.status(r.status).json(r.body);
  } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); }
}
