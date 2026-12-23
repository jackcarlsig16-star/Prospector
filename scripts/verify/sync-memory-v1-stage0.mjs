// sync-memory-v1 Stage 0 - live on localhost against the real database, in ONE temp workspace.
//   caffeinate -i node scripts/verify/sync-memory-v1-stage0.mjs
// DECLARED before it runs:
//   scope  1 temp workspace "ZZ SM0 ..." (removed at the end, its rows with it) · 1 real runSync (trigger 'test') ·
//          the Monday writer and the Monday email job run once each on it · 2 local server starts on port 3991
//          (RENDER unset: no scheduler, no send) · HomeLover: 1 read (its render_memory_mb), no write
//   cost   about 60 s · cap 240 s · Apollo 0 real calls (every api.apollo.io request is answered in this process and
//          counted) · Claude 0 · sends 0
//   B, C and D need migration 20261228 (sales_settings.render_memory_mb); without it they say WAITS and A still runs.
// report: audits/sync-memory-v1-stage0-live.txt
import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPORT = path.join(ROOT, 'audits', 'sync-memory-v1-stage0-live.txt');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const T0 = Date.now(), lines = [], results = [];
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${String(e.message).split('\n')[0]}`); }
};

// Apollo, answered here: an empty page for every request. Nothing leaves the machine for api.apollo.io.
const realFetch = globalThis.fetch;
let apolloAnswered = 0;
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  if (new URL(url).host.endsWith('apollo.io')) { apolloAnswered++; return Promise.resolve(new Response(JSON.stringify({ pagination: { page: 1, total_pages: 1, total_entries: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } })); }
  return realFetch(input, init);
};

const temp = { id: null };
const removeTemp = async () => { if (!temp.id) return; must(await svc.from('businesses').delete().eq('id', temp.id).select('id')); say(`temp workspace removed (${temp.id.slice(0, 8)})`); temp.id = null; };
const cleanup = require('./lib/tempGuard.cjs')(removeTemp, { capMs: 240000 });

const SYNC_STEPS = ['start', 'sequences', 'accounts', 'prospects', 'mailboxes', 'activity', 'email_counts', 'funnel_days', 'campaigns_rows', 'campaigns_daily', 'campaigns_metrics', 'campaigns_write', 'campaigns', 'partner_contacts', 'moves', 'lists', 'end'];
const whole = m => ['rss', 'heapUsed', 'heapTotal'].every(k => Number.isInteger(m[k]) && m[k] > 0);
const table = memory => memory.steps.map((s, i) => `    ${s.step.padEnd(17)} rss ${String(s.rss).padStart(4)}  heapUsed ${String(s.heapUsed).padStart(4)}  heapTotal ${String(s.heapTotal).padStart(4)}${i ? `  (${s.rss - memory.steps[i - 1].rss >= 0 ? '+' : ''}${s.rss - memory.steps[i - 1].rss})` : ''}`).join('\n');

// One local server through the start command; answers its node flags and its own boot line (the whole heap limit V8
// reports inside that process) once the port is open, then stops it.
async function startAndRead(port) {
  const child = spawn('sh', ['scripts/start.sh'], { cwd: ROOT, env: { ...process.env, PORT: String(port), RENDER: '' }, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  try {
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 500));
      const up = await realFetch(`http://localhost:${port}/`).then(r => r.status > 0, () => false);
      const boot = out.match(/running on port \d+ · heap limit (\d+) MB/);
      if (up && boot) return { args: execFileSync('ps', ['-o', 'args=', '-p', String(child.pid)]).toString().trim(), whole: Number(boot[1]) };
    }
    throw new Error('the server did not open its port in 30 s');
  } finally { child.kill('SIGTERM'); await new Promise(r => child.once('exit', r)); }
}

