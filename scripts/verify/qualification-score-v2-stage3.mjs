// qualification-score-v2 Stage 3 - live on localhost as Jack over the real sales workspace, read-only: Pipeline › Web
// visitors by track at 1440 and 390, one drill-in, and the daily email + Monday report rendered from real rows (never sent).
//   caffeinate -i node scripts/verify/qualification-score-v2-stage3.mjs [--cap <seconds>]
// DECLARED before it runs:
//   scope: 2 page loads (1440, 390) + 1 drill-in, about 60 data requests · the stored tiers (about 700 companies), the
//          tier history of the last 8 days, the touch reader's workspace read (3 passes: the page x2, the email) ·
//          est. 120 s · cap 300 s (--cap)
//   PAID: 0 Claude · 0 Apollo (the local server holds no Apollo key; the daily pull is the cron's) · sends 0 (the
//          emails are built in this process and written to PNG; the send path is never called)
//   writes: none (the browser refuses every non-GET; the node side only selects)
// PNGs: .screenshots/qualification-score-v2/ · report: audits/qualification-score-v2-stage3-live.txt
// Prints company names, titles and counts only - no person's name, no address.
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'qualification-score-v2', STAGE = 'qualification-score-v2-stage3';
const DECLARED_REQUESTS = 60;
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 300);

