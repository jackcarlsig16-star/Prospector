// category-scorecard-v1 Stage 3 - the surfaces, live on localhost as Jack over the real sales workspace.
//   caffeinate -i node scripts/verify/category-scorecard-v1-stage3.mjs [--cap <seconds>]
// DECLARED before it runs:
//   scope  PART A (writes, a temp workspace only): the new save routes on the real database, so the real CHECKs are
//          exercised - a vertical's Apollo lists + lives figure + basis through plan -> act -> undo, and the start
//          date through save -> undo. One temp workspace ("ZZ CS3 …"): 16 default verticals, 1 invented list-read
//          row, about 12 writes. Deleted at the end (ON DELETE CASCADE), also on abort. Every non-GET that does not
//          name the temp workspace is refused at the fetch seam.
//          PART B (read-only browser, HomeLover): 8 page loads (Goals, Overview, Settings › Verticals, Settings ›
//          Plan at 1440 and 390) + the Monday report's email rendered from GET goals/weekly-targets/monday. About
//          300 data requests, est. 4 min, cap 420 s (--cap). The browser refuses every non-GET.
//   PAID   0 Claude calls · Apollo 0 (the local server has no key; "Read Apollo lists now" is never clicked) · sends 0
// PNGs: .screenshots/category-scorecard-v1/ · report: audits/category-scorecard-v1-stage3-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'category-scorecard-v1', STAGE = 'category-scorecard-v1-stage3';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const DECLARED_REQUESTS = 300, WORD_BUDGET = 400, OVERVIEW_BEFORE = 1195;
const WATCHED = ['sales_verticals', 'sales_vertical_events', 'sales_category_scorecard_events', 'sales_category_weekly_targets', 'sales_category_weekly_actuals', 'sales_settings_events'];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 420), T0 = Date.now();
const OUT = path.join(ROOT, '.screenshots', SPEC), REPORT = path.join(ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0]}`); }
};
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
say(`${STAGE} · declared: a temp workspace for about 12 writes · 8 page loads, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · paid 0 · Apollo 0`);

// ── PART A: the save routes, in a temp workspace on the real database ────────────────────────────────────────────────
const supaHost = new URL(process.env.SUPABASE_URL).host, MARK = 'ZZ CS3 ';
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
let tempLeft = null;
try {
  const { loadVerticals } = await import('../../api/sales/verticals.js');
  const vr = await import('../../api/sales/verticalRoutes.js');
  const cat = await import('../../api/sales/categoryScorecard.js');
  const { undoSettingsEvent } = await import('../../api/sales/settingsEvents.js');
  const tag = `${MARK}${Date.now().toString(36)}`;
  temp.id = must(await svcA.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id, NOW = Date.now();
  await loadVerticals(svcA, T);
  must(await svcA.from('sales_category_scorecard_events').insert({ business_id: T, kind: 'read_lists', after: { labels: [{ id: 'zz-list-1', name: 'ZZ-PEO', count: 2 }, { id: 'zz-list-2', name: 'ZZ-PLT', count: 1 }] }, detail: { line: 'temp' }, origin: 'system', at: new Date(NOW - 60000).toISOString() }).select('id'));
  const rowOf = async key => must(await svcA.from('sales_verticals').select('apollo_label_ids, apollo_label_names, lives_via_channel, lives_basis').eq('business_id', T).eq('key', key).single());

  await check('temp: a vertical takes its Apollo lists, lives figure and basis through plan -> act; the plan writes nothing; Undo puts it back', async () => {
    const plan = await vr.planVertical(svcA, { businessId: T, body: { op: 'edit', key: 'peo_platforms', apollo_label_ids: ['zz-list-1', 'zz-list-2'], lives_via_channel: 1200.5, lives_basis: 'temp check' } });
    assert.equal(plan.status, 200, JSON.stringify(plan.body));
    assert.deepEqual((await rowOf('peo_platforms')).apollo_label_ids, []);
    const done = await vr.actVertical(svcA, { businessId: T, userId: null, body: plan.body.confirm, now: NOW });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const row = await rowOf('peo_platforms');
    assert.deepEqual([row.apollo_label_ids, row.apollo_label_names, Number(row.lives_via_channel), row.lives_basis], [['zz-list-1', 'zz-list-2'], ['ZZ-PEO', 'ZZ-PLT'], 1200.5, 'temp check']);
    const state = (await (await import('../../api/sales/apolloLists.js')).listsState(svcA, T)).body;
    assert.deepEqual(state.labels.map(l => l.mapped), [true, true]);
    const undo = await vr.undoVerticalEvent(svcA, { businessId: T, userId: null, eventId: done.body.event.id, now: NOW + 1000 });
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    const back = await rowOf('peo_platforms');
    assert.deepEqual([back.apollo_label_ids, back.apollo_label_names, back.lives_via_channel, back.lives_basis], [[], [], null, null]);
    return plan.body.lines.join(' | ');
  });
  await check('temp: a list outside the last read, a negative lives figure and a 141-character basis are refused before any write', async () => {
    const codes = [];
    for (const body of [{ apollo_label_ids: ['zz-unknown'] }, { lives_via_channel: -1 }, { lives_basis: 'x'.repeat(141) }]) codes.push((await vr.planVertical(svcA, { businessId: T, body: { op: 'edit', key: 'retail', ...body } })).status);
    assert.deepEqual(codes, [400, 400, 400]);
  });
  await check('temp: the start date saves a Monday only, with one settings event; Undo empties it again', async () => {
    assert.equal((await cat.saveStart(svcA, { businessId: T, userId: null, body: { value: '2026-12-15' } })).status, 400);
    const saved = await cat.saveStart(svcA, { businessId: T, userId: null, body: { value: '2026-12-14' } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await cat.loadStart(svcA, T)).body.value, '2026-12-14');
    const undo = await undoSettingsEvent(svcA, { businessId: T, userId: null, eventId: saved.body.event_id, keys: ['category_scorecard_start'] });
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    const after = (await cat.loadStart(svcA, T)).body;
    assert.equal(after.value, null);
    return `last change read back: ${after.last ? (after.last.undo ? 'undone' : 'set') : 'none'}`;
  });
  await check('temp: the reader and the Monday block answer for a workspace with nothing in it', async () => {
    const r = await cat.loadCategoryScorecard(svcA, T, { window: 'week' });
    assert.deepEqual([r.status, r.body.rows.length, r.body.summary.with_target, r.body.last_synced != null], [200, 0, 0, true]);
  });
  await removeTemp();
  tempLeft = (await Promise.all(['sales_verticals', 'sales_vertical_events', 'sales_category_scorecard_events', 'sales_settings_events'].map(t => svcA.from(t).select('id', { count: 'exact', head: true }).eq('business_id', T)))).reduce((s, r) => s + (r.count || 0), 0);
} catch (e) { results.push(false); say(`FAIL part A - ${e.message}`); await removeTemp().catch(() => {}); }
globalThis.fetch = realFetch;
say(`part A: ${net.writes} writes, every one inside the temp workspace · rows left behind: ${tempLeft ?? 'not counted'}`);

// ── PART B: the screens, read-only, real data ───────────────────────────────────────────────────────────────────────
const { buildMondayEmail } = await import('../../api/sales/teamEmails/mondayEmail.js');
const h = await readOnlyBrowser({ port: 3991, capMs: CAP_S * 1000 });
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

let tables = null, mondayBody = null;
const measured = {};
try {
  tables = await watch(h.svc, WATCHED);
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();

    // Home › Goals
    await open(page, 'goals', 'dashboard', '[data-category-goals]');
    const read = await api(page, '/category-scorecard?window=week');
    await check(`${width}: Goals - one row per category the API returns, in its order, each cell the API's own figures`, async () => {
      assert.equal(read.status, 200);
      const dom = await page.evaluate(() => [...document.querySelectorAll('[data-category]')].map(r => ({ key: r.dataset.category, cells: Object.fromEntries([...r.querySelectorAll('[data-cell]')].map(c => [c.dataset.cell, c.getAttribute('aria-label')])) })));
      assert.deepEqual(dom.map(r => r.key), read.body.rows.map(r => r.vertical_key));
      const n = v => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 1 }), said = (a, t) => (t == null ? n(a) : `${n(a)} of ${n(t)}`);
      let cells = 0;
      for (const [i, row] of read.body.rows.entries()) for (const m of read.body.measures) { const c = row.cells[m.key]; assert.ok(dom[i].cells[m.key].startsWith(`${m.label}: ${said(c.actual, c.target)}${c.to_date ? `, to date ${said(c.to_date.actual, c.to_date.target)}` : ''}`), `${row.label} ${m.key}: ${dom[i].cells[m.key]}`); cells += 1; }
      return `${dom.length} rows · ${cells} cells · summary ${read.body.summary.green} of ${read.body.summary.with_target} green`;
    });
    await check(`${width}: Goals - header (since, last synced or "not yet synced"), six heads with an info mark each, the footer`, async () => {
      const f = await page.evaluate(() => ({ since: document.querySelector('[data-goals-since]')?.innerText, synced: document.querySelector('[data-goals-synced]')?.innerText, heads: [...document.querySelectorAll('[data-head]')].map(e => e.innerText.replace(/\s*i$/, '').trim()), marks: document.querySelectorAll('[data-head] [data-dial-info]').length, foot: [...document.querySelectorAll('[data-goals-foot] > *')].map(e => e.innerText.trim()), seg: [...document.querySelectorAll('[data-category-goals] .k2-seg button')].map(b => b.innerText) }));
      assert.deepEqual([f.heads.map(s => s.toLowerCase()), f.marks, f.seg], [['in sequence', 'contacted', 'replied', 'first meeting', 'signed', 'lives'], 6, ['Week', 'To date', '12 months']]);
      assert.deepEqual(f.foot, ['Write now', 'Import category targets', 'Export']);
      assert.ok(read.body.list_read && read.body.last_write ? /^Last synced /.test(f.synced) : f.synced === 'not yet synced', f.synced);
      return `${f.since} · ${f.synced}`;
    });
    if (width === 1440) await check(`1440: Goals is at most ${WORD_BUDGET} words with every drawer closed`, async () => { measured.goals = await words(page, '[data-category-goals]'); assert.ok(measured.goals <= WORD_BUDGET, `${measured.goals} words`); return `${measured.goals} words`; });
    await check(`${width}: Goals closed - axe 0, N2 0 px`, async () => { await axe0(page, '[data-category-goals]'); await n2at(page, width, 'Goals'); });
    await wholePage(page, `stage3-goals-closed-${width}.png`);
    const target = read.body.rows.find(r => r.companies.length);
    if (target) {
      await check(`${width}: Goals - a row opens in place to its companies (the API's order, 25 then Show all), each line with stage, owner, last touch`, async () => {
        await page.click(`[data-category="${target.vertical_key}"] .cg-open`);
        await page.waitForSelector(`[data-drawer="${target.vertical_key}"]`);
        const dom = await page.evaluate(k => [...document.querySelectorAll(`[data-drawer="${k}"] [data-line]`)].map(l => ({ key: l.dataset.line, owner: l.querySelector('[data-line-owner]').dataset.lineOwner, tier: l.querySelector('[data-tier]')?.dataset.tier || null })), target.vertical_key);
        const want = target.companies.slice(0, 25);
        assert.deepEqual(dom.map(l => l.key), want.map(c => c.key));
        assert.deepEqual(dom.map(l => [l.owner, l.tier]), want.map(c => [c.owner_user_id || 'none', c.tier || null]));
        assert.equal(await page.$$eval('[data-show-all]', e => e.length), target.companies.length > 25 ? 1 : 0);
        return `${target.label}: ${dom.length} of ${target.companies.length} lines · ${want.filter(c => c.owner_user_id).length} with an owner dot · ${want.filter(c => c.tier).length} with a tier pill · every drawer: ${read.body.rows.flatMap(r => r.companies).filter(c => c.tier).length} of ${read.body.rows.flatMap(r => r.companies).length} companies carry a tier`;
      });
      await check(`${width}: Goals one drawer open - axe 0, N2 0 px`, async () => { await axe0(page, '[data-category-goals]'); await n2at(page, width, 'Goals open'); });
      await wholePage(page, `stage3-goals-open-${width}.png`);
      if (width === 1440) await check('1440: a drawer line opens the quick company window with "Open full ▸"', async () => {
        await page.click(`[data-drawer="${target.vertical_key}"] [data-line]`);
        await page.waitForSelector('[role="dialog"]', { timeout: 60000 });
        await page.waitForFunction(() => /Open full/.test(document.querySelector('[role="dialog"]')?.innerText || ''), null, { timeout: 60000 });
        await page.keyboard.press('Escape');
      });
    } else say(`${width}: no category has a company yet - the drawer PNG is skipped`);

    // Home › Overview
    await open(page, 'overview', 'dashboard', '[data-home]');
    await page.waitForSelector('[data-targets-box]', { timeout: 90000 });
    const monday = await api(page, '/weekly-targets/monday');
    mondayBody ||= monday.body;
    await check(`${width}: Overview - ONE line under the dials, the Monday read's own count, opening Goals`, async () => {
      const c = (await api(page, '/weekly-targets/monday')).body.categories;
      assert.ok(c && !c.error, `categories: ${c?.error}`);
      const want = c.now.with_target ? `Goals: ${c.now.green} of ${c.now.with_target} categories green ▸` : 'Goals: no category has a target yet ▸';
      await page.waitForSelector('[data-home-goals]', { timeout: 60000 });
      const f = await page.evaluate(() => { const l = document.querySelectorAll('[data-home-goals]'), strip = document.querySelector('[data-targets-strip]'); return { n: l.length, text: l[0].innerText, after: !!(strip.compareDocumentPosition(l[0]) & Node.DOCUMENT_POSITION_FOLLOWING), strip: strip.innerText.split(/\s+/).filter(Boolean).length }; });
      assert.deepEqual([f.n, f.text, f.after], [1, want, true]);
      if (width === 1440) { measured.overview = await words(page, '[data-home]'); measured.strip = f.strip; measured.line = want.split(/\s+/).length; }
      return f.text;
    });
    await check(`${width}: Overview - the line: axe 0; the page: N2 0 px`, async () => { await axe0(page, '[data-home-goals]'); await n2at(page, width, 'Overview'); });
    await wholePage(page, `stage3-overview-${width}.png`);
    await check(`${width}: the Overview line opens Home › Goals`, async () => { await page.click('[data-home-goals]'); await page.waitForSelector('[data-category-goals]', { timeout: 90000 }); assert.equal(new URL(page.url()).searchParams.get('view'), 'goals'); });

    // Settings › Verticals
    await open(page, 'verticals', 'settings', '[data-vertical-lists]');
    await check(`${width}: Settings › Verticals - a row per live vertical with its stored lists and lives, the ledger line, Read Apollo lists now`, async () => {
      const st = (await api(page, '/category-scorecard/lists')).body, live = st.verticals.filter(v => !v.archived);
      const f = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-list-row]')].map(r => ({ key: r.dataset.listRow, lists: [...r.querySelectorAll('[data-list]')].map(x => x.dataset.list), suggested: r.querySelectorAll('[data-suggested]').length })), ledger: document.querySelector('[data-lists-ledger]').innerText, read: document.querySelectorAll('[data-read-lists]').length, ai: document.querySelectorAll('[data-read-lists].k2-ai').length }));
      assert.deepEqual(f.rows.map(r => [r.key, r.lists]), live.map(v => [v.key, v.apollo_label_ids]));
      assert.deepEqual([f.ledger, f.read, f.ai], [st.last_read?.line || 'The Apollo lists have not been read yet.', 1, 0]);
      return `${f.rows.length} rows · ${st.labels.length} lists on file · ${f.rows.reduce((s, r) => s + r.suggested, 0)} suggested by code · ledger: ${f.ledger}`;
    });
    await check(`${width}: Settings › Verticals - axe 0, N2 0 px`, async () => { await axe0(page, '[data-verticals-settings]'); await n2at(page, width, 'Verticals'); });
    await wholePage(page, `stage3-verticals-${width}.png`);

    // Settings › Plan
    await open(page, 'plan', 'settings', '[data-category-plan]');
    await check(`${width}: Settings › Plan - the Start row reads the route's date, Import category targets is there; axe 0, N2 0 px`, async () => {
      const st = (await api(page, '/category-scorecard/start')).body;
      const f = await page.evaluate(() => ({ value: document.querySelector('#category-start')?.value, rows: [...document.querySelectorAll('[data-category-plan] [data-row]')].map(r => r.dataset.row), changed: document.querySelector('[data-category-plan] [data-row-changed]').innerText }));
      assert.deepEqual([f.value, f.rows], [st.value || '', ['category_scorecard_start', 'category_targets']]);
      await axe0(page, '[data-category-plan]'); await n2at(page, width, 'Plan');
      return f.changed;
    });
    await wholePage(page, `stage3-plan-${width}.png`);

    // The Monday report: the email, built from the route's body
    await check(`${width}: the Monday report - "By category" between the gauges and the decision, a row per category that carries a figure`, async () => {
      const c = mondayBody.categories, mail = buildMondayEmail(mondayBody);
      assert.ok(c && !c.error, `categories: ${c?.error}`);
      assert.equal(mail.categories, c.rows.length);
      if (c.rows.length) assert.ok(mail.text.indexOf('BY CATEGORY') > mail.text.indexOf('ACTUALS') && mail.text.indexOf('BY CATEGORY') < mail.text.indexOf('ONE DECISION'), 'order');
      assert.ok(!/@/.test(mail.text), 'an address in the text');
      await page.goto('about:blank'); await page.setContent(mail.html); await page.waitForTimeout(300);
      await n2at(page, width, 'Monday report');
      await page.screenshot({ path: path.join(OUT, `stage3-monday-${width}.png`), fullPage: true }); pngs.push(`stage3-monday-${width}.png`);
      return `week of ${mondayBody.week_start} · ${c.rows.length} categories · ${c.summary.green} of ${c.summary.with_target} green`;
    });
    await ctx.close();
  }
  // side by side: 1440 beside 390, one picture per screen
  const ctx = await h.context(1440), page = await ctx.newPage();
  for (const name of ['goals-closed', 'goals-open', 'overview', 'verticals', 'monday']) {
    const a = path.join(OUT, `stage3-${name}-1440.png`), b = path.join(OUT, `stage3-${name}-390.png`);
    if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
    const html = path.join(OUT, `stage3-sidebyside-${name}.html`);
    fs.writeFileSync(html, `<!doctype html><body style="margin:0;background:#0B0E12;color:#A8B2C0;font:13px system-ui;padding:16px"><div style="display:flex;gap:24px;align-items:flex-start"><div><div style="padding:6px 0">1440 · localhost, real rows</div><img src="file://${a}" style="width:1100px;border:1px solid #2E3540"></div><div><div style="padding:6px 0">390</div><img src="file://${b}" style="width:390px;border:1px solid #2E3540"></div></div></body>`);
    await page.setViewportSize({ width: 1100 + 390 + 80, height: 900 });
    await page.goto(`file://${html}`);
    await page.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0));
    await page.screenshot({ path: path.join(OUT, `stage3-sidebyside-${name}.png`), fullPage: true });
    fs.unlinkSync(html);
    pngs.push(`stage3-sidebyside-${name}.png`);
  }
  await ctx.close();
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const moved = tables ? await tables.done({ kept: {} }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say(`words at 1440: Goals ${measured.goals ?? '—'} (budget ${WORD_BUDGET}, drawers closed) · Overview ${measured.overview ?? '—'} vs ${OVERVIEW_BEFORE} at Stage 0 (the new line is ${measured.line ?? '—'} words; the 2027 targets strip ${measured.strip ?? '—'})`);
say('paid: 0/0 · $0 · Apollo 0');
say(moved.tables);
say(tempLeft === 0 && moved.restored ? moved.line : `restored: NO - temp rows left ${tempLeft}; ${moved.line}`);
say(`PNGs: .screenshots/${SPEC}/ ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored && tempLeft === 0 ? 0 : 1);
