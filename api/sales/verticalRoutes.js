import { getSupabase } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { loadMembers } from './teamEmails/send.js';
import { forgetCampaigns } from './campaignRoutes.js';
import { loadVerticals, forgetVerticals, VERTICALS_PENDING_ERROR, verticalsMissing } from './verticals.js';
import { loadOwners } from './owners.js';
import { latestRead } from './apolloLists.js';
import { loadChannels } from './channels.js';
import { CHANNEL_PREFIX, DIRECT_WORD } from '../../src/utils/categoryScorecard.js';
import { PLAYS, PLAY_WORD, VERTICAL_KINDS } from '../../src/constants/verticals.js';
import { ALL_VERTICALS } from '../../src/constants/buckets.js';

// owners-and-verticals-v1 V1 - Settings › Verticals, all under /api/sales/:businessId/goals/verticals. Everyone in the
// workspace reads the list; only the workspace OWNER changes it.
//   GET   verticals                  the live rows in order, the archived ones, each with its lead (read from Owners)
//   POST  verticals/plan             { op, ... } -> what WOULD change, as the confirm card says it. Nothing is written.
//   POST  verticals/act              the plan's `confirm` body (it carries expect) -> the write: one row set, one event
//   POST  verticals/events/:id/undo  puts back what that change replaced (refused when it changed again since)
// op: create { label, short_code?, kind, play?, promise?, fit?, rules? } · edit { key, any of those } · archive { key } ·
//     restore { key } · reorder { key, to } (to = its new place among the live rows, from 0).
// category-scorecard-v1 Stage 3: an edit also carries apollo_label_ids (the Apollo account lists the row reads, each one
// of the last lists read; their names are kept beside them), lives_via_channel and lives_basis - same plan, act, undo.
// Stage 4b: an edit also carries channel_key - the channel the vertical's companies count under (a live sales_channels
// row, or empty). The employer channels are one family split by headcount, so any of them is stored as the default
// band's key and offered once, as "Direct employers". A vertical's key never starts with 'ch_' (a channel's prefix).
// A KEY is made from the label once and never changes. A vertical is archived, never deleted: its records, campaigns
// and plan lines keep the key and read "archived: <label>". A code that is typed here is Prospector's own
// (code_source 'prospector') until the Apollo standard lists it. Every write drops the loader's table and the
// campaign board, so the next read of anything sees it.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const VERTICAL_OPS = ['create', 'edit', 'archive', 'restore', 'reorder'];
export const LABEL_MAX = 60, RULE_MAX = 60, RULE_TEXT_MAX = 80;
const KEY = /^[a-z][a-z0-9_]{1,39}$/, RESERVED = ['all', 'employer', 'partner', 'other'], CODE = /^[A-Z]{2,4}$/;
const SIDES = ['any', 'employer', 'partner'], RULE_KEYS = ['industries', 'naics', 'name'];
const FIELDS = ['label', 'short_code', 'code_source', 'kind', 'play', 'promise', 'fit', 'rules', 'apollo_label_ids', 'apollo_label_names', 'lives_via_channel', 'lives_basis', 'channel_key'];
export const LISTS_MAX = 20, BASIS_MAX = 140;
const KIND_WORD = { employer: 'Employer', partner: 'Partner' };
const FIELD_WORD = { label: 'label', short_code: 'code', kind: 'kind', play: 'play', promise: 'promise', fit: 'fit', rules: 'rules', apollo_label_names: 'Apollo lists', lives_via_channel: 'lives via channel', lives_basis: 'lives basis', channel_key: 'channel' };

export const keyOf = label => String(label || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'v_$1').slice(0, 40).replace(/_+$/, '');
const usable = f => { try { return !!new RegExp(f); } catch { return false; } };
// jsonb hands an object's keys back in its own order: two rule sets are the same when their sorted forms are.
const stable = v => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));
const same = (a, b) => stable(a) === stable(b);
const pick = r => Object.fromEntries(FIELDS.map(f => [f, f === 'rules' ? cleanRules(r.rules).rules : f.startsWith('apollo_label') ? r[f] || [] : r[f] ?? null]));
export const rulesCount = rules => { const n = k => SIDES.reduce((s, side) => s + (rules?.[k]?.[side]?.length || 0), 0); return { industries: n('industries'), naics: n('naics'), words: n('name') }; };

