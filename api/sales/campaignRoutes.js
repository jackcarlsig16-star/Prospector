import { getSupabase, laMonday, weekIsFinal, FINAL_ERROR } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { writeSettings } from './settingsEvents.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { laDateString } from './laDate.js';
import { hasPii } from './scrubText.js';
import { loadMembers } from './teamEmails/send.js';
import { accountFunnel } from './accountFunnel.js';
import { loadAccountFunnelRows } from './accountFunnelRoutes.js';
import { buildSequenceSteps } from './sequenceSteps.js';
import { classifyRecords } from './planMath.js';
import { loadPlan } from './planRoutes.js';
import { applyTodo } from './todoWrite.js';
import { ownerPerson } from './companyFields.js';
import { CODE_VERTICALS, PLAY_WORD } from '../../src/constants/verticals.js';
import { loadVerticals } from './verticals.js';
import { loadInitials } from './owners.js';
import { deriveCampaign, sendFacts, statusOf, campaignMetrics, verticalFacts, recommendations, briefText,
  campaignWords, servesLine, verdictOf, verdictLine, bucketScores, deliveryOf, deliveryWords, familyGroups, familyFields, HELD_WORD, DEFAULT_THRESHOLDS, THRESHOLD_COLUMN, THRESHOLD_RANGE, THRESHOLD_UNIT, THRESHOLD_DECIMAL, BONUS_COLUMN, BONUS_RANGE, EVIDENCE, STATUSES, DRAFT, VERDICT_WORD, CAMPAIGN_KINDS, PARTIAL_NOTE } from './campaignMath.js';
import { CAMPAIGN_ENGINES as ENGINES, CAMPAIGN_ENGINE_WORD as ENGINE_WORD } from '../../src/constants/buckets.js';
import { syncEngines } from './engineWrite.js';
import { runFills } from './verticalFill.js';
import { creditOf, creditFor, livesFor, outlookRows, creditWords, metricRow, METRIC, DEFAULT_ATTRIBUTION_DAYS, ATTRIBUTION_RANGE } from './campaignMetrics.js';
// Rulings 1440 #7: the word and its definition, printed wherever the credited counts are.
export const OPPORTUNITY_WORDS = 'opportunity = Proposal/pilot · Verbal · Contract, dated by the latest stage move';

// campaign-tracking-v1 Stage 1 (K1-K6) - the campaign routes, all under /api/sales/:businessId/goals/campaigns
// (salesGate: a Viewer reads, a Member writes):
//   GET   campaigns                       the list, each with its numbers (campaignMath) · the thresholds
//   POST  campaigns/sync                  file the sequences seen in the data (the Apollo sync calls the same function)
//   GET   campaigns/meta                  how many are filed · the thresholds as typed, their defaults and ranges
//   GET   campaigns/recommendations       the ranked rules, each with its reason and its brief
//   GET   campaigns/plan?year=            per company-wide goal line: the campaigns moving it, the suggestions serving it
//   GET   campaigns/company?type=&id=     the campaigns one company was in, with its first and last email of each
//   POST  campaigns/recommendations/plan  "Plan it": a to-do on the plan line, through applyTodo
//   PUT   campaigns/settings              the thresholds and the attribution window (Owner; empty = the shipped default)
//   POST  campaigns/events/:id/undo       take a typed change back
//   GET   campaigns/:id                   one campaign: numbers, weekly sends, steps, accounts, shape, its events
//   PUT   campaigns/:id                   the typed fields (vertical, kind, owner, angle, goal, status, note)
//   POST  campaigns/:id/archive|restore   archive, never delete
// A campaign row is CREATED only by syncCampaigns, from a sequence with a stored send from a mailbox this workspace
// owns (the Apollo org is shared), named from the sequences snapshot the sync already stores - 0 Apollo calls here.
// A typed vertical, kind, owner or status is never overwritten by a sync; null gives the field back to the derivation.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ANGLE_MAX = 140, NOTE_MAX = 300, UNNAMED = 'Unnamed sequence';
export const CAMPAIGNS_PENDING_ERROR = 'Run supabase/migrations/20261208_campaign_tracking_v1_stage1.sql and 20261209_campaign_tracking_v1_stage2b.sql first (the campaign tables and thresholds are not set up)';
const missing = e => ['42703', '42P01', 'PGRST204', 'PGRST205'].includes(e?.code) || /sales_campaign|campaign_(live|min|quiet|audience|verdict|bonus)|visitor_(window|untouched)_days|bucket_code/.test(String(e?.message || ''));
// Tests swap these: the funnel's row set and the plan's lines.
export const campaignReads = { rows: loadAccountFunnelRows, plan: (...a) => loadPlan(...a) };

// The thresholds as the rules read them (a typed one, else the shipped default; `set` = the typed ones only) and the
// five R6 bonuses as typed (null = not typed - there is no default).
export async function loadThresholds(supabase, businessId) {
  const none = Object.fromEntries(EVIDENCE.map(k => [k, null]));
  const r = await supabase.from('sales_settings').select([...Object.values(THRESHOLD_COLUMN), ...Object.values(BONUS_COLUMN)].join(', ')).eq('business_id', businessId).maybeSingle();
  if (r.error && missing(r.error)) return { ...DEFAULT_THRESHOLDS, set: {}, bonuses: none, pending: true };
  const row = must(r) || {}, set = {};
  for (const [key, col] of Object.entries(THRESHOLD_COLUMN)) if (row[col] != null) set[key] = Number(row[col]);
  return { ...DEFAULT_THRESHOLDS, ...set, set, bonuses: Object.fromEntries(EVIDENCE.map(k => [k, row[BONUS_COLUMN[k]] == null ? null : Number(row[BONUS_COLUMN[k]])])), ...(await loadAttribution(supabase, businessId, set)) };
}
// A-2: the attribution window, in days. Its column arrives with its own migration, so it is read on its own: until
// that has run the window is the plan's 30 days and the other thresholds read as typed.
export const ATTRIBUTION_COLUMN = 'campaign_attribution_days';
export const ATTRIBUTION_PENDING_ERROR = 'Run supabase/migrations/20261209_campaign_tracking_v1_stage2b2_attribution.sql first (the attribution window is not set up); the window reads as 30 days until then';
async function loadAttribution(supabase, businessId, set) {
  const r = await supabase.from('sales_settings').select(ATTRIBUTION_COLUMN).eq('business_id', businessId).maybeSingle();
  if (r.error) { if (missing(r.error) || /campaign_attribution_days/.test(String(r.error.message))) return { attribution_days: DEFAULT_ATTRIBUTION_DAYS, attribution_pending: true }; throw new Error(r.error.message); }
  const typed = r.data?.[ATTRIBUTION_COLUMN];
  if (typed != null) set.attribution_days = Number(typed);
  return { attribution_days: typed == null ? DEFAULT_ATTRIBUTION_DAYS : Number(typed) };
}

