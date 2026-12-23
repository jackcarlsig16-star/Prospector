// archived-sequences-v1 - live on localhost as Jack over the real sales workspace: ONE real sequences step, then the
// "Archived in Apollo" fold on Pipeline › Campaigns.
//   caffeinate -i node scripts/verify/archived-sequences-v1.mjs [--cap <seconds>] [--screens]
//   --screens = the browser half only, over what an earlier run wrote: 0 Apollo calls, 0 writes
// DECLARED before it runs:
//   scope: Apollo 2 calls (POST /emailer_campaigns/search: the open list, the archived list), HARD cap 4, 0 credits
//          (a search; the balance is not read - that would be 2 more calls) · 4 page loads (1440 and 390, before and
//          after), about 80 data requests · est. 90 s · cap 300 s (--cap)
//   PAID: 0 Claude calls · sends 0
//   writes, KEPT (they are the FIX): the app's own syncCampaigns over what the step read - archived_at on the campaign
//          rows whose sequence is archived in Apollo, a draft row for an archived sequence never filed, one event each,
//          and whatever else a campaign sync refreshes (printed). No sales_sync_runs row and no sales_raw_snapshots row
//          is written (a snapshot needs a run row): the step's records are handed to syncCampaigns in place of the
//          stored snapshot, so the first stored snapshot that lists archived sequences is the next real sync's.
//   the browser refuses every non-GET.
// PNGs: .screenshots/archived-sequences-v1/ · report: audits/archived-sequences-v1-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { sidebyside } from './lib/sidebyside.mjs';
import { watch } from './lib/watch.mjs';
import * as sequences from '../../api/sales/adapters/sequences.js';
import { syncCampaigns } from '../../api/sales/campaignRoutes.js';

const SPEC = 'archived-sequences-v1', STAGE = SPEC;
const DECLARED_REQUESTS = 80, APOLLO_DECLARED = 2, APOLLO_CAP = 4;
const KNOWN = ['ALL-LEAD-LOCAL-v1 | JC | SF Benefits & HR Leaders', 'AB Test Test'];
const WATCHED = ['sales_campaigns', 'sales_campaign_events', 'sales_flow_events', 'sales_raw_snapshots', 'sales_sync_runs'];
const KEPT = { sales_campaigns: 'a draft row for an archived sequence never filed', sales_campaign_events: 'the archive events and the sync’s own', sales_flow_events: 'what the campaign sync’s engine and vertical refresh wrote' };

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 300), SCREENS = process.argv.includes('--screens');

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
// The step's records stand in for the stored sequences snapshot; every other read and every write is the real client's.
const withSnapshot = (svc, payload) => new Proxy(svc, { get(t, k) {
  const v = Reflect.get(t, k);
  if (k !== 'from') return typeof v === 'function' ? v.bind(t) : v;
  return table => {
    const q = t.from(table);
    if (table !== 'sales_raw_snapshots') return q;
    let seq = false;
    const wrap = real => new Proxy(real, { get(r, m) {
      if (m === 'then') return seq ? (res, rej) => Promise.resolve({ data: { payload, captured_at: new Date().toISOString() }, error: null }).then(res, rej) : r.then.bind(r);
      const f = r[m];
      if (typeof f !== 'function') return f;
      return (...a) => { if (m === 'eq' && a[0] === 'entity' && a[1] === 'sequences') seq = true; const out = f.apply(r, a); return out && typeof out.then === 'function' ? wrap(out) : out; };
    } });
    return wrap(q);
  };
} });
const rowsNow = async () => (await h.svc.from('sales_campaigns').select('id, sequence_id, name, status, archived_at').eq('business_id', B)).data;
const apolloEvents = async () => (await h.svc.from('sales_campaign_events').select('campaign_id, kind, after, by_user, at').eq('business_id', B).in('kind', ['archive', 'restore']).order('at')).data;

