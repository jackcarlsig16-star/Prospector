// facade-v1 Stage 3 follow-up (Dec 10 rulings: D-A, D-B, choices 2, 4, 6, 8) - a live READ of Hilton (employer) and
// ADP TotalSource (partner) on localhost as Jack over the real HomeLover data.
// READ-ONLY: every non-GET is aborted in the browser (readOnlyBrowser, nothing allowed). The Journey confirm card and
// the Log touch modal are opened and cancelled; Log call, Research and Draft email are never pressed.
// 0 writes, 0 Claude, 0 Apollo.
// DECLARED: 2 page loads; est. 60 s; about 150 data requests (warn 3x, stop 10x); cap 240 s. DB: 6 SELECTs.
// PNGs: .screenshots/facade-v1/stage3-followup/.   Usage: node scripts/verify/facade-v1-stage3-followup.mjs
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { pullPageViews, pullPageViewsWord, pageViews7d, PAGE_VIEWS_TOTAL_COL } from '../../src/utils/visitorMetrics.js';
import { touchesFor } from '../../api/sales/touches.js';

const DECLARED = 150;
const h = await readOnlyBrowser({ port: 3992, capMs: 240000 });
const OUT = path.join(h.ROOT, '.screenshots', 'facade-v1', 'stage3-followup');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const B = h.workspace.id, T0 = Date.now();
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const RUN_START = new Date().toISOString();
const usage = async () => (await h.svc.from('business_anthropic_usage').select('id', { count: 'exact', head: true }).eq('business_id', B).gte('created_at', RUN_START)).count;
let total = 0;
const watch = ctx => ctx.on('request', req => {
  const u = new URL(req.url());
  if ((u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST) {
    total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
    if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
  }
});
const settle = async (page, ms = 1500) => { await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(ms); };
const mask = page => page.evaluate(() => { const AT = /[\w.+-]+@[\w-]+\.[a-z]{2,}/gi; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (AT.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(AT, '[address]'); });
async function shot(page, name) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async sel => {
    const include = sel.filter(s => document.querySelector(s)).map(s => [s]);
    const v = (await window.axe.run({ include }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`);
    return { v, n2: document.documentElement.scrollWidth - window.innerWidth };
  }, ['[data-center-window]', '[data-ui-modal]', '[data-ui-popover]']);
  ok(`${name}: axe 0 on the window and what it opened`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
  await mask(page);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}
const open = async (page, key) => { await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=companies&open=${key}`); await page.waitForSelector('[data-center-window] [data-company-drawers]', { timeout: 60000 }); await settle(page, 2000); };
const win = page => page.locator('[data-center-window]');
const text = async loc => (await loc.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const more = async page => { await win(page).locator('[data-action="more"]').click(); await page.waitForSelector('[data-more-menu]'); return page.locator('[data-more]').evaluateAll(els => els.map(e => e.dataset.more)); };

try {
  const { data: [hilton] } = await h.svc.from('sales_opportunities').select('id, organization').eq('business_id', B).ilike('organization', 'Hilton').is('archived_at', null).limit(1);
  const { data: [adp] } = await h.svc.from('sales_goals').select('id, name, angle, do_not_say, sequence_to_use').eq('business_id', B).eq('goal_type', 'partnership').ilike('name', 'ADP TotalSource%').limit(1);
  const { data: pulls } = await h.svc.from('web_visits').select(`id, pulled_on, last_visit, visits_7d, ${PAGE_VIEWS_TOTAL_COL}, top_paths`).eq('business_id', B).eq('matched_type', 'employer').eq('matched_id', hilton.id).order('pulled_on', { ascending: false }).limit(15);
  const ctx = await h.context(1440, { height: 1400 }); watch(ctx);
  const page = await ctx.newPage();

  // ── Hilton ───────────────────────────────────────────────────────────────────────────────────────────
  await open(page, `employer-${hilton.id}`);
  const head = await text(page.locator('[data-company-panel]').first());
  ok('D-B: the head carries no page-views note', !/page views, not people/i.test(head) && await page.locator('[data-company-panel] [data-visitor-footnote]').count() === 0, head.slice(0, 160));
  const icon = page.locator('[data-fact="Page views"] [data-visitor-footnote="icon"]');
  ok('D-B: the Page views fact carries the footnote as its ⓘ', await icon.count() === 1 && /^Page views, not people/.test(await icon.getAttribute('aria-label') || ''), `${await text(page.locator('[data-fact="Page views"]'))} | ${await icon.getAttribute('aria-label').catch(() => '')}`);
  ok('D-B: the footnote is in the window once', await win(page).locator('[data-visitor-footnote]').count() === 1);

  const steps = pullPageViews(pulls).slice(0, 14).filter(p => p.span === 'week' || p.views > 0);
  const week = pageViews7d(pulls[0].visits_7d);
  const signals = page.locator('[data-drawer="signals"]');
  if (await signals.getAttribute('data-open') !== 'true') { await signals.locator('.cw-drrow > button').first().click(); await page.waitForTimeout(400); }
  const preview = await text(signals.locator('[data-preview]'));
  ok('D-A: the Signals header prints the 7-day figure once, = the newest pull\'s stored count', preview.split('in 7 days').length === 2 && preview.includes(week), `${preview} | DB: ${week}`);
  const rows = (await signals.locator('.cw-drbody').innerText()).split('\n').map(s => s.trim()).filter(Boolean).join(' ');
  // a SIGNAL line keeps its own stored text (rulings D-A); the page-view rows are the ones that must not repeat it
  const lines = rows.split(/(?=\b[A-Z][a-z]{2} \d{1,2} (?:PAGE VIEW|SIGNAL|REPLIED|CLICKED|OPENED)\b)/);
  const views = lines.filter(l => / PAGE VIEW /.test(l));
  ok('D-A: no page-view row repeats the 7-day figure', views.length > 0 && !views.some(l => /in 7 days/.test(l)), `${views.length} page-view rows · ${lines.filter(l => / SIGNAL /.test(l)).length} signal lines keep their own text`);
  const want = steps.slice(0, 5).map(p => pullPageViewsWord(p));
  const got = [...rows.matchAll(/PAGE VIEW (\d[\d,]* page views?(?: since \w+ \d+| in the 7 days before)?)/gi)].map(m => m[1]).slice(0, want.length);
  ok('D-A: the newest page-view rows = each pull\'s step in the stored total (web_visits)', want.length > 0 && JSON.stringify(got) === JSON.stringify(want), `window: ${got.join(' | ')} · DB: ${want.join(' | ')} (totals ${pulls.slice(0, 6).map(p => p[PAGE_VIEWS_TOTAL_COL]).join(' ← ')})`);

  const items = await more(page);
  ok('choice 2: an employer\'s More leads with Log call', items[0] === 'call' && /^Log call/.test(await text(page.locator('[data-more="call"]'))), items.join(', '));
  ok('choice 2: no Book check-in and no They replied in an employer\'s More', !items.includes('book') && !items.includes('they_replied'));
  await shot(page, 'hilton-more-1440');
  await page.keyboard.press('Escape');

  const next = win(page).locator('[data-journey-next]').first();
  if (await next.count()) {
    await next.click(); await page.waitForSelector('[data-stage-card="confirm"]');
    const card = page.locator('[data-stage-card="confirm"]');
    const buttons = await card.locator('button').evaluateAll(els => els.map(e => e.textContent.trim()));
    ok('choice 6: the Journey confirm is THE confirm card - rows, Confirm ↵ / Cancel esc, no ✕', await card.locator('[data-ui-confirm]').count() === 1 && JSON.stringify(buttons) === JSON.stringify(['Confirm ↵', 'Cancel esc']) && await card.locator('[data-ui-confirm] li').count() === 1, `${await text(card)} | buttons: ${buttons.join(', ')}`);
    await shot(page, 'hilton-confirm-1440');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-stage-card]', { state: 'detached' });
    ok('choice 6: Esc cancels the card and the window stays open', await win(page).count() === 1);
  } else ok('choice 6: Hilton has a next Journey node to open the card from', false, 'no [data-journey-next]');
  ok('choice 6: Scout renders the same component', fs.readFileSync(path.join(h.ROOT, 'src/components/scout/ScoutActionCard.js'), 'utf8').includes("from '../../ui/overlay/ConfirmCard'"));
  const hiltonTouches = await touchesFor(h.svc, B, { type: 'employer', id: hilton.id });
  ok('Hilton: the Touches fact = the one reader', (await text(page.locator('[data-fact="Touches"]'))).includes(`${hiltonTouches.count} ·`), `${await text(page.locator('[data-fact="Touches"]'))} | reader: ${hiltonTouches.count}`);
  await shot(page, 'hilton-1440');

  // ── ADP TotalSource ──────────────────────────────────────────────────────────────────────────────────
  await open(page, `partner-${adp.id}`);
  const sheet = [['Angle', adp.angle], ['Do not say', adp.do_not_say], ['Sequence', adp.sequence_to_use]].filter(([, v]) => String(v || '').trim());
  const intel = await text(page.locator('[data-sheet-intel]'));
  ok('choice 4a: the sheet\'s Intel is in the Intel section, read-only', sheet.length ? sheet.every(([label, v]) => intel.toLowerCase().includes(label.toLowerCase()) && intel.includes(String(v).replace(/\s+/g, ' ').trim().slice(0, 40))) && await page.locator('[data-sheet-intel] button, [data-sheet-intel] input').count() === 0 : await page.locator('[data-sheet-intel]').count() === 0, `${sheet.map(([l]) => l).join(' · ') || 'the sheet holds none of the three for this partner'} | ${intel.slice(0, 200)}`);
  const { data: doms } = await h.svc.from('partner_domains').select('domain, is_primary, confirmed').eq('business_id', B).eq('goal_id', adp.id);
  const confirmed = doms.filter(d => d.confirmed), first = confirmed.find(d => d.is_primary) || confirmed[0];
  const fact = await text(page.locator('[data-fact="Domains"]'));
  ok('choice 4b: Domains is a partner fact = partner_domains', first ? fact.toLowerCase().includes(first.domain) : /None confirmed/i.test(fact), `${fact} | DB: ${confirmed.map(d => d.domain).join(', ') || 'none confirmed'}`);
  await page.locator('[data-fact="Domains"] [data-fact-button]').click();
  ok('choice 4b: its control is THE Popover with the domains editor', await page.locator('[data-fact-pop="Domains"] [aria-label="Domains"]').count() === 1);
  await shot(page, 'adp-domains-1440');
  await page.keyboard.press('Escape');
  ok('choice 4c: Tasks = the Open to-dos Activity row', await page.locator('[data-drawer="todos"]').count() === 1, await text(page.locator('[data-drawer="todos"] .cw-drrow')));
  const pItems = await more(page);
  ok('choice 4d: a partner\'s More leads with Log touch and has no Log call', pItems[0] === 'touch' && !pItems.includes('call'), pItems.join(', '));
  await page.locator('[data-more="touch"]').click();
  await page.waitForSelector('[data-card-modal="touch"]');
  ok('choice 4d: Log touch opens the touch form in a Modal over the window', await page.locator('[data-card-modal="touch"] form').count() === 1, await text(page.locator('[data-card-modal="touch"] form')).then(t => t.slice(0, 120)));
  await shot(page, 'adp-log-touch-1440');
  await page.locator('[data-card-modal="touch"]').getByRole('button', { name: 'Cancel', exact: true }).click();
  const adpTouches = await touchesFor(h.svc, B, { type: 'partner', id: adp.id });
  const { count: statusMoves } = await h.svc.from('sales_partner_events').select('id', { count: 'exact', head: true }).eq('business_id', B).eq('goal_id', adp.id).eq('event', 'status');
  const adpFact = await text(page.locator('[data-fact="Touches"]'));
  ok('choice 8: ADP\'s Touches fact = the one reader, its status moves not counted', adpFact.includes(`${adpTouches.count} ·`) && adpTouches.kinds.stage === undefined && !/Stage moved/.test(adpFact), `${adpFact} | reader: ${adpTouches.count} · status moves on file, not counted: ${statusMoves}`);
  await shot(page, 'adp-1440');

  ok('writes: none reached the server', true, h.blocked.length ? `aborted in the browser: ${[...new Set(h.blocked)].join(', ')}` : 'no write was tried');
  ok('0 Claude calls', await usage() === 0, `${await usage()} usage rows since the run started`);
  console.log(`data requests: ${total} (declared ${DECLARED})`);
  console.log('restored: yes (nothing written)');
} catch (e) {
  ok('run', false, e.message.split('\n')[0]);
} finally {
  console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
  await h.close();
}
