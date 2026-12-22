// node --test api/sales/goalsEngine.test.mjs  (react-scripts' Jest only runs src/)
// goals-loop-v1 Stage 2: the regenerator's formulas (D3 as ruled Dec 22 01:15) over an INVENTED settings fixture -
// none of these figures is a plan's - and its writes on an in-memory Supabase: 'formula' cells only, a typed and an
// imported figure stand, earlier weeks are not touched, one event, Undo, the Monday hook. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { computePlan, diffPlan, shaped, regenerate, undoRegenerate, regenerateIfDue, regenerateSoon, thenRegenerate, FORMULA_COLUMNS } from './goalsEngine.js';
import { scorecardSettings, addDays } from '../../src/utils/weeklyTargets.js';

const B = randomUUID(), JACK = randomUUID();
const W1 = '2031-01-06', RAMP = '2030-12-16', NOW = Date.parse('2031-02-12T18:00:00Z'), THIS_WEEK = '2031-02-10';
const week = no => addDays(W1, 7 * (no - 1));
const GOAL = {
  count_lives_from: W1, ramp_start: RAMP, quarter_added_lives: [1300, 2600, 3900, 5200], direct_total: 5000, q1_all_direct: true, shape_start: 0.5, shape_end: 1.5,
  meetings_dec: 1, meetings_q1_start: 2, meetings_q1_end: 8, meetings_q2: 9, meetings_q3: 10, meetings_q4: 11,
  reply_rate: 0.02, close_rate: 0.25, sign_lag_weeks: 4, qualified_per_week: 3, partners_target_q: [1, 2, 3, 4],
};
const SCORECARD = scorecardSettings({ scorecard_email_cap: 10, scorecard_email_cap_after: 20, scorecard_email_cap_after_date: '2031-02-03', scorecard_people_sending: 3 });
const plan = (over = {}) => computePlan({ goal: GOAL, scorecard: SCORECARD, weeks: [], channels: [], ...over });
const cell = (p, w, col) => p.grid.find(g => g.week_start === w)?.cells[col]?.value ?? null;
const sum = list => list.reduce((s, x) => s + x, 0);

test('the weeks: with no stored row the dates make 3 ramp weeks and W1 to W52, each with its label, quarter and phase', () => {
  const p = plan();
  assert.equal(p.grid.length, 55);
  assert.deepEqual(p.grid.slice(0, 4).map(g => [g.week_start, g.label, g.phase, g.quarter]), [[RAMP, 'Ramp', 'ramp', 'Dec 2030'], ['2030-12-23', 'Ramp', 'ramp', 'Dec 2030'], ['2030-12-30', 'Ramp', 'ramp', 'Dec 2030'], [W1, 'W1', 'plan', 'Q1 2031']]);
  assert.deepEqual([p.grid[16].label, p.grid[16].quarter, p.grid[54].label, p.grid[54].quarter], ['W14', 'Q2 2031', 'W52', 'Q4 2031']);
  assert.deepEqual(p.missing, {});
});

test('emails: senders × the cap × 5, the later cap from its date on', () => {
  const p = plan();
  assert.deepEqual([cell(p, RAMP, 'emails_delivered'), cell(p, week(4), 'emails_delivered'), cell(p, week(5), 'emails_delivered'), cell(p, week(52), 'emails_delivered')], [150, 150, 300, 300]);
  assert.equal(p.grid.find(g => g.week_start === week(5)).cells.emails_delivered.basis, '3 senders × 20 a day × 5 days');
  assert.deepEqual([cell(p, week(4), 'replies_target'), cell(p, week(5), 'replies_target')], [3, 6]);
});

test('first meetings: the ramp figure, Q1 in a line from week 1 to week 13, then each quarter’s own', () => {
  const p = plan();
  assert.deepEqual([cell(p, RAMP, 'first_meetings'), cell(p, week(1), 'first_meetings'), cell(p, week(2), 'first_meetings'), cell(p, week(7), 'first_meetings'), cell(p, week(13), 'first_meetings')], [1, 2, 2.5, 5, 8]);
  assert.deepEqual([cell(p, week(14), 'first_meetings'), cell(p, week(27), 'first_meetings'), cell(p, week(52), 'first_meetings')], [9, 10, 11]);
});

