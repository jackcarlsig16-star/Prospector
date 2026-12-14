import { scoutDeps, getScoutSupabase, scopedBusinesses } from './registry.js';
import { toolsInScope, emptyPills } from './tools.js';

// FIX scout-bar-v1 B5 - GET /api/scout/pills?scope=<businessId|all> -> { pills: [text] }: up to four asks for the
// bar's empty state, built from the tools the caller's workspaces in scope have (tools.js emptyPills). No model call.
export async function pills(supabase, registry, { auth, scope }) {
  const businesses = await scopedBusinesses(supabase, auth, scope);
  return { pills: emptyPills(toolsInScope(businesses.flatMap(b => registry.modulesFor(b).map(m => ({ b, m }))))) };
}

export async function pillsRoute(req, res) {
  try {
    const scope = typeof req.query.scope === 'string' && req.query.scope ? req.query.scope : (req.auth.roles.keys().next().value || 'all');
    res.json(await pills(await getScoutSupabase(), scoutDeps.registry(), { auth: req.auth, scope }));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
}
