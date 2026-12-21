import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseThread, sameName, manualTurns, dayOf, laMoment, classOf, asksForTime, noteOf, nextBusinessDay, UNPARSABLE, WHO_UNCLEAR } from './linkedinThread.js';

// Thursday Dec 17 2026, 3:00 PM in Los Angeles
const NOW = new Date('2026-12-17T23:00:00Z');
const US = 'Jordan Rivers';

// LinkedIn's copy as plain text (no bullets, no links), invented names.
const TWO_TURNS = `Tuesday
Jordan Rivers sent the following message at 10:42 AM
View Jordan’s profileJordan Rivers
Jordan Rivers  10:42 AM
Hi Morgan, thanks for connecting.

We help employers give their teams a home-buying benefit at no cost. Worth a short call in January?
Today
Morgan Ellis sent the following messages at 1:05 PM
View Morgan’s profileMorgan Ellis
Morgan Ellis (She/Her)  1:05 PM
Hi Jordan, yes, I'm interested.
Can you send a few dates that work for you?`;

const ONE_TURN = `Dec 3
Jordan Rivers sent the following message at 9:00 AM
View Jordan’s profileJordan Rivers
Jordan Rivers  9:00 AM
Following up on my note from last week.`;

test('L1: the two-turn thread reads as one of ours on Tuesday and one of theirs today, at their LA times', () => {
  const r = parseThread(TWO_TURNS, { usName: US, now: NOW });
  assert.equal(r.ok, true);
  assert.deepEqual(r.turns.map(t => [t.who, t.when]), [['us', '2026-12-15T18:42:00.000Z'], ['them', '2026-12-17T21:05:00.000Z']]);
  assert.equal(r.them, 'Morgan Ellis');
  assert.equal(r.turns[0].text, 'Hi Morgan, thanks for connecting.\n\nWe help employers give their teams a home-buying benefit at no cost. Worth a short call in January?');
  assert.equal(r.turns[1].text, "Hi Jordan, yes, I'm interested.\nCan you send a few dates that work for you?");
  assert.equal(r.profile, null);
});

test('L1: the real thread as LinkedIn copies it (bullets, links, credentials after the name, reactions), its links taken out', () => {
  const real = fs.readFileSync(new URL('./fixtures/linkedin-thread-real.txt', import.meta.url), 'utf8');
  assert.ok(!/@|http/.test(real));
  const r = parseThread(real, { usName: 'Jack Carlson', now: new Date('2026-12-21T20:00:00Z') });
  assert.equal(r.ok, true);
  assert.deepEqual(r.turns.map(t => [t.who, t.when]), [['us', '2026-12-16T07:32:00.000Z'], ['them', '2026-12-17T19:43:00.000Z'], ['us', '2026-12-18T00:27:00.000Z'], ['them', '2026-12-21T16:12:00.000Z']]);
  assert.equal(r.them, 'Carmen Kisner, SPHR, SHRM-SCP');
  assert.equal(sameName(r.them, 'Carmen Kisner'), true);
  assert.ok(r.turns.every(t => !/link-removed|profile|^\*/m.test(t.text)));
  assert.ok(r.turns[2].text.includes('Tue, Jan 26 at 10:00 AM'));
  assert.ok(r.turns[3].text.endsWith('Carmen'));
  assert.deepEqual(r.turns.filter(t => t.who === 'them').map(t => [classOf(t.text), asksForTime(t.text)]), [['positive', true], ['positive', true]]);
});

test('L1: a one-turn thread of ours; a profile link kept by the paste is read for their side only', () => {
  const one = parseThread(ONE_TURN, { usName: US, now: NOW });
  assert.deepEqual(one.turns.map(t => [t.who, t.when]), [['us', '2026-12-03T17:00:00.000Z']]);
  assert.equal(one.them, null);
  const linked = parseThread(TWO_TURNS.replace('View Morgan’s profileMorgan Ellis', 'View Morgan’s profile https://www.linkedin.com/in/morgan-ellis-1a2b3c/?trk=x'), { usName: US, now: NOW });
  assert.equal(linked.profile, 'https://www.linkedin.com/in/morgan-ellis-1a2b3c');
  assert.ok(!linked.turns[1].text.includes('linkedin.com'));
});

test('L1: a paste that is not a thread, has no day header, or names two other people says so', () => {
  assert.deepEqual(parseThread('Morgan said she is interested, call her Monday', { usName: US, now: NOW }), { ok: false, reason: UNPARSABLE });
  assert.deepEqual(parseThread('', { usName: US, now: NOW }), { ok: false, reason: UNPARSABLE });
  assert.equal(parseThread(TWO_TURNS.replace('Tuesday\n', ''), { usName: US, now: NOW }).reason, UNPARSABLE);
  assert.equal(parseThread(TWO_TURNS, { usName: 'Somebody Else', now: NOW }).reason, WHO_UNCLEAR);
});

test('day headers and LA time: weekdays look back, a bare month and day is never in the future, DST is read from the zone', () => {
  assert.equal(dayOf('Today', '2026-12-17'), '2026-12-17');
  assert.equal(dayOf('Yesterday', '2026-12-17'), '2026-12-16');
  assert.equal(dayOf('Thursday', '2026-12-17'), '2026-12-10');
  assert.equal(dayOf('Friday', '2026-12-17'), '2026-12-11');
  assert.equal(dayOf('Dec 28', '2026-12-17'), '2025-12-28');
  assert.equal(dayOf('Nov 30, 2025', '2026-12-17'), '2025-11-30');
  assert.equal(dayOf('Hello there', '2026-12-17'), null);
  assert.equal(laMoment('2026-07-01', 9, 30), '2026-07-01T16:30:00.000Z');
  assert.equal(laMoment('2026-12-01'), '2026-12-01T20:00:00.000Z');
});

test('the fields by hand: who, a date not in the future, a note on a reply', () => {
  const r = manualTurns([{ who: 'us', date: '2026-12-15', note: '' }, { who: 'them', date: '2026-12-17', note: 'Asked for dates' }], { now: NOW });
  assert.deepEqual(r.turns.map(t => [t.who, t.when, t.text]), [['us', '2026-12-15T20:00:00.000Z', ''], ['them', '2026-12-17T20:00:00.000Z', 'Asked for dates']]);
  assert.equal(manualTurns([{ who: 'them', date: '2026-12-17', note: ' ' }], { now: NOW }).ok, false);
  assert.equal(manualTurns([{ who: 'us', date: '2026-12-18', note: 'x' }], { now: NOW }).ok, false);
  assert.equal(manualTurns([], { now: NOW }).ok, false);
});

test('L2: the class a reply starts with, the time ask, the note through the guard, the next working day', () => {
  assert.equal(classOf("Yes, I'm interested. Can you send a few dates?"), 'positive');
  assert.equal(classOf('No thanks, not interested'), 'not_interested');
  assert.equal(classOf('Not now, maybe next year'), 'not_interested');
  assert.equal(classOf('Who is this?'), 'neutral');
  assert.equal(asksForTime('Can you send a few dates that work for you?'), true);
  assert.equal(asksForTime('Thanks, I am interested in learning more'), false);
  const note = noteOf('Sure, reach me at morgan.ellis@example.com or 415-555-0134.\nSee https://example.com/deck @morgan');
  assert.equal(note, 'Sure, reach me at [removed] or [removed]. See morgan');
  assert.ok(!note.includes('@'));
  assert.equal(noteOf('x'.repeat(700)).length, 500);
  assert.equal(nextBusinessDay('2026-12-17'), '2026-12-18');
  assert.equal(nextBusinessDay('2026-12-18'), '2026-12-21');
});