test('covered lives: the quarter’s shape sums to the quarter, the last week carrying the rounding, said in the notes', () => {
  const p = plan(), q = n => p.grid.filter(g => g.q === n).map(g => g.cells.lives_signed_total.value);
  assert.deepEqual([0, 1, 2, 3].map(n => sum(q(n))), [1300, 2600, 3900, 5200]);
  assert.deepEqual([q(0)[0], q(0)[6], q(0)[12]], [50, 100, 150]);
  assert.equal(cell(p, week(52), 'lives_to_date'), 13000);
  const odd = shaped(1000, 0.7, 1.3);
  assert.equal(sum(odd.weeks), 1000);
  assert.equal(odd.weeks[12] - Math.round((1000 / 13) * 1.3), odd.carried);
  const uneven = Array.from({ length: 200 }, (_, i) => 1000 + i).find(f => shaped(f, 0.5, 1.5).carried !== 0);
  const noted = plan({ goal: { ...GOAL, quarter_added_lives: [uneven, 2600, 3900, 5200] } });
  assert.match(noted.notes.join(' '), new RegExp(`Q1: week 13 carries .* so the quarter sums to ${uneven.toLocaleString('en-US')} lives`));
  assert.equal(sum(noted.grid.filter(g => g.q === 0).map(g => g.cells.lives_signed_total.value)), uneven);
});

test('direct and partners: Q1 all direct, the rest of the direct total over Q2 to Q4 by their lives, partners = total − direct', () => {
  const p = plan(), of = (col, n) => sum(p.grid.filter(g => g.q === n).map(g => g.cells[col].value));
  assert.equal(of('lives_signed_direct', 0), 1300);
  assert.equal(sum([0, 1, 2, 3].map(n => of('lives_signed_direct', n))), 5000);
  assert.equal(sum([0, 1, 2, 3].map(n => of('lives_signed_strategic', n))), 8000);
  assert.ok(p.grid.filter(g => g.no).every(g => g.cells.lives_signed_direct.value + g.cells.lives_signed_strategic.value === g.cells.lives_signed_total.value));
  const over = plan({ goal: { ...GOAL, direct_total: 99999 } });
  assert.equal(cell(over, week(20), 'lives_signed_direct'), null);
  assert.match(over.notes.join(' '), /does not fit inside the quarters/);
});

test('signed employers: first meetings × the close rate, the lag carried across a quarter edge and out of the ramp', () => {
  const p = plan();
  assert.equal(cell(p, week(1), 'signed_employers_target'), null);
  assert.equal(cell(p, week(2), 'signed_employers_target'), 0.3);
  assert.equal(cell(p, week(14), 'signed_employers_target'), Math.round(cell(p, week(10), 'first_meetings') * 0.25 * 10) / 10);
  assert.equal(cell(p, week(17), 'signed_employers_target'), Math.round(cell(p, week(13), 'first_meetings') * 0.25 * 10) / 10);
  assert.equal(cell(p, week(18), 'signed_employers_target'), 2.3);
});

test('strategic partners to date step evenly through each quarter; qualified employers are flat', () => {
  const p = plan();
  assert.deepEqual([cell(p, week(13), 'strategic_partners_to_date'), cell(p, week(26), 'strategic_partners_to_date'), cell(p, week(52), 'strategic_partners_to_date')], [1, 3, 10]);
  assert.equal(cell(p, week(20), 'strategic_partners_to_date'), Math.round((1 + (2 * 7) / 13) * 10) / 10);
  assert.ok(p.grid.every(g => g.cells.qualified_employers_target.value === 3));
  assert.ok(p.grid.every(g => !('fortune500_reached' in g.cells) && !('high_intent_lives' in g.cells)));
});

