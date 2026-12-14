// dashboard-rev-v1 - live on localhost as Jack over the real HomeLover data. READ-ONLY: 0 rows written, nothing typed
// is saved (and the browser refuses every non-GET anyway). 0 Claude, 0 Apollo, 0 sends.
//   --before   run on the build of the commit before this one: Home › Overview's data requests on load and the strip's
//              visible word count, kept in audits/dashboard-rev-v1-before.json
//   --words    one load at 1440: the strip's and the panel's visible word counts (about 25 data requests, 20 s)
//   (plain)    the built page against the Monday read and the tables (the year row and the visiting companies
//              recomputed here from the rows), the dials, the info marks, Show all, Diagnostics, the decision button,
//              the order, axe, N2, whole-page PNGs - then the two counts beside the kept ones. Last, the same page
//              over a browser-only FIXTURE of the Monday read (every colour state), for PNGs only.
// DECLARED: --before 2 page loads (1440 + 390), about 25 data requests each = 50. Plain: 4 page loads (2 real + 2
// fixture) = 100, and clicks that read nothing. Direct DB reads: sales_weekly_targets (every row, about 63),
// sales_weekly_actuals (every row, under 1,000), web_visits (9 light columns, every row, paged by 1,000),
// sales_company_scores + sales_visit_qualifications (the tier columns, paged), 3 single rows. est. 150 s; cap 230 s;
// warn at 3x, stop at 10x.   PNGs: .screenshots/dashboard-rev-v1/.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const BEFORE = process.argv.includes('--before'), DECLARED = BEFORE ? 50 : 100;
const h = await readOnlyBrowser({ port: 3994, capMs: 230000 });
const B = h.workspace.id, T0 = Date.now();
const OUT = path.join(h.ROOT, '.screenshots', 'dashboard-rev-v1'), KEPT = path.join(h.ROOT, 'audits', 'dashboard-rev-v1-before.json');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const num = n => (Math.round(Number(n) * 10) / 10).toLocaleString('en-US');
const pages = async build => { const out = []; for (let from = 0; ; from += 1000) { const { data, error } = await build().range(from, from + 999); if (error) throw new Error(error.message); out.push(...data); if (data.length < 1000) return out; } };
const one = async q => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const HEAVY = /\/goals\/weekly-targets\/(monday|gauges)/;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const dayMs = d => Date.parse(`${d}T00:00:00Z`), ymd = ms => new Date(ms).toISOString().slice(0, 10);
const monday = ymd(dayMs(today) - ((new Date(dayMs(today)).getUTCDay() + 6) % 7) * 864e5), sunday = ymd(dayMs(monday) + 6 * 864e5);
const day = v => String(v || '').slice(0, 10);
const RANK = { A: 0, B: 1, C: 2, NQ: 3 }, rank = t => RANK[t] ?? 4;

// Every visible text node under the strip, as words (a token with a letter or a digit in it).
const stripWords = (page, sel = '[data-targets-strip]') => page.evaluate(sel => {
  const root = document.querySelector(sel), walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), words = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest('.k2-sr, style') || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    words.push(...n.textContent.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)));
  }
  return words;
}, sel);
// The app scrolls inside its own pane, so a "full page" shot is the viewport stretched to that pane's content.
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
  return size.height + extra;
}

let total = 0, restored = true;
async function load(width, { fixture = null } = {}) {
  const ctx = await h.context(width, width < 900 ? { height: 844 } : { height: 900 });
  const seen = { data: 0, heavy: 0, loading: true };
  ctx.on('request', req => { const u = new URL(req.url()); if (!isData(u)) return; total++; if (seen.loading) { seen.data++; if (HEAVY.test(u.pathname)) seen.heavy++; } if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`); if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests'); });
  const page = await ctx.newPage();
  if (fixture) await page.route(/\/goals\/weekly-targets\/monday/, async route => { const res = await route.fetch(); await route.fulfill({ response: res, json: fixture(await res.json()) }); });
  const [mondayRes] = await Promise.all([
    page.waitForResponse(r => /\/goals\/weekly-targets\/monday/.test(r.url()), { timeout: 120000 }),
    page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`),
  ]);
  const t1 = Date.now(), body = await mondayRes.json();
  await page.waitForSelector(`[data-targets-strip="${monday}"]`, { timeout: 90000 });
  await page.waitForSelector('[data-insights]', { timeout: 90000 });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(800);
  seen.loading = false;
  return { ctx, page, body, seen, t1 };
}