// { industries, naics, name } each { any?, employer?, partner? } of strings -> the same with empty sides dropped.
function cleanRules(raw) {
  if (raw == null) return { rules: { industries: {}, naics: {}, name: {} } };
  if (typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !RULE_KEYS.includes(k))) return { error: `rules holds ${RULE_KEYS.join(', ')}` };
  const out = {};
  for (const k of RULE_KEYS) {
    const group = raw[k] ?? {};
    if (typeof group !== 'object' || Array.isArray(group) || Object.keys(group).some(s => !SIDES.includes(s))) return { error: `rules.${k} holds ${SIDES.join(', ')}` };
    out[k] = {};
    for (const side of SIDES) {
      if (group[side] == null) continue;
      if (!Array.isArray(group[side]) || group[side].some(x => typeof x !== 'string')) return { error: `rules.${k}.${side} is a list of text` };
      const list = [...new Set(group[side].map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean))];
      if (list.length > RULE_MAX) return { error: `rules.${k}.${side} holds at most ${RULE_MAX}` };
      const bad = list.find(x => x.length > RULE_TEXT_MAX || (k === 'naics' && !/^\d{2,6}$/.test(x)) || (k === 'name' && !usable(x)));
      if (bad != null) return { error: k === 'naics' ? `“${bad}” is not a NAICS code (2 to 6 digits)` : k === 'name' ? `“${bad.slice(0, 40)}” is not a word or pattern that can be read` : `An industry is at most ${RULE_TEXT_MAX} characters` };
      if (list.length) out[k][side] = list;
    }
  }
  return { rules: out };
}

// What was sent, checked: -> { error } | { fields }. Only the keys that were sent come back (an edit is partial).
export function readVertical(body, { partial = false } = {}) {
  const out = {};
  if (!partial || 'label' in body) {
    const label = typeof body.label === 'string' ? body.label.replace(/\s+/g, ' ').trim() : '';
    if (!label || label.length > LABEL_MAX) return { error: `A vertical's label is 1 to ${LABEL_MAX} characters` };
    out.label = label;
  }
  if ('short_code' in body) {
    const code = body.short_code == null || body.short_code === '' ? null : String(body.short_code).trim().toUpperCase();
    if (code != null && (!CODE.test(code) || code === ALL_VERTICALS)) return { error: `A code is 2 to 4 letters, and not ${ALL_VERTICALS} (that is every vertical)` };
    out.short_code = code;
  }
  if (!partial || 'kind' in body) { if (!VERTICAL_KINDS.includes(body.kind)) return { error: `kind must be one of ${VERTICAL_KINDS.join(', ')}` }; out.kind = body.kind; }
  if ('play' in body) { if (body.play != null && !PLAYS.includes(body.play)) return { error: `play must be one of ${PLAYS.join(', ')}, or empty` }; out.play = body.play ?? null; }
  for (const k of ['promise', 'fit']) if (k in body) { if (body[k] != null && !(Number.isInteger(body[k]) && body[k] >= 1 && body[k] <= 5)) return { error: `${k} is a whole number from 1 to 5, or empty` }; out[k] = body[k] ?? null; }
  if ('rules' in body) { const r = cleanRules(body.rules); if (r.error) return { error: r.error }; out.rules = r.rules; }
  if ('apollo_label_ids' in body) {
    const ids = body.apollo_label_ids;
    if (!Array.isArray(ids) || ids.some(x => typeof x !== 'string' || !x.trim() || x.length > 80)) return { error: 'apollo_label_ids is a list of Apollo list ids' };
    out.apollo_label_ids = [...new Set(ids.map(x => x.trim()))];
    if (out.apollo_label_ids.length > LISTS_MAX) return { error: `A vertical reads at most ${LISTS_MAX} Apollo lists` };
  }
  if ('lives_via_channel' in body) {
    const v = body.lives_via_channel;
    if (v != null && !(typeof v === 'number' && Number.isFinite(v) && v >= 0)) return { error: 'Lives via channel is a number of 0 or more, or empty' };
    out.lives_via_channel = v ?? null;
  }
  if ('lives_basis' in body) {
    const t = body.lives_basis == null ? '' : typeof body.lives_basis === 'string' ? body.lives_basis.replace(/\s+/g, ' ').trim() : null;
    if (t == null || t.length > BASIS_MAX) return { error: `The lives basis is at most ${BASIS_MAX} characters` };
    out.lives_basis = t || null;
  }
  if ('channel_key' in body) {
    if (body.channel_key != null && body.channel_key !== '' && typeof body.channel_key !== 'string') return { error: 'channel_key is a channel of this workspace, or empty' };
    out.channel_key = body.channel_key || null;
  }
  return { fields: out };
}
// The channels a vertical can point at: the employer family once (stored as its default band), then each partner channel.
export function channelOptions(C) {
  const direct = C.defaultBand || C.employers[0] || null;
  return [...(direct ? [{ value: direct.key, label: DIRECT_WORD, keys: C.employers.map(r => r.key) }] : []), ...C.live.filter(r => r.kind === 'partner').map(r => ({ value: r.key, label: r.name, keys: [r.key] }))];
}

