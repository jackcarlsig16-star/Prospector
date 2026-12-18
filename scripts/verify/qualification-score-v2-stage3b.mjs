// qualification-score-v2 Stage 3b - live on localhost as Jack over the real sales workspace, read-only: Pipeline › Web
// visitors with the tracks first and the 7-day priority block retired; Brad's export compared with the file taken
// before the first edit; the daily email built from real rows (never sent) prints "C · Watch".
//   caffeinate -i node scripts/verify/qualification-score-v2-stage3b.mjs --counts before     (the base build, before any edit)
//   caffeinate -i node scripts/verify/qualification-score-v2-stage3b.mjs [--cap <seconds>]   (the built tree: counts after + the checks)
// DECLARED before it runs:
//   scope: before = 1 page load at 1440 + 1 export read · after = 2 page loads (1440, 390) + 1 export read, about 40
//          data requests · the stored tiers (about 700 companies), the 7-day report rows behind the export, the
//          email's loaders (1 pass) · est. 90 s · cap 300 s (--cap)
//   PAID: 0 Claude · 0 Apollo (the local server holds no Apollo key) · sends 0 (the email is built in this process)
//   writes: none (the browser refuses every non-GET; the node side only selects)
// PNGs: .screenshots/qualification-score-v2/ · counts: audits/qualification-score-v2-before.json · report: audits/qualification-score-v2-stage3b-live.txt
// Prints company names and counts only - no person's name, no address.
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'qualification-score-v2', STAGE = 'qualification-score-v2-stage3b';
const DECLARED_REQUESTS = 40;
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const CAP_S = Number(arg('--cap', 300)), COUNTS = arg('--counts', null);

const h = await readOnlyBrowser({ port: 3991, capMs: CAP_S * 1000 });
const ExcelJS = createRequire(h.ROOT + '/package.json')('exceljs');
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`), BEFORE = path.join(h.ROOT, 'audits', `${SPEC}-before.json`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0]}`); }
};
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const URL_WEB = `${h.BASE}/?business=${B}&tab=pipeline&view=companies&channel=website_visit&visitors=1`;

