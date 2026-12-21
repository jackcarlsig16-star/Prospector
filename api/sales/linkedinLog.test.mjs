import test from 'node:test';
import assert from 'node:assert/strict';
import { memDb } from './todoTestDb.mjs';
import { planLinkedin, fileLinkedin, undoLinkedin, setReplyClass, listReplies } from './linkedinLog.js';
import { touchIndex, summarize, loadTouchRows } from './touches.js';
import { weekMeasures } from './weeklyTargets.js';
import { undoPersonEvent } from './personWrite.js';

const B = 'b1', ME = '11111111-1111-4111-8111-111111111111', PERSON = '22222222-2222-4222-8222-222222222222', EMPLOYER = '33333333-3333-4333-8333-333333333333';
const KEY = `person:${PERSON}`;
// Thursday Dec 17 2026, 3:00 PM in Los Angeles
const NOW = new Date('2026-12-17T23:00:00Z');
const THREAD = `Tuesday
Jordan Rivers sent the following message at 10:42 AM
View Jordan’s profileJordan Rivers
Jordan Rivers  10:42 AM
Hi Morgan, worth a short call in January?
Today
Morgan Ellis sent the following message at 1:05 PM
View Morgan’s profile https://www.linkedin.com/in/morgan-ellis-1a2b3c
Morgan Ellis  1:05 PM
Yes, I'm interested. Can you send a few dates? My cell is 415-555-0134 or morgan.ellis@example.com`;

const db = (person = {}) => memDb({
  profiles: [{ id: ME, display_name: 'Jordan Rivers' }],
  sales_people: [{ id: PERSON, business_id: B, name: 'Morgan Ellis', company_type: 'employer', opportunity_id: EMPLOYER, target_id: null, company_name: null, linkedin_url: null, archived_at: null, ...person }],
  sales_opportunities: [{ id: EMPLOYER, business_id: B, organization: 'Northwind Media' }],
});
const file = (sb, extra = {}) => fileLinkedin(sb, { businessId: B, personKey: KEY, input: { text: THREAD }, actor: ME, now: NOW, ...extra });

test('L2: the plan says what one paste files and writes nothing', async () => {
  const sb = db();
  const plan = await planLinkedin(sb, { businessId: B, personKey: KEY, input: { text: THREAD }, actor: ME, now: NOW });
  assert.equal(plan.title, 'File 2 LinkedIn touches and 1 reply on Morgan Ellis at Northwind Media? Undo for 15 s');
  assert.deepEqual(plan.turns.map(t => [t.direction, t.day, t.class || null]), [['out', '2026-12-15', null], ['in', '2026-12-17', 'positive']]);
  assert.deepEqual(plan.todo, { text: 'Reply with dates — Morgan Ellis, Northwind Media', due: '2026-12-18' });
  assert.equal(plan.profile, true);
  assert.equal(plan.name_differs, false);
  assert.equal((sb.tables.sales_person_events || []).length, 0);
  assert.equal((sb.tables.sales_linkedin_replies || []).length, 0);
  assert.equal((await planLinkedin(sb, { businessId: B, personKey: KEY, input: { text: 'call her Monday' }, actor: ME, now: NOW })).ok, false);
  await assert.rejects(planLinkedin(sb, { businessId: B, personKey: 'person:nope', input: { text: THREAD }, actor: ME, now: NOW }), /person not found/);
});

test('L2: filing writes two dated touches, one reply through the PII guard, the profile link and one to-do; nothing holds the message of ours or a link', async () => {
  const sb = db();
  const r = await file(sb);
  assert.deepEqual(r.counts, { touches: 2, replies: 1, todo: true, profile: true });
  const events = sb.tables.sales_person_events;
  assert.deepEqual(events.map(e => [e.kind, e.at, e.after.direction, e.after.record, e.batch_id === r.batch_id]), [
    ['touch', '2026-12-15T18:42:00.000Z', 'out', `employer:${EMPLOYER}`, true], ['touch', '2026-12-17T21:05:00.000Z', 'in', `employer:${EMPLOYER}`, true]]);
  assert.ok(!JSON.stringify(events).includes('linkedin.com') && !JSON.stringify(events).includes('short call'));
  const [reply] = sb.tables.sales_linkedin_replies;
  assert.equal(reply.class, 'positive');
  assert.equal(reply.note, "Yes, I'm interested. Can you send a few dates? My cell is [removed] or [removed]");
  assert.equal(reply.company_key, `employer:${EMPLOYER}`);
  assert.equal(reply.source, 'linkedin_paste');
  assert.equal(sb.tables.sales_people[0].linkedin_url, 'https://www.linkedin.com/in/morgan-ellis-1a2b3c');
  const [todo] = sb.tables.sales_week_goals;
  assert.deepEqual([todo.text, todo.due_date, todo.owner_user_id, todo.person_key, todo.link_type, todo.link_id, todo.origin], ['Reply with dates — Morgan Ellis, Northwind Media', '2026-12-18', ME, KEY, 'employer', EMPLOYER, 'reply']);
});

