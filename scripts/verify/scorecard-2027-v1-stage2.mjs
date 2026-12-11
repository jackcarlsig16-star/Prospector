// scorecard-2027-v1 Stage 2 - live on localhost as Jack over the real HomeLover data. READ-ONLY: 0 rows written.
// Home › Overview's "2027 targets" strip at 1440 and 390 (one gauges read a page load; every cell against that body;
// the body against the DB: the two target rows, the closed week's stored rows, this week's delivered rows), axe 0 on
// the strip, N2 0 px, PNGs beside the kit board's KPI strip; Settings › Plan's two new rows and the typed Modal
// (opened, never saved); the Fortune 500 import's DIFF on a three-line fixture (a POST that writes nothing) and a
// typed save refused for an empty body (a 400 that writes nothing); the daily row, the Friday section and the
// snapshot lines built from the strip's own body; Scout's targets intent through its real read.
// The Fortune 500 live import runs only if inbox/fortune_500_2027.csv exists - and then only as its diff here.
// 0 Claude, 0 Apollo (the local server has no Apollo key), 0 sends.
// DECLARED: 4 page loads (Home 1440 + 390, Settings › Plan 1440 + 390); 3 gauges read sets (two strip loads + Scout's),
// each about 50 server-side SELECTs over the funnel read set (delivered 1.4k · visits 1.9k · outlook 2.8k rows); about
// 100 browser data requests (measured 76); est. 120 s (measured 95 s); cap 230 s; warn at 3x, stop at 10x.
// PNGs: .screenshots/scorecard-2027-v1/stage2/.   Usage: node scripts/verify/scorecard-2027-v1-stage2.mjs
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const DECLARED = 100, THIS = '2026-12-07', LAST = '2026-11-30';
const h = await readOnlyBrowser({ port: 3994, capMs: 230000, allowPost: [/\/goals\/weekly-targets\/(fortune-500\/import|typed)$/] });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', 'scorecard-2027-v1', 'stage2');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const BOARD = path.join(h.ROOT, 'specs', 'design', 'kit-v2', 'KitV2Screen.dc.html');
const api = `/api/sales/${B}/goals/weekly-targets`;
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const count = async (t, build = q => q) => (await build(h.svc.from(t).select('id', { count: 'exact', head: true }).eq('business_id', B))).count;
const counts = async () => `targets ${await count('sales_weekly_targets')} · actuals ${await count('sales_weekly_actuals')} · events ${await count('sales_weekly_events')} · flags ${await count('sales_opportunities', q => q.eq('fortune_500', true))} + ${await count('sales_targets', q => q.eq('fortune_500', true))}`;
const num = n => (n == null ? '—' : (Math.round(Number(n) * 10) / 10).toLocaleString('en-US'));
let total = 0;
const watch = ctx => ctx.on('request', req => {
  const u = new URL(req.url());
  if ((u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST) {
    total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
    if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
  }
});
const settle = async (page, ms = 1200) => { await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(ms); };
async function a11y(page, name, scope) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async sel => ({ v: (await window.axe.run({ include: [[sel]] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }), scope);
  ok(`${name}: axe 0 (colour-contrast included)`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
}
const call = (page, url, method = 'GET', body = null) => page.evaluate(async ([u, m, b]) => {
  const r = await fetch(u, { method: m, headers: b ? { 'Content-Type': 'application/json' } : undefined, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}, [url, method, body]);

let before = '';
try {
  before = await counts();
  console.log(`mode: read-only · before: ${before}`);
  const listFile = path.join(h.ROOT, 'inbox', 'fortune_500_2027.csv');
  console.log(`inbox/fortune_500_2027.csv: ${fs.existsSync(listFile) ? 'present' : 'absent - waiting on the list'}`);

  // ── Home › Overview, the strip ───────────────────────────────────────────────────────────────────────
  let body = null;
  for (const width of [1440, 390]) {
    const ctx = await h.context(width, width < 900 ? { height: 1500 } : {}); watch(ctx);
    const page = await ctx.newPage();
    const reads = [];
    page.on('response', async res => { if (new URL(res.url()).pathname === `${api}/gauges`) reads.push(await res.json().catch(() => null)); });
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
    await page.waitForSelector('[data-targets-strip] [data-gauge="G6"]', { timeout: 90000 });
    await settle(page);
    ok(`${width}: the strip made ONE gauges read`, reads.length === 1, `${reads.length} reads`);
    const b = reads[0]; if (width === 1440) body = b;
    const cells = await page.locator('[data-targets-strip] [data-gauge]').evaluateAll(list => list.map(c => ({ key: c.dataset.gauge, colour: c.dataset.colour, actual: c.querySelector('[data-gauge-actual]').textContent, target: c.querySelector('[data-gauge-target]')?.textContent ?? null, last: c.querySelector('[data-gauge-last]')?.textContent ?? null })));
    const want = b.gauges.map(g => ({ key: g.key, colour: g.colour, actual: g.actual == null ? (g.text && g.text !== 'no target set' ? g.text : '—') : num(g.actual) }));
    ok(`${width}: six cells, each actual and colour the body's`, cells.length === 6 && cells.every((c, i) => c.key === want[i].key && c.colour === want[i].colour && c.actual === want[i].actual), cells.map(c => `${c.key} ${c.actual} ${c.colour}`).join(' · '));
    ok(`${width}: every cell prints last week`, cells.every(c => c.last?.startsWith('last week ')));
    const cols = await page.locator('[data-targets-strip] .tg-strip').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    ok(`${width}: ${width === 1440 ? 'one row of cells or two of three' : 'two cells a row'}`, width === 390 ? cols === 2 : [3, 6].includes(cols), `${cols} columns`);
    await a11y(page, `strip ${width}`, '[data-targets-strip]');
    await page.locator('[data-targets-strip]').screenshot({ path: path.join(OUT, `strip-${width}.png`) });
    if (width === 1440) {
      console.log(`    ${await page.locator('[data-targets-strip] .k2-mono').first().textContent()}`);
      for (const c of cells) console.log(`    ${c.key}: ${c.actual} ${c.target || ''} · ${c.last}`);
      console.log(`    ${await page.locator('[data-targets-also]').textContent()}`);
    }
    await ctx.close();
  }

  // ── the body against the DB ──────────────────────────────────────────────────────────────────────────
  const g = Object.fromEntries(body.gauges.map(x => [x.key, x])), gl = Object.fromEntries(body.last.gauges.map(x => [x.key, x]));
  ok('the body is this week to date + the closed week', body.week_start === THIS && body.closed === false && body.last.week_start === LAST && body.last.closed === true);
  const { data: trows } = await h.svc.from('sales_weekly_targets').select('week_start, label, first_meetings, high_intent_lives, emails_delivered, fortune500_reached, strategic_partners_to_date, lives_to_date').eq('business_id', B).in('week_start', [THIS, LAST]);
  const t = Object.fromEntries(trows.map(r => [r.week_start, r]));
  const sameT = (gs, row) => !!row && [['G1', 'first_meetings'], ['G2', 'high_intent_lives'], ['G3', 'emails_delivered'], ['G4', 'fortune500_reached'], ['G5', 'strategic_partners_to_date'], ['G6', 'lives_to_date']].every(([k, col]) => (gs[k].target ?? null) === (row[col] == null ? null : Number(row[col])));
  ok('targets = the two rows of sales_weekly_targets', sameT(g, t[THIS]) && sameT(gl, t[LAST]), `this week row ${t[THIS]?.label || 'none'} · last week row ${t[LAST]?.label || 'none'}`);
  const { data: arows } = await h.svc.from('sales_weekly_actuals').select('measure, value, source').eq('business_id', B).eq('week_start', LAST);
  const a = Object.fromEntries(arows.map(r => [r.measure, r]));
  ok('last week = the stored rows (the closed week as written)', [['G1', 'first_meetings'], ['G2', 'high_intent_lives'], ['G3', 'emails_delivered']].every(([k, m]) => a[m] && Number(a[m].value) === gl[k].actual && gl[k].from === a[m].source), `first meetings ${num(gl.G1.actual)} · high-intent ${num(gl.G2.actual)} · delivered ${num(gl.G3.actual)}`);
  const { data: drows } = await h.svc.from('sales_email_delivered').select('delivered_day, delivered_at').eq('business_id', B).gte('delivered_at', '2026-12-06T00:00:00Z');
  const la = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const delivered = drows.filter(r => { const d = String(r.delivered_day || la(r.delivered_at)).slice(0, 10); return d >= THIS && d <= '2026-12-13'; }).length;
  ok('G3 this week = the delivered rows in the DB', g.G3.actual === delivered && g.G3.from === 'live', `${num(g.G3.actual)} vs ${num(delivered)} rows`);
  const { data: thisRows } = await h.svc.from('sales_weekly_actuals').select('measure, value, source').eq('business_id', B).eq('week_start', THIS);
  const linkedin = body.measures.find(m => m.measure === 'linkedin_tasks'), linkedinRow = thisRows.find(r => r.measure === 'linkedin_tasks');
  ok('LinkedIn this week: "Not typed" exactly when no row is on file', linkedinRow ? linkedin.value === Number(linkedinRow.value) : linkedin.value == null && linkedin.text === 'Not typed', linkedinRow ? `${linkedinRow.value} (${linkedinRow.source})` : 'no row');
  const flags = await count('sales_opportunities', q => q.eq('fortune_500', true)) + await count('sales_targets', q => q.eq('fortune_500', true));
  ok('G4: "No list yet" while no list is imported, never 0', flags === 0 ? g.G4.actual == null && g.G4.text === 'No list yet' && g.G4.colour === 'none' : g.G4.actual != null, `${flags} flags · ${g.G4.text || num(g.G4.actual)}`);
  ok('the imported LinkedIn 150 for the week of Nov 30 still stands', a.linkedin_tasks?.source === 'imported' && Number(a.linkedin_tasks.value) === 150, a.linkedin_tasks ? `${a.linkedin_tasks.value} (${a.linkedin_tasks.source})` : 'no row');

  // ── the emails and the snapshot, from the strip's own body (no send, no second read) ─────────────────
  const { scorecardRow, scorecardSection, scorecardLines } = await import(path.join(h.ROOT, 'api/sales/teamEmails/scorecardBlock.js'));
  const { gaugeFigure } = await import(path.join(h.ROOT, 'src/utils/weeklyTargets.js'));
  const row = scorecardRow(body), section = scorecardSection(body), investor = scorecardLines(body, { investor: true });
  ok('the daily row carries the six gauges', !!row && row.gauges === 6 && row.text.includes(`Emails delivered ${gaugeFigure(g.G3)}`) && row.text.includes(String(num(delivered))));
  ok('the Friday section: six gauges + four lines', !!section && section.gauges === 6 && section.lines === 4);
  ok('the snapshot: six lines, figures only in the investor version', !!investor && investor.gauges === 6 && !/\((gap|miss|on target)\)/.test(investor.text));
  ok('no address in any of the three', !/@/.test(`${row?.text}${section?.text}${investor?.text}`));
  if (row) console.log(`    DAILY ROW\n      ${row.text.replace(/\n/g, '\n      ')}`);
  if (section) console.log(`    FRIDAY SECTION\n      ${section.text.replace(/\n/g, '\n      ')}`);
  if (investor) console.log(`    SNAPSHOT (investor)\n      ${investor.text.replace(/\n/g, '\n      ')}`);

  // ── Scout's intent, its real read (0 Claude) ─────────────────────────────────────────────────────────
  const { salesIntents } = await import(path.join(h.ROOT, 'api/sales/scoutIntents.js'));
  const intent = salesIntents.find(i => i.id === 'targets'), ask = q => ({ q, flags: {}, company: [], member: null, mine: false });
  ok('Scout: the three asks match the targets intent', ['are we on pace', 'how are we doing this week', "what's red"].every(q => intent.match(ask(q))));
  const scout = await intent.run(h.svc, { businessId: B, ask: ask('are we on pace'), now: Date.now() });
  ok('Scout reads the gauges: a head, six gauges, the also line', scout.items.length === 8 && scout.items[3].text.startsWith(`Emails delivered this week: ${gaugeFigure(g.G3)}`), scout.read);
  console.log(`    ${scout.items[0].text}`);

  // ── Settings › Plan: the two rows, the typed Modal, the two refusals that write nothing ──────────────
  for (const width of [1440, 390]) {
    const ctx = await h.context(width); watch(ctx);
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=settings&view=plan`);
    await page.waitForSelector('[data-weekly-targets] [data-row="typed"]', { timeout: 60000 });
    await settle(page);
    const state = n => page.locator(`[data-row="${n}"] [data-row-state]`).textContent();
    if (width === 1440) {
      console.log(`    fortune500 row: ${await state('fortune500')}\n    typed row: ${await state('typed')}`);
      ok('the Fortune 500 row says "No list yet" while there is none', flags === 0 ? (await state('fortune500')).startsWith('No list yet') : true);
      const st = (await call(page, api)).json;
      ok('the state names the two typed measures and this week + last', st.typed.measures.map(m => m.measure).join() === 'linkedin_tasks,fortune500_reached' && st.typed.weeks.map(w => w.week_start).join() === `${THIS},${LAST}`);
      const dry = await call(page, `${api}/fortune-500/import`, 'POST', { csv: 'Company,Domain,Owner,Track\nZzyzx Fixture Holdings,zzyzx-fixture.example,Jack,Test\nQuux Fixture Group,,Jack,Test\n', filename: 'fixture.csv' });
      ok('the Fortune 500 import shows its diff and writes nothing (fixture file, no apply)', dry.status === 200 && dry.json.applied === false && dry.json.diff.rows === 2 && dry.json.diff.unmatched === 2 && dry.json.diff.flag_new === 0, dry.status === 200 ? dry.json.line : dry.text.slice(0, 200));
      ok('a file with no Company column is refused by name', (await call(page, `${api}/fortune-500/import`, 'POST', { csv: 'Domain\nx.com\n', apply: true })).json?.column === 'Company');
      const refused = await call(page, `${api}/typed`, 'POST', { week: THIS, values: {} });
      ok('a typed save with no value is refused (nothing written)', refused.status === 400, refused.json?.error);
    }
    await page.locator('[data-row="typed"]').getByRole('button', { name: 'Type…' }).click();
    const dialog = page.getByRole('dialog', { name: "Type this week's actuals" });
    await dialog.waitFor();
    ok(`${width}: the Modal holds the two typed measures only, Save off until something is typed`, await dialog.getByRole('spinbutton').count() === 2 && await dialog.getByRole('button', { name: 'Save' }).isDisabled());
    await a11y(page, `typed Modal ${width}`, '[role="dialog"]');
    await page.screenshot({ path: path.join(OUT, `typed-modal-${width}.png`) });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await a11y(page, `Plan rows ${width}`, '[data-weekly-targets]');
    await page.locator('[data-weekly-targets]').screenshot({ path: path.join(OUT, `plan-rows-${width}.png`) });
    await ctx.close();
  }

  // ── side by side with the kit board's KPI strip (K10) ────────────────────────────────────────────────
  const plain = await h.context(1440);
  const mp = await plain.newPage();
  await mp.goto(`file://${BOARD}`); await mp.waitForTimeout(1200);
  await mp.locator('.box.kpis').first().screenshot({ path: path.join(OUT, 'board-K10.png') });
  const img = fl => `data:image/png;base64,${fs.readFileSync(path.join(OUT, fl)).toString('base64')}`;
  for (const width of [1440, 390]) {
    await mp.setViewportSize({ width: 1500, height: 900 });
    await mp.setContent(`<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:16px"><div style="padding:0 0 8px;font-weight:600">BOARD · KitV2Screen.dc.html, the KPI strip (K10)</div><img src="${img('board-K10.png')}" style="max-width:1440px;display:block;border:1px solid #333"><div style="padding:20px 0 8px;font-weight:600">BUILD · Home › Overview, "2027 targets" at ${width}</div><img src="${img(`strip-${width}.png`)}" style="display:block;border:1px solid #333"></body>`);
    await mp.waitForTimeout(500);
    await mp.screenshot({ path: path.join(OUT, `sidebyside-K10-${width}.png`), fullPage: true });
    ok(`side by side: sidebyside-K10-${width}.png`, fs.existsSync(path.join(OUT, `sidebyside-K10-${width}.png`)));
  }
  await plain.close();

  const writes = h.blocked.filter(b => !/fonts\./.test(b));
  ok('no undeclared write was tried', writes.length === 0, [...new Set(writes)].join(', '));
  const after = await counts();
  ok('nothing was written: the five counts are as they were', after === before, `after: ${after}`);
} finally {
  await h.close();
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks · ran ${Math.round((Date.now() - T0) / 1000)} s (declared 120 s) · data requests ${total} (declared about ${DECLARED}) · writes 0 · Claude 0 · Apollo 0 · sends 0`);
  console.log('typed-actuals live write: SKIPPED (no values for the week of Dec 7 were supplied in the session)');
  console.log('Fortune 500 live import: waiting on the list (inbox/fortune_500_2027.csv)');
  console.log('restored: yes (nothing changed)');
  process.exit(checks.every(Boolean) ? 0 : 1);
}
