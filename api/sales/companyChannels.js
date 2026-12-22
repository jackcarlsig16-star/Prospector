import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { loadChannels } from './channels.js';
import { loadVerticals } from './verticals.js';
import { loadMembers } from './teamEmails/send.js';
import { isSigned } from './accountFunnel.js';
import { channelOf, channelsOf, signingChannels, UNCATEGORISED, UNCATEGORISED_WORD } from '../../src/utils/categoryScorecard.js';

// goals-loop-v1 M4 (rulings Dec 22 11:40) - "Channels for <company>": the ONE writer of a company's typed channel
// memberships (sales_company_channels, source 'typed') and of the channel its signing counts under
// (signed_channel_key). The derived membership is channelOf's answer (vertical -> channel -> headcount band); it is
// stored by the Monday pass and the Apollo list read, never typed here.
//   GET  goals/company-channels/:type/:id              (Viewer) the company's channels, the live channels to pick from
//   POST goals/company-channels/:type/:id/plan         (Member) { primary, others, note, signed_channel_key? } -> what WOULD change
//   POST goals/company-channels/:type/:id/act          (Member) the plan's `confirm` (it carries expect) -> the rows + ONE event
//   POST goals/company-channels/events/:id/undo        (Member) the rows as they stood, while nothing changed since
// type = employer | target | partner. A Member may ADD a channel; changing the primary, taking a channel off or moving
// the signing is the workspace owner's. Taking the derived channel off stores a typed row marked removed, so the next
// sync does not put it back; ticking it again removes that row.
// 0 Apollo, 0 Claude.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RECORD = { employer: { kind: 'opportunity', table: 'sales_opportunities', name: 'organization', cols: 'id, organization, vertical, employees, client_status, signed_channel_key' }, target: { kind: 'target', table: 'sales_targets', name: 'name', cols: 'id, name, vertical, employees' }, partner: { kind: 'partner', table: 'sales_goals', name: 'name', cols: 'id, name, vertical, employees, pipeline_status, signed_channel_key' } };
export const NOTE_MAX = 140, UNDO_SECONDS = 8;
const ROW = ['channel_key', 'source', 'is_primary', 'removed', 'since', 'note', 'created_by', 'created_at'];
const snap = r => Object.fromEntries(ROW.map(k => [k, r[k] ?? null]));
const mark = rows => rows.map(r => `${r.channel_key}:${r.source}:${r.is_primary ? 1 : 0}:${r.removed ? 1 : 0}`).sort().join(',');

// -> { error } | { spec, record, C, rows, derived, m (channelsOf), signed, signedKey }
async function state(supabase, businessId, type, id) {
  const spec = RECORD[type];
  if (!spec || !UUID.test(String(id || ''))) return { error: reply(404, { error: 'No such company' }) };
  const [record, C, V, rows] = await Promise.all([
    supabase.from(spec.table).select(spec.cols).eq('business_id', businessId).eq('id', id).maybeSingle().then(must),
    loadChannels(supabase, businessId), loadVerticals(supabase, businessId),
    supabase.from('sales_company_channels').select('*').eq('business_id', businessId).eq('record_kind', spec.kind).eq('record_id', id).then(must),
  ]);
  if (!record) return { error: reply(404, { error: 'No such company' }) };
  const derived = channelOf({ channel_key: V.byKey?.get(record.vertical)?.channel_key, headcount: Number(record.employees) > 0 ? Number(record.employees) : null }, C);
  const signed = type === 'employer' ? isSigned(record.client_status) : type === 'partner' ? record.pipeline_status === 'live' : false;
  return { spec, record, name: record[spec.name] || 'This company', C, rows, derived, m: channelsOf({ derived, rows }, C), signed, signedKey: record.signed_channel_key ?? null };
}
// The channel a signing counts under when the record is marked signed: the company's primary (null = uncategorised).
export async function primaryChannelOf(supabase, businessId, type, id) {
  const s = await state(supabase, businessId, type, id);
  return s.error || s.m.primary === UNCATEGORISED ? null : s.m.primary;
}

