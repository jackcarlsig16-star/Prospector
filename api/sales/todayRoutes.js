import { getSupabase } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { laDateString } from './laDate.js';
import { cleanText } from './scrubText.js';
import { openTodosFor, laMonday } from './openTodos.js';
import { listScores } from './scoresRoutes.js';
import { peopleActivity } from './peopleActivityRoutes.js';
import { visitIndex } from './visitJoin.js';
import { linkFor, linkRecords } from './todoLink.js';
import { buildToday, badgeCount, SOURCES, leverText } from './todayRank.js';
import { leverToday } from './mondayCard.js';
import { todoOn } from './companyPanel.js';
import { work } from './todayWork.js';
import { dataKeysRan } from './dataKeysFlag.js';

// actions-v2 A1 / A4 - the routes behind Actions › Today.
//   GET  goals/today?owner=me|<user id>|unassigned&chips=overdue|undated|snoozed&source=&q=   the five groups (Viewer+)
//   GET  goals/today/fixes                                   Fix the list: at most five fixes (the drawer reads them via goals/attention?fixes=1)
//   POST goals/today/:key/work { verb?, tone?, person? }     the work panel (Member; todayWork.js)
//   POST goals/today/lever-done { key }                      Done on a lever's virtual row (Member): the to-do is made
//                                                            already done, in one act; Undo = goals/week/events/:id/undo
// ONE read set feeds the list: the open to-dos, the stored scores, the People rows (their stored email summary and
// heat) and the latest visit row per company - no score, heat or visit count is computed here. No model call.
// The list's own write is lever-done (through todoOn, the to-do writer); every button a fix shows is one of Scout's
// verbs (plan -> card -> act -> undo).
export const FIXES_MAX = 5;
export const BATCH = 25; // Scout's card holds 25 rows; a fix says so when it has more
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
export const todayReads = { openTodosFor, listScores, peopleActivity, dataKeysRan, lever: leverToday, visitors: (...a) => import('./visitorAttention.js').then(m => m.loadVisitorAttention(...a)) };

export function parseTodayQuery(q = {}, meId = null) {
  const chips = String(q.chips || '').split(',').map(s => s.trim());
  return {
    owner: q.owner === 'me' ? meId : q.owner === 'unassigned' ? 'unassigned' : UUID.test(q.owner || '') ? q.owner : null,
    chip: chips.includes('overdue') ? 'overdue' : chips.includes('undated') ? 'undated' : null, snoozed: chips.includes('snoozed'),
    source: SOURCES.includes(q.source) ? q.source : null, q: String(q.q || '').trim().slice(0, 80),
  };
}

// fathom-notes-v1 F7: the stored call notes nobody has accepted (a Fathom recording waits here until a member's
// Accept; a pasted note is born accepted). Members only - a Viewer never sees a call's title.
export const waitingNotes = (supabase, businessId) => supabase.from('sales_call_notes').select('id, title, call_date, created_by, created_at, extract')
  .eq('business_id', businessId).is('accepted_at', null).order('call_date', { ascending: false }).limit(50).then(must);

// -> { view (buildToday), todos (the raw open rows), people, scores, visitOf, members }
// reviews: true adds the "Review call notes" rows (the Today screen and its fixes; Scout's reads leave them out).
// levers: true adds the week's lever group (the Today screen only); its own failure leaves the list as it was.
const leverDone = (supabase, businessId, week, word) => supabase.from('sales_week_goals').select('text').eq('business_id', businessId).eq('kind', 'todo').eq('origin', 'plan').eq('status', 'done').eq('week_start', week).ilike('text', `${word}: %`).then(must);
export async function loadToday(supabase, businessId, { now = Date.now(), filter = {}, reviews = false, levers = false } = {}) {
  const today = laDateString(new Date(now)), week = laMonday(today);
  const goals = build => selectAllPages(() => build(supabase.from('sales_week_goals').select('*').eq('business_id', businessId)).order('id'));
  const [open, scored, peopled, visits, waiting, five, memberRows, dataKeys, toReview, picked] = await Promise.all([
    todayReads.openTodosFor(supabase, businessId, null, { today, snoozed: filter.snoozed ? 'only' : 'hide' }),
    todayReads.listScores(supabase, businessId, {}, { now }),
    todayReads.peopleActivity(supabase, businessId, { window: 'all', now, snoozed: 'all' }),
    selectAllPages(() => supabase.from('web_visits').select('id, company_key, company_name, matched_type, matched_id, visits_7d, last_visit, seen_to, top_paths, pulled_on').eq('business_id', businessId).order('id')),
    filter.snoozed ? [] : goals(x => x.eq('kind', 'waiting').eq('status', 'open')),
    goals(x => x.eq('kind', 'commitment').eq('week_start', week)),
    supabase.from('business_members').select('user_id, name, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', businessId).not('user_id', 'is', null).then(must),
    todayReads.dataKeysRan(supabase, now),
    reviews && !filter.snoozed ? waitingNotes(supabase, businessId) : [],
    levers && !filter.snoozed ? todayReads.lever(supabase, businessId, { now }).catch(e => { console.error('[goals/today] lever:', e.message); return null; }) : null,
  ]);
  const lever = picked ? { ...picked, done: new Set((await leverDone(supabase, businessId, week, picked.word)).map(r => r.text)) } : null;
  const scores = scored.status === 200 ? [...scored.body.rows, ...(scored.body.live || [])] : [];
  const people = peopled.status === 200 ? peopled.body.rows : [];
  const members = memberRows.map(m => ({ id: m.user_id, name: cleanText((m.profile?.display_name || m.name || 'Member').trim(), 80) }));
  // the reply-owed rows of the Snoozed view would be every reply again: that view is the hidden to-dos only
  const view = buildToday({ todos: open.rows, waiting, five, scores, people: filter.snoozed ? people.map(p => ({ ...p, emails: { ...p.emails, replied: 0 } })) : people, visits, members, reviews: toReview, lever, today, filter, snoozed: open.snoozed, flags: { data_keys: dataKeys } });
  return { view, todos: open.rows, people, scores, visitOf: visitIndex(visits), members };
}

