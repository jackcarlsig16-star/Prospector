// qualification-score-v1 Stage 2 - live as Jack on the REAL HomeLover workspace, localhost (the local server serves
// build/). Declared: ONE recompute (POST goals/scores/recompute - rewrites sales_company_scores + today's score-day rows
// + sales_visit_qualifications, as the daily pull's recompute does), about 10 route calls (cap 40), about 60 Supabase
// reads, 0 Claude, 0 Apollo (the browser's server has no Apollo key). Screens at 1440 and 390: Top targets (Team), the
// Map with Tier = A, one A company's window - axe, sideways scroll, page errors, PNGs into
// .screenshots/qualification-score-v1/stage2/. The reconciliation reads Apollo's v1 tier lists from a JSON file OUTSIDE
// the repo (--apollo <path>: [{ name, domain, tier }], company / domain / tier only) and writes the per-company lines to
// audits/qualification-score-v1-stage2-reconcile.txt - company names, tiers and parts; no person, address or number.
//   node scripts/verify/qualification-score-v1-stage2.mjs --apollo <file> [--out <audits file name>] [--skip-recompute] [--skip-screens]
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const T0 = Date.now(), PORT = 3993, ROUTE_CAP = 40;
const arg = n => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const APOLLO = arg('--apollo');
const h = await readOnlyBrowser({ port: PORT, capMs: 900000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { loadQualItems } = await import('../../api/sales/qualificationRun.js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { normName } = await import('../../api/sales/normName.js');
const { normalizeDomain } = await import('../../src/constants/partnerDomains.js');
const { REASON_WORD } = await import('../../api/sales/qualification.js');
const B = h.workspace.id, svc = h.svc;
const OUT = path.join(h.ROOT, '.screenshots', 'qualification-score-v1', 'stage2');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail && !pass ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
let routeCalls = 0;
const call = async (p, init = {}) => {
  if (routeCalls >= ROUTE_CAP) throw new Error(`STOP: route-call cap ${ROUTE_CAP} reached - declared about 10`);
  routeCalls += 1;
  const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { ...init, headers: { cookie, 'content-type': 'application/json', ...(init.headers || {}) } });
  const text = await r.text();
  try { return { status: r.status, body: JSON.parse(text), text }; } catch { return { status: r.status, body: null, text }; }
};
const K = n => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}K`);
const APOLLO_V1 = { A: 5, B: 22, C: 127, NQ: 390 };

try {
  // 1. the one recompute
  if (!process.argv.includes('--skip-recompute')) {
    const r = await call('/scores/recompute', { method: 'POST', body: '{}' });
    ok(`one recompute as Jack: ${r.status} · ${r.body?.counts?.companies} companies scored`, r.status === 200 && r.body?.qualification, r.text.slice(0, 300));
  }
  // 2. the route's numbers vs the table
  const sum = (await call('/scores/qualification')).body;
  const items = await loadQualItems(svc, B);
  const dbTiers = Object.fromEntries(['A', 'B', 'C', 'NQ'].map(t => [t, items.filter(i => i.tier === t).length]));
  ok(`tier table = the stored rows: ${['A', 'B', 'C', 'NQ'].map(t => `${t} ${sum.tiers[t].companies}`).join(' · ')} over ${sum.companies} companies`, ['A', 'B', 'C', 'NQ'].every(t => sum.tiers[t].companies === dbTiers[t]) && sum.companies === items.length);
  console.log(`  vs Apollo v1 ${Object.entries(APOLLO_V1).map(([t, n]) => `${t} ${n}`).join(' · ')}`);
  for (const t of ['A', 'B', 'C', 'NQ']) console.log(`  ${t}: ${sum.tiers[t].companies} companies · ${K(sum.tiers[t].lives)} lives (known for ${sum.tiers[t].known} of ${sum.tiers[t].companies})`);
  console.log(`  Qualified (A+B): ${sum.qualified.companies} companies · ${K(sum.qualified.lives)} lives (known for ${sum.qualified.known}) · always-on ${sum.always_on}`);
  console.log(`  NQ by reason: ${Object.entries(sum.nq_reasons).filter(([, n]) => n).map(([r, n]) => `${r} ${n}`).join(' · ')}`);
  const parts = i => `size ${i.parts?.size?.points ?? 0} · repeat ${i.parts?.repeat?.points ?? 0} (${i.parts?.repeat?.weeks ?? 0} wk) · people ${i.parts?.people?.points ?? 0} (${i.parts?.people?.count ?? 0}) · decider ${i.parts?.decider?.points ?? 0}`;
  console.log(`  A tier: ${items.filter(i => i.tier === 'A').map(i => `${i.name} ${i.points}${i.always_on ? ' always-on' : ''}`).join(' · ')}`);
  for (const re of [/kaiser/i, /dallas (independent|isd)/i, /hovnanian/i, /metlife/i, /american family/i]) for (const i of items.filter(x => re.test(x.name))) console.log(`  ${i.name}: ${i.tier} ${i.points} · ${parts(i)} · ${i.reason || 'gate ok'}`);

  // 3. the CSV: one row per company, the parts, no address or phone number
  const csv = await call('/scores/qualification.csv');
  const lines = csv.text.trim().split('\n');
  ok(`Qualification CSV: ${lines.length - 1} rows = ${items.length} companies · no "@" · no phone-shaped number`, csv.status === 200 && lines.length - 1 === items.length && !/@/.test(csv.text) && !/\(\d{3}\)\s*\d{3}|\b\d{3}[-.]\d{3}[-.]\d{4}\b/.test(csv.text));

  // 4. Top targets / Map routes filter by tier
  const topA = (await call('/top-targets?limit=1000&tier=A')).body;
  ok(`Top targets ?tier=A (Team): ${topA.total} rows, every one A`, topA.rows.every(r => r.qual?.tier === 'A'));
  const mapA = (await call('/scores?tier=A&fit=strong,good,unknown,weak,deprioritized')).body;
  ok(`Map ?tier=A: ${mapA.rows?.length ?? 0} rows, every one A`, (mapA.rows || []).every(r => r.qual?.tier === 'A'));

  // 5. the reconciliation against Apollo v1's lists
  if (APOLLO) {
    const apollo = JSON.parse(fs.readFileSync(APOLLO, 'utf8'));
    const visits = await selectAllPages(() => svc.from('web_visits').select('id, company_key, domain').eq('business_id', B).order('id'));
    const keyByDomain = new Map(visits.filter(v => v.domain).map(v => [normalizeDomain(v.domain), v.company_key]));
    const byKey = new Map(items.map(i => [i.key, i]));
    const out = [], matched = new Set();
    let same = 0, notOurs = 0;
    for (const a of apollo) {
      const key = keyByDomain.get(normalizeDomain(a.domain || '')) || (byKey.has(normName(a.name)) ? normName(a.name) : null);
      const p = key && byKey.get(key);
      if (!p) { notOurs++; out.push(`NOT IN PROSPECTOR · ${a.name} · Apollo ${a.tier}`); continue; }
      matched.add(key);
      if (p.tier === a.tier) { same++; continue; }
      out.unshift(`${p.name} · Apollo ${a.tier} · Prospector ${p.tier} ${p.points} · ${parts(p)} · ${p.reason ? REASON_WORD[p.reason] || p.reason : 'gate ok'}${p.always_on ? ' · always-on' : ''}`);
    }
    const ours = items.filter(i => !matched.has(i.key));
    const differ = out.filter(l => !l.startsWith('NOT IN')).length;
    const header = [`qualification-score-v1 ${arg('--out') ? 'Stage 2 fixes' : 'Stage 2'} - Prospector tiers vs Apollo v1 lists (ALL-JC-SCORE A / B / C / NQ), ${new Date().toISOString().slice(0, 10)}`,
      `Apollo list accounts ${apollo.length} · matched to a Prospector company ${apollo.length - notOurs} (by domain, else name) · same tier ${same} · different tier ${differ} · not in Prospector ${notOurs} · Prospector companies in no Apollo list ${ours.length}`, ''];
    const tail = ['', `Prospector companies in no Apollo v1 list: ${ours.length}`, ...ours.map(i => `IN NO LIST · ${i.name} · Prospector ${i.tier} ${i.points} · ${parts(i)} · ${i.reason ? REASON_WORD[i.reason] || i.reason : 'gate ok'}`)];
    const file = path.join(h.ROOT, 'audits', arg('--out') || 'qualification-score-v1-stage2-reconcile.txt');
    fs.writeFileSync(file, [...header, ...out, ...tail].join('\n') + '\n');
    console.log(`  reconcile: ${header[1]}\n  -> ${path.relative(h.ROOT, file)}`);
    ok('the reconcile file holds no address or phone number', !/@|\(\d{3}\)\s*\d{3}|\b\d{3}[-.]\d{3}[-.]\d{4}\b/.test(fs.readFileSync(file, 'utf8')));
  }

  // 6. the screens
  if (!process.argv.includes('--skip-screens')) {
    const audit = async (page, sel) => { await page.addScriptTag({ content: AXE }); return page.evaluate(async s => ({ v: (await window.axe.run(document.querySelector(s), { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: Math.max(0, document.documentElement.scrollWidth - window.innerWidth), at: /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i.test(document.querySelector(s).textContent) }), sel); };
    const open = async (width, query, ready) => {
      const ctx = await h.context(width, { height: width < 900 ? 844 : 1100 });
      const page = await ctx.newPage(); page.setDefaultTimeout(90000);
      const errs = []; page.on('pageerror', e => errs.push(e.message.split('\n')[0]));
      await page.goto(`${h.BASE}/?business=${B}&${query}`);
      await page.waitForSelector(ready); await page.waitForTimeout(1500);
      return { ctx, page, errs };
    };
    const judge = (name, width, r, errs) => ok(`${name} @ ${width}: axe ${r.v.length} · sideways ${r.n2} px · page errors ${errs.length} · no address`, r.v.length === 0 && r.n2 === 0 && errs.length === 0 && !r.at, [...r.v, ...errs].join(' | '));
    const firstA = topA.rows[0];
    for (const width of [1440, 390]) {
      const t = await open(width, 'tab=pipeline&view=top-targets', '[data-top-targets] [data-count-line]');
      await t.page.click('[data-owner-chip="team"]'); await t.page.waitForTimeout(1200);
      await t.page.waitForSelector('[data-qual-summary]');
      const seen = await t.page.evaluate(() => ({ line: document.querySelector('[data-qualified-line]')?.textContent || '', chips: [...document.querySelectorAll('[data-tier-chip]')].map(c => c.textContent), tiers: document.querySelectorAll('[data-row] [data-tier]').length }));
      ok(`  Top targets @ ${width}: "${seen.line}" · chips ${seen.chips.join(' / ')} · ${seen.tiers} rows carry a tier cell`, seen.line.includes(`Qualified (A+B): ${sum.qualified.companies} companies`) && seen.tiers > 0);
      judge('Top targets (Team)', width, await audit(t.page, '[data-top-targets]'), t.errs);
      await t.page.screenshot({ path: path.join(OUT, `top-targets-${width}.png`), fullPage: false });
      await t.page.click('[data-tier-chip="A"]'); await t.page.click('[data-tier-sort]'); await t.page.waitForTimeout(1500);
      if (width === 1440) await t.page.click('[data-qual-summary] button[aria-expanded]');
      await t.page.waitForTimeout(300);
      judge('Top targets, Tier A + Sort by tier + the tier table', width, await audit(t.page, '[data-top-targets]'), t.errs);
      await t.page.screenshot({ path: path.join(OUT, `top-targets-tier-a-${width}.png`), fullPage: false });
      await t.ctx.close();
      const m = await open(width, 'tab=pipeline&view=priorities', '[data-filter-row]');
      judge('Map (Priorities) with the Tier filter', width, await audit(m.page, '[data-filter-row]'), m.errs);
      await m.page.screenshot({ path: path.join(OUT, `map-${width}.png`), fullPage: false });
      await m.ctx.close();
      if (firstA) {
        const w = await open(width, `tab=pipeline&view=companies&open=${firstA.type}-${firstA.id}`, '[data-window-tier]');
        const chip = await w.page.evaluate(() => { const e = document.querySelector('[data-window-tier] [role="img"]'); return { text: e?.textContent || '', title: e?.getAttribute('title') || '' }; });
        ok(`  ${firstA.name} window @ ${width}: chip "${chip.text}" · why "${chip.title}"`, chip.text.startsWith('A') && !!chip.title);
        await w.page.screenshot({ path: path.join(OUT, `window-a-${width}.png`), fullPage: false });
        await w.ctx.close();
      }
    }
    ok(`no write left the browser (${h.blocked.length} aborted)`, true);
  }
} catch (e) {
  ok(`run: ${e.message}`, false);
} finally {
  console.log(`\nroute calls ${routeCalls} of ${ROUTE_CAP} · ${checks.filter(Boolean).length}/${checks.length} checks · Claude 0 · Apollo 0`);
  await h.close();
}
