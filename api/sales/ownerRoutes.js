import { getSupabase } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { loadMembers } from './teamEmails/send.js';
import { writeSettings, undoSettingsEvent } from './settingsEvents.js';
import { forgetCampaigns } from './campaignRoutes.js';
import { VERTICALS_PENDING_ERROR, verticalsMissing } from './verticals.js';
import { loadOwners, RESPONSIBILITIES, RESPONSIBILITY_WORD, INITIALS } from './owners.js';

// owners-and-verticals-v1 V2 - Settings › Owners, all under /api/sales/:businessId/goals/owners. The workspace OWNER
// only (O18): every route here refuses anyone else.
//   GET   owners                  the board: members, each vertical and responsibility with its lead and support, initials
//   POST  owners/plan             what a move would do, as the confirm card says it. Nothing is written.
//   POST  owners/act              the move the plan described (expect = the owner set the plan showed; moved since: 409)
//   POST  owners/events/:id/undo  take a move back (refused when it moved again since)
//   PUT   owners/initials         { initials, user_id | null }: whose a sequence name's OWNER initials are
//   PUT   owners/labels           { key, label | null }: what a responsibility is called (null = its own word again)
//   POST  owners/labels/events/:id/undo   the settings Undo of one label save
// A move: { subject: 'vertical' | 'responsibility', key, move: 'set_lead' | 'add_support' | 'unassign', user_id }.
//   set_lead     the member becomes the lead; the lead before leaves it (a drop on a column is always this - Q4)
//   add_support  the member supports it (the chip's menu); the lead cannot also support
//   unassign     the member leaves it; without its lead a vertical stands in Unassigned
// Any signed-in member of the workspace can lead or support, whatever their role (Q3). Rows are replaced, never left
// stale; every move is one sales_owner_events row holding the whole owner set before and after.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MOVES = ['set_lead', 'add_support', 'unassign'];
const NOBODY = { lead: null, support: [] };
const same = (a, b) => (a?.lead || null) === (b?.lead || null) && JSON.stringify([...(a?.support || [])].sort()) === JSON.stringify([...(b?.support || [])].sort());

async function board(supabase, businessId) {
  const [o, members] = await Promise.all([loadOwners(supabase, businessId), loadMembers(supabase, businessId)]);
  const names = new Map(members.map(m => [m.userId, m.firstName || 'A member']));
  return { ...o, members, names };
}
const person = (b, id) => (id ? { id, name: b.names.get(id) || 'A former member' } : null);
const said = (b, set) => ({ lead: person(b, set.lead), support: set.support.map(u => person(b, u)) });

// GET owners.
export async function listOwners(supabase, businessId) {
  const b = await board(supabase, businessId);
  const verticals = b.verticals.live.map(v => ({ id: v.id, key: v.key, label: v.label, short_code: v.short_code, kind: v.kind, ...said(b, b.byVertical.get(v.id) || NOBODY) }));
  const responsibilities = RESPONSIBILITIES.map(key => ({ key, label: b.labels[key] || RESPONSIBILITY_WORD[key], own_word: RESPONSIBILITY_WORD[key], ...said(b, b.byResponsibility.get(key) || NOBODY) }));
  return reply(200, { members: b.members.map(m => ({ user_id: m.userId, name: m.firstName || 'A member', role: m.role })), verticals, responsibilities,
    initials: Object.entries(b.initials).sort().map(([initials, user_id]) => ({ initials, member: person(b, user_id) })),
    unassigned: { verticals: verticals.filter(v => !v.lead).length, responsibilities: responsibilities.filter(r => !r.lead).length }, moves: MOVES });
}

function subjectOf(b, body) {
  const { subject, key, move, user_id: user } = body || {};
  if (!MOVES.includes(move)) return { error: reply(400, { error: `move must be one of ${MOVES.join(', ')}` }) };
  if (!UUID.test(String(user || '')) || !b.names.has(user)) return { error: reply(400, { error: 'user_id must be a member of this workspace' }) };
  if (subject === 'vertical') {
    const v = b.verticals.live.find(x => x.key === key && x.id);
    return v ? { table: 'sales_vertical_owners', match: { vertical_id: v.id }, label: v.label, now: b.byVertical.get(v.id) || NOBODY, move, user } : { error: reply(404, { error: 'That vertical is not on the list - reload' }) };
  }
  if (subject === 'responsibility' && RESPONSIBILITIES.includes(key)) return { table: 'sales_responsibility_owners', match: { key }, label: b.labels[key] || RESPONSIBILITY_WORD[key], now: b.byResponsibility.get(key) || NOBODY, move, user };
  return { error: reply(400, { error: `subject must be vertical (with its key) or responsibility (one of ${RESPONSIBILITIES.join(', ')})` }) };
}
function nextOf(b, s) {
  const { now, move, user } = s, name = b.names.get(user);
  if (move === 'set_lead') return { to: { lead: user, support: now.support.filter(u => u !== user) }, text: now.lead && now.lead !== user ? `Move ${s.label} lead: ${b.names.get(now.lead) || 'A former member'} → ${name}` : `Move ${s.label} lead to ${name}` };
  if (move === 'add_support') return now.lead === user ? { error: reply(409, { error: `${name} leads ${s.label} - the lead does not also support it` }) } : { to: { lead: now.lead, support: [...new Set([...now.support, user])].sort() }, text: `Add ${name} as support on ${s.label}` };
  return now.lead !== user && !now.support.includes(user) ? { error: reply(409, { error: `${name} is not on ${s.label}` }) } : { to: { lead: now.lead === user ? null : now.lead, support: now.support.filter(u => u !== user) }, text: `Take ${name} off ${s.label}` };
}