export async function linkableRecords(supabase, businessId) {
  const read = (table, cols, build = x => x) => selectAllPages(() => build(supabase.from(table).select(cols).eq('business_id', businessId)).order('id'));
  const [partners, opportunities, targets] = await Promise.all([read('sales_goals', 'id, name', x => x.eq('goal_type', 'partnership')), read('sales_opportunities', 'id, organization, archived_at'), read('sales_targets', 'id, name, status')]);
  return linkRecords({ partners, opportunities: opportunities.filter(o => !o.archived_at), targets });
}

const todoRow = r => ({ entity: 'todos', id: r.id, title: r.text });
// A4 - worst first, never more than five; team clean-up, never counted on the button (facade-v1 N1). The feeds are
// Needs attention's own section now, so no feed is a fix. open = an in-app list (N4: "Open list ▸", no reload).
export const COMPANIES_ATTENTION_URL = kind => `/?tab=pipeline&view=companies&attention=${kind}`;
export function buildFixes({ team, mine, todos, records, visitors = null }) {
  const rows = v => v.groups.flatMap(g => g.rows);
  const teamRows = rows(team), myRows = rows(mine);
  const replies = teamRows.filter(r => r.kind === 'reply');
  const unowned = teamRows.filter(r => r.kind === 'todo' && !r.owner_user_id);
  const unlinked = todos.filter(t => !t.link_type);
  const named = unlinked.map(t => ({ t, m: linkFor(t.text, records) })).filter(x => x.m);
  const one = named.filter(x => x.m.link);
  const undated = myRows.filter(r => r.kind === 'todo' && !r.due);
  const calls = teamRows.filter(r => r.kind === 'review');
  const more = list => (list.length > BATCH ? ` The card takes ${BATCH} at a time.` : '');
  const items = [
    calls.length && { id: 'reviews', n: calls.length, title: `${calls.length} call${calls.length === 1 ? '' : 's'} to review`, note: 'Recorded calls whose notes are stored and waiting: nothing reaches a record until a member accepts.',
      action: { label: 'Review', review: calls[0].note_id } },
    // K9: the visitors nobody answered - each row opens the Companies list on those records.
    ...(visitors ? ['visited_never', 'visited_since'].filter(k => visitors[k].n).map(k => ({ id: k, n: visitors[k].n, title: visitors[k].title, note: k === 'visited_never' ? 'Companies with a record that came to the site and have had no email, call, meeting or LinkedIn message from us.' : 'They came back to the site after our last touch and nothing has gone out since.', action: { label: 'Open list ▸', href: COMPANIES_ATTENTION_URL(k), open: { tab: 'pipeline', view: 'companies', attention: k } } })) : []),
    replies.length && { id: 'replies', n: replies.length, title: `${replies.length} repl${replies.length === 1 ? 'y has' : 'ies have'} no to-do`, note: 'People wrote back and nothing on the list answers them.',
      action: { label: `Add ${Math.min(replies.length, BATCH)} to-do${replies.length === 1 ? '' : 's'}`, verb: 'reply_todos', rows: replies.slice(0, BATCH).map(r => ({ entity: 'people', id: r.person.key, title: r.person.name, company: r.company?.id ? { type: r.company.type, id: r.company.id, name: r.company.name } : null })) } },
    unowned.length && { id: 'unowned', n: unowned.length, title: `${unowned.length} to-do${unowned.length === 1 ? ' has' : 's have'} no owner`, note: `They show under Team only, so nobody’s Today has them.${more(unowned)}`,
      action: { label: 'Assign with Scout', verb: 'assign_owner', rows: unowned.slice(0, BATCH).map(todoRow) } },
    unlinked.length && { id: 'unlinked', n: unlinked.length, title: `${unlinked.length} to-do${unlinked.length === 1 ? ' has' : 's have'} no company`, note: `They can’t be ranked by score or page views. ${named.length} name a company in their text${named.length > one.length ? ` (${named.length - one.length} name more than one)` : ''}.`,
      action: one.length ? { label: `Link ${Math.min(one.length, BATCH)}`, verb: 'link_named', rows: one.slice(0, BATCH).map(x => ({ entity: 'todos', id: x.t.id, title: cleanText(x.t.text, 200) })) } : null },
    undated.length && { id: 'undated', n: undated.length, title: `${undated.length} of your to-dos have no date`, note: `They sit in Everything else until dated.${more(undated)}`,
      action: { label: 'Date with Scout', verb: 'task_due', needs: 'date', rows: undated.slice(0, BATCH).map(todoRow) } },
  ].filter(Boolean).slice(0, FIXES_MAX);
  return { n: items.length, items };
}

