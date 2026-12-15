import test from 'node:test';
import assert from 'node:assert/strict';
import { watch } from './watch.mjs';

// A stand-in for the service client: counts[table] is what a head count returns; a where() filter is recorded.
function fakeSvc(counts) {
  const filters = [];
  const svc = { from: table => ({ select: () => { const q = { eq: (c, v) => { filters.push(`${table}.${c}=${v}`); return q; }, then: (res, rej) => Promise.resolve(counts[table] === undefined ? { count: null, error: { message: 'no such table' } } : { count: counts[table], error: null }).then(res, rej) }; return q; } }) };
  return { svc, filters };
}

test('nothing moved: unchanged, restored: yes', async () => {
  const { svc } = fakeSvc({ a: 3, b: 0 });
  const w = await watch(svc, ['a', 'b']);
  assert.deepEqual(w.before, { a: 3, b: 0 });
  const r = await w.done();
  assert.equal(r.restored, true);
  assert.equal(r.tables, 'watched tables: unchanged');
  assert.equal(r.line, 'restored: yes');
});

test('a declared kept write is listed and still restored: yes', async () => {
  const counts = { asks: 12, targets: 40 };
  const { svc, filters } = fakeSvc(counts);
  const w = await watch(svc, [{ table: 'asks', where: q => q.eq('user_id', 'u1') }, 'targets']);
  counts.asks = 16;
  const r = await w.done({ kept: { asks: 'the stored asks' } });
  assert.equal(r.restored, true);
  assert.equal(r.tables, 'watched tables: asks 12 -> 16 (kept: the stored asks)');
  assert.equal(r.line, 'restored: yes');
  assert.deepEqual(filters, ['asks.user_id=u1', 'asks.user_id=u1']);
});

test('an undeclared move is restored: NO and names the table, beside a declared one', async () => {
  const counts = { asks: 12, targets: 40 };
  const { svc } = fakeSvc(counts);
  const w = await watch(svc, ['asks', 'targets']);
  counts.asks = 13; counts.targets = 41;
  const r = await w.done({ kept: { asks: 'kept' } });
  assert.equal(r.restored, false);
  assert.equal(r.tables, 'watched tables: asks 12 -> 13 (kept: kept) · targets 40 -> 41');
  assert.equal(r.line, 'restored: NO - targets 40 -> 41 (check who wrote it)');
});

test('a count that cannot be read throws, naming the table', async () => {
  await assert.rejects(watch(fakeSvc({}).svc, ['gone']), /watch gone: no such table/);
});
