import { randomUUID, createHash } from 'node:crypto';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { loadMembers } from './teamEmails/send.js';
import { writeSettings, SETTINGS_TABLE } from './settingsEvents.js';
import { pendingError } from './weeklyTargets.js';
import { thenRegenerate } from './goalsEngine.js';
import { loadChannels } from './channels.js';
import { planChannel, actChannel, undoChannelEvent } from './channelRoutes.js';
import { SCORECARD_ROWS, SCORECARD_DEFAULTS, scorecardSettings, scorecardPairError } from '../../src/utils/weeklyTargets.js';
import { GOAL_SETTING_ROWS, GOAL_KEYS, SCORECARD_INPUT_KEYS, SCORECARD_DEFAULT_BASIS, goalRow, goalValueError, basisError, shapeError, goalWord, readSettingsFile } from '../../src/utils/goalSettings.js';

// goals-loop-v1 Stage 2 - Settings › Plan "Goal settings": the owner-typed inputs the regenerator reads
// (sales_goal_settings, one row per key; no row or a null value = not set). NOTHING IS SEEDED.
//   GET  goals/goal-settings                             (Viewer) every key: value, basis, when and who; the four
//                                                        scorecard inputs as they stand; the last import and regeneration
//   PUT  goals/goal-settings { key, value, basis }       (Owner)  one key and ONE 'set' event; null = not set
//   POST goals/goal-settings/events/:id/undo             (Owner)  that save, while the key still reads what it wrote
//   POST goals/goal-settings/import/plan { yaml, filename }   (Owner) every key and value the file would set. No write.
//   POST goals/goal-settings/import/act  the plan's `confirm`  (Owner) the rows, one 'set' event a key under ONE batch
//                                                        id, and ONE 'settings_import' row in sales_weekly_events
//   POST goals/goal-settings/import/events/:id/undo      (Owner)  the whole import back, as one
// A file's senders, caps, cap date, green / amber and pace weeks are the scorecard_* columns on sales_settings: the
// import writes them through writeSettings and its Undo puts them back with the rest.
// Its `channels:` block (rulings Dec 22 11:30, R1) creates or updates channel rows by name through the Channels page's
// own writer - never an archive - on the same card, under the same Undo. An owner is a member's first name; one that
// matches nobody is said and left empty. A new channel's key is ch_<its slug>.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_MAX = 1e5;
const column = key => `scorecard_${key}`;
const scorecardRow = key => SCORECARD_ROWS.find(r => r.key === key);
const stored = (row, v) => (v == null ? null : row.date ? String(v).slice(0, 10) : row.options ? String(v) : Number(v));
const scorecardWord = (row, v) => (v == null ? 'the default' : `${v}${row.unit === '%' ? ' %' : ''}`);

const goalRows = async (supabase, businessId) => must(await supabase.from('sales_goal_settings').select('id, key, value, basis, updated_by, updated_at').eq('business_id', businessId));
const logSetting = (supabase, rows) => supabase.from('sales_goal_setting_events').insert(rows).select('id, key').then(must);

