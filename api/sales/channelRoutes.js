import { getSupabase } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { loadMembers } from './teamEmails/send.js';
import { loadChannels, CHANNELS_PENDING_ERROR, channelsMissing } from './channels.js';
import { loadVerticals } from './verticals.js';
import { thenRegenerate } from './goalsEngine.js';
import { channelKeyOf, bandWord, readShare, UNCATEGORISED_WORD } from '../../src/utils/categoryScorecard.js';

// category-scorecard-v1 Stage 4b - Settings › Plan › Channels, all under /api/sales/:businessId/goals/channels. A
// channel is where lives come from in the plan: the category the scorecard counts by. Nothing is seeded - the owner
// types every row. Everyone in the workspace reads the list; only the workspace OWNER changes it.
//   GET   channels                  the live rows in order, the archived ones, the members an owner is picked from
//   POST  channels/plan             { op, ... } -> what WOULD change, as the confirm card says it. Nothing is written.
//   POST  channels/act              the plan's `confirm` body (it carries expect) -> the write: one row set, one event
//   POST  channels/events/:id/undo  puts back what that change replaced (refused when it changed again since)
// op: create { name, kind, ...fields } · edit { key, any field } · archive { key } · restore { key } · reorder { key, to }.
// fields: headcount_min, headcount_max, default_band (an employer channel only) · lives_via_channel, lives_basis ·
//   lives_target, share (typed 25, 25% or 0.25 - stored 0.25), deal_size, meetings_per_week, owner_user_id, counts_as ·
//   eoy_goal_count + eoy_goal_label (the typed end-of-year goal; deals needed = lives target ÷ deal size is printed
//   beside it, never stored) · status planned | proposed · parent_key (a sub-channel sits one level under a live
//   channel of its own kind; rulings Dec 21 22:00).
// A KEY is made from the name once ('ch_' + its words) and never changes; a rename keeps it, so the targets and the
// history stay with the row. A channel is archived, never deleted. The database's own rules (20261224 Stage 4a) are
// checked here first, so a refusal reads as a sentence: bands and the default band on employer channels only, max
// over min, one live default band, one live channel per name.
// THE DEFAULT BAND: while any employer channel is live exactly one of them is the default - the first one made takes
// it, marking another moves it, and it cannot be switched off or archived while another employer channel is live. So a
// direct company is never uncategorised because of its size.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CHANNEL_OPS = ['create', 'edit', 'archive', 'restore', 'reorder'];
export const CHANNEL_KINDS = ['employer', 'partner'], COUNTS_AS = ['employer', 'member'];
export const NAME_MAX = 80, BASIS_MAX = 140;
const KEY = /^[a-z][a-z0-9_]{1,39}$/;
const FIELDS = ['name', 'headcount_min', 'headcount_max', 'default_band', 'lives_via_channel', 'lives_basis', 'lives_target', 'share', 'deal_size', 'meetings_per_week', 'owner_user_id', 'counts_as', 'eoy_goal_count', 'eoy_goal_label', 'status', 'parent_key'];
export const CHANNEL_STATUSES = ['planned', 'proposed'], EOY_LABEL_MAX = 60;
const STATUS_WORD = { planned: 'Planned', proposed: 'Proposed' };
const SENT = ['op', 'key', 'to', 'kind', 'slug', ...FIELDS];
const KIND_WORD = { employer: 'Employer', partner: 'Partner' }, COUNTS_WORD = { employer: 'Employer lives', member: 'Member lives' };
const FIELD_WORD = { name: 'name', headcount_min: 'headcount from', headcount_max: 'headcount under', default_band: 'default band', lives_via_channel: 'lives via channel', lives_basis: 'lives basis', lives_target: 'lives target', share: 'share', deal_size: 'deal size', meetings_per_week: 'meetings a week', owner_user_id: 'owner', counts_as: 'counts as', eoy_goal_count: 'end-of-year goal', eoy_goal_label: 'end-of-year goal, in words', status: 'status', parent_key: 'under' };
const n = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
const pick = r => Object.fromEntries(FIELDS.map(f => [f, r[f] ?? (f === 'default_band' ? false : f === 'status' ? 'planned' : null)]));
const DEFAULT_REFUSAL = 'One employer channel is always the default band - mark another as the default instead';

