import { randomUUID } from 'crypto';
import { getSupabase } from './goalsShared.js';
import { normName } from './normName.js';
import { laDateString } from './laDate.js';
import { cleanText } from './scrubText.js';
import { todoOn } from './companyPanel.js';
import { undoTodoBatch } from './todoWrite.js';
import { parseThread, sameName, manualTurns, classOf, asksForTime, noteOf, nextBusinessDay, REPLY_CLASSES, UNPARSABLE } from './linkedinThread.js';

// FIX linkedin-log-v1 L2 - the ONE writer of a pasted LinkedIn thread. planLinkedin reads the paste and says what it
// would file; fileLinkedin files exactly that as one batch; undoLinkedin takes the batch back.
//   every turn        one sales_person_events row, kind 'touch', at = the turn's moment,
//                     after = { channel: 'linkedin', direction: 'out' | 'in', record, recorded_at } - no text, no link
//   every turn of theirs  also one sales_linkedin_replies row: class by its words, note through the PII guard
//   the profile link  written to the person only when the person has none
//   one to-do         "Reply with dates" for the pasting member, due the next working day, when a positive reply asks
//                     for a time
// A turn already filed (same person, moment and direction) is skipped, so the same thread pasted twice files once.
// Undo: touch events are stamped undone with an 'undo' row (events are never deleted), the reply rows are deleted, the
// to-do is dropped by its own writer, a profile link this batch wrote is cleared.
export const UNDO_WINDOW_MS = 2 * 60e3; // the screen shows 15 s; the slack covers slow networks
export const TEXT_MAX = 20000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^(prospect|person|contact):(.+)$/;
const ORIGINS = ['manual', 'scout'];
const REPLY_COLS = 'id, person_key, company_key, replied_at, class, note, source, batch_id, created_by, created_at';