// POST owners/plan.
export async function planOwner(supabase, { businessId, body = {} }) {
  const b = await board(supabase, businessId), s = subjectOf(b, body);
  if (s.error) return s.error;
  const n = nextOf(b, s);
  if (n.error) return n.error;
  return reply(200, { text: n.text, label: s.label, from: said(b, s.now), to: said(b, n.to), unchanged: same(s.now, n.to), confirm: { subject: body.subject, key: body.key, move: s.move, user_id: s.user, expect: s.now } });
}

const rowsOf = set => [...(set.lead ? [[set.lead, 'lead']] : []), ...set.support.map(u => [u, 'support'])];
// Puts one vertical's or responsibility's owner rows where `to` says: the rows that leave or change role go first, so
// the one-lead key never sees two leads.
async function writeSet(supabase, { businessId, table, match, from, to, userId, at }) {
  const was = new Map(rowsOf(from)), will = new Map(rowsOf(to));
  const drop = [...was].filter(([u, role]) => will.get(u) !== role).map(([u]) => u), add = [...will].filter(([u, role]) => was.get(u) !== role);
  const scoped = q => Object.entries(match).reduce((x, [k, v]) => x.eq(k, v), q.eq('business_id', businessId));
  if (drop.length) must(await scoped(supabase.from(table).delete()).in('user_id', drop).select('id'));
  if (add.length) must(await supabase.from(table).insert(add.map(([u, role]) => ({ business_id: businessId, ...match, user_id: u, role, set_by: userId, set_at: at }))).select('id'));
}
const eventOf = match => ({ vertical_id: match.vertical_id || null, responsibility_key: match.key || null });
const logEvent = async (supabase, { businessId, match, kind, before, after, userId, at, undoOf = null }) => must(await supabase.from('sales_owner_events')
  .insert({ business_id: businessId, ...eventOf(match), kind, before, after, by_user: userId, at, ...(undoOf ? { undo_of: undoOf } : {}) }).select('id, kind, at').single());

// POST owners/act { subject, key, move, user_id, expect }.
export async function actOwner(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  if (!body.expect || typeof body.expect !== 'object') return reply(400, { error: 'send expect: the owner set owners/plan returned' });
  const b = await board(supabase, businessId), s = subjectOf(b, body);
  if (s.error) return s.error;
  if (!same(s.now, body.expect)) return reply(409, { error: `${s.label} changed since you looked - reload`, now: said(b, s.now) });
  const n = nextOf(b, s);
  if (n.error) return n.error;
  if (same(s.now, n.to)) return reply(200, { unchanged: true, label: s.label, now: said(b, s.now) });
  const at = new Date(now).toISOString();
  await writeSet(supabase, { businessId, table: s.table, match: s.match, from: s.now, to: n.to, userId, at });
  const event = await logEvent(supabase, { businessId, match: s.match, kind: s.move, before: s.now, after: n.to, userId, at });
  return reply(200, { done: n.text, label: s.label, now: said(b, n.to), event });
}

