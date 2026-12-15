import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { openLedger } from './ledger.mjs';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-')), 'nested', 'ledger.json');

test('a key is asked once; a second ledger on the same file skips it', async () => {
  const file = tmp();
  let calls = 0;
  const first = openLedger(file, { cap: 4 });
  assert.deepEqual(await first.ask('a', async () => { calls++; return 'answer'; }), { asked: true, value: 'answer' });
  const rerun = openLedger(file, { cap: 4 });
  assert.deepEqual(await rerun.ask('a', async () => { calls++; }), { skipped: true });
  assert.equal(calls, 1);
  assert.equal(rerun.skips, 1);
  assert.equal(rerun.startedAt, first.startedAt);
  assert.equal(rerun.line(), 'paid: 1/4 · $0 · ledger skips 1');
});

test('a call past the cap is never made, across runs', async () => {
  const file = tmp();
  let calls = 0;
  const call = async () => { calls++; };
  const a = openLedger(file, { cap: 2 });
  await a.ask('1', call); await a.ask('2', call);
  assert.deepEqual(await a.ask('3', call), { capped: true });
  assert.deepEqual(await openLedger(file, { cap: 2 }).ask('4', call), { capped: true });
  assert.equal(calls, 2);
  assert.deepEqual(await openLedger(file, { cap: 0 }).ask('5', call), { capped: true });
});

test('an ask that throws stays in the ledger: it is not re-sent', async () => {
  const file = tmp();
  await assert.rejects(openLedger(file, { cap: 2 }).ask('boom', async () => { throw new Error('502'); }), /502/);
  let calls = 0;
  assert.deepEqual(await openLedger(file, { cap: 2 }).ask('boom', async () => { calls++; }), { skipped: true });
  assert.equal(calls, 0);
});

test('spent reads the usage rows since the ledger began and the line prints the dollars', async () => {
  const seen = {};
  const svc = { from: t => ({ select: () => ({ eq: (c, v) => ({ in: (c2, v2) => ({ gte: async (c3, v3) => { Object.assign(seen, { t, [c]: v, [c2]: v2, [c3]: v3 }); return { data: [{ call_type: 'scout_ask', cost_usd: '0.0212' }, { call_type: 'scout_plan', cost_usd: 0.001 }], error: null }; } }) }) }) }) };
  const ledger = openLedger(tmp(), { cap: 4 });
  const spent = await ledger.spent(svc, { userId: 'u1', callTypes: ['scout_ask', 'scout_plan'] });
  assert.deepEqual(seen, { t: 'business_anthropic_usage', user_id: 'u1', call_type: ['scout_ask', 'scout_plan'], created_at: ledger.startedAt });
  assert.equal(spent.calls, 2);
  assert.equal(ledger.line(spent), 'paid: 0/4 · $0.0222 · ledger skips 0');
});

test('a ledger without an integer cap is refused', () => {
  assert.throws(() => openLedger(tmp(), {}), /HARD cap/);
});