say(`sync-memory-v1-stage0 · declared: 1 temp workspace, 1 runSync, 2 local starts · cap 240 s · Apollo 0 real calls · Claude 0 · sends 0`);
let pending = false;
try {
  const tag = `ZZ SM0 ${Date.now().toString(36)}`;
  temp.id = must(await svc.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id;
  say(`temp workspace ${T.slice(0, 8)} "${tag}"`);

  const { runSync } = await import('../../api/sales/sync.js');
  const { memoryNow, heapLimitFor } = await import('../../api/lib/memory.js');
  let row = null;
  await check('A1 one real runSync (trigger test) closes its run row with counts.memory: every named step in order, whole MB', async () => {
    const before = memoryNow();
    const r = await runSync({ businessId: T, trigger: 'test' });
    assert.ok(!r.refused && r.run, JSON.stringify(r).slice(0, 200));
    row = must(await svc.from('sales_sync_runs').select('id, status, counts').eq('id', r.run.id).single());
    const m = row.counts.memory;
    assert.deepEqual(m.steps.map(s => s.step), SYNC_STEPS);
    assert.ok(m.unit === 'MB' && m.steps.every(whole));
    assert.ok(m.peak_rss >= Math.max(...m.steps.map(s => s.rss)) && m.peak_heap_used >= Math.max(...m.steps.map(s => s.heapUsed)));
    say(table(m));
    return `status ${row.status} · peak rss ${m.peak_rss} MB, peak heapUsed ${m.peak_heap_used} MB (the process stood at ${before.rss} MB before) · an EMPTY workspace: these are not HomeLover's figures`;
  });
  await check('A2 Apollo: every request answered in this process', async () => {
    assert.equal(row.counts.per_endpoint && typeof row.counts.apollo_calls, 'number');
    return `${apolloAnswered} answered here (the run row counts ${row.counts.apollo_calls}) · 0 real calls`;
  });

  const { hlJobs, MONDAY_EMAIL_JOB } = await import('../../api/sales/teamEmails/jobs.js');
  const { WEEKLY_ACTUALS_JOB } = await import('../../api/sales/weeklyTargets.js');
  const jobs = hlJobs({ deps: { send: async () => { throw new Error('a send was attempted'); } } });
  await check('A3 the Monday writer\'s detail carries memory at inputs, actuals, category, regenerate (temp workspace, real tables)', async () => {
    const d = await jobs.find(j => j.name === WEEKLY_ACTUALS_JOB).run({ supabase: svc, scope: T, now: Date.now() });
    assert.deepEqual(d.memory.steps.map(s => s.step), ['start', 'inputs', 'actuals', 'category', 'regenerate', 'end']);
    assert.ok(d.memory.steps.every(whole));
    return `week ${d.week_start} · peak rss ${d.memory.peak_rss} MB`;
  });
  await check('A4 the Monday email job\'s detail carries memory (no settings row here: skipped, nothing sent)', async () => {
    const d = await jobs.find(j => j.name === MONDAY_EMAIL_JOB).run({ supabase: svc, scope: T, now: Date.now() });
    assert.equal(d.status, 'skipped');
    assert.deepEqual(d.memory.steps.map(s => s.step), ['start', 'end']);
    return `status ${d.status} · peak rss ${d.memory.peak_rss} MB`;
  });

  const probe = await svc.from('sales_settings').select('render_memory_mb').limit(1);
  pending = !!probe.error;
  if (pending) say(`WAITS on migration 20261228 (${probe.error.message}): B, C and D not run`);
  else {
    const { loadMemory, saveMemoryLimit } = await import('../../api/sales/memoryRoutes.js');
    const typedElsewhere = must(await svc.from('sales_settings').select('business_id, render_memory_mb').not('render_memory_mb', 'is', null).neq('business_id', T));
    await check('B1 GET goals/memory reads that run: peak, largest step, nothing typed, no flag on this process', async () => {
      const b = (await loadMemory(svc, T)).body;
      assert.equal(b.run.peak_rss, row.counts.memory.peak_rss);
      assert.deepEqual([b.render_memory_mb, b.old_space, b.old_space_asked, b.can_edit, b.run.near_limit], [null, null, null, false, null]);
      assert.ok(Number.isInteger(b.heap_limit) && b.heap_limit > 0);
      return `largest step ${b.run.largest.step} +${b.run.largest.delta} MB`;
    });
    await check('C1 the owner\'s PUT: 512 saved with one settings event and asks for 256 MB old space; 5, 12.5, "512" and a stray key refused; null clears', async () => {
      const put = body => saveMemoryLimit(svc, { businessId: T, userId: null, body });
      const ok = await put({ render_memory_mb: 512 });
      assert.deepEqual([ok.status, ok.body.render_memory_mb, ok.body.old_space_asked], [200, 512, 256]);
      assert.equal(must(await svc.from('sales_settings_events').select('id').eq('business_id', T).eq('key', 'render_memory_mb')).length, 1);
      for (const bad of [{ render_memory_mb: 5 }, { render_memory_mb: 12.5 }, { render_memory_mb: '512' }, { render_memory_mb: 512, x: 1 }]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
      assert.equal(must(await svc.from('sales_settings').select('render_memory_mb').eq('business_id', T).single()).render_memory_mb, 512);
    });
    const plan = Math.min(512, ...typedElsewhere.map(r => r.render_memory_mb)), expected = heapLimitFor(plan);
    await check(`D1 typed ${plan}: the real start passes --max-old-space-size=${expected} --max-semi-space-size=16 and that process reports a whole heap limit of about 0.6 x ${plan}`, async () => {
      const { args, whole } = await startAndRead(3991);
      assert.match(args, new RegExp(`--max-old-space-size=${expected} --max-semi-space-size=16 server\\.js$`), args);
      assert.ok(Math.abs(whole - plan * 0.6) <= plan * 0.03, `whole limit ${whole} MB`);
      return `${args} · its boot line: heap limit ${whole} MB (0.6 x ${plan} = ${Math.round(plan * 0.6)})`;
    });
    await check('D2 cleared: no typed limit, the flag is not passed and the app opens its port', async () => {
      assert.equal((await saveMemoryLimit(svc, { businessId: T, userId: null, body: { render_memory_mb: null } })).body.render_memory_mb, null);
      if (typedElsewhere.length) return `not run: ${typedElsewhere.length} real workspace(s) hold a typed limit, so the flag is rightly passed`;
      const { args, whole } = await startAndRead(3991);
      assert.ok(!/max-(old|semi)-space-size/.test(args) && / server\.js$/.test(args), args);
      return `${args} · its boot line: heap limit ${whole} MB`;
    });
  }
} catch (e) { results.push(false); say(`FAIL - ${e.message}`); }
finally { await cleanup(); }

const left = must(await svc.from('businesses').select('id').like('name', 'ZZ SM0 %'));
say(`restored: ${left.length === 0 ? 'yes' : `NO - ${left.length} temp workspace(s) left`} (the temp workspace and every row under it; no real row was written)`);
say(`${results.filter(Boolean).length}/${results.length} PASS${pending ? ' · B, C, D WAIT on the migration' : ''} · Apollo real calls 0 (${apolloAnswered} answered in-process) · ${Math.round((Date.now() - T0) / 1000)} s`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
process.exit(results.every(Boolean) && left.length === 0 ? 0 : 1);
