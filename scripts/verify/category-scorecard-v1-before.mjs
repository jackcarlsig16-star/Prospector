// category-scorecard-v1 Stage 0 k - the BEFORE numbers of Home › Overview at 1440, on the build of e299935.
// Read-only (readOnlyBrowser: every write is aborted in the browser). 0 Claude, 0 Apollo, 0 sends.
// DECLARED: 1 page load · about 40 data requests · est. 40 s · cap 120 s.
// Usage: caffeinate -i node scripts/verify/category-scorecard-v1-before.mjs   -> audits/category-scorecard-v1-before.json
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const DECLARED = 40;
const h = await readOnlyBrowser({ port: 3993, capMs: 120000 });
const B = h.workspace.id;
try {
  const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
  const ctx = await h.context(1440);
  const paths = [], heavy = [];
  ctx.on('request', req => { const u = new URL(req.url()); if (isData(u)) { paths.push(u.pathname.replace(B, ':id').replace(/^\/api\/sales\/:id\//, '')); if (paths.length === DECLARED * 3) console.log(`WARNING: ${paths.length} data requests = 3x the declared ${DECLARED}`); } });
  ctx.on('response', async res => { const u = new URL(res.url()); if (!isData(u)) return; const n = (await res.body().catch(() => Buffer.alloc(0))).length; if (n > 100 * 1024) heavy.push(`${u.pathname.replace(B, ':id')} ${Math.round(n / 1024)} KB`); });
  const page = await ctx.newPage();
  await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
  await page.waitForSelector('[data-home]', { timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const onLoad = paths.length;
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  const words = await page.evaluate(() => (document.querySelector('[data-home]')?.innerText || '').split(/\s+/).filter(Boolean).length);
  const sections = await page.evaluate(() => [...document.querySelectorAll('[data-home] h2, [data-home] h3')].map(e => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 30));
  const out = { at: new Date().toISOString(), head: 'e299935', screen: 'Home › Overview', width: 1440, page_height_px: page.viewportSize().height + extra, words, data_requests_on_load: onLoad, heavy_reads: heavy.length, heavy, sections, paths: paths.slice(0, onLoad) };
  fs.writeFileSync(path.join(h.ROOT, 'audits', 'category-scorecard-v1-before.json'), JSON.stringify(out, null, 1));
  console.log(`Home › Overview at 1440: page height ${out.page_height_px} px · ${words} words · ${onLoad} data requests (declared ${DECLARED}) · ${heavy.length} heavy (${heavy.join('; ') || 'none'}) · ${h.blocked.length} writes refused`);
  console.log(`headings: ${sections.join(' | ')}`);
  console.log('restored: yes (read-only; nothing was written)');
} finally { await h.close(); }