// What the year row and the visiting list should hold, from the tables alone.
async function expected() {
  const [targets, actuals, visits, scores, siblings, settings] = await Promise.all([
    pages(() => h.svc.from('sales_weekly_targets').select('*').eq('business_id', B).order('week_start')),
    pages(() => h.svc.from('sales_weekly_actuals').select('week_start, measure, value, source').eq('business_id', B).order('week_start').order('measure')),
    pages(() => h.svc.from('web_visits').select('id, company_key, company_name, domain, pulled_on, seen_to, visits_7d, unique_visitors_7d, matched_type, matched_id').eq('business_id', B).order('id')),
    pages(() => h.svc.from('sales_company_scores').select('company_type, company_id, duplicate_of, qual_tier, qual_reason, qual_parts').eq('business_id', B).not('qual_tier', 'is', null).order('company_id')),
    pages(() => h.svc.from('sales_visit_qualifications').select('company_key, qual_tier, qual_reason, qual_parts').eq('business_id', B).is('archived_at', null).order('company_key')),
    one(h.svc.from('sales_settings').select('visitor_filters, scorecard_g2_basis, scorecard_green_pct, scorecard_amber_pct').eq('business_id', B).maybeSingle()),
  ]);
  const qual = new Map();
  for (const s of scores) { const k = s.qual_parts?.company_key || `${s.company_type}:${s.company_id}`; if (!s.duplicate_of && !qual.has(k)) qual.set(k, s); }
  for (const s of siblings) if (!qual.has(s.company_key)) qual.set(s.company_key, s);
  const excluded = settings?.visitor_filters?.visitor_metrics?.exclusions || [];
  const byKey = new Map();
  for (const v of visits) { if (!byKey.has(v.company_key)) byKey.set(v.company_key, []); byKey.get(v.company_key).push(v); }
  const visiting = [];
  for (const [key, list] of byKey) {
    const q = qual.get(key);
    if (['non_us', 'partner_kind'].includes(q?.qual_reason)) continue;
    if (excluded.some(x => (x.company_key && x.company_key === key) || (x.domain && list.some(r => r.domain === x.domain)))) continue;
    const asc = [...list].sort((a, b) => String(a.pulled_on).localeCompare(String(b.pulled_on)) || String(a.seen_to || '').localeCompare(String(b.seen_to || '')));
    let views = asc[0].pulled_on >= monday && asc[0].pulled_on <= sunday ? Number(asc[0].unique_visitors_7d) || Number(asc[0].visits_7d) || 0 : 0;
    for (let i = 1; i < asc.length; i++) if (asc[i].pulled_on >= monday && asc[i].pulled_on <= sunday) views += Math.max(0, Number(asc[i].unique_visitors_7d || 0) - Number(asc[i - 1].unique_visitors_7d || 0));
    if (views) visiting.push({ key, name: asc[asc.length - 1].company_name, tier: q?.qual_tier || null, views });
  }
  visiting.sort((a, b) => rank(a.tier) - rank(b.tier) || b.views - a.views || String(a.name).localeCompare(String(b.name)));
  // The year row: a measure summed over the weeks whose row carries a target for it, up to this week.
  const stored = new Map(actuals.map(a => [`${day(a.week_start)}|${a.measure}`, Number(a.value)]));
  const sumOf = (targetKey, measure, live) => {
    const weeks = targets.filter(t => day(t.week_start) <= monday && t[targetKey] != null);
    if (!weeks.length) return { actual: null, target: null, weeks: 0 };
    return { weeks: weeks.length, target: weeks.reduce((s, t) => s + Number(t[targetKey]), 0), actual: weeks.reduce((s, t) => s + (day(t.week_start) === monday ? Number(live(measure)) || 0 : stored.get(`${day(t.week_start)}|${measure}`) || 0), 0) };
  };
  const quarters = targets.filter(t => /^Q[1-4] \d{4}$/.test(t.quarter || '')), running = quarters.find(t => day(t.week_start) >= monday)?.quarter || null;
  return { targets, actuals, visiting, visits: visits.length, settings, sumOf, row: targets.find(t => day(t.week_start) === monday) || null, yearEnd: quarters[quarters.length - 1] || null, quarterRow: quarters.filter(t => t.quarter === running).pop() || null };
}
const state = async () => JSON.stringify({
  settings: await one(h.svc.from('sales_settings').select('scorecard_g2_basis, scorecard_green_pct, scorecard_amber_pct').eq('business_id', B).maybeSingle()),
  targets: (await one(h.svc.from('sales_weekly_targets').select('week_start, decision_text, decision_at, updated_at').eq('business_id', B).order('week_start'))).map(r => Object.values(r).join('|')).join(';'),
  actuals: (await h.svc.from('sales_weekly_actuals').select('week_start', { count: 'exact', head: true }).eq('business_id', B)).count,
  events: (await h.svc.from('sales_weekly_events').select('id', { count: 'exact', head: true }).eq('business_id', B)).count,
  records: (await h.svc.from('sales_targets').select('id', { count: 'exact', head: true }).eq('business_id', B)).count,
});