export async function loadCompanyChannels(supabase, { businessId, type, id, role = 'viewer' }) {
  const s = await state(supabase, businessId, type, id);
  if (s.error) return s.error;
  const [members, events] = await Promise.all([
    loadMembers(supabase, businessId),
    supabase.from('sales_company_channel_events').select('id, kind, by_user, at, undone_at').eq('business_id', businessId).eq('record_kind', s.spec.kind).eq('record_id', id).order('at', { ascending: false }).limit(1).then(must),
  ]);
  const name = k => s.C.byKey.get(k)?.name || UNCATEGORISED_WORD, last = events[0] || null;
  const typed = new Map(s.rows.filter(r => r.source === 'typed').map(r => [r.channel_key, r]));
  return reply(200, {
    record: { type, id, name: s.name }, derived: s.derived === UNCATEGORISED ? null : s.derived, primary: s.m.primary === UNCATEGORISED ? null : s.m.primary,
    own: s.m.own.filter(k => k !== UNCATEGORISED), pills: s.m.own.filter(k => k !== UNCATEGORISED).map(k => ({ key: k, name: name(k), primary: k === s.m.primary })),
    note: [...typed.values()].map(r => r.note).find(Boolean) || null,
    channels: s.C.live.map(c => ({ key: c.key, name: c.name, kind: c.kind, parent: c.parent_key ? name(c.parent_key) : null })),
    signing: type === 'target' ? null : { signed: s.signed, key: s.signedKey, counts_under: s.signed ? signingChannels(s.signedKey, s.m, s.C)[0] : null },
    can_add: role !== 'viewer', can_recategorise: role === 'owner', stamp: `${mark(s.rows)}|${s.signedKey || ''}`,
    last: last ? { at: last.at, by: members.find(x => x.userId === last.by_user)?.firstName || 'a member', undo: last.kind === 'undo' } : null,
  });
}

// What was asked against what stands. -> { error } | { s, next (the record's rows as they would stand), lines, unchanged, signedKey }
async function resolve(supabase, { businessId, type, id, body, role }) {
  const s = await state(supabase, businessId, type, id);
  if (s.error) return { error: s.error };
  const live = k => { const c = s.C.byKey.get(k); return !!c && !c.archived; };
  const primary = body.primary ?? null, others = Array.isArray(body.others) ? [...new Set(body.others)].filter(k => k !== primary) : null;
  if (!others || [primary, ...others].filter(Boolean).some(k => !live(k))) return { error: reply(400, { error: 'primary and others are live channels of this workspace' }) };
  if (!primary && others.length) return { error: reply(400, { error: 'Pick the primary channel: where the company counts when a thing counts once' }) };
  const note = body.note == null || body.note === '' ? null : typeof body.note === 'string' ? body.note.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX + 1) : NaN;
  if (Number.isNaN(note) || (note && (note.length > NOTE_MAX || note.includes('@')))) return { error: reply(400, { error: `The note is at most ${NOTE_MAX} characters, with no “@”` }) };
  const want = [primary, ...others].filter(Boolean), had = s.m.own.filter(k => k !== UNCATEGORISED), hadPrimary = s.m.primary === UNCATEGORISED ? null : s.m.primary;
  const added = want.filter(k => !had.includes(k)), removed = had.filter(k => !want.includes(k)), primaryMoves = primary !== hadPrimary && !(hadPrimary == null && added.includes(primary) && want.length === 1);
  const signedAsked = 'signed_channel_key' in body, signedKey = signedAsked ? body.signed_channel_key ?? null : s.signedKey;
  if (signedAsked && type === 'target') return { error: reply(400, { error: 'A target has no signing' }) };
  if (signedAsked && signedKey && !want.includes(signedKey)) return { error: reply(400, { error: 'The signing counts under one of the company’s channels' }) };
  const signingMoves = signedKey !== s.signedKey;
  if (role !== 'owner' && (removed.length || primaryMoves || signingMoves)) return { error: reply(403, { error: 'A member adds a channel; the workspace owner changes the primary, takes a channel off or moves the signing' }) };
  const old = new Map(s.rows.map(r => [`${r.channel_key}:${r.source}`, r])), keep = (key, source) => { const r = old.get(`${key}:${source}`); return r ? { since: r.since, created_by: r.created_by, created_at: r.created_at } : {}; };
  const next = [];
  for (const k of want) {
    if (k === s.derived) next.push({ channel_key: k, source: 'derived', is_primary: k === primary, removed: false, note: null, ...keep(k, 'derived') });
    else next.push({ channel_key: k, source: 'typed', is_primary: k === primary, removed: false, note, ...keep(k, 'typed') });
  }
  if (s.derived !== UNCATEGORISED && !want.includes(s.derived)) next.push({ channel_key: s.derived, source: 'typed', is_primary: false, removed: true, note, ...keep(s.derived, 'typed') });
  const name = k => s.C.byKey.get(k)?.name || UNCATEGORISED_WORD;
  const lines = [
    ...added.map(k => `Add ${name(k)}.`), ...removed.map(k => `Take off ${name(k)}${k === s.derived ? ' (its vertical’s own channel: it stays off after the next sync)' : ''}.`),
    ...(primaryMoves ? [`Primary: ${hadPrimary ? name(hadPrimary) : 'none'} → ${primary ? name(primary) : 'none'}. Signed and lives count there once.`] : []),
    ...(signingMoves ? [`The signing counts under: ${s.signedKey ? name(s.signedKey) : 'the primary channel'} → ${signedKey ? name(signedKey) : 'the primary channel'}.`] : []),
    ...(want.length > 1 ? ['In sequence, contacted, replied and first meeting count in every channel ticked.'] : []),
  ];
  // The stored derived row and the reading can differ only in the primary mark; a typed row carries the note.
  const noteMoves = next.some(r => r.source === 'typed' && (old.get(`${r.channel_key}:typed`)?.note ?? null) !== (r.note ?? null) && old.has(`${r.channel_key}:typed`));
  return { s, next, lines, unchanged: !added.length && !removed.length && !primaryMoves && !signingMoves && !noteMoves, signedKey, signingMoves };
}

