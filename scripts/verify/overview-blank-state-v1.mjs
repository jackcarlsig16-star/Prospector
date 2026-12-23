// overview-blank-state-v1 - live on localhost as Jack over the real sales workspace, read-only.
//   caffeinate -i node scripts/verify/overview-blank-state-v1.mjs --before     (on the base build, before the first edit)
//   caffeinate -i node scripts/verify/overview-blank-state-v1.mjs              (on the built tree)
// DECLARED before it runs:
//   scope: 2 loads of Home › Overview (1440, 390) + 1 load of Settings › Plan after the Import link at each width,
//          about 90 data requests · est. 60 s · cap 300 s (--cap)
//   PAID: 0 Claude calls · Apollo 0 · sends 0
//   writes: none (the browser refuses every non-GET)
// PNGs: .screenshots/overview-blank-state-v1/ · report: audits/overview-blank-state-v1-live.txt (before: -before.json)
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';
import { sidebyside } from './lib/sidebyside.mjs';

const SPEC = 'overview-blank-state-v1', STAGE = SPEC;
const DECLARED_REQUESTS = 90, STAGE0_WORDS = 1203;
const WATCHED = ['sales_weekly_targets', 'sales_weekly_actuals', 'sales_weekly_events'];
const BEFORE = process.argv.includes('--before'), MODE = BEFORE ? 'before' : 'after';
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 300);

const h = await readOnlyBrowser({ port: 3990, capMs: CAP_S * 1000 });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`), BEFORE_JSON = path.join(h.ROOT, 'audits', `${SPEC}-before.json`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {}, measured = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0]}`); }
};
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const png = name => path.join(OUT, name);
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: png(file), fullPage: true });
  await page.locator('[data-targets-strip]').screenshot({ path: png(file.replace('overview', 'strip')) });
  // The panel's own picture is taken with the strip out of the flow, so it sits at one offset before and after: a
  // fraction of a pixel of offset moves the hairlines' and the letters' edges, and the two files would never match.
  const hide = await page.addStyleTag({ content: '[data-targets-strip]{display:none!important}' });
  await page.waitForTimeout(300);
  await page.locator('[data-monday-panel]').screenshot({ path: png(file.replace('overview', 'monday')) });
  await hide.evaluate(el => el.remove());
  await page.setViewportSize(size);
  pngs.push(file);
}
const words = (page, sel) => page.evaluate(s => (document.querySelector(s)?.innerText || '').split(/\s+/).filter(Boolean).length, sel);
const weekWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
// D1 from the route's body, written again here on purpose: the page is checked against the read, not against itself.
const drawsBody = g => {
  if (g.actual == null && g.text && g.text !== 'no target set') return false;
  if (g.basis_unmatched) return true;
  if (g.target == null) return g.actual != null && g.cap > 0;
  return Number(g.target) > 0 && ['green', 'amber', 'red'].includes(g.colour);
};
const stripFacts = page => page.evaluate(() => {
  const row = name => {
    const grid = document.querySelector(`[data-dials="${name}"]`), list = document.querySelector(`[data-not-yet="${name}"]`);
    return {
      grid: !!grid, columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
      drawn: grid ? [...grid.querySelectorAll('[data-gauge]')].map(c => c.dataset.gauge) : [],
      rings: grid ? grid.querySelectorAll('[data-dial-ring]').length : 0,
      notYet: list ? [...list.querySelectorAll('[data-not-yet-row]')].map(r => ({ key: r.dataset.notYetRow, text: r.querySelector('[data-not-yet-text]').innerText.trim(), info: r.querySelectorAll('[data-dial-info]').length, link: r.querySelectorAll('[data-import-list]').length })) : [],
    };
  };
  return {
    week: row('week'), year: row('year'), rings: document.querySelectorAll('[data-targets-strip] [data-dial-ring]').length,
    yearHead: [...document.querySelectorAll('[data-targets-strip] h3')].map(x => x.innerText), starts: document.querySelector('[data-year-starts]')?.innerText ?? null,
    quarter: !!document.querySelector('[data-targets-quarter]'), under: document.querySelectorAll('[data-gauge-under]').length,
    monday: document.querySelector('[data-monday-panel]').innerText,
  };
});

