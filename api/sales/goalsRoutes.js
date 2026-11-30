import { randomUUID } from 'crypto';
import { kickResearch } from './partnerResearch.js';
import { relinkParked } from './visitorPeopleMove.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import {
  getSupabase, validate, fail, findRow, weekIsFinal, FINAL_ERROR, OWN_DELETE_WINDOW_MS,
  isMonday, isFirstOfMonth, addDays, SCORECARD_METRICS, KPI_METRICS, HERO_METRICS, LINK_TARGETS, priorityStamp,
} from './goalsShared.js';
import { PARTNER_METRICS } from './partnerMetrics.js';
import { hasRole } from '../lib/requireAuth.js';
import { PIPELINE_STATUS_IDS, TIERS, isStalePartner } from '../../src/constants/partnerPipeline.js';
import { laDateString } from './laDate.js';
import { readType } from './readType.js';
import { renamed } from './restampVisits.js';
import { peopleCounts } from './partnerPeople.js';
import { CHANNEL_IDS } from '../../src/constants/salesChannels.js';
import { validateSource, sourceColumns, logSource } from './leadSource.js';
import { applyTodo, applyTodos, createTodos, deleteTodo, isTodo, TodoError } from './todoWrite.js';

// sales-goals-v1 - Goals & Weekly Plan API (REV3 Stage 2, extended in REV4
// Stage 4). Weekly report, scorecard, KPI and companies live in
// goalsReportRoutes.js.

const GOAL_TYPES = ['company', 'partnership'];
const LAND_STATUSES = ['not_started', 'in_progress', 'landed', 'paused', 'lost'];
const MONTH_STATUSES = ['not_started', 'in_progress', 'done', 'dropped'];
const WEEK_STATUSES = ['open', 'done', 'dropped'];
// 'waiting' (call-notes-targets-v1 REV5) = something a counterpart owes us:
// waiting_on names them, owner_user_id stays null, and it is never one of our
// to-dos - every to-do read filters kind 'todo'.
const WEEK_KINDS = ['commitment', 'todo', 'waiting'];
const WAITING_ON_MAX = 120;
// task-drawer-v1 - what a to-do serves. link_id: a commitment's, partner's,
// target's or employer's id, a metric key, or a
// company's Apollo account_id (Goals > Companies).
// company-plan-v1 Q6: 'plan_goal' = a to-do that counts toward a line of the plan (link_id = the line's id).
export const LINK_TYPES = ['commitment', 'metric', 'partner', 'company', 'target', 'employer', 'todo', 'plan_goal'];
// An old tab's payload may still say 'opportunity' (readType counts each one).
export const aliasLink = body => (body && typeof body.link_type === 'string' ? { ...body, link_type: readType(body.link_type) } : body);
export const LINKABLE_METRICS = [...SCORECARD_METRICS, ...KPI_METRICS, ...PARTNER_METRICS, ...HERO_METRICS];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LAND_FIELDS = {
  goal_type: { kind: 'enum', values: GOAL_TYPES }, name: { kind: 'required' },
  status: { kind: 'enum', values: LAND_STATUSES }, owner_user_id: { kind: 'member' },
  target_date: { kind: 'date' }, priority: { kind: 'priority' }, est_covered_lives: { kind: 'int' },
  notes: { kind: 'text' },
  linked_opportunity_id: { kind: 'ref', table: 'sales_opportunities' },
  meeting_status: { kind: 'text' }, champion: { kind: 'text' }, angle: { kind: 'text' }, motto: { kind: 'text' },
  watch_outs: { kind: 'text' }, first_email: { kind: 'text' }, first_email_note: { kind: 'text' }, sources: { kind: 'text' },
  // sales-partners-pipeline-v1. pipeline_status, hot, snoozed_until and the
  // touch stamps change only through partner signals (partnerSignals.js), so
  // every change has a history row.
  category: { kind: 'text' }, tier: { kind: 'nullableEnum', values: TIERS }, partner_role: { kind: 'text' },
  known_contacts: { kind: 'text' }, target_titles: { kind: 'text' }, sequence_to_use: { kind: 'text' },
  next_step: { kind: 'text' }, do_not_say: { kind: 'text' }, next_meeting_at: { kind: 'date' },
  channel: { kind: 'enum', values: CHANNEL_IDS },
};
const MONTH_FIELDS = {
  month: { kind: 'month' }, text: { kind: 'required' }, owner_user_id: { kind: 'member' },
  measurable_target: { kind: 'text' }, status: { kind: 'enum', values: MONTH_STATUSES },
  progress_note: { kind: 'text' }, sort_order: { kind: 'int' },
};
export const WEEK_FIELDS = {
  week_start: { kind: 'monday' }, text: { kind: 'required' }, owner_user_id: { kind: 'member' },
  measurable_target: { kind: 'text' }, status: { kind: 'enum', values: WEEK_STATUSES },
  why_not_done: { kind: 'text' }, sort_order: { kind: 'int' },
  month_goal_id: { kind: 'ref', table: 'sales_month_goals' },
  land_goal_id: { kind: 'ref', table: 'sales_goals' },
  kind: { kind: 'enum', values: WEEK_KINDS }, category: { kind: 'text' }, contacts: { kind: 'textArray' },
  link_target: { kind: 'nullableEnum', values: LINK_TARGETS },
  metric_key: { kind: 'nullableEnum', values: SCORECARD_METRICS }, target_value: { kind: 'number' },
  due_date: { kind: 'date' },
  link_type: { kind: 'nullableEnum', values: LINK_TYPES }, link_id: { kind: 'text' }, waiting_on: { kind: 'text' },
  snooze_until: { kind: 'date' }, person_key: { kind: 'text' },
};
// todo-events-v1: a to-do (kind 'todo', not a flag) is written by applyTodo alone - one event per change, expect
// refused with 409 and the current row. Commitments, waiting rows and flags keep the direct writes below (R1).
const CLIENT_ORIGINS = ['manual', 'scout', 'panel'];
const PERSON_KEY_MAX = 200;
const todoFail = (res, e) => res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}), ...(e.todo ? { goal: e.todo } : {}) });
const todoOnly = p => (('snooze_until' in p || 'person_key' in p) ? 'snooze_until and person_key belong to a to-do' : (p.person_key != null && (p.person_key.length > PERSON_KEY_MAX || p.person_key.includes('@'))) ? 'person_key must be a People row key' : null);
const STEP_FIELDS = { text: { kind: 'required' }, done: { kind: 'bool' }, sort_order: { kind: 'int' } };
const CADENCE_FIELDS = {
  week_start: { kind: 'monday' }, name: { kind: 'required' }, owner_user_id: { kind: 'member' }, sort_order: { kind: 'int' },
};