test('a missing key: its formula writes nothing and the key is named; no settings at all names every one', () => {
  const p = plan({ goal: { ...GOAL, close_rate: null, shape_end: undefined } });
  assert.deepEqual(p.missing, { lives_signed_total: ['shape_end'], signed_employers_target: ['close_rate'] });
  assert.ok(p.grid.every(g => !g.cells.lives_signed_total && !g.cells.lives_signed_direct && !g.cells.lives_to_date && !g.cells.signed_employers_target));
  const bare = computePlan({ goal: {}, scorecard: SCORECARD, weeks: [], channels: [] });
  assert.equal(bare.grid.length, 0);
  assert.deepEqual(Object.values(bare.missing).flat().sort(), ['close_rate', 'count_lives_from', 'direct_total', 'meetings_dec', 'meetings_q1_end', 'meetings_q1_start', 'meetings_q2', 'meetings_q3', 'meetings_q4', 'partners_target_q', 'q1_all_direct', 'qualified_per_week', 'quarter_added_lives', 'ramp_start', 'reply_rate', 'shape_end', 'shape_start', 'sign_lag_weeks']);
});

test('a stored row’s label says its phase: a label the dates disagree with is said, never changed', () => {
  const stored = [{ week_start: W1, label: 'Ramp', quarter: 'Dec 2030', phase: 'ramp', sources: {}, basis: {} }, { week_start: '2030-11-04', label: 'Actual', quarter: 'History', phase: 'history' }];
  const p = plan({ weeks: stored });
  assert.equal(p.grid.find(g => g.week_start === W1).phase, 'ramp');
  assert.equal(cell(p, W1, 'first_meetings'), 1);
  assert.match(p.notes.join(' '), /The week of 2031-01-06 is labelled Ramp; the dates say W1\. The label stands\./);
  assert.ok(!p.grid.some(g => g.week_start === '2030-11-04'));
});

test('channels: lives by the channel’s share of the year on the plan’s curve, first meetings flat; a channel with neither is named', () => {
  const channels = [{ key: 'ch_a', name: 'Alpha', lives_target: 2600, meetings_per_week: 1.5 }, { key: 'ch_b', name: 'Beta', lives_target: null, share: 0.5, meetings_per_week: null }, { key: 'ch_c', name: 'Gamma', lives_target: null, share: null, meetings_per_week: null }];
  const p = plan({ channels }), rows = (k, m) => p.channel.filter(r => r.vertical_key === k && r.measure === m);
  assert.equal(sum(rows('ch_a', 'lives').map(r => r.target)), 2600);
  assert.equal(sum(rows('ch_a', 'lives').slice(0, 13).map(r => r.target)), 260);
  assert.equal(sum(rows('ch_b', 'lives').map(r => r.target)), 6500);
  assert.deepEqual([rows('ch_a', 'first_meeting').length, rows('ch_a', 'first_meeting')[0].target, rows('ch_b', 'first_meeting').length, rows('ch_c', 'lives').length], [55, 1.5, 0, 0]);
  assert.match(p.notes.join(' '), /No lives target or meetings a week typed: Gamma\./);
});

const settingRows = (goal, at = '2031-02-01T00:00:00Z') => Object.entries(goal).map(([key, value]) => ({ business_id: B, key, value, basis: null, updated_at: at }));
const db = (extra = {}) => fakeSupabase({
  sales_goal_settings: settingRows(GOAL), sales_settings: [{ business_id: B, scorecard_email_cap: 10, scorecard_email_cap_after: 20, scorecard_email_cap_after_date: '2031-02-03', scorecard_people_sending: 3 }],
  sales_settings_events: [], sales_weekly_targets: [], sales_weekly_events: [], sales_channels: [], sales_category_weekly_targets: [], ...extra,
});
const targets = async sb => (await sb.from('sales_weekly_targets').select('*')).data.sort((a, b) => a.week_start.localeCompare(b.week_start));
const events = async sb => (await sb.from('sales_weekly_events').select('*')).data;
const stored = (no, over = {}) => ({ business_id: B, week_start: week(no), label: `W${no}`, quarter: 'Q1 2031', phase: 'plan', sources: {}, basis: {}, ...over });