// What was sent, checked: -> { error } | { fields }. Only the keys that were sent come back (an edit is partial).
export function readChannel(body, { partial = false } = {}) {
  const out = {};
  if (!partial || 'name' in body) {
    const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
    if (!name || name.length > NAME_MAX) return { error: `A channel's name is 1 to ${NAME_MAX} characters` };
    out.name = name;
  }
  if (!partial) { if (!CHANNEL_KINDS.includes(body.kind)) return { error: `kind must be one of ${CHANNEL_KINDS.join(', ')}` }; out.kind = body.kind; }
  else if ('kind' in body) return { error: 'A channel keeps the kind it was made with - archive it and add another' };
  for (const k of ['headcount_min', 'headcount_max']) if (k in body) {
    const v = body[k];
    if (v != null && !(Number.isInteger(v) && v >= (k === 'headcount_min' ? 0 : 1))) return { error: 'A headcount band is whole numbers: from 0 or more, under 1 or more, or empty' };
    out[k] = v ?? null;
  }
  if ('default_band' in body) { if (typeof body.default_band !== 'boolean') return { error: 'default_band is true or false' }; out.default_band = body.default_band; }
  for (const k of ['lives_via_channel', 'lives_target', 'meetings_per_week', 'deal_size']) if (k in body) {
    const v = body[k], low = k === 'deal_size' ? v > 0 : v >= 0;
    if (v != null && !(typeof v === 'number' && Number.isFinite(v) && low)) return { error: `The ${FIELD_WORD[k]} is a number ${k === 'deal_size' ? 'over 0' : 'of 0 or more'}, or empty` };
    out[k] = v ?? null;
  }
  if ('share' in body) {
    const v = readShare(body.share);
    if (Number.isNaN(v)) return { error: 'A share is typed as a percentage (25) or a fraction (0.25), up to 100 %' };
    out.share = v;
  }
  if ('lives_basis' in body) {
    const t = body.lives_basis == null ? '' : typeof body.lives_basis === 'string' ? body.lives_basis.replace(/\s+/g, ' ').trim() : null;
    if (t == null || t.length > BASIS_MAX) return { error: `The lives basis is at most ${BASIS_MAX} characters` };
    out.lives_basis = t || null;
  }
  if ('owner_user_id' in body) { if (body.owner_user_id != null && !UUID.test(String(body.owner_user_id))) return { error: 'owner_user_id is a member of this workspace, or empty' }; out.owner_user_id = body.owner_user_id ?? null; }
  if ('counts_as' in body) { if (body.counts_as != null && !COUNTS_AS.includes(body.counts_as)) return { error: `counts_as must be one of ${COUNTS_AS.join(', ')}, or empty` }; out.counts_as = body.counts_as ?? null; }
  if ('eoy_goal_count' in body) { const v = body.eoy_goal_count; if (v != null && !(Number.isInteger(v) && v >= 0)) return { error: 'The end-of-year goal is a whole number of 0 or more, or empty' }; out.eoy_goal_count = v ?? null; }
  if ('eoy_goal_label' in body) {
    const t = body.eoy_goal_label == null ? '' : typeof body.eoy_goal_label === 'string' ? body.eoy_goal_label.replace(/\s+/g, ' ').trim() : null;
    if (t == null || t.length > EOY_LABEL_MAX) return { error: `The end-of-year goal's words are at most ${EOY_LABEL_MAX} characters` };
    out.eoy_goal_label = t || null;
  }
  if ('status' in body) { if (!CHANNEL_STATUSES.includes(body.status)) return { error: `status must be one of ${CHANNEL_STATUSES.join(', ')}` }; out.status = body.status; }
  if ('parent_key' in body) { if (body.parent_key != null && !/^ch_[a-z0-9_]{1,37}$/.test(String(body.parent_key))) return { error: 'parent_key is a channel key, or empty' }; out.parent_key = body.parent_key ?? null; }
  return { fields: out };
}
// The rules that read two fields at once, on the row as it would stand.
// A sub-channel sits one level under a live channel of its own kind.
function parentError(C, kind, key, r) {
  if (!r.parent_key) return null;
  const parent = C.byKey.get(r.parent_key);
  if (r.parent_key === key) return 'A channel is not its own parent';
  if (!parent || parent.archived) return 'That parent is not a live channel - reload';
  if (parent.kind !== kind) return 'A sub-channel has its parent’s kind';
  if (parent.parent_key) return `${parent.name} is itself a sub-channel: pick its parent`;
  return C.live.some(c => c.parent_key === key) ? 'This channel has sub-channels of its own, so it cannot go under another' : null;
}
function shapeError(kind, r) {
  if (kind !== 'employer' && (r.headcount_min != null || r.headcount_max != null || r.default_band)) return 'Headcount bands and the default band belong to employer channels';
  if (r.headcount_min != null && r.headcount_max != null && r.headcount_max <= r.headcount_min) return 'A band ends above where it starts: “under” is more than “from”';
  return null;
}

