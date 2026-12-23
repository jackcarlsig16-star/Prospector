// node --test api/sales/laDate.test.mjs
// sync-memory-v1 Stage 1 - laDateString keeps ONE formatter (a formatter built per call held the campaigns step's
// memory outside the heap), and says the same Los Angeles day at every edge. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { laDateString } from './laDate.js';

const la = iso => laDateString(new Date(iso));

test('the Los Angeles day at its edges: midnight under PST and PDT, both clock changes of 2026, the year’s end', () => {
  assert.deepEqual([la('2026-01-15T07:59:59Z'), la('2026-01-15T08:00:00Z')], ['2026-01-14', '2026-01-15'], 'PST: the day turns at 08:00 UTC');
  assert.deepEqual([la('2026-07-15T06:59:59Z'), la('2026-07-15T07:00:00Z')], ['2026-07-14', '2026-07-15'], 'PDT: the day turns at 07:00 UTC');
  assert.deepEqual([la('2026-03-08T07:59:59Z'), la('2026-03-08T08:00:00Z'), la('2026-03-09T06:59:59Z'), la('2026-03-09T07:00:00Z')], ['2026-03-07', '2026-03-08', '2026-03-08', '2026-03-09'], 'Mar 8, clocks forward: a 23-hour day');
  assert.deepEqual([la('2026-11-01T06:59:59Z'), la('2026-11-01T07:00:00Z'), la('2026-11-02T07:59:59Z'), la('2026-11-02T08:00:00Z')], ['2026-10-31', '2026-11-01', '2026-11-01', '2026-11-02'], 'Nov 1, clocks back: a 25-hour day');
  assert.deepEqual([la('2027-01-01T07:59:59Z'), la('2027-01-01T08:00:00Z')], ['2026-12-31', '2027-01-01']);
  assert.match(laDateString(), /^\d{4}-\d{2}-\d{2}$/, 'no argument = today');
});

test('every hour of 2026 reads as a formatter built for that call would read it, and no call builds one', () => {
  const fresh = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const wrong = [];
  for (let t = Date.parse('2026-01-01T00:00:00Z'); t < Date.parse('2027-01-01T00:00:00Z'); t += 3600e3) { const d = new Date(t); if (laDateString(d) !== fresh(d)) wrong.push(d.toISOString()); }
  assert.deepEqual(wrong, []);
  const Real = Intl.DateTimeFormat;
  let built = 0;
  Intl.DateTimeFormat = function (...a) { built += 1; return new Real(...a); };
  try { for (let i = 0; i < 1000; i++) laDateString(new Date(1790000000000 + i * 3600e3)); } finally { Intl.DateTimeFormat = Real; }
  assert.equal(built, 0);
});
