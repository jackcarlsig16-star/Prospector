// funnel-in-out-v1 - live on localhost as Jack over the real HomeLover data. READ-ONLY: 0 rows written (the browser
// refuses every non-GET anyway). 0 Claude, 0 Apollo, 0 sends.
//   --before [--out=<file>]   run from a checkout of the commit before this one: Home › Funnel's data requests on load
//                             at 1440, kept in audits/funnel-in-out-v1-before.json
//   (plain)                   the figure → source-read table (every box, rate, stage and list figure of the route
//                             recomputed here from the rows), the page's own text against the route, This week,
//                             2027 pace and Who, the gaps, the closed accounts block, axe, N2, whole-page PNGs at 1440
//                             and 390, the two boards beside them.
// DECLARED: --before 1 page load, about 15 data requests. Plain: 2 page loads (1440 + 390) of about 15 data requests,
// 5 funnel-in-out reads from clicks, 1 account-funnel read = about 40. Direct DB reads: ONE loadWeekInputs read set
// (about 55 SELECTs, paged), sales_weekly_targets (every row, about 63), 2 head counts, sales_opportunities (5
// columns, paged), 1 strategic-partner read. est. 120 s; cap 230 s; warn at 3x, stop at 10x.
// PNGs: .screenshots/funnel-in-out-v1/.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const BEFORE = process.argv.includes('--before'), DECLARED = BEFORE ? 15 : 40;
const h = await readOnlyBrowser({ port: 3993, capMs: 230000 });
const B = h.workspace.id, T0 = Date.now();
const MAIN = (process.argv.find(a => a.startsWith('--out=')) || '').slice(6);
const OUT = path.join(h.ROOT, '.screenshots', 'funnel-in-out-v1'), KEPT = MAIN || path.join(h.ROOT, 'audits', 'funnel-in-out-v1-before.json');
const checks = [], table = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const pages = async build => { const out = []; for (let from = 0; ; from += 1000) { const { data, error } = await build().range(from, from + 999); if (error) throw new Error(error.message); out.push(...data); if (data.length < 1000) return out; } };
const day = v => String(v || '').slice(0, 10);
let total = 0;