export async function planCompanyChannels(supabase, ctx) {
  const p = await resolve(supabase, ctx);
  if (p.error) return p.error;
  const { primary = null, others = [], note = null } = ctx.body;
  return reply(200, { unchanged: p.unchanged, title: p.unchanged ? `Nothing to change for ${p.s.name}.` : `Channels for ${p.s.name}. Undo for ${UNDO_SECONDS} s.`, lines: p.lines,
    confirm: { primary, others, note, ...('signed_channel_key' in ctx.body ? { signed_channel_key: ctx.body.signed_channel_key ?? null } : {}), expect: `${mark(p.s.rows)}|${p.s.signedKey || ''}` } });
}

const where = (q, businessId, spec, id) => q.eq('business_id', businessId).eq('record_kind', spec.kind).eq('record_id', id);
async function writeRows(supabase, { businessId, spec, id, rows, userId, at }) {
  must(await where(supabase.from('sales_company_channels').delete(), businessId, spec, id).select('id'));
  if (rows.length) must(await supabase.from('sales_company_channels').insert(rows.map(r => ({ business_id: businessId, record_kind: spec.kind, record_id: id, channel_key: r.channel_key, source: r.source, is_primary: !!r.is_primary, removed: !!r.removed, note: r.note ?? null, since: r.since || at, created_by: r.created_by ?? userId, created_at: r.created_at || at, updated_at: at }))).select('id'));
}
const setSigned = (supabase, businessId, spec, id, key) => supabase.from(spec.table).update({ signed_channel_key: key }).eq('business_id', businessId).eq('id', id).select('id').then(must);

