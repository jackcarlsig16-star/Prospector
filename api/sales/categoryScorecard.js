import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase, isMonday } from './goalsShared.js';
import { weeklyReads, firstMeetings, PARTNER_SIGNED_STATUSES } from './weeklyTargets.js';
import { isSigned } from './accountFunnel.js';
import { companyJoin } from './funnelMath.js';
import { companyFold } from './touches.js';
import { classifyRecords } from './planMath.js';
import { laDateString } from './laDate.js';
import { replyAt } from './replyTime.js';
import { AUTO_REPLY_CLASSES } from './weekStripRoutes.js';
import { HEAT } from './heatScore.js';
import { normName } from './normName.js';
import { writeSettings, undoSettingsEvent } from './settingsEvents.js';
import { loadChannels } from './channels.js';
import { loadMembers } from './teamEmails/send.js';
import { CODE_VERTICALS } from '../../src/constants/verticals.js';
import { mondayOf, addDays, closedWeekStart, isClosedWeek } from '../../src/utils/weeklyTargets.js';
import {
  STAGE_MEASURES, CATEGORY_MEASURES, CATEGORY_MEASURE_WORD, CATEGORY_MEASURE_DEFINITION, UNCATEGORISED, UNCATEGORISED_WORD, WINDOWS,
  NO_VERTICAL, NO_VERTICAL_WORD, NO_VERTICALS_WORD, NO_CATEGORY_TARGET, isCategoryKey, channelTable, channelOf, channelsOf, signingChannels, inTwoLine, bandWord, weeksBetween, readCategoryTargetsCsv, diffCategoryTargets, importLine, cellColour, rowColour, exportCategoryCsv,
} from '../../src/utils/categoryScorecard.js';

// category-scorecard-v1 Stage 2, re-pointed by Stage 4b (REVISION 4) - the ONE module behind the scorecard by
// category (D1-D11). A category is a CHANNEL: a sales_channels row the owner typed. A company counts under its
// vertical's channel (channelOf: a partner channel whole, the employer channels by headcount band); one whose vertical
// has no channel, or that has no vertical, stands under the reserved key 'uncategorised'. Inside a channel the
// verticals keep a sub-total each, for the drawer. The category tables' key column is still named vertical_key; it
// holds a channel key ('ch_…') or 'uncategorised', and the vertical-keyed rows Stage 3 wrote are read by nothing.
// Every surface reads from here; nothing in a view counts.
//   categoryFacts     per company, the day it FIRST reached each stage - a company counts once per stage, ever:
//     started        first sequence email delivered (sales_sequenced_accounts.first_sequenced_at)
//     contacted      the account funnel's first_touch
//     replied        the first counted reply, Apollo or LinkedIn (weekMeasures' rule)
//     first_meeting  firstMeetings' day
//     signed         employer: client_status signed / launched, by signed_date · partner: the day it reached Live
//     lives          employees of a signed employer · a signed partner's lives_via_channel (a model): its vertical's
//                    own figure when one is typed, else its channel's
//     A company with no Prospector record is in no measure (it is counted in `gaps`).
//   sales_category_weekly_targets  by the targets file only ('imported'), or typed
//   sales_category_weekly_actuals  the Monday writer's second pass ('read'), never over 'typed'
//   sales_category_scorecard_events  one row per import, writer run, undo (and per Apollo list read: apolloLists.js)
// goals-loop-v1 M1 / M2 (rulings Dec 22 11:40): a company may sit in more than one channel (sales_company_channels).
//   the four activity stages count it in EVERY channel it belongs to (and once in a sub-channel's parent);
//   signed and lives count ONCE, under the signing's channel (signed_channel_key, else the primary channel);
//   body.total = each company once, and how many are counted in two channels - so the rows' sum and the total
//   disagree in the open. syncDerivedChannels stores the derived memberships (never over a typed row).
// 0 Apollo, 0 Claude.
const CSV_MAX = 1e6, NAMES_KEPT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const la = iso => (iso ? laDateString(new Date(iso)) : null);
const day = v => (v ? String(v).slice(0, 10) : null);
const num = v => (v == null ? null : Number(v));
const cellKey = (v, m, w) => `${v}|${m}|${w}`;
const subKey = (channel, vertical) => `${channel}/${vertical || NO_VERTICAL}`;
export const CATEGORY_PENDING_ERROR = 'Run supabase/migrations/20261223_category_scorecard_v1_stage1.sql first (the category scorecard tables are not set up)';
const pendingError = e => (/sales_category_|category_scorecard_start|apollo_label|lives_via_channel/.test(e.message || '') && /does not exist|schema cache|PGRST205|42703/.test(e.message || '') ? CATEGORY_PENDING_ERROR : e.message);

