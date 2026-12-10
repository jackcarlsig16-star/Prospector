import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveStageEvents, UNDO_PAIR_MS } from './stageEvents.js';
import { touchIndex } from './touches.js';

// facade-v1 Stage 3 (Jack's ruling of Dec 9) - a stage move that an Undo took back never happened, for every reader
// of sales_opportunity_events; and an employer's stage move is not a touch. Invented companies only.
const ev = (opportunity_id, from_stage, to_stage, changed_at, event_type = 'stage_change') => ({ opportunity_id, event_type, from_stage, to_stage, changed_at });

test('a move and its reverse inside the Undo window are both skipped; the created row and every other move stay, in the order they came', () => {
  const rows = [
    ev('o1', null, 'contacted', '2026-10-15T19:43:32Z', 'created'),
    ev('o1', 'contacted', 'responded', '2026-12-10T06:57:51Z'),
    ev('o1', 'responded', 'contacted', '2026-12-10T06:57:54Z'),
  ];
  assert.deepEqual(liveStageEvents(rows), [rows[0]]);
  assert.equal(UNDO_PAIR_MS, 120000);
  // the same pair read newest first (the Activity feed's order) is the same pair
  assert.deepEqual(liveStageEvents([rows[2], rows[1], rows[0]]), [rows[0]]);
});

test('not a pair: the reverse came after the Undo window, another move sits between, the stages do not mirror, or it is another opportunity', () => {
  const late = [ev('o1', 'contacted', 'responded', '2026-12-10T06:00:00Z'), ev('o1', 'responded', 'contacted', '2026-12-10T06:02:01Z')];
  assert.deepEqual(liveStageEvents(late), late);
  const between = [ev('o1', 'contacted', 'responded', '2026-12-10T06:00:00Z'), ev('o1', 'responded', 'meeting', '2026-12-10T06:00:10Z'), ev('o1', 'meeting', 'responded', '2026-12-10T06:05:00Z')];
  assert.deepEqual(liveStageEvents(between), between);
  const forward = [ev('o1', 'target', 'contacted', '2026-12-10T06:00:00Z'), ev('o1', 'contacted', 'responded', '2026-12-10T06:00:05Z')];
  assert.deepEqual(liveStageEvents(forward), forward);
  const two = [ev('o1', 'contacted', 'responded', '2026-12-10T06:00:00Z'), ev('o2', 'responded', 'contacted', '2026-12-10T06:00:05Z')];
  assert.deepEqual(liveStageEvents(two), two);
});

test('pairs are read per opportunity and one at a time: A→B, B→A, A→B leaves the last move; two undone moves in a row leave nothing', () => {
  const again = [ev('o1', 'contacted', 'responded', '2026-12-10T06:00:00Z'), ev('o1', 'responded', 'contacted', '2026-12-10T06:00:05Z'), ev('o1', 'contacted', 'responded', '2026-12-10T06:00:30Z')];
  assert.deepEqual(liveStageEvents(again), [again[2]]);
  const twice = [...again, ev('o1', 'responded', 'contacted', '2026-12-10T06:00:40Z')];
  assert.deepEqual(liveStageEvents(twice), []);
  const mixed = [ev('o2', 'target', 'contacted', '2026-12-10T06:00:01Z'), ...again.slice(0, 2)];
  assert.deepEqual(liveStageEvents(mixed), [mixed[0]]);
  assert.deepEqual(liveStageEvents([]), []);
});

test('Touches: an employer\'s stage move is not a touch - a read set carrying sales_opportunity_events rows counts none of them', () => {
  const idx = touchIndex({ opportunities: [{ id: 'o1', organization: 'Zz Elm' }], oppEvents: [ev('o1', 'contacted', 'responded', '2026-12-10T06:57:51Z'), ev('o1', 'responded', 'contacted', '2026-12-10T06:57:54Z')] });
  assert.equal(idx.get('employer:o1')?.ours?.length ?? 0, 0);
});
