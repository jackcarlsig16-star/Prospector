import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { writeSettings, SETTINGS_TABLE } from './settingsEvents.js';
import { heapLimitFor, heapLimitPassed, heapWholeLimit, largestStep } from '../lib/memory.js';

// sync-memory-v1 D1 - Home › Diagnostics' memory line.
//   GET goals/memory                        (Viewer) the last sync run that kept its memory (peak rss, the step that
//                                           added the most, "heap near limit" when it said so), the plan limit the owner typed,
//                                           the WHOLE heap limit V8 reports for this process, the old-space flag it was
//                                           started with and the one the typed limit asks for
//   PUT goals/memory { render_memory_mb }   (Owner)  the plan limit in MB; null = not set. NOTHING IS SEEDED.
// The start command (scripts/start.sh) reads the typed limit once, at boot: a new value takes effect at the next restart.
export const PLAN_MB_MIN = 128;
export const PLAN_MB_MAX = 65536;
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };

export async function loadMemory(supabase, businessId, { canEdit = false } = {}) {
  const [runs, settings] = await Promise.all([
    supabase.from('sales_sync_runs').select('finished_at, trigger, counts->memory').eq('business_id', businessId).not('finished_at', 'is', null).not('counts->memory', 'is', null).order('finished_at', { ascending: false }).limit(1).then(must),
    supabase.from(SETTINGS_TABLE).select('render_memory_mb').eq('business_id', businessId).maybeSingle().then(must),
  ]);
  const run = runs[0] || null, planMb = settings?.render_memory_mb ?? null;
  return reply(200, {
    can_edit: canEdit,
    run: run ? { at: run.finished_at, trigger: run.trigger, peak_rss: run.memory.peak_rss, peak_heap_used: run.memory.peak_heap_used, largest: largestStep(run.memory), near_limit: run.memory.near_limit || null } : null,
    render_memory_mb: planMb,
    heap_limit: heapWholeLimit(),
    old_space: heapLimitPassed(),
    old_space_asked: heapLimitFor(planMb),
  });
}

export async function saveMemoryLimit(supabase, { businessId, userId, body = {} }) {
  const v = body.render_memory_mb ?? null;
  if (Object.keys(body).some(k => k !== 'render_memory_mb')) return reply(400, { error: 'Send render_memory_mb only' });
  if (v != null && (!Number.isInteger(v) || v < PLAN_MB_MIN || v > PLAN_MB_MAX)) return reply(400, { error: `The plan limit is a whole number of MB, ${PLAN_MB_MIN} to ${PLAN_MB_MAX.toLocaleString('en-US')}` });
  await writeSettings(supabase, { businessId, set: { render_memory_mb: v }, userId });
  return loadMemory(supabase, businessId, { canEdit: true });
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } };
const isOwner = req => hasRole(req, req.params.businessId, 'owner');
export const memoryRoute = guard(req => loadMemory(getSupabase(), req.params.businessId, { canEdit: isOwner(req) }));
export const saveMemoryRoute = guard(req => (isOwner(req) ? saveMemoryLimit(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} }) : reply(403, { error: 'The workspace owner types the plan limit' })));
