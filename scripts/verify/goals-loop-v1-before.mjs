// goals-loop-v1 Stage 0 i - the BEFORE numbers of Home › Goals and Settings › Plan at 1440, on the build of f88ebea.
// Read-only (readOnlyBrowser: every write is aborted in the browser). 0 Claude, 0 Apollo, 0 sends.
// DECLARED: 2 page loads · about 60 data requests · est. 60 s · cap 180 s.
// Usage: caffeinate -i node scripts/verify/goals-loop-v1-before.mjs   -> audits/goals-loop-v1-before.json
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const DECLARED = 60;
const SCREENS = [
  { screen: 'Home › Goals', tab: 'dashboard', view: 'goals', wait: '[data-category-goals]', roots: ['[data-category-goals]'] },
  { screen: 'Settings › Plan', tab: 'settings', view: 'plan', wait: '[data-plan-settings]', roots: ['[data-plan-settings]', '[data-channels-settings]'] },
];
const h = await readOnlyBrowser({ port: 3992, capMs: 180000 });
const B = h.workspace.id;
try {
  const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
  const ctx = await h.context(1440);
  let paths = [], heavy = [], total = 0;
  ctx.on('request', req => { const u = new URL(req.url()); if (isData(u)) { paths.push(u.pathname.replace(B, ':id').replace(/^\/api\/sales\/:id\//, '')); total += 1; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests = 3x the declared ${DECLARED}`); } });
  ctx.on('response', async res => { const u = new URL(res.url()); if (!isData(u)) return; const n = (await res.body().catch(() => Buffer.alloc(0))).length; if (n > 100 * 1024) heavy.push(`${u.pathname.replace(B, ':id')} ${Math.round(n / 1024)} KB`); });
  const page = await ctx.newPage();
  const out = { at: new Date().toISOString(), head: 'f88ebea', width: 1440, screens: [] };
  for (const s of SCREENS) {
    paths = []; heavy = [];
    await page.goto(`${h.BASE}/?business=${B}&tab=${s.tab}&view=${s.view}`);
    await page.waitForSelector(s.wait, { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const read = await page.evaluate(roots => {
      const count = t => (t || '').split(/\s+/).filter(Boolean).length;
      const found = roots.map(r => document.querySelector(r)).filter(Boolean);
      let top = found[0];
      while (top && !found.every(e => top.contains(e))) top = top.parentElement;
      const cards = [...(top?.querySelectorAll('section[aria-label], section[aria-labelledby]') || [])].map(e => ({ name: e.getAttribute('aria-label') || document.getElementById(e.getAttribute('aria-labelledby'))?.innerText || '(unnamed)', words: count(e.innerText) }));
      return { page_words: count(top?.innerText), sections: top === found[0] && found.length === 1 ? [] : cards, headings: [...(top?.querySelectorAll('h1, h2, h3') || [])].map(e => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 30), found: found.length };
    }, s.roots);
    out.screens.push({ screen: s.screen, words: read.page_words, sections: read.sections, headings: read.headings, data_requests_on_load: paths.length, heavy_reads: heavy.length, heavy: [...heavy], paths: [...paths] });
    console.log(`${s.screen} at 1440: ${read.page_words} words · ${paths.length} data requests · ${heavy.length} heavy (${heavy.join('; ') || 'none'})${read.sections.length ? ` · sections: ${read.sections.map(c => `${c.name} ${c.words}`).join(' | ')}` : ''}`);
  }
  fs.writeFileSync(path.join(h.ROOT, 'audits', 'goals-loop-v1-before.json'), JSON.stringify(out, null, 1));
  console.log(`${total} data requests in all (declared ${DECLARED}) · ${h.blocked.length} writes refused`);
  console.log('restored: yes (read-only; nothing was written)');
} finally { await h.close(); }
