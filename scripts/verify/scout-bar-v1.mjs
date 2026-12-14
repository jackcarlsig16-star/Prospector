// FIX scout-bar-v1 - live on localhost as Jack over the real HomeLover workspace.
//   caffeinate -i node scripts/verify/scout-bar-v1.mjs            (the whole run)
//   caffeinate -i node scripts/verify/scout-bar-v1.mjs --free     (everything but the four paid pill asks)
// DECLARED before it runs:
//   One local server (schedulers off, no Apollo key), ONE owner session, two contexts (1440, 390), 3 page loads
//   (about 15 data requests each) + about 12 search reads + 1 pipeline-board read from the Home row's window.
//   PAID: the bar's four empty-state pills, each clicked ONCE = 4 x POST /api/scout/ask. HARD CAPS, checked BEFORE
//   every click from the usage rows this run added: Claude <= 4 STANDARD answers (scout_ask) + <= 8 FAST plans
//   (scout_plan; an ask plans at most twice). A pill already in the ledger (.screenshots/scout-bar-v1/ledger.json) is
//   NOT asked again: a re-run repeats no paid call. A failed ask is not re-sent.
//   FREE: 1 x POST /api/scout/plan (a refusal word: no model call, nothing written). The three bar paths (a question
//   typed, a name searched and opened, a refusal planned) and the Home row are read-only.
//   Apollo 0 · sends 0 · writes = this run's own rows only: the stored asks (sales_scout_asks), their usage rows
//   and the sign-in row - all kept by rule. est. 150 s (free pass measured: 49 s); cap 400 s.
// PNGs: .screenshots/scout-bar-v1/.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const FREE = process.argv.includes('--free');
const h = await readOnlyBrowser({ port: 3994, capMs: 400000, allowPost: FREE ? ['/api/scout/plan'] : ['/api/scout/ask', '/api/scout/plan'] });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', 'scout-bar-v1'), LEDGER = path.join(OUT, 'ledger.json');
fs.mkdirSync(OUT, { recursive: true });
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { started_at: new Date().toISOString(), asked: [] };
const keep = () => fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const MAX_ANSWERS = 4, MAX_PLANS = 8;
const spent = async () => {
  const { data, error } = await h.svc.from('business_anthropic_usage').select('call_type, cost_usd').eq('user_id', h.owner.userId).in('call_type', ['scout_ask', 'scout_plan']).gte('created_at', ledger.started_at);
  if (error) throw new Error(error.message);
  return { answers: data.filter(r => r.call_type === 'scout_ask').length, plans: data.filter(r => r.call_type === 'scout_plan').length, usd: data.reduce((n, r) => n + Number(r.cost_usd || 0), 0) };
};
const stored = async () => (await h.svc.from('sales_scout_asks').select('*', { count: 'exact', head: true }).eq('user_id', h.owner.userId).gte('asked_at', ledger.started_at)).count;
const audit = (page, sel) => page.evaluate(async s => ({ v: (await window.axe.run({ include: [[s]] }, { resultTypes: ['violations'] })).violations.map(v => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }), sel);

async function open(width) {
  const ctx = await h.context(width);
  const seen = { ask: 0, plan: 0, search: 0, pills: 0 };
  ctx.on('request', req => { const u = new URL(req.url()); if (!u.host.startsWith('localhost')) return; if (u.pathname === '/api/scout/ask') seen.ask++; else if (u.pathname === '/api/scout/plan') seen.plan++; else if (u.pathname === '/api/search') seen.search++; else if (u.pathname === '/api/scout/pills') seen.pills++; });
  const page = await ctx.newPage();
  const [res] = await Promise.all([page.waitForResponse(r => /\/api\/scout\/pills\?/.test(r.url()), { timeout: 90000 }), page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`)]);
  const pills = (await res.json()).pills;
  await page.waitForSelector('[data-top-visiting]:not([data-top-visiting="loading"])', { timeout: 90000 });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.addScriptTag({ content: AXE });
  return { ctx, page, seen, pills };
}
const field = page => page.locator('[data-shell-search] input[role="combobox"]');
const type = async (page, text) => { await Promise.all([page.waitForResponse(r => /\/api\/search\?/.test(r.url()), { timeout: 60000 }), field(page).fill(text)]); await page.waitForTimeout(500); };

try {
  const before = await stored();
  // ---- 1440: the empty state, the three paths, the pills, the row
  const d = await open(1440);
  const { page, seen } = d;
  ok('B5: GET /api/scout/pills = up to four asks built from the tools', Array.isArray(d.pills) && d.pills.length >= 1 && d.pills.length <= 4, d.pills.join(' · '));
  await field(page).click();
  await page.waitForSelector('[data-shell-pill]');
  const shown = await page.$$eval('[data-shell-pill]', bs => bs.map(b => b.textContent));
  ok('B5: the empty dropdown shows exactly the server\'s pills', JSON.stringify(shown) === JSON.stringify(d.pills), shown.join(' · '));
  ok('B6: the placeholder reads "Search, or ask Scout anything"', (await field(page).getAttribute('placeholder')) === 'Search, or ask Scout anything');
  await page.screenshot({ path: path.join(OUT, '1440-empty-state.png') });
  const a0 = await audit(page, '[data-shell-search]');
  ok('1440: axe 0 on the open field', a0.v.length === 0, a0.v.join(' | '));
  ok('1440: N2 0 px', a0.n2 <= 0, `${a0.n2} px`);

  // path 1 - a question typed (not sent: the four paid asks are the pills')
  await type(page, 'who visited the site and never got an email');
  const q = await page.evaluate(() => ({ none: !!document.querySelector('[data-no-match]'), ask: !!document.querySelector('[data-ask-row]'), foot: document.querySelector('.sh-foot')?.textContent || '' }));
  ok('B2: a question typed prints no "No … matches" line and no Ask Scout row; the foot says Enter asks', !q.none && !q.ask && /ask Scout/.test(q.foot), q.foot);
  await page.screenshot({ path: path.join(OUT, '1440-question-typed.png') });
  ok('B2: typing asked nothing', seen.ask === 0 && seen.plan === 0, `${seen.search} search reads`);

  // path 2 - a name: the first Visiting company that has a record, by its first word
  const name = await page.$eval('[data-tv-row]:not([data-tv-record="none"]) b', b => b.textContent);
  await type(page, name.split(/\s+/).slice(0, 2).join(' '));
  const s = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-shell-panel] [role="option"]:not([data-ask-row])').length, none: !!document.querySelector('[data-no-match]') }));
  ok('B3: one or two words search - rows, no Ask Scout row', s.rows > 0 && !s.none, `${s.rows} rows for "${name.split(/\s+/).slice(0, 2).join(' ')}"`);
  await field(page).press('Enter');
  await page.waitForSelector('[data-center-window]', { timeout: 60000 });
  ok('B3: Enter opens the match (its window), asks nothing', seen.ask === 0 && seen.plan === 0);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-center-window]', { state: 'detached' });

  // path 3 - a refusal word: /plan, refused free
  await field(page).click();
  await type(page, 'send them an email');
  await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/scout/plan'), { timeout: 60000 }), field(page).press('Enter')]);
  await page.waitForSelector('[data-scout-window] [data-scout-cant]', { timeout: 30000 });
  ok('B4: a refusal word goes to /plan and is refused free', seen.plan === 1 && seen.ask === 0, (await page.$eval('[data-scout-cant]', n => n.textContent)).slice(0, 60));
  await page.keyboard.press('Escape');

  // the Home row - read-only
  await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
  await page.waitForSelector('[data-tv-row]:not([data-tv-record="none"]) a', { timeout: 90000 });
  await page.addScriptTag({ content: AXE });
  const rowKey = await page.$eval('[data-tv-row]:not([data-tv-record="none"])', r => r.getAttribute('data-tv-record'));
  await page.click('[data-tv-row]:not([data-tv-record="none"]) a');
  await page.waitForSelector('[data-center-window] [data-open-full]', { timeout: 60000 });
  const w = await page.evaluate(() => ({ home: !!document.querySelector('[data-home]') && !!document.querySelector('[data-top-visiting]'), full: document.querySelector('[data-open-full]').textContent, url: location.search }));
  ok('row: a Visiting-companies row opens the company window over Home, with "Open full ▸" inside', w.home && w.full === 'Open full ▸' && !/tab=pipeline/.test(w.url), `${rowKey.split('-')[0]} window; Home still mounted`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, '1440-home-row-window.png') });
  const a1 = await audit(page, '[data-center-window]');
  ok('1440: axe 0 on the row\'s window', a1.v.length === 0, a1.v.join(' | '));
  await page.click('[data-open-full]');
  await page.waitForSelector('[data-company-panel]', { timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector('[data-home]'), null, { timeout: 30000 });
  ok('row: "Open full ▸" goes to Pipeline › Companies with the window open', !!(await page.$('[data-center-window]')) && !(await page.$('[data-open-full]')));
  await page.keyboard.press('Escape');

  // ---- the four pills, each asked ONCE
  if (!FREE) {
    let first = true;
    for (const pill of d.pills) {
      if (ledger.asked.includes(pill)) { console.log(`SKIP "${pill}" - already asked by an earlier run of this script (the ledger); not asked again`); continue; }
      const now = await spent();
      if (now.answers + 1 > MAX_ANSWERS || now.plans + 2 > MAX_PLANS) { ok(`HARD CAP reached before "${pill}"`, false, `${now.answers} answers, ${now.plans} plans`); break; }
      await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
      await page.waitForSelector('[data-shell-search] input');
      await page.addScriptTag({ content: AXE });
      await field(page).click();
      await page.waitForSelector('[data-shell-pill]');
      const at = { ...seen };
      ledger.asked.push(pill); keep();
      const [res] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/scout/ask'), { timeout: 120000 }), page.locator('[data-shell-pill]', { hasText: pill }).first().click()]);
      const body = await res.json().catch(() => ({}));
      await page.waitForSelector('[data-shell-answer]:not(:has(.sh-note)), [data-scout-window]:not([hidden]) [data-scout-answer]', { timeout: 30000 });
      const after = await page.evaluate(() => ({ value: document.querySelector('[data-shell-search] input').value, none: !!document.querySelector('[data-no-match]'), win: !!document.querySelector('[data-scout-window]:not([hidden]) [data-scout-answer]'), asked: document.querySelector('[data-scout-window]:not([hidden]) .scout-q')?.textContent || document.querySelector('[data-shell-answer]')?.textContent || '' }));
      ok(`B1: pill "${pill}" = one POST /api/scout/ask, no fill, no search, no second step`, res.status() === 200 && seen.ask - at.ask === 1 && seen.search === at.search && seen.plan === at.plan && after.value === '' && !after.none,
        `HTTP ${res.status()} · ${after.win ? 'answer in the Scout window' : 'answer in the panel'} · tools ${(body.context_stats?.plan || []).map(p => p.tool).join(', ') || '-'} · ${body.sections?.reduce((n, x) => n + (x.rows?.length || 0), 0) ?? 0} rows · $${Number(body.usage?.cost_usd || 0).toFixed(4)}`);
      if (first) { await page.waitForTimeout(800); await page.screenshot({ path: path.join(OUT, '1440-pill-answer.png') }); const a2 = await audit(page, after.win ? '[data-scout-window]' : '[data-shell-search]'); ok('1440: axe 0 on the pill\'s answer', a2.v.length === 0, a2.v.join(' | ')); ok('1440: N2 0 px with the answer up', a2.n2 <= 0, `${a2.n2} px`); first = false; }
    }
  }
  await d.ctx.close();

  // ---- 390: the full-screen field
  const m = await open(390);
  await m.page.click('[data-shell-centre]');
  await m.page.waitForSelector('[data-shell-fullsearch] [data-shell-pill]');
  const mp = await m.page.$$eval('[data-shell-pill]', bs => bs.map(b => b.textContent));
  ok('390: the same pills in the full-screen field', JSON.stringify(mp) === JSON.stringify(d.pills));
  await m.page.screenshot({ path: path.join(OUT, '390-empty-state.png') });
  const a3 = await audit(m.page, '[data-shell-fullsearch]');
  ok('390: axe 0', a3.v.length === 0, a3.v.join(' | '));
  ok('390: N2 0 px', a3.n2 <= 0, `${a3.n2} px`);
  await Promise.all([m.page.waitForResponse(r => /\/api\/search\?/.test(r.url()), { timeout: 60000 }), m.page.locator('[data-shell-fullsearch] input').fill('who visited the site and never got an email')]);
  await m.page.waitForTimeout(500);
  ok('390: a question typed prints no "no match" line', !(await m.page.$('[data-no-match]')) && !(await m.page.$('[data-ask-row]')));
  await m.page.screenshot({ path: path.join(OUT, '390-question-typed.png') });
  ok('390: nothing asked', m.seen.ask === 0 && m.seen.plan === 0);
  await m.ctx.close();

  const end = await spent(), rows = await stored();
  ok(`Claude within the HARD cap: ${end.answers} answers (<= ${MAX_ANSWERS}) + ${end.plans} plans (<= ${MAX_PLANS})`, end.answers <= MAX_ANSWERS && end.plans <= MAX_PLANS, `$${end.usd.toFixed(4)} in all since ${ledger.started_at}`);
  console.log(`stored asks (sales_scout_asks) by this run's ledger: ${rows} (before this run: ${before}) · ledger: ${ledger.asked.length} pills asked · Apollo 0 · sends 0`);
  console.log(`refused in the browser (${h.blocked.length}): ${[...new Set(h.blocked)].join(' · ') || 'none'}`);
  console.log(`${checks.filter(Boolean).length} of ${checks.length} checks passed · ${Math.round((Date.now() - T0) / 1000)} s`);
} finally { await h.close(); }