async function board(supabase, businessId) {
  forgetVerticals(supabase, businessId);
  const table = await loadVerticals(supabase, businessId);
  return { table, rows: table.rows, live: table.live };
}
const said = v => (v == null || v === '' ? 'not set' : v);
const fieldWords = (f, v) => (f === 'apollo_label_names' ? (v?.length ? v.join(', ') : 'none') : f === 'lives_via_channel' ? (v == null ? 'not set' : Number(v).toLocaleString('en-US')) : f === 'kind' ? KIND_WORD[v] : f === 'play' ? (v ? PLAY_WORD[v] : 'not set') : f === 'rules' ? (() => { const c = rulesCount(v); return `${c.industries} industries · ${c.naics} NAICS · ${c.words} words`; })() : said(v));

// -> { error } | { op, row, before, after, unchanged, text, lines, expect }
async function resolve(supabase, businessId, body) {
  const op = body?.op;
  if (!VERTICAL_OPS.includes(op)) return { error: reply(400, { error: `op must be one of ${VERTICAL_OPS.join(', ')}` }) };
  const b = await board(supabase, businessId);
  if (b.rows.some(r => !r.id)) return { error: reply(503, { error: VERTICALS_PENDING_ERROR, migration_pending: true }) };
  const codeTaken = (code, exceptKey) => code && b.rows.find(r => r.short_code === code && r.key !== exceptKey);
  const labelTaken = (label, exceptKey) => b.rows.find(r => r.label.toLowerCase() === label.toLowerCase() && r.key !== exceptKey);
  const clash = (f, exceptKey) => {
    const c = 'short_code' in f && codeTaken(f.short_code, exceptKey), l = 'label' in f && labelTaken(f.label, exceptKey);
    return c ? `${f.short_code} is ${c.archived ? 'the archived ' : ''}${c.label}'s code` : l ? `${l.label} is already a vertical${l.archived ? ' (archived - bring it back instead)' : ''}` : null;
  };
  if (op === 'create') {
    const f = readVertical(body);
    if (f.error) return { error: reply(400, { error: f.error }) };
    const key = keyOf(f.fields.label);
    if (key.startsWith(CHANNEL_PREFIX)) return { error: reply(400, { error: `A vertical's key cannot start with ${CHANNEL_PREFIX} (that marks a channel) - word the label differently` }) };
    if (!KEY.test(key) || RESERVED.includes(key)) return { error: reply(400, { error: 'That label makes no usable key - start it with a letter, and not All, Employer, Partner or Other' }) };
    const twin = b.rows.find(r => r.key === key), taken = twin ? `${twin.label} already holds the key ${key}${twin.archived ? ' (archived - bring it back instead)' : ''}` : clash(f.fields, null);
    if (taken) return { error: reply(409, { error: taken }) };
    const after = { label: f.fields.label, short_code: f.fields.short_code ?? null, code_source: 'prospector', kind: f.fields.kind, play: f.fields.play ?? null, promise: f.fields.promise ?? null, fit: f.fields.fit ?? null, rules: f.fields.rules || cleanRules(null).rules };
    return { op, b, row: null, key, before: {}, after, unchanged: false, expect: null, text: `Add the vertical ${after.label}?`,
      lines: [`key ${key} · never changes`, `${KIND_WORD[after.kind]}${after.short_code ? ` · code ${after.short_code}` : ' · no code'}`, 'It joins every list that reads verticals: the Funnel, the Plan, campaigns, the context segments.'] };
  }
  const row = b.rows.find(r => r.key === body.key);
  if (!row) return { error: reply(404, { error: 'That vertical is not on the list - reload' }) };
  const before = pick(row);
  if (op === 'edit') {
    if (row.archived) return { error: reply(409, { error: 'An archived vertical is brought back before it is edited' }) };
    const f = readVertical(body, { partial: true });
    if (f.error) return { error: reply(400, { error: f.error }) };
    const taken = clash(f.fields, row.key);
    if (taken) return { error: reply(409, { error: taken }) };
    if ('apollo_label_ids' in f.fields) {
      // A list is picked from the last lists read; one the row already reads keeps the name it was stored with.
      const read = new Map(((await latestRead(supabase, businessId))?.after?.labels || []).map(l => [l.id, l.name]));
      const held = new Map(before.apollo_label_ids.map((id, i) => [id, before.apollo_label_names[i] || '']));
      const unknown = f.fields.apollo_label_ids.find(id => !read.has(id) && !held.has(id));
      if (unknown) return { error: reply(400, { error: 'That list is not among the Apollo lists last read - read the Apollo lists again' }) };
      f.fields.apollo_label_names = f.fields.apollo_label_ids.map(id => read.get(id) ?? held.get(id));
    }
    let channelWord = null;
    if ('channel_key' in f.fields) {
      const options = channelOptions(await loadChannels(supabase, businessId)), hit = f.fields.channel_key ? options.find(o => o.keys.includes(f.fields.channel_key)) : null;
      if (f.fields.channel_key && !hit) return { error: reply(400, { error: 'That channel is not on Settings › Plan › Channels - reload' }) };
      f.fields.channel_key = hit ? hit.value : null;
      channelWord = key => (key ? options.find(o => o.keys.includes(key))?.label || 'an archived channel' : 'not set');
    }
    const after = { ...before, ...f.fields };
    if ('short_code' in f.fields && f.fields.short_code !== before.short_code) after.code_source = 'prospector';
    const moved = FIELDS.filter(k => k !== 'code_source' && !same(before[k], after[k]));
    return { op, b, row, before, after, unchanged: !moved.length, expect: row.updated_at, text: `Save ${row.label}?`, lines: moved.filter(k => FIELD_WORD[k]).map(k => `${FIELD_WORD[k]}: ${k === 'channel_key' ? channelWord(before[k]) : fieldWords(k, before[k])} → ${k === 'channel_key' ? channelWord(after[k]) : fieldWords(k, after[k])}`) };
  }
  if (op === 'archive' || op === 'restore') {
    if ((op === 'archive') === row.archived) return { error: reply(409, { error: `${row.label} is ${row.archived ? 'already archived' : 'not archived'}` }) };
    return { op, b, row, before: { archived: row.archived }, after: { archived: !row.archived }, unchanged: false, expect: row.updated_at,
      text: op === 'archive' ? `Archive ${row.label}?` : `Bring ${row.label} back?`,
      lines: op === 'archive' ? [`Its records, campaigns and plan lines stay, filed as “archived: ${row.label}”.`, 'No rule of it files anything new, and no list offers it. You can bring it back.'] : ['It returns to the end of the list; its rules file companies and sequences again.'] };
  }
  if (row.archived) return { error: reply(409, { error: 'An archived vertical has no place in the order' }) };
  const order = b.live.map(r => r.key), to = body.to;
  if (!Number.isInteger(to) || to < 0 || to >= order.length) return { error: reply(400, { error: `to is a place from 0 to ${order.length - 1}` }) };
  const next = order.filter(k => k !== row.key);
  next.splice(to, 0, row.key);
  return { op, b, row, before: { order }, after: { order: next }, unchanged: same(order, next), expect: order, text: `Move ${row.label} to place ${to + 1} of ${order.length}?`, lines: ['Every list of verticals follows this order.'] };
}

