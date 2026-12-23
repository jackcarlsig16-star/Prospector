// archived-sequences-v1 D1 / D4 - the sequences step asks Apollo twice (the open list, then the archived list by the
// one filter Apollo honours) and merges; a failed archived read archives nothing. No network: fetch is answered here.
//   node --test api/sales/archivedSequences.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as sequences from './adapters/sequences.js';
import { CallCapError } from './apolloClient.js';

const seq = (id, over = {}) => ({ id, name: `Sequence ${id}`, active: false, num_steps: 3, unique_delivered: 10, ...over });
const answer = (list, totalPages = 1) => new Response(JSON.stringify({ emailer_campaigns: list, pagination: { total_pages: totalPages } }), { status: 200 });
const withApollo = async (respond, run) => {
  const real = globalThis.fetch, key = process.env.APOLLO_API_KEY, bodies = [];
  process.env.APOLLO_API_KEY = 'test-key';
  globalThis.fetch = async (url, init) => { const body = JSON.parse(init.body); bodies.push(body); return respond(body, bodies.length); };
  try { return await run(bodies); } finally { globalThis.fetch = real; if (key == null) delete process.env.APOLLO_API_KEY; else process.env.APOLLO_API_KEY = key; }
};
const newCtx = (max = 50) => ({ callCounter: { count: 0, max }, endpointCounts: {} });
const archivedAsk = body => 'emailer_campaign_status' in body;

test('D1 two calls: the open list with no filter, then emailer_campaign_status "archived" as a string; merged, and a sequence in both sets is archived once', async () => {
  await withApollo(body => (archivedAsk(body) ? answer([seq('B', { active: true }), seq('Z')]) : answer([seq('A', { active: true }), seq('B', { active: true })])), async bodies => {
    const ctx = newCtx(), records = await sequences.fetchRecords(ctx);
    assert.deepEqual(bodies, [{ page: 1, per_page: 100 }, { emailer_campaign_status: 'archived', page: 1, per_page: 100 }]);
    assert.equal(typeof bodies[1].emailer_campaign_status, 'string', 'an array answers HTTP 500');
    assert.deepEqual(records.map(r => [r.id, r.archived]), [['A', false], ['B', true], ['Z', true]]);
    assert.deepEqual([ctx.callCounter.count, ctx.endpointCounts['/emailer_campaigns/search'], ctx.sequenceRead], [2, 2, { unarchived: 1, archived: 2 }]);
    const { rows } = sequences.toMetrics(records);
    assert.deepEqual(rows.filter(r => r.dim_type === 'all').map(r => [r.metric_key, r.value]), [['sequences_total', 1], ['sequences_active', 1], ['unique_delivered', 10]], 'the day’s metric rows are the open sequences’');
    assert.deepEqual(rows.filter(r => r.dim_type === 'sequence').map(r => r.dim_value), ['A']);
  });
});

test('D1 the archived list is paged like the first one', async () => {
  await withApollo(body => (archivedAsk(body) ? answer([seq(`Z${body.page}`)], 2) : answer([seq('A')])), async bodies => {
    const ctx = newCtx(), records = await sequences.fetchRecords(ctx);
    assert.deepEqual([bodies.length, ctx.callCounter.count, records.filter(r => r.archived).map(r => r.id)], [3, 3, ['Z1', 'Z2']]);
  });
});

test('D4 a failed archived read (HTTP 500 through its retries, a 4xx, a changed shape, the filter ignored): the first set alone, nothing archived, the failure on ctx - and never more than 4 calls', async () => {
  const fails = [
    ['500', () => new Response('{}', { status: 500, headers: { 'retry-after': '0' } }), 1 + sequences.ARCHIVED_READ_MAX_CALLS, /cap reached/],
    ['422', () => new Response(JSON.stringify({ error: 'bad filter' }), { status: 422 }), 2, /422: bad filter/],
    ['shape', () => new Response(JSON.stringify({ campaigns: [] }), { status: 200 }), 2, /no emailer_campaigns list/],
    ['ignored', () => answer([seq('A'), seq('B'), seq('C')]), 2, /filter was ignored/],
  ];
  for (const [what, fail, calls, says] of fails) {
    await withApollo(body => (archivedAsk(body) ? fail() : answer([seq('A'), seq('B', { archived: true })])), async bodies => {
      const ctx = newCtx(), records = await sequences.fetchRecords(ctx);
      assert.deepEqual([bodies.length, ctx.callCounter.count], [calls, calls], what);
      assert.ok(ctx.callCounter.count <= 4, what);
      assert.deepEqual(records.map(r => [r.id, r.archived]), [['A', false], ['B', false]], `${what}: archived comes from the archived read only`);
      assert.deepEqual([ctx.sequenceRead.unarchived, ctx.sequenceRead.archived], [2, null], what);
      assert.match(ctx.sequenceRead.archived_error, says, what);
    });
  }
});

test('the run cap still stops the step: no call left for the archived read = CallCapError, as for any other Apollo call', async () => {
  await withApollo(body => (archivedAsk(body) ? answer([]) : answer([seq('A')])), async bodies => {
    await assert.rejects(sequences.fetchRecords(newCtx(1)), CallCapError);
    assert.equal(bodies.length, 1);
    const ctx = newCtx(2);
    assert.equal((await sequences.fetchRecords(ctx)).length, 1);
    assert.deepEqual([ctx.callCounter.count, ctx.sequenceRead], [2, { unarchived: 1, archived: 0 }]);
  });
});