// A browser-only stand-in for the Monday read, so the PNGs show every colour: the real body with invented targets.
function fixture(body) {
  const set = (g, actual, target, colour, extra = {}) => ({ ...g, actual, target, pct: target > 0 ? Math.round((actual / target) * 100) : null, colour, text: null, basis_unmatched: undefined, ...extra });
  const [g1, g2, g3, g4, g5, g6] = body.this_week.gauges;
  const week = [set(g1, 2, 2, 'green'), set(g2, g2.actual ?? 288120, 143220, 'none', { pct: null, basis_unmatched: true }), set(g3, 172, 300, 'amber'), set(g4, 6, 25, 'red', { to_date: 60, to_date_target: 78 }), set(g5, 0, 0, 'grey'), set(g6, 9400, 13731, 'amber')];
  const y = body.to_date.gauges;
  const sum = { basis: 'sum', weeks: 4, missing: 0, from: '2026-12-14' };
  const year = [set(y[0], 9400, 13731, 'amber', sum), set(y[1], 9, 10, 'green', sum), set(y[2], 60, 158, 'red'), set(y[3], 0, 0, 'grey'), set(y[4], 1250000, 143220, 'none', { pct: null, basis_unmatched: true, ...sum }), set(y[5], 1130, 1200, 'green', sum)];
  return { ...body, has_target: true, this_week: { ...body.this_week, target: { label: 'W1', quarter: 'Q1 2027', phase: null }, gauges: week }, to_date: { ...body.to_date, gauges: year } };
}