async function screen(width, tag, expectFold) {
  const ctx = await h.context(width);
  ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
  const page = await ctx.newPage();
  await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=campaigns`);
  await page.waitForSelector('[data-campaigns-view] [data-campaigns-count]', { timeout: 60000 });
  await page.waitForTimeout(1500);
  const live = (await rowsNow()).filter(c => !c.archived_at);
  await check(`${width} ${tag}: the fold ${expectFold ? `says "Archived in Apollo · ${expectFold}", closed` : 'is absent with nothing archived'}; the count line is the DB's live rows`, async () => {
    const fold = await page.$('[data-campaign-archived]');
    const line = await page.textContent('[data-campaigns-count]');
    const sent = live.filter(c => c.status !== 'draft').length;
    assert.match(line, new RegExp(`^${sent} of ${sent} campaign`), line.slice(0, 60));
    if (!expectFold) { assert.equal(fold, null); return `${sent} campaigns`; }
    const btn = await fold.$('button');
    assert.equal((await btn.textContent()).replace(/^[▸▾]\s*/, ''), `Archived in Apollo · ${expectFold}`);
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    assert.equal(await fold.$('[data-campaign-archived-row]'), null);
    return `${sent} campaigns above it`;
  });
  await check(`${width} ${tag}: axe 0`, async () => { const v = await axeViolations(page, '[data-campaigns-view]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
  await check(`${width} ${tag}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
  await wholePage(page, `${STAGE}-${tag}-${width}.png`);
  if (expectFold) {
    await page.click('[data-campaign-archived] button');
    await check(`${width} ${tag}: open, the fold names the archived sequences; none of them is a row or a draft above`, async () => {
      const names = await page.$$eval('[data-campaign-archived-row] button', els => els.map(e => e.textContent));
      assert.equal(names.length, expectFold);
      for (const k of KNOWN) assert.ok(names.includes(k), `${k} is not in the fold`);
      const above = await page.$$eval('[data-campaign-row], [data-campaign-draft], [data-campaign-card]', els => els.map(e => e.textContent));
      for (const k of KNOWN) assert.ok(!above.some(t => t.includes(k)), `${k} is still listed above`);
      return names.join(' · ');
    });
    await check(`${width} ${tag}: open, axe 0`, async () => { const v = await axeViolations(page, '[data-campaigns-view]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await wholePage(page, `${STAGE}-${tag}-open-${width}.png`);
    await page.click('[data-campaign-archived-row] button');
    await check(`${width} ${tag}: its drawer says "Archived in Apollo" and offers no Restore`, async () => {
      await page.waitForSelector('[data-campaign-archived-note]', { timeout: 30000 });
      assert.match(await page.textContent('[data-campaign-archived-note]'), /^Archived in Apollo [A-Z][a-z]{2} \d+\. Restored in Apollo/);
      assert.equal(await page.getByRole('button', { name: 'Restore', exact: true }).count(), 0);
    });
  }
  await ctx.close();
}

say(`${STAGE} · declared: Apollo ${APOLLO_DECLARED} calls, HARD cap ${APOLLO_CAP}, 0 credits · 4 page loads, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · Claude 0 · sends 0`);
let tables = null;
try {
  tables = await watch(h.svc, WATCHED.map(table => ({ table, where: q => q.eq('business_id', B) })));
  const before = await rowsNow(), shelvedBefore = new Set((await apolloEvents()).filter(e => e.after?.source === 'apollo').map(e => e.campaign_id));
  const foldBefore = before.filter(c => c.archived_at && shelvedBefore.has(c.id)).length;
  say(`before: ${before.length} campaign rows · archived_at set on ${before.filter(c => c.archived_at).length} · in the fold ${foldBefore}`);
  if (!SCREENS) for (const width of [1440, 390]) await screen(width, 'before', foldBefore);

  const ctx = { callCounter: { count: 0, max: APOLLO_CAP }, endpointCounts: {} };
  let records = null, synced = null;
  if (SCREENS) { say(`--screens: the step ran in an earlier run of this script - Apollo 0 calls now; the before PNGs are that run's`); records = []; ctx.sequenceRead = { archived: foldBefore }; }
  else await check('the sequences step: two searches, merged', async () => {
    records = await sequences.fetchRecords(ctx);
    const r = ctx.sequenceRead;
    assert.equal(r.archived_error, undefined, r.archived_error);
    assert.equal(ctx.callCounter.count, APOLLO_DECLARED, `${ctx.callCounter.count} calls`);
    const archived = records.filter(x => x.archived).map(x => x.name);
    for (const k of KNOWN) assert.ok(archived.includes(k), `${k} is not in the archived set`);
    return `unarchived ${r.unarchived} · archived ${r.archived} (${archived.join(' · ')}) · Apollo calls ${ctx.callCounter.count} of ${APOLLO_CAP} · ${JSON.stringify(ctx.endpointCounts)}`;
  });
  if (records && !ctx.sequenceRead.archived_error && ctx.sequenceRead.archived > 10) say(`STOP: ${ctx.sequenceRead.archived} archived sequences where 2 are expected - nothing written`);
  else if (records && !ctx.sequenceRead.archived_error) {
    if (!SCREENS) await check('syncCampaigns over what the step read: archived_at set with one event each, status untouched', async () => {
      synced = await syncCampaigns(withSnapshot(h.svc, records), { businessId: B });
      const after = await rowsNow(), events = (await apolloEvents()).filter(e => e.after?.source === 'apollo');
      const archivedIds = new Set(records.filter(x => x.archived).map(x => x.id));
      const mine = after.filter(c => archivedIds.has(c.sequence_id));
      assert.equal(mine.length, archivedIds.size, `${mine.length} rows for ${archivedIds.size} archived sequences`);
      for (const c of mine) {
        assert.ok(c.archived_at, `${c.name}: archived_at is not set`);
        assert.equal(events.filter(e => e.campaign_id === c.id && e.kind === 'archive').length, 1, `${c.name}: not exactly one archive event`);
        const was = before.find(x => x.id === c.id);
        if (was) assert.equal(c.status, was.status, `${c.name}: status moved`);
      }
      assert.equal(after.filter(c => c.archived_at && !archivedIds.has(c.sequence_id)).length, before.filter(c => c.archived_at && !archivedIds.has(c.sequence_id)).length, 'a row outside the archived set changed its archived_at');
      for (const c of mine) say(`  row: ${c.name} · sequence ${c.sequence_id} · status ${c.status} · archived_at ${c.archived_at}${before.some(x => x.id === c.id) ? '' : ' · filed by this run'}`);
      return `archived ${synced.archived.length} · restored ${synced.restored.length} · created ${synced.created.length} · updated ${synced.updated.length} · unchanged ${synced.unchanged} · rows ${before.length} → ${after.length}`;
    });
    const fold = (await rowsNow()).filter(c => c.archived_at).length;
    for (const width of [1440, 390]) await screen(width, 'after', fold);
    const pair = await (await h.context(1440)).newPage();
    for (const w of [1440, 390]) {
      const out = path.join(OUT, `sidebyside-${w}.png`);
      await sidebyside(pair, { board: path.join(OUT, `${STAGE}-before-${w}.png`), build: path.join(OUT, `${STAGE}-after-${w}.png`), out, width: w === 390 ? 390 : 1100, boardLabel: 'BEFORE · this build, nothing archived yet (no fold)', buildLabel: 'AFTER · the live sequences step' });
      pngs.push(path.relative(h.ROOT, out));
    }
  }
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const moved = tables ? await tables.done({ kept: KEPT }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say('paid: 0/0 · Claude 0');
say(moved.tables);
say(moved.restored ? 'restored: yes (nothing to restore: the kept writes above are the FIX’s own; the sign-in row is kept by rule)' : moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