// The page's own height: the viewport plus what its tallest inner scroller hides - the figure the whole-page PNG has.
const hidden = page => page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
async function wholePage(page, file) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: size.height + await hidden(page) });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
  pngs.push(path.join('.screenshots', SPEC, file));
}
async function loadWeb(width) {
  const ctx = await h.context(width);
  const paths = [], heavy = [];
  ctx.on('request', req => { const u = new URL(req.url()); if (isData(u)) { paths.push(u.pathname.replace(B, ':id').replace(/^\/api\/sales\/:id\//, '')); if (++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); } });
  ctx.on('response', async res => { const u = new URL(res.url()); if (!isData(u)) return; const n = (await res.body().catch(() => Buffer.alloc(0))).length; if (n > 100 * 1024) heavy.push(`${u.pathname.replace(B, ':id')} ${Math.round(n / 1024)} KB`); });
  const page = await ctx.newPage();
  await page.goto(URL_WEB);
  await page.waitForSelector('[data-track-group]', { timeout: 90000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(800);
  const onLoad = paths.length;
  const height = page.viewportSize().height + await hidden(page);
  const words = await page.evaluate(() => (document.querySelector('[data-visitor-report]')?.innerText || '').split(/\s+/).filter(Boolean).length);
  return { ctx, page, counts: { width, page_height_px: height, words, data_requests_on_load: onLoad, heavy_reads: heavy.length, heavy, paths: paths.slice(0, onLoad) } };
}
// Brad's file as the page asks for it; the workbook's cells (not its bytes: a workbook stamps its own save time).
async function bradFile(page) {
  const r = await page.evaluate(async url => { const res = await fetch(url); const b = new Uint8Array(await res.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return { status: res.status, name: res.headers.get('Content-Disposition'), b64: btoa(s) }; }, `/api/sales/${B}/goals/visits/export`);
  assert.equal(r.status, 200, `export answered ${r.status}`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(r.b64, 'base64'));
  const sheets = wb.worksheets.map(ws => { const rows = []; ws.eachRow({ includeEmpty: true }, row => rows.push(row.values.slice(1).map(v => (v == null ? null : typeof v === 'object' ? JSON.stringify(v) : v)))); return { name: ws.name, rows }; });
  return { filename: /filename="([^"]+)"/.exec(r.name || '')?.[1] || null, sheets: sheets.map(s => `${s.name}: ${s.rows.length} rows`), cells_sha256: crypto.createHash('sha256').update(JSON.stringify(sheets)).digest('hex'), rows: sheets };
}

say(`${STAGE}${COUNTS ? ` · counts ${COUNTS}` : ''} · declared: ${COUNTS === 'before' ? '1 page load' : '2 page loads'} + 1 export read, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · 0 Claude · 0 Apollo · 0 sends · 0 writes`);
let tables = null;
try {
  tables = await watch(h.svc, ['sales_qualification_runs', 'sales_visitor_people_history', 'sales_visit_qualifications', 'sales_flow_events', 'sales_team_email_sends', 'web_visits'].map(table => ({ table, where: q => q.eq('business_id', B) })));

  if (COUNTS === 'before') {
    const { ctx, page, counts } = await loadWeb(1440);
    const brad = await bradFile(page);
    await wholePage(page, `${STAGE}-before-1440.png`);
    await ctx.close();
    fs.writeFileSync(BEFORE, JSON.stringify({ at: new Date().toISOString(), screen: 'Pipeline › Web visitors', ...counts, brad }, null, 1));
    say(`before: page height ${counts.page_height_px} px · ${counts.words} words · ${counts.data_requests_on_load} data requests · ${counts.heavy_reads} heavy (${counts.heavy.join('; ') || 'none'})`);
    say(`Brad's file: ${brad.filename} · ${brad.sheets.join(' · ')} · cells ${brad.cells_sha256.slice(0, 12)}`);
    results.push(true);
  } else {
    const before = JSON.parse(fs.readFileSync(BEFORE, 'utf8'));
    const { loadQualItems } = await import('../../api/sales/qualificationRun.js');
    const { TRACKS, TRACK_SHORT, TRACK_WORD, itemTrack } = await import('../../src/utils/visitorTracks.js');
    const items = await loadQualItems(h.svc, B);
    const want = Object.fromEntries(TRACKS.map(t => [t, items.filter(i => itemTrack(i) === t).length]));
    say(`DB: ${items.length} companies with a stored tier · ${TRACKS.map(t => `${TRACK_SHORT[t]} ${want[t]}`).join(' · ')}`);
    let after = null;

    for (const width of [1440, 390]) {
      const { ctx, page, counts } = await loadWeb(width);
      if (width === 1440) after = counts;
      await check(`${width}: order = header line · Visiting companies by track · Email → site · Last 30 days`, async () => {
        const got = await page.$$eval('[data-visitor-report] > *', els => els.map(e => e.getAttribute('aria-label') || e.dataset.visitorHead || e.tagName));
        assert.deepEqual(got.slice(0, 2), ['head', 'Visiting companies by track']);
        const rest = got.slice(2).filter(x => /funnel|30 days/i.test(x));
        assert.deepEqual(rest, ['Email to site funnel', 'Visitors, last 30 days'].filter(x => rest.includes(x)));
        assert.ok(rest.includes('Visitors, last 30 days'), `no 30-day chart in ${got.join(' | ')}`);
        return got.join(' · ');
      });
      await check(`${width}: the 7-day block is gone - no Hot list, no priority table, no filters, no Created chip, no "Unique visitors (Apollo)"`, async () => {
        const text = await page.$eval('[data-visitor-report]', e => e.innerText);
        for (const gone of ['Unique visitors (Apollo)', 'Last 7 days', 'All priorities', 'Has people', 'Unmatched', 'P4 noise', "On Brad's list", 'Companies (7 d)']) assert.ok(!text.includes(gone), `"${gone}" still printed`);
        assert.equal(await page.$$eval('[data-visitor-report] [data-visit-row], [data-visitor-report] [aria-label="Hot"], [data-visitor-report] [aria-label="Priority filter"]', els => els.length), 0);
      });
      await check(`${width}: "Upload Visited People CSV" and "Export for Brad (.xlsx)" sit at the head of the tracks section, above the first group`, async () => {
        const pos = await page.$eval('[data-visitor-tracks]', s => { const first = s.querySelector('[data-track-group]'); const before = el => !!el && !!(el.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING); return { up: before(s.querySelector('input[aria-label="Upload Visited People CSV"]')), ex: before([...s.querySelectorAll('button')].find(b => b.textContent === 'Export for Brad (.xlsx)')) }; });
        assert.deepEqual(pos, { up: true, ex: true });
        assert.equal(await page.$$eval('[data-visitor-report] button', els => els.filter(b => b.textContent === 'Export for Brad (.xlsx)').length), 1, 'one export button on the page');
      });
      await check(`${width}: the six groups in order, each count = the database's`, async () => {
        const got = await page.$$eval('[data-track-group]', els => els.map(e => [e.dataset.trackGroup, Number(e.dataset.trackCount)]));
        assert.deepEqual(got.map(g => g[0]), TRACKS);
        assert.deepEqual(Object.fromEntries(got), want);
        return got.map(([k, n]) => `${TRACK_SHORT[k]} ${n}`).join(' · ');
      });
      if (width === 1440) await check("Brad's file is the file taken before the first edit: same name, same sheets, every cell equal", async () => {
        const brad = await bradFile(page);
        assert.equal(brad.filename, before.brad.filename);
        assert.deepEqual(brad.sheets, before.brad.sheets);
        if (brad.cells_sha256 !== before.brad.cells_sha256) {
          const a = before.brad.rows.flatMap(s => s.rows.map(r => JSON.stringify(r))), b = brad.rows.flatMap(s => s.rows.map(r => JSON.stringify(r)));
          const moved = b.filter(r => !a.includes(r)).length + a.filter(r => !b.includes(r)).length;
          assert.fail(`${moved} rows differ (before taken ${before.at})`);
        }
        return `${brad.filename} · ${brad.sheets.join(' · ')} · cells ${brad.cells_sha256.slice(0, 12)} = before`;
      });
      await check(`${width}: axe 0 on the whole Web visitors panel`, async () => { const v = await axeViolations(page, '[data-visitor-report]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
      await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
      await wholePage(page, `${STAGE}-${width}.png`);
      if (width === 390) say(`  390: page height ${counts.page_height_px} px · ${counts.words} words`);
      await ctx.close();
    }

    await check('the daily email from real rows (not sent): a tier C company reads "C · Watch", never "Tier C"; no other "watch"', async () => {
      const { loadVisitorMetrics } = await import('../../api/sales/visitorMetrics.js');
      const { loadTierNews } = await import('../../api/sales/teamEmails/tierNews.js');
      const { loadVisitorData, buildVisitorEmail, dayWindowFor } = await import('../../api/sales/teamEmails/visitorEmail.js');
      const { loadMembers } = await import('../../api/sales/teamEmails/send.js');
      const { laClock } = await import('../../api/sales/teamEmails/scheduler.js');
      const date = laClock(Date.now()).date, window = dayWindowFor(date);
      const [metrics, members] = await Promise.all([loadVisitorMetrics(h.svc, B), loadMembers(h.svc, B)]);
      const [companies, news] = await Promise.all([loadVisitorData(h.svc, B, { window, members, metrics }), loadTierNews(h.svc, B, { window, metrics })]);
      const mail = buildVisitorEmail(companies, { date, window, businessId: B, tierNews: news, metrics: { footnote: metrics.footnote(), settings: metrics.settings } });
      const onC = companies.filter(c => c.track === 'C').length, printed = (mail.text.match(/C · Watch/g) || []).length;
      assert.ok(!/Tier C\b/.test(mail.text) && !/Tier C\b/.test(mail.html), '"Tier C" is still printed');
      assert.ok(!/watch/i.test(mail.text.replaceAll(TRACK_WORD.C, '')), 'a "watch" outside "C · Watch"');
      if (onC) assert.ok(printed > 0, `${onC} tier C companies yesterday and no "C · Watch" line`);
      const ctx = await h.context(1440), page = await ctx.newPage();
      await page.setViewportSize({ width: 760, height: 900 }); await page.setContent(mail.html, { waitUntil: 'load' });
      await page.screenshot({ path: path.join(OUT, `${STAGE}-daily-email.png`), fullPage: true }); pngs.push(path.join('.screenshots', SPEC, `${STAGE}-daily-email.png`));
      await ctx.close();
      return `${mail.subject} · ${onC} on tier C yesterday · "C · Watch" printed ${printed}x`;
    });

    const row = (k, f = x => x) => `${f(before[k])} → ${f(after[k])}`;
    say('screen                  page height (px)   words          requests   heavy');
    say(`Pipeline › Web visitors ${row('page_height_px').padEnd(18)} ${row('words').padEnd(14)} ${row('data_requests_on_load').padEnd(10)} ${row('heavy_reads')}`);
    const gone = before.paths.filter(p => !after.paths.includes(p)), added = after.paths.filter(p => !before.paths.includes(p));
    say(`  reads dropped: ${gone.join(', ') || 'none'} · reads added: ${added.join(', ') || 'none'}`);
    await check('counts: fewer words and no more requests or heavy reads than before', async () => {
      assert.ok(after.words < before.words, `words ${row('words')}`);
      assert.ok(after.data_requests_on_load <= before.data_requests_on_load, `requests ${row('data_requests_on_load')}`);
      assert.ok(after.heavy_reads <= before.heavy_reads, `heavy ${row('heavy_reads')}`);
      assert.ok(after.page_height_px < before.page_height_px, `height ${row('page_height_px')}`);
    });
  }
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const moved = tables ? await tables.done() : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
if (!COUNTS) { say(`axe ${violations} · ${overflowLine(n2)}`); }
say('paid: 0/0 · $0 · Apollo 0');
say(moved.tables);
say(moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
if (!COUNTS) fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
