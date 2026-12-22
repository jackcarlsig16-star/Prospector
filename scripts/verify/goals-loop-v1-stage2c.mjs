// goals-loop-v1 Stage 2c - a company in more than one channel (M1 / M2), live on localhost as Jack.
//   caffeinate -i node scripts/verify/goals-loop-v1-stage2c.mjs [--free] [--cap <seconds>]
// DECLARED before it runs:
//   scope  PART A (writes, a temp workspace only, the real database so the real unique index and CHECKs answer): two
//          invented channels, one vertical pointed at one of them, ONE invented company sequenced and signed this
//          week; a typed tag to the second channel (the "Channels for <company>" modal is Stage 3, so the row is
//          written with the service key here); the signing moved to the second channel; the Monday pass storing the
//          derived membership; the tag removed. One temp workspace ("ZZ GL2C ..."): about 300 requests (each read of the scorecard is about 30). Deleted at
//          the end (ON DELETE CASCADE), also on abort. Every other write is refused at the fetch seam.
//          PART B (read-only, the real sales workspace): the GET body's total against the facts counted a second
//          way; Home › Goals at 1440 and 390 (2 page loads, about 40 data requests). est. 2 min, cap 300 s.
//   PAID   0 Claude calls · Apollo 0 · sends 0
// PNGs: .screenshots/goals-loop-v1/ · report: audits/goals-loop-v1-stage2c-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'goals-loop-v1', STAGE = 'goals-loop-v1-stage2c';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const DECLARED_REQUESTS = 40, DECLARED_TEMP = 300, WORD_BUDGET = 400;
const WATCHED = ['sales_company_channels', 'sales_company_channel_events', 'sales_channels', 'sales_channel_events', 'sales_verticals', 'sales_opportunities', 'sales_goals', 'sales_category_weekly_actuals', 'sales_category_weekly_targets', 'sales_category_scorecard_events', 'sales_sequenced_accounts'];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 300), T0 = Date.now();
const OUT = path.join(ROOT, '.screenshots', SPEC), REPORT = path.join(ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n').slice(0, 3).join(' ')}`); }
};
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
say(`${STAGE} · declared: a temp workspace for about ${DECLARED_TEMP} requests · 2 page loads, about ${DECLARED_REQUESTS} data requests + one read set in node · cap ${CAP_S} s · paid 0 · Apollo 0`);