const fieldWords = (f, v, names, C) => (v == null || v === '' ? 'not set' : f === 'status' ? STATUS_WORD[v] : f === 'parent_key' ? C.byKey.get(v)?.name || v : f === 'default_band' ? (v ? 'yes' : 'no') : f === 'share' ? `${n(v * 100)} %` : f === 'owner_user_id' ? names.get(v) || 'a former member' : f === 'counts_as' ? COUNTS_WORD[v] : typeof v === 'number' ? n(v) : v);

// -> { error } | { op, C, row, key, before, after, unchanged, text, lines, expect }
async function resolve(supabase, businessId, body) {
  const op = body?.op;
  if (!CHANNEL_OPS.includes(op)) return { error: reply(400, { error: `op must be one of ${CHANNEL_OPS.join(', ')}` }) };
  const C = await loadChannels(supabase, businessId);
  const nameTaken = (name, exceptKey) => C.live.find(r => r.name.toLowerCase() === name.toLowerCase() && r.key !== exceptKey);
  const memberNames = async () => new Map((await loadMembers(supabase, businessId)).map(m => [m.userId, m.firstName || 'A member']));
  if (op === 'create') {
    const f = readChannel(body);
    if (f.error) return { error: reply(400, { error: f.error }) };
    // The settings file names a channel's key itself (ch_<slug>); the form makes it from the name.
    const key = body.slug ? `ch_${body.slug}` : channelKeyOf(f.fields.name);
    if (!KEY.test(key)) return { error: reply(400, { error: 'That name makes no usable key - use letters or digits' }) };
    const twin = C.byKey.get(key), same = nameTaken(f.fields.name, null);
    if (twin || same) return { error: reply(409, { error: twin ? `${twin.name} already holds the key ${key}${twin.archived ? ' (archived - bring it back instead)' : ''}` : `${same.name} is already a channel` }) };
    const { kind, ...rest } = f.fields, after = { ...pick({}), ...rest };
    const first = kind === 'employer' && !C.defaultBand;
    if (first) after.default_band = true;
    const bad = shapeError(kind, after) || parentError(C, kind, key, after);
    if (bad) return { error: reply(400, { error: bad }) };
    const names = after.owner_user_id ? await memberNames() : new Map();
    if (after.owner_user_id && !names.has(after.owner_user_id)) return { error: reply(400, { error: 'That owner is not a member of this workspace' }) };
    return { op, C, row: null, key, kind, before: {}, after, moves: after.default_band && !first ? C.defaultBand : null, unchanged: false, expect: null, text: `Add the channel ${after.name}?`,
      lines: [`key ${key} · never changes`, `${KIND_WORD[kind]}${kind === 'employer' ? ` · ${bandWord(after) || 'no headcount band'}` : ''}`,
        ...(first ? ['It is the default band: a direct company with no headcount, or one no band holds, counts here.'] : after.default_band ? [`The default band moves here from ${C.defaultBand.name}.`] : []),
        'The category targets file names it by this name. No vertical points at it yet: pick it on Settings › Verticals.'] };
  }
  const row = C.byKey.get(body.key);
  if (!row) return { error: reply(404, { error: 'That channel is not on the list - reload' }) };
  const before = pick(row), others = C.employers.filter(r => r.key !== row.key);
  if (op === 'edit') {
    if (row.archived) return { error: reply(409, { error: 'An archived channel is brought back before it is edited' }) };
    const f = readChannel(body, { partial: true });
    if (f.error) return { error: reply(400, { error: f.error }) };
    const same = 'name' in f.fields && nameTaken(f.fields.name, row.key);
    if (same) return { error: reply(409, { error: `${same.name} is already a channel` }) };
    const after = { ...before, ...f.fields }, bad = shapeError(row.kind, after) || ('parent_key' in f.fields ? parentError(C, row.kind, row.key, after) : null);
    if (bad) return { error: reply(400, { error: bad }) };
    if (before.default_band && !after.default_band) return { error: reply(409, { error: DEFAULT_REFUSAL }) };
    const names = await memberNames();
    if (after.owner_user_id && after.owner_user_id !== before.owner_user_id && !names.has(after.owner_user_id)) return { error: reply(400, { error: 'That owner is not a member of this workspace' }) };
    const moved = FIELDS.filter(k => before[k] !== after[k]), moves = !before.default_band && after.default_band ? C.defaultBand : null;
    return { op, C, row, before, after, moves, unchanged: !moved.length, expect: row.updated_at, text: `Save ${row.name}?`,
      lines: [...moved.map(k => `${FIELD_WORD[k]}: ${fieldWords(k, before[k], names, C)} → ${fieldWords(k, after[k], names, C)}`), ...(moves ? [`The default band moves here from ${moves.name}.`] : [])] };
  }
  if (op === 'archive' || op === 'restore') {
    if ((op === 'archive') === row.archived) return { error: reply(409, { error: `${row.name} is ${row.archived ? 'already archived' : 'not archived'}` }) };
    if (op === 'archive' && row.default_band && others.length) return { error: reply(409, { error: DEFAULT_REFUSAL }) };
    const subs = op === 'archive' ? C.live.filter(c => c.parent_key === row.key) : [];
    if (subs.length) return { error: reply(409, { error: `${subs.map(c => c.name).join(', ')} sit${subs.length === 1 ? 's' : ''} under ${row.name}: move ${subs.length === 1 ? 'it' : 'them'} first` }) };
    const twin = op === 'restore' && nameTaken(row.name, row.key);
    if (twin) return { error: reply(409, { error: `${twin.name} is already a live channel - rename it first` }) };
    // A band that comes back does not take the default from the one that holds it; the only employer channel is it.
    const backAs = op === 'restore' && row.kind === 'employer' ? !C.defaultBand : null;
    return { op, C, row, before: { archived: row.archived }, after: { archived: !row.archived }, backAs, unchanged: false, expect: row.updated_at,
      text: op === 'archive' ? `Archive ${row.name}?` : `Bring ${row.name} back?`,
      lines: op === 'archive'
        ? [`Its targets and its history stay under the key ${row.key}; the scorecard stops showing the row.`, row.kind === 'employer' && others.length ? 'Its companies count in the other employer bands.' : `Its companies report under ${UNCATEGORISED_WORD} until its verticals point at another channel.`, 'You can bring it back.']
        : ['It returns to the end of the list, with its targets and history.'] };
  }
  if (row.archived) return { error: reply(409, { error: 'An archived channel has no place in the order' }) };
  const order = C.live.map(r => r.key), to = body.to;
  if (!Number.isInteger(to) || to < 0 || to >= order.length) return { error: reply(400, { error: `to is a place from 0 to ${order.length - 1}` }) };
  const next = order.filter(k => k !== row.key);
  next.splice(to, 0, row.key);
  return { op, C, row, before: { order }, after: { order: next }, unchanged: order.join() === next.join(), expect: order, text: `Move ${row.name} to place ${to + 1} of ${order.length}?`, lines: ['The scorecard, the Monday report and the export follow this order.'] };
}

