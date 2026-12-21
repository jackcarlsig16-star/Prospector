// qualification-score-v2 Stage 4b - live on localhost as Jack over the real sales workspace: the "Apollo: <tier>" pill
// where Apollo's tier differs, the ⓘ with the read date, the "Compare with Apollo" button and the CSV.
//   caffeinate -i node scripts/verify/qualification-score-v2-stage4b.mjs [--cap <seconds>]
// DECLARED before it runs:
//   scope: 2 page loads (1440, 390), about 60 data requests + about 12 DB reads for the join (under 12,000 rows) ·
//          est. 90 s · cap 300 s (--cap)
//   Apollo 0 - the caps asserted are the product's: 7 calls a compare, 2 a names lookup, 3 lookups a day (rulings
//          1930 #3b); neither is spent here. The button is NEVER clicked (the local server has no Apollo key, and
//          the Stage 4 ledger is spent 7/7). Apollo's side is the Dec 21 read Stage 4 cached (.screenshots/qualification-score-v2/
//          stage4-apollo-reduced.json), joined to today's stored tiers by the product's own joinTiers / tiersAgree,
//          and laid over the REAL goals/visits/tracks reply in the browser. So this proves the join, the agreement
//          rule, the page and the CSV builder on real rows; it does NOT prove the button's Apollo fetch or its save
//          to sales_settings against the real services (node tests cover those against the in-memory store).
//   Claude 0 · sends 0 · writes: none (the browser refuses every non-GET; the store is checked untouched)
// PNGs: .screenshots/qualification-score-v2/ · report: audits/qualification-score-v2-stage4b-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';
import { sidebyside } from './lib/sidebyside.mjs';

const SPEC = 'qualification-score-v2', STAGE = 'qualification-score-v2-stage4b';
const DECLARED_REQUESTS = 60;
const WATCHED = ['sales_settings', 'web_visits', 'sales_company_scores', 'sales_visit_qualifications', 'sales_qualification_runs'];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 300);