// The week's read set (weeklyTargets') plus what the categories add, in one Promise.all. base = a read set already loaded.
const noTable = e => { if (/sales_company_channels|signed_channel_key/.test(e.message || '') && /does not exist|schema cache|PGRST205|42703/.test(e.message || '')) return []; throw e; };
export async function loadCategoryInputs(supabase, businessId, base = null) {
  const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(supabase.from(table).select(cols).eq('business_id', businessId)).order(order));
  const [week, sequencedFirst, livePartners, liveMoves, settings, w1, channels, memberships, signedIn] = await Promise.all([
    base || weeklyReads.inputs(supabase, businessId),
    all('sales_sequenced_accounts', 'account_id, name, first_sequenced_at', q => q, 'account_id'),
    all('sales_goals', 'id, name, pipeline_status, signed_channel_key', q => q.eq('goal_type', 'partnership').in('pipeline_status', PARTNER_SIGNED_STATUSES)).catch(() => all('sales_goals', 'id, name, pipeline_status', q => q.eq('goal_type', 'partnership').in('pipeline_status', PARTNER_SIGNED_STATUSES))),
    all('sales_partner_events', 'id, goal_id, at, to_status', q => q.eq('event', 'status').in('to_status', PARTNER_SIGNED_STATUSES), 'at'),
    supabase.from('sales_settings').select('category_scorecard_start').eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('sales_weekly_targets').select('week_start').eq('business_id', businessId).eq('label', 'W1').order('week_start').limit(1).then(must),
    loadChannels(supabase, businessId),
    all('sales_company_channels', 'id, record_kind, record_id, channel_key, source, is_primary, removed').catch(noTable),
    all('sales_opportunities', 'id, signed_channel_key', q => q.not('signed_channel_key', 'is', null)).catch(noTable),
  ]);
  // Stage 0 ruling 9: the typed date, else the first plan week (the W1 row), else nothing.
  const typed = day(settings?.category_scorecard_start), plan = day(w1[0]?.week_start);
  return { ...week, channels, memberships, signedIn, sequencedFirst, livePartners, liveMoves, start: typed || plan || null, start_from: typed ? 'typed' : plan ? 'plan' : null };
}
const OWNER_TABLE = { employer: 'sales_opportunities', target: 'sales_targets', partner: 'sales_goals' };
// 'type:id' -> owner_user_id, for the drawer's owner dot.
async function loadRecordOwners(supabase, businessId) {
  const lists = await Promise.all(Object.entries(OWNER_TABLE).map(([type, table]) => selectAllPages(() => supabase.from(table).select('id, owner_user_id').eq('business_id', businessId).not('owner_user_id', 'is', null).order('id')).then(list => list.map(r => [`${type}:${r.id}`, r.owner_user_id]))));
  return new Map(lists.flat());
}
export const categoryReads = { inputs: loadCategoryInputs, owners: loadRecordOwners };

const memo = new WeakMap();
// -> { list: [{ key, type, id, name, kind, vertical, derived, channel (= primary), own, channels, families, signed_in, headcount, last_touch, days: { stage: LA day }, lives, lives_modelled }], gaps, byCell, bySub }
export const RECORD_KIND = { employer: 'opportunity', target: 'target', partner: 'partner' };
const TYPE_OF_KIND = { opportunity: 'employer', target: 'target', partner: 'partner' };
export function categoryFacts(inputs) {
  if (memo.has(inputs)) return memo.get(inputs);
  const { rows, companies = [], sequencedFirst = [], livePartners = [], liveMoves = [] } = inputs;
  const V = rows.verticals || CODE_VERTICALS, C = inputs.channels || channelTable([]), { canon } = companyFold(rows);
  const facts = new Map(), byAlias = new Map(), nameOf = new Map();
  const sizeOf = new Map([...(rows.opportunities || []).map(o => [`employer:${o.id}`, o.employees]), ...(rows.targets || []).map(t => [`target:${t.id}`, t.employees]), ...(rows.partners || []).map(p => [`partner:${p.id}`, p.employees])]);
  const tagged = new Map();
  for (const r of inputs.memberships || []) { const k = `${TYPE_OF_KIND[r.record_kind]}:${r.record_id}`; if (!tagged.has(k)) tagged.set(k, []); tagged.get(k).push(r); }
  const signedKey = new Map([...(inputs.signedIn || []).map(o => [`employer:${o.id}`, o.signed_channel_key]), ...livePartners.filter(p => p.signed_channel_key).map(p => [`partner:${p.id}`, p.signed_channel_key])]);
  const placed = (vertical, key, employees, aliases = [key]) => {
    const headcount = Number(employees ?? sizeOf.get(key)) > 0 ? Number(employees ?? sizeOf.get(key)) : null, derived = channelOf({ channel_key: V.byKey?.get(vertical)?.channel_key, headcount }, C);
    const m = channelsOf({ derived, rows: aliases.flatMap(a => tagged.get(a) || []) }, C);
    return { headcount, derived, channel: m.primary, own: m.own, channels: m.channels, families: m.families, signed_in: signingChannels(null, m, C) };
  };
  for (const c of companies) {
    if (!c.id) continue;
    const f = { key: c.key, type: c.type, id: c.id, name: c.name, kind: c.kind, vertical: c.vertical || null, ...placed(c.vertical, c.key, c.employees, c.aliases || [c.key]), last_touch: c.last_touch || null, days: { contacted: c.first_touch }, lives: null, lives_modelled: false };
    facts.set(c.key, f);
    for (const a of c.aliases || [c.key]) if (!a.startsWith('name:')) byAlias.set(a, f);
  }
  // A record the funnel does not hold (never approached) still signs or is sequenced: it stands on its own record's vertical.
  const classed = classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners, verticals: V });
  const find = (key, name) => {
    const hit = byAlias.get(canon(key)) || byAlias.get(key);
    if (hit) return hit;
    const k = canon(key), cl = classed.get(k);
    if (!cl) return null;
    const f = { key: k, type: k.slice(0, k.indexOf(':')), id: k.slice(k.indexOf(':') + 1), name: name || nameOf.get(k) || '', kind: cl.kind, vertical: cl.vertical || null, ...placed(cl.vertical, k, null), last_touch: null, days: {}, lives: null, lives_modelled: false };
    facts.set(k, f); byAlias.set(k, f);
    return f;
  };
  const earlier = (f, stage, d) => { if (f && d && (!f.days[stage] || d < f.days[stage])) f.days[stage] = d; };

  const recs = [...(rows.opportunities || []).filter(o => !o.archived_at).map(o => [`employer:${o.id}`, o.organization, o.apollo_account_id]), ...(rows.targets || []).map(t => [`target:${t.id}`, t.name, t.apollo_account_id]), ...(rows.partners || []).map(p => [`partner:${p.id}`, p.name, null])];
  for (const r of recs) nameOf.set(r[0], r[1] || '');
  const byAccount = new Map(recs.filter(r => r[2]).map(r => [r[2], r])), byName = new Map(recs.filter(r => normName(r[1] || '')).map(r => [normName(r[1]), r]));
  let sequencedOut = 0;
  for (const s of sequencedFirst) {
    const r = byAccount.get(s.account_id) || byName.get(normName(s.name || ''));
    if (!r) { sequencedOut += 1; continue; }
    earlier(find(r[0], r[1]), 'started', la(s.first_sequenced_at));
  }

  const { companyOf, keyOf } = companyJoin(rows);
  const deliveredBy = new Map((rows.delivered || []).map(d => [d.apollo_message_id, d]));
  for (const m of rows.messages || []) {
    if (!m.replied || AUTO_REPLY_CLASSES.includes(m.reply_class) || HEAT.excludedReplyClasses.includes(m.reply_class)) continue;
    const c = companyOf(deliveredBy.get(m.apollo_message_id) || { account_id: null, contact_id: m.contact_id });
    if (c?.id) earlier(find(keyOf(c), c.name), 'replied', la(replyAt(m)));
  }
  for (const r of rows.linkedinReplies || []) if (r.class !== 'not_interested' && r.company_key) earlier(find(r.company_key, null), 'replied', la(r.replied_at));

  for (const m of firstMeetings(inputs, null, () => true).firsts) earlier(facts.get(m.company.key), 'first_meeting', m.day);

  for (const o of rows.opportunities || []) {
    if (!isSigned(o.client_status) || !o.signed_date || o.archived_at) continue;
    const f = find(`employer:${o.id}`, o.organization);
    earlier(f, 'signed', day(o.signed_date));
    if (f && signedKey.has(`employer:${o.id}`)) f.signed_in = signingChannels(signedKey.get(`employer:${o.id}`), { primary: f.channel }, C);
    if (f && f.lives == null) f.lives = Number(o.employees) > 0 ? Number(o.employees) : null;
  }
  const liveDay = new Map();
  for (const e of liveMoves) if (!liveDay.has(e.goal_id)) liveDay.set(e.goal_id, la(e.at));
  let liveNoDate = 0;
  for (const p of livePartners) {
    const f = find(`partner:${p.id}`, p.name), d = liveDay.get(p.id);
    if (!d) { liveNoDate += 1; continue; }
    earlier(f, 'signed', d);
    if (f && signedKey.has(`partner:${p.id}`)) f.signed_in = signingChannels(signedKey.get(`partner:${p.id}`), { primary: f.channel }, C);
    if (f && f.lives == null) { f.lives = V.byKey?.get(f.vertical)?.lives_via_channel ?? C.byKey.get(f.signed_in[0])?.lives_via_channel ?? null; f.lives_modelled = true; }
  }

  const list = [...facts.values()], byCell = new Map(), bySub = new Map();
  const put = (map, k, f) => { if (!map.has(k)) map.set(k, []); map.get(k).push(f); };
  for (const f of list) for (const stage of STAGE_MEASURES) {
    if (!f.days[stage]) continue;
    const w = mondayOf(f.days[stage]);
    for (const ch of stage === 'signed' ? f.signed_in : f.channels) { put(byCell, cellKey(ch, stage, w), f); put(bySub, cellKey(subKey(ch, f.vertical), stage, w), f); }
  }
  const out = { list, byCell, bySub, gaps: { sequenced_not_in_prospector: sequencedOut, approached_with_no_record: companies.filter(c => !c.id).length, live_partner_with_no_date: liveNoDate } };
  memo.set(inputs, out);
  return out;
}

