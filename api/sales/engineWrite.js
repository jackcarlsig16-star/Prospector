import { getSupabase } from './goalsShared.js';
import { RECORD_TABLE } from './leadSource.js';
import { logFlow } from './flowEvents.js';
import { accountFunnel } from './accountFunnel.js';
import { loadAccountFunnelRows, forgetFunnel } from './accountFunnelRoutes.js';
import { ENGINES, ENGINE_WORD } from '../../src/constants/buckets.js';

// campaign-tracking-v1 Stage 2b.2 (A-1) - a record's ENGINE column.
//   syncEngines          stores the funnel's derived engine (visitor · outbound · partner, or none) on every record of
//                        an approached company. A typed engine is never touched. No event: a derived value is the
//                        funnel's own read, written so a list can filter on it.
//   POST goals/engine/plan { type, id, engine | null }          what WOULD change. Writes nothing.
//   POST goals/engine/act  { type, id, engine | null, expect }  the write: one row, one flow event (engine_set). 409 if
//                                                               it moved. null = back to the derived engine.
//   Undo is the flow log's own (POST goals/flow/:id/undo).
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUNK = 100;
const ROWS = { employer: 'opportunities', target: 'targets', partner: 'partners' };
export const ENGINE_PENDING_ERROR = 'Run supabase/migrations/20261209_campaign_tracking_v1_stage2b.sql first (the engine columns are not set up)';
// Tests swap this: the funnel's row set.
export const engineReads = { rows: loadAccountFunnelRows };
const word = engine => (engine ? ENGINE_WORD[engine] : 'none');
const stampOf = rec => `${rec.engine_typed ? 'typed' : 'derived'}:${rec.engine || 'none'}`;

// Pure. rows: the funnel's row set -> Map 'type:id' -> the derived engine (or null) of every record that stands in an
// approached company. A record no approached company answers to is not in the map and is left as it is.
export function recordEngines(rows) {
  const have = new Set(Object.entries(ROWS).flatMap(([type, key]) => (rows[key] || []).map(r => `${type}:${r.id}`)));
  const out = new Map();
  for (const c of accountFunnel(rows)) for (const key of c.aliases) if (have.has(key)) out.set(key, c.engine_derived || null);
  return out;
}

export async function syncEngines(supabase, { businessId, rows = null }) {
  const data = rows || await engineReads.rows(supabase, businessId), derived = recordEngines(data);
  const out = { records: derived.size, set: 0, typed_kept: 0, by_engine: {} };
  for (const [type, key] of Object.entries(ROWS)) {
    const moves = new Map();
    for (const rec of data[key] || []) {
      const k = `${type}:${rec.id}`;
      if (!derived.has(k)) continue;
      if (rec.engine_typed) { out.typed_kept += 1; continue; }
      const next = derived.get(k);
      if ((rec.engine ?? null) === next) continue;
      if (!moves.has(next)) moves.set(next, []);
      moves.get(next).push(rec.id);
    }
    for (const [engine, ids] of moves) {
      for (let i = 0; i < ids.length; i += CHUNK) must(await supabase.from(RECORD_TABLE[type]).update({ engine }).eq('business_id', businessId).eq('engine_typed', false).in('id', ids.slice(i, i + CHUNK)).select('id'));
      out.set += ids.length;
      out.by_engine[engine || 'none'] = (out.by_engine[engine || 'none'] || 0) + ids.length;
    }
  }
  if (out.set) forgetFunnel(businessId);
  return out;
}

const parse = body => {
  const { type, id, engine = null } = body || {};
  if (!RECORD_TABLE[type] || !UUID.test(String(id || ''))) return { error: 'type and id must name a record' };
  if (engine !== null && !ENGINES.includes(engine)) return { error: `engine must be one of ${ENGINES.join(', ')}, or empty` };
  return { type, id, engine };
};
async function look(supabase, businessId, p) {
  const rec = must(await supabase.from(RECORD_TABLE[p.type]).select(`id, ${p.type === 'employer' ? 'organization' : 'name'}, engine, engine_typed`).eq('business_id', businessId).eq('id', p.id).maybeSingle());
  if (!rec) return null;
  // Giving the field back reads the derivation again now; a typed value needs no read of the funnel.
  const back = p.engine ? null : recordEngines(await engineReads.rows(supabase, businessId)).get(`${p.type}:${p.id}`) ?? null;
  const to = p.engine ? { engine: p.engine, engine_typed: true } : { engine: back, engine_typed: false };
  return { rec, name: rec.organization || rec.name, from: { engine: rec.engine ?? null, engine_typed: !!rec.engine_typed }, to };
}
const says = v => `${v.engine_typed ? 'typed' : 'derived'}: ${word(v.engine).toLowerCase()}`;

// POST goals/engine/plan (Member).
export async function planEngine(supabase, { businessId, body = {} }) {
  const p = parse(body);
  if (p.error) return reply(400, { error: p.error });
  const l = await look(supabase, businessId, p);
  if (!l) return reply(404, { error: 'That record is not in this workspace' });
  const expect = stampOf(l.rec);
  return reply(200, { record: { type: p.type, id: p.id, name: l.name }, from: { ...l.from, says: says(l.from) }, to: { ...l.to, says: says(l.to) },
    unchanged: l.from.engine === l.to.engine && l.from.engine_typed === l.to.engine_typed, expect, confirm: { type: p.type, id: p.id, engine: p.engine, expect } });
}

// POST goals/engine/act (Member). expect = the stamp the plan returned; a different one means it moved since: 409.
export async function actEngine(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const p = parse(body);
  if (p.error) return reply(400, { error: p.error });
  if (typeof body.expect !== 'string') return reply(400, { error: 'send expect: the stamp engine/plan returned' });
  const l = await look(supabase, businessId, p);
  if (!l) return reply(404, { error: 'That record is not in this workspace' });
  if (stampOf(l.rec) !== body.expect) return reply(409, { error: 'This record’s engine changed since you looked - reload', engine: l.from });
  if (l.from.engine === l.to.engine && l.from.engine_typed === l.to.engine_typed) return reply(200, { type: p.type, id: p.id, ...l.to, unchanged: true });
  const table = RECORD_TABLE[p.type];
  must(await supabase.from(table).update(l.to).eq('business_id', businessId).eq('id', p.id).select('id'));
  try {
    const event = await logFlow(supabase, { businessId, recordType: p.type, recordId: p.id, kind: 'engine_set', text: `Engine: ${says(l.from)} → ${says(l.to)}`, prev: l.from, set: l.to, byUser: userId, now: new Date(now) });
    forgetFunnel(businessId);
    return reply(200, { type: p.type, id: p.id, ...l.to, says: says(l.to), event: { id: event.id, at: event.at } });
  } catch (e) {
    must(await supabase.from(table).update(l.from).eq('business_id', businessId).eq('id', p.id).select('id'));
    if (/sales_flow_events_kind_check|violates check constraint/.test(e.message)) return reply(503, { error: ENGINE_PENDING_ERROR, migration_pending: true });
    return reply(e.status || 500, { error: e.message });
  }
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: /engine/.test(String(e.message)) && /column|schema/.test(String(e.message)) ? ENGINE_PENDING_ERROR : e.message }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
export const planEngineRoute = guard(req => planEngine(getSupabase(), who(req)));
export const actEngineRoute = guard(req => actEngine(getSupabase(), who(req)));