// Status-driven timestamps, so the client never sets them.
function landTimestamps(payload, existing) {
  if (!('status' in payload)) return {};
  if (payload.status === 'landed') return { landed_at: existing?.landed_at || new Date().toISOString() };
  return { landed_at: null };
}
function weekTimestamps(payload, existing) {
  if (!('status' in payload)) return {};
  if (payload.status === 'done') return { completed_at: existing?.completed_at || new Date().toISOString() };
  return { completed_at: null };
}

// link_type and link_id are set together (both null clears). Only a to-do
// links, to one thing in this workspace. Returns a validate()-style error.
export async function checkLink(supabase, businessId, payload, existing) {
  const touched = 'link_type' in payload || 'link_id' in payload;
  const type = 'link_type' in payload ? payload.link_type : existing?.link_type ?? null;
  const id = 'link_id' in payload ? payload.link_id : existing?.link_id ?? null;
  if (touched && (type === null) !== (id === null)) return { error: 'link_type and link_id go together - set both, or both null to clear' };
  if (type === null) return null;
  // actions-v2 R2: a slot of This week's five is a commitment row that links ONE to-do; nothing else links a to-do.
  const slot = (payload.kind ?? existing?.kind ?? 'todo') === 'commitment';
  if (slot !== (type === 'todo')) return { error: slot ? 'a commitment can only link a to-do' : "only a slot of this week's five links a to-do" };
  if (!touched) return null;
  const notFound = { error: `link: ${type} not found in this workspace` };
  if (type === 'metric') return LINKABLE_METRICS.includes(id) ? null : { error: `link: metric must be one of ${LINKABLE_METRICS.join('|')}` };
  if (type === 'company') {
    const { data, error } = await supabase.from('sales_sequenced_accounts').select('account_id').eq('business_id', businessId).eq('account_id', id).limit(1);
    if (error) return { status: 500, error: error.message };
    return data.length ? null : notFound;
  }
  if (!UUID.test(id) || id === existing?.id) return notFound;
  if (type === 'plan_goal') {
    const { data, error } = await supabase.from('sales_plan_goals').select('id').eq('business_id', businessId).eq('id', id).is('archived_at', null).not('measure_kind', 'is', null).maybeSingle();
    if (error) return { status: 500, error: error.message };
    return data ? null : notFound;
  }
  if (type === 'target' || type === 'employer') {
    const { data, error } = await supabase.from(type === 'target' ? 'sales_targets' : 'sales_opportunities').select('id').eq('business_id', businessId).eq('id', id).maybeSingle();
    if (error) return { status: 500, error: error.message };
    return data ? null : notFound;
  }
  const { data, error } = type === 'commitment' || type === 'todo'
    ? await supabase.from('sales_week_goals').select('id').eq('business_id', businessId).eq('id', id).eq('kind', type).maybeSingle()
    : await supabase.from('sales_goals').select('id').eq('business_id', businessId).eq('id', id).eq('goal_type', 'partnership').maybeSingle();
  if (error) return { status: 500, error: error.message };
  return data ? null : notFound;
}