test('L2: a person who has a profile link keeps it; the same thread pasted again files nothing', async () => {
  const sb = db({ linkedin_url: 'https://www.linkedin.com/in/kept' });
  assert.equal((await file(sb)).counts.profile, false);
  assert.equal(sb.tables.sales_people[0].linkedin_url, 'https://www.linkedin.com/in/kept');
  const again = await planLinkedin(sb, { businessId: B, personKey: KEY, input: { text: THREAD }, actor: ME, now: NOW });
  assert.deepEqual(again.counts, { touches: 0, replies: 0, skipped: 2 });
  assert.equal(again.todo, null);
  await assert.rejects(file(sb), e => e.status === 409 && e.code === 'filed');
  assert.equal(sb.tables.sales_person_events.length, 2);
});

test('L2: Undo takes the batch back - touches stamped, the reply gone, the to-do dropped, the link cleared - and the paste files again', async () => {
  const sb = db();
  const r = await file(sb);
  const later = new Date(NOW.getTime() + 10e3);
  const u = await undoLinkedin(sb, { businessId: B, batchId: r.batch_id, actor: ME, now: later });
  assert.deepEqual(u.undone, { touches: 2, replies: 1, todo: true, profile: true });
  assert.equal(sb.tables.sales_person_events.filter(e => e.kind === 'touch' && !e.undone_at).length, 0);
  assert.equal(sb.tables.sales_person_events.filter(e => e.kind === 'undo').length, 2);
  assert.equal(sb.tables.sales_linkedin_replies.length, 0);
  assert.equal(sb.tables.sales_week_goals[0].status, 'dropped');
  assert.equal(sb.tables.sales_people[0].linkedin_url, null);
  await assert.rejects(undoLinkedin(sb, { businessId: B, batchId: r.batch_id, actor: ME, now: later }), /nothing to undo/);
  const kept = await file(sb, { now: later });
  assert.deepEqual(kept.counts, { touches: 2, replies: 1, todo: true, profile: true });
  await assert.rejects(undoLinkedin(sb, { businessId: B, batchId: kept.batch_id, actor: ME, now: new Date(later.getTime() + 10 * 60e3) }), e => e.code === 'expired');
});

test('L2: the fields by hand file the same rows; a reply that asks for nothing adds no to-do', async () => {
  const sb = db();
  const r = await fileLinkedin(sb, { businessId: B, personKey: KEY, actor: ME, now: NOW, input: { manual: [{ who: 'us', date: '2026-12-15', note: '' }, { who: 'them', date: '2026-12-16', note: 'No thanks, not now' }] } });
  assert.deepEqual(r.counts, { touches: 2, replies: 1, todo: false, profile: false });
  assert.equal(sb.tables.sales_linkedin_replies[0].class, 'not_interested');
});

test('L2: the class is editable and each change leaves one event; the owner Undo refuses a touch event', async () => {
  const sb = db();
  await file(sb);
  const [reply] = await listReplies(sb, B, KEY);
  const out = await setReplyClass(sb, { businessId: B, replyId: reply.id, cls: 'neutral', actor: ME, now: NOW });
  assert.equal(out.reply.class, 'neutral');
  const ev = sb.tables.sales_person_events.find(e => e.kind === 'reply_class');
  assert.deepEqual([ev.before, ev.after], [{ reply_id: reply.id, class: 'positive' }, { reply_id: reply.id, class: 'neutral' }]);
  await assert.rejects(setReplyClass(sb, { businessId: B, replyId: reply.id, cls: 'maybe', actor: ME }), /class must be one of/);
  const touch = sb.tables.sales_person_events.find(e => e.kind === 'touch');
  await assert.rejects(undoPersonEvent(sb, { businessId: B, event: touch, actor: ME, now: NOW }), /not an owner change/);
});

test('L3: a message of ours is a LinkedIn outreach touch, theirs is a reply signal, an undone one is neither; Replies = Apollo + LinkedIn', async () => {
  const sb = db();
  const r = await file(sb);
  const rows = await loadTouchRows(sb, B);
  const s = summarize(touchIndex(rows).get(`employer:${EMPLOYER}`));
  assert.equal(s.kinds.linkedin, 1);
  assert.equal(s.kinds.reply, 1);
  assert.deepEqual([s.last.kind, s.last.by, s.last.what], ['linkedin', ME, 'LinkedIn message']);
  const apollo = { apollo_message_id: 'm1', contact_id: 'c1', delivered_at: '2026-12-14T18:00:00Z', replied: true, reply_class: 'interested', replied_at: '2026-12-16T18:00:00Z' };
  const week = weekMeasures({ rows: { ...rows, messages: [apollo] } }, '2026-12-14', { now: NOW.getTime() });
  assert.deepEqual([week.replies.value, week.replies.detail.apollo, week.replies.detail.linkedin], [2, 1, 1]);
  await setReplyClass(sb, { businessId: B, replyId: sb.tables.sales_linkedin_replies[0].id, cls: 'not_interested', actor: ME });
  assert.equal(weekMeasures({ rows: await loadTouchRows(sb, B) }, '2026-12-14', { now: NOW.getTime() }).replies.value, 0);
  await undoLinkedin(sb, { businessId: B, batchId: r.batch_id, actor: ME, now: NOW });
  assert.equal(touchIndex(await loadTouchRows(sb, B)).get(`employer:${EMPLOYER}`), undefined);
});