// POST verticals/plan.
export async function planVertical(supabase, { businessId, body = {} }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  const sent = Object.fromEntries(Object.entries(body).filter(([k]) => ['op', 'key', 'to', 'label', 'short_code', 'kind', 'play', 'promise', 'fit', 'rules', 'apollo_label_ids', 'lives_via_channel', 'lives_basis', 'channel_key'].includes(k)));
  return reply(200, { op: p.op, text: p.text, lines: p.lines, key: p.row?.key || p.key, unchanged: p.unchanged, confirm: { ...sent, expect: p.expect } });
}

const columns = f => Object.fromEntries(Object.entries(f).map(([k, v]) => [k === 'rules' ? 'rules_json' : k, v]));
const logEvent = async (supabase, { businessId, verticalId, kind, before, after, userId, at, undoOf = null }) => must(await supabase.from('sales_vertical_events')
  .insert({ business_id: businessId, vertical_id: verticalId, kind, before, after, by_user: userId, origin: 'manual', at, ...(undoOf ? { undo_of: undoOf } : {}) }).select('id, kind, at').single());
const forget = (supabase, businessId) => { forgetVerticals(supabase, businessId); forgetCampaigns(businessId); };
// Live rows take 0..n in the order given; the archived ones keep theirs after them.
async function writeOrder(supabase, businessId, b, order, at) {
  for (const [i, key] of order.entries()) { const r = b.rows.find(x => x.key === key); if (r.sort !== i) must(await supabase.from('sales_verticals').update({ sort: i, updated_at: at }).eq('business_id', businessId).eq('id', r.id).select('id')); }
}
const doneWords = (p, label) => ({ create: `${label} added.`, edit: `${label} saved.`, archive: `${label} archived.`, restore: `${label} is back.`, reorder: `${label} moved.` }[p.op]);

