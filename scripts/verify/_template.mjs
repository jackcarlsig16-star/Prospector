// SPEC-STAGE - live on localhost as Jack over the real sales workspace. Copied from scripts/verify/_template.mjs by
// /live: set STAGE and SPEC, fill in DECLARED, replace the example checks. The helpers are imported, never re-written.
//   caffeinate -i node scripts/verify/SPEC-STAGE.mjs [--free] [--cap <seconds>] [--paid <n>]
// DECLARED before it runs:
//   scope: 2 page loads (1440, 390), about 40 data requests · est. 60 s · cap 300 s (--cap)
//   PAID: 0 Claude calls unless --paid <n> names the HARD cap; --free asks nothing paid · Apollo 0 · sends 0
//   writes: none (the browser refuses every non-GET) - or name each kept write in KEPT and its path in ALLOW_POST
// PNGs: .screenshots/<SPEC>/ · report: audits/<STAGE>-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { openLedger } from './lib/ledger.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'SPEC', STAGE = 'SPEC-STAGE';
const DECLARED_REQUESTS = 40;
const WATCHED = [];        // the tables this stage's screens can write: 'name' or { table, where: q => q.eq(…) }
const KEPT = {};           // { table: 'why its new rows stay' } - a move in any other watched table is restored: NO
const ALLOW_POST = [];     // the exact local paths a paid or declared write goes through; all else is refused
const PAID_CALL_TYPES = []; // business_anthropic_usage.call_type values of the paid asks, for the $ line

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const FREE = process.argv.includes('--free'), CAP_S = arg('--cap', 300), PAID_CAP = FREE ? 0 : arg('--paid', 0);

const h = await readOnlyBrowser({ port: 3990, capMs: CAP_S * 1000, allowPost: FREE ? [] : ALLOW_POST });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const ledger = openLedger(path.join(OUT, 'ledger.json'), { cap: PAID_CAP });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0]}`); }
};
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
// A whole-page PNG: the app scrolls inside a container, so the viewport grows by the tallest inner scroll first.
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
  pngs.push(path.join('.screenshots', SPEC, file));
}

say(`${STAGE} · declared: 2 page loads, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · paid cap ${PAID_CAP}${FREE ? ' (--free)' : ''} · Apollo 0`);
let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});

    await check(`${width}: Home is on the page`, async () => { assert.ok(await page.$('[data-home]'), 'no [data-home]'); });

    await check(`${width}: axe 0`, async () => { const v = await axeViolations(page, '[data-home]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await wholePage(page, `${STAGE}-${width}.png`);

    // A paid ask goes through the ledger and only at 1440: asked once, skipped on a re-run, never past --paid.
    //   const r = await ledger.ask('<what is asked>', () => Promise.all([page.waitForResponse(…), page.click(…)]));
    //   if (r.capped) say('HARD CAP reached - not asked');
    await ctx.close();
  }
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const spent = PAID_CALL_TYPES.length ? await ledger.spent(h.svc, { userId: h.owner.userId, callTypes: PAID_CALL_TYPES }) : null;
const moved = tables ? await tables.done({ kept: KEPT }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say(ledger.line(spent));
say(moved.tables);
say(moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