const livesOf = list => list.reduce((s, f) => s + (Number(f.lives) || 0), 0);
// A list of companies split by vertical -> { vertical_key | 'none': count, or lives }.
const byVertical = (list, lives) => { const out = {}; for (const f of list) { const k = f.vertical || NO_VERTICAL; out[k] = (out[k] || 0) + (lives ? Number(f.lives) || 0 : 1); } return out; };
// One (channel, measure, week) from the read set: { value, detail }; detail.by_vertical = the sub-total per vertical.
function liveCell(facts, channel, measure, week) {
  if (measure !== 'lives') {
    const list = facts.byCell.get(cellKey(channel, measure, week)) || [];
    return { value: list.length, detail: { companies: list.map(f => f.name).sort().slice(0, NAMES_KEPT), keys: list.map(f => f.key).sort().slice(0, NAMES_KEPT), by_vertical: byVertical(list, false) } };
  }
  const signed = facts.byCell.get(cellKey(channel, 'signed', week)) || [];
  return { value: livesOf(signed), detail: { signed: signed.length, modelled: signed.filter(f => f.lives_modelled).length, lives_unknown: signed.filter(f => f.lives == null).length, by_vertical: byVertical(signed, true) } };
}
// One vertical inside a channel, over some weeks: the sub-total the drawer prints (always read live).
function subValue(facts, channel, vertical, measure, weeks) {
  const of = (m, w) => facts.bySub.get(cellKey(subKey(channel, vertical), m, w)) || [];
  return weeks.reduce((s, w) => s + (measure === 'lives' ? livesOf(of('signed', w)) : of(measure, w).length), 0);
}
export const categoryKeys = inputs => [...(inputs.channels || channelTable([])).live.map(c => c.key), UNCATEGORISED];

// loadCategoryWeek: one week by D3 -> { channel_key: { measure: { value, detail } } } for every live channel and the
// uncategorised row, each cell's detail carrying its per-vertical sub-totals. The facts are computed once per read set.
export function loadCategoryWeek(inputs, weekStart) {
  const facts = categoryFacts(inputs);
  return Object.fromEntries(categoryKeys(inputs).map(v => [v, Object.fromEntries(CATEGORY_MEASURES.map(m => [m, liveCell(facts, v, m, weekStart)]))]));
}

// The channel readers' rows: a channel key or 'uncategorised'. ('_' is a wildcard to LIKE, so the exact test follows.)
const CATEGORY_ROWS = 'vertical_key.ilike.ch_%,vertical_key.eq.uncategorised';
const storedRows = table => (supabase, businessId) => selectAllPages(() => supabase.from(table).select('*').eq('business_id', businessId).or(CATEGORY_ROWS).order('week_start').order('vertical_key').order('measure')).then(list => list.filter(r => isCategoryKey(r.vertical_key)));
const targetRows = storedRows('sales_category_weekly_targets'), actualRows = storedRows('sales_category_weekly_actuals');
export const categoryStored = { targets: targetRows, actuals: actualRows };
const storedKey = r => cellKey(r.vertical_key, r.measure, day(r.week_start));
const logEvent = async (supabase, row) => must(await supabase.from('sales_category_scorecard_events').insert(row).select('*').single());
const latestEvent = async (supabase, businessId, kind) => must(await supabase.from('sales_category_scorecard_events').select('*').eq('business_id', businessId).eq('kind', kind).order('at', { ascending: false }).limit(1))[0] || null;

