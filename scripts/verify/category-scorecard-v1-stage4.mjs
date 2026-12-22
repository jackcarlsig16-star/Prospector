// category-scorecard-v1 Stage 4b + 4c - the channels, live on localhost as Jack.
//   caffeinate -i node scripts/verify/category-scorecard-v1-stage4.mjs [--cap <seconds>]
// DECLARED before it runs:
//   scope  PART A (writes, a temp workspace only, the real database so the real CHECKs and unique indexes answer):
//          no channel rows -> one Uncategorised row; three invented channels through plan -> act (two employer bands
//          and a partner channel), the refusals, three verticals pointed at them, five invented signed companies
//          (headcount 499, 500, none, one unmapped, one partner) landing by band and kind, the Monday write-now =
//          (channels + 1) x 6, a 3-row targets file by channel NAME through plan -> act -> undo, Undo of a channel
//          edit. One temp workspace ("ZZ CS4 ..."): about 60 writes. Deleted at the end (ON DELETE CASCADE), also on
//          abort. Every non-GET that does not name the temp workspace is refused at the fetch seam.
//          PART B (read-only browser, the real sales workspace): the real GET with the owner's channel rows absent =
//          ONE row, Uncategorised, whose figures are checked against the read set counted here a second way; Goals
//          at 1440 and 390 closed / one channel open / one vertical open on real rows, then the same three states
//          fed the temp workspace's own GET body (a FIXTURE feed, said on every such line and PNG); Settings › Plan
//          › Channels, Settings › Verticals, the Overview line. 10 page loads, about 350 data requests + ONE read
//          set in node, est. 5 min, cap 480 s (--cap). The browser refuses every non-GET.
//   PAID   0 Claude calls · Apollo 0 (the local server has no key; no list read is started) · sends 0
// PNGs: .screenshots/category-scorecard-v1/ · report: audits/category-scorecard-v1-stage4-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'category-scorecard-v1', STAGE = 'category-scorecard-v1-stage4';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const DECLARED_REQUESTS = 350, WORD_BUDGET = 400;
const WATCHED = ['sales_channels', 'sales_channel_events', 'sales_verticals', 'sales_vertical_events', 'sales_category_scorecard_events', 'sales_category_weekly_targets', 'sales_category_weekly_actuals', 'sales_opportunities', 'sales_goals', 'sales_partner_events', 'sales_settings_events'];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 480), T0 = Date.now();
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
say(`${STAGE} · declared: a temp workspace for about 60 writes · 10 page loads, about ${DECLARED_REQUESTS} data requests + one read set in node · cap ${CAP_S} s · paid 0 · Apollo 0`);