async function load(width) {
  const ctx = await h.context(width, width < 900 ? { height: 844 } : { height: 900 });
  const seen = { data: 0, paths: [], loading: true };
  ctx.on('request', req => { const u = new URL(req.url()); if (!isData(u)) return; total++; if (seen.loading) { seen.data++; seen.paths.push(u.pathname.replace(/^.*\/goals\//, 'goals/').replace(/[0-9a-f-]{36}/g, ':id')); } if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`); if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests'); });
  const page = await ctx.newPage();
  const wait = BEFORE ? page.waitForResponse(r => /\/goals\/account-funnel\?/.test(r.url()), { timeout: 120000 }) : page.waitForResponse(r => /\/goals\/funnel-in-out\?/.test(r.url()), { timeout: 120000 });
  const [res] = await Promise.all([wait, page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=funnel`)]);
  const body = await res.json();
  await page.waitForSelector(BEFORE ? '[data-funnel-view] [data-funnel-headline]' : '[data-funnel-in-out]', { timeout: 90000 });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(800);
  seen.loading = false;
  return { ctx, page, body, seen };
}
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
}

try {
  if (BEFORE) {
    const { ctx, seen } = await load(1440);
    fs.writeFileSync(KEPT, JSON.stringify({ at: new Date().toISOString(), width: 1440, data_requests_on_load: seen.data, paths: seen.paths }, null, 1));
    console.log(`before: ${seen.data} data requests on load at 1440 -> ${KEPT}`);
    await ctx.close();
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
    const T = await import(path.join(h.ROOT, 'src/components/salesAnalytics/goals/funnel/funnelInOutText.js'));
    const { loadWeekInputs, weekMeasures } = await import(path.join(h.ROOT, 'api/sales/weeklyTargets.js'));
    const { notCountedReason } = await import(path.join(h.ROOT, 'src/utils/visitorMetrics.js'));

    // ── the page, 1440 ──────────────────────────────────────────────────────────────────────────────────────────
    const { ctx, page, body: d, seen } = await load(1440);
    const w = d.window, inW = x => !!x && x >= w.from && x <= w.to;

    // ── the source reads, recomputed here from the rows ─────────────────────────────────────────────────────────
    const [inputs, targets, emailCount, opps, partners] = await Promise.all([
      loadWeekInputs(h.svc, B),
      pages(() => h.svc.from('sales_weekly_targets').select('*').eq('business_id', B).order('week_start')),
      h.svc.from('sales_email_delivered').select('apollo_message_id', { count: 'exact', head: true }).eq('business_id', B).gte('delivered_day', w.from).lte('delivered_day', w.to).then(r => r.count),
      pages(() => h.svc.from('sales_opportunities').select('id, stage, client_status, archived_at, employees').eq('business_id', B).order('id')),
      pages(() => h.svc.from('sales_goals').select('id, pipeline_status, strategic, strategic_lives').eq('business_id', B).eq('goal_type', 'partnership').eq('strategic', true).order('id')),
    ]);
    const qual = new Map(inputs.qualItems.map(i => [i.key, i]));
    const byKey = new Map();
    for (const v of inputs.rows.visits) { if (!byKey.has(v.company_key)) byKey.set(v.company_key, []); byKey.get(v.company_key).push(v); }
    const counted = [];
    for (const [key, list] of byKey) {
      const q = qual.get(key);
      if (notCountedReason(q?.reason || null, { company_key: key, domain: list.find(r => r.domain)?.domain || null }, inputs.visitorSettings)) continue;
      const asc = [...list].sort((a, b) => String(a.pulled_on).localeCompare(String(b.pulled_on)) || String(a.seen_to || '').localeCompare(String(b.seen_to || '')));
      let views = asc.length && inW(asc[0].pulled_on) ? Number(asc[0].unique_visitors_7d) || Number(asc[0].visits_7d) || 0 : 0;
      for (let i = 1; i < asc.length; i++) if (inW(asc[i].pulled_on)) views += Math.max(0, Number(asc[i].unique_visitors_7d || 0) - Number(asc[i - 1].unique_visitors_7d || 0));
      const first = list.map(r => day(r.first_visit)).filter(Boolean).sort()[0] || list.map(r => day(r.pulled_on)).filter(Boolean).sort()[0] || null;
      counted.push({ key, tier: q?.tier || null, employees: Number(q?.employees) || 0, views, first });
    }
    const visiting = counted.filter(c => c.views > 0);
    const lives = list => list.reduce((s, c) => s + c.employees, 0);
    const abc = visiting.filter(c => ['A', 'B', 'C'].includes(c.tier)), ab = visiting.filter(c => c.tier === 'A' || c.tier === 'B');
    const col = (a, b) => { const rows = targets.filter(t => Number(t[b]) > 0); const den = rows.reduce((s, t) => s + Number(t[b]), 0); return den ? rows.reduce((s, t) => s + (Number(t[a]) || 0), 0) / den : null; };
    const closedWeeks = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${w.from}T00:00:00Z`) + i * 7 * 864e5).toISOString().slice(0, 10));
    const metByWeek = closedWeeks.map(ws => weekMeasures(inputs, ws).first_meetings.value);
    const signed = opps.filter(o => ['signed', 'launched'].includes(o.client_status) && !o.archived_at);
    const livePartners = partners.filter(p => p.pipeline_status === 'live');
    const open = opps.filter(o => !o.archived_at && ['proposal_pilot', 'verbal', 'contract'].includes(o.stage) && !['signed', 'launched'].includes(o.client_status));
    const q1 = [...targets].reverse().find(t => /^Q1 /.test(t.quarter || '') && t.lives_to_date != null), yearEnd = [...targets].reverse().find(t => t.lives_to_date != null);
    const fresh = counted.filter(c => c.first >= d.week_start && c.first <= d.today);
    const near = (a, b) => (a == null || b == null ? a == null && b == null : Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
    const x = d.boxes, row = (figure, printed, fn, rows, pass) => { table.push([figure, printed, fn, rows, pass ? 'equal' : 'DIFFERS']); return pass; };
    const stage = k => d.lives.rows.find(r => r.key === k), out = k => d.outputs.find(r => r.key === k);
    const all = [
      row('Emails delivered', T.num(x.emails.n), 'sales_email_delivered count, delivered_day in the window', `${emailCount} rows`, x.emails.n === emailCount),
      row('Visiting companies', T.num(x.visiting.n), 'web_visits by company: page views added on a pull in the window (a first pull adds its total); partner track, non-US, exclusions out', `${inputs.rows.visits.length} visit rows · ${byKey.size} companies · ${counted.length} counted`, x.visiting.n === visiting.length),
      row('Qualified', `${T.num(x.visiting.qualified.companies)} · ${T.lives(x.visiting.qualified.lives)} lives`, 'loadQualItems tiers A, B, C of the visiting companies; lives = stored headcount', `${inputs.qualItems.length} tier rows`, x.visiting.qualified.companies === abc.length && x.visiting.qualified.lives === lives(abc)),
      row('High intent', `${T.num(x.visiting.high_intent.companies)} · ${T.lives(x.visiting.high_intent.lives)} lives`, 'loadQualItems tiers A, B', `${ab.length} companies`, x.visiting.high_intent.companies === ab.length && x.visiting.high_intent.lives === lives(ab)),
      row('New a week', T.perWeek(x.visiting.fresh.a_week), 'web_visits.first_visit (else first pull) in the window ÷ weeks', `${counted.filter(c => inW(c.first)).length} companies ÷ ${w.weeks}`, x.visiting.fresh.companies === counted.filter(c => inW(c.first)).length),
      row('Where the two meet', x.meet.buckets.map(k => k.companies).join(' + '), 'accountFunnel company (touches.js fold) of each visiting company × its first visit', `${inputs.companies.length} approached companies`, x.meet.buckets.reduce((n, k) => n + k.companies, 0) === visiting.length),
      row('First meetings', T.num(x.meetings.n), 'weeklyTargets.firstMeetings over the window = Σ the gauge G1’s read for each closed week', `weeks ${metByWeek.join(' + ')}`, x.meetings.n === metByWeek.reduce((a, b) => a + b, 0)),
      row('Deals', T.num(x.deals.n), 'sales_opportunities: stage Proposal/Pilot, Verbal or Contract, not archived, not signed', `${opps.length} employer rows`, x.deals.n === open.length && x.deals.lives === open.reduce((s, o) => s + (Number(o.employees) || 0), 0)),
      row('Customers', `${T.num(x.customers.n)} · ${T.lives(x.customers.covered_lives)} covered lives`, 'weeklyTargets.toDateReads (G6): signed clients × employees + strategic partners at Live × typed lives', `${signed.length} signed clients · ${livePartners.length} of ${partners.length} strategic partners at Live`, x.customers.n === signed.length + livePartners.length && x.customers.covered_lives === signed.reduce((s, o) => s + (Number(o.employees) || 0), 0) + livePartners.reduce((s, p) => s + (Number(p.strategic_lives) || 0), 0)),
      row('Q1 target', x.customers.q1 ? T.lives(x.customers.q1.value) : '—', 'sales_weekly_targets: Covered lives to date on the Q1-end row', q1 ? `${q1.label} · week of ${day(q1.week_start)}` : 'no Q1 row', (x.customers.q1?.value ?? null) === (q1 ? Number(q1.lives_to_date) : null)),
      row('Year-end target', x.customers.year ? T.lives(x.customers.year.value) : '—', 'sales_weekly_targets: Covered lives to date on the last row', yearEnd ? `${yearEnd.label}` : 'none', (x.customers.year?.value ?? null) === (yearEnd ? Number(yearEnd.lives_to_date) : null)),
      row('Rate: visiting companies qualify', T.pct(d.rates[0].parts[0].rate), 'measured: qualified ÷ visiting companies', `${abc.length} of ${visiting.length}`, near(d.rates[0].parts[0].rate, abc.length / visiting.length)),
      row('Rate: qualified lives high intent', T.pct(d.rates[0].parts[1].rate), 'measured: high-intent ÷ qualified lives', `${lives(ab)} of ${lives(abc)}`, near(d.rates[0].parts[1].rate, lives(ab) / lives(abc))),
      row('Rate: high-intent lives meet', T.pct(d.rates[1].rate), 'model: Σ “Lives in first meetings” ÷ Σ “High-intent lives” of the targets file', `${targets.filter(t => Number(t.high_intent_lives) > 0).length} of ${targets.length} weeks`, near(d.rates[1].rate, col('lives_in_first_meetings', 'high_intent_lives')) && d.rates[1].tag === d.tags.model),
      row('Rate: lives in first meetings sign', T.pct(d.rates[2].rate), 'model: Σ “Covered lives signed: direct” ÷ Σ “Lives in first meetings”', `${targets.filter(t => Number(t.lives_in_first_meetings) > 0).length} weeks`, near(d.rates[2].rate, col('lives_signed_direct', 'lives_in_first_meetings'))),
      row('Rate: signed lives register', T.pct(d.rates[3].rate), 'model: Σ “Registered users” ÷ Σ “Covered lives signed: total”', `${targets.filter(t => Number(t.lives_signed_total) > 0).length} weeks`, near(d.rates[3].rate, col('registered_users', 'lives_signed_total'))),
      row('Lives: Qualified employer audience', `${T.lives(stage('qualified').lives)} · ${T.cos(stage('qualified').companies)}`, 'as Qualified above', `${abc.length} companies`, stage('qualified').lives === lives(abc)),
      row('Lives: High-intent audience', `${T.lives(stage('high_intent').lives)} · ${T.cos(stage('high_intent').companies)}`, 'as High intent above', `${ab.length} companies`, stage('high_intent').lives === lives(ab)),
      row('Lives: In first meetings (model)', T.lives(stage('first_meetings').lives), 'high-intent lives × the file’s meet ratio', 'model', near(stage('first_meetings').lives, lives(ab) * col('lives_in_first_meetings', 'high_intent_lives'))),
      row('Lives: Expected to sign (model)', T.lives(stage('sign').lives), '… × the file’s sign ratio', 'model', near(stage('sign').lives, lives(ab) * col('lives_in_first_meetings', 'high_intent_lives') * col('lives_signed_direct', 'lives_in_first_meetings'))),
      row('Lives: Registered users (model)', T.lives(stage('registered').lives), '… × the file’s register ratio', 'model', near(stage('registered').lives, lives(ab) * col('lives_in_first_meetings', 'high_intent_lives') * col('lives_signed_direct', 'lives_in_first_meetings') * col('registered_users', 'lives_signed_total'))),
      row('Concentration', `${T.pct(d.cautions.concentration.share)} · ${d.cautions.concentration.largest?.name} ${T.pct(d.cautions.concentration.largest?.share)}`, 'high-intent lives at companies with 100K+ staff ÷ high-intent lives; the largest named', `${ab.filter(c => c.employees >= 100000).length} companies`, near(d.cautions.concentration.share, lives(ab.filter(c => c.employees >= 100000)) / lives(ab)) && near(d.cautions.concentration.largest?.lives, Math.max(...ab.map(c => c.employees)))),
      row('New qualified lives this week', T.lives(out('new_qualified_lives').value), 'first visit in this week, tiers A, B, C', `${fresh.filter(c => ['A', 'B', 'C'].includes(c.tier)).length} companies`, out('new_qualified_lives').value === lives(fresh.filter(c => ['A', 'B', 'C'].includes(c.tier)))),
      row('New high-intent lives this week', T.lives(out('new_high_intent_lives').value), 'first visit in this week, tiers A, B', `${fresh.filter(c => c.tier === 'A' || c.tier === 'B').length} companies`, out('new_high_intent_lives').value === lives(fresh.filter(c => c.tier === 'A' || c.tier === 'B'))),
      ...['emails_delivered', 'new_employers_reached', 'first_meetings', 'replies', 'lives_signed'].map(m => { const mine = [...d.inputs, ...d.outputs].find(r => r.key === m), theirs = weekMeasures(inputs, d.week_start)[m]?.value ?? null; return row(`This week: ${mine.label}`, T.shown(mine.value, T.num), `weeklyTargets.weekMeasures.${m} (the strip’s read)`, `week of ${d.week_start}`, mine.value === theirs); }),
    ];
    ok(`every figure equals its source read (${all.filter(Boolean).length} of ${all.length})`, all.every(Boolean), table.filter(r => r[4] !== 'equal').map(r => r[0]).join(', '));

    // ── the page's own text against the route ───────────────────────────────────────────────────────────────────
    const bigs = await page.$$eval('[data-fio-box] [data-fio-big]', els => els.map(e => e.textContent));
    ok('1440: the five boxes print the route’s counts', JSON.stringify(bigs) === JSON.stringify([x.emails.n, x.visiting.n, x.meetings.n, x.deals.n, x.customers.n].map(T.num)), bigs.join(' · '));
    ok('1440: the boxes sit in one row, the two inputs in one box', await page.$$eval('[data-fio-layout="row"] > .fio-box', els => els.length) === 4 && await page.$$eval('[role="group"][aria-label="Inputs"] [data-fio-box]', els => els.length) === 2);
    const tags = await page.$$eval('[data-fio-rates] [data-tag]', els => els.map(e => e.dataset.tag));
    ok('1440: one measured tag, three model tags naming the plan file', JSON.stringify(tags) === JSON.stringify([d.tags.measured, d.tags.model, d.tags.model, d.tags.model]), tags.join(' | '));
    const stages = await page.$$eval('[data-fio-lives="table"] tbody tr', els => els.map(e => e.dataset.fioStage || 'rule'));
    ok('1440: five lives stages, the amber rule between the second and the third', stages.join() === 'qualified,high_intent,rule,first_meetings,sign,registered');
    const rule = await page.$eval('[data-fio-rule]', e => getComputedStyle(e).color), deal = await page.$eval('[data-fio-box="deals"] [data-fio-big]', e => getComputedStyle(e).color);
    ok('amber is the rule and a deals count of 0 only', rule === 'rgb(242, 181, 68)' && (deal === 'rgb(242, 181, 68)') === (x.deals.n === 0), `rule ${rule} · deals ${deal}`);
    const words = await page.$eval('[data-funnel-view]', e => e.innerText);
    ok('no "Inconsistent visits", no distinct-visitor word, four gap lists', !/Inconsistent visits|distinct.visitor/i.test(words) && await page.$$eval('[data-gap-kind]', els => els.length) === 4);
    ok('the gaps come from the same read', (await page.$eval('[data-funnel-gaps-count]', e => e.textContent)).startsWith(`${d.gaps.total.toLocaleString('en-US')} gap`));
    ok('on load: one funnel-in-out read, no account-funnel read', seen.paths.filter(p => /funnel-in-out/.test(p)).length === 1 && !seen.paths.some(p => /account-funnel/.test(p)), `${seen.data} data requests`);

    await page.addScriptTag({ content: AXE });
    const a1 = await page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-funnel-view]']] }, { resultTypes: ['violations'] })).violations.map(v => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
    ok('1440: axe 0 on Home › Funnel (colour-contrast included)', a1.v.length === 0, a1.v.join(' | '));
    ok('1440: N2 0 px', a1.n2 <= 0, `${a1.n2} px`);
    await wholePage(page, 'funnel-1440.png');

    // ── the controls ────────────────────────────────────────────────────────────────────────────────────────────
    page.setDefaultTimeout(20000);
    const pick = async (group, name, test) => { console.log(`[${Math.round((Date.now() - T0) / 1000)}s] pick ${group} › ${name}`); const [res] = await Promise.all([page.waitForResponse(r => /\/goals\/funnel-in-out\?/.test(r.url()) && test(new URL(r.url()).searchParams), { timeout: 60000 }), page.locator(`[role="group"][aria-label="${group}"] button`, { hasText: name }).first().click()]); await page.waitForTimeout(400); return res.json(); };
    const wk = await pick('Window', 'This week', q => q.get('window') === 'week');
    const weekEmails = await h.svc.from('sales_email_delivered').select('apollo_message_id', { count: 'exact', head: true }).eq('business_id', B).gte('delivered_day', wk.window.from).lte('delivered_day', wk.window.to).then(r => r.count);
    ok('This week: the window is this week to date and the boxes follow it', wk.window.from === d.week_start && wk.boxes.emails.n === weekEmails && (await page.$eval('[data-fio-box="emails"] [data-fio-big]', e => e.textContent)) === T.num(weekEmails), `${weekEmails} emails · ${wk.boxes.visiting.n} visiting`);
    table.push(['This week: Emails delivered (box)', T.num(wk.boxes.emails.n), 'sales_email_delivered count, this week to date', `${weekEmails} rows`, wk.boxes.emails.n === weekEmails ? 'equal' : 'DIFFERS']);
    await wholePage(page, 'funnel-week-1440.png');
    const pc = await pick('Window', '2027 pace', q => q.get('window') === 'pace');
    const cur = targets.find(t => day(t.week_start) === d.week_start) || null;
    ok('2027 pace: the column is the file’s row for this week', pc.lives.scale === 'pace' && pc.lives.rows[0].pace === (cur?.qualified_lives_visiting == null ? null : Number(cur.qualified_lives_visiting)) && (await page.$eval('[data-fio-lives="table"] thead th:nth-child(2)', e => e.textContent)) === '2027 pace, to scale', `row ${cur?.label || 'none'} · qualified ${cur?.qualified_lives_visiting}`);
    await wholePage(page, 'funnel-pace-1440.png');
    await pick('Window', '7 weeks', q => q.get('window') === '7w');
    const people = await page.$$eval('[role="group"][aria-label="Filter by person"] button', els => els.map(e => e.textContent.trim()));
    if (people.length > 1) {
      const one = await pick('Filter by person', people[1], q => !!q.get('who'));
      ok(`Who: ${people[1]} narrows the read to one member`, one.who?.id && one.boxes.emails.n <= d.boxes.emails.n && one.boxes.visiting.n <= d.boxes.visiting.n && one.gaps.total === d.gaps.total, `emails ${one.boxes.emails.n} of ${d.boxes.emails.n} · visiting ${one.boxes.visiting.n} of ${d.boxes.visiting.n}`);
      await pick('Filter by person', people[0], q => !q.get('who'));
    } else ok('Who: the person filter is on the page', false, people.join());
    const [acct] = await Promise.all([page.waitForResponse(r => /\/goals\/account-funnel\?/.test(r.url()), { timeout: 60000 }), page.click('[data-funnel-accounts-toggle]')]);
    await page.waitForSelector('[data-funnel-accounts-view] [data-funnel-headline]', { timeout: 60000 });
    ok('the approached companies open on demand with their own read, and say nothing of distinct visitors', acct.status() === 200 && !/distinct.visitor|Inconsistent visits/i.test(await page.$eval('[data-funnel-accounts-view]', e => e.innerText)));
    await ctx.close();

    // ── 390 ─────────────────────────────────────────────────────────────────────────────────────────────────────
    const p = await load(390);
    ok('390: the boxes stack with the rate and its tag on each arrow; the lives table is rows', await p.page.$$eval('[data-fio-layout="stack"] .fio-step [data-tag]', els => els.length) === 4 && await p.page.$$eval('[data-fio-lives="cards"] li', els => els.length) === 5 && !(await p.page.$('[data-fio-lives="table"]')));
    await p.page.addScriptTag({ content: AXE });
    const a2 = await p.page.evaluate(async () => ({ v: (await window.axe.run({ include: [['[data-funnel-view]']] }, { resultTypes: ['violations'] })).violations.map(v => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }));
    ok('390: axe 0', a2.v.length === 0, a2.v.join(' | '));
    ok('390: N2 0 px', a2.n2 <= 0, `${a2.n2} px`);
    await wholePage(p.page, 'funnel-390.png');

    // ── the boards beside the build ─────────────────────────────────────────────────────────────────────────────
    const BOARDS = path.join(h.ROOT, 'specs', 'design', 'funnel-io');
    for (const [board, shot, width] of [['FunnelInOut', 'funnel-1440.png', 1440], ['FunnelInOutPhone', 'funnel-390.png', 390]]) {
      await p.page.setViewportSize({ width, height: 900 });
      await p.page.goto(`file://${path.join(BOARDS, `${board}.dc.html`)}`);
      await p.page.waitForTimeout(700);
      await p.page.screenshot({ path: path.join(OUT, `board-${board}.png`), fullPage: true });
      const wide = width === 390 ? 390 : 1100;
      fs.writeFileSync(path.join(OUT, `pair-${board}.html`), `<!doctype html><body style="margin:0;background:#0B0E12;color:#A8B2C0;font:13px system-ui;padding:16px"><div style="display:flex;gap:24px;align-items:flex-start"><div><div style="padding:6px 0">BOARD · specs/design/funnel-io/${board}.dc.html (the deck's placeholder figures)</div><img src="board-${board}.png" style="width:${wide}px;border:1px solid #2E3540"></div><div><div style="padding:6px 0">BUILD · localhost, the real HomeLover rows</div><img src="${shot}" style="width:${wide}px;border:1px solid #2E3540"></div></div></body>`);
      await p.page.setViewportSize({ width: wide * 2 + 80, height: 900 });
      await p.page.goto(`file://${path.join(OUT, `pair-${board}.html`)}`);
      await p.page.waitForTimeout(500);
      await p.page.screenshot({ path: path.join(OUT, `sidebyside-${board}.png`), fullPage: true });
      ok(`side-by-side ${board}`, fs.existsSync(path.join(OUT, `sidebyside-${board}.png`)));
    }
    await p.ctx.close();

    const before = fs.existsSync(KEPT) ? JSON.parse(fs.readFileSync(KEPT, 'utf8')) : null;
    console.log('\nFIGURE · PRINTED · SOURCE READ · ROWS · CHECK');
    for (const r of table) console.log(r.join(' · '));
    console.log(`\nrequests on load at 1440: before ${before ? before.data_requests_on_load : 'not measured'} -> after ${seen.data} (after: ${[...new Set(seen.paths)].join(', ')})`);
  }
} catch (e) { ok('run', false, e.message); }
const refused = h.blocked.length;
await h.close();
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks · ${total} data requests (declared ${DECLARED}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${refused} write${refused === 1 ? '' : 's'} · 0 Claude · 0 Apollo · restored: yes (0 writes)`);
process.exit(checks.every(Boolean) ? 0 : 1);