// The reader every surface shares: value(v, m, week) and target(v, m, week). A typed actual always stands; a 'read'
// one stands once its week has closed; an open week reads live.
function reader({ inputs, targets, actuals, today }) {
  const facts = categoryFacts(inputs), T = new Map(targets.map(r => [storedKey(r), r])), A = new Map(actuals.map(r => [storedKey(r), r]));
  const actual = (v, m, w) => { const r = A.get(cellKey(v, m, w)); return r && (r.source === 'typed' || isClosedWeek(w, today)) ? { value: num(r.value), from: r.source } : { value: liveCell(facts, v, m, w).value, from: 'live' }; };
  const target = (v, m, w) => { const r = T.get(cellKey(v, m, w)); return r ? num(r.target) : null; };
  const targetSource = (v, m, w) => T.get(cellKey(v, m, w))?.source || null;
  const over = (v, m, weeks) => {
    let a = 0, t = null;
    for (const w of weeks) { a += actual(v, m, w).value || 0; const x = target(v, m, w); if (x != null) t = (t || 0) + x; }
    return { actual: a, target: t };
  };
  return { facts, actual, target, targetSource, over };
}
export { reader as categoryReader };
export const CLOSED_WEEK_NOTE = 'closed week: rows are the Monday write';
const STAGE_RANK = Object.fromEntries(STAGE_MEASURES.map((m, i) => [m, i]));
const furthest = f => STAGE_MEASURES.filter(m => f.days[m]).sort((a, b) => STAGE_RANK[b] - STAGE_RANK[a])[0] || null;

// The body of GET goals/category-scorecard, pure. window: week (this week to date), ytd (since the start date) or 12m
// (the last 52 weeks). channels[]: every live channel in the owner's order, then Uncategorised (while it holds a
// company, or while no channel exists); each cell carries to_date, and its colour reads the to-date pair when there is
// one (D8). A channel's verticals[] = the verticals that point at it (every employer channel shares the direct
// family's) and any other its companies carry, each with its own six sub-totals (no target: targets are a channel's)
// and its companies. week: the Monday the page stands on (the Monday report reads the closed week). owners: 'type:id'
// -> the record's owner; a company line also carries its stored qualification tier (qualItems).
// formulaOf(channel, measure, week) = what the plan's formula gives that cell now (the ⓘ of a typed target).
// owner (goals-loop-v1 D7, Me): only the channels that member owns - no Uncategorised row and no total.
export function categoryBody({ inputs, targets = [], actuals = [], window = 'week', today, week = mondayOf(today), owners = new Map(), lastRead = null, lastWrite = null, formulaOf = () => null, owner = null }) {
  const V = inputs.rows.verticals || CODE_VERTICALS, C = inputs.channels || channelTable([]), R = reader({ inputs, targets, actuals, today });
  const start = inputs.start || null, tiers = new Map((inputs.qualItems || []).map(i => [i.key, i.tier]));
  // A stored tier is keyed by the record ('type:id') or, for a visiting company, by its normalised name.
  const tierOf = f => tiers.get(f.key) || tiers.get(normName(f.name || '')) || null;
  const toDateWeeks = start && start <= week ? weeksBetween(start, week) : null;
  const windowWeeks = window === 'week' ? [week] : window === 'ytd' ? toDateWeeks || [] : weeksBetween(addDays(week, -51 * 7), week);
  const reached = R.facts.list.filter(furthest);
  const line = f => { const s = furthest(f); return { key: f.key, type: f.type, id: f.id, name: f.name, channels: f.own, primary: f.channel, stage: s, stage_word: CATEGORY_MEASURE_WORD[s], stage_day: f.days[s], last_touch: f.last_touch, owner_user_id: owners.get(f.key) || null, tier: tierOf(f) }; };
  const byStage = (a, b) => STAGE_RANK[b.stage] - STAGE_RANK[a.stage] || String(b.last_touch || '').localeCompare(String(a.last_touch || '')) || a.name.localeCompare(b.name);
  const pointsAt = ch => V.rows.filter(v => !v.archived && v.channel_key && (v.channel_key === ch.key || (ch.kind === 'employer' && C.byKey.get(v.channel_key)?.kind === 'employer'))).map(v => v.key);
  const listed = owner ? C.live.filter(ch => ch.owner_user_id === owner) : C.live;
  // A sub-channel prints under its parent while the parent is on the page.
  const isSub = ch => !!ch.parent_key && listed.some(p => p.key === ch.parent_key);
  const row = (key, ch) => {
    const cells = Object.fromEntries(CATEGORY_MEASURES.map(m => {
      const now = R.over(key, m, windowWeeks), toDate = toDateWeeks ? R.over(key, m, toDateWeeks) : null;
      const basis = toDate && toDate.target != null ? toDate : now;
      const source = window === 'week' ? R.targetSource(key, m, week) : null;
      return [m, { actual: now.actual, target: now.target, to_date: toDate, ...cellColour(basis.actual, basis.target, inputs.settings), ...(m === 'lives' && ch?.kind === 'partner' ? { modelled: true } : {}),
        ...(source ? { source, ...(source === 'typed' ? { formula: formulaOf(key, m, week) } : {}) } : {}) }];
    }));
    const mine = reached.filter(f => f.channels.includes(key)), mapped = ch ? pointsAt(ch) : [], held = new Set(mine.map(f => f.vertical || NO_VERTICAL));
    const verticals = [...V.rows.map(v => v.key).filter(k => held.has(k) || mapped.includes(k)), ...(held.has(NO_VERTICAL) ? [NO_VERTICAL] : [])].map(vk => {
      const v = V.byKey.get(vk) || null;
      return {
        vertical_key: vk, label: v ? V.VERTICAL_WORD[vk] : NO_VERTICAL_WORD, short_code: v?.short_code || null, no_list: !!v && !(v.apollo_label_ids || []).length,
        cells: Object.fromEntries(CATEGORY_MEASURES.map(m => [m, { actual: subValue(R.facts, key, vk, m, windowWeeks), to_date: toDateWeeks ? { actual: subValue(R.facts, key, vk, m, toDateWeeks) } : null }])),
        companies: mine.filter(f => (f.vertical || NO_VERTICAL) === vk).map(line).sort(byStage),
      };
    });
    const colour = ch ? rowColour(cells) : 'grey';
    return {
      channel_key: key, label: ch ? ch.name : UNCATEGORISED_WORD, kind: ch?.kind || null, band: ch?.kind === 'employer' ? bandWord(ch) : null, default_band: !!ch?.default_band,
      lives_via_channel: ch?.lives_via_channel ?? null, lives_basis: ch?.lives_basis ?? null, cells, colour,
      // M3: a sub-channel prints under its parent. head = the fields the owner edits in place on the row (R2).
      parent_key: ch && isSub(ch) ? ch.parent_key : null,
      ...(ch ? { head: { lives_target: ch.lives_target, share: ch.share, owner_user_id: ch.owner_user_id, eoy_goal_count: ch.eoy_goal_count, eoy_goal_label: ch.eoy_goal_label, status: ch.status, stamp: ch.updated_at } } : {}),
      // One state word a row (D13.3): what the owner has to do first.
      state: !ch ? null : !mapped.length ? NO_VERTICALS_WORD : colour === 'grey' ? NO_CATEGORY_TARGET : null,
      verticals, companies: mine.length,
      ...(ch ? {} : { by_kind: Object.fromEntries(['employer', 'partner', 'other'].map(k => [k, mine.filter(f => f.kind === k).length])) }),
    };
  };
  const ordered = listed.filter(ch => !isSub(ch)).flatMap(ch => [ch, ...listed.filter(sub => isSub(sub) && sub.parent_key === ch.key)]);
  const channels = [...ordered.map(ch => row(ch.key, ch)), ...(!owner && (!C.live.length || reached.some(f => f.channel === UNCATEGORISED)) ? [row(UNCATEGORISED, null)] : [])];
  // Each company once, whatever channels hold it (read live from the facts, never from the stored channel rows).
  const once = (m, weeks) => { const stage = m === 'lives' ? 'signed' : m, set = new Set(weeks), list = R.facts.list.filter(f => f.days[stage] && set.has(mondayOf(f.days[stage]))); return m === 'lives' ? livesOf(list) : list.length; };
  const inTwo = reached.filter(f => f.families > 1).length;
  // Closeout choice 1: a closed week's channel rows are the Monday write, the total is read live - said, not hidden.
  const shownWeeks = window === 'week' ? [...windowWeeks, ...(toDateWeeks || [])] : windowWeeks;
  const total = { cells: Object.fromEntries(CATEGORY_MEASURES.map(m => [m, { actual: once(m, windowWeeks), to_date: toDateWeeks ? { actual: once(m, toDateWeeks) } : null }])), companies: reached.length, in_two: inTwo, note: inTwoLine(inTwo),
    closed_note: shownWeeks.some(w => isClosedWeek(w, today)) ? CLOSED_WEEK_NOTE : null };
  const withTarget = channels.filter(r => r.colour !== 'grey');
  const synced = [lastRead?.at, lastWrite?.at].filter(Boolean).sort().pop() || null;
  return {
    today, window, week_start: week, start, start_from: inputs.start_from || null, started: !!toDateWeeks, scope: { owner },
    last_synced: synced, list_read: lastRead ? { at: lastRead.at, line: lastRead.detail?.line || null } : null, last_write: lastWrite ? { at: lastWrite.at, week_start: day(lastWrite.week_start) } : null,
    measures: CATEGORY_MEASURES.map(m => ({ key: m, label: CATEGORY_MEASURE_WORD[m], definition: CATEGORY_MEASURE_DEFINITION[m] })),
    channels, total: owner ? null : total, summary: { green: withTarget.filter(r => r.colour === 'green').length, with_target: withTarget.length, channels: channels.length },
    gaps: R.facts.gaps, settings: { green_pct: inputs.settings.green_pct, amber_pct: inputs.settings.amber_pct },
  };
}