// Everything a campaign read needs, loaded once: the funnel's rows, the daily counts, the newest sequences snapshot.
// mark (the sync's memory log): the row set is read alone first, so 'rows' and 'daily' each stand for their own read.
async function loadData(supabase, businessId, { now = Date.now(), mark = null } = {}) {
  const reading = campaignReads.rows(supabase, businessId);
  if (mark) { await reading; mark('rows'); }
  const [rows, daily, snap, thresholds, initials] = await Promise.all([
    reading,
    selectAllPages(() => supabase.from('sales_email_daily_counts').select('day, mailbox, sequence_id, step, delivered, hard_bounced, spam_blocked, opened, replied').eq('business_id', businessId).order('day').order('mailbox').order('sequence_id').order('step')),
    supabase.from('sales_raw_snapshots').select('payload').eq('business_id', businessId).eq('entity', 'sequences').order('captured_at', { ascending: false }).limit(1).maybeSingle().then(must),
    loadThresholds(supabase, businessId), loadInitials(supabase, businessId),
  ]);
  mark?.('daily');
  const owners = new Map((rows.mailboxes || []).map(m => [String(m.mailbox_email || '').toLowerCase(), m.user_id]));
  const dailyBy = new Map();
  for (const r of daily) { if (!r.sequence_id) continue; if (!dailyBy.has(r.sequence_id)) dailyBy.set(r.sequence_id, []); dailyBy.get(r.sequence_id).push(r); }
  return { rows, daily, dailyBy, owners, thresholds, initials, verticals: rows.verticals || CODE_VERTICALS, credit: creditOf(rows, { windowDays: thresholds.attribution_days }), today: laDateString(new Date(now)), apollo: new Map((Array.isArray(snap?.payload) ? snap.payload : []).map(s => [String(s.id), s])),
    steps: buildSequenceSteps(daily, { owned: new Set(owners.keys()) }).sequences };
}
const sequenceIds = d => [...new Set([...d.dailyBy.keys(), ...(d.rows.delivered || []).map(x => x.sequence_id), ...(d.rows.messages || []).map(x => x.sequence_id)].filter(Boolean))].sort();
const factsOf = (d, sequence) => sendFacts({ daily: d.dailyBy.get(sequence) || [], delivered: (d.rows.delivered || []).filter(x => x.sequence_id === sequence), messages: (d.rows.messages || []).filter(x => x.sequence_id === sequence), owners: d.owners });
// What the data says a sequence is today - the fields a sync writes. A sequence the snapshot lists that holds no send
// at all is a DRAFT (K5): filed by its code or its name, no dates, no owner, no numbers.
function derivedOf(d, sequence) {
  const facts = factsOf(d, sequence), apollo = d.apollo.get(sequence) || null;
  const draft = !facts.started_on;
  const m = draft ? null : campaignMetrics({ rows: d.rows, sequence, steps: d.steps[sequence] || null, daily: d.dailyBy.get(sequence) || [], today: d.today });
  const derived = deriveCampaign({ name: apollo?.name || '', companies: m ? m.companies : [], verticals: d.verticals, initials: d.initials });
  const status = draft ? DRAFT : statusOf({ last_sent_on: facts.last_sent_on, apollo, today: d.today, liveDays: d.thresholds.live_days });
  return { facts, apollo, derived, draft, fields: { vertical: derived.vertical, vertical_via: derived.vertical_via, kind: derived.kind, bucket_code: derived.bucket_code, engine: derived.engine, play: derived.play, code_owner: derived.code_owner, owner_user_id: derived.code_owner_user_id || facts.owner_user_id, started_on: facts.started_on, last_sent_on: facts.last_sent_on, status,
    verdict: verdictOf({ draft, people: m?.metrics.people || 0, replies: m?.metrics.replies.n || 0 }, d.thresholds) } };
}
const logEvent = async (supabase, { businessId, campaignId, kind, before = {}, after = {}, note = null, userId = null, now, undoOf = null }) => must(await supabase.from('sales_campaign_events')
  .insert({ business_id: businessId, campaign_id: campaignId, kind, before, after, note, by_user: userId, at: new Date(now).toISOString(), ...(undoOf ? { undo_of: undoOf } : {}) }).select('id, kind, at').single());
const allCampaigns = (supabase, businessId) => selectAllPages(() => supabase.from('sales_campaigns').select('*').eq('business_id', businessId).order('created_at').order('id'));
// archived_at has two writers: a member (Archive this campaign) and the sync (the sequence is archived in Apollo). The
// last archive / restore event of a row says which: the sync's carries after.source = 'apollo'. Only those rows sit in
// the "Archived in Apollo" fold, and only those does the sync un-archive when the sequence comes back.
export const APOLLO = 'apollo';
async function apolloArchived(supabase, businessId, rows) {
  if (!rows.some(c => c.archived_at)) return new Set();
  const events = await selectAllPages(() => supabase.from('sales_campaign_events').select('id, campaign_id, kind, after, at').eq('business_id', businessId).in('kind', ['archive', 'restore']).order('at').order('id'));
  return new Set([...new Map(events.map(e => [e.campaign_id, e]))].filter(([, e]) => e.kind === 'archive' && e.after?.source === APOLLO).map(([id]) => id));
}

// GET campaigns/meta (Viewer+): the count the Campaigns tab shows by, and what Settings › Funnel model edits. No funnel
// rows are read.
export async function campaignMeta(supabase, businessId) {
  const [rows, thresholds] = await Promise.all([selectAllPages(() => supabase.from('sales_campaigns').select('id').eq('business_id', businessId).is('archived_at', null).order('id')), loadThresholds(supabase, businessId)]);
  return reply(200, { filed: rows.length, thresholds, defaults: { ...DEFAULT_THRESHOLDS, attribution_days: DEFAULT_ATTRIBUTION_DAYS }, ranges: { ...THRESHOLD_RANGE, attribution_days: ATTRIBUTION_RANGE }, units: { ...THRESHOLD_UNIT, attribution_days: 'days before the meeting, the opportunity or the signing' }, bonus_range: BONUS_RANGE });
}