// ── Members (owner pickers, person filter) ──────────────────────────────────
// Names only - viewers can read this, so no emails.
export async function listGoalMembersRoute(req, res) {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('business_members')
    .select('user_id, role, name, profile:profiles!business_members_user_id_fkey(display_name)')
    .eq('business_id', req.params.businessId).not('user_id', 'is', null).order('created_at');
  if (error) return res.status(500).json({ error: error.message });
  // homelover-flow-v1 F1: each member's fixed color rides along (memberColors.js).
  let colors = new Map();
  try { const { memberColors } = await import('./memberColors.js'); colors = await memberColors(supabase, req.params.businessId); } catch (e) { console.error('[goals/members] colors:', e.message); }
  res.json({ members: data.map(m => ({ user_id: m.user_id, role: m.role, name: m.profile?.display_name || m.name, color: colors.get(m.user_id) || null })) });
}

// ── Companies / Partnerships to Land (sales_goals) ──────────────────────────
// GET /goals/land?goal_type=&include_archived=true
//   partner filters: category=&tier=&owner_user_id=&pipeline_status=&hot=true&stale=true
export async function listLandGoalsRoute(req, res) {
  const { goal_type, include_archived, category, tier, owner_user_id, pipeline_status, hot, stale } = req.query;
  if (goal_type && !GOAL_TYPES.includes(goal_type)) return res.status(400).json({ error: `bad enum: goal_type must be one of ${GOAL_TYPES.join('|')}` });
  if (tier && !TIERS.includes(tier)) return res.status(400).json({ error: `bad enum: tier must be one of ${TIERS.join('|')}` });
  if (pipeline_status && !PIPELINE_STATUS_IDS.includes(pipeline_status)) return res.status(400).json({ error: `bad enum: pipeline_status must be one of ${PIPELINE_STATUS_IDS.join('|')}` });
  const supabase = getSupabase();
  try {
    let goals = await selectAllPages(() => {
      let q = supabase.from('sales_goals').select('*').eq('business_id', req.params.businessId);
      if (goal_type) q = q.eq('goal_type', goal_type);
      if (include_archived !== 'true') q = q.is('archived_at', null);
      if (category) q = q.eq('category', category);
      if (tier) q = q.eq('tier', tier);
      if (owner_user_id) q = q.eq('owner_user_id', owner_user_id);
      if (pipeline_status) q = q.eq('pipeline_status', pipeline_status);
      if (hot === 'true') q = q.eq('hot', true);
      return q.order('created_at').order('id');
    });
    if (stale === 'true') { const now = Date.now(), today = laDateString(); goals = goals.filter(g => isStalePartner(g, now, today)); }
    if (goal_type === 'partnership' && goals.length) {
      const counts = await peopleCounts(supabase, req.params.businessId, goals);
      goals = goals.map(g => ({ ...g, people_count: counts[g.id] || 0 }));
    }
    res.json({ goals });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

// lead-source-v1: the Add partner form's optional Source picker = a person's pick ({ source: { source_kind, … } }).
export async function createLandGoalRoute(req, res) {
  const supabase = getSupabase();
  const { source, ...body } = req.body || {};
  const s = source == null ? null : validateSource(source);
  if (s?.error) return res.status(400).json({ error: `source: ${s.error}` });
  const v = await validate(supabase, req.params.businessId, LAND_FIELDS, body);
  if (v.error) return fail(res, v);
  if (!v.payload.goal_type) return res.status(400).json({ error: 'goal_type is required' });
  if (!v.payload.name) return res.status(400).json({ error: 'name is required' });
  const { data, error } = await supabase.from('sales_goals')
    .insert({ business_id: req.params.businessId, channel: 'manual', ...v.payload, ...landTimestamps(v.payload), ...priorityStamp(v.payload, req.auth.user.id), ...(v.payload.goal_type === 'partnership' ? { pipeline_status: 'not_started' } : {}),
      // company-workflow-v1 W3: a new partner with no owner picked belongs to whoever added it.
      ...(v.payload.goal_type === 'partnership' && !v.payload.owner_user_id ? { owner_user_id: req.auth.user.id } : {}),
      ...(s?.source.source_kind ? sourceColumns(s.source, { userId: req.auth.user.id, manual: true }) : {}) }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  if (s?.source.source_kind && data.goal_type === 'partnership') {
    try { await logSource(supabase, { businessId: req.params.businessId, type: 'partner', id: data.id, to: data, reason: 'create', byUser: req.auth.user.id }); }
    catch (e) { return res.status(500).json({ error: e.message }); }
  }
  // partner-add-research-v1: research starts after the save and never
  // blocks it (form / AddCompany path only; Intake and import skip it, D10).
  if (data.goal_type === 'partnership') {
    kickResearch(supabase, { businessId: req.params.businessId, entityId: data.id, trigger: 'create', userId: req.auth.user.id })
      .catch(e => console.warn('[goals/land] research on create skipped:', e.message));
    // visitor-people-follow-record-v1 V5: parked visitors of this company join the new partner.
    try { await relinkParked(supabase, { businessId: req.params.businessId, userId: req.auth.user.id, type: 'partner', id: data.id, name: data.name }); }
    catch (e) { console.error('[goals/land] parked re-link failed:', e.message); }
  }
  res.status(201).json({ goal: data });
}

export async function updateLandGoalRoute(req, res) {
  const supabase = getSupabase();
  const { data: existing, error: findErr } = await findRow(supabase, 'sales_goals', req.params.businessId, req.params.id);
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!existing) return res.status(404).json({ error: 'goal not found' });
  const v = await validate(supabase, req.params.businessId, LAND_FIELDS, req.body);
  if (v.error) return fail(res, v);
  // A partner's owner changes only through the 👤 Assign signal, so it's logged.
  if (existing.goal_type === 'partnership' && 'owner_user_id' in v.payload) {
    return res.status(400).json({ error: 'owner_user_id: use the partner Assign action (POST /goals/partners/:id/signal)' });
  }
  const { data, error } = await supabase.from('sales_goals')
    .update({ ...v.payload, ...landTimestamps(v.payload, existing), ...priorityStamp(v.payload, req.auth.user.id), updated_at: new Date().toISOString() })
    .eq('id', existing.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  if (existing.goal_type === 'partnership' && data.name !== existing.name) await renamed(supabase, { businessId: req.params.businessId, type: 'partner', id: existing.id, from: existing.name, to: data.name, userId: req.auth.user.id });
  res.json({ goal: data });
}

// POST /goals/land/:id/archive  body { archived: false } to restore
export async function archiveLandGoalRoute(req, res) {
  const supabase = getSupabase();
  const { data: existing, error: findErr } = await findRow(supabase, 'sales_goals', req.params.businessId, req.params.id);
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!existing) return res.status(404).json({ error: 'goal not found' });
  const now = new Date().toISOString();
  const { data, error } = await supabase.from('sales_goals')
    .update({ archived_at: req.body?.archived === false ? null : now, updated_at: now })
    .eq('id', existing.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ goal: data });
}

// ── Monthly goals (REV3; kept, unused by the REV4 UI) ───────────────────────
// GET /goals/month?from=YYYY-MM-01&to=YYYY-MM-01 (inclusive)
export async function listMonthGoalsRoute(req, res) {
  const { from, to } = req.query;
  if (!isFirstOfMonth(from) || !isFirstOfMonth(to) || from > to) return res.status(400).json({ error: 'from and to must be YYYY-MM-01 with from <= to' });
  const supabase = getSupabase();
  try {
    const goals = await selectAllPages(() => supabase.from('sales_month_goals').select('*')
      .eq('business_id', req.params.businessId).gte('month', from).lte('month', to)
      .order('month').order('sort_order').order('created_at').order('id'));
    res.json({ goals });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

export async function createMonthGoalRoute(req, res) {
  const supabase = getSupabase();
  const v = await validate(supabase, req.params.businessId, MONTH_FIELDS, req.body);
  if (v.error) return fail(res, v);
  if (!v.payload.month) return res.status(400).json({ error: 'month is required' });
  if (!v.payload.text) return res.status(400).json({ error: 'text is required' });
  const { data, error } = await supabase.from('sales_month_goals')
    .insert({ business_id: req.params.businessId, ...v.payload }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ goal: data });
}

export async function updateMonthGoalRoute(req, res) {
  const supabase = getSupabase();
  const { data: existing, error: findErr } = await findRow(supabase, 'sales_month_goals', req.params.businessId, req.params.id);
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!existing) return res.status(404).json({ error: 'goal not found' });
  const v = await validate(supabase, req.params.businessId, MONTH_FIELDS, req.body);
  if (v.error) return fail(res, v);
  const { data, error } = await supabase.from('sales_month_goals')
    .update({ ...v.payload, updated_at: new Date().toISOString() }).eq('id', existing.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ goal: data });
}