export async function loadGoalSettings(supabase, businessId, { canEdit = false } = {}) {
  const inputs = SCORECARD_INPUT_KEYS.map(column);
  const [rows, settings, changes, weekly, members] = await Promise.all([
    goalRows(supabase, businessId),
    supabase.from(SETTINGS_TABLE).select(inputs.join(', ')).eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('sales_settings_events').select('key, actor_user_id, at').eq('business_id', businessId).eq('table_name', SETTINGS_TABLE).in('key', inputs).order('at', { ascending: false }).limit(50).then(must),
    supabase.from('sales_weekly_events').select('id, kind, detail, by_user, origin, at, undone_at').eq('business_id', businessId).in('kind', ['settings_import', 'regenerate']).order('at', { ascending: false }).limit(20).then(must),
    loadMembers(supabase, businessId),
  ]);
  const name = id => members.find(m => m.userId === id)?.firstName || (id ? 'a former member' : null);
  const by = new Map(rows.map(r => [r.key, r]));
  const last = kind => { const e = weekly.find(x => x.kind === kind); return e ? { id: e.id, at: e.at, by: e.origin === 'system' ? 'the scheduler' : name(e.by_user) || 'a member', undone: !!e.undone_at, detail: e.detail } : null; };
  return reply(200, {
    can_edit: canEdit,
    rows: GOAL_SETTING_ROWS.map(r => { const s = by.get(r.key); return { key: r.key, value: s?.value ?? null, basis: s?.basis ?? null, updated_at: s?.updated_at ?? null, by: s ? name(s.updated_by) : null }; }),
    scorecard: SCORECARD_INPUT_KEYS.map(key => {
      const row = scorecardRow(key), v = stored(row, settings?.[column(key)]), change = changes.find(c => c.key === column(key));
      return { key, name: row.name, unit: row.unit, value: v ?? SCORECARD_DEFAULTS[key], basis: v == null ? SCORECARD_DEFAULT_BASIS : 'typed on Scorecard settings', updated_at: change?.at ?? null, by: change ? name(change.actor_user_id) : null };
    }),
    last_import: last('settings_import'), last_regenerate: last('regenerate'),
  });
}

// PUT goals/goal-settings { key, value, basis }.
export async function saveGoalSetting(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const row = goalRow(body.key);
  if (!row || Object.keys(body).some(k => !['key', 'value', 'basis'].includes(k))) return reply(400, { error: 'Send one key, its value and its basis' });
  const value = body.value ?? null, basis = value == null ? null : typeof body.basis === 'string' ? body.basis.replace(/\s+/g, ' ').trim() || null : body.basis ?? null;
  const wrong = goalValueError(row, value) || basisError(basis);
  if (wrong) return reply(400, { error: `${row.name}: ${wrong}` });
  const rows = await goalRows(supabase, businessId), was = rows.find(r => r.key === row.key) || null;
  const shape = shapeError({ ...Object.fromEntries(rows.map(r => [r.key, r.value])), [row.key]: value });
  if (shape && (row.key === 'shape_start' || row.key === 'shape_end')) return reply(400, { error: `${row.name}: ${shape}` });
  if (same(was?.value, value) && same(was?.basis, basis)) return reply(200, { saved: { key: row.key, value, basis }, applied: false, event_id: null });
  const at = new Date(now).toISOString();
  must(await supabase.from('sales_goal_settings').upsert({ business_id: businessId, key: row.key, value, basis, updated_by: userId, updated_at: at }, { onConflict: 'business_id,key' }).select('id'));
  const [event] = await logSetting(supabase, [{ business_id: businessId, key: row.key, kind: 'set', old_value: was?.value ?? null, new_value: value, old_basis: was?.basis ?? null, new_basis: basis, actor_user_id: userId, origin: 'manual', at }]);
  return reply(200, { saved: { key: row.key, value, basis }, applied: true, event_id: event.id });
}

