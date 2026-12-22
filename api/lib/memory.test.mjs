// node --test api/lib/memory.test.mjs
// sync-memory-v1 D1 / D2 - the memory log the sync run row keeps and the heap limit the start command passes. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryNow, memoryLog, heapLimitFor, heapLimitPassed, heapWholeLimit, nearLimit, largestStep } from './memory.js';

test('memoryNow is whole MB of rss, heapUsed and heapTotal', () => {
  const m = memoryNow();
  assert.deepEqual(Object.keys(m), ['rss', 'heapUsed', 'heapTotal']);
  for (const v of Object.values(m)) assert.ok(Number.isInteger(v) && v > 0);
});

test('memoryLog: start, each named step in order, end, and peaks no lower than any mark', () => {
  const log = memoryLog();
  log.mark('accounts'); log.mark('activity');
  const out = log.done();
  assert.equal(out.unit, 'MB');
  assert.deepEqual(out.steps.map(s => s.step), ['start', 'accounts', 'activity', 'end']);
  assert.ok(out.peak_rss >= Math.max(...out.steps.map(s => s.rss)));
  assert.ok(out.peak_heap_used >= Math.max(...out.steps.map(s => s.heapUsed)));
});

test('the peak sees a high point between two marks', async () => {
  const log = memoryLog();
  let big = Buffer.alloc(80 * 1024 * 1024, 1);
  await new Promise(r => setTimeout(r, 600));
  const during = memoryNow().rss;
  big = null;
  const out = log.done();
  assert.ok(out.peak_rss >= during - 1, `${out.peak_rss} vs ${during}`);
  assert.equal(big, null);
});

test('heapLimitFor: old space = 0.5 x the plan limit, rounded; nothing typed = no flag', () => {
  assert.equal(heapLimitFor(512), 256);
  assert.equal(heapLimitFor(2048), 1024);
  assert.equal(heapLimitFor(513), 257);
  for (const v of [null, undefined, 0, -5, 'x', NaN]) assert.equal(heapLimitFor(v), null);
});

test('heapLimitPassed reads the flag off the process flags, either spelling', () => {
  assert.equal(heapLimitPassed(['--dns-result-order=ipv4first', '--max-old-space-size=307']), 307);
  assert.equal(heapLimitPassed(['--max_old_space_size=1229']), 1229);
  assert.equal(heapLimitPassed(['--dns-result-order=ipv4first']), null);
});

test('heap near limit: said once the peak live heap passes 0.7 x old space, never without a flag', () => {
  assert.equal(nearLimit(179, 256), null);
  assert.equal(nearLimit(180, 256), 'heap near limit: live heap peaked at 180 MB of 256 MB old space');
  assert.equal(nearLimit(900, null), null);
  const quiet = memoryLog().done(100000);
  assert.ok(!('near_limit' in quiet));
  assert.match(memoryLog().done(1).near_limit, /^heap near limit: live heap peaked at \d+ MB of 1 MB old space$/);
});

test('heapWholeLimit is what V8 reports for this process, whole MB', () => {
  assert.ok(Number.isInteger(heapWholeLimit()) && heapWholeLimit() > 0);
});

test('largestStep: the step that added the most rss over the mark before it', () => {
  const steps = [{ step: 'start', rss: 120 }, { step: 'accounts', rss: 180 }, { step: 'activity', rss: 400 }, { step: 'end', rss: 300 }];
  assert.deepEqual(largestStep({ steps }), { step: 'activity', delta: 220 });
  assert.equal(largestStep({ steps: [{ step: 'start', rss: 1 }] }), null);
  assert.equal(largestStep(null), null);
});