// Month and week goals have no archived_at - "dropped" is the soft state,
// delete is for mistakes. Linked week goals keep existing (FK SET NULL).
export async function deleteMonthGoalRoute(req, res) {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('sales_month_goals').delete()
    .eq('business_id', req.params.businessId).eq('id', req.params.id).select('id');
  if (error) return res.status(500).json({ error: error.message });
  if (!data.length) return res.status(404).json({ error: 'goal not found' });
  res.json({ deleted: data[0].id });
}

// ── Weekly goals: commitments and to-dos ────────────────────────────────────
// GET /goals/week?from=<Monday>&to=<Monday>&kind=commitment|todo
// Each goal comes with its steps (to-dos use them; commitments have none).
export async function listWeekGoalsRoute(req, res) {
  const { from, to, kind } = req.query;
  if (!isMonday(from) || !isMonday(to) || from > to) return res.status(400).json({ error: 'from and to must be Mondays (YYYY-MM-DD) with from <= to' });
  if (kind && !WEEK_KINDS.includes(kind)) return res.status(400).json({ error: `bad enum: kind must be one of ${WEEK_KINDS.join('|')}` });
  const supabase = getSupabase();
  try {
    const goals = await selectAllPages(() => {
      let q = supabase.from('sales_week_goals').select('*, steps:sales_week_goal_steps(*)')
        .eq('business_id', req.params.businessId).gte('week_start', from).lte('week_start', to);
      if (kind) q = q.eq('kind', kind);
      return q.order('week_start').order('sort_order').order('created_at').order('id');
    });
    for (const g of goals) g.steps.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
    res.json({ goals });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

// GET /goals/tasks?link_type=&link_id= - to-dos linked to one thing (or,
// without link_id, to anything of that type), with steps, newest week first.
export async function listLinkedTasksRoute(req, res) {
  const { link_id, kind = 'todo' } = req.query, link_type = readType(req.query.link_type);
  if (!LINK_TYPES.includes(link_type)) return res.status(400).json({ error: `bad enum: link_type must be one of ${LINK_TYPES.join('|')}` });
  if (!['todo', 'waiting'].includes(kind)) return res.status(400).json({ error: 'bad enum: kind must be one of todo|waiting' });
  try {
    const tasks = await selectAllPages(() => {
      let q = getSupabase().from('sales_week_goals').select('*, steps:sales_week_goal_steps(*)')
        .eq('business_id', req.params.businessId).eq('kind', kind).eq('link_type', link_type);
      if (link_id) q = q.eq('link_id', link_id);
      return q.order('week_start', { ascending: false }).order('sort_order').order('id');
    });
    for (const t of tasks) t.steps.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
    res.json({ tasks });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

export async function createWeekGoalRoute(req, res) {
  const supabase = getSupabase();
  const { origin = 'manual', ...body } = aliasLink(req.body) || {};
  if (!CLIENT_ORIGINS.includes(origin)) return res.status(400).json({ error: `origin must be one of ${CLIENT_ORIGINS.join('|')}` });
  const v = await validate(supabase, req.params.businessId, WEEK_FIELDS, body);
  if (v.error) return fail(res, v);
  const asTodo = (v.payload.kind || 'todo') === 'todo';
  if (v.payload.person_key != null && (v.payload.person_key.length > PERSON_KEY_MAX || v.payload.person_key.includes('@'))) return res.status(400).json({ error: 'person_key must be a People row key' });
  if (!asTodo && todoOnly(v.payload)) return res.status(400).json({ error: todoOnly(v.payload) });
  if (!v.payload.week_start) return res.status(400).json({ error: 'week_start is required' });
  if (!v.payload.text) return res.status(400).json({ error: 'text is required' });
  if (v.payload.waiting_on?.length > WAITING_ON_MAX) return res.status(400).json({ error: `waiting_on must be up to ${WAITING_ON_MAX} characters` });
  const linkErr = await checkLink(supabase, req.params.businessId, v.payload, null);
  if (linkErr) return fail(res, linkErr);
  try {
    if (await weekIsFinal(supabase, req.params.businessId, v.payload.week_start)) return res.status(409).json({ error: FINAL_ERROR });
  } catch (e) { return res.status(500).json({ error: e.message }); }
  const row = { ...v.payload, ...weekTimestamps(v.payload), created_by: req.auth.user.id };
  if (asTodo) {
    try {
      const r = await applyTodo(supabase, { businessId: req.params.businessId, create: row, actor: req.auth.user.id, origin });
      return res.status(201).json({ goal: r.todo, event: r.event });
    } catch (e) { return todoFail(res, e); }
  }
  const { data, error } = await supabase.from('sales_week_goals').insert({ business_id: req.params.businessId, ...row }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ goal: data });
}

export async function updateWeekGoalRoute(req, res) {
  const supabase = getSupabase();
  const { data: existing, error: findErr } = await findRow(supabase, 'sales_week_goals', req.params.businessId, req.params.id);
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!existing) return res.status(404).json({ error: 'goal not found' });
  const { expect = null, ...body } = aliasLink(req.body) || {};
  if (expect != null && (typeof expect !== 'object' || Array.isArray(expect))) return res.status(400).json({ error: 'expect must be an object' });
  const v = await validate(supabase, req.params.businessId, WEEK_FIELDS, body);
  if (v.error) return fail(res, v);
  if (v.payload.waiting_on?.length > WAITING_ON_MAX) return res.status(400).json({ error: `waiting_on must be up to ${WAITING_ON_MAX} characters` });
  if (!isTodo(existing) && todoOnly(v.payload)) return res.status(400).json({ error: todoOnly(v.payload) });
  if (v.payload.person_key != null && (v.payload.person_key.length > PERSON_KEY_MAX || v.payload.person_key.includes('@'))) return res.status(400).json({ error: 'person_key must be a People row key' });
  const linkErr = await checkLink(supabase, req.params.businessId, v.payload, existing);
  if (linkErr) return fail(res, linkErr);
  try {
    // A waiting row is in no report, so a final week doesn't freeze "Got it".
    for (const week of existing.kind === 'waiting' ? [] : new Set([existing.week_start, v.payload.week_start].filter(Boolean))) {
      if (await weekIsFinal(supabase, req.params.businessId, week)) return res.status(409).json({ error: FINAL_ERROR });
    }
  } catch (e) { return res.status(500).json({ error: e.message }); }
  if (isTodo(existing) && (v.payload.kind ?? 'todo') === 'todo') {
    try {
      const r = await applyTodo(supabase, { businessId: req.params.businessId, row: existing, patch: v.payload, expect, actor: req.auth.user.id, origin: 'manual' });
      return res.json({ goal: r.todo, event: r.event });
    } catch (e) { return todoFail(res, e); }
  }
  // a commitment, a waiting row or a flag (R1): expect is honoured here too, with no event
  if (expect && Object.keys(expect).some(k => (k === 'updated_at' ? Date.parse(expect[k]) !== Date.parse(existing.updated_at) : (expect[k] ?? null) !== (existing[k] ?? null)))) {
    return res.status(409).json({ error: 'This changed since you opened it - reloaded', code: 'changed', goal: existing });
  }
  const { data, error } = await supabase.from('sales_week_goals')
    .update({ ...v.payload, ...weekTimestamps(v.payload, existing), updated_at: new Date().toISOString() })
    .eq('id', existing.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ goal: data });
}

export async function deleteWeekGoalRoute(req, res) {
  const supabase = getSupabase();
  const { data: existing, error: findErr } = await findRow(supabase, 'sales_week_goals', req.params.businessId, req.params.id);
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!existing) return res.status(404).json({ error: 'goal not found' });
  // T9: a to-do is deleted by an admin only (Undo covers the creator's first two minutes) and is dropped first, so
  // the delete leaves a 'drop' event. Commitments, waiting rows and flags keep the creator-within-2-minutes rule.
  const todo = isTodo(existing);
  const ownDelete = !todo && (existing.created_by || existing.flagged_by) === req.auth.user.id && Date.now() - Date.parse(existing.created_at) <= OWN_DELETE_WINDOW_MS;
  if (!ownDelete && !hasRole(req, req.params.businessId, 'admin')) {
    return res.status(403).json({ error: todo ? 'Only an admin can delete a to-do - use Undo, or drop it instead' : 'Only whoever added it can delete it, within 2 minutes - drop it instead' });
  }
  try {
    if (await weekIsFinal(supabase, req.params.businessId, existing.week_start)) return res.status(409).json({ error: FINAL_ERROR });
  } catch (e) { return res.status(500).json({ error: e.message }); }
  try {
    if (todo) {
      const r = await deleteTodo(supabase, { businessId: req.params.businessId, row: existing, actor: req.auth.user.id });
      return res.json({ deleted: existing.id, event: r.event });
    }
    let unlinked = null;
    if (existing.kind === 'commitment') {
      // R1 / R2: the to-dos that pointed at it are unlinked as one batch of 'link' events
      const linked = await selectAllPages(() => supabase.from('sales_week_goals').select('*').eq('business_id', req.params.businessId)
        .eq('kind', 'todo').eq('link_type', 'commitment').eq('link_id', existing.id).order('id'));
      if (linked.length) unlinked = await applyTodos(supabase, { businessId: req.params.businessId, todos: linked, patch: { link_type: null, link_id: null }, kind: 'link', actor: req.auth.user.id, origin: 'manual' });
    }
    const { error } = await supabase.from('sales_week_goals').delete().eq('id', existing.id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ deleted: existing.id, ...(unlinked?.events.length ? { unlinked: unlinked.events.length, batch_id: unlinked.batchId } : {}) });
  } catch (e) { return e instanceof TodoError ? todoFail(res, e) : res.status(500).json({ error: e.message }); }
}

