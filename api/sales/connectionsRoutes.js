import { getSupabase } from './goalsShared.js';

// facade-v1 N9 - GET /api/sales/:businessId/connections/accounts (salesGate: Viewer+). Who in this workspace connected
// what, by first name and one status each - never an address, a domain, a key or a webhook id. The caller's own
// details (their mailbox domain, scopes) come from /api/microsoft/status, which only ever answers about the caller.
//   -> { me, members: [{ user_id, first, me, microsoft: 'connected' | 'failed' | 'not_connected', fathom: same }] }
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const firstOf = m => ((m.profile?.display_name || m.name || '').trim().split(/\s+/)[0] || 'Member').replace(/@.*/, '');

export async function connectionAccounts(supabase, { businessId, userId }) {
  const people = must(await supabase.from('business_members').select('user_id, name, created_at, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', businessId).not('user_id', 'is', null).order('created_at'));
  const ids = people.map(p => p.user_id);
  const [grants, fathom] = ids.length ? await Promise.all([
    supabase.from('microsoft_grants').select('user_id, error').in('user_id', ids).then(must),
    supabase.from('sales_fathom_connections').select('user_id, status').eq('business_id', businessId).in('user_id', ids).then(must),
  ]) : [[], []];
  const ms = new Map(grants.map(g => [g.user_id, g.error ? 'failed' : 'connected']));
  const fa = new Map(fathom.map(f => [f.user_id, f.status === 'connected' ? 'connected' : 'not_connected']));
  const members = people.map(p => ({ user_id: p.user_id, first: firstOf(p), me: p.user_id === userId, microsoft: ms.get(p.user_id) || 'not_connected', fathom: fa.get(p.user_id) || 'not_connected' }));
  return { me: userId, members: [...members.filter(m => m.me), ...members.filter(m => !m.me)] };
}

export async function connectionAccountsRoute(req, res) {
  try { res.json(await connectionAccounts(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id })); }
  catch (e) { console.error('[connections/accounts]', e.message); res.status(500).json({ error: e.message }); }
}