export class LinkedinError extends Error {
  constructor(message, status = 400, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}
const must = r => { if (r.error) throw new LinkedinError(r.error.message, 500); return r.data; };

const PEOPLE = {
  prospect: { table: 'sales_prospect_state', idCol: 'contact_id', cols: 'contact_id, name, company, opportunity_id, goal_id, linkedin_url' },
  person: { table: 'sales_people', idCol: 'id', cols: 'id, name, company_type, opportunity_id, target_id, company_name, linkedin_url, archived_at', uuid: true },
  contact: { table: 'partner_contacts', idCol: 'id', cols: 'id, name, goal_id, linkedin_url', uuid: true },
};
const RECORDS = { employer: ['sales_opportunities', 'organization'], target: ['sales_targets', 'name'], partner: ['sales_goals', 'name'] };

// -> { key, table, idCol, id, name, has_profile, company: { type, id, name, key } | null } | null
export async function loadLinkedinPerson(supabase, businessId, personKey) {
  const m = KEY.exec(String(personKey || ''));
  if (!m || String(personKey).length > 200) return null;
  const t = PEOPLE[m[1]];
  if (t.uuid && !UUID.test(m[2])) return null;
  const row = must(await supabase.from(t.table).select(t.cols).eq('business_id', businessId).eq(t.idCol, m[2]).maybeSingle());
  if (!row || row.archived_at) return null;
  const ref = m[1] === 'contact' ? { type: 'partner', id: row.goal_id }
    : m[1] === 'prospect' ? (row.opportunity_id ? { type: 'employer', id: row.opportunity_id } : row.goal_id ? { type: 'partner', id: row.goal_id } : null)
      : row.company_type === 'employer' && row.opportunity_id ? { type: 'employer', id: row.opportunity_id } : row.target_id ? { type: 'target', id: row.target_id } : null;
  let company = null;
  if (ref?.id) {
    const [table, nameCol] = RECORDS[ref.type];
    const rec = must(await supabase.from(table).select(`id, ${nameCol}`).eq('business_id', businessId).eq('id', ref.id).maybeSingle());
    if (rec) company = { type: ref.type, id: rec.id, name: cleanText(rec[nameCol], 160), key: `${ref.type}:${rec.id}` };
  }
  const loose = row.company || row.company_name || null;
  if (!company && loose && normName(loose)) company = { type: null, id: null, name: cleanText(loose, 160), key: `name:${normName(loose)}`.slice(0, 200).replace(/@/g, '') };
  return { key: `${m[1]}:${m[2]}`, table: t.table, idCol: t.idCol, id: m[2], name: cleanText(row.name || '', 120) || 'this person', has_profile: !!row.linkedin_url, company };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const touchKey = (when, direction) => `${new Date(when).toISOString()}|${direction}`;

// input = { text } (the paste) | { manual: [{ who, date, note }] } (the fields by hand).
// -> { ok: false, reason } | { ok: true, person, company, thread_name, name_differs, turns, counts, todo, profile, title }
export async function planLinkedin(supabase, { businessId, personKey, input, actor = null, now = new Date() }) {
  const person = await loadLinkedinPerson(supabase, businessId, personKey);
  if (!person) throw new LinkedinError('person not found', 404);
  let read;
  if (Array.isArray(input?.manual)) read = manualTurns(input.manual, { now });
  else {
    if (typeof input?.text !== 'string' || !input.text.trim()) return { ok: false, reason: UNPARSABLE };
    if (input.text.length > TEXT_MAX) return { ok: false, reason: 'That paste is too long — paste the one thread.' };
    const profile = actor ? must(await supabase.from('profiles').select('id, display_name').eq('id', actor).maybeSingle()) : null;
    read = parseThread(input.text, { usName: profile?.display_name || '', now });
  }
  if (!read.ok) return { ok: false, reason: read.reason };
  const [events, replies] = await Promise.all([
    supabase.from('sales_person_events').select('id, at, after, undone_at').eq('business_id', businessId).eq('person_key', person.key).eq('kind', 'touch').then(must),
    supabase.from('sales_linkedin_replies').select('id, replied_at').eq('business_id', businessId).eq('person_key', person.key).then(must),
  ]);
  const filed = new Set(events.filter(e => !e.undone_at).map(e => touchKey(e.at, e.after?.direction)));
  const replied = new Set(replies.map(r => new Date(r.replied_at).toISOString()));
  const turns = read.turns.map(t => {
    const direction = t.who === 'us' ? 'out' : 'in';
    const base = { who: t.who, direction, when: t.when, day: laDateString(new Date(t.when)), already: filed.has(touchKey(t.when, direction)) };
    return t.who === 'us' ? base : { ...base, class: classOf(t.text), note: noteOf(t.text), asks_for_time: asksForTime(t.text), reply_filed: replied.has(t.when) };
  });
  const fresh = turns.filter(t => !t.already);
  const freshReplies = turns.filter(t => t.who === 'them' && !t.reply_filed);
  const at = person.company ? ` at ${person.company.name}` : '';
  const todo = freshReplies.some(t => t.class === 'positive' && t.asks_for_time)
    ? { text: `Reply with dates — ${person.name}${person.company ? `, ${person.company.name}` : ''}`, due: nextBusinessDay(laDateString(now)) } : null;
  const counts = { touches: fresh.length, replies: freshReplies.length, skipped: turns.length - fresh.length };
  return {
    ok: true, person: { key: person.key, name: person.name }, company: person.company ? { key: person.company.key, name: person.company.name } : null,
    thread_name: read.them, name_differs: !!read.them && !sameName(read.them, person.name),
    turns, counts, todo, profile: !!read.profile && !person.has_profile,
    title: counts.touches || counts.replies
      ? `File ${plural(counts.touches, 'LinkedIn touch', 'LinkedIn touches')}${counts.replies ? ` and ${plural(counts.replies, 'reply', 'replies')}` : ''} on ${person.name}${at}? Undo for 15 s`
      : `Nothing new to file on ${person.name}${at} — this thread is already here`,
    _read: read, _person: person,
  };
}
const shown = ({ _read, _person, ...plan }) => plan;

// -> { batch_id, counts: { touches, replies, todo, profile }, text }
export async function fileLinkedin(supabase, { businessId, personKey, input, actor = null, origin = 'manual', now = new Date() }) {
  if (!ORIGINS.includes(origin)) throw new LinkedinError(`origin must be one of ${ORIGINS.join('|')}`, 400);
  const plan = await planLinkedin(supabase, { businessId, personKey, input, actor, now });
  if (!plan.ok) throw new LinkedinError(plan.reason, 400);
  if (!plan.counts.touches && !plan.counts.replies) throw new LinkedinError('This thread is already filed', 409, { code: 'filed' });
  const person = plan._person, batchId = randomUUID(), stamp = now.toISOString(), record = person.company?.key || null;
  let profileSet = false;
  try {
    if (plan.profile) {
      const set = must(await supabase.from(person.table).update({ linkedin_url: plan._read.profile, updated_at: stamp }).eq('business_id', businessId).eq(person.idCol, person.id).is('linkedin_url', null).select(person.idCol));
      profileSet = set.length > 0;
    }
    const touches = plan.turns.filter(t => !t.already);
    if (touches.length) {
      must(await supabase.from('sales_person_events').insert(touches.map((t, i) => ({
        business_id: businessId, person_key: person.key, kind: 'touch', before: {},
        after: { channel: 'linkedin', direction: t.direction, record, recorded_at: stamp, ...(profileSet && i === 0 ? { profile_set: true } : {}) },
        actor_user_id: actor, origin, batch_id: batchId, at: t.when,
      }))).select('id'));
    }
    const replies = plan.turns.filter(t => t.who === 'them' && !t.reply_filed);
    if (replies.length) {
      must(await supabase.from('sales_linkedin_replies').insert(replies.map(t => ({
        business_id: businessId, person_key: person.key, company_key: record, replied_at: t.when, class: t.class, note: t.note || null,
        source: 'linkedin_paste', batch_id: batchId, created_by: actor,
      }))).select('id'));
    }
    let todo = false;
    if (plan.todo) {
      // a week whose plan is final takes no new to-do: the touches and the reply still file
      try { await todoOn(supabase, { businessId, userId: actor, type: person.company?.type || null, id: person.company?.id || null, text: plan.todo.text, today: laDateString(now), now, origin: 'reply', personKey: person.key, dueDate: plan.todo.due, batchId }); todo = true; }
      catch (e) { if (e.status !== 409) throw e; }
    }
    const counts = { touches: touches.length, replies: replies.length, todo, profile: profileSet };
    return { batch_id: batchId, counts, person: plan.person, text: `Filed ${plural(counts.touches, 'LinkedIn touch', 'LinkedIn touches')}${counts.replies ? ` and ${plural(counts.replies, 'reply', 'replies')}` : ''} on ${person.name}${todo ? ' · 1 to-do added' : ''}` };
  } catch (e) {
    // nothing of a failed batch stays: its rows were never shown
    await supabase.from('sales_linkedin_replies').delete().eq('business_id', businessId).eq('batch_id', batchId);
    await supabase.from('sales_person_events').delete().eq('business_id', businessId).eq('batch_id', batchId);
    if (profileSet) await supabase.from(person.table).update({ linkedin_url: null }).eq('business_id', businessId).eq(person.idCol, person.id);
    throw e;
  }
}

// -> { batch_id, undone: { touches, replies, todo, profile } }
export async function undoLinkedin(supabase, { businessId, batchId, actor = null, now = new Date(), windowMs = UNDO_WINDOW_MS }) {
  if (!UUID.test(batchId || '')) throw new LinkedinError('batch not found', 404);
  const events = must(await supabase.from('sales_person_events').select('id, person_key, kind, after, origin, undone_at').eq('business_id', businessId).eq('batch_id', batchId).eq('kind', 'touch')).filter(e => !e.undone_at);
  const replies = must(await supabase.from('sales_linkedin_replies').select('id, created_at').eq('business_id', businessId).eq('batch_id', batchId));
  if (!events.length && !replies.length) throw new LinkedinError('nothing to undo', 409);
  const written = events[0]?.after?.recorded_at || replies[0]?.created_at;
  if (now - Date.parse(written) > windowMs) throw new LinkedinError('too late to undo', 409, { code: 'expired' });
  const stamp = now.toISOString();
  if (events.length) {
    must(await supabase.from('sales_person_events').update({ undone_at: stamp }).eq('business_id', businessId).in('id', events.map(e => e.id)).select('id'));
    must(await supabase.from('sales_person_events').insert(events.map(e => ({ business_id: businessId, person_key: e.person_key, kind: 'undo', before: {}, after: {}, actor_user_id: actor, origin: e.origin, batch_id: batchId, undo_of: e.id, at: stamp }))).select('id'));
  }
  if (replies.length) must(await supabase.from('sales_linkedin_replies').delete().eq('business_id', businessId).eq('batch_id', batchId).select('id'));
  let todo = false;
  try { todo = (await undoTodoBatch(supabase, { businessId, batchId, actor, now, windowMs })).undone.length > 0; }
  catch (e) { if (!e.status || e.status >= 500) throw e; }
  let profile = false;
  const marked = events.find(e => e.after?.profile_set);
  if (marked) {
    const person = await loadLinkedinPerson(supabase, businessId, marked.person_key);
    if (person) { must(await supabase.from(person.table).update({ linkedin_url: null, updated_at: stamp }).eq('business_id', businessId).eq(person.idCol, person.id).select(person.idCol)); profile = true; }
  }
  return { batch_id: batchId, undone: { touches: events.length, replies: replies.length, todo, profile } };
}

// A class changed on the card: the row, and one 'reply_class' event with the class before and after.
export async function setReplyClass(supabase, { businessId, replyId, cls, actor = null, now = new Date() }) {
  if (!UUID.test(replyId || '')) throw new LinkedinError('reply not found', 404);
  if (!REPLY_CLASSES.includes(cls)) throw new LinkedinError(`class must be one of ${REPLY_CLASSES.join('|')}`, 400);
  const row = must(await supabase.from('sales_linkedin_replies').select(REPLY_COLS).eq('business_id', businessId).eq('id', replyId).maybeSingle());
  if (!row) throw new LinkedinError('reply not found', 404);
  if (row.class === cls) return { reply: row };
  const [reply] = must(await supabase.from('sales_linkedin_replies').update({ class: cls, updated_at: now.toISOString() }).eq('business_id', businessId).eq('id', replyId).select(REPLY_COLS));
  must(await supabase.from('sales_person_events').insert([{ business_id: businessId, person_key: row.person_key, kind: 'reply_class', before: { reply_id: row.id, class: row.class }, after: { reply_id: row.id, class: cls }, actor_user_id: actor, origin: 'manual', at: now.toISOString() }]).select('id'));
  return { reply };
}

export const listReplies = async (supabase, businessId, personKey) => must(await supabase.from('sales_linkedin_replies').select(REPLY_COLS).eq('business_id', businessId).eq('person_key', personKey).order('replied_at', { ascending: false }));

// The Scout bar's paste: whose thread is it? -> { ok, reason? , people: [{ key, name, company }] } by the other side's name.
export async function matchThread(supabase, { businessId, text, actor = null, now = new Date() }) {
  if (typeof text !== 'string' || text.length > TEXT_MAX) return { ok: false, reason: UNPARSABLE, people: [] };
  const profile = actor ? must(await supabase.from('profiles').select('id, display_name').eq('id', actor).maybeSingle()) : null;
  const read = parseThread(text, { usName: profile?.display_name || '', now });
  if (!read.ok) return { ok: false, reason: read.reason, people: [] };
  if (!read.them) return { ok: true, thread_name: null, people: [] };
  const name = read.them.split(',')[0].trim().replace(/[%_\\]/g, ' ');
  const found = await Promise.all(Object.entries(PEOPLE).map(async ([prefix, t]) => must(await supabase.from(t.table).select(t.cols).eq('business_id', businessId).ilike('name', name).limit(5)).filter(r => !r.archived_at).map(r => `${prefix}:${r[t.idCol]}`)));
  const people = (await Promise.all(found.flat().slice(0, 5).map(k => loadLinkedinPerson(supabase, businessId, k)))).filter(Boolean).map(p => ({ key: p.key, name: p.name, company: p.company?.name || null }));
  return { ok: true, thread_name: read.them, people };
}

const send = (res, fn) => fn().then(body => res.json(body)).catch(e => res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }));
const inputOf = body => (Array.isArray(body?.manual) ? { manual: body.manual } : { text: body?.text });
// POST goals/people/:key/linkedin/plan { text } | { manual } -> the plan (nothing is written)
export const planLinkedinRoute = (req, res) => send(res, async () => shown(await planLinkedin(getSupabase(), { businessId: req.params.businessId, personKey: req.params.key, input: inputOf(req.body), actor: req.auth.user.id })));
// POST goals/people/:key/linkedin { text } | { manual }, origin? -> { batch_id, counts, text }
export const fileLinkedinRoute = (req, res) => send(res, () => fileLinkedin(getSupabase(), { businessId: req.params.businessId, personKey: req.params.key, input: inputOf(req.body), actor: req.auth.user.id, origin: req.body?.origin || 'manual' }));
// GET goals/people/:key/linkedin -> { replies }
export const listRepliesRoute = (req, res) => send(res, async () => ({ replies: await listReplies(getSupabase(), req.params.businessId, req.params.key) }));
// POST goals/linkedin/batches/:id/undo
export const undoLinkedinRoute = (req, res) => send(res, () => undoLinkedin(getSupabase(), { businessId: req.params.businessId, batchId: req.params.id, actor: req.auth.user.id }));
// POST goals/linkedin/replies/:id/class { class }
export const replyClassRoute = (req, res) => send(res, () => setReplyClass(getSupabase(), { businessId: req.params.businessId, replyId: req.params.id, cls: req.body?.class, actor: req.auth.user.id }));
// POST goals/linkedin/match { text } -> whose thread a paste in the Scout bar is
export const matchThreadRoute = (req, res) => send(res, () => matchThread(getSupabase(), { businessId: req.params.businessId, text: req.body?.text, actor: req.auth.user.id }));