// ── PART A: the channels, in a temp workspace on the real database ───────────────────────────────────────────────────
const supaHost = new URL(process.env.SUPABASE_URL).host, MARK = 'ZZ CS4 ';
const realFetch = globalThis.fetch, temp = { id: null }, net = { writes: 0 };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase();
  if (url.host !== supaHost) throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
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
const { mondayOf, addDays, closedWeekStart } = await import('../../src/utils/weeklyTargets.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const { UNCATEGORISED, CATEGORY_MEASURES, STAGE_MEASURES, weeksBetween } = await import('../../src/utils/categoryScorecard.js');
let tempLeft = null, fixture = null;
try {
  const { loadVerticals } = await import('../../api/sales/verticals.js');
  const vr = await import('../../api/sales/verticalRoutes.js');
  const cr = await import('../../api/sales/channelRoutes.js');
  const tag = `${MARK}${Date.now().toString(36)}`;
  temp.id = must(await svcA.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id, today = laDateString(new Date()), closed = closedWeekStart(today), open = mondayOf(today);
  let tick = 0;
  const now = () => Date.now() + (tick += 1000);
  const chan = async body => { const p = await cr.planChannel(svcA, { businessId: T, body }); if (p.status !== 200) return p; return cr.actChannel(svcA, { businessId: T, userId: null, body: p.body.confirm, now: now() }); };
  const vert = async body => { const p = await vr.planVertical(svcA, { businessId: T, body }); if (p.status !== 200) return p; return vr.actVertical(svcA, { businessId: T, userId: null, body: p.body.confirm, now: now() }); };
  const table = await loadVerticals(svcA, T);
  const [E1, E2, E3] = table.live.filter(v => v.kind === 'employer').map(v => v.key), P1 = table.live.find(v => v.kind === 'partner').key;
  const SMALL = 'ch_zz_direct_under_500', BIG = 'ch_zz_direct_500', BRK = 'ch_zz_brokers';
  const channelRows = async () => must(await svcA.from('sales_channels').select('*').eq('business_id', T).order('sort'));
  const read = async window => (await cat.loadCategoryScorecard(svcA, T, { window })).body;

  await check('temp: no channel rows - GET returns ONE row, Uncategorised; nothing was seeded', async () => {
    const b = await read('week');
    assert.deepEqual([(await channelRows()).length, b.channels.map(r => r.channel_key), b.summary], [0, [UNCATEGORISED], { green: 0, with_target: 0, channels: 1 }]);
  });
  await check('temp: three channels through plan -> act on the real table - ch_ keys generated (a typed key is ignored), the first employer row is the default band, a share typed 25 is stored 0.25', async () => {
    const plan = await cr.planChannel(svcA, { businessId: T, body: { op: 'create', name: 'ZZ Direct under 500', kind: 'employer', headcount_min: 1, headcount_max: 500, key: 'typed' } });
    assert.equal((await channelRows()).length, 0, 'the plan wrote');
    assert.equal(plan.body.key, SMALL);
    const made = [await chan({ op: 'create', name: 'ZZ Direct under 500', kind: 'employer', headcount_min: 1, headcount_max: 500, key: 'typed' }), await chan({ op: 'create', name: 'ZZ Direct 500+', kind: 'employer', headcount_min: 500, lives_target: 360000, share: 25 }), await chan({ op: 'create', name: 'ZZ Brokers', kind: 'partner', lives_via_channel: 5000, lives_basis: 'invented for the check', deal_size: 5000, share: 0.25, counts_as: 'member' })];
    assert.deepEqual(made.map(m => m.status), [201, 201, 201], JSON.stringify(made.map(m => m.body.error)));
    const rows = await channelRows();
    assert.deepEqual(rows.map(r => [r.key, r.kind, r.default_band, r.headcount_min, r.headcount_max, r.share == null ? null : Number(r.share)]), [[SMALL, 'employer', true, 1, 500, null], [BIG, 'employer', false, 500, null, 0.25], [BRK, 'partner', false, null, null, 0.25]]);
    return rows.map(r => r.key).join(' · ');
  });
  await check('temp: refused in words before the database is asked - a band on a partner, max under min, a name twice, the default band switched off, a ch_ vertical key', async () => {
    const codes = [];
    for (const body of [{ op: 'create', name: 'ZZ P', kind: 'partner', headcount_min: 5 }, { op: 'create', name: 'ZZ M', kind: 'employer', headcount_min: 9, headcount_max: 9 }, { op: 'create', name: 'zz brokers', kind: 'partner' }, { op: 'edit', key: SMALL, default_band: false }, { op: 'archive', key: SMALL }]) codes.push((await cr.planChannel(svcA, { businessId: T, body })).status);
    codes.push((await vr.planVertical(svcA, { businessId: T, body: { op: 'create', label: 'Ch ZZ thing', kind: 'employer' } })).status);
    assert.deepEqual(codes, [400, 400, 409, 409, 409, 400]);
  });
  await check('temp: a vertical points at "Direct employers" once (stored as the default band, whichever band was picked) or at a partner channel', async () => {
    const options = (await vr.listVerticals(svcA, T, { canEdit: true })).body.channels;
    assert.deepEqual(options, [{ value: SMALL, label: 'Direct employers' }, { value: BRK, label: 'ZZ Brokers' }]);
    const done = [await vert({ op: 'edit', key: E1, channel_key: BIG }), await vert({ op: 'edit', key: E2, channel_key: SMALL }), await vert({ op: 'edit', key: P1, channel_key: BRK })];
    assert.deepEqual(done.map(d => d.status), [200, 200, 200], JSON.stringify(done.map(d => d.body.error)));
    const stored = must(await svcA.from('sales_verticals').select('key, channel_key').eq('business_id', T).not('channel_key', 'is', null).order('key'));
    assert.deepEqual(stored.map(r => [r.key, r.channel_key]).sort(), [[E1, SMALL], [E2, SMALL], [P1, BRK]].sort());
    return `${E1}, ${E2} -> Direct employers · ${P1} -> ZZ Brokers · ${E3} left with no channel`;
  });
  await check('temp: five invented signed companies land by band and kind - 499 under, 500 over, no headcount in the default band, a partner vertical whole, an unmapped vertical under Uncategorised', async () => {
    const day = addDays(closed, 1);
    const opp = (organization, employees, vertical) => ({ business_id: T, organization, org_type: 'employer', stage: 'verbal', client_status: 'signed', signed_date: day, employees, vertical });
    must(await svcA.from('sales_opportunities').insert([opp('ZZ Co 499', 499, E1), opp('ZZ Co 500', 500, E1), opp('ZZ Co no headcount', null, E2), opp('ZZ Co unmapped', 900, E3)]).select('id'));
    const partner = must(await svcA.from('sales_goals').insert({ business_id: T, goal_type: 'partnership', name: 'ZZ Broker Partner', pipeline_status: 'live', vertical: P1, employees: 90000 }).select('id').single());
    must(await svcA.from('sales_partner_events').insert({ business_id: T, goal_id: partner.id, event: 'status', to_status: 'live', at: `${day}T18:00:00Z`, meta: {} }).select('id'));
    const b = await read('12m'), of = k => b.channels.find(r => r.channel_key === k);
    const names = k => of(k).verticals.flatMap(v => v.companies.map(c => c.name)).sort();
    assert.deepEqual([names(SMALL), names(BIG), names(BRK), names(UNCATEGORISED)], [['ZZ Co 499', 'ZZ Co no headcount'], ['ZZ Co 500'], ['ZZ Broker Partner'], ['ZZ Co unmapped']]);
    assert.deepEqual([of(SMALL).cells.lives.actual, of(BIG).cells.lives.actual, of(BRK).cells.lives.actual, of(BRK).cells.lives.modelled, of(SMALL).band, of(BIG).band], [499, 500, 5000, true, 'under 500', '500+']);
    assert.deepEqual([of(SMALL).verticals.map(v => v.vertical_key).sort(), of(BIG).verticals.map(v => v.vertical_key).sort()], [[E1, E2].sort(), [E1, E2].sort()], 'both bands list the direct family');
    assert.deepEqual(b.channels.map(r => r.state), ['no target', 'no target', 'no target', null]);
    return b.channels.map(r => `${r.label} ${r.cells.signed.actual} signed`).join(' · ');
  });
  let imported = null;
  await check('temp: the 3-row targets file maps by channel NAME (a vertical name is unmapped) - plan lists 3 and writes 0, act writes 3 under ch_ keys', async () => {
    const start = await cat.saveStart(svcA, { businessId: T, userId: null, body: { value: closed } });
    assert.equal(start.status, 200, JSON.stringify(start.body));
    const csv = `category,week_start,measure,target\nZZ Direct under 500,${closed},signed,2\nzz direct 500+,${open},signed,1\nZZ Brokers,${closed},signed,3\n${table.byKey.get(E1).label},${closed},signed,9\n`;
    const plan = await cat.planTargetsImport(svcA, { businessId: T, body: { csv } });
    assert.deepEqual([plan.status, plan.body.writes, plan.body.unmapped, must(await svcA.from('sales_category_weekly_targets').select('id').eq('business_id', T)).length], [200, 3, [table.byKey.get(E1).label], 0]);
    imported = await cat.actTargetsImport(svcA, { businessId: T, userId: null, body: { csv, filename: 'zz-fixture.csv', expect: 3 } });
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    assert.deepEqual(must(await svcA.from('sales_category_weekly_targets').select('vertical_key').eq('business_id', T)).map(r => r.vertical_key).sort(), [BIG, BRK, SMALL].sort());
    fixture = await read('week');
    return plan.body.line;
  });
  await check('temp: Monday write-now = (channels + 1) x 6 rows of the closed week, idempotent; by hand it asks before replacing', async () => {
    const r = await cat.writeCategoryActuals(svcA, { businessId: T, now: Date.now() });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rows = must(await svcA.from('sales_category_weekly_actuals').select('vertical_key, measure, value').eq('business_id', T));
    assert.deepEqual([r.body.channels, r.body.written, rows.length, r.body.week_start], [4, (3 + 1) * 6, 24, closed]);
    const of = (k, m) => Number(rows.find(x => x.vertical_key === k && x.measure === m).value);
    assert.deepEqual([of(SMALL, 'signed'), of(BIG, 'signed'), of(BRK, 'lives'), of(UNCATEGORISED, 'signed')], [2, 1, 5000, 1]);
    assert.equal((await cat.writeCategoryActuals(svcA, { businessId: T, origin: 'manual' })).status, 409);
    await cat.writeCategoryActuals(svcA, { businessId: T, now: Date.now() });
    assert.equal(must(await svcA.from('sales_category_weekly_actuals').select('id').eq('business_id', T)).length, 24);
    return `week of ${closed}: 24 rows = (3 + 1) x 6`;
  });
  await check('temp: Undo removes the 3 imported targets; Undo of a channel edit restores the row; a moved default band goes back', async () => {
    const undo = await cat.undoTargetsImport(svcA, { businessId: T, userId: null, eventId: imported.body.event.id });
    assert.deepEqual([undo.status, undo.body.removed, must(await svcA.from('sales_category_weekly_targets').select('id').eq('business_id', T)).length], [200, 3, 0]);
    const edit = await chan({ op: 'edit', key: BRK, name: 'ZZ Brokers renamed', lives_via_channel: 7000, share: '40%' });
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    const one = async () => (await channelRows()).find(r => r.key === BRK);
    assert.deepEqual([(await one()).name, Number((await one()).lives_via_channel), Number((await one()).share)], ['ZZ Brokers renamed', 7000, 0.4]);
    assert.equal((await cr.undoChannelEvent(svcA, { businessId: T, userId: null, eventId: edit.body.event.id, now: now() })).status, 200);
    assert.deepEqual([(await one()).name, Number((await one()).lives_via_channel), Number((await one()).share)], ['ZZ Brokers', 5000, 0.25]);
    const move = await chan({ op: 'edit', key: BIG, default_band: true });
    assert.deepEqual((await channelRows()).filter(r => r.default_band).map(r => r.key), [BIG]);
    assert.equal((await cr.undoChannelEvent(svcA, { businessId: T, userId: null, eventId: move.body.event.id, now: now() })).status, 200);
    assert.deepEqual((await channelRows()).filter(r => r.default_band).map(r => r.key), [SMALL]);
    return `${must(await svcA.from('sales_channel_events').select('id').eq('business_id', T)).length} channel events`;
  });
  await removeTemp();
  tempLeft = (await Promise.all(['sales_channels', 'sales_channel_events', 'sales_verticals', 'sales_opportunities', 'sales_goals', 'sales_partner_events', 'sales_category_weekly_targets', 'sales_category_weekly_actuals', 'sales_category_scorecard_events', 'sales_settings_events'].map(t => svcA.from(t).select('id', { count: 'exact', head: true }).eq('business_id', T)))).reduce((s, r) => s + (r.count || 0), 0);
} catch (e) { results.push(false); say(`FAIL part A - ${e.message}`); await removeTemp().catch(() => {}); }
globalThis.fetch = realFetch;
say(`part A: ${net.writes} writes, every one inside the temp workspace · rows left behind: ${tempLeft ?? 'not counted'}`);

// ── PART B: the screens, read-only, real data ───────────────────────────────────────────────────────────────────────
const h = await readOnlyBrowser({ port: 3992, capMs: CAP_S * 1000 });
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
const words = (page, sel) => page.evaluate(s => (document.querySelector(s)?.innerText || '').split(/\s+/).filter(Boolean).length, sel);
const api = (page, p) => page.evaluate(async url => { const r = await fetch(url); return { status: r.status, body: await r.json().catch(() => null) }; }, `/api/sales/${B}/goals${p}`);
const open = async (page, view, tab, sel) => { await page.goto(`${h.BASE}/?business=${B}&tab=${tab}&view=${view}`); await page.waitForSelector(sel, { timeout: 90000 }); await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(800); };
const axe0 = async (page, sel) => { const v = await axeViolations(page, sel); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); };
const n2at = async (page, width, name) => { const px = (await overflow(page))[width]; n2[width] = Math.max(n2[width] ?? 0, px); assert.ok(px <= 0, `${name}: ${px} px`); };
const n = v => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 1 }), said = (a, t) => (t == null ? n(a) : `${n(a)} of ${n(t)}`);
// The three states of the page for one feed: closed, one channel open, one vertical open.
async function threeStates(page, width, body, tag, label) {
  const dom = await page.evaluate(() => [...document.querySelectorAll('[data-category]')].map(r => ({ key: r.dataset.category, pills: [...r.querySelectorAll(':scope > [role="row"] .k2-pill')].map(p => p.textContent), band: r.querySelector('[data-band]')?.textContent || null, cells: Object.fromEntries([...r.querySelectorAll(':scope > [role="row"] [data-cell]')].map(c => [c.dataset.cell, c.getAttribute('aria-label')])) })));
  await check(`${width} ${label}: a row per channel the feed returns, in its order - each cell its figures, its band, ONE grey state pill at most`, async () => {
    assert.deepEqual(dom.map(r => [r.key, r.band, r.pills]), body.channels.map(r => [r.channel_key, r.band, r.state ? [r.state] : []]));
    for (const [i, row] of body.channels.entries()) for (const m of body.measures) { const c = row.cells[m.key]; assert.ok(dom[i].cells[m.key].startsWith(`${m.label}: ${said(c.actual, c.target)}${c.to_date ? `, to date ${said(c.to_date.actual, c.to_date.target)}` : ''}`), `${row.label} ${m.key}: ${dom[i].cells[m.key]}`); }
    return `${dom.length} rows · ${dom.length * body.measures.length} cells · pills: ${dom.flatMap(r => r.pills).join(', ') || 'none'}`;
  });
  await check(`${width} ${label}: closed - at most ${WORD_BUDGET} prose words, axe 0, N2 0 px`, async () => { const w = await words(page, '[data-category-goals]'); assert.ok(w <= WORD_BUDGET, `${w} words`); await axe0(page, '[data-category-goals]'); await n2at(page, width, 'Goals'); return `${w} words`; });
  await wholePage(page, `stage4-${tag}-closed-${width}.png`);
  const ch = body.channels.find(r => r.verticals.some(v => v.companies.length)) || body.channels.find(r => r.verticals.length);
  if (!ch) return say(`${width} ${label}: no channel has a vertical - the open states are skipped`);
  const v = ch.verticals.find(x => x.companies.length) || ch.verticals[0];
  await check(`${width} ${label}: one channel open - its verticals as sub-rows in the feed's order, each its six sub-totals; axe 0, N2 0 px`, async () => {
    await page.click(`[data-category="${ch.channel_key}"] > [role="row"] .cg-open`);
    await page.waitForSelector(`[data-verticals="${ch.channel_key}"]`);
    const subs = await page.evaluate(k => [...document.querySelectorAll(`[data-verticals="${k}"] > [data-vertical]`)].map(r => ({ key: r.dataset.vertical, noList: !!r.querySelector('[data-no-list]'), cells: [...r.querySelectorAll('[data-cell]')].map(c => c.getAttribute('aria-label')) })), ch.channel_key);
    assert.deepEqual(subs.map(s => [s.key, s.noList]), ch.verticals.map(x => [x.vertical_key, x.no_list]));
    for (const [i, x] of ch.verticals.entries()) body.measures.forEach((m, j) => assert.ok(subs[i].cells[j].startsWith(`${m.label}: ${n(x.cells[m.key].actual)}`), `${x.label} ${m.key}: ${subs[i].cells[j]}`));
    await axe0(page, '[data-category-goals]'); await n2at(page, width, 'Goals channel open');
    return `${ch.label}: ${subs.length} verticals · ${subs.filter(s => s.noList).length} with the no list pill`;
  });
  await wholePage(page, `stage4-${tag}-channel-${width}.png`);
  await check(`${width} ${label}: one vertical open - its companies in the feed's order (25 then Show all), stage, owner, tier; axe 0, N2 0 px`, async () => {
    await page.click(`[data-verticals="${ch.channel_key}"] > [data-vertical="${v.vertical_key}"] .cg-open`);
    await page.waitForSelector(`[data-verticals="${ch.channel_key}"] [data-drawer="${v.vertical_key}"], [data-verticals="${ch.channel_key}"] .cg-drawrow`);
    const got = await page.evaluate(k => [...document.querySelectorAll(`[data-drawer="${k}"] [data-line]`)].map(l => [l.dataset.line, l.querySelector('[data-line-owner]').dataset.lineOwner, l.querySelector('[data-tier]')?.dataset.tier || null]), v.vertical_key);
    assert.deepEqual(got, v.companies.slice(0, 25).map(c => [c.key, c.owner_user_id || 'none', c.tier || null]));
    assert.equal(await page.$$eval('[data-show-all]', e => e.length), v.companies.length > 25 ? 1 : 0);
    await axe0(page, '[data-category-goals]'); await n2at(page, width, 'Goals vertical open');
    return `${ch.label} › ${v.label}: ${got.length} of ${v.companies.length} lines`;
  });
  await wholePage(page, `stage4-${tag}-vertical-${width}.png`);
  return { ch, v };
}

