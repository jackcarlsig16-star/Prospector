// scorecard-2027-v1 Stage 3b - live on localhost as Jack over the real HomeLover data. READ-ONLY: 0 rows written.
// Home › Overview's "2027 targets" strip as gauge tiles at 1440 and 390: ONE heavy read a page load (the Monday route,
// no gauges read), every tile's track against that body (fill, mark, rule, the capacity line), the body's this_week
// against GET gauges digit for digit and G3 against the delivered rows in the DB, axe 0, N2 0 px, the writer's-gap
// line against the stored rows. A second pass draws the coloured states from a FIXTURE (the real body with made-up
// targets, swapped in the browser only) for the PNGs beside Home.dc.html / HomePhone.dc.html.
//   --before   counts Home › Overview's data requests on whatever bundle is in build/ and stops (run before a rebuild).
// 0 Claude, 0 Apollo (the local server has no Apollo key), 0 sends.
// DECLARED: 4 page loads (Home 1440 + 390, real then fixture) + 1 direct gauges read = 5 heavy read sets, each about
// 50 server-side SELECTs over the funnel read set; about 160 browser data requests; est. 120 s; cap 230 s; warn at 3x,
// stop at 10x. --before: 1 page load, 2 heavy read sets, about 45 requests, est. 40 s.
// PNGs: .screenshots/scorecard-2027-v1/stage3b/.   Usage: node scripts/verify/scorecard-2027-v1-stage3b.mjs [--before]
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const BEFORE = process.argv.includes('--before'), DECLARED = BEFORE ? 45 : 160;
const h = await readOnlyBrowser({ port: 3993, capMs: 230000 });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', 'scorecard-2027-v1', 'stage3b');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const BOARDS = { 1440: 'Home.dc.html', 390: 'HomePhone.dc.html' };
const api = `/api/sales/${B}/goals/weekly-targets`;
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const count = async (t, build = q => q) => (await build(h.svc.from(t).select('id', { count: 'exact', head: true }).eq('business_id', B))).count;
const counts = async () => `targets ${await count('sales_weekly_targets')} · actuals ${await count('sales_weekly_actuals')} · events ${await count('sales_weekly_events')}`;
const num = n => (n == null ? '—' : (Math.round(Number(n) * 10) / 10).toLocaleString('en-US'));
let total = 0;
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const watch = ctx => ctx.on('request', req => {
  if (!isData(new URL(req.url()))) return;
  total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
  if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
});
const settle = async (page, ms = 1200) => { await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(ms); };
async function a11y(page, name, scope) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async sel => ({ v: (await window.axe.run({ include: [[sel]] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }), scope);
  ok(`${name}: axe 0 (colour-contrast included)`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
}
// One Home › Overview load: the page's data requests, and each weekly-targets read it made.
async function home(width, { fixture = null } = {}) {
  const ctx = await h.context(width, width < 900 ? { height: 1700 } : {}); watch(ctx);
  const page = await ctx.newPage();
  const seen = { requests: 0, monday: [], gauges: 0 };
  page.on('request', req => { const u = new URL(req.url()); if (isData(u)) seen.requests++; if (u.pathname === `${api}/gauges`) seen.gauges++; });
  page.on('response', async res => { if (new URL(res.url()).pathname === `${api}/monday`) seen.monday.push(await res.json().catch(() => null)); });
  if (fixture) await page.route(`**${api}/monday`, async route => { const res = await route.fetch(); await route.fulfill({ response: res, json: fixture(await res.json()) }); });
  await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
  await page.waitForSelector('[data-targets-strip] [data-gauge="G6"]', { timeout: 90000 });
  await page.waitForSelector('[data-monday-panel] [data-monday-decision]', { timeout: 90000 });
  await settle(page);
  return { ctx, page, seen };
}
const tiles = page => page.locator('[data-targets-strip] [data-gauge]').evaluateAll(list => list.map(c => {
  const t = c.querySelector('[data-gauge-track]'), f = t?.querySelector('.tg-fill'), m = t?.querySelector('.tg-mark'), rule = c.querySelector('[data-gauge-rule]');
  const box = el => el.getBoundingClientRect(), style = getComputedStyle(c);
  return {
    key: c.dataset.gauge, colour: c.dataset.colour, text: c.textContent, actual: c.querySelector('[data-gauge-actual]').textContent,
    inner: box(c).width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth),
    track: t ? { role: t.getAttribute('role'), label: t.getAttribute('aria-label'), w: box(t).width, h: box(t).height, fill: box(f).width, ink: getComputedStyle(f).backgroundColor, mark: m ? box(m).left - box(t).left : null, markH: m ? box(m).height : null, dataFill: t.dataset.fill, dataMark: t.dataset.mark } : null,
    rule: rule ? { h: box(rule).height, w: box(rule).width, hidden: rule.getAttribute('aria-hidden') } : null,
    capacity: c.querySelector('[data-gauge-capacity]')?.textContent ?? null, target: c.querySelector('[data-gauge-target]')?.textContent ?? null,
    top: box(c.querySelector('[data-gauge-actual]')).top,
  };
}));
const INK = { green: 'rgb(61, 214, 140)', amber: 'rgb(242, 181, 68)', red: 'rgb(255, 107, 107)', grey: 'rgb(168, 178, 192)' }, ACCENT = 'rgb(143, 168, 255)';
const share = (a, b) => Math.max(0, Math.min(100, (Number(a) / Number(b)) * 100));
// What each tile must draw, from the body alone.
const wanted = (g, s) => {
  if (g.target == null) return g.key === 'G3' && g.actual != null && g.cap > 0 ? { fill: share(g.actual, g.cap), ink: ACCENT, mark: null, label: `${num(g.actual)} of ${num(g.cap)} · week's capacity (${num(g.cap / (s.people_sending * 5))} a day × ${num(s.people_sending)} senders × 5)` } : null;
  if (g.colour === 'none') return null;
  return { fill: g.colour === 'grey' ? 0 : share(g.actual, g.target), ink: INK[g.colour], mark: Math.min(100, s.green_pct), label: null };
};
function checkTiles(name, got, body) {
  const s = body.settings, gs = body.this_week.gauges, near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
  const bad = [];
  got.forEach((c, i) => {
    const g = gs[i], w = wanted(g, s);
    if (c.key !== g.key || c.colour !== g.colour) return bad.push(`${c.key}: key / colour`);
    if (!w) { if (!c.rule || c.track || !near(c.rule.h, 1, 0.2) || !near(c.rule.w, c.inner) || c.rule.hidden !== 'true') bad.push(`${c.key}: wanted the dotted rule`); return; }
    if (!c.track || c.rule) return bad.push(`${c.key}: wanted a track`);
    const t = c.track;
    if (!near(t.h, 6, 0.2) || !near(t.w, c.inner)) bad.push(`${c.key}: track ${t.w.toFixed(1)} × ${t.h} px in a ${c.inner.toFixed(1)} px tile`);
    if (!near(t.fill, (t.w * w.fill) / 100) || (w.fill > 0 && t.ink !== w.ink)) bad.push(`${c.key}: fill ${t.fill.toFixed(1)} px ${t.ink}, wanted ${((t.w * w.fill) / 100).toFixed(1)} px ${w.ink}`);
    if (t.fill > t.w + 0.5) bad.push(`${c.key}: fill past the track`);
    if (w.mark == null ? t.mark != null : t.mark == null || !near(t.mark, (t.w * w.mark) / 100) || !near(t.markH, 12, 0.2)) bad.push(`${c.key}: mark at ${t.mark}, wanted ${w.mark == null ? 'none' : ((t.w * w.mark) / 100).toFixed(1)}`);
    if (t.role !== 'img' || !t.label || !c.text.includes(t.label) || (w.label && (t.label !== w.label || c.capacity !== w.label))) bad.push(`${c.key}: role=img label "${t.label}"`);
  });
  ok(`${name}: six tiles, each track the body's (fill, colour, mark, rule, role=img with the line's text)`, got.length === 6 && !bad.length, bad.join(' | ') || got.map(c => `${c.key} ${c.track ? `${c.track.dataFill} %${c.track.dataMark === 'none' ? '' : ` mark ${c.track.dataMark}`}` : 'rule'}`).join(' · '));
  return bad.length === 0;
}

let before = '';
try {
  before = await counts();
  console.log(`mode: read-only${BEFORE ? ' · --before (the bundle in build/ as it stands)' : ''} · before: ${before}`);

  if (BEFORE) {
    const { ctx, seen } = await home(1440);
    console.log(`BEFORE Home › Overview 1440: ${seen.requests} data requests · gauges reads ${seen.gauges} · monday reads ${seen.monday.length} · heavy reads ${seen.gauges + seen.monday.length}`);
    fs.writeFileSync(path.join(OUT, 'requests-before.json'), JSON.stringify({ at: new Date().toISOString(), requests: seen.requests, gauges: seen.gauges, monday: seen.monday.length }, null, 1));
    ok('before: the strip and the panel each made a heavy read', seen.gauges === 1 && seen.monday.length === 1);
    await ctx.close();
  } else {
    // ── A. the real page ─────────────────────────────────────────────────────────────────────────────────
    let body = null;
    for (const width of [1440, 390]) {
      const { ctx, page, seen } = await home(width);
      ok(`${width}: ONE heavy read - the Monday route once, no gauges read`, seen.monday.length === 1 && seen.gauges === 0, `monday ${seen.monday.length} · gauges ${seen.gauges} · ${seen.requests} data requests`);
      const b = seen.monday[0]; if (width === 1440) body = b;
      if (width === 1440) {
        const was = fs.existsSync(path.join(OUT, 'requests-before.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'requests-before.json'), 'utf8')) : null;
        fs.writeFileSync(path.join(OUT, 'requests-after.json'), JSON.stringify({ at: new Date().toISOString(), requests: seen.requests, gauges: seen.gauges, monday: seen.monday.length }, null, 1));
        console.log(`    Home › Overview 1440 data requests: before ${was ? `${was.requests} (heavy ${was.gauges + was.monday})` : 'not measured'} → after ${seen.requests} (heavy ${seen.gauges + seen.monday.length})`);
        ok('one request fewer than before, and it is the gauges read', !!was && was.requests - seen.requests === 1 && was.gauges === 1, was ? `${was.requests} → ${seen.requests}` : 'run --before on the old bundle first');
      }
      const got = await tiles(page);
      checkTiles(`${width}`, got, b);
      ok(`${width}: the tiles' numbers sit on one line a row`, new Set(got.slice(0, width === 390 ? 2 : 3).map(c => Math.round(c.top))).size === 1, got.map(c => Math.round(c.top)).join(' '));
      const strip = await page.locator('[data-targets-strip]').textContent();
      ok(`${width}: never "daily cap"`, !/daily cap/i.test(strip));
      const cols = await page.locator('[data-targets-strip] .tg-strip').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      ok(`${width}: ${width === 390 ? 'two tiles wide' : 'one row of six or two of three'}`, width === 390 ? cols === 2 : [3, 6].includes(cols), `${cols} columns`);
      await a11y(page, `strip ${width}`, '[data-targets-strip]');
      await a11y(page, `panel ${width}`, '[data-monday-panel]');
      await page.locator('[data-targets-strip]').screenshot({ path: path.join(OUT, `strip-${width}.png`) });
      if (width === 1440) {
        console.log(`    ${await page.locator('[data-targets-strip] .k2-mono').first().textContent()}`);
        for (const c of got) console.log(`    ${c.key}: ${c.actual} · ${c.track ? `track ${c.track.dataFill} % "${c.track.label}"` : 'dotted rule'} · ${c.target || ''}`);
      }
      await ctx.close();
    }

    // ── B. the body against the gauges route and the DB ──────────────────────────────────────────────────
    const g3 = body.this_week.gauges.find(x => x.key === 'G3');
    const ctx = await h.context(1440); watch(ctx);
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=settings&view=plan`);
    await settle(page, 600);
    const get = url => page.evaluate(async u => { const r = await fetch(u); return { status: r.status, json: await r.json().catch(() => null) }; }, url);
    const gau = (await get(`${api}/gauges`)).json;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    ok('this_week = GET gauges for the running week, digit for digit', gau.week_start === body.this_week.week_start && same(gau.gauges, body.this_week.gauges) && same(gau.measures, body.this_week.measures) && same(gau.target, body.this_week.target), `week of ${gau.week_start}`);
    ok('the report under it = the gauges route\'s last week', gau.last.week_start === body.week_start && same(gau.last.gauges, body.gauges) && same(gau.settings, body.settings), `week of ${body.week_start}`);
    const la = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    const from = body.this_week.week_start, to = new Date(Date.parse(`${from}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10);
    const { data: drows } = await h.svc.from('sales_email_delivered').select('delivered_day, delivered_at').eq('business_id', B).gte('delivered_at', new Date(Date.parse(`${from}T00:00:00Z`) - 864e5).toISOString());
    const delivered = drows.filter(r => { const d = String(r.delivered_day || la(r.delivered_at)).slice(0, 10); return d >= from && d <= to; }).length;
    ok('G3 this week = the delivered rows in the DB', g3.actual === delivered, `${num(g3.actual)} vs ${num(delivered)} rows`);
    const { data: srow } = await h.svc.from('sales_settings').select('scorecard_green_pct, scorecard_email_cap, scorecard_email_cap_after, scorecard_email_cap_after_date, scorecard_people_sending').eq('business_id', B).maybeSingle();
    const s = body.settings, perDay = s.email_cap_after_date && from >= s.email_cap_after_date ? s.email_cap_after : s.email_cap;
    ok('the capacity is the settings row\'s: a day × senders × 5; the mark is its green share', g3.cap === perDay * s.people_sending * 5 && s.green_pct === Number(srow?.scorecard_green_pct ?? 90) && s.people_sending === Number(srow?.scorecard_people_sending ?? 2), `${perDay} a day × ${s.people_sending} × 5 = ${g3.cap} · green from ${s.green_pct} %`);

    // ── C. the writer's-gap line against the stored rows ─────────────────────────────────────────────────
    const att = (await get(`/api/sales/${B}/goals/attention`)).json;
    const closed = body.week_start;
    const { data: wrote } = await h.svc.from('sales_weekly_actuals').select('measure').eq('business_id', B).eq('week_start', closed).eq('source', 'read');
    ok(`Needs attention: the writer line shows exactly when the closed week of ${closed} holds no written row`, wrote.length ? att.writer_gap === null : att.writer_gap?.line.startsWith('Monday writer did not run for the week of '), `${wrote.length} written rows · writer_gap ${att.writer_gap ? `"${att.writer_gap.line}"` : 'null'}`);
    const { writerGapItem } = await import(path.join(h.ROOT, 'api/sales/mondayReport.js'));
    const next = new Date(Date.parse(`${from}T00:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10);
    const { data: wroteThis } = await h.svc.from('sales_weekly_actuals').select('measure').eq('business_id', B).eq('week_start', from).eq('source', 'read');
    const early = await writerGapItem(h.svc, B, { now: Date.parse(`${next}T14:59:00Z`) }), late = await writerGapItem(h.svc, B, { now: Date.parse(`${next}T23:00:00Z`) });
    ok(`the same read with the clock on Monday ${next}: silent at 06:59 LA, the line after the slot (real rows, no write)`, early === null && (wroteThis.length ? late === null : late?.week_start === from), late ? `"${late.line}"` : 'null');
    await ctx.close();

    // ── D. FIXTURE: the coloured states, for the eye and the board ───────────────────────────────────────
    const made = { G1: [0.92, 'green'], G2: [0.64, 'amber'], G5: [0.33, 'red'], G6: [null, 'grey'] };
    const fixture = b => ({ ...b, this_week: { ...b.this_week, target: { label: 'FIXTURE', quarter: null, phase: null }, gauges: b.this_week.gauges.map(g => {
      const m = made[g.key]; if (!m) return g;
      if (m[1] === 'grey') return { ...g, actual: null, target: 1000, pct: null, colour: 'grey', text: null };
      const actual = Math.max(1, Number(g.actual) || 0) * 100, target = Math.round(actual / m[0]);
      return { ...g, actual, target, pct: Math.round((actual / target) * 100), colour: m[1], text: null };
    }) } });
    const plain = await h.context(1500);
    const bp = await plain.newPage();
    const img = fl => `data:image/png;base64,${fs.readFileSync(path.join(OUT, fl)).toString('base64')}`;
    for (const width of [1440, 390]) {
      const { ctx: fctx, page: fpage, seen } = await home(width, { fixture });
      const got = await tiles(fpage);
      checkTiles(`FIXTURE ${width}`, got, fixture(seen.monday[0]));
      ok(`FIXTURE ${width}: green, amber, red and grey tracks all drawn, each with its mark`, ['G1', 'G2', 'G5', 'G6'].every(k => got.find(c => c.key === k)?.track?.mark != null), got.map(c => `${c.key} ${c.colour}`).join(' · '));
      await a11y(fpage, `FIXTURE strip ${width}`, '[data-targets-strip]');
      await fpage.locator('[data-targets-strip]').screenshot({ path: path.join(OUT, `strip-fixture-${width}.png`) });
      await fctx.close();
      await bp.setViewportSize({ width: width === 390 ? 390 : 1440, height: 900 });
      await bp.goto(`file://${path.join(h.ROOT, 'specs', 'design', 'facade-v1', 'pipeline-home', BOARDS[width])}`); await bp.waitForTimeout(1200);
      await bp.locator('.trk').first().locator('xpath=../..').screenshot({ path: path.join(OUT, `board-${width}.png`) });
      await bp.setViewportSize({ width: 1500, height: 900 });
      const block = (title, fl) => `<div style="padding:22px 0 8px;font-weight:600">${title}</div><img src="${img(fl)}" style="max-width:1440px;display:block;border:1px solid #333">`;
      await bp.setContent(`<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:0 16px 16px">${block(`BOARD · ${BOARDS[width]}, the 2027 targets strip`, `board-${width}.png`)}${block(`BUILD · localhost ${width}, the real week (no target row carries a target)`, `strip-${width}.png`)}${block(`BUILD · localhost ${width}, FIXTURE targets (made up in the browser: 92 % · 64 % · 33 % · not started)`, `strip-fixture-${width}.png`)}</body>`);
      await bp.waitForTimeout(500);
      await bp.screenshot({ path: path.join(OUT, `sidebyside-${width}.png`), fullPage: true });
      ok(`side by side: sidebyside-${width}.png`, fs.existsSync(path.join(OUT, `sidebyside-${width}.png`)));
    }
    await plain.close();
  }

  const writes = h.blocked.filter(b => !/fonts\./.test(b));
  ok('no write was tried', writes.length === 0, [...new Set(writes)].join(', '));
  const after = await counts();
  ok('nothing was written: the three counts are as they were', after === before, `after: ${after}`);
} finally {
  await h.close();
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks · ran ${Math.round((Date.now() - T0) / 1000)} s · data requests ${total} (declared about ${DECLARED}) · writes 0 · Claude 0 · Apollo 0 · sends 0`);
  console.log('restored: yes (nothing changed)');
  process.exit(checks.every(Boolean) ? 0 : 1);
}