test('regenerate: without apply nothing is written; with it, this week on, all formula, one event - a typed figure stands, an imported one gives way (R5)', async () => {
  const sb = db({ sales_weekly_targets: [
    stored(3, { first_meetings: 77 }),
    stored(6, { first_meetings: 99, sources: { first_meetings: 'typed' }, emails_delivered: 1234 }),
    stored(7, { lives_signed_total: 5, sources: { lives_signed_total: 'formula' }, basis: { lives_signed_total: 'old' } }),
  ] });
  const look = await regenerate(sb, { businessId: B, userId: JACK, now: NOW });
  assert.equal(look.status, 200);
  assert.deepEqual([look.body.applied, look.body.week_from, look.body.weeks, look.body.new_weeks, look.body.missing_keys], [false, THIS_WEEK, 47, 45, []]);
  assert.equal((await targets(sb)).length, 3);
  assert.equal((await events(sb)).length, 0);

  const stale = await regenerate(sb, { businessId: B, userId: JACK, apply: true, expect: 'not-this', now: NOW });
  assert.equal(stale.status, 409);
  const r = await regenerate(sb, { businessId: B, userId: JACK, ...look.body.confirm, now: NOW });
  assert.deepEqual([r.status, r.body.applied], [200, true]);
  const rows = await targets(sb), by = w => rows.find(x => x.week_start === w);
  assert.equal(rows.length, 48);
  assert.deepEqual(rows.filter(x => x.week_start < THIS_WEEK).map(x => [x.label, x.first_meetings, x.emails_delivered ?? null]), [['W3', 77, null]]);
  assert.deepEqual([by(week(6)).first_meetings, by(week(6)).emails_delivered, by(week(6)).sources.first_meetings, by(week(6)).sources.emails_delivered], [99, 300, 'typed', 'formula']);
  assert.equal(by(week(6)).replies_target, 6);
  assert.deepEqual([by(week(7)).lives_signed_total, by(week(7)).basis.lives_signed_total], [100, 'Q1: 1,300 ÷ 13 × shape, week 7']);
  assert.equal(by(week(10)).signed_employers_target, Math.round(99 * 0.25 * 10) / 10);
  const fresh = by(week(20));
  assert.deepEqual([fresh.label, fresh.quarter, fresh.phase], ['W20', 'Q2 2031', 'plan']);
  assert.ok(rows.filter(x => x.week_start > week(7)).every(x => FORMULA_COLUMNS.every(c => x[c] == null || x.sources[c] === 'formula')));
  const ev = await events(sb);
  assert.deepEqual([ev.length, ev[0].kind, ev[0].detail.weeks, ev[0].detail.missing_keys, ev[0].by_user], [1, 'regenerate', 47, [], JACK]);

  const again = await regenerate(sb, { businessId: B, userId: JACK, apply: true, now: NOW });
  assert.deepEqual([again.body.applied, again.body.unchanged], [false, true]);
  assert.equal((await events(sb)).length, 1);
});