// POST channels/plan.
export async function planChannel(supabase, { businessId, body = {} }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  return reply(200, { op: p.op, text: p.text, lines: p.lines, key: p.row?.key || p.key, unchanged: p.unchanged, confirm: { ...Object.fromEntries(Object.entries(body).filter(([k]) => SENT.includes(k))), expect: p.expect } });
}

const table = supabase => supabase.from('sales_channels');
const logEvent = async (supabase, { businessId, channelId, kind, before, after, userId, at, undoOf = null }) => must(await supabase.from('sales_channel_events')
  .insert({ business_id: businessId, channel_id: channelId, kind, before, after, by_user: userId, origin: 'manual', at, ...(undoOf ? { undo_of: undoOf } : {}) }).select('id, kind, at').single());
const setRow = async (supabase, businessId, id, set, at) => must(await table(supabase).update({ ...set, updated_at: at }).eq('business_id', businessId).eq('id', id).select('id'));
// The default band leaves its holder before another takes it (one live default per workspace, by a unique index).
const dropDefault = (supabase, businessId, holder, at) => (holder ? setRow(supabase, businessId, holder.id, { default_band: false }, at) : null);
async function writeOrder(supabase, businessId, C, order, at) {
  for (const [i, key] of order.entries()) { const r = C.byKey.get(key); if (r.sort !== i) await setRow(supabase, businessId, r.id, { sort: i }, at); }
}
const lastSort = C => Math.max(-1, ...C.rows.map(r => r.sort)) + 1;
const doneWords = (op, name) => ({ create: `${name} added.`, edit: `${name} saved.`, archive: `${name} archived.`, restore: `${name} is back.`, reorder: `${name} moved.` }[op]);