export async function actCompanyChannels(supabase, ctx) {
  const { businessId, type, id, userId, body, now = Date.now() } = ctx;
  const p = await resolve(supabase, ctx);
  if (p.error) return p.error;
  if (!('expect' in body)) return reply(400, { error: 'send expect: what plan returned' });
  if (body.expect !== `${mark(p.s.rows)}|${p.s.signedKey || ''}`) return reply(409, { error: `${p.s.name}’s channels changed since you looked - reload` });
  if (p.unchanged) return reply(200, { unchanged: true });
  const at = new Date(now).toISOString(), before = p.s.rows.map(snap);
  await writeRows(supabase, { businessId, spec: p.s.spec, id, rows: p.next, userId, at });
  try {
    if (p.signingMoves) await setSigned(supabase, businessId, p.s.spec, id, p.signedKey);
    const stored = must(await where(supabase.from('sales_company_channels').select('*'), businessId, p.s.spec, id));
    const event = must(await supabase.from('sales_company_channel_events').insert({ business_id: businessId, record_kind: p.s.spec.kind, record_id: id, kind: 'set', before: { rows: before, signed_channel_key: p.s.signedKey }, after: { rows: stored.map(snap), signed_channel_key: p.signedKey }, by_user: userId, origin: 'manual', at }).select('id, kind, at').single());
    return reply(200, { done: `Channels saved for ${p.s.name}.`, event });
  } catch (e) {
    await writeRows(supabase, { businessId, spec: p.s.spec, id, rows: before, userId, at });
    if (p.signingMoves) await setSigned(supabase, businessId, p.s.spec, id, p.s.signedKey);
    throw e;
  }
}

export async function undoCompanyChannels(supabase, { businessId, userId, eventId, role = 'member', now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_company_channel_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev || ev.kind !== 'set') return reply(404, { error: 'event not found' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  if (role !== 'owner' && ev.by_user !== userId) return reply(403, { error: 'Only the person who made the change, or the workspace owner, takes it back' });
  const type = Object.keys(RECORD).find(t => RECORD[t].kind === ev.record_kind), spec = RECORD[type];
  const rows = must(await where(supabase.from('sales_company_channels').select('*'), businessId, spec, ev.record_id));
  const record = type === 'target' ? null : must(await supabase.from(spec.table).select('id, signed_channel_key').eq('business_id', businessId).eq('id', ev.record_id).maybeSingle());
  // The Monday pass may have re-marked or re-stored the derived row since: the typed rows are what this change wrote.
  const typedMark = list => mark(list.filter(r => r.source === 'typed'));
  // The signing is this change's only when it moved it: a company marked signed since keeps its signing channel.
  const signingMoved = !!record && (ev.before?.signed_channel_key ?? null) !== (ev.after?.signed_channel_key ?? null);
  if (typedMark(rows) !== typedMark(ev.after?.rows || []) || (signingMoved && (record.signed_channel_key ?? null) !== (ev.after?.signed_channel_key ?? null))) return reply(409, { error: 'This changed again since - nothing was undone' });
  const at = new Date(now).toISOString();
  await writeRows(supabase, { businessId, spec, id: ev.record_id, rows: ev.before?.rows || [], userId, at });
  if (signingMoved) await setSigned(supabase, businessId, spec, ev.record_id, ev.before?.signed_channel_key ?? null);
  must(await supabase.from('sales_company_channel_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  const event = must(await supabase.from('sales_company_channel_events').insert({ business_id: businessId, record_kind: ev.record_kind, record_id: ev.record_id, kind: 'undo', before: ev.after, after: ev.before, by_user: userId, origin: 'manual', at, undo_of: ev.id }).select('id, kind, at').single());
  return reply(200, { undone: ev.id, event });
}

const roleOf = req => (hasRole(req, req.params.businessId, 'owner') ? 'owner' : hasRole(req, req.params.businessId, 'member') ? 'member' : 'viewer');
const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: /sales_company_channel|signed_channel_key/.test(e.message || '') && /does not exist|schema cache/.test(e.message || '') ? 'Run supabase/migrations/20261227_goals_loop_v1_stage2_channels.sql first (the company channels table is not set up)' : e.message }); } };
const ctx = req => ({ businessId: req.params.businessId, type: req.params.type, id: req.params.id, userId: req.auth.user.id, body: req.body || {}, role: roleOf(req) });
const memberOnly = fn => req => (roleOf(req) === 'viewer' ? reply(403, { error: 'Members change a company’s channels' }) : fn(req));
export const companyChannelsRoute = guard(req => loadCompanyChannels(getSupabase(), ctx(req)));
export const planCompanyChannelsRoute = guard(memberOnly(req => planCompanyChannels(getSupabase(), ctx(req))));
export const actCompanyChannelsRoute = guard(memberOnly(req => actCompanyChannels(getSupabase(), ctx(req))));
export const undoCompanyChannelsRoute = guard(memberOnly(req => undoCompanyChannels(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, eventId: req.params.id, role: roleOf(req) })));