// GET goals/category-scorecard?window=week|ytd|12m&owner=<user id> (Viewer; another member's channels: the workspace owner).
export async function loadCategoryScorecard(supabase, businessId, { window = 'week', owner = null, now = Date.now() } = {}) {
  if (!WINDOWS.includes(window)) return reply(400, { error: `window must be one of ${WINDOWS.join(', ')}` });
  const [inputs, targets, actuals, lastRead, lastWrite, owners] = await Promise.all([
    categoryReads.inputs(supabase, businessId), targetRows(supabase, businessId), actualRows(supabase, businessId),
    latestEvent(supabase, businessId, 'read_lists'), latestEvent(supabase, businessId, 'write_actuals'), categoryReads.owners(supabase, businessId),
  ]);
  const today = laDateString(new Date(now)), week = mondayOf(today);
  const typed = window === 'week' && targets.some(r => r.source === 'typed' && day(r.week_start) === week);
  const formula = typed ? await import('./goalsEngine.js').then(m => m.formulaCells(supabase, businessId)).catch(() => null) : null;
  return reply(200, categoryBody({ inputs, targets, actuals, window, today, owners, lastRead, lastWrite, owner, formulaOf: (v, m, w) => formula?.channel.get(`${v}|${w}|${m}`) ?? null }));
}

// The Monday report's "By category" block (D10) and Home › Overview's one line, off the read set the report already
// holds: the channels that carry a target or an actual in `week` or to date, without their drawers; `now` = the open
// week's count of green channels.
export async function mondayCategories(supabase, businessId, { inputs: base, week, today }) {
  const [inputs, targets, actuals] = await Promise.all([categoryReads.inputs(supabase, businessId, base), targetRows(supabase, businessId), actualRows(supabase, businessId)]);
  const of = w => categoryBody({ inputs, targets, actuals, today, week: w });
  const b = of(week), any = c => c.actual || c.target != null || c.to_date?.actual || c.to_date?.target != null;
  return {
    week_start: week, start: b.start, measures: b.measures.map(m => ({ key: m.key, label: m.label })),
    rows: b.channels.filter(r => Object.values(r.cells).some(any)).map(r => ({ channel_key: r.channel_key, label: r.label, band: r.band, colour: r.colour, cells: r.cells, parent_key: r.parent_key })),
    closed_note: b.total.closed_note,
    summary: b.summary, now: week === mondayOf(today) ? b.summary : of(mondayOf(today)).summary,
  };
}