// ── PART A: a temp workspace on the real database ───────────────────────────────────────────────────────────────────
const supaHost = new URL(process.env.SUPABASE_URL).host, MARK = 'ZZ GL2C ';
const realFetch = globalThis.fetch, temp = { id: null }, net = { writes: 0, all: 0 };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase();
  if (url.host !== supaHost) throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
  if (++net.all === DECLARED_TEMP * 3) say(`WARNING: ${net.all} database requests = 3x the declared ${DECLARED_TEMP}`);
  if (['GET', 'HEAD'].includes(method)) return realFetch(input, init);
  const text = `${decodeURIComponent(url.search)} ${typeof init.body === 'string' ? init.body : ''}`;
  if (!((temp.id && text.includes(temp.id)) || (url.pathname.endsWith('/businesses') && method === 'POST' && text.includes(MARK)))) throw new Error(`guard: refused write ${method} ${url.pathname} (not the temp workspace)`);
  net.writes++;
  return realFetch(input, init);
};
const { createClient } = require('@supabase/supabase-js');
const tempGuard = require(ROOT + '/scripts/verify/lib/tempGuard.cjs');
const svcA = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const removeTemp = async () => { if (!temp.id) return; must(await svcA.from('businesses').delete().eq('id', temp.id).select('id')); say(`temp workspace removed (${temp.id.slice(0, 8)})`); temp.id = null; };
tempGuard(removeTemp);
const cat = await import('../../api/sales/categoryScorecard.js');
const { mondayOf } = await import('../../src/utils/weeklyTargets.js');
const { UNCATEGORISED } = await import('../../src/utils/categoryScorecard.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const today = laDateString(new Date());
const TEMP_TABLES = ['sales_company_channels', 'sales_channels', 'sales_channel_events', 'sales_verticals', 'sales_opportunities', 'sales_category_weekly_actuals', 'sales_category_scorecard_events', 'sales_sequenced_accounts'];
let tempLeft = null;
try {
  const { loadVerticals } = await import('../../api/sales/verticals.js');
  const vr = await import('../../api/sales/verticalRoutes.js');
  const cr = await import('../../api/sales/channelRoutes.js');
  const tag = `${MARK}${Date.now().toString(36)}`;
  temp.id = must(await svcA.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id, DIRECT = 'ch_zz_direct', PEO = 'ch_zz_peos';
  const run = async (mod, plan, act, body) => { const p = await mod[plan](svcA, { businessId: T, body }); if (p.status !== 200) return p; return mod[act](svcA, { businessId: T, userId: null, body: p.body.confirm, now: Date.now() }); };
  const E1 = (await loadVerticals(svcA, T)).live.find(v => v.kind === 'employer').key;
  const read = async () => (await cat.loadCategoryScorecard(svcA, T, { window: 'week' })).body;
  const members = async () => must(await svcA.from('sales_company_channels').select('record_kind, record_id, channel_key, source, is_primary, removed').eq('business_id', T).order('channel_key'));
  let company = null;

  await check('temp: two invented channels, a vertical pointed at one, ONE invented company sequenced and signed this week - it stands in one channel; the total counts it once and says nothing', async () => {
    const made = [await run(cr, 'planChannel', 'actChannel', { op: 'create', name: 'ZZ Direct', kind: 'employer' }), await run(cr, 'planChannel', 'actChannel', { op: 'create', name: 'ZZ PEOs', kind: 'partner', lives_via_channel: 777 }), await run(vr, 'planVertical', 'actVertical', { op: 'edit', key: E1, channel_key: DIRECT })];
    assert.deepEqual(made.map(m => m.status), [201, 201, 200], JSON.stringify(made.map(m => m.body.error)));
    company = must(await svcA.from('sales_opportunities').insert({ business_id: T, organization: 'ZZ Both Sides Co', org_type: 'employer', stage: 'verbal', client_status: 'signed', signed_date: today, employees: 640, vertical: E1, apollo_account_id: `zz-${T.slice(0, 8)}` }).select('id, apollo_account_id').single());
    must(await svcA.from('sales_sequenced_accounts').insert({ business_id: T, account_id: company.apollo_account_id, name: 'ZZ Both Sides Co', first_sequenced_at: new Date().toISOString(), week_start: mondayOf(today) }).select('account_id'));
    const b = await read(), of = k => b.channels.find(r => r.channel_key === k);
    assert.deepEqual([of(DIRECT).cells.started.actual, of(DIRECT).cells.signed.actual, of(DIRECT).cells.lives.actual, of(PEO).cells.started.actual, of(PEO).companies], [1, 1, 640, 0, 0]);
    assert.deepEqual([b.total.cells.started.actual, b.total.cells.signed.actual, b.total.cells.lives.actual, b.total.in_two, b.total.note], [1, 1, 640, 0, null]);
  });

  await check('temp: tagged to the second channel (a typed row) - it is in BOTH drawers and both activity counts; signed and lives stay ONCE, under its primary; the total counts it once and says "1 company counted in two channels"', async () => {
    must(await svcA.from('sales_company_channels').insert({ business_id: T, record_kind: 'opportunity', record_id: company.id, channel_key: PEO, source: 'typed', is_primary: false, note: 'invented: landed both sides' }).select('id'));
    const b = await read(), of = k => b.channels.find(r => r.channel_key === k), names = k => of(k).verticals.flatMap(v => v.companies.map(c => c.name));
    assert.deepEqual([names(DIRECT), names(PEO)], [['ZZ Both Sides Co'], ['ZZ Both Sides Co']]);
    assert.deepEqual([of(DIRECT).cells.started.actual, of(PEO).cells.started.actual, of(DIRECT).cells.signed.actual, of(PEO).cells.signed.actual, of(DIRECT).cells.lives.actual, of(PEO).cells.lives.actual], [1, 1, 1, 0, 640, 0]);
    assert.deepEqual([b.total.cells.started.actual, b.total.cells.signed.actual, b.total.cells.lives.actual, b.total.in_two, b.total.note], [1, 1, 640, 1, '1 company counted in two channels']);
    assert.deepEqual(of(PEO).verticals.flatMap(v => v.companies)[0].channels, [DIRECT, PEO]);
    return 'the two rows sum to 2 in sequence; the total says 1';
  });

  await check('temp: the signing moved to the second channel (signed_channel_key) - signed and lives are in that channel only, still once', async () => {
    must(await svcA.from('sales_opportunities').update({ signed_channel_key: PEO }).eq('business_id', T).eq('id', company.id).select('id'));
    const b = await read(), of = k => b.channels.find(r => r.channel_key === k);
    assert.deepEqual([of(DIRECT).cells.signed.actual, of(DIRECT).cells.lives.actual, of(PEO).cells.signed.actual, of(PEO).cells.lives.actual, b.total.cells.signed.actual, b.total.cells.lives.actual], [0, 0, 1, 640, 1, 640]);
    must(await svcA.from('sales_opportunities').update({ signed_channel_key: null }).eq('business_id', T).eq('id', company.id).select('id'));
  });

  await check('temp: the derived membership is stored on the real table - one primary row, the typed row left alone; a second primary and a removed primary are refused by the database itself', async () => {
    const inputs = await cat.categoryReads.inputs(svcA, T);
    const first = await cat.syncDerivedChannels(svcA, { businessId: T, inputs });
    assert.deepEqual(first, { written: 1, removed: 0, kept_typed: 1 });
    assert.deepEqual(await members(), [{ record_kind: 'opportunity', record_id: company.id, channel_key: DIRECT, source: 'derived', is_primary: true, removed: false }, { record_kind: 'opportunity', record_id: company.id, channel_key: PEO, source: 'typed', is_primary: false, removed: false }]);
    assert.deepEqual(await cat.syncDerivedChannels(svcA, { businessId: T, inputs: await cat.categoryReads.inputs(svcA, T) }), { written: 0, removed: 0, kept_typed: 1 });
    const second = await svcA.from('sales_company_channels').update({ is_primary: true }).eq('business_id', T).eq('channel_key', PEO).select('id');
    const gone = await svcA.from('sales_company_channels').update({ removed: true }).eq('business_id', T).eq('channel_key', DIRECT).select('id');
    assert.deepEqual([second.error?.code, gone.error?.code], ['23505', '23514']);
    return 'unique index 23505 · CHECK 23514';
  });

  await check('temp: the tag taken off - one drawer again, the total says nothing', async () => {
    must(await svcA.from('sales_company_channels').delete().eq('business_id', T).eq('channel_key', PEO).eq('source', 'typed').select('id'));
    const b = await read(), of = k => b.channels.find(r => r.channel_key === k);
    assert.deepEqual([of(PEO).companies, of(PEO).cells.started.actual, of(DIRECT).companies, b.total.in_two, b.total.note, b.channels.some(r => r.channel_key === UNCATEGORISED)], [0, 0, 1, 0, null, false]);
  });

  await removeTemp();
  tempLeft = (await Promise.all(TEMP_TABLES.map(t => svcA.from(t).select('*', { count: 'exact', head: true }).eq('business_id', T).then(r => r.count || 0)))).reduce((s, x) => s + x, 0);
} catch (e) { results.push(false); say(`FAIL part A - ${e.message}`); await removeTemp().catch(() => {}); }
globalThis.fetch = (input, init = {}) => { const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase(); if (url.host === supaHost && !['GET', 'HEAD'].includes(method) && !url.pathname.startsWith('/auth/v1/') && !/\/(profiles|auth_events)$/.test(url.pathname)) throw new Error(`guard: refused write ${method} ${url.pathname} (part B is read-only)`); return realFetch(input, init); };
say(`part A: ${net.writes} writes of ${net.all} database requests (declared about ${DECLARED_TEMP}), every write inside the temp workspace · rows left behind: ${tempLeft ?? 'not counted'}`);

// ── PART B: the real workspace, read-only ───────────────────────────────────────────────────────────────────────────
const h = await readOnlyBrowser({ port: 3994, capMs: CAP_S * 1000 });
const B = h.workspace.id;
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
  pngs.push(file);
}
let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  let real = null;
  await check('real workspace: the GET body carries the total - each company once, checked against the facts counted a second way; no membership row is stored, so no company is in two channels', async () => {
    const [inputs, body] = await Promise.all([cat.categoryReads.inputs(h.svc, B), cat.loadCategoryScorecard(h.svc, B, { window: '12m' })]);
    real = body.body;
    const facts = cat.categoryFacts(inputs), week = mondayOf(today), from = new Date(Date.parse(`${week}T12:00:00Z`) - 51 * 7 * 864e5).toISOString().slice(0, 10);
    const second = stage => facts.list.filter(f => f.days[stage] && mondayOf(f.days[stage]) >= from && mondayOf(f.days[stage]) <= week).length;
    assert.deepEqual(['started', 'contacted', 'replied', 'first_meeting', 'signed'].map(m => real.total.cells[m].actual), ['started', 'contacted', 'replied', 'first_meeting', 'signed'].map(second));
    assert.deepEqual([inputs.memberships.length, real.total.in_two, real.total.note], [0, 0, null]);
    const rowsSum = m => real.channels.reduce((s, r) => s + r.cells[m].actual, 0);
    say(`  12 months, each company once: in sequence ${real.total.cells.started.actual} · contacted ${real.total.cells.contacted.actual} · replied ${real.total.cells.replied.actual} · first meeting ${real.total.cells.first_meeting.actual} · signed ${real.total.cells.signed.actual} · lives ${real.total.cells.lives.actual}`);
    say(`  the rows' own sums (stored closed weeks + live): contacted ${rowsSum('contacted')} · replied ${rowsSum('replied')} · signed ${rowsSum('signed')}`);
    return `${real.channels.length} row(s) · ${real.total.companies} companies reached a stage`;
  });
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=goals`);
    await page.waitForSelector('[data-category-goals]', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await check(`${width}: Home › Goals renders; the total line shows only once a channel exists (the real workspace has ${real ? real.channels.filter(r => r.channel_key !== UNCATEGORISED).length : '?'}); at most ${WORD_BUDGET} words`, async () => {
      const dom = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-category]').length, total: !!document.querySelector('[data-goals-total]'), words: document.querySelector('[data-category-goals]').innerText.split(/\s+/).filter(Boolean).length }));
      assert.equal(dom.total, real.channels.some(r => r.channel_key !== UNCATEGORISED));
      assert.ok(dom.rows >= 1 && dom.words <= WORD_BUDGET, `${dom.words} words`);
      return `${dom.rows} row(s) · ${dom.words} words · total line ${dom.total ? 'shown' : 'not shown'}`;
    });
    await check(`${width}: axe 0`, async () => { const v = await axeViolations(page, '[data-category-goals]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await wholePage(page, `stage2c-goals-${width}.png`);
    await ctx.close();
  }
} catch (e) { results.push(false); say(`FAIL part B - ${e.message}`); }

const moved = tables ? await tables.done({ kept: {} }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes${h.blocked.length ? ` (${[...new Set(h.blocked)].join(', ')})` : ''}`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say('paid: 0/0 · $0 · Apollo 0');
say(moved.tables);
say(tempLeft === 0 && moved.restored ? moved.line : `restored: NO - temp rows left ${tempLeft}; ${moved.line}`);
say(`PNGs: .screenshots/${SPEC}/ ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored && tempLeft === 0 ? 0 : 1);