let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  const realChannels = must(await h.svc.from('sales_channels').select('id', { count: 'exact', head: true }).eq('business_id', B).is('archived_at', null).then(r => ({ data: r.count, error: r.error })));
  const staleRows = must(await h.svc.from('sales_category_weekly_actuals').select('vertical_key, week_start, source').eq('business_id', B).eq('vertical_key', UNCATEGORISED));
  say(`real workspace: ${realChannels} live channel rows · ${staleRows.length} stored 'uncategorised' actual rows from before the channels${staleRows.length ? ` (weeks ${[...new Set(staleRows.map(r => String(r.week_start).slice(0, 10)))].join(', ')})` : ''}`);
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();

    // Home › Goals, real rows
    await open(page, 'goals', 'dashboard', '[data-category-goals]');
    const real = await api(page, '/category-scorecard?window=week');
    assert.equal(real.status, 200, JSON.stringify(real.body));
    if (width === 1440 && realChannels === 0) await check('1440 real: no channel rows - GET returns ONE row, Uncategorised, holding every company: its to-date and 12-month figures = the business totals counted here from the read set', async () => {
      const year = (await api(page, '/category-scorecard?window=12m')).body;
      assert.deepEqual(year.channels.map(r => r.channel_key), [UNCATEGORISED]);
      const row = year.channels[0], inputs = await cat.categoryReads.inputs(h.svc, B), today = laDateString(new Date()), week = mondayOf(today);
      const weeks = new Set(weeksBetween(addDays(week, -51 * 7), week)), inWindow = d => !!d && weeks.has(mondayOf(String(d).slice(0, 10)));
      // counted a second way, from the read set's own rows rather than the reader's cells
      const contacted = inputs.companies.filter(c => c.id && inWindow(c.first_touch)).length;
      const facts = cat.categoryFacts(inputs), reached = facts.list.filter(f => STAGE_MEASURES.some(m => f.days[m]));
      const total = m => facts.list.filter(f => inWindow(f.days[m])).length;
      const stored = new Set(staleRows.map(r => String(r.week_start).slice(0, 10)).filter(w => weeks.has(w) && w < week));
      assert.equal(row.companies, reached.length, 'every company that reached a stage is in the one row');
      assert.equal(row.verticals.reduce((s, v) => s + v.companies.length, 0), reached.length, 'and in exactly one of its verticals');
      if (stored.size) return `${reached.length} companies in the one row; ${stored.size} closed week(s) read their stored rows, so the 12-month cells are not compared`;
      assert.deepEqual(Object.fromEntries(STAGE_MEASURES.map(m => [m, row.cells[m].actual])), Object.fromEntries(STAGE_MEASURES.map(m => [m, total(m)])));
      assert.equal(row.cells.contacted.actual, contacted, 'contacted = the funnel companies first touched in the window');
      for (const m of CATEGORY_MEASURES) assert.equal(row.verticals.reduce((s, v) => s + v.cells[m].actual, 0), row.cells[m].actual, `the verticals sum to the row: ${m}`);
      return `${reached.length} companies · 12 months: ${STAGE_MEASURES.map(m => `${m} ${row.cells[m].actual}`).join(' · ')} · lives ${n(row.cells.lives.actual)} · the ${row.verticals.length} verticals sum to the row on all six`;
    });
    await check(`${width} real: header, six heads with an info mark each, the footer; with no channel the page says so and points the owner at Settings › Plan`, async () => {
      const f = await page.evaluate(() => ({ heads: [...document.querySelectorAll('[data-head]')].map(e => e.innerText.replace(/\s*i$/, '').trim().toLowerCase()), marks: document.querySelectorAll('[data-head] [data-dial-info]').length, foot: [...document.querySelectorAll('[data-goals-foot] > *')].map(e => e.innerText.trim()), empty: document.querySelector('[data-goals-empty]')?.innerText || null, first: document.querySelector('[role="columnheader"]').innerText.split('\n')[0].trim().toLowerCase() }));
      assert.deepEqual([f.heads, f.marks, f.foot, f.first], [['in sequence', 'contacted', 'replied', 'first meeting', 'signed', 'lives'], 6, ['Write now', 'Import category targets', 'Export'], 'channel']);
      assert.equal(!!f.empty, real.body.channels.every(r => r.channel_key === UNCATEGORISED));
      return f.empty || `${real.body.channels.length} rows`;
    });
    const picked = await threeStates(page, width, real.body, 'goals', 'real');
    if (width === 1440 && picked?.v.companies.length) await check('1440 real: a company line opens the quick company window with "Open full ▸"', async () => {
      await page.click(`[data-drawer="${picked.v.vertical_key}"] [data-line]`);
      await page.waitForSelector('[role="dialog"]', { timeout: 60000 });
      await page.waitForFunction(() => /Open full/.test(document.querySelector('[role="dialog"]')?.innerText || ''), null, { timeout: 60000 });
      await page.keyboard.press('Escape');
    });

    // Home › Goals, fed the temp workspace's GET body (the three invented channels) - a FIXTURE feed, not real rows
    if (fixture) {
      await page.route(`**/api/sales/${B}/goals/category-scorecard?*`, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) }));
      await open(page, 'goals', 'dashboard', '[data-category-goals]');
      await threeStates(page, width, fixture, 'fixture', 'FIXTURE feed (the temp workspace’s GET body)');
      await page.unroute(`**/api/sales/${B}/goals/category-scorecard?*`);
    }

    // Settings › Plan › Channels
    await open(page, 'plan', 'settings', '[data-channels-settings]');
    await check(`${width}: Settings › Plan › Channels - the route's rows (nothing seeded: the empty line while there are none), ＋ Channel for the owner; axe 0, N2 0 px`, async () => {
      const st = (await api(page, '/channels')).body;
      const f = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-channel]')].map(r => r.dataset.channel), empty: !!document.querySelector('[data-channels-empty]'), add: document.querySelectorAll('[data-add-channel]').length, before: !!(document.querySelector('[data-channels-settings]').compareDocumentPosition(document.querySelector('[data-category-plan]')) & Node.DOCUMENT_POSITION_FOLLOWING) }));
      assert.deepEqual([f.rows, f.empty, f.add, f.before], [st.channels.map(c => c.key), !st.channels.length, 1, true]);
      await axe0(page, '[data-channels-settings]'); await n2at(page, width, 'Plan');
      return `${f.rows.length} channels · can_edit ${st.can_edit}`;
    });
    await page.click('[data-add-channel]');
    await page.waitForSelector('[data-channel-modal="new"]');
    await check(`${width}: ＋ Channel opens the one modal - name, kind, band and default band for an employer, the share field says how it reads; axe 0`, async () => {
      await page.fill('[data-field="share"] input', '25');
      const f = await page.evaluate(() => ({ fields: [...document.querySelectorAll('[data-channel-modal] [data-field]')].map(e => e.dataset.field), share: document.querySelector('[data-field="share"]').innerText }));
      assert.deepEqual(f.fields, ['name', 'kind', 'headcount_min', 'headcount_max', 'default_band', 'lives_via_channel', 'lives_basis', 'lives_target', 'share', 'deal_size', 'meetings_per_week', 'owner', 'counts_as']);
      assert.ok(f.share.includes('reads as 25 %'), f.share);
      await axe0(page, '[data-channel-modal]');
    });
    await wholePage(page, `stage4-channels-modal-${width}.png`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    if (await page.$('[data-channel-modal]')) { await page.keyboard.press('Enter'); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    await open(page, 'plan', 'settings', '[data-channels-settings]');
    await wholePage(page, `stage4-plan-${width}.png`);

    // Settings › Verticals
    await open(page, 'verticals', 'settings', '[data-vertical-lists]');
    await check(`${width}: Settings › Verticals - a Channel cell per live vertical: the route's options ("Direct employers" once), or "add channels first" while there is none; axe 0, N2 0 px`, async () => {
      const st = (await api(page, '/verticals')).body;
      const f = await page.evaluate(() => [...document.querySelectorAll('[data-list-row]')].map(r => { const c = r.querySelector('[data-row-channel]'); return { key: r.dataset.listRow, options: c?.tagName === 'SELECT' ? [...c.options].map(o => o.textContent) : null, value: c?.tagName === 'SELECT' ? c.value : c?.innerText }; }));
      assert.deepEqual(f.map(r => r.key), st.verticals.map(v => v.key));
      if (st.channels.length) assert.deepEqual(f.map(r => [r.options, r.value]), st.verticals.map(v => [['No channel', ...st.channels.map(c => c.label)], v.channel || '']));
      else assert.ok(f.every(r => r.value === 'add channels first'), JSON.stringify(f[0]));
      await axe0(page, '[data-verticals-settings]'); await n2at(page, width, 'Verticals');
      return `${f.length} rows · ${st.channels.length} channel options`;
    });
    await wholePage(page, `stage4-verticals-${width}.png`);

    // Home › Overview: the one line
    await open(page, 'overview', 'dashboard', '[data-home]');
    await check(`${width}: Overview - the one line counts channels, from the Monday read`, async () => {
      const c = (await api(page, '/weekly-targets/monday')).body.categories;
      assert.ok(c && !c.error, `categories: ${c?.error}`);
      const want = c.now.with_target ? `Goals: ${c.now.green} of ${c.now.with_target} channels green ▸` : 'Goals: no channel has a target yet ▸';
      await page.waitForSelector('[data-home-goals]', { timeout: 60000 });
      assert.equal(await page.$eval('[data-home-goals]', e => e.innerText), want);
      await axe0(page, '[data-home-goals]'); await n2at(page, width, 'Overview');
      return `${want} · Monday block: ${c.rows.length} channel rows`;
    });
    await ctx.close();
  }
  // side by side: 1440 beside 390, one picture per state
  const ctx = await h.context(1440), page = await ctx.newPage();
  for (const name of ['goals-closed', 'goals-channel', 'goals-vertical', 'fixture-closed', 'fixture-channel', 'fixture-vertical', 'plan', 'verticals']) {
    const a = path.join(OUT, `stage4-${name}-1440.png`), b = path.join(OUT, `stage4-${name}-390.png`);
    if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
    const html = path.join(OUT, `stage4-sidebyside-${name}.html`), note = name.startsWith('fixture') ? 'localhost, FIXTURE feed: the temp workspace’s GET body (three invented channels)' : 'localhost, real rows';
    fs.writeFileSync(html, `<!doctype html><body style="margin:0;background:#0B0E12;color:#A8B2C0;font:13px system-ui;padding:16px"><div style="display:flex;gap:24px;align-items:flex-start"><div><div style="padding:6px 0">1440 · ${note}</div><img src="file://${a}" style="width:1100px;border:1px solid #2E3540"></div><div><div style="padding:6px 0">390</div><img src="file://${b}" style="width:390px;border:1px solid #2E3540"></div></div></body>`);
    await page.setViewportSize({ width: 1100 + 390 + 80, height: 900 });
    await page.goto(`file://${html}`);
    await page.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0));
    await page.screenshot({ path: path.join(OUT, `stage4-sidebyside-${name}.png`), fullPage: true });
    fs.unlinkSync(html);
    pngs.push(`stage4-sidebyside-${name}.png`);
  }
  await ctx.close();
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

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