test('one setting changed: only its cells from this week on move; Undo puts the run back and refuses once a target moved', async () => {
  const sb = db();
  await regenerate(sb, { businessId: B, userId: JACK, apply: true, now: Date.parse('2031-01-08T18:00:00Z') });
  const before = await targets(sb);
  await sb.from('sales_goal_settings').update({ value: 20 }).eq('business_id', B).eq('key', 'meetings_q2');
  const r = await regenerate(sb, { businessId: B, userId: JACK, apply: true, now: NOW });
  assert.deepEqual([r.body.weeks, r.body.measures], [17, ['first_meetings', 'signed_employers_target']]);
  const after = await targets(sb), was = new Map(before.map(x => [x.week_start, x]));
  assert.ok(after.filter(x => x.week_start < THIS_WEEK).every(x => x.first_meetings === was.get(x.week_start).first_meetings));
  assert.deepEqual([after.find(x => x.week_start === week(14)).first_meetings, after.find(x => x.week_start === week(27)).first_meetings], [20, 10]);

  const older = (await events(sb)).find(e => e.id !== r.body.event.id);
  assert.equal((await undoRegenerate(sb, { businessId: B, userId: JACK, eventId: older.id, now: NOW + 1000 })).status, 409);
  const undone = await undoRegenerate(sb, { businessId: B, userId: JACK, eventId: r.body.event.id, now: NOW + 2000 });
  assert.equal(undone.status, 200);
  assert.equal((await targets(sb)).find(x => x.week_start === week(14)).first_meetings, 9);
  assert.equal((await undoRegenerate(sb, { businessId: B, userId: JACK, eventId: r.body.event.id, now: NOW + 3000 })).status, 409);

  const sb2 = db();
  const first = await regenerate(sb2, { businessId: B, userId: JACK, apply: true, now: NOW });
  await sb2.from('sales_weekly_targets').update({ first_meetings: 42 }).eq('business_id', B).eq('week_start', week(30));
  assert.equal((await undoRegenerate(sb2, { businessId: B, userId: JACK, eventId: first.body.event.id, now: NOW + 1000 })).status, 409);
  const sb3 = db();
  const made = await regenerate(sb3, { businessId: B, userId: JACK, apply: true, now: NOW });
  await undoRegenerate(sb3, { businessId: B, userId: JACK, eventId: made.body.event.id, now: NOW + 1000 });
  assert.equal((await targets(sb3)).length, 0);
});

test('no setting typed: nothing is written, no event, and every missing key is named (imported weeks stand)', async () => {
  const sb = db({ sales_goal_settings: [], sales_settings: [{ business_id: B }], sales_weekly_targets: [stored(6, { emails_delivered: 300, first_meetings: 4 }), stored(7, { emails_delivered: 300, first_meetings: 5 })] });
  const r = await regenerate(sb, { businessId: B, userId: JACK, apply: true, now: NOW });
  assert.deepEqual([r.status, r.body.applied, r.body.cells, r.body.weeks], [200, false, 0, 0]);
  assert.equal(r.body.missing_keys.length, 18);
  assert.deepEqual(r.body.missing.emails_delivered, ['senders', 'email_cap']);
  assert.ok(['reply_rate', 'close_rate', 'quarter_added_lives', 'meetings_q4', 'partners_target_q'].every(k => r.body.missing_keys.includes(k)));
  assert.equal((await events(sb)).length, 0);
  assert.deepEqual((await targets(sb)).map(x => [x.emails_delivered, x.first_meetings, x.sources]), [[300, 4, {}], [300, 5, {}]]);
});

