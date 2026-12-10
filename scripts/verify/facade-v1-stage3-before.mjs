// facade-v1 Stage 3 - the BEFORE numbers, taken on the build of the commit before the rebuild: the visible controls
// of Hilton's company window at rest and with its menu open, and the tier letter the window prints.
// Read-only (readOnlyBrowser: every write is aborted in the browser). 0 Claude, 0 Apollo.
// DECLARED: 1 page load; est. 40 s; about 80 data requests; cap 120 s.
// Usage: node scripts/verify/facade-v1-stage3-before.mjs   -> audits/facade-v1-stage3-before.json
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { countWindowControls } from './lib/windowControls.mjs';

const h = await readOnlyBrowser({ port: 3992, capMs: 120000 });
const B = h.workspace.id;
try {
  const { data: opps } = await h.svc.from('sales_opportunities').select('id, organization, stage').eq('business_id', B).is('archived_at', null).ilike('organization', 'Hilton%');
  const hilton = opps.find(o => o.organization === 'Hilton') || opps[0];
  if (!hilton) throw new Error('no Hilton employer in the workspace');
  const ctx = await h.context(1440);
  let total = 0;
  ctx.on('request', req => { const u = new URL(req.url()); if ((u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST) total++; });
  const page = await ctx.newPage();
  await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=companies&open=employer-${hilton.id}`);
  await page.waitForSelector('[data-center-window]', { timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const rest = await countWindowControls(page);
  const tier = await page.locator('[data-center-window] [data-tier]').first().getAttribute('data-tier').catch(() => null);
  const tierText = await page.locator('[data-center-window] [data-window-tier]').first().innerText().catch(() => '');
  const more = page.locator('[data-center-window] [data-more-menu] > button');
  let open = null;
  if (await more.count()) { await more.click(); await page.waitForTimeout(300); open = await countWindowControls(page); }
  const out = { head: fs.readFileSync(path.join(h.ROOT, '.git', 'HEAD'), 'utf8').trim(), hilton: { id: hilton.id, stage: hilton.stage }, tier, tierText: tierText.replace(/\s+/g, ' ').trim(), rest, menuOpen: open, requests: total, blocked: h.blocked.length };
  fs.writeFileSync(path.join(h.ROOT, 'audits', 'facade-v1-stage3-before.json'), JSON.stringify(out, null, 1));
  console.log(`Hilton (${hilton.stage}) · tier ${tier} "${out.tierText}" · controls at rest ${rest.n} · with the menu open ${open?.n ?? '-'} · ${total} data requests (declared 80) · ${h.blocked.length} writes refused`);
  console.log('restored: yes (read-only; nothing was written)');
} finally { await h.close(); }