// POST channels/act { ...the plan's confirm }.
export async function actChannel(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  const at = new Date(now).toISOString();
  if (p.op === 'create') {
    await dropDefault(supabase, businessId, p.moves, at);
    const row = must(await table(supabase).insert({ business_id: businessId, key: p.key, kind: p.kind, ...p.after, sort: lastSort(p.C), created_by: userId, created_at: at, updated_at: at }).select('id, key, name').single());
    return reply(201, { done: doneWords('create', row.name), key: row.key, event: await logEvent(supabase, { businessId, channelId: row.id, kind: 'create', before: p.moves ? { _default_was: p.moves.key } : {}, after: { key: row.key, kind: p.kind, ...p.after }, userId, at }) });
  }
  if (!('expect' in body)) return reply(400, { error: 'send expect: what channels/plan returned' });
  const stale = p.op === 'reorder' ? [].concat(body.expect).join() !== p.before.order.join() : body.expect !== p.row.updated_at;
  if (stale) return reply(409, { error: `${p.row.name} changed since you looked - reload` });
  if (p.unchanged) return reply(200, { unchanged: true, key: p.row.key });
  let { before, after } = p;
  if (p.op === 'reorder') await writeOrder(supabase, businessId, p.C, after.order, at);
  else if (p.op === 'edit') {
    const set = Object.fromEntries(FIELDS.filter(k => before[k] !== after[k]).map(k => [k, after[k]]));
    before = { ...Object.fromEntries(Object.keys(set).map(k => [k, before[k]])), ...(p.moves ? { _default_was: p.moves.key } : {}) }; after = set;
    await dropDefault(supabase, businessId, p.moves, at);
    await setRow(supabase, businessId, p.row.id, set, at);
  } else await setRow(supabase, businessId, p.row.id, { archived_at: p.op === 'archive' ? at : null, ...(p.op === 'restore' ? { sort: lastSort(p.C), ...(p.backAs == null ? {} : { default_band: p.backAs }) } : {}) }, at);
  return reply(200, { done: doneWords(p.op, after.name || p.row.name), key: p.row.key, event: await logEvent(supabase, { businessId, channelId: p.row.id, kind: p.op, before, after, userId, at }) });
}