say(`${STAGE} (${MODE}) · declared: 2 loads of Overview + Settings › Plan after the Import link, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · paid 0 · Apollo 0 · writes none`);
let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    const read = page.waitForResponse(r => /\/goals\/weekly-targets\/monday/.test(r.url()) && r.status() === 200, { timeout: 120000 });
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
    const body = await (await read).json();
    await page.waitForSelector('[data-targets-box]', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800);
    const wk = body.this_week, year = body.to_date, f = await stripFacts(page);
    if (width === 1440) {
      measured.words = await words(page, '[data-home]'); measured.strip = await words(page, '[data-targets-strip]'); measured.rings = f.rings; measured.monday = f.monday;
      say(`the read: week of ${wk.week_start} · target ${JSON.stringify(wk.target)} · categories.start ${body.categories?.start ?? body.categories?.error ?? '—'} · to_date ${year ? 'present' : 'absent'}${year?.plan ? ` · plan ${JSON.stringify(year.plan)}` : ''}`);
      for (const g of [...wk.gauges, ...(year?.gauges || [])]) say(`  ${g.key} actual ${g.actual} target ${g.target} colour ${g.colour} text ${g.text ?? '—'}${g.cap != null ? ` cap ${g.cap}` : ''}${g.basis_unmatched ? ' basis_unmatched' : ''} -> ${drawsBody(g) ? 'draws' : 'not yet'}`);
      say(`words at 1440: Overview ${measured.words} · the strip ${measured.strip} · rings on the page ${f.rings}`);
    }
    if (!BEFORE) {
      const wantWeek = wk.gauges.filter(drawsBody).map(g => g.key), restWeek = wk.gauges.filter(g => !drawsBody(g)).map(g => g.key);
      const plan = wk.target?.phase === 'plan' || (!wk.target?.phase && /^W\d+$/.test(wk.target?.label || ''));
      const wantYear = plan && year ? year.gauges.filter(drawsBody).map(g => g.key) : [], restYear = plan && year ? year.gauges.filter(g => !drawsBody(g)).map(g => g.key) : [];
      await check(`${width}: the week row draws the gauges the read can measure and lists the rest`, async () => {
        assert.deepEqual([f.week.drawn, f.week.notYet.map(r => r.key)], [wantWeek, restWeek]);
        assert.equal(f.week.grid, wantWeek.length > 0, 'an empty grid');
        assert.ok(f.week.notYet.every(r => r.info === 1), 'a line without its info mark');
        return `${wantWeek.length} drawn (${wantWeek.join(' ')}) · ${restWeek.length} not yet: ${f.week.notYet.map(r => `“${r.text}”`).join(' ')}`;
      });
      await check(`${width}: the grid is as wide as the drawn count`, async () => {
        const cap = width >= 1280 ? 6 : width >= 700 ? 3 : 2;
        if (wantWeek.length) assert.equal(f.week.columns, Math.min(wantWeek.length, cap));
        if (wantYear.length) assert.equal(f.year.columns, Math.min(wantYear.length, cap));
        return `week ${f.week.columns} columns · year ${f.year.columns}`;
      });
      await check(`${width}: a ring only where something is measured`, async () => { assert.equal(f.rings, wantWeek.length + wantYear.length); return `${f.rings} rings`; });
      await check(`${width}: the to-date row ${plan ? 'draws from the first plan week on' : 'is hidden before the plan starts, with its one line'}`, async () => {
        if (plan) { assert.deepEqual([f.year.drawn, f.year.notYet.map(r => r.key), f.starts], [wantYear, restYear, null]); return `${wantYear.length} drawn · ${restYear.length} not yet`; }
        assert.deepEqual([f.year.grid, f.year.notYet.length, f.quarter, f.under], [false, 0, false, 0]);
        assert.ok(year?.plan?.starts, 'the read names no first plan week');
        const want = `starts ${weekWord(year.plan.starts)}`;
        assert.ok(f.starts && f.starts.includes(want), `“${f.starts}” does not say “${want}”`);
        for (const r of f.week.notYet.filter(x => / · starts /.test(x.text))) assert.ok(r.text.endsWith(want), `“${r.text}”`);
        return `“${f.starts}”`;
      });
      await check(`${width}: a line’s info mark opens the lines its dial had`, async () => {
        if (!f.week.notYet.length) return 'no line on this read';
        await page.click('[data-not-yet="week"] [data-dial-info]');
        const got = await page.evaluate(() => [...document.querySelectorAll('[data-dial-facts] li')].map(li => li.innerText));
        assert.ok(got.length >= 1 && got[0].length > 0, 'no facts');
        await page.keyboard.press('Escape'); await page.waitForTimeout(300);
        if (await page.$('[data-dial-facts]')) { await page.click('[data-not-yet="week"] [data-dial-info]'); await page.waitForTimeout(300); }
        return `${got.length} lines · “${got[0]}”`;
      });
      if (width === 1440) await check('1440: the words do not grow', async () => {
        const before = fs.existsSync(BEFORE_JSON) ? JSON.parse(fs.readFileSync(BEFORE_JSON, 'utf8')) : null;
        assert.ok(before, 'no before file: run --before on the base build');
        assert.ok(measured.words <= before.words && measured.words <= STAGE0_WORDS, `${measured.words} words`);
        return `Overview ${before.words} → ${measured.words} (Stage 0 k: ${STAGE0_WORDS}) · the strip ${before.strip} → ${measured.strip} · rings ${before.rings} → ${measured.rings}`;
      });
      await check(`${width}: axe 0`, async () => { const v = await axeViolations(page, '[data-home]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    }
    await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await wholePage(page, `${MODE}-overview-${width}.png`);
    if (!BEFORE) {
      await check(`${width}: the Monday panel is unchanged`, async () => {
        const a = png(`before-monday-${width}.png`), b = png(`after-monday-${width}.png`);
        assert.ok(fs.existsSync(a), 'no before picture');
        const same = fs.readFileSync(a).equals(fs.readFileSync(b));
        const before = JSON.parse(fs.readFileSync(BEFORE_JSON, 'utf8'));
        if (!same) assert.equal(f.monday, before.monday, 'the panel’s words moved');
        assert.ok(same, 'the words match and the picture does not: look at both');
        return 'PNG identical, byte for byte';
      });
      await check(`${width}: Import lands on Settings › Plan’s Fortune 500 row`, async () => {
        if (!(await page.$('[data-import-list]'))) { assert.ok(!wk.gauges.some(g => g.key === 'G4' && g.actual == null && g.text), 'a no-list gauge and no link'); return 'no no-list gauge on this read'; }
        await page.click('[data-import-list]');
        await page.waitForSelector('[data-weekly-targets] [data-row="fortune500"]', { timeout: 90000 });
        const u = new URL(page.url());
        assert.deepEqual([u.searchParams.get('tab'), u.searchParams.get('view')], ['settings', 'plan']);
        return u.search;
      });
    }
    await ctx.close();
  }
  if (BEFORE) fs.writeFileSync(BEFORE_JSON, `${JSON.stringify(measured, null, 1)}\n`);
  else {
    const ctx = await h.context(1440), page = await ctx.newPage();
    for (const [width, at] of [[1440, 1100], [390, 390]]) {
      const out = png(`sidebyside-overview-${width}.png`);
      await sidebyside(page, { board: png(`before-overview-${width}.png`), build: png(`after-overview-${width}.png`), out, width: at, boardLabel: `BEFORE · 5d0081f · ${width}`, buildLabel: `AFTER · ${width} · localhost, real rows` });
      pngs.push(path.basename(out));
    }
    await ctx.close();
  }
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const moved = tables ? await tables.done({ kept: {} }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say('paid: 0/0 · $0');
say(moved.tables);
say(moved.line);
say(`PNGs: .screenshots/${SPEC}/ ${pngs.join(' · ') || 'none'}${BEFORE ? ` · audits/${SPEC}-before.json` : ` · report: audits/${STAGE}-live.txt`}`);
if (!BEFORE) fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