// The Monday writer's second pass (D9) and "Write now": one 'read' row per (channel, measure) of a CLOSED week -
// every live channel and the uncategorised row, zeros included - never over a 'typed' row. Idempotent; one event a
// run. By hand, a week that already has rows asks first (409 code confirm). inputs = the read set the first pass loaded.
export async function writeCategoryActuals(supabase, { businessId, weekStart = null, userId = null, origin = 'system', confirm = false, inputs = null, now = Date.now() }) {
  const today = laDateString(new Date(now)), week = weekStart || closedWeekStart(today);
  if (!isMonday(week)) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  if (!isClosedWeek(week, today)) return reply(400, { error: `The week of ${week} is still open; actuals are written once it has ended` });
  const existing = must(await supabase.from('sales_category_weekly_actuals').select('*').eq('business_id', businessId).eq('week_start', week)).filter(r => isCategoryKey(r.vertical_key));
  const typed = new Set(existing.filter(r => r.source === 'typed').map(r => cellKey(r.vertical_key, r.measure, week)));
  if (origin === 'manual' && existing.length && !confirm) return reply(409, { code: 'confirm', error: `Replace the week of ${week}? Typed values are kept.`, week_start: week, rows: existing.length, typed: typed.size });
  const read = await categoryReads.inputs(supabase, businessId, inputs);
  const measures = loadCategoryWeek(read, week), at = new Date(now).toISOString();
  const rows = Object.entries(measures).flatMap(([v, by]) => CATEGORY_MEASURES.filter(m => !typed.has(cellKey(v, m, week))).map(m => ({
    business_id: businessId, vertical_key: v, week_start: week, measure: m, value: by[m].value, source: 'read', read_at: at, typed_by: null, typed_at: null, detail: by[m].detail, updated_at: at,
  })));
  const pick = r => ({ vertical_key: r.vertical_key, measure: r.measure, value: num(r.value), source: r.source });
  if (rows.length) must(await supabase.from('sales_category_weekly_actuals').upsert(rows, { onConflict: 'business_id,vertical_key,week_start,measure' }).select('id'));
  const event = await logEvent(supabase, {
    business_id: businessId, kind: 'write_actuals', week_start: week, before: { rows: existing.map(pick) }, after: { rows: rows.filter(r => r.value).map(pick) },
    detail: { channels: Object.keys(measures).length, measures: CATEGORY_MEASURES.length, written: rows.length, kept_typed: typed.size }, by_user: userId, origin, at,
  });
  const memberships = await syncDerivedChannels(supabase, { businessId, inputs: read, now }).catch(e => ({ error: String(e.message || e).slice(0, 200) }));
  return reply(200, { week_start: week, written: rows.length, channels: Object.keys(measures).length, kept_typed: typed.size, memberships, event: { id: event.id, at: event.at } });
}

// M1: the derived memberships, stored - one row per record under the channel its vertical and headcount give, marked
// primary unless a typed row holds the primary. A typed row is never written over; a derived row the reading no
// longer gives is removed. Idempotent; called by the Monday pass and "Write now" off the read set they hold.
const CHUNK = 500;
export async function syncDerivedChannels(supabase, { businessId, inputs, now = Date.now() }) {
  const facts = categoryFacts(inputs), at = new Date(now).toISOString(), rowKey = r => `${r.record_kind}:${r.record_id}:${r.channel_key}`;
  const stored = inputs.memberships || [], typed = new Set(stored.filter(r => r.source === 'typed').map(rowKey)), derived = new Map(stored.filter(r => r.source === 'derived').map(r => [rowKey(r), r]));
  const want = new Map();
  for (const f of facts.list) {
    if (!f.id || !RECORD_KIND[f.type] || f.derived === UNCATEGORISED) continue;
    const row = { record_kind: RECORD_KIND[f.type], record_id: f.id, channel_key: f.derived, is_primary: f.channel === f.derived };
    if (!typed.has(rowKey(row))) want.set(rowKey(row), row);
  }
  const gone = [...derived].filter(([k]) => !want.has(k)).map(([, r]) => r.id), write = [...want].filter(([k, r]) => !derived.has(k) || !!derived.get(k).is_primary !== r.is_primary).map(([, r]) => r);
  // A record's old derived row goes before its new one arrives: one live primary a record, by a unique index.
  for (let i = 0; i < gone.length; i += CHUNK) must(await supabase.from('sales_company_channels').delete().eq('business_id', businessId).eq('source', 'derived').in('id', gone.slice(i, i + CHUNK)).select('id'));
  for (let i = 0; i < write.length; i += CHUNK) must(await supabase.from('sales_company_channels').upsert(write.slice(i, i + CHUNK).map(r => ({ business_id: businessId, ...r, source: 'derived', removed: false, updated_at: at })), { onConflict: 'business_id,record_kind,record_id,channel_key' }).select('id'));
  return { written: write.length, removed: gone.length, kept_typed: typed.size };
}