export async function undoGoalSetting(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(eventId || '')) return reply(404, { error: 'No such settings change' });
  const ev = must(await supabase.from('sales_goal_setting_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev || ev.kind !== 'set') return reply(404, { error: 'No such settings change' });
  if (ev.batch_id) return reply(409, { error: 'That value came with an import: undo the import' });
  if (ev.undone_at) return reply(409, { error: 'That change is already undone' });
  const row = (await goalRows(supabase, businessId)).find(r => r.key === ev.key) || null;
  if (!same(row?.value, ev.new_value) || !same(row?.basis, ev.new_basis)) return reply(409, { error: 'The value has changed since; nothing was undone' });
  const at = new Date(now).toISOString();
  must(await supabase.from('sales_goal_settings').upsert({ business_id: businessId, key: ev.key, value: ev.old_value ?? null, basis: ev.old_basis ?? null, updated_by: userId, updated_at: at }, { onConflict: 'business_id,key' }).select('id'));
  must(await supabase.from('sales_goal_setting_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  await logSetting(supabase, [{ business_id: businessId, key: ev.key, kind: 'undo', old_value: ev.new_value ?? null, new_value: ev.old_value ?? null, old_basis: ev.new_basis ?? null, new_basis: ev.old_basis ?? null, actor_user_id: userId, origin: 'manual', at, undo_of: ev.id }]);
  return reply(200, { undone: ev.id, key: ev.key, value: ev.old_value ?? null });
}

const COPIED = ['name', 'headcount_min', 'headcount_max', 'default_band', 'share', 'deal_size', 'meetings_per_week', 'counts_as', 'lives_via_channel', 'status', 'eoy_goal_count', 'eoy_goal_label'];
// The file's channels as the Channels writer's own bodies, parents first. -> { error } | { plans, notes }
async function channelPlans(supabase, businessId, list) {
  if (!list.length) return { plans: [], notes: [] };
  const [C, members] = await Promise.all([loadChannels(supabase, businessId), loadMembers(supabase, businessId)]);
  const inFile = new Map(list.map(c => [c.slug, c])), notes = [], plans = [];
  const find = c => (c.name ? C.live.find(r => r.name.toLowerCase() === String(c.name).toLowerCase()) : null) || C.byKey.get(`ch_${c.slug}`) || null;
  const twice = list.map(c => String(c.name || '').toLowerCase()).filter(Boolean).find((x, i, all) => all.indexOf(x) !== i);
  if (twice) return { error: `channels: ${twice} is named twice` };
  for (const c of [...list].sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0))) {
    const row = find(c), at = `channels.${c.slug}`;
    if (row?.archived) return { error: `${at}: ${row.name} is archived. Bring it back on Channels first` };
    if (!row && !(c.name && c.kind)) return { error: `${at}: a new channel needs a name and a kind` };
    if (row && c.kind && c.kind !== row.kind) return { error: `${at}: ${row.name} keeps the kind it was made with` };
    const fields = Object.fromEntries(COPIED.filter(k => k in c).map(k => [k, c[k]]));
    if ('lives_target' in c || 'lives' in c) fields.lives_target = c.lives_target ?? c.lives;
    if ('basis' in c) fields.lives_basis = c.basis;
    if (c.owner != null) {
      const m = members.find(x => (x.firstName || '').toLowerCase() === String(c.owner).trim().toLowerCase());
      if (m) fields.owner_user_id = m.userId; else notes.push(`${c.name || row.name}: owner not matched (${c.owner}), left empty`);
    }
    let parentLater = null, under = null;
    if (c.parent != null) {
      const named = inFile.get(c.parent), parent = (named ? find(named) : null) || C.byKey.get(`ch_${c.parent}`) || null;
      if (!parent && !named) return { error: `${at}: no channel ${c.parent} to sit under` };
      if (parent) fields.parent_key = parent.key; else { parentLater = `ch_${c.parent}`; under = named.name || c.parent; }
    }
    const body = row ? { op: 'edit', key: row.key, ...fields } : { op: 'create', slug: c.slug, kind: c.kind, ...fields };
    const p = await planChannel(supabase, { businessId, body });
    if (p.status !== 200) return { error: `${at}: ${p.body.error}` };
    if (p.body.unchanged && !parentLater) continue;
    plans.push({ slug: c.slug, title: row?.name || c.name, op: body.op, body: parentLater ? { ...body, parent_key: parentLater } : body, lines: row ? p.body.lines : [`new · key ch_${c.slug}`], ...(under ? { under } : {}) });
  }
  return { plans, notes };
}

// -> { error: reply } | { goal: [{ key, value, basis, was }], scorecard: [{ key, value, was }], channels, notes, skipped, stamp }
async function resolveImport(supabase, businessId, body) {
  const { yaml, filename = null } = body;
  if (typeof yaml !== 'string' || !yaml.trim()) return { error: reply(400, { error: 'Send the file as yaml' }) };
  if (yaml.length > FILE_MAX) return { error: reply(400, { error: 'The file is over 100 KB' }) };
  if (filename != null && (typeof filename !== 'string' || filename.length > 200 || filename.includes('@'))) return { error: reply(400, { error: 'The file name is a short line with no “@”' }) };
  const read = readSettingsFile(yaml);
  if (read.error) return { error: reply(400, { error: read.error }) };
  const [rows, settings] = await Promise.all([goalRows(supabase, businessId), supabase.from(SETTINGS_TABLE).select(SCORECARD_ROWS.map(r => column(r.key)).join(', ')).eq('business_id', businessId).maybeSingle().then(must)]);
  const by = new Map(rows.map(r => [r.key, r]));
  const goal = read.settings.map(s => ({ ...s, basis: s.basis ?? by.get(s.key)?.basis ?? null, was: { value: by.get(s.key)?.value ?? null, basis: by.get(s.key)?.basis ?? null } })).filter(s => !same(s.value, s.was.value) || !same(s.basis, s.was.basis));
  const scorecard = read.scorecard.map(s => ({ ...s, was: stored(scorecardRow(s.key), settings?.[column(s.key)]) })).filter(s => !same(s.value, s.was));
  const standing = { ...Object.fromEntries(rows.map(r => [r.key, r.value])), ...Object.fromEntries(read.settings.map(s => [s.key, s.value])) };
  if (shapeError(standing)) return { error: reply(400, { error: `Shape: ${shapeError(standing)}` }) };
  const inForce = { ...scorecardSettings(settings), ...Object.fromEntries(read.scorecard.map(s => [s.key, s.value])) };
  const pair = scorecardPairError(scorecardRow('green_pct'), inForce.green_pct, inForce);
  if (pair) return { error: reply(400, { error: `Green and amber: ${pair}` }) };
  const ch = await channelPlans(supabase, businessId, read.channels);
  if (ch.error) return { error: reply(400, { error: ch.error }) };
  const stamp = createHash('sha1').update(JSON.stringify([goal.map(s => [s.key, s.value, s.basis, s.was]), scorecard.map(s => [s.key, s.value, s.was]), ch.plans.map(c => c.body)])).digest('hex').slice(0, 16);
  return { goal, scorecard, channels: ch.plans, notes: ch.notes, skipped: read.skipped, named: read.settings.length + read.scorecard.length + read.channels.length, filename, stamp };
}

export async function planImport(supabase, { businessId, body = {} }) {
  const p = await resolveImport(supabase, businessId, body);
  if (p.error) return p.error;
  const count = p.goal.length + p.scorecard.length, all = count + p.channels.length;
  const what = [count ? `${count} setting${count === 1 ? '' : 's'}` : null, p.channels.length ? `${p.channels.length} channel${p.channels.length === 1 ? '' : 's'}` : null].filter(Boolean).join(' and ');
  return reply(200, {
    unchanged: !all, keys: count, named: p.named,
    text: all ? `Set ${what} from ${p.filename || 'the file'}?` : 'Nothing to change: everything in the file is already typed as it says.',
    channels: p.channels.map(c => ({ slug: c.slug, title: c.title, op: c.op, lines: [...c.lines, ...(c.under ? [`under: ${c.under}`] : [])] })), notes: p.notes,
    rows: [
      ...p.goal.map(s => ({ key: s.key, title: goalRow(s.key).name, group: goalRow(s.key).group, from: goalWord(goalRow(s.key), s.was.value), to: goalWord(goalRow(s.key), s.value), basis: s.basis })),
      ...p.scorecard.map(s => ({ key: column(s.key), title: scorecardRow(s.key).name, group: 'Scorecard settings', from: scorecardWord(scorecardRow(s.key), s.was), to: scorecardWord(scorecardRow(s.key), s.value), basis: null })),
    ],
    skipped: p.skipped, confirm: { yaml: body.yaml, filename: p.filename, expect: p.stamp },
  });
}

export async function actImport(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const p = await resolveImport(supabase, businessId, body);
  if (p.error) return p.error;
  if (body.expect !== p.stamp) return reply(409, { error: 'The settings changed since you looked - reload' });
  if (!p.goal.length && !p.scorecard.length && !p.channels.length) return reply(200, { applied: false, nothing: 'Everything in the file is already typed as it says; nothing was written' });
  const at = new Date(now).toISOString(), batch_id = randomUUID(), channelEvents = [];
  // Channels first: a row the writer refuses takes back the ones before it, and nothing else is written.
  for (const c of p.channels) {
    const plan = await planChannel(supabase, { businessId, body: c.body });
    const r = plan.status === 200 ? await actChannel(supabase, { businessId, userId, body: plan.body.confirm, now }) : plan;
    if (r.status >= 300) {
      for (const id of [...channelEvents].reverse()) await undoChannelEvent(supabase, { businessId, userId, eventId: id, now });
      return reply(r.status, { error: `channels.${c.slug}: ${r.body.error}` });
    }
    if (r.body.event?.id) channelEvents.push(r.body.event.id);
  }
  if (p.goal.length) {
    must(await supabase.from('sales_goal_settings').upsert(p.goal.map(s => ({ business_id: businessId, key: s.key, value: s.value, basis: s.basis, updated_by: userId, updated_at: at })), { onConflict: 'business_id,key' }).select('id'));
    await logSetting(supabase, p.goal.map(s => ({ business_id: businessId, key: s.key, kind: 'set', old_value: s.was.value, new_value: s.value, old_basis: s.was.basis, new_basis: s.basis, actor_user_id: userId, origin: 'manual', batch_id, at })));
  }
  if (p.scorecard.length) await writeSettings(supabase, { businessId, userId, set: Object.fromEntries(p.scorecard.map(s => [column(s.key), s.value])) });
  const event = must(await supabase.from('sales_weekly_events').insert({
    business_id: businessId, kind: 'settings_import', by_user: userId, origin: 'manual', at,
    before: { goal: Object.fromEntries(p.goal.map(s => [s.key, s.was])), scorecard: Object.fromEntries(p.scorecard.map(s => [column(s.key), s.was])) },
    after: { goal: Object.fromEntries(p.goal.map(s => [s.key, { value: s.value, basis: s.basis }])), scorecard: Object.fromEntries(p.scorecard.map(s => [column(s.key), s.value])) },
    detail: { file: p.filename, keys: p.goal.length + p.scorecard.length, channels: p.channels.map(c => c.title), channel_events: channelEvents, notes: p.notes, batch_id, skipped: p.skipped.map(s => s.name) },
  }).select('id, kind, at').single());
  const count = p.goal.length + p.scorecard.length;
  return reply(200, { applied: true, keys: count, channels: p.channels.length, notes: p.notes, done: `${count} setting${count === 1 ? '' : 's'}${p.channels.length ? ` and ${p.channels.length} channel${p.channels.length === 1 ? '' : 's'}` : ''} set from ${p.filename || 'the file'}.`, event });
}

export async function undoImport(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(eventId || '')) return reply(400, { error: 'send the event id' });
  const latest = must(await supabase.from('sales_weekly_events').select('*').eq('business_id', businessId).eq('kind', 'settings_import').order('at', { ascending: false }).limit(1))[0];
  if (!latest || latest.id !== eventId) return reply(409, { error: 'Only the latest settings import can be undone' });
  if (latest.undone_at) return reply(409, { error: 'That import is already undone' });
  const before = latest.before || {}, after = latest.after || {}, cols = Object.keys(after.scorecard || {});
  const [rows, settings] = await Promise.all([goalRows(supabase, businessId), cols.length ? supabase.from(SETTINGS_TABLE).select(cols.join(', ')).eq('business_id', businessId).maybeSingle().then(must) : null]);
  const by = new Map(rows.map(r => [r.key, r]));
  const moved = Object.entries(after.goal || {}).find(([k, v]) => !same(by.get(k)?.value, v.value) || !same(by.get(k)?.basis, v.basis))?.[0]
    || cols.find(c => !same(stored(scorecardRow(c.replace(/^scorecard_/, '')), settings?.[c]), after.scorecard[c]));
  if (moved) return reply(409, { error: `${moved} has changed since the import; nothing was undone` });
  const channelEvents = latest.detail?.channel_events || [];
  if (channelEvents.length) {
    const [evs, C] = await Promise.all([supabase.from('sales_channel_events').select('id, channel_id, at, undone_at').eq('business_id', businessId).in('id', channelEvents).then(must), loadChannels(supabase, businessId)]);
    const newest = new Map();
    for (const e of evs) if (!newest.has(e.channel_id) || Date.parse(e.at) > Date.parse(newest.get(e.channel_id))) newest.set(e.channel_id, e.at);
    const stale = evs.find(e => e.undone_at) || C.rows.find(r => newest.has(r.id) && Date.parse(r.updated_at) !== Date.parse(newest.get(r.id)));
    if (stale) return reply(409, { error: `${stale.name || 'A channel'} has changed since the import; nothing was undone` });
    for (const id of [...channelEvents].reverse()) { const r = await undoChannelEvent(supabase, { businessId, userId, eventId: id, now }); if (r.status !== 200) return reply(409, { error: `A channel could not be put back (${r.body.error}); the settings were left as they are` }); }
  }
  const at = new Date(now).toISOString(), batch_id = latest.detail?.batch_id || null, keys = Object.keys(after.goal || {}).filter(k => GOAL_KEYS.includes(k));
  if (keys.length) {
    must(await supabase.from('sales_goal_settings').upsert(keys.map(k => ({ business_id: businessId, key: k, value: before.goal[k]?.value ?? null, basis: before.goal[k]?.basis ?? null, updated_by: userId, updated_at: at })), { onConflict: 'business_id,key' }).select('id'));
    if (batch_id) must(await supabase.from('sales_goal_setting_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('batch_id', batch_id).eq('kind', 'set').select('id'));
    await logSetting(supabase, keys.map(k => ({ business_id: businessId, key: k, kind: 'undo', old_value: after.goal[k].value, new_value: before.goal[k]?.value ?? null, old_basis: after.goal[k].basis ?? null, new_basis: before.goal[k]?.basis ?? null, actor_user_id: userId, origin: 'manual', batch_id, at })));
  }
  if (cols.length) await writeSettings(supabase, { businessId, userId, set: Object.fromEntries(cols.map(c => [c, before.scorecard?.[c] ?? null])) });
  must(await supabase.from('sales_weekly_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', latest.id).select('id'));
  const event = must(await supabase.from('sales_weekly_events').insert({ business_id: businessId, kind: 'undo', undo_of: latest.id, detail: { keys_restored: keys.length + cols.length, channels_restored: channelEvents.length }, by_user: userId, origin: 'manual', at }).select('id, kind, at').single());
  return reply(200, { undone: latest.id, keys: keys.length + cols.length, channels: channelEvents.length, event });
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = fn => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'The workspace owner sets the goal settings' }));
export const goalSettingsRoute = guard(req => loadGoalSettings(getSupabase(), req.params.businessId, { canEdit: hasRole(req, req.params.businessId, 'owner') }));
export const saveGoalSettingRoute = guard(ownerOnly(thenRegenerate(req => saveGoalSetting(getSupabase(), who(req)), req => req.body?.key)));
export const undoGoalSettingRoute = guard(ownerOnly(thenRegenerate(req => undoGoalSetting(getSupabase(), { ...who(req), eventId: req.params.id }), (_req, r) => `${r.body.key} (undo)`)));
export const planImportRoute = guard(ownerOnly(req => planImport(getSupabase(), who(req))));
export const actImportRoute = guard(ownerOnly(thenRegenerate(req => actImport(getSupabase(), who(req)), () => 'settings import')));
export const undoImportRoute = guard(ownerOnly(thenRegenerate(req => undoImport(getSupabase(), { ...who(req), eventId: req.params.id }), () => 'settings import (undo)')));