try {
  if (process.argv.includes('--words')) {
    // One load: the two word counts alone (the strip, and the "This week vs target" panel).
    const { ctx, page, seen } = await load(1440);
    console.log(`1440: ${seen.data} data requests · ${seen.heavy} heavy · strip ${(await stripWords(page)).length} words · panel ${(await stripWords(page, '[data-monday-panel]')).length} words · gauges line ${await page.locator('[data-monday-gauges]').count()}`);
    await ctx.close();
  } else if (BEFORE) {
    const kept = {};
    for (const width of [1440, 390]) {
      const { ctx, page, seen } = await load(width);
      const words = await stripWords(page);
      kept[width] = { data: seen.data, heavy: seen.heavy, words: words.length };
      console.log(`${width}: ${seen.data} data requests on load · ${seen.heavy} heavy (weekly-targets) · strip ${words.length} words`);
      await wholePage(page, `before-${width}.png`);
      await ctx.close();
    }
    fs.writeFileSync(KEPT, JSON.stringify({ at: new Date().toISOString(), head: process.env.HEAD_HASH || null, ...kept }, null, 2));
    ok('kept audits/dashboard-rev-v1-before.json', true);
  } else {
    const was = JSON.parse(fs.readFileSync(KEPT, 'utf8')), before = await state(), want = await expected();
    const tiers = Object.fromEntries(['A', 'B', 'C', 'NQ', null].map(t => [t || 'none', want.visiting.filter(v => v.tier === t).length]));
    console.log(`week ${monday} – ${sunday} (today ${today}) · target rows ${want.targets.length} · actual rows ${want.actuals.length} · web_visits rows ${num(want.visits)} · visiting companies ${want.visiting.length} (A ${tiers.A} · B ${tiers.B} · C ${tiers.C} · NQ ${tiers.NQ} · untiered ${tiers.none}) · this week's row: ${want.row?.label || 'none'} · basis ${want.settings?.scorecard_g2_basis ?? 'NULL'}`);

    for (const width of [1440, 390]) {
      const { ctx, page, body, seen } = await load(width);
      const top = body.top_visiting, year = body.to_date, s = body.settings;
      console.log(`${width}: ${seen.data} data requests on load (before ${was[width].data}) · ${seen.heavy} heavy (before ${was[width].heavy})`);
      ok(`${width}: ONE heavy read - the strip's two rows, the panel and the visiting companies share GET goals/weekly-targets/monday`, seen.heavy === 1, `${seen.heavy}`);
      ok(`${width}: no data request added by the page (before ${was[width].data})`, seen.data <= was[width].data, `${seen.data}`);
      const tall = await wholePage(page, `home-${width}.png`);
      ok(`${width}: whole-page PNG home-${width}.png (as it opens: 15 rows, Diagnostics collapsed)`, fs.existsSync(path.join(OUT, `home-${width}.png`)), `${width} x ${tall}`);
      if (width === 1440) await page.locator('[data-targets-strip]').screenshot({ path: path.join(OUT, 'strip-1440.png') });

      // ── the read against the database ─────────────────────────────────────────────────────────────────────────
      if (width === 1440) {
        const live = m => body.this_week.measures.find(x => x.measure === m)?.value ?? null, y = Object.fromEntries(year.gauges.map(g => [g.key, g]));
        const sums = { Y2: want.sumOf('first_meetings', 'first_meetings', live), Y5: want.sumOf('high_intent_lives', 'high_intent_lives', live), Y6: want.sumOf('emails_delivered', 'emails_delivered', live) };
        ok('the year row: First meetings, High-intent lives and Emails delivered = Σ of the stored actuals over the weeks that carry a target + this week, against Σ of the file\'s targets (recomputed from the rows)', Object.entries(sums).every(([k, e]) => y[k].actual === e.actual && y[k].target === e.target && (y[k].weeks || 0) === e.weeks), Object.entries(sums).map(([k, e]) => `${k} ${y[k].actual ?? '—'} of ${y[k].target ?? '—'} (${e.weeks} wk)`).join(' · '));
        const lives = want.sumOf('lives_to_date', 'lives_signed', live), g = k => body.this_week.gauges.find(x => x.key === k);
        ok('the year row: Covered lives = Σ covered lives signed, against the file\'s "Covered lives to date" for this week', y.Y1.actual === lives.actual && y.Y1.target === (want.row?.lives_to_date == null ? null : Number(want.row.lives_to_date)), `${y.Y1.actual ?? '—'} of ${y.Y1.target ?? '—'}`);
        ok('the year row: Fortune 500 and Strategic partners read the file\'s to-date columns for this week', y.Y3.target === (want.row?.fortune500_to_date == null ? null : Number(want.row.fortune500_to_date)) && y.Y4.target === (want.row?.strategic_partners_to_date == null ? null : Number(want.row.strategic_partners_to_date)) && y.Y4.actual === g('G5').actual && y.Y3.actual === (g('G4').to_date ?? null), `F500 ${y.Y3.actual ?? y.Y3.text} of ${y.Y3.target ?? '—'} · partners ${y.Y4.actual} of ${y.Y4.target ?? '—'}`);
        ok('the year\'s end and the quarter line are the file\'s rows', year.year_end?.lives_to_date === Number(want.yearEnd.lives_to_date) && year.year_end.quarter === want.yearEnd.quarter && year.quarter?.lives_to_date === Number(want.quarterRow.lives_to_date) && year.quarter.quarter === want.quarterRow.quarter, `${year.year_end?.quarter} ${num(year.year_end?.lives_to_date)} · ${year.quarter?.quarter} ${num(year.quarter?.lives_to_date)}`);
        ok('High-intent lives: grey while J-4 is open (basis NULL) on both rows - no colour, no share', want.settings.scorecard_g2_basis != null || [g('G2'), y.Y5].every(x => !(x.target > 0) || (x.basis_unmatched && x.colour === 'none' && x.pct == null)), `G2 ${g('G2').colour} · Y5 ${y.Y5.colour}`);
        ok('visiting companies: n and every row = the companies recomputed from the pull rows, tier A → B → C → NQ → untiered then page views', top && !top.error && top.n === want.visiting.length && top.rows.length === top.n && JSON.stringify(top.rows.map(r => `${r.company_key}|${r.tier}|${r.page_views}`)) === JSON.stringify(want.visiting.map(v => `${v.key}|${v.tier}|${v.views}`)), `route ${top?.n} rows ${top?.rows?.length} vs DB ${want.visiting.length}${top?.error ? ` · ${top.error}` : ''}`);
        ok('n = the High-intent lives gauge\'s own visiting-company count', g('G2').from !== 'live' || g('G2').detail.visiting_companies === top.n, `gauge ${g('G2').detail?.visiting_companies}`);
        ok('no address or phone in the read', !/@|\+?\d{3}[-. ]\d{3}[-. ]\d{4}/.test(JSON.stringify(top) + JSON.stringify(year)));
      }

      // ── the dials ─────────────────────────────────────────────────────────────────────────────────────────────
      const strip = await page.evaluate(() => {
        const sec = document.querySelector('[data-targets-strip]');
        const dial = d => ({ key: d.getAttribute('data-gauge'), state: d.getAttribute('data-dial'), n: d.querySelector('[data-gauge-actual]').textContent, of: d.querySelector('[data-gauge-target]').textContent, fill: d.querySelector('[data-dial-ring]').getAttribute('data-fill'), tick: d.querySelector('[data-dial-ring]').getAttribute('data-tick'), label: d.querySelector('.dl-l span').textContent, text: d.textContent, svg: !!d.querySelector('svg path'), mono: d.querySelectorAll('.tg-s, .tg-d').length, left: Math.round(d.getBoundingClientRect().left), top: Math.round(d.getBoundingClientRect().top) });
        return { title: sec.querySelector('h2').textContent, scope: sec.querySelector('[data-targets-scope]')?.textContent, boxes: sec.querySelectorAll('[data-targets-box]').length, filled: sec.querySelectorAll('[data-k2="card"], .k2-card').length,
          week: [...sec.querySelectorAll('[data-dials="week"] [data-gauge]')].map(dial), year: [...sec.querySelectorAll('[data-dials="year"] [data-gauge]')].map(dial), sub: sec.querySelector('.tg-sub')?.textContent, quarter: sec.querySelector('[data-targets-quarter]')?.textContent, text: sec.textContent };
      });
      const weekWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      ok(`${width}: the header reads "2027 targets · week of ${weekWord(monday)} · to date" and nothing more`, strip.title === '2027 targets' && strip.scope === `week of ${weekWord(monday)} · to date`, `${strip.title} · ${strip.scope}`);
      ok(`${width}: one outlined box, two rows of six dials (week G1-G6, "2027 to date" Y1-Y6), no filled card`, strip.boxes === 1 && strip.filled === 0 && strip.week.map(d => d.key).join() === 'G1,G2,G3,G4,G5,G6' && strip.year.map(d => d.key).join() === 'Y1,Y2,Y3,Y4,Y5,Y6' && strip.sub === '2027 to date');
      const faceOk = (d, g) => d.svg && d.mono === 0 && d.n === (g.actual == null ? '—' : num(g.actual)) && (g.actual == null && g.text && g.text !== 'no target set' ? d.of === g.text : g.basis_unmatched ? d.of === `of ${num(g.target)} · basis differs` : g.target == null ? (g.cap > 0 ? d.of === `of ${num(g.cap)} capacity` && d.state === 'capacity' && d.tick === 'none' : d.of === 'no target' && d.fill === '0') : d.of.startsWith(`of ${num(g.target)} · `) && d.tick === String(Math.min(100, s.green_pct)) && Number(d.fill) === (g.colour === 'grey' ? 0 : Math.round(Math.max(0, Math.min(100, (g.actual / g.target) * 100)))));
      ok(`${width}: every weekly face = the read: the number, "of n" + the colour word (or "no target" / capacity / "No list yet"), the fill clamped, the tick at ${s.green_pct} %`, strip.week.every((d, i) => faceOk(d, body.this_week.gauges[i])), strip.week.map(d => `${d.key} ${d.n} ${d.of}`).join(' | '));
      ok(`${width}: every "2027 to date" face = the read`, strip.year.every((d, i) => faceOk(d, year.gauges[i])), strip.year.map(d => `${d.key} ${d.n} ${d.of}`).join(' | '));
      ok(`${width}: no "Also this week", no legend sentence, no mono lines on a face`, !/Also this week|Green from|calendar held|bounced|unknown headcount|Last week|last week/.test(strip.text));
      if (year.quarter) ok(`${width}: the quarter line is the file's`, strip.quarter === `${year.quarter.quarter.split(' ')[0]} ends ${weekWord(year.quarter.ends)} · ${year.quarter.lives_to_date >= 1e6 ? `${(year.quarter.lives_to_date / 1e6).toFixed(1)}M` : `${Math.round(year.quarter.lives_to_date / 1e3)}K`} covered lives`, strip.quarter);
      const perRow = new Set(strip.week.filter(d => d.top === strip.week[0].top).map(d => d.left)).size;
      ok(`${width}: ${width < 700 ? 'two dials a row' : 'the dials sit in rows of six or three'}`, width < 700 ? perRow === 2 : [3, 6].includes(perRow), `${perRow} a row`);

      // ── the info marks: Popover, keyboard, phone ──────────────────────────────────────────────────────────────
      const g3 = page.locator('[data-gauge="G3"] [data-dial-info]');
      await g3.focus(); await page.keyboard.press('Enter');
      await page.waitForSelector('[data-dial-facts]', { timeout: 5000 });
      const pop = await page.evaluate(() => { const p = document.querySelector('[data-dial-facts]'); return { shape: p.getAttribute('data-popover-shape'), lines: [...p.querySelectorAll('li')].map(l => l.textContent), role: p.getAttribute('role') }; });
      ok(`${width}: Enter on a dial's info mark opens the built Popover (${width < 900 ? 'a sheet on the phone' : 'anchored'}) with the former lines: the figure, the base, last week, Replies, Accounts emailed, LinkedIn, the definition`, pop.shape === (width < 900 ? 'sheet' : 'anchored') && pop.role === 'dialog' && pop.lines[0].startsWith('Emails delivered this week: ') && ['Last week: ', 'Replies ', 'Accounts emailed ', 'LinkedIn tasks '].every(w => pop.lines.some(l => l.startsWith(w))) && /bounced/.test(pop.lines.join(' ')), pop.lines.join(' ¦ '));
      if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
      const axeOpen = await page.evaluate(async () => (await window.axe.run({ include: [['[data-dial-facts]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`));
      ok(`${width}: the open Popover: axe 0`, axeOpen.length === 0, axeOpen.join(' | '));
      if (width === 1440) await page.locator('[data-dial-facts]').screenshot({ path: path.join(OUT, 'dial-info-1440.png') });
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-dial-facts]', { state: 'detached', timeout: 5000 });
      ok(`${width}: Esc closes it and hands focus back to the mark`, await g3.evaluate(el => el === document.activeElement));
      await page.getByRole('button', { name: 'About the 2027 targets' }).click();
      const legend = await page.locator('[data-dial-facts] li').allTextContents();
      ok(`${width}: the legend lives behind the header's info mark`, legend[1] === `Green from ${s.green_pct} % of the target · amber from ${s.amber_pct} % · red under it. The tick on each ring is the green line.` && legend.some(l => l.startsWith('Last week is the closed week of')), legend.join(' ¦ '));
      await page.keyboard.press('Escape');

      // ── the order, the panel ──────────────────────────────────────────────────────────────────────────────────
      const order = await page.evaluate(() => {
        const marks = ['[data-targets-strip]', '[data-monday-panel]', '[data-top-visiting]', '[data-insights]', '[data-diagnostics]', '[data-explorer]', '[data-home-cards]'].map(sel => [sel, document.querySelector(`[data-home] ${sel}`)]);
        return { missing: marks.filter(m => !m[1]).map(m => m[0]), inOrder: marks.every((m, i) => i === 0 || !m[1] || !marks[i - 1][1] || !!(marks[i - 1][1].compareDocumentPosition(m[1]) & Node.DOCUMENT_POSITION_FOLLOWING)) };
      });
      ok(`${width}: D7 order - 2027 targets · This week vs target · Visiting companies · Insights · Diagnostics · Explorer · the lists`, order.inOrder && order.missing.length === 0, order.missing.join(' '));
      const panel = await page.evaluate(() => { const p = document.querySelector('[data-monday-panel]'), d = p.querySelector('[data-monday-decision]'); return { cells: [...p.querySelectorAll('.mp-grid > *')].map(c => c.querySelector('h3')?.textContent), decision: d.getAttribute('data-monday-decision'), text: d.textContent, buttons: [...d.querySelectorAll('button')].map(b => b.textContent), inGrid: !!d.closest('.mp-grid'), noTarget: (document.querySelector('[data-home]').textContent.match(/No target is set/g) || []).length }; });
      ok(`${width}: the panel keeps Meetings by engine and The bottleneck; the decision sits at its foot`, panel.cells.join(' | ') === 'Meetings by engine | The bottleneck' && !panel.inGrid, panel.cells.join(' | '));
      ok(`${width}: "One decision" is one button until typed (then the line + Edit)`, body.decision.text ? panel.decision === 'typed' && panel.text.includes(body.decision.text) && panel.buttons.join() === 'Edit' : panel.text === 'Type the decision' && panel.buttons.length === 1, panel.text.slice(0, 80));
      ok(`${width}: "No target is set…" is printed at most once on the page`, panel.noTarget <= 1 && (body.has_target || panel.noTarget === 1), `${panel.noTarget}`);
      if (width === 1440 && body.can_decide && body.decision.has_row) {
        await page.locator('[data-monday-decision] button').click();
        ok('the button opens the one-line form (Cancel: nothing is saved)', await page.getByLabel(/The one decision for the week of/).count() === 1 && await page.getByRole('button', { name: 'Save' }).isDisabled());
        await page.getByRole('button', { name: 'Cancel' }).click();
      }

      // ── the visiting companies ────────────────────────────────────────────────────────────────────────────────
      const tv = () => page.evaluate(() => { const sec = document.querySelector('[data-top-visiting]'); return { title: sec.querySelector('h2').textContent, scope: sec.querySelector('.k2-mono').textContent, rows: [...sec.querySelectorAll('[data-tv-row]')].map(r => r.getAttribute('data-tv-row')), all: sec.querySelector('[data-tv-all]')?.textContent || null, foot: sec.querySelectorAll('[data-tv-foot]').length, note: sec.querySelectorAll('[data-visitor-footnote]').length, scroll: [...sec.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY)).length, pager: sec.querySelectorAll('[aria-label*="page" i], nav').length }; });
      const first = await tv();
      ok(`${width}: "Visiting companies this week · ${num(top.n)}", scope "ignores Period" with the Map link`, first.title === `Visiting companies this week · ${num(top.n)}` && first.scope === (top.n ? `ignores Period · All ${num(top.n)} on the Map ▸` : 'ignores Period'), `${first.title} · ${first.scope}`);
      ok(`${width}: the first 15 rows, in the read's order, and "Show all ${num(top.n)}"`, first.rows.length === Math.min(15, top.n) && JSON.stringify(first.rows) === JSON.stringify(top.rows.slice(0, 15).map(r => r.company_key)) && (top.n > 15 ? first.all === `Show all ${num(top.n)}` : first.all === null), `${first.rows.length} rows · ${first.all}`);
      if (top.n > 15) {
        let reads = 0; const count = r => { if (isData(new URL(r.url()))) reads++; }; page.on('request', count);
        await page.locator('[data-tv-all]').click();
        await page.waitForTimeout(400);
        const all = await tv(); page.off('request', count);
        ok(`${width}: one click shows all ${num(top.n)} - no paging, no scroll box, nothing read again; the foot line and the footnote stay once`, all.rows.length === top.n && all.all === null && all.scroll === 0 && all.pager === 0 && reads === 0 && all.foot === 1 && all.note <= 1, `${all.rows.length} rows · ${reads} requests`);
      }
      const tiersSeen = await page.evaluate(() => [...document.querySelectorAll('[data-tv-row] [data-tier]')].map(t => t.getAttribute('data-tier')));
      ok(`${width}: tier A → B → C → NQ on the screen`, tiersSeen.every((t, i) => i === 0 || ({ A: 0, B: 1, C: 2, NQ: 3 }[t] ?? 4) >= ({ A: 0, B: 1, C: 2, NQ: 3 }[tiersSeen[i - 1]] ?? 4)), [...new Set(tiersSeen)].join(' → '));

      // ── Diagnostics ───────────────────────────────────────────────────────────────────────────────────────────
      const key = `prospector_home_diagnostics_${h.owner.userId}`;
      const diag = () => page.evaluate(k => { const sec = document.querySelector('[data-diagnostics]'), b = sec.querySelector('button'); return { state: sec.getAttribute('data-diagnostics'), text: b.textContent, expanded: b.getAttribute('aria-expanded'), tiles: [...sec.querySelectorAll('[data-pulse-tile]')].map(t => t.getAttribute('data-pulse-tile')), kept: localStorage.getItem(k) }; }, key);
      const shut = await diag();
      ok(`${width}: Diagnostics is collapsed by default - "Diagnostics · 8 reads ▸", no tile drawn`, shut.state === 'closed' && shut.text === 'Diagnostics · 8 reads ▸' && shut.expanded === 'false' && shut.tiles.length === 0 && shut.kept === null, shut.text);
      await page.locator('[data-diagnostics] button').click();
      const open = await diag();
      ok(`${width}: one click opens the eight tiles as they were, and the member's choice is kept (localStorage, per member)`, open.state === 'open' && open.tiles.join() === 'sent,delivered_rate,human_open_rate,reply_rate,meetings,visitors,first_touched,email_site' && open.kept === '1', open.tiles.join());

      // ── the words, axe, N2, PNGs ──────────────────────────────────────────────────────────────────────────────
      const words = await stripWords(page);
      console.log(`${width}: strip words ${was[width].words} -> ${words.length}`);
      ok(`${width}: the strip's visible word count falls (before ${was[width].words})`, words.length < was[width].words, `${words.length}`);
      const a = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-home]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
      ok(`${width}: axe 0 on Home › Overview, all rows shown and Diagnostics open (colour-contrast included)`, a.v.length === 0, a.v.join(' | '));
      ok(`${width}: N2 0 px`, a.n2 <= 0, `${a.n2} px`);
      await wholePage(page, `home-open-${width}.png`);
      await page.locator('[data-diagnostics] button').click();
      ok(`${width}: closed again, the key is gone`, (await diag()).kept === null);
      await ctx.close();
    }

    // ── the fixture: every colour, for the PNGs only ────────────────────────────────────────────────────────────
    for (const width of [1440, 390]) {
      const { ctx, page } = await load(width, { fixture });
      const states = await page.evaluate(() => [...document.querySelectorAll('[data-targets-strip] [data-gauge]')].map(d => d.getAttribute('data-dial')));
      await page.addScriptTag({ content: AXE });
      const a = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-targets-strip]'], ['[data-monday-panel]']] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
      ok(`${width} FIXTURE (browser-only, invented targets): green, amber, red, grey and the basis state drawn; axe 0 on the colours; N2 0 px`, ['green', 'amber', 'red', 'grey', 'basis'].every(st => states.includes(st)) && a.v.length === 0 && a.n2 <= 0, `${states.join()} ${a.v.join(' | ')}`);
      if (width === 1440) await page.locator('[data-targets-strip]').screenshot({ path: path.join(OUT, 'fixture-strip-1440.png') });
      await wholePage(page, `fixture-home-${width}.png`);
      await ctx.close();
    }

    const after = await state();
    restored = after === before;
    ok('nothing written: the settings row, every target row (decision and updated_at), the actuals, events and targets counts are as before', restored);
  }
  const writes = h.blocked.filter(b => !/fonts\./.test(b));
  ok('no write was tried from the browser', writes.length === 0, [...new Set(writes)].slice(0, 4).join(', '));
  console.log(`${checks.filter(Boolean).length}/${checks.length} · ${total} data requests (declared ${DECLARED}) · ${Math.round((Date.now() - T0) / 1000)} s · restored: ${restored && writes.length === 0 ? 'yes (0 writes)' : 'NO'}`);
} catch (e) {
  ok('the run finished', false, e.message.split('\n')[0]);
} finally { await h.close(); }
process.exit(checks.every(Boolean) ? 0 : 1);