const h = await readOnlyBrowser({ port: 3990, capMs: CAP_S * 1000 });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0]}`); }
};
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
  pngs.push(path.join('.screenshots', SPEC, file));
}

const { loadQualItems } = await import('../../api/sales/qualificationRun.js');
const { TRACKS, TRACK_SHORT, itemTrack, cannotPlace, trackSummary, trackLine } = await import('../../src/utils/visitorTracks.js');
const { loadVisitorMetrics } = await import('../../api/sales/visitorMetrics.js');
const { loadTierNews } = await import('../../api/sales/teamEmails/tierNews.js');
const { loadVisitorData, buildVisitorEmail, dayWindowFor, highIntent } = await import('../../api/sales/teamEmails/visitorEmail.js');
const { loadMembers } = await import('../../api/sales/teamEmails/send.js');
const { laClock } = await import('../../api/sales/teamEmails/scheduler.js');
const { loadMondayReport } = await import('../../api/sales/mondayReport.js');
const { buildMondayEmail } = await import('../../api/sales/teamEmails/mondayEmail.js');

say(`${STAGE} · declared: 2 page loads + 1 drill-in, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · 0 Claude · 0 Apollo · 0 sends · 0 writes`);
let tables = null;
try {
  tables = await watch(h.svc, ['sales_qualification_runs', 'sales_visitor_people_history', 'sales_visit_qualifications', 'sales_flow_events', 'sales_team_email_sends', 'web_visits'].map(table => ({ table, where: q => q.eq('business_id', B) })));
  // The database's own answer, read before the page: the stored tiers as tracks.
  const items = await loadQualItems(h.svc, B);
  const want = Object.fromEntries(TRACKS.map(t => [t, items.filter(i => itemTrack(i) === t).length]));
  const cannot = items.filter(cannotPlace).length;
  say(`DB: ${items.length} companies with a stored tier · ${TRACKS.map(t => `${TRACK_SHORT[t]} ${want[t]}`).join(' · ')} · cannot place ${cannot} (inside NQ)`);
  for (const r of trackSummary(items).rows) say(`  ${trackLine(r)}`);

  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    const t = Date.now();
    await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=companies&channel=website_visit&visitors=1`);
    await page.waitForSelector('[data-visitor-tracks]', { timeout: 90000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});

    await check(`${width}: Web visitors shows the tracks section`, async () => { assert.ok(await page.$('[data-visitor-tracks]'), 'no [data-visitor-tracks]'); return `${Math.round((Date.now() - t) / 1000)} s to settle`; });
    await check(`${width}: the six groups in order, each count = the database's`, async () => {
      const got = await page.$$eval('[data-track-group]', els => els.map(e => [e.dataset.trackGroup, Number(e.dataset.trackCount)]));
      assert.deepEqual(got.map(g => g[0]), TRACKS);
      assert.deepEqual(Object.fromEntries(got), want);
      return got.map(([k, n]) => `${TRACK_SHORT[k]} ${n}`).join(' · ');
    });
    await check(`${width}: cannot place is its own line inside NQ with "lives unknown"`, async () => {
      const line = await page.$eval('[data-track-group="NQ"] [data-track-cannot-place]', e => [Number(e.dataset.trackCannotPlace), e.textContent]).catch(() => null);
      if (!cannot) { assert.equal(line, null); return 'none to place'; }
      assert.equal(line[0], cannot); assert.match(line[1], /lives unknown/);
      return `${cannot} companies`;
    });
    await check(`${width}: track A is open and in order - score, then employees`, async () => {
      const dbA = items.filter(i => itemTrack(i) === 'A').sort((a, b) => (b.points ?? -1) - (a.points ?? -1) || (b.employees ?? -1) - (a.employees ?? -1) || String(a.name).localeCompare(String(b.name))).map(i => i.name);
      const got = await page.$$eval('[data-track-group="A"] [data-track-row] button[aria-expanded]', els => els.map(e => e.textContent));
      assert.deepEqual(got, dbA);
      return got.join(', ') || 'no company on A';
    });
    if (width === 1440) {
      await check('1440: the eleven columns in R12\'s words', async () => {
        const heads = await page.$$eval('[data-track-group="A"] th, [data-track-group="B"] th', els => [...new Set(els.map(e => e.textContent))]);
        assert.deepEqual(heads, ['Track', 'Company', 'Size band', 'Employees', 'Active weeks', 'Last seen', 'Page views', 'Identified people', 'Buyer / influencer titles', 'Score', 'Outreach']);
      });
      await check('1440: one drill-in - the score parts and the people history = the database\'s rows; "+ Seen visitor" opens its Modal (nothing typed, nothing saved)', async () => {
        const first = await page.$('[data-track-group="A"] [data-track-row] button[aria-expanded], [data-track-group="B"] [data-track-row] button[aria-expanded]');
        assert.ok(first, 'no row on A or B to open');
        const name = await first.textContent();
        await first.click();
        await page.waitForSelector('[data-track-detail]', { timeout: 15000 });
        const key = await page.$eval('[data-track-detail]', e => e.dataset.trackDetail);
        const { count } = await h.svc.from('sales_visitor_people_history').select('*', { count: 'exact', head: true }).eq('business_id', B).eq('company_key', key).is('archived_at', null);
        await page.waitForFunction(n => document.querySelectorAll('[data-track-detail] [data-track-person]').length === n && !/Loading people/.test(document.querySelector('[data-track-detail]').textContent), count, { timeout: 15000 });
        const score = await page.$eval('[data-track-detail]', e => /\d+ of 9 = size \d \+ active weeks \d \+ identified people \d \+ buyer or influencer \d/.exec(e.textContent)?.[0]);
        assert.ok(score, 'no score line');
        const classes = await page.$$eval('[data-track-detail] [data-track-person]', els => els.map(e => e.dataset.trackPerson));
        await page.click('[data-track-detail] button:has-text("+ Seen visitor")');
        await page.waitForSelector('[data-card-modal="seen-person"]', { timeout: 10000 });
        await wholePage(page, `${STAGE}-modal-1440.png`);
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-card-modal="seen-person"]', { state: 'detached', timeout: 10000 });
        return `${name}: ${score} · ${count} people (${[...new Set(classes)].join(', ') || 'none'})`;
      });
      await check('1440: axe 0 with the drill-in open', async () => { const v = await axeViolations(page, '[data-visitor-tracks]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
      await wholePage(page, `${STAGE}-drill-1440.png`);
    } else {
      await check(`${width}: axe 0`, async () => { const v = await axeViolations(page, '[data-visitor-tracks]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    }
    await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await wholePage(page, `${STAGE}-${width}.png`);
    await ctx.close();
  }

  // The emails, built from real rows in this process and drawn to PNG. The send path is never imported.
  const ctx = await h.context(1440);
  const shot = async (html, file) => { const page = await ctx.newPage(); await page.setViewportSize({ width: 760, height: 900 }); await page.setContent(html, { waitUntil: 'load' }); await page.screenshot({ path: path.join(OUT, file), fullPage: true }); pngs.push(path.join('.screenshots', SPEC, file)); await page.close(); };
  const now = Date.now(), date = laClock(now).date, window = dayWindowFor(date);
  await check('the daily email from real rows (not sent): the tier news block and "worth a look" = tier A or B', async () => {
    const [metrics, members] = await Promise.all([loadVisitorMetrics(h.svc, B), loadMembers(h.svc, B)]);
    const t = Date.now();
    const [companies, news] = await Promise.all([loadVisitorData(h.svc, B, { window, members, metrics }), loadTierNews(h.svc, B, { window, metrics })]);
    const mail = buildVisitorEmail(companies, { date, window, businessId: B, tierNews: news, metrics: { footnote: metrics.footnote(), settings: metrics.settings } });
    const counted = companies.filter(c => !c.not_counted);
    assert.equal(mail.qualified, counted.filter(highIntent).length);
    assert.equal(mail.qualified, counted.filter(c => ['A', 'B'].includes(metrics.qual.get(c.company_key)?.tier)).length, 'worth a look is not the stored tier');
    assert.ok(!/Warm or hotter|2\+ pages/.test(mail.text), 'the retired rule is still printed');
    assert.match(mail.text, /A WITH NO TOUCH FOR MORE THAN 1 BUSINESS DAY · \d+/);
    assert.ok(!/@/.test(mail.text.replace(/https?:\S+/g, '')), 'an address in the email');
    await shot(mail.html, `${STAGE}-daily-email.png`);
    say(`  subject: ${mail.subject}`);
    say(`  ${mail.visited} visited · ${mail.qualified} in tier A or B · history ${news.has_history ? `from ${news.starts}` : `starts ${news.starts} (nothing to compare with ${news.from_day} yet)`}`);
    for (const r of news.new_a) say(`  NEW A: ${r.company} - ${r.title ? `${r.title_kind}: ${r.title}` : 'no title on file'} (was ${r.was || 'new'})`);
    for (const r of news.new_b) say(`  NEW B: ${r.company} (was ${r.was || 'new'})`);
    for (const r of news.a_untouched) say(`  A, no touch: ${r.company} - A for ${r.days} business days`);
    return `new A ${mail.new_a} · new B ${mail.new_b} · A with no touch ${mail.a_untouched} · loaders ${Math.round((Date.now() - t) / 1000)} s`;
  });
  await check('the Monday report from real rows (not sent): counts and lives per track = the database\'s, and the moves since the week\'s Monday', async () => {
    const r = await loadMondayReport(h.svc, B, { now });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
    const t = r.body.tracks;
    assert.ok(t && !t.error, t?.error || 'no tracks');
    assert.deepEqual(Object.fromEntries(t.rows.map(x => [x.track, x.companies])), want);
    assert.equal(t.cannot_place, cannot);
    const mail = buildMondayEmail(r.body);
    assert.match(mail.text, /WEB VISITORS BY TRACK\n/);
    await shot(mail.html, `${STAGE}-monday-email.png`);
    for (const x of t.rows) say(`  ${trackLine(x)}`);
    say(`  moves since ${t.moves_from}: ${t.has_history ? t.moves.length : `none listed - the history starts ${t.history_starts}`}`);
    return `week of ${r.body.week_start} · ${mail.tracks} tracks · ${mail.moves} moves`;
  });
  await ctx.close();
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const moved = tables ? await tables.done() : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say('paid: 0/0 · $0 · Apollo 0');
say(moved.tables);
say(moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