// POST verticals/act { ...the plan's confirm }.
export async function actVertical(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  const at = new Date(now).toISOString();
  if (p.op === 'create') {
    const sort = Math.max(-1, ...p.b.rows.map(r => r.sort)) + 1;
    const row = must(await supabase.from('sales_verticals').insert({ business_id: businessId, key: p.key, ...columns(p.after), sort, created_by: userId, created_at: at, updated_at: at }).select('id, key, label').single());
    forget(supabase, businessId);
    return reply(201, { done: doneWords(p, row.label), key: row.key, event: await logEvent(supabase, { businessId, verticalId: row.id, kind: 'create', before: {}, after: { key: row.key, ...p.after }, userId, at }) });
  }
  if (!('expect' in body)) return reply(400, { error: 'send expect: what verticals/plan returned' });
  const moved = p.op === 'reorder' ? !same(body.expect, p.before.order) : body.expect !== p.row.updated_at;
  if (moved) return reply(409, { error: `${p.row.label} changed since you looked - reload` });
  if (p.unchanged) return reply(200, { unchanged: true, key: p.row.key });
  if (p.op === 'reorder') await writeOrder(supabase, businessId, p.b, p.after.order, at);
  else if (p.op === 'edit') { const set = Object.fromEntries(FIELDS.filter(k => !same(p.before[k], p.after[k])).map(k => [k, p.after[k]])); p.before = Object.fromEntries(Object.keys(set).map(k => [k, p.before[k]])); p.after = set; must(await supabase.from('sales_verticals').update({ ...columns(set), updated_at: at }).eq('business_id', businessId).eq('id', p.row.id).select('id')); }
  else must(await supabase.from('sales_verticals').update({ archived_at: p.op === 'archive' ? at : null, ...(p.op === 'restore' ? { sort: Math.max(-1, ...p.b.rows.map(r => r.sort)) + 1 } : {}), updated_at: at }).eq('business_id', businessId).eq('id', p.row.id).select('id'));
  forget(supabase, businessId);
  return reply(200, { done: doneWords(p, p.after.label || p.row.label), key: p.row.key, event: await logEvent(supabase, { businessId, verticalId: p.row.id, kind: p.op, before: p.before, after: p.after, userId, at }) });
}