// The targets file against what is stored (D5): nothing is written here. A category is a live channel's name.
async function planOf(supabase, businessId, body) {
  const { csv } = body;
  if (typeof csv !== 'string' || !csv.trim()) return { refusal: reply(400, { error: 'Send the file as csv' }) };
  if (csv.length > CSV_MAX) return { refusal: reply(400, { error: 'The file is over 1 MB' }) };
  const table = await loadChannels(supabase, businessId), read = readCategoryTargetsCsv(csv, table.live);
  if (read.error) return { refusal: reply(400, { error: read.error, column: read.column || null }) };
  const stored = await targetRows(supabase, businessId), diff = diffCategoryTargets(read.rows, stored);
  const lives = read.lives.map(l => ({ ...l, was: table.byKey.get(l.channel_key)?.lives_via_channel ?? null })).filter(l => l.was !== l.lives_via_channel);
  const counts = { file_rows: read.file_rows, rows: read.rows.length, new: diff.new.length, changed: diff.changed.length, unchanged: diff.unchanged.length, kept_typed: diff.kept_typed.length, unmapped: read.unmapped.length, lives: lives.length };
  return { table, stored, diff, lives, counts, answer: { counts, line: importLine(counts), writes: counts.new + counts.changed, unmapped: read.unmapped, lives, from_month: read.rows.filter(r => r.detail?.split === 'month').length } };
}

// POST goals/category-scorecard/import/targets/plan { csv, filename } (Owner): the confirm card. Nothing written.
export async function planTargetsImport(supabase, { businessId, body = {} }) {
  const p = await planOf(supabase, businessId, body);
  return p.refusal || reply(200, { ...p.answer, applied: false });
}

// POST goals/category-scorecard/import/targets/act { csv, filename, expect } (Owner): the new and changed rows as
// 'imported', lives_via_channel on the channels the file names it for, and ONE event. expect = the writes the confirm
// card showed; a different count now refuses the whole write.
export async function actTargetsImport(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const p = await planOf(supabase, businessId, body);
  if (p.refusal) return p.refusal;
  if (body.expect != null && Number(body.expect) !== p.answer.writes) return reply(409, { error: 'The targets on file changed since you looked - read the file again', ...p.answer });
  const write = [...p.diff.new, ...p.diff.changed];
  if (!write.length && !p.lives.length) return reply(200, { ...p.answer, applied: false, nothing: 'The file matches what is stored; nothing was written' });
  const at = new Date(now).toISOString(), changedKeys = new Set(p.diff.changed.map(r => cellKey(r.vertical_key, r.measure, r.week_start)));
  const before = p.stored.filter(r => changedKeys.has(storedKey(r))).map(r => ({ vertical_key: r.vertical_key, week_start: day(r.week_start), measure: r.measure, target: num(r.target), source: r.source, detail: r.detail ?? null }));
  const file = body.filename ? String(body.filename).slice(0, 200) : null;
  if (write.length) must(await supabase.from('sales_category_weekly_targets').upsert(write.map(r => ({ business_id: businessId, ...r, source: 'imported', detail: { ...(r.detail || {}), file }, typed_by: null, typed_at: null, updated_by: userId, updated_at: at })), { onConflict: 'business_id,vertical_key,week_start,measure' }).select('id'));
  for (const l of p.lives) must(await supabase.from('sales_channels').update({ lives_via_channel: l.lives_via_channel, updated_at: at }).eq('business_id', businessId).eq('key', l.channel_key).select('id'));
  const keys = list => list.map(r => ({ vertical_key: r.vertical_key, week_start: r.week_start, measure: r.measure }));
  const event = await logEvent(supabase, {
    business_id: businessId, kind: 'import_targets', before: { targets: before, lives: p.lives.map(l => ({ channel_key: l.channel_key, lives_via_channel: l.was })) },
    after: { new: keys(p.diff.new), changed: keys(p.diff.changed), lives: p.lives.map(l => ({ channel_key: l.channel_key, lives_via_channel: l.lives_via_channel })) },
    detail: { file, ...p.counts, unmapped_names: p.answer.unmapped }, by_user: userId, origin: 'manual', at,
  });
  return reply(200, { ...p.answer, applied: true, written: write.length, event: { id: event.id, at: event.at } });
}

// POST goals/category-scorecard/events/:id/undo (Owner): the latest targets import only. Its new rows go, its changed
// rows get their earlier values back, each channel's lives figure returns - a row or a figure changed since is left alone.
export async function undoTargetsImport(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(eventId || '')) return reply(400, { error: 'send the event id' });
  const latest = await latestEvent(supabase, businessId, 'import_targets');
  if (!latest || latest.id !== eventId) return reply(409, { error: 'Only the latest import can be undone' });
  if (latest.undone_at) return reply(409, { error: 'That import is already undone' });
  const at = new Date(now).toISOString(), after = latest.after || {}, before = latest.before || {};
  let removed = 0, restored = 0, lives = 0;
  for (const r of after.new || []) removed += must(await supabase.from('sales_category_weekly_targets').delete().eq('business_id', businessId).eq('vertical_key', r.vertical_key).eq('week_start', r.week_start).eq('measure', r.measure).eq('source', 'imported').select('id')).length;
  for (const r of before.targets || []) restored += must(await supabase.from('sales_category_weekly_targets').update({ target: r.target, detail: r.detail, updated_by: userId, updated_at: at }).eq('business_id', businessId).eq('vertical_key', r.vertical_key).eq('week_start', r.week_start).eq('measure', r.measure).eq('source', 'imported').select('id')).length;
  // An import from before the channels (its lives are keyed by vertical) has no channel figure to put back.
  for (const l of (before.lives || []).filter(x => x.channel_key)) {
    const wrote = (after.lives || []).find(x => x.channel_key === l.channel_key);
    const q = supabase.from('sales_channels').update({ lives_via_channel: l.lives_via_channel, updated_at: at }).eq('business_id', businessId).eq('key', l.channel_key);
    lives += must(await (wrote ? q.eq('lives_via_channel', wrote.lives_via_channel) : q).select('id')).length;
  }
  must(await supabase.from('sales_category_scorecard_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', latest.id).select('id'));
  const event = await logEvent(supabase, { business_id: businessId, kind: 'undo', undo_of: latest.id, detail: { rows_removed: removed, rows_restored: restored, lives_restored: lives, rows_left: (after.new || []).length - removed }, by_user: userId, origin: 'manual', at });
  return reply(200, { undone: latest.id, removed, restored, event: { id: event.id, at: event.at } });
}