const h = await readOnlyBrowser({ port: 3990, capMs: CAP_S * 1000, allowPost: [] });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`);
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

const { STATE_KEY, MAX_CALLS, LOOKUP_CALLS, LOOKUPS_A_DAY, joinTiers, tiersAgree, sameTier, compareCounts, compareReads } = await import('../../api/sales/apolloTierCompare.js');
const { apolloCsv, APOLLO_CSV_COLUMNS } = await import('../../api/sales/visitorTracks.js');
const { loadVisitorMetrics } = await import('../../api/sales/visitorMetrics.js');
const { hasPii } = await import('../../api/sales/scrubText.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const { itemTrack } = await import('../../src/utils/visitorTracks.js');
const { mdWord } = await import('../../src/utils/visitorMetrics.js');

say(`${STAGE} · declared: 2 page loads, about ${DECLARED_REQUESTS} data requests + about 12 DB reads · cap ${CAP_S} s · Apollo 0 (the Dec 21 cached read; the button is not clicked) · Claude 0 · writes 0`);
const URL_WEB = `${h.BASE}/?business=${B}&tab=pipeline&view=companies&channel=website_visit&visitors=1`;
const TRACKS_PATH = `/api/sales/${B}/goals/visits/tracks`;
let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  const filtersOf = async () => (await h.svc.from('sales_settings').select('visitor_filters').eq('business_id', B).maybeSingle()).data?.visitor_filters || {};
  const stateBefore = JSON.stringify((await filtersOf())[STATE_KEY] ?? null);

  // Apollo's side: the cached Dec 21 read in the product's reduced shape (the cache kept the reason's first 60 characters).
  const cache = JSON.parse(fs.readFileSync(path.join(OUT, 'stage4-apollo-reduced.json'), 'utf8'));
  const letter = v => /^\s*(NQ|A|B|C)\b/i.exec(String(v || ''))?.[1].toUpperCase() || null;
  const accounts = Object.values(cache.pages).flat().map(a => ({ id: a.id, organization_id: a.organization_id, name: a.name, domain: a.domain, in_lists: a.lists.length, tier: letter(a.hl.tier) || a.lists[0] || null, review: /^\s*REVIEW/i.test(a.hl.reason || ''), weeks: a.hl.weeks, identified: a.hl.identified, scored_on: a.hl.scored_on }));
  const metrics = await loadVisitorMetrics(h.svc, B);
  const items = [...metrics.qual.values()].filter(i => itemTrack(i));
  const { matched, apollo_only } = joinTiers({ items, records: await compareReads.records(h.svc, B), domainOf: key => metrics.rowsOf(key).find(r => r.domain)?.domain, accounts });
  const counts = compareCounts(items, matched);
  const readOn = laDateString(new Date(cache.read_at));
  const theirs = key => { const a = matched.get(key); return a ? { tier: a.tier, review: a.review, weeks: a.weeks, identified: a.identified } : null; };
  const overlay = body => {
    for (const g of body.groups) for (const r of g.rows) { const t = theirs(r.company_key); r.apollo = t ? { ...t, agrees: tiersAgree({ tier: r.tier, track: r.track }, t) } : null; }
    const rows = body.groups.flatMap(g => g.rows);
    body.apollo = { ...body.apollo, read_at: cache.read_at, read_on: readOn, scored_on: accounts.map(a => a.scored_on).filter(Boolean).sort().pop() || null, matched: rows.filter(r => r.apollo).length, differ: rows.filter(r => r.apollo && !r.apollo.agrees).length };
    return body;
  };

  await check('the join on real rows: Apollo\'s tier-list accounts against today\'s stored tiers, both counts (before / after ruling 2)', async () => {
    assert.equal(accounts.length, 495);
    assert.ok(counts.matched > 450 && counts.differ <= counts.differ_same_letter_only && counts.differ > 0);
    const moved = [...matched].filter(([key, a]) => { const i = metrics.qual.get(key), o = { tier: i.tier, track: itemTrack(i) }; return !sameTier(o, a) && tiersAgree(o, a); }).length;
    assert.equal(moved, counts.differ_same_letter_only - counts.differ);
    return `Apollo accounts ${accounts.length} (read ${cache.read_at}) · our companies ${items.length} · matched ${counts.matched} · differ by letter ${counts.differ_same_letter_only} · ruling 2 moves ${moved} · differ ${counts.differ} · agree ${counts.agree} · Apollo accounts no company reaches ${apollo_only} · tiers as of ${items.map(i => i.computed_at).filter(Boolean).sort().pop()}`;
  });

  let real = null;
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();

    if (width === 1440) {
      await page.goto(`${h.BASE}/?business=${B}`);
      await check('the real routes with nothing read: tracks carries apollo = not read, the caps (7 a compare, 2 a names lookup, 3 lookups a day), every row apollo null; the CSV route answers 409', async () => {
        const r = await page.evaluate(async p => { const a = await fetch(p); const c = await fetch(`${p}/apollo-csv`); return { status: a.status, body: await a.json(), csv: c.status, csvBody: await c.json() }; }, TRACKS_PATH);
        real = r.body;
        assert.equal(r.status, 200);
        assert.deepEqual([MAX_CALLS, LOOKUP_CALLS, LOOKUPS_A_DAY, real.apollo.max_calls, real.apollo.lookup_calls], [7, 2, 3, 7, 2]);
        assert.ok(real.apollo.calls_left_today <= MAX_CALLS && real.apollo.lookups_left_today <= LOOKUPS_A_DAY);
        assert.equal(real.apollo.ready, !!JSON.parse(stateBefore)?.ids, 'the compare is on only with the ids on the settings row');
        if (stateBefore === 'null') {
          assert.deepEqual([real.apollo.read_on, real.apollo.calls_left_today, real.apollo.lookups_left_today, real.apollo.found, real.apollo.matched], [null, MAX_CALLS, LOOKUPS_A_DAY, null, 0]);
          assert.ok(real.groups.flatMap(g => g.rows).every(x => x.apollo === null));
          assert.deepEqual([r.csv, r.csvBody.error], [409, 'Apollo’s tiers have not been read yet']);
          return `${real.groups.flatMap(g => g.rows).length} rows, apollo null on each · CSV 409`;
        }
        return `a read is already on file (${real.apollo.read_on}) - the not-read state was not checked`;
      });
      await check('the CSV builder over the real rows + the cached read: names, tiers, weeks, people counts; no HL Reason column; no address or number', async () => {
        const csv = apolloCsv(overlay(structuredClone(real)));
        const rows = csv.trim().split('\n');
        assert.equal(rows[0], APOLLO_CSV_COLUMNS.join(','));
        assert.ok(!/reason/i.test(rows[0]));
        assert.equal(rows.length - 1, items.length);
        assert.equal(hasPii(csv), false);
        assert.equal(rows.filter(l => l.endsWith(`,no,${readOn}`)).length, counts.differ);
        return `${rows.length - 1} rows · ${APOLLO_CSV_COLUMNS.length} columns: ${APOLLO_CSV_COLUMNS.join(' | ')} · "no" on ${counts.differ}`;
      });
    }

    await page.route(`**${TRACKS_PATH}`, async route => { const res = await route.fetch(); await route.fulfill({ response: res, json: overlay(await res.json()) }); });
    await page.goto(URL_WEB);
    await page.waitForSelector('[data-track-group]', { timeout: 90000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});

    await check(`${width}: the ⓘ on the tracks head carries the ruling's words and the read date`, async () => {
      await page.click('[data-visitor-tracks] button[aria-label="About Apollo’s tier"]');
      const text = await page.$eval('[data-info-note]', e => e.innerText.trim());
      assert.equal(text, `Apollo’s tier is the other job’s grade of the same company; shown where it differs. Read ${mdWord(readOn)}.${real.apollo.ready && real.apollo.found?.fields_readable === false ? ' Fields not readable — review agreement off.' : ''}`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-info-note]', { state: 'detached', timeout: 5000 });
      return text;
    });
    await check(`${width}: "Compare with Apollo" declares its calls, or is off until the nine names are found (not clicked), and the CSV link is on the head`, async () => {
      const [title, disabled] = await page.$eval('[data-track-actions] button:has-text("Compare with Apollo")', b => [b.title, b.disabled]);
      assert.equal(disabled, !real.apollo.ready);
      assert.equal(title, real.apollo.ready ? `Reads Apollo’s four tier lists: at most ${MAX_CALLS} Apollo calls, 0 credits, once a day. Nothing is written to Apollo.` : real.apollo.names_set ? 'Apollo’s names are not all found: the workspace owner saves them again under “Apollo names”. Nothing is spent until then.' : 'The workspace owner types the names of Apollo’s four tier lists and five fields first. Nothing is spent until then.');
      assert.equal(await page.$eval('[data-track-actions] a:has-text("Tracks vs Apollo (.csv)")', a => a.getAttribute('href')), `${TRACKS_PATH}/apollo-csv`);
      return title;
    });
    await check(`${width}: axe 0 on the whole Web visitors panel`, async () => { const v = await axeViolations(page, '[data-visitor-report]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await wholePage(page, `${STAGE}-${width}.png`);

    await check(`${width}: one "Apollo: <tier>" pill on every row that differs and on no other row, every group open`, async () => {
      for (const sel of ['[data-track-group] > button[aria-expanded="false"]', '[data-track-cannot-place] > button[aria-expanded="false"]']) for (const b of await page.$$(sel)) await b.click();
      await page.waitForTimeout(800);
      const got = await page.$$eval('[data-track-row]', rows => rows.map(r => [...r.querySelectorAll('[data-apollo-tier]')].map(p => `${p.textContent}|${p.dataset.k2Shape}`)));
      const pills = got.flat();
      assert.equal(got.length, items.length, 'every company has a row');
      assert.ok(got.every(p => p.length <= 1), 'at most one pill a row');
      assert.equal(pills.length, counts.differ);
      assert.ok(pills.every(p => /^Apollo: (A|B|C|NQ)\|round$/.test(p)), pills.find(p => !/^Apollo: (A|B|C|NQ)\|round$/.test(p)));
      const by = {}; for (const p of pills) by[p.split('|')[0]] = (by[p.split('|')[0]] || 0) + 1;
      return `${pills.length} pills on ${got.length} rows · ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(' · ')}`;
    });
    await check(`${width}: axe 0 with every group open`, async () => { const v = await axeViolations(page, '[data-visitor-tracks]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });

    const before = path.join(OUT, `qualification-score-v2-stage3b-${width}.png`);
    if (fs.existsSync(before)) { await sidebyside(page, { board: before, build: path.join(OUT, `${STAGE}-${width}.png`), out: path.join(OUT, `sidebyside-stage4b-${width}.png`), width: width === 390 ? 390 : 1100, boardLabel: 'BEFORE · Stage 3b, Dec 17', buildLabel: 'AFTER · Stage 4b, localhost, real rows + the Dec 21 Apollo read' }); pngs.push(path.join('.screenshots', SPEC, `sidebyside-stage4b-${width}.png`)); }
    await ctx.close();
  }
  await check('the store is as it was: no apollo_tier_compare state was written', async () => { assert.equal(JSON.stringify((await filtersOf())[STATE_KEY] ?? null), stateBefore); });
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const moved = tables ? await tables.done({ kept: {} }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say('paid: 0/0 · $0 · Apollo calls 0 (the button was not clicked)');
say(moved.tables);
say(moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