export async function fixes(supabase, { businessId, userId, now = Date.now(), reviews = false }) {
  const [t, records, visitors] = await Promise.all([
    loadToday(supabase, businessId, { now, reviews }),
    linkableRecords(supabase, businessId),
    todayReads.visitors(supabase, businessId, { now }).catch(() => null),
  ]);
  const mine = buildFiltered(t, { owner: userId });
  return { ...buildFixes({ team: t.view, mine, todos: t.todos, records, visitors }), today: t.view.today };
}
// The same material under another filter (no second read).
function buildFiltered(t, filter) {
  const rows = t.view.groups.flatMap(g => g.rows).filter(r => (filter.owner ? r.owner_user_id === filter.owner : true));
  return { groups: [{ rows }] };
}

// Done on a lever's virtual row: the company must be on the week's lever now (the list is re-read, never trusted from
// the screen); the to-do is created done, linked to the company's record when it has one.
export async function leverDoneAct(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const key = typeof body.key === 'string' ? body.key : '';
  const lever = await todayReads.lever(supabase, businessId, { now });
  const row = lever && key.startsWith(`lever:${lever.key}:`) ? lever.rows.find(r => `lever:${lever.key}:${r.key}` === key) : null;
  if (!row) return { status: 409, body: { error: 'That company is not on this week’s lever any more - reload' } };
  const today = laDateString(new Date(now));
  const todo = await todoOn(supabase, { businessId, userId, type: row.id ? row.type : null, id: row.id, text: leverText(lever.word, row.name), today, done: true, now: new Date(now), origin: 'plan', dueDate: null });
  return { status: 201, body: { done: `Done: ${todo.text}.`, todo_id: todo.id, event_id: todo.event_id } };
}

const fail = (res, label, e) => { console.error(`[${label}]`, e.message); res.status(e.status || 500).json({ error: e.message }); };
export async function todayRoute(req, res) {
  try {
    const { view, members } = await loadToday(getSupabase(), req.params.businessId, { filter: parseTodayQuery(req.query, req.auth?.user?.id || null), reviews: hasRole(req, req.params.businessId, 'member'), levers: true });
    res.json({ ...view, badge: badgeCount(view), members });
  } catch (e) { fail(res, 'goals/today', e); }
}
export async function todayFixesRoute(req, res) {
  try { res.json(await fixes(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, reviews: hasRole(req, req.params.businessId, 'member') })); }
  catch (e) { fail(res, 'goals/today/fixes', e); }
}
export async function leverDoneRoute(req, res) {
  if (!hasRole(req, req.params.businessId, 'member')) { res.status(403).json({ error: 'Members mark a lever row done' }); return; }
  try { const r = await leverDoneAct(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} }); res.status(r.status).json(r.body); }
  catch (e) { fail(res, 'goals/today/lever-done', e); }
}
export async function todayWorkRoute(req, res) {
  try { const r = await work(getSupabase(), { businessId: req.params.businessId, auth: req.auth, key: String(req.params.key || ''), body: req.body || {} }); res.status(r.status).json(r.body); }
  catch (e) { fail(res, 'goals/today/:key/work', e); }
}