// Unfinished = a commitment still open, or a to-do not done/dropped whose
// steps aren't all ticked.
function isUnfinished(g) {
  if (g.status !== 'open') return false;
  if (g.kind !== 'todo') return true;
  return !(g.steps.length && g.steps.every(s => s.done));
}

// POST /goals/week/carry-over { week_start, kind? } - copies the previous
// week's unfinished commitments and/or to-dos into week_start, to-dos with
// their steps (ticked state kept). Idempotent: a goal already carried into
// that week is skipped, and the sales_week_goals_carry_once unique index
// turns a concurrent double-press into a no-op instead of a duplicate.
export async function carryOverWeekGoalsRoute(req, res) {
  const weekStart = req.body?.week_start;
  const kind = req.body?.kind;
  if (!isMonday(weekStart)) return res.status(400).json({ error: 'week_start must be a Monday (YYYY-MM-DD)' });
  if (kind !== undefined && !['commitment', 'todo'].includes(kind)) return res.status(400).json({ error: 'bad enum: kind must be one of commitment|todo' });
  const businessId = req.params.businessId;
  const supabase = getSupabase();
  try {
    if (await weekIsFinal(supabase, businessId, weekStart)) return res.status(409).json({ error: FINAL_ERROR });
    const [previous, already] = await Promise.all([
      selectAllPages(() => {
        let q = supabase.from('sales_week_goals').select('*, steps:sales_week_goal_steps(*)').eq('business_id', businessId)
          .eq('week_start', addDays(weekStart, -7));
        q = kind ? q.eq('kind', kind) : q.neq('kind', 'waiting');
        return q.order('sort_order').order('id');
      }),
      selectAllPages(() => supabase.from('sales_week_goals').select('id, carried_from_id').eq('business_id', businessId)
        .eq('week_start', weekStart).not('carried_from_id', 'is', null).order('id')),
    ]);
    const done = new Set(already.map(r => r.carried_from_id));
    // A carried to-do linked to last week's commitment follows that commitment's copy.
    const copyOf = new Map(already.map(r => [r.carried_from_id, r.id]));
    const unfinished = previous.filter(isUnfinished);
    const carried = [];
    const batchId = randomUUID();
    // commitments first: a carried to-do linked to last week's commitment is born pointing at that commitment's copy
    const order = [...unfinished.filter(g => g.kind !== 'todo'), ...unfinished.filter(g => g.kind === 'todo')];
    for (const g of order.filter(g => !done.has(g.id))) {
      const row = {
        week_start: weekStart, text: g.text, owner_user_id: g.owner_user_id,
        measurable_target: g.measurable_target, month_goal_id: g.month_goal_id, land_goal_id: g.land_goal_id,
        kind: g.kind, category: g.category, contacts: g.contacts, link_target: g.link_target,
        metric_key: g.metric_key, target_value: g.target_value, carried_from_id: g.id, sort_order: g.sort_order,
        prospect_contact_id: g.prospect_contact_id, flag_note: g.flag_note, flagged_by: g.flagged_by,
        due_date: g.due_date, link_type: g.link_type, link_id: g.link_type === 'commitment' && copyOf.has(g.link_id) ? copyOf.get(g.link_id) : g.link_id,
        source_note_id: g.source_note_id, created_by: g.created_by,
      };
      let data, error;
      if (isTodo(g)) {
        try { data = (await createTodos(supabase, { businessId, rows: [{ ...row, snooze_until: g.snooze_until ?? null, person_key: g.person_key ?? null }], actor: req.auth.user.id, origin: 'carry_over', batchId })).todos[0]; }
        catch (e) { error = { code: e.code, message: e.message }; }
      } else ({ data, error } = await supabase.from('sales_week_goals').insert({ business_id: businessId, ...row }).select().single());
      if (error?.code === '23505') continue;
      if (error) throw new Error(error.message);
      if (g.steps.length) {
        const { error: stepErr } = await supabase.from('sales_week_goal_steps').insert(g.steps.map(s => ({
          business_id: businessId, goal_id: data.id, text: s.text, done: s.done, done_at: s.done_at, sort_order: s.sort_order,
        })));
        if (stepErr) throw new Error(stepErr.message);
      }
      carried.push(data);
      copyOf.set(g.id, data.id);
    }
    res.json({ carried, skipped: unfinished.length - carried.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

// ── To-do steps ─────────────────────────────────────────────────────────────
async function stepGoalOr404(supabase, res, businessId, goalId) {
  const { data: goal, error } = await findRow(supabase, 'sales_week_goals', businessId, goalId);
  if (error) { res.status(500).json({ error: error.message }); return null; }
  if (!goal) { res.status(404).json({ error: 'goal not found' }); return null; }
  if (await weekIsFinal(supabase, businessId, goal.week_start)) { res.status(409).json({ error: FINAL_ERROR }); return null; }
  return goal;
}

function validateStep(body) {
  const payload = {};
  for (const [key, value] of Object.entries(body || {})) {
    if (!STEP_FIELDS[key]) return { error: `unknown field: ${key}` };
    if (key === 'text' && (typeof value !== 'string' || !value.trim())) return { error: 'text must be non-empty text' };
    if (key === 'done' && typeof value !== 'boolean') return { error: 'done must be true or false' };
    if (key === 'sort_order' && !(Number.isInteger(value) && value >= 0)) return { error: 'sort_order must be a whole number >= 0' };
    payload[key] = key === 'text' ? value.trim() : value;
  }
  if ('done' in payload) payload.done_at = payload.done ? new Date().toISOString() : null;
  return { payload };
}

// POST /goals/week/:id/steps { text, sort_order? }
export async function createStepRoute(req, res) {
  const supabase = getSupabase();
  try {
    const goal = await stepGoalOr404(supabase, res, req.params.businessId, req.params.id);
    if (!goal) return;
    const v = validateStep(req.body);
    if (v.error) return fail(res, v);
    if (!v.payload.text) return res.status(400).json({ error: 'text is required' });
    const { data, error } = await supabase.from('sales_week_goal_steps')
      .insert({ business_id: req.params.businessId, goal_id: goal.id, ...v.payload }).select().single();
    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ step: data });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

async function stepOr404(supabase, res, businessId, stepId) {
  const { data: step, error } = await findRow(supabase, 'sales_week_goal_steps', businessId, stepId);
  if (error) { res.status(500).json({ error: error.message }); return null; }
  if (!step) { res.status(404).json({ error: 'step not found' }); return null; }
  return (await stepGoalOr404(supabase, res, businessId, step.goal_id)) ? step : null;
}

// PATCH /goals/steps/:id { text?, done?, sort_order? }
export async function updateStepRoute(req, res) {
  const supabase = getSupabase();
  try {
    const step = await stepOr404(supabase, res, req.params.businessId, req.params.id);
    if (!step) return;
    const v = validateStep(req.body);
    if (v.error) return fail(res, v);
    const { data, error } = await supabase.from('sales_week_goal_steps')
      .update({ ...v.payload, updated_at: new Date().toISOString() }).eq('id', step.id).select().single();
    if (error) return res.status(500).json({ error: error.message });
    res.json({ step: data });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

export async function deleteStepRoute(req, res) {
  const supabase = getSupabase();
  try {
    const step = await stepOr404(supabase, res, req.params.businessId, req.params.id);
    if (!step) return;
    const { error } = await supabase.from('sales_week_goal_steps').delete().eq('id', step.id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ deleted: step.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

// ── Planned cadences ────────────────────────────────────────────────────────
// GET /goals/cadences?from=<Monday>&to=<Monday>
export async function listCadencesRoute(req, res) {
  const { from, to } = req.query;
  if (!isMonday(from) || !isMonday(to) || from > to) return res.status(400).json({ error: 'from and to must be Mondays (YYYY-MM-DD) with from <= to' });
  const supabase = getSupabase();
  try {
    const cadences = await selectAllPages(() => supabase.from('sales_cadence_plan').select('*')
      .eq('business_id', req.params.businessId).gte('week_start', from).lte('week_start', to)
      .order('week_start').order('sort_order').order('created_at').order('id'));
    res.json({ cadences });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

export async function createCadenceRoute(req, res) {
  const supabase = getSupabase();
  const v = await validate(supabase, req.params.businessId, CADENCE_FIELDS, req.body);
  if (v.error) return fail(res, v);
  if (!v.payload.week_start) return res.status(400).json({ error: 'week_start is required' });
  if (!v.payload.name) return res.status(400).json({ error: 'name is required' });
  const { data, error } = await supabase.from('sales_cadence_plan')
    .insert({ business_id: req.params.businessId, ...v.payload }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ cadence: data });
}

export async function updateCadenceRoute(req, res) {
  const supabase = getSupabase();
  const { data: existing, error: findErr } = await findRow(supabase, 'sales_cadence_plan', req.params.businessId, req.params.id);
  if (findErr) return res.status(500).json({ error: findErr.message });
  if (!existing) return res.status(404).json({ error: 'cadence not found' });
  const v = await validate(supabase, req.params.businessId, CADENCE_FIELDS, req.body);
  if (v.error) return fail(res, v);
  const { data, error } = await supabase.from('sales_cadence_plan')
    .update({ ...v.payload, updated_at: new Date().toISOString() }).eq('id', existing.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ cadence: data });
}

export async function deleteCadenceRoute(req, res) {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('sales_cadence_plan').delete()
    .eq('business_id', req.params.businessId).eq('id', req.params.id).select('id');
  if (error) return res.status(500).json({ error: error.message });
  if (!data.length) return res.status(404).json({ error: 'cadence not found' });
  res.json({ deleted: data[0].id });
}

// ── "How the week went" notes (REV3; kept, unused by the REV4 UI) ───────────
// GET /goals/notes?from=<Monday>&to=<Monday>
export async function listWeekNotesRoute(req, res) {
  const { from, to } = req.query;
  if (!isMonday(from) || !isMonday(to) || from > to) return res.status(400).json({ error: 'from and to must be Mondays (YYYY-MM-DD) with from <= to' });
  const supabase = getSupabase();
  try {
    const notes = await selectAllPages(() => supabase.from('sales_week_notes').select('*')
      .eq('business_id', req.params.businessId).gte('week_start', from).lte('week_start', to).order('week_start'));
    res.json({ notes });
  } catch (e) { res.status(500).json({ error: e.message }); }
}

// PUT /goals/notes/:weekStart { recap }
export async function saveWeekNoteRoute(req, res) {
  const { weekStart } = req.params;
  if (!isMonday(weekStart)) return res.status(400).json({ error: 'week must be a Monday (YYYY-MM-DD)' });
  const keys = Object.keys(req.body || {});
  const unknown = keys.find(k => k !== 'recap');
  if (unknown) return res.status(400).json({ error: `unknown field: ${unknown}` });
  if (typeof req.body?.recap !== 'string') return res.status(400).json({ error: 'recap must be a string' });
  const { data, error } = await getSupabase().from('sales_week_notes').upsert({
    business_id: req.params.businessId, week_start: weekStart, recap: req.body.recap,
    updated_by: req.auth.user.id, updated_at: new Date().toISOString(),
  }, { onConflict: 'business_id,week_start' }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ note: data });
}