// GET goals/category-scorecard/export?window=ytd|12m (Viewer): category = the channel's name. Per channel, a line per
// week x measure that carries a target or an actual with vertical "all" (the channel's own figures, targets and
// to-date included), then the same per vertical inside it (its sub-total; a vertical has no target). Under them, the
// Year view's rows under their own header (goalViews.js: one line a measure, one a channel). Channels in the
// owner's order, then the verticals' own order, then week, then measure. ytd_* run from the start date. No event.
export async function exportCategoryScorecard(supabase, businessId, { window = 'ytd', now = Date.now() } = {}) {
  if (!['ytd', '12m'].includes(window)) return reply(400, { error: 'window must be ytd or 12m' });
  const [inputs, targets, actuals] = await Promise.all([categoryReads.inputs(supabase, businessId), targetRows(supabase, businessId), actualRows(supabase, businessId)]);
  const today = laDateString(new Date(now)), week = mondayOf(today), start = inputs.start || null;
  const V = inputs.rows.verticals || CODE_VERTICALS, C = inputs.channels || channelTable([]), R = reader({ inputs, targets, actuals, today });
  const weeks = window === 'ytd' ? (start && start <= week ? weeksBetween(start, week) : []) : weeksBetween(addDays(week, -51 * 7), week);
  const subs = [null, ...V.rows.map(v => v.key), NO_VERTICAL], lines = [];
  categoryKeys(inputs).forEach((key, ci) => {
    const ch = C.byKey.get(key) || null;
    subs.forEach((vk, vi) => CATEGORY_MEASURES.forEach((m, mi) => {
      const run = { a: 0, t: null };
      for (const w of weeks) {
        const a = vk == null ? R.actual(key, m, w).value : subValue(R.facts, key, vk, m, [w]), t = vk == null ? R.target(key, m, w) : null, counted = !!start && w >= start;
        if (counted) { run.a += a || 0; if (t != null) run.t = (run.t || 0) + t; }
        if (!a && t == null) continue;
        lines.push({ order: [ci, vi, w, mi], category: ch ? ch.name : UNCATEGORISED_WORD, vertical: vk == null ? 'all' : vk === NO_VERTICAL ? NO_VERTICAL_WORD : V.VERTICAL_WORD[vk], week_start: w, measure: m, target: t, actual: a, ytd_target: counted ? run.t : null, ytd_actual: counted ? run.a : null, lives_via_channel: vk == null ? ch?.lives_via_channel ?? null : null, basis: vk == null ? ch?.lives_basis ?? null : null });
      }
    }));
  });
  lines.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2].localeCompare(b.order[2]) || a.order[3] - b.order[3]);
  return reply(200, { csv: exportCategoryCsv(lines), lines: lines.length });
}

// PUT goals/category-scorecard/start { value: Monday | null } (Owner): the date the to-date columns count from.
const START_KEYS = ['category_scorecard_start'];
export async function saveStart(supabase, { businessId, userId, body = {} }) {
  const value = body.value ?? null;
  if (Object.keys(body).some(k => k !== 'value') || !(value === null || isMonday(value))) return reply(400, { error: 'Send value as a Monday (YYYY-MM-DD), or null for the first plan week' });
  const { events } = await writeSettings(supabase, { businessId, userId, set: { category_scorecard_start: value } });
  return reply(200, { saved: { category_scorecard_start: value }, event_id: events[0]?.id || null });
}

// GET goals/category-scorecard/start (Viewer): the typed date, the first plan week it falls back to, its last change.
export async function loadStart(supabase, businessId) {
  const [settings, w1, events, members] = await Promise.all([
    supabase.from('sales_settings').select('category_scorecard_start').eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('sales_weekly_targets').select('week_start').eq('business_id', businessId).eq('label', 'W1').order('week_start').limit(1).then(must),
    supabase.from('sales_settings_events').select('id, kind, actor_user_id, at').eq('business_id', businessId).eq('key', 'category_scorecard_start').order('at', { ascending: false }).limit(1).then(must),
    loadMembers(supabase, businessId),
  ]);
  const last = events[0] || null;
  return reply(200, { value: day(settings?.category_scorecard_start), plan_week: day(w1[0]?.week_start), last: last ? { at: last.at, by: members.find(m => m.userId === last.actor_user_id)?.firstName || 'a member', undo: last.kind === 'undo' } : null });
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = (fn, refusal) => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: refusal }));
const IMPORT_REFUSAL = 'The workspace owner imports the category targets';

export const categoryScorecardRoute = guard(async req => {
  const asked = (await import('./goalViews.js')).ownerAsked(req);
  return asked.refusal || loadCategoryScorecard(getSupabase(), req.params.businessId, { window: req.query.window ? String(req.query.window) : 'week', owner: asked.owner });
});
export const categoryWriteNowRoute = guard(req => writeCategoryActuals(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, weekStart: req.body?.week || null, confirm: req.body?.confirm === true, origin: 'manual' }));
export const planTargetsImportRoute = guard(ownerOnly(req => planTargetsImport(getSupabase(), who(req)), IMPORT_REFUSAL));
export const actTargetsImportRoute = guard(ownerOnly(req => actTargetsImport(getSupabase(), who(req)), IMPORT_REFUSAL));
export const undoCategoryEventRoute = guard(ownerOnly(req => undoTargetsImport(getSupabase(), { ...who(req), eventId: req.params.id }), IMPORT_REFUSAL));
export const startRoute = guard(req => loadStart(getSupabase(), req.params.businessId));
export const saveStartRoute = guard(ownerOnly(req => saveStart(getSupabase(), who(req)), 'The workspace owner sets the start date'));
export const undoStartRoute = guard(ownerOnly(req => undoSettingsEvent(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, eventId: req.params.id, keys: START_KEYS }), 'The workspace owner sets the start date'));
export async function exportCategoryRoute(req, res) {
  try {
    const r = await exportCategoryScorecard(getSupabase(), req.params.businessId, { window: req.query.window ? String(req.query.window) : 'ytd' });
    if (r.status !== 200) return send(res, r);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="category_scorecard_${laDateString()}.csv"`);
    res.send(`${r.body.csv}\n${await (await import('./goalViews.js')).yearExportCsv(getSupabase(), req.params.businessId)}`);
  } catch (e) { res.status(500).json({ error: pendingError(e) }); }
}