// POST verticals/events/:id/undo. A created vertical is archived (never deleted); an edit, an archive, a bring-back and
// a move are put back - each only while the row still reads what that change left.
export async function undoVerticalEvent(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_vertical_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev) return reply(404, { error: 'event not found' });
  if (['undo', 'default'].includes(ev.kind)) return reply(409, { error: 'Only a change is taken back here' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  const b = await board(supabase, businessId), row = b.rows.find(r => r.id === ev.vertical_id);
  if (!row) return reply(404, { error: 'That vertical is not on the list - reload' });
  const again = reply(409, { error: 'This changed again since - nothing was undone' }), at = new Date(now).toISOString(), cur = pick(row);
  let before, after;
  if (ev.kind === 'reorder') {
    const order = b.live.map(r => r.key);
    if (!same(order, ev.after.order) || ev.before.order.some(k => !order.includes(k)) || ev.before.order.length !== order.length) return again;
    await writeOrder(supabase, businessId, b, ev.before.order, at);
    [before, after] = [{ order }, { order: ev.before.order }];
  } else if (ev.kind === 'edit') {
    if (Object.entries(ev.after).some(([k, v]) => !same(cur[k], v)) || row.archived) return again;
    must(await supabase.from('sales_verticals').update({ ...columns(ev.before), updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
    [before, after] = [ev.after, ev.before];
  } else {
    const wasArchived = ev.kind === 'archive';
    if (row.archived !== wasArchived) return again;
    must(await supabase.from('sales_verticals').update({ archived_at: wasArchived ? null : at, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
    [before, after] = [{ archived: wasArchived }, { archived: !wasArchived }];
  }
  must(await supabase.from('sales_vertical_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  forget(supabase, businessId);
  return reply(200, { undone: ev.id, key: row.key, event: await logEvent(supabase, { businessId, verticalId: row.id, kind: 'undo', before, after, userId, at, undoOf: ev.id }) });
}

// GET verticals.
export async function listVerticals(supabase, businessId, { canEdit = false } = {}) {
  const [o, members, C] = await Promise.all([loadOwners(supabase, businessId), loadMembers(supabase, businessId), loadChannels(supabase, businessId)]);
  const channels = channelOptions(C);
  const names = new Map(members.map(m => [m.userId, m.firstName || 'A member']));
  const out = r => { const lead = r.id ? o.byVertical.get(r.id)?.lead || null : null; return { id: r.id || null, key: r.key, label: r.label, short_code: r.short_code || null, code_source: r.code_source, kind: r.kind, play: r.play, promise: r.promise, fit: r.fit, rules: r.rules, rules_count: rulesCount(r.rules), apollo_label_ids: r.apollo_label_ids || [], apollo_label_names: r.apollo_label_names || [], lives_via_channel: r.lives_via_channel ?? null, lives_basis: r.lives_basis ?? null, channel_key: r.channel_key || null, channel: channels.find(c => c.keys.includes(r.channel_key))?.value || null, lead: lead ? { id: lead, name: names.get(lead) || 'A former member' } : null, stamp: r.updated_at || null }; };
  const live = o.verticals.live.map(out);
  return reply(200, { can_edit: canEdit && live.every(r => r.id), migration_pending: live.some(r => !r.id), verticals: live, archived: o.verticals.rows.filter(r => r.archived).map(out),
    channels: channels.map(({ value, label }) => ({ value, label })),
    plays: PLAYS.map(id => ({ id, word: PLAY_WORD[id] })), kinds: VERTICAL_KINDS.map(id => ({ id, word: KIND_WORD[id] })),
    counts: { live: live.length, codes: live.filter(r => r.short_code).length, no_lead: live.filter(r => !r.lead).length, not_standard: live.filter(r => r.short_code && r.code_source === 'prospector').length } });
}

const send = (res, r) => res.status(r.status).json(r.body);
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: verticalsMissing(e) ? VERTICALS_PENDING_ERROR : e.message }); } };
const ownerOnly = fn => guard(req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'Only the workspace owner changes the verticals' })));
export const listVerticalsRoute = guard(req => listVerticals(getSupabase(), req.params.businessId, { canEdit: hasRole(req, req.params.businessId, 'owner') }));
export const planVerticalRoute = ownerOnly(req => planVertical(getSupabase(), who(req)));
export const actVerticalRoute = ownerOnly(req => actVertical(getSupabase(), who(req)));
export const undoVerticalEventRoute = ownerOnly(req => undoVerticalEvent(getSupabase(), { ...who(req), eventId: req.params.id }));