test('channel rows: written as formula; a typed one stands, an imported one gives way; a formula row its channel no longer makes is removed; Undo restores', async () => {
  const ch = (key, name, over = {}) => ({ id: randomUUID(), business_id: B, key, name, kind: 'partner', sort: 0, archived_at: null, lives_target: null, share: null, meetings_per_week: null, updated_at: '2031-01-01T00:00:00Z', ...over });
  const sb = db({
    sales_channels: [ch('ch_a', 'Alpha', { lives_target: 2600, meetings_per_week: 1.5 }), ch('ch_gone', 'Gone', { archived_at: '2031-01-02T00:00:00Z', meetings_per_week: 4 })],
    sales_category_weekly_targets: [
      { business_id: B, vertical_key: 'ch_a', week_start: week(8), measure: 'lives', target: 999, source: 'typed', basis: null },
      { business_id: B, vertical_key: 'ch_gone', week_start: week(8), measure: 'first_meeting', target: 4, source: 'formula', basis: 'x' },
      { business_id: B, vertical_key: 'ch_gone', week_start: week(2), measure: 'first_meeting', target: 4, source: 'formula', basis: 'x' },
      { business_id: B, vertical_key: 'ch_a', week_start: week(9), measure: 'lives', target: 5, source: 'imported', basis: null, detail: { file: 'f.csv' } },
    ],
  });
  const r = await regenerate(sb, { businessId: B, userId: JACK, apply: true, now: NOW });
  assert.deepEqual(r.body.channel_rows, { written: 47 + 46, removed: 1 });
  const rows = (await sb.from('sales_category_weekly_targets').select('*')).data, of = (k, w, m) => rows.find(x => x.vertical_key === k && x.week_start === w && x.measure === m);
  assert.deepEqual([of('ch_a', week(8), 'lives').target, of('ch_a', week(8), 'lives').source, of('ch_a', week(9), 'lives').source, of('ch_a', week(9), 'first_meeting').target], [999, 'typed', 'formula', 1.5]);
  assert.deepEqual([of('ch_gone', week(8), 'first_meeting') ?? null, of('ch_gone', week(2), 'first_meeting').target], [null, 4]);
  assert.equal((await undoRegenerate(sb, { businessId: B, userId: JACK, eventId: r.body.event.id, now: NOW + 1000 })).status, 200);
  const back = (await sb.from('sales_category_weekly_targets').select('*')).data;
  assert.deepEqual(back.map(x => [x.vertical_key, x.week_start, x.measure, x.target, x.source]).sort(), [['ch_a', week(8), 'lives', 999, 'typed'], ['ch_a', week(9), 'lives', 5, 'imported'], ['ch_gone', week(2), 'first_meeting', 4, 'formula'], ['ch_gone', week(8), 'first_meeting', 4, 'formula']].sort());
  assert.deepEqual(back.find(x => x.week_start === week(9)).detail, { file: 'f.csv' });
});

test('the Monday hook: nothing typed = nothing; a first run; unchanged settings = no run; a setting changed since = a run', async () => {
  assert.deepEqual(await regenerateIfDue(db({ sales_goal_settings: [] }), { businessId: B, now: NOW }), { regenerate: 'no goal settings typed' });
  const sb = db();
  const first = await regenerateIfDue(sb, { businessId: B, now: NOW });
  assert.equal(first.regenerate_missing, 0);
  assert.ok(first.regenerated > 400);
  assert.equal((await events(sb))[0].origin, 'system');
  assert.deepEqual(await regenerateIfDue(sb, { businessId: B, now: NOW + 7 * 864e5 }), { regenerate: 'settings unchanged' });
  await sb.from('sales_goal_settings').update({ value: 0.05, updated_at: new Date(NOW + 8 * 864e5).toISOString() }).eq('business_id', B).eq('key', 'reply_rate');
  const next = await regenerateIfDue(sb, { businessId: B, now: NOW + 14 * 864e5 });
  assert.ok(next.regenerated > 0);
  assert.equal((await events(sb)).length, 2);
  assert.equal(diffPlan(computePlan({ goal: GOAL, scorecard: SCORECARD, weeks: [], channels: [] }), { from: '2099-01-05' }).weeks.length, 0);
});

test('R3: a burst of saves books ONE regeneration, a moment after the last, in one event naming what changed; a save that changed nothing books none', async () => {
  const sb = db();
  regenerateSoon(B, { userId: JACK, trigger: 'reply_rate', supabase: sb, wait: 20 });
  const r = await regenerateSoon(B, { userId: JACK, trigger: 'channel ch_a', supabase: sb, wait: 20 });
  assert.equal(r.body.applied, true);
  const ev = await events(sb);
  assert.deepEqual([ev.length, ev[0].detail.triggers, ev[0].by_user], [1, ['reply_rate', 'channel ch_a'], JACK]);
  let booked = 0;
  const route = thenRegenerate(async () => ({ status: 200, body: { applied: false } }), () => { booked += 1; return 'x'; });
  await route({ params: { businessId: B }, auth: { user: { id: JACK } } });
  assert.equal(booked, 0);
});