// POST owners/events/:id/undo.
export async function undoOwnerEvent(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_owner_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev) return reply(404, { error: 'event not found' });
  if (ev.kind === 'undo') return reply(409, { error: 'Only a move is taken back here' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  const b = await board(supabase, businessId);
  const match = ev.vertical_id ? { vertical_id: ev.vertical_id } : { key: ev.responsibility_key }, table = ev.vertical_id ? 'sales_vertical_owners' : 'sales_responsibility_owners';
  const cur = (ev.vertical_id ? b.byVertical.get(ev.vertical_id) : b.byResponsibility.get(ev.responsibility_key)) || NOBODY;
  if (!same(cur, ev.after)) return reply(409, { error: 'This changed again since - nothing was undone', now: said(b, cur) });
  const at = new Date(now).toISOString(), back = { lead: ev.before.lead || null, support: ev.before.support || [] };
  await writeSet(supabase, { businessId, table, match, from: cur, to: back, userId, at });
  must(await supabase.from('sales_owner_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  return reply(200, { undone: ev.id, now: said(b, back), event: await logEvent(supabase, { businessId, match, kind: 'undo', before: ev.after, after: back, userId, at, undoOf: ev.id }) });
}

// PUT owners/initials { initials, user_id | null }: null takes the initials off the map (they read "owner unknown").
export async function saveInitials(supabase, { businessId, userId, body = {} }) {
  const initials = String(body.initials || '').trim().toUpperCase(), user = body.user_id ?? null;
  if (Object.keys(body).some(k => !['initials', 'user_id'].includes(k)) || !INITIALS.test(initials)) return reply(400, { error: 'send initials (2 to 4 letters) and user_id, or user_id empty to unmap them' });
  const b = await board(supabase, businessId);
  if (user !== null && !b.names.has(user)) return reply(400, { error: 'user_id must be a member of this workspace' });
  const map = { ...b.initials };
  if (user) map[initials] = user; else delete map[initials];
  await writeSettings(supabase, { businessId, userId, set: { owner_initials: map } });
  forgetCampaigns(businessId);
  return reply(200, { initials: Object.entries(map).sort().map(([k, v]) => ({ initials: k, member: person(b, v) })) });
}

// PUT owners/labels { key, label | null }. The eight keys never change; a label is a settings value (writeSettings ->
// one sales_settings_events row, which the Undo takes back). The key's own word, or nothing, is stored as no label.
export const LABEL_MAX = 40;
export async function saveLabel(supabase, { businessId, userId, body = {} }) {
  const key = body.key, label = body.label == null ? '' : String(body.label).trim().replace(/\s+/g, ' ');
  if (Object.keys(body).some(k => !['key', 'label'].includes(k)) || !RESPONSIBILITIES.includes(key)) return reply(400, { error: `send key (one of ${RESPONSIBILITIES.join(', ')}) and label, or label empty for its own word` });
  if (label.length > LABEL_MAX || /[@<>]/.test(label)) return reply(400, { error: `A label is plain words, ${LABEL_MAX} characters at most` });
  const { labels } = await loadOwners(supabase, businessId), map = Object.fromEntries(Object.entries(labels).filter(([k, v]) => RESPONSIBILITIES.includes(k) && typeof v === 'string' && v));
  const taken = RESPONSIBILITIES.find(k => k !== key && (map[k] || RESPONSIBILITY_WORD[k]).toLowerCase() === label.toLowerCase());
  if (label && taken) return reply(409, { error: `“${label}” is what another responsibility is called` });
  if (label && label !== RESPONSIBILITY_WORD[key]) map[key] = label; else delete map[key];
  const w = await writeSettings(supabase, { businessId, userId, set: { responsibility_labels: Object.keys(map).length ? map : null } });
  return reply(200, { key, label: map[key] || RESPONSIBILITY_WORD[key], own_word: RESPONSIBILITY_WORD[key], unchanged: !w.events.length, event: w.events[0] ? { id: w.events[0].id } : null });
}
export const undoLabel = (supabase, { businessId, userId, eventId }) => (UUID.test(String(eventId || '')) ? undoSettingsEvent(supabase, { businessId, userId, eventId, keys: ['responsibility_labels'] }) : reply(404, { error: 'No such settings change' }));

const send = (res, r) => res.status(r.status).json(r.body);
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = fn => async (req, res) => {
  if (!hasRole(req, req.params.businessId, 'owner')) return res.status(403).json({ error: 'Only the workspace owner opens Settings › Owners' });
  try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: verticalsMissing(e) ? VERTICALS_PENDING_ERROR : e.message }); }
};
export const listOwnersRoute = ownerOnly(req => listOwners(getSupabase(), req.params.businessId));
export const planOwnerRoute = ownerOnly(req => planOwner(getSupabase(), who(req)));
export const actOwnerRoute = ownerOnly(req => actOwner(getSupabase(), who(req)));
export const undoOwnerEventRoute = ownerOnly(req => undoOwnerEvent(getSupabase(), { ...who(req), eventId: req.params.id }));
export const saveInitialsRoute = ownerOnly(req => saveInitials(getSupabase(), who(req)));
export const saveLabelRoute = ownerOnly(req => saveLabel(getSupabase(), who(req)));
export const undoLabelRoute = ownerOnly(req => undoLabel(getSupabase(), { ...who(req), eventId: req.params.id }));