// K1. Files every sequence with a stored send from a workspace mailbox; refreshes what a member has not typed.
// memory: the sync run's memoryLog - the step marks campaigns_rows · _daily · _metrics · _write on it (every sequence
// is derived before the first write, so the math and the writes each have their own mark).
export const CAMPAIGN_MARKS = ['rows', 'daily', 'metrics', 'write'].map(k => `campaigns_${k}`);
export async function syncCampaigns(supabase, { businessId, userId = null, now = Date.now(), memory = null }) {
  const mark = memory ? step => memory.mark(`campaigns_${step}`) : null;
  const d = await loadData(supabase, businessId, { now, mark }), at = new Date(now).toISOString();
  const have = new Map((await allCampaigns(supabase, businessId)).map(c => [c.sequence_id, c]));
  const out = { created: [], updated: [], unchanged: 0, not_ours: 0, drafts: 0, archived: [], restored: [] };
  const byApollo = await apolloArchived(supabase, businessId, [...have.values()]);
  // D2: the snapshot says a sequence is archived only when the archived read answered, and lists it unarchived only
  // when the first read did - a sequence in neither (a failed read) is left as it is. The status is not touched.
  const shelve = async (row, apollo) => {
    const to = apollo?.archived && !row.archived_at ? at : apollo && !apollo.archived && row.archived_at && byApollo.has(row.id) ? null : undefined;
    if (to === undefined) return;
    const was = row.archived_at ?? null;
    must(await supabase.from('sales_campaigns').update({ archived_at: to, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
    await logEvent(supabase, { businessId, campaignId: row.id, kind: to ? 'archive' : 'restore', before: { archived_at: was }, after: { archived_at: to, source: APOLLO }, userId, now });
    (to ? out.archived : out.restored).push({ id: row.id, name: row.name });
  };
  // Every sequence with a stored send, then every sequence the snapshot lists with none (K5: a draft).
  const sent = sequenceIds(d), seen = new Set(sent);
  const read = [...sent, ...[...d.apollo.keys()].filter(id => !seen.has(id)).sort()].map(sequence => ({ sequence, ...derivedOf(d, sequence) }));
  mark?.('metrics');
  for (const { sequence, facts, apollo, derived, draft, fields } of read) {
    if (!draft && !facts.own) { out.not_ours += 1; continue; }
    if (draft) out.drafts += 1;
    const row = have.get(sequence);
    if (!row) {
      const made = must(await supabase.from('sales_campaigns').insert({ business_id: businessId, sequence_id: sequence, name: String(apollo?.name || UNNAMED).trim().slice(0, 300) || UNNAMED, ...fields, vertical_typed: false, kind_typed: false, owner_typed: false, status_typed: false, created_at: at, updated_at: at }).select('*').single());
      await logEvent(supabase, { businessId, campaignId: made.id, kind: 'create', after: { ...fields, name: made.name, companies: derived.counts.companies, vertical_why: derived.vertical_why }, userId, now });
      out.created.push({ id: made.id, name: made.name, vertical: made.vertical, vertical_via: made.vertical_via, vertical_why: derived.vertical_why, no_code_why: derived.no_code_why, bucket_code: made.bucket_code, engine: made.engine, verdict: made.verdict, kind: made.kind, status: made.status, started_on: made.started_on, last_sent_on: made.last_sent_on, companies: derived.counts.companies });
      await shelve(made, apollo);
      continue;
    }
    const next = { started_on: fields.started_on, last_sent_on: fields.last_sent_on, bucket_code: fields.bucket_code, engine: fields.engine, play: fields.play, code_owner: fields.code_owner, verdict: fields.verdict, ...(apollo?.name ? { name: String(apollo.name).trim().slice(0, 300) } : {}),
      ...(row.vertical_typed ? {} : { vertical: fields.vertical, vertical_via: fields.vertical_via }), ...(row.kind_typed ? {} : { kind: fields.kind }), ...(row.owner_typed ? {} : { owner_user_id: fields.owner_user_id }), ...(row.status_typed || apollo?.archived || row.archived_at ? {} : { status: fields.status }) };
    const changed = Object.keys(next).filter(k => (next[k] ?? null) !== (row[k] ?? null));
    await shelve(row, apollo);
    if (!changed.length) { out.unchanged += 1; continue; }
    const set = Object.fromEntries(changed.map(k => [k, next[k] ?? null])), before = Object.fromEntries(changed.map(k => [k, row[k] ?? null]));
    must(await supabase.from('sales_campaigns').update({ ...set, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
    await logEvent(supabase, { businessId, campaignId: row.id, kind: 'sync', before, after: set, userId, now });
    out.updated.push({ id: row.id, name: next.name || row.name, changed, vertical: next.vertical ?? row.vertical, vertical_via: next.vertical_via ?? row.vertical_via, vertical_why: derived.vertical_why, no_code_why: derived.no_code_why });
  }
  // A-1: the same rows say each record's engine; the sync stores it (a typed one is never touched).
  out.engines = await syncEngines(supabase, { businessId, rows: d.rows });
  // Rulings 1440 #1: a vertical filed from a campaign's name gives way to a stronger source, with its own event.
  out.refilled = (await runFills(supabase, { businessId, apply: true, refillOnly: true, rows: d.rows, now })).wrote.refilled;
  forgetCampaigns(businessId);
  mark?.('write');
  return out;
}

const filing = (c, d) => ({ id: c.id, sequence_id: c.sequence_id, name: c.name, vertical: c.vertical, vertical_word: c.vertical ? d.verticals.VERTICAL_WORD[c.vertical] || c.vertical : null, vertical_via: c.vertical_via, vertical_typed: c.vertical_typed, kind: c.kind, kind_typed: c.kind_typed,
  bucket_code: c.bucket_code || null, ...familyFields(c), play: c.play || null, play_word: c.play ? PLAY_WORD[c.play] : null, code_owner: c.code_owner || null, code_owner_known: c.code_owner ? !!d.initials[c.code_owner] : null,
  engine: c.engine || null, engine_word: c.engine ? ENGINE_WORD[c.engine] : null });
const view = (c, d, names, goals) => {
  const read = campaignMetrics({ rows: d.rows, sequence: c.sequence_id, steps: d.steps[c.sequence_id] || null, daily: d.dailyBy.get(c.sequence_id) || [], today: d.today }), { shape, weekly, this_week, companies } = read;
  // A-2: a meeting, an opportunity or a signing counts for ONE campaign - the last delivered touch inside the window -
  // so these three are the credited counts; what the campaign merely touched stays beside them.
  const credited = creditFor(d.credit, c.sequence_id), base = read.metrics.accounts;
  const metrics = { ...read.metrics, meetings: { n: credited.meetings, of: base }, opportunities: { n: credited.opportunities, of: base }, clients: { n: credited.signed, of: base }, touched: { meetings: read.metrics.meetings.n, clients: read.metrics.clients.n }, attribution_days: d.credit.window_days };
  const delivery = deliveryOf(d.dailyBy.get(c.sequence_id) || []);
  // A status nobody typed is read again from the last send, so a campaign that went quiet since the last sync says so.
  const status = c.status_typed || c.archived_at ? c.status : statusOf({ last_sent_on: c.last_sent_on, apollo: d.apollo.get(c.sequence_id) || null, today: d.today, liveDays: d.thresholds.live_days });
  // The verdict is read again too (the stored one is what the last sync saw).
  const verdict = verdictOf({ people: metrics.people, replies: metrics.replies.n }, d.thresholds);
  return { row: { ...filing(c, d), owner: c.owner_user_id ? { id: c.owner_user_id, name: names.get(c.owner_user_id) || 'A former member' } : null, owner_typed: c.owner_typed, angle: c.angle, started_on: c.started_on, last_sent_on: c.last_sent_on, status, status_typed: c.status_typed,
    verdict, verdict_word: VERDICT_WORD[verdict], verdict_basis: metrics.partial ? HELD_WORD : null, verdict_line: verdictLine(verdict, { people: metrics.people, replies: metrics.replies.n, partial: metrics.partial }),
    delivery: { ...delivery, words: deliveryWords(delivery) }, dictionary: metricRow({ metrics, credited, lives: livesFor(d.credit, c.sequence_id), delivery }),
    goal_id: c.goal_id, goal: c.goal_id && goals.has(c.goal_id) ? { id: c.goal_id, name: goals.get(c.goal_id) } : null, note: c.note, archived_at: c.archived_at, updated_at: c.updated_at, partial: metrics.partial, metrics, words: campaignWords(metrics), this_week, shape }, weekly, companies };
};
// A draft as it is listed: its filing and Apollo's own flags - no number, no rate, no place in a median (K5).
const draftView = (c, d) => { const a = d.apollo.get(c.sequence_id) || null; return { ...filing(c, d), status: DRAFT, verdict: DRAFT, verdict_word: VERDICT_WORD.draft, verdict_line: verdictLine(DRAFT), steps: a?.num_steps ?? null, built_on: a?.created_at ? String(a.created_at).slice(0, 10) : null, active_in_apollo: !!a?.active, goal_id: c.goal_id, archived_at: c.archived_at, updated_at: c.updated_at }; };
async function board(supabase, businessId, { now = Date.now(), archived = false } = {}) {
  const [d, rows, members, goalRows] = await Promise.all([loadData(supabase, businessId, { now }), allCampaigns(supabase, businessId), loadMembers(supabase, businessId),
    selectAllPages(() => supabase.from('sales_plan_goals').select('id, name').eq('business_id', businessId).order('id'))]);
  const names = new Map(members.map(m => [m.userId, m.firstName || 'A member'])), goals = new Map(goalRows.map(g => [g.id, g.name]));
  // One order everywhere a campaign is listed: the newest send first, then the name.
  const live = rows.filter(c => archived || !c.archived_at);
  return { d, names, goals, rows, drafts: live.filter(c => c.status === DRAFT).map(c => draftView(c, d)).sort((x, y) => x.name.localeCompare(y.name)), views: live.filter(c => c.status !== DRAFT).map(c => view(c, d, names, goals)).sort((x, y) => String(y.row.last_sent_on || '').localeCompare(String(x.row.last_sent_on || '')) || x.row.name.localeCompare(y.row.name)) };
}

// The company window asks on every open: one board per workspace per CAMPAIGN_MEMO_MS in this server process (the
// account funnel's own pattern), dropped by every campaign write and every sync.
export const CAMPAIGN_MEMO_MS = 10 * 60e3;
const memo = new Map();
export const forgetCampaigns = businessId => (businessId ? memo.delete(businessId) : memo.clear());
function recentBoard(supabase, businessId, { now = Date.now() } = {}) {
  const hit = memo.get(businessId);
  if (hit && now - hit.at < CAMPAIGN_MEMO_MS) return hit.board;
  const made = board(supabase, businessId, { now, archived: true });
  memo.set(businessId, { at: now, board: made });
  made.catch(() => memo.delete(businessId));
  return made;
}

// GET campaigns (Viewer+).
export async function listCampaigns(supabase, businessId, { now = Date.now(), archived = false } = {}) {
  const b = await board(supabase, businessId, { now, archived });
  // D3: the rows the sync archived because Apollo did - named under their own fold, in no count and no rate.
  const byApollo = await apolloArchived(supabase, businessId, b.rows);
  const shelved = b.rows.filter(c => c.archived_at && byApollo.has(c.id)).map(c => ({ id: c.id, name: c.name, status: c.status, last_sent_on: c.last_sent_on, archived_on: c.archived_at.slice(0, 10) })).sort((x, y) => x.name.localeCompare(y.name));
  const mine = b.d.daily.filter(r => b.d.owners.has(String(r.mailbox || '').toLowerCase())), total = deliveryOf(mine);
  const byMember = [...new Set(mine.map(r => b.d.owners.get(String(r.mailbox).toLowerCase())))].map(u => { const one = deliveryOf(mine.filter(r => b.d.owners.get(String(r.mailbox).toLowerCase()) === u)); return { owner: { id: u, name: b.names.get(u) || 'A former member' }, ...one, words: deliveryWords(one) }; }).sort((x, y) => y.delivered - x.delivered || x.owner.name.localeCompare(y.owner.name));
  return reply(200, { today: b.d.today, campaigns: b.views.map(v => v.row), drafts: b.drafts, archived_in_apollo: shelved,
    // A-2: Outlook mail is no campaign - these rows are computed on every read and never stored.
    outlook_rows: outlookRows(b.d.credit, b.names), families: familyGroups(b.views.map(v => v.row), b.drafts), metric_words: METRIC, play_words: PLAY_WORD,
    credit: { window_days: b.d.credit.window_days, totals: b.d.credit.totals, by_engine: b.d.credit.by_engine, undated: b.d.credit.undated, words: creditWords(b.d.credit) },
    delivery: { ...total, words: deliveryWords(total), by_member: byMember },
    thresholds: b.d.thresholds, statuses: STATUSES, kinds: CAMPAIGN_KINDS, vertical_words: b.d.verticals.VERTICAL_WORD, verdict_words: VERDICT_WORD, engine_words: ENGINE_WORD, partial_note: PARTIAL_NOTE });
}

const ACCOUNT = c => ({ key: c.key, type: c.type, id: c.id, name: c.name, kind: c.kind, vertical: c.vertical, vertical_tier: c.vertical_tier, employees_note: c.employees_note, constituency: c.constituency, first_touch: c.first_touch, last_touch: c.last_touch, people_emailed: c.people_emailed, employees: c.employees,
  visited: c.visited_after_touch, returned: c.returned, people_identified: c.people_identified, replied: c.replied, meeting: c.meeting, client: c.client });
const findCampaign = async (supabase, businessId, id) => (UUID.test(String(id || '')) ? must(await supabase.from('sales_campaigns').select('*').eq('business_id', businessId).eq('id', id).maybeSingle()) : null);
// GET campaigns/:id (Viewer+).
export async function getCampaign(supabase, businessId, { id, now = Date.now() } = {}) {
  const c = await findCampaign(supabase, businessId, id);
  if (!c) return reply(404, { error: 'That campaign is gone - reload' });
  const b = await board(supabase, businessId, { now, archived: true });
  const v = b.views.find(x => x.row.id === c.id), draft = b.drafts.find(x => x.id === c.id);
  const events = await selectAllPages(() => supabase.from('sales_campaign_events').select('id, kind, before, after, note, by_user, at, undone_at').eq('business_id', businessId).eq('campaign_id', c.id).order('at', { ascending: false }).order('id'));
  const inApollo = !!c.archived_at && (await apolloArchived(supabase, businessId, [c])).has(c.id);
  const said = events.map(({ by_user, ...e }) => ({ ...e, by: by_user ? b.names.get(by_user) || 'A former member' : 'The sync' }));
  if (draft) return reply(200, { campaign: { ...draft, archived_in_apollo: inApollo }, draft: true, weekly: [], accounts: [], partial_note: null, steps: [], senders: [], unmapped_mailboxes: 0, events: said });
  const steps = b.d.steps[c.sequence_id] || null, facts = factsOf(b.d, c.sequence_id);
  return reply(200, { campaign: { ...v.row, archived_in_apollo: inApollo }, credit_words: `${b.d.credit.window_days}-day window · ${OPPORTUNITY_WORDS}`, weekly: v.weekly, accounts: v.companies.map(ACCOUNT), partial_note: v.row.partial ? PARTIAL_NOTE : null,
    steps: steps ? steps.steps.map(({ step, messages, delivered, opened, replied, open_rate, reply_rate, bounce_rate }) => ({ step, messages, delivered, opened, replied, open_rate, reply_rate, bounce_rate })) : [],
    // Who sent it: the members the mailbox map names, never a mailbox.
    senders: facts.sender_user_ids.map(u => b.names.get(u) || 'A former member'), unmapped_mailboxes: facts.unmapped_mailboxes,
    events: said });
}

// ── Writes ──────────────────────────────────────────────────────────────────
const text = (v, max, what) => {
  if (v == null || v === '') return { value: null };
  if (typeof v !== 'string') return { error: `${what} must be text` };
  const t = v.trim().replace(/\s+/g, ' ');
  if (t.length > max) return { error: `${what} must be at most ${max} characters` };
  if (hasPii(t)) return { error: `${what} can't hold an email address or phone number` };
  return { value: t || null };
};
const EVENT_KIND = { vertical: 'vertical', kind: 'kind', owner_user_id: 'owner', angle: 'angle', goal_id: 'goal', status: 'status', note: 'note' };
// The columns one typed field moves together (its value, its typed flag, the vertical's via).
const GROUP = { vertical: ['vertical', 'vertical_via', 'vertical_typed'], kind: ['kind', 'kind_typed'], owner_user_id: ['owner_user_id', 'owner_typed'], status: ['status', 'status_typed'], angle: ['angle'], goal_id: ['goal_id'], note: ['note'] };

// PUT campaigns/:id { vertical?, kind?, owner_user_id?, status?, angle?, goal_id?, note?, expect_updated_at? } (Member).
// vertical / kind / owner_user_id / status: a value is typed and wins over every later sync; null hands the field back
// to the derivation and reads it again now. One event per field that changed.
export async function updateCampaign(supabase, { businessId, userId, id, body = {}, now = Date.now() }) {
  const allowed = [...Object.keys(EVENT_KIND), 'expect_updated_at'];
  const unknown = Object.keys(body).find(k => !allowed.includes(k));
  if (unknown) return reply(400, { error: `unknown field: ${unknown}` });
  const c = await findCampaign(supabase, businessId, id);
  if (!c || c.archived_at) return reply(404, { error: 'That campaign is gone - reload' });
  if (body.expect_updated_at && body.expect_updated_at !== c.updated_at) return reply(409, { error: 'This campaign changed since you opened it - reload', campaign: c });
  const sets = {};
  let back = null;
  const derived = async () => { back = back || derivedOf(await loadData(supabase, businessId, { now }), c.sequence_id).fields; return back; };
  if ('vertical' in body) {
    const { VERTICALS } = await loadVerticals(supabase, businessId);
    if (body.vertical != null && !VERTICALS.includes(body.vertical)) return reply(400, { error: `vertical must be one of ${VERTICALS.join(', ')}, or empty` });
    sets.vertical = body.vertical ? { vertical: body.vertical, vertical_via: 'typed', vertical_typed: true } : { vertical: (await derived()).vertical, vertical_via: (await derived()).vertical_via, vertical_typed: false };
  }
  if ('kind' in body) {
    if (body.kind != null && !CAMPAIGN_KINDS.includes(body.kind)) return reply(400, { error: `kind must be one of ${CAMPAIGN_KINDS.join(', ')}, or empty` });
    sets.kind = body.kind ? { kind: body.kind, kind_typed: true } : { kind: (await derived()).kind, kind_typed: false };
  }
  if ('status' in body) {
    if (body.status != null && !STATUSES.includes(body.status)) return reply(400, { error: `status must be one of ${STATUSES.join(', ')}, or empty` });
    sets.status = body.status ? { status: body.status, status_typed: true } : { status: (await derived()).status, status_typed: false };
  }
  if ('owner_user_id' in body) {
    if (body.owner_user_id && !(await ownerPerson(supabase, businessId, body.owner_user_id))) return reply(400, { error: 'owner_user_id must be a Member of this workspace' });
    sets.owner_user_id = body.owner_user_id ? { owner_user_id: body.owner_user_id, owner_typed: true } : { owner_user_id: (await derived()).owner_user_id, owner_typed: false };
  }
  for (const [key, max] of [['angle', ANGLE_MAX], ['note', NOTE_MAX]]) if (key in body) { const t = text(body[key], max, key); if (t.error) return reply(400, { error: t.error }); sets[key] = { [key]: t.value }; }
  if ('goal_id' in body) {
    if (body.goal_id != null) {
      const g = UUID.test(String(body.goal_id)) ? must(await supabase.from('sales_plan_goals').select('id, measure_kind, archived_at').eq('business_id', businessId).eq('id', body.goal_id).maybeSingle()) : null;
      if (!g || g.archived_at || !g.measure_kind) return reply(400, { error: 'goal_id must be a live goal line of this workspace' });
    }
    sets.goal_id = { goal_id: body.goal_id || null };
  }
  const moved = Object.entries(sets).filter(([, set]) => Object.keys(set).some(k => (set[k] ?? null) !== (c[k] ?? null)));
  if (!moved.length) return reply(200, { campaign: c, unchanged: true, events: [] });
  const was = new Map(moved.map(([key, set]) => [key, Object.fromEntries(Object.keys(set).map(k => [k, c[k] ?? null]))]));
  const row = must(await supabase.from('sales_campaigns').update({ ...Object.assign({}, ...moved.map(([, set]) => set)), updated_at: new Date(now).toISOString() }).eq('business_id', businessId).eq('id', c.id).select('*').single());
  forgetCampaigns(businessId);
  const events = [];
  for (const [key, set] of moved) events.push(await logEvent(supabase, { businessId, campaignId: c.id, kind: EVENT_KIND[key], before: was.get(key), after: set, userId, now }));
  return reply(200, { campaign: row, events });
}

// POST campaigns/events/:id/undo (Member): puts back what one typed change replaced - refused when the field has
// moved since (the value on the row is no longer the one that change wrote).
export async function undoCampaignEvent(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_campaign_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev) return reply(404, { error: 'event not found' });
  const field = Object.keys(EVENT_KIND).find(k => EVENT_KIND[k] === ev.kind);
  if (!field) return reply(409, { error: 'Only a typed change is taken back here' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  const c = await findCampaign(supabase, businessId, ev.campaign_id);
  if (!c) return reply(404, { error: 'That campaign is gone - reload' });
  if (GROUP[field].some(k => k in ev.after && (ev.after[k] ?? null) !== (c[k] ?? null))) return reply(409, { error: 'This changed again since - nothing was undone', campaign: c });
  const at = new Date(now).toISOString();
  const row = must(await supabase.from('sales_campaigns').update({ ...ev.before, updated_at: at }).eq('business_id', businessId).eq('id', c.id).select('*').single());
  forgetCampaigns(businessId);
  must(await supabase.from('sales_campaign_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  return reply(200, { campaign: row, undone: ev.id, event: await logEvent(supabase, { businessId, campaignId: c.id, kind: 'undo', before: ev.after, after: ev.before, userId, now, undoOf: ev.id }) });
}

// POST campaigns/:id/archive | restore (Member).
export async function archiveCampaign(supabase, { businessId, userId, id, restore = false, now = Date.now() }) {
  const c = await findCampaign(supabase, businessId, id);
  if (!c) return reply(404, { error: 'That campaign is gone - reload' });
  if (restore ? !c.archived_at : !!c.archived_at) return reply(409, { error: restore ? 'That campaign is not archived' : 'That campaign is already archived' });
  const at = new Date(now).toISOString(), before = { archived_at: c.archived_at };
  const row = must(await supabase.from('sales_campaigns').update({ archived_at: restore ? null : at, updated_at: at }).eq('business_id', businessId).eq('id', c.id).select('*').single());
  forgetCampaigns(businessId);
  return reply(200, { campaign: row, event: await logEvent(supabase, { businessId, campaignId: c.id, kind: restore ? 'restore' : 'archive', before, after: { archived_at: row.archived_at }, userId, now }) });
}

// K5. The rules over today's rows: the campaigns, the seven verticals as the records and the Funnel know them, and the
// plan's company lines of this year and next.
// The plan's two years do not wait on the board: both are asked for at once, wherever the suggestions are read.
const planYears = (supabase, businessId, now) => { const year = Number(laDateString(new Date(now)).slice(0, 4)); return Promise.all([year, year + 1].map(y => campaignReads.plan(supabase, businessId, { year: y, now }))); };
export const loadRecommendations = async (supabase, businessId, { now = Date.now() } = {}) => { const [b, plans] = await Promise.all([board(supabase, businessId, { now }), planYears(supabase, businessId, now)]); return recommendationsOf(b, plans); };
function recommendationsOf(b, plans) {
  const { rows } = b.d;
  const sizes = new Map([...rows.opportunities.map(r => [`employer:${r.id}`, r.employees]), ...rows.targets.map(r => [`target:${r.id}`, r.employees]), ...rows.partners.map(r => [`partner:${r.id}`, r.reach_employees ?? r.employees])]);
  const V = b.d.verticals, verticals = verticalFacts({ records: classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners, verticals: V }), sizes, companies: accountFunnel(rows), verticals: V });
  const lines = plans.flatMap(p => (p.status === 200 ? p.body.goals.filter(g => g.level === 'company' && g.measure) : []));
  const campaigns = b.views.map(v => v.row);
  const list = recommendations({ campaigns, drafts: b.drafts, verticals, lines, thresholds: b.d.thresholds, today: b.d.today, words: V.VERTICAL_WORD });
  // K6: the bucket scores stand beside the ranked rules, never inside the five - silent until the five bonuses are typed.
  const buckets = bucketScores({ lines, campaigns, drafts: b.drafts, bonuses: b.d.thresholds.bonuses, words: V.VERTICAL_WORD });
  return { today: b.d.today, thresholds: b.d.thresholds, verticals, campaigns, drafts: b.drafts, lines, buckets, recommendations: list.map(r => ({ ...r, brief: briefText(r, { verticals, campaigns }) })) };
}
// owners-and-verticals V3 - what the hub and Settings › Owners' hygiene read of the campaigns: the board the company
// window already keeps (recentBoard - one per workspace per CAMPAIGN_MEMO_MS), never a second load. Archived campaigns
// are left out, as the list leaves them out. companies = each campaign's own account rows (key, name, vertical).
export async function hubCampaigns(supabase, businessId, { now = Date.now() } = {}) {
  const [all, plans] = await Promise.all([recentBoard(supabase, businessId, { now }), planYears(supabase, businessId, now)]);
  const b = { ...all, views: all.views.filter(v => !v.row.archived_at), drafts: all.drafts.filter(d => !d.archived_at) };
  const recs = recommendationsOf(b, plans);
  return { today: b.d.today, rows: b.d.rows, verticals: b.d.verticals, initials: b.d.initials, names: b.names, campaigns: b.views.map(v => v.row), drafts: b.drafts,
    companies: new Map(b.views.map(v => [v.row.id, v.companies.map(c => ({ key: c.key, name: c.name, vertical: c.vertical }))])),
    outlook_rows: outlookRows(b.d.credit, b.names), recommendations: recs.recommendations, lines: recs.lines, facts: recs.verticals };
}
export const recommendationsReply = async (supabase, businessId, o) => { const r = await loadRecommendations(supabase, businessId, o); return reply(200, { today: r.today, thresholds: r.thresholds, verticals: r.verticals, recommendations: r.recommendations, buckets: r.buckets }); };

// K4b GET campaigns/plan?year= (Viewer+): under each company-wide goal line of the year, the campaigns moving it
// (servesLine: linked to it, or live and matching by rule; a campaign linked to one of its vertical lines stands here
// too, named with that line) and the suggestions that would serve it or a line under it.
export async function planCampaigns(supabase, businessId, { year = null, engine = null, now = Date.now() } = {}) {
  if (engine != null && !ENGINES.includes(engine)) return reply(400, { error: `engine must be one of ${ENGINES.join(', ')}` });
  const r = await loadRecommendations(supabase, businessId, { now });
  const y = Number(year) || Number(r.today.slice(0, 4)), lines = r.lines.filter(l => l.year === y), by_goal = {};
  const row = (c, via, line) => ({ id: c.id, name: c.name, status: c.status, vertical_word: c.vertical_word, engine: c.engine, engine_word: c.engine_word, via, line: line ? { id: line.id, name: line.vertical_word || line.name } : null, delivered: c.metrics.delivered, replies: c.words.replies, meetings: c.words.meetings, partial: c.partial });
  for (const top of lines.filter(l => !l.parent_id)) {
    const under = lines.filter(l => l.parent_id === top.id);
    by_goal[top.id] = {
      campaigns: r.campaigns.filter(c => !engine || c.engine === engine).flatMap(c => { const via = servesLine(c, top), child = via ? null : under.find(l => l.id === c.goal_id); return via ? [row(c, via, null)] : child ? [row(c, 'linked', child)] : []; }),
      recommendations: r.recommendations.filter(x => x.serves && (x.serves.id === top.id || under.some(l => l.id === x.serves.id))),
    };
  }
  return reply(200, { year: y, today: r.today, engine, engine_words: ENGINE_WORD, by_goal });
}

// K4d GET campaigns/company?type=&id= (Viewer+): the campaigns one company was in - the account funnel's own company
// row of each sequence, so "in it" is the Funnel's join and the dates are its first and last email of that sequence.
export async function companyCampaigns(supabase, businessId, { type, id, now = Date.now() } = {}) {
  if (!['employer', 'target', 'partner'].includes(type) || !UUID.test(String(id || ''))) return reply(400, { error: 'type must be employer, target or partner, with its id' });
  const b = await recentBoard(supabase, businessId, { now }), key = `${type}:${id}`;
  const campaigns = b.views.flatMap(v => { const c = v.companies.find(x => x.key === key || (x.aliases || []).includes(key)); return c ? [{ id: v.row.id, name: v.row.name, status: v.row.status, archived: !!v.row.archived_at, first_email_on: c.first_touch, last_email_on: c.last_touch, people_emailed: c.people_emailed }] : []; });
  return reply(200, { campaigns: campaigns.sort((x, y) => y.first_email_on.localeCompare(x.first_email_on) || x.name.localeCompare(y.name)) });
}

// K7 - the weekly funnel email's row group: the live campaigns with this week's delivered (the daily counts) and
// replies (the email funnel's window over the week). null on a failure, so the email never waits on it.
export async function campaignsThisWeek(supabase, businessId, { engine = null, now = Date.now() } = {}) {
  try {
    const b = await board(supabase, businessId, { now });
    const rows = b.views.map(v => v.row).filter(c => c.status === 'live' && (!engine || c.engine === engine)).map(c => ({ name: c.name, vertical_word: c.vertical_word, engine: c.engine, engine_word: c.engine_word, delivered: c.this_week.delivered, replies: c.this_week.replies }))
      .sort((x, y) => y.delivered - x.delivered || x.name.localeCompare(y.name));
    // K8: this week's bounces and spam blocks over the workspace's own mailboxes, with the delivered they stand on.
    const week = laMonday(b.d.today), delivery = deliveryOf(b.d.daily.filter(r => r.day >= week && b.d.owners.has(String(r.mailbox || '').toLowerCase())));
    const by_engine = [...new Set(rows.map(r => r.engine || 'none'))].sort().map(e => ({ engine: e, word: e === 'none' ? 'No engine' : ENGINE_WORD[e], live: rows.filter(r => (r.engine || 'none') === e).length, delivered: rows.filter(r => (r.engine || 'none') === e).reduce((s, r) => s + r.delivered, 0) }));
    return { week_start: week, engine, live: rows.length, delivered: rows.reduce((s, r) => s + r.delivered, 0), replies: rows.reduce((s, r) => s + r.replies, 0), rows, by_engine, delivery: { ...delivery, words: deliveryWords(delivery) } };
  } catch (e) { console.error('[campaigns] this week:', e.message); return null; }
}

// K7 - what the monthly snapshot keeps: every campaign as the list reads it that day (name, vertical, the K3 counts).
export async function campaignSnapshot(supabase, businessId, { now = Date.now() } = {}) {
  try {
    const b = await board(supabase, businessId, { now, archived: true });
    return b.views.map(({ row: c }) => ({ id: c.id, name: c.name, vertical: c.vertical, vertical_word: c.vertical_word, kind: c.kind, status: c.status, archived: !!c.archived_at, partial: c.partial, started_on: c.started_on, last_sent_on: c.last_sent_on,
      accounts: c.metrics.accounts, people: c.metrics.people, delivered: c.metrics.delivered, human_opens: c.metrics.human_opens.n, human_clicks: c.metrics.human_clicks.n, replies: c.metrics.replies.n, visited: c.metrics.visited.n, returned: c.metrics.returned.n,
      meetings: c.metrics.meetings.n, clients: c.metrics.clients.n, employees: c.metrics.audience.sum, partner_reach: c.metrics.partner_reach.sum }));
  } catch (e) { console.error('[campaigns] snapshot:', e.message); return null; }
}

// K6 POST campaigns/recommendations/plan { rule, vertical?, campaign_id? } (Member): "Plan it" - ONE to-do on the plan
// line the recommendation serves, through applyTodo. The words are the server's own row, read again; nothing typed by
// the screen is stored, and nothing is created in Apollo.
export async function planRecommendation(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const { recommendations: list, today } = await loadRecommendations(supabase, businessId, { now });
  const rec = list.find(r => r.rule === body.rule && (r.vertical || null) === (body.vertical || null) && (r.numbers?.campaign_id || null) === (body.campaign_id || null));
  if (!rec) return reply(409, { error: 'That suggestion is no longer on the list - reload' });
  if (rec.too_few || rec.no_signal) return reply(400, { error: 'There is nothing to plan in this row yet' });
  const week = laMonday(today);
  if (await weekIsFinal(supabase, businessId, week)) return reply(409, { error: FINAL_ERROR });
  const r = await applyTodo(supabase, { businessId, actor: userId, origin: 'plan', now: new Date(now), create: { week_start: week, kind: 'todo', status: 'open', text: `Plan a campaign: ${rec.suggestion}${rec.draft ? ` - the draft “${rec.draft.name}” is built` : ''}`.slice(0, 300), due_date: today,
    ...(rec.serves ? { link_type: 'plan_goal', link_id: rec.serves.id } : {}), owner_user_id: userId, created_by: userId, sort_order: 0, contacts: [] } });
  return reply(201, { todo: { id: r.todo.id, text: r.todo.text, link_type: r.todo.link_type || null, link_id: r.todo.link_id || null }, event_id: r.event?.id || null, serves: rec.serves });
}

// PUT campaigns/settings { live_days?, min_people?, ..., verdict_*?, visitor_*?, bonus_proven? ... bonus_not_working? }
// (Owner; null = the shipped default - or, for a bonus, "not typed": a bonus has no default).
const BONUS_KEY = Object.fromEntries(EVIDENCE.map(k => [`bonus_${k}`, BONUS_COLUMN[k]]));
export async function saveThresholds(supabase, { businessId, userId = null, body = {} }) {
  const keys = Object.keys(body), column = k => THRESHOLD_COLUMN[k] || BONUS_KEY[k] || (k === 'attribution_days' ? ATTRIBUTION_COLUMN : null);
  if (!keys.length || keys.some(k => !column(k))) return reply(400, { error: `send ${[...Object.keys(THRESHOLD_COLUMN), 'attribution_days', ...Object.keys(BONUS_KEY)].join(', ')}` });
  for (const k of keys) {
    const v = body[k], [lo, hi] = k === 'attribution_days' ? ATTRIBUTION_RANGE : THRESHOLD_RANGE[k] || BONUS_RANGE, whole = !THRESHOLD_DECIMAL.includes(k);
    if (!(v === null || (typeof v === 'number' && Number.isFinite(v) && (!whole || Number.isInteger(v)) && v >= lo && v <= hi))) return reply(400, { error: `${k} is a ${whole ? 'whole ' : ''}number from ${lo} to ${hi}, or empty` });
  }
  const now = await loadThresholds(supabase, businessId);
  if (now.pending) return reply(503, { error: CAMPAIGNS_PENDING_ERROR, migration_pending: true });
  if (now.attribution_pending && 'attribution_days' in body) return reply(503, { error: ATTRIBUTION_PENDING_ERROR, migration_pending: true });
  await writeSettings(supabase, { businessId, userId, set: Object.fromEntries(keys.map(k => [column(k), body[k]])) });
  forgetCampaigns(businessId);
  return reply(200, { thresholds: await loadThresholds(supabase, businessId) });
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: missing(e) ? CAMPAIGNS_PENDING_ERROR : e.message }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
export const listCampaignsRoute = guard(req => listCampaigns(getSupabase(), req.params.businessId, { archived: req.query.archived === '1' }));
export const getCampaignRoute = guard(req => getCampaign(getSupabase(), req.params.businessId, { id: req.params.id }));
export const syncCampaignsRoute = guard(async req => reply(200, await syncCampaigns(getSupabase(), who(req))));
export const updateCampaignRoute = guard(req => updateCampaign(getSupabase(), { ...who(req), id: req.params.id }));
export const undoCampaignEventRoute = guard(req => undoCampaignEvent(getSupabase(), { ...who(req), eventId: req.params.id }));
export const archiveCampaignRoute = guard(req => archiveCampaign(getSupabase(), { ...who(req), id: req.params.id }));
export const restoreCampaignRoute = guard(req => archiveCampaign(getSupabase(), { ...who(req), id: req.params.id, restore: true }));
export const campaignMetaRoute = guard(req => campaignMeta(getSupabase(), req.params.businessId));
export const planCampaignsRoute = guard(req => planCampaigns(getSupabase(), req.params.businessId, { year: req.query.year, engine: req.query.engine ? String(req.query.engine) : null }));
export const companyCampaignsRoute = guard(req => companyCampaigns(getSupabase(), req.params.businessId, { type: req.query.type, id: req.query.id }));
export const recommendationsRoute = guard(req => recommendationsReply(getSupabase(), req.params.businessId));
export const planRecommendationRoute = guard(req => planRecommendation(getSupabase(), who(req)));
export const saveThresholdsRoute = guard(req => (hasRole(req, req.params.businessId, 'owner') ? saveThresholds(getSupabase(), who(req)) : reply(403, { error: 'Only the workspace owner sets the campaign thresholds' })));