// POST channels/events/:id/undo. A created channel is archived (never deleted); an edit, an archive, a bring-back and
// a move are put back - each only while the row still reads what that change left. A default band that moved goes back
// to the channel it came from.
export async function undoChannelEvent(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_channel_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev) return reply(404, { error: 'event not found' });
  if (ev.kind === 'undo') return reply(409, { error: 'Only a change is taken back here' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  const C = await loadChannels(supabase, businessId), row = C.rows.find(r => r.id === ev.channel_id);
  if (!row) return reply(404, { error: 'That channel is not on the list - reload' });
  const again = reply(409, { error: 'This changed again since - nothing was undone' }), at = new Date(now).toISOString(), cur = pick(row);
  const cameFrom = ev.before?._default_was ? C.byKey.get(ev.before._default_was) : null;
  const giveBack = async () => { if (cameFrom && !cameFrom.archived && cameFrom.kind === 'employer') await setRow(supabase, businessId, cameFrom.id, { default_band: true }, at); };
  const others = C.employers.filter(r => r.key !== row.key);
  let before, after;
  if (ev.kind === 'reorder') {
    const order = C.live.map(r => r.key);
    if (order.join() !== ev.after.order.join() || ev.before.order.some(k => !order.includes(k)) || ev.before.order.length !== order.length) return again;
    await writeOrder(supabase, businessId, C, ev.before.order, at);
    [before, after] = [{ order }, { order: ev.before.order }];
  } else if (ev.kind === 'edit') {
    const back = Object.fromEntries(Object.entries(ev.before).filter(([k]) => FIELDS.includes(k)));
    if (Object.entries(ev.after).some(([k, v]) => cur[k] !== v) || row.archived) return again;
    if (cur.default_band && back.default_band === false && others.length && !(cameFrom && !cameFrom.archived)) return reply(409, { error: DEFAULT_REFUSAL });
    await setRow(supabase, businessId, row.id, back, at);
    await giveBack();
    [before, after] = [ev.after, back];
  } else if (ev.kind === 'create') {
    if (row.archived) return again;
    if (row.default_band && others.length && !(cameFrom && !cameFrom.archived)) return reply(409, { error: DEFAULT_REFUSAL });
    await setRow(supabase, businessId, row.id, { archived_at: at, ...(cameFrom ? { default_band: false } : {}) }, at);
    await giveBack();
    [before, after] = [{ archived: false }, { archived: true }];
  } else {
    const wasArchived = ev.kind === 'archive';
    if (row.archived !== wasArchived) return again;
    if (!wasArchived && row.default_band && others.length) return reply(409, { error: DEFAULT_REFUSAL });
    if (wasArchived && C.live.some(r => r.name.toLowerCase() === row.name.toLowerCase())) return reply(409, { error: `${row.name} is already a live channel - rename it first` });
    await setRow(supabase, businessId, row.id, { archived_at: wasArchived ? null : at, ...(wasArchived && row.kind === 'employer' ? { default_band: !C.defaultBand } : {}) }, at);
    [before, after] = [{ archived: wasArchived }, { archived: !wasArchived }];
  }
  must(await supabase.from('sales_channel_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  return reply(200, { undone: ev.id, key: row.key, event: await logEvent(supabase, { businessId, channelId: row.id, kind: 'undo', before, after, userId, at, undoOf: ev.id }) });
}

// GET channels.
export async function listChannels(supabase, businessId, { canEdit = false } = {}) {
  const [C, V, members] = await Promise.all([loadChannels(supabase, businessId), loadVerticals(supabase, businessId), loadMembers(supabase, businessId)]);
  const names = new Map(members.map(m => [m.userId, m.firstName || 'A member']));
  const pointing = ch => V.rows.filter(v => !v.archived && v.channel_key && (v.channel_key === ch.key || (ch.kind === 'employer' && C.byKey.get(v.channel_key)?.kind === 'employer'))).map(v => v.label);
  const out = r => ({ id: r.id, key: r.key, kind: r.kind, band: r.kind === 'employer' ? bandWord(r) : null, ...pick(r), owner: r.owner_user_id ? { id: r.owner_user_id, name: names.get(r.owner_user_id) || 'A former member' } : null, verticals: pointing(r), stamp: r.updated_at,
    parent: r.parent_key ? C.byKey.get(r.parent_key)?.name || null : null, deals_needed: r.lives_target != null && r.deal_size > 0 ? Math.round((r.lives_target / r.deal_size) * 10) / 10 : null });
  return reply(200, { can_edit: canEdit, channels: C.live.map(out), archived: C.rows.filter(r => r.archived).map(out),
    kinds: CHANNEL_KINDS.map(id => ({ id, word: KIND_WORD[id] })), counts_as: COUNTS_AS.map(id => ({ id, word: COUNTS_WORD[id] })), statuses: CHANNEL_STATUSES.map(id => ({ id, word: STATUS_WORD[id] })), members: members.map(m => ({ id: m.userId, name: names.get(m.userId) })) });
}

const send = (res, r) => res.status(r.status).json(r.body);
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: channelsMissing(e) ? CHANNELS_PENDING_ERROR : e.message }); } };
const ownerOnly = fn => guard(req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'Only the workspace owner changes the channels' })));
export const listChannelsRoute = guard(req => listChannels(getSupabase(), req.params.businessId, { canEdit: hasRole(req, req.params.businessId, 'owner') }));
export const planChannelRoute = ownerOnly(req => planChannel(getSupabase(), who(req)));
const channelTrigger = (_req, r) => `channel ${r.body.key}`;
export const actChannelRoute = ownerOnly(thenRegenerate(req => actChannel(getSupabase(), who(req)), channelTrigger));
export const undoChannelEventRoute = ownerOnly(thenRegenerate(req => undoChannelEvent(getSupabase(), { ...who(req), eventId: req.params.id }), channelTrigger));
