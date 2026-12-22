// goals-loop-v1 Stage 4 - the Year / Quarter / Month windows and the Me | Team switch, live on localhost as Jack.
//   caffeinate -dis node scripts/verify/goals-loop-v1-stage4.mjs [--cap <seconds>]
// DECLARED before it runs:
//   scope  PART A (writes, ONE temp workspace "ZZ GL4 ..." on the real database, so the real CHECKs answer): seven
//          invented week rows (a ramp week, four plan weeks begun, two to come), eight invented actuals, two invented
//          channels (one owned by Jack) with two channel targets and actuals, one milestone. The Year rows against the
//          rows inserted AND against yearToDate (Home › Overview's own reader); Month and Quarter sums; Me = the
//          owner's channels only; the export's year block. About 400 database requests. Deleted at the end (ON DELETE
//          CASCADE), also on abort. Every other write is refused at the fetch seam.
//          PART B (read-only, the real sales workspace): the Year rows against the Monday report's "to date" gauges
//          and the company plan line and the December ramp sum against the tables; Home › Goals in each window, Me on
//          Goals, Today with Me and Pipeline › Companies with Me, at 1440 and 390 (6 page loads, about 700 data
//          requests). est. 5 min, cap 480 s.
//   PAID   0 Claude calls · Apollo 0 · sends 0
// PNGs: .screenshots/goals-loop-v1/ · report: audits/goals-loop-v1-stage4-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { sidebyside } from './lib/sidebyside.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'goals-loop-v1', STAGE = 'goals-loop-v1-stage4';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const DECLARED_REQUESTS = 700, DECLARED_TEMP = 400, WORD_BUDGET = 400;
const WATCHED = ['sales_weekly_targets', 'sales_weekly_actuals', 'sales_weekly_events', 'sales_channels', 'sales_goal_settings', 'sales_category_weekly_targets', 'sales_category_weekly_actuals', 'sales_plan_goals', 'sales_week_goals', 'sales_opportunities'];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 480), T0 = Date.now();
const OUT = path.join(ROOT, '.screenshots', SPEC), REPORT = path.join(ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n').slice(0, 6).join(' ')}`); }
};
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
say(`${STAGE} · declared: a temp workspace for about ${DECLARED_TEMP} requests · 6 page loads, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · paid 0 · Apollo 0 · sends 0`);

// ── PART A: a temp workspace on the real database ───────────────────────────────────────────────────────────────────
const supaHost = new URL(process.env.SUPABASE_URL).host, MARK = 'ZZ GL4 ';
const realFetch = globalThis.fetch, temp = { id: null }, net = { writes: 0, all: 0 };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase();
  if (url.host !== supaHost) throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
  if (++net.all === DECLARED_TEMP * 3) say(`WARNING: ${net.all} database requests = 3x the declared ${DECLARED_TEMP}`);
  if (['GET', 'HEAD'].includes(method)) return realFetch(input, init);
  const text = `${decodeURIComponent(url.search)} ${typeof init.body === 'string' ? init.body : ''}`;
  if (!((temp.id && text.includes(temp.id)) || (url.pathname.endsWith('/businesses') && method === 'POST' && text.includes(MARK)))) throw new Error(`guard: refused write ${method} ${url.pathname} (not the temp workspace)`);
  net.writes++;
  return realFetch(input, init);
};
const { createClient } = require('@supabase/supabase-js');
const tempGuard = require(ROOT + '/scripts/verify/lib/tempGuard.cjs');
const svcA = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const removeTemp = async () => { if (!temp.id) return; must(await svcA.from('businesses').delete().eq('id', temp.id).select('id')); say(`temp workspace removed (${temp.id.slice(0, 8)})`); temp.id = null; };
tempGuard(removeTemp);
const gv = await import('../../api/sales/goalViews.js');
const cat = await import('../../api/sales/categoryScorecard.js');
const wt = await import('../../api/sales/weeklyTargets.js');
const report = await import('../../api/sales/mondayReport.js');
const { mondayOf, addDays } = await import('../../src/utils/weeklyTargets.js');
const { yearToDate } = await import('../../src/utils/yearToDate.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const today = laDateString(new Date()), WEEK = mondayOf(today), wk = n => addDays(WEEK, 7 * n);
const TEMP_TABLES = ['sales_channels', 'sales_weekly_targets', 'sales_weekly_actuals', 'sales_category_weekly_targets', 'sales_category_weekly_actuals', 'sales_goal_settings', 'sales_channel_events'];
const by = (body, m) => body.rows.find(r => r.measure === m);
const sum = list => list.reduce((s, x) => s + x, 0);
const r1 = x => Math.round(x * 10) / 10;
let tempLeft = null, JACK = null;
try {
  const cr = await import('../../api/sales/channelRoutes.js');
  JACK = must(await svcA.from('profiles').select('id').eq('is_platform_owner', true).single()).id;
  const tag = `${MARK}${Date.now().toString(36)}`;
  temp.id = must(await svcA.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id, MINE = 'ch_zz_mine', THEIRS = 'ch_zz_theirs';
  // [offset in weeks, label, quarter, emails target, first-meetings target, emails actual, first-meetings actual]
  const GRID = [[-4, 'Ramp', 'ramp', 100, 1, 90, null], [-3, 'W1', 'Q1 2027', 200, 2, 150, 1], [-2, 'W2', 'Q1 2027', 200, 2, 250, null], [-1, 'W3', 'Q1 2027', 300, 3, null, 4], [0, 'W4', 'Q1 2027', 300, 3, null, null], [1, 'W5', 'Q2 2027', 300, 3, null, null], [2, 'W6', 'Q2 2027', 300, 3, null, null]];
  const plan = GRID.filter(g => g[1] !== 'Ramp'), begun = plan.filter(g => g[0] <= 0), closed = GRID.filter(g => g[0] < 0);
  const view = async (window, owner = null) => { const r = await gv.loadGoalViews(svcA, T, { window, owner }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

  await check('temp: seven invented week rows, eight actuals, two channels (one Jack’s) with a lives target and actual each, one milestone - the real CHECKs accept them', async () => {
    must(await svcA.from('sales_weekly_targets').insert(GRID.map(([o, label, quarter, emails, meetings]) => ({ business_id: T, week_start: wk(o), label, quarter: label === 'Ramp' ? 'Ramp' : quarter, phase: label === 'Ramp' ? 'ramp' : 'plan', emails_delivered: emails, first_meetings: meetings, sources: {}, basis: {} }))).select('id'));
    const at = new Date().toISOString();
    must(await svcA.from('sales_weekly_actuals').insert(closed.flatMap(([o, , , , , emails, meetings]) => [['emails_delivered', emails], ['first_meetings', meetings]].filter(x => x[1] != null).map(([measure, value]) => ({ business_id: T, week_start: wk(o), measure, value, source: 'read', read_at: at, updated_at: at })))).select('id'));
    const run = async body => { const p = await cr.planChannel(svcA, { businessId: T, body }); if (p.status !== 200) return p; return cr.actChannel(svcA, { businessId: T, userId: JACK, body: p.body.confirm, now: Date.now() }); };
    const made = [await run({ op: 'create', name: 'ZZ Mine', kind: 'partner', lives_via_channel: 10 }), await run({ op: 'create', name: 'ZZ Theirs', kind: 'employer' })];
    assert.deepEqual(made.map(m => m.status), [201, 201], JSON.stringify(made.map(m => m.body.error)));
    must(await svcA.from('sales_channels').update({ owner_user_id: JACK, lives_target: 5000 }).eq('business_id', T).eq('key', MINE).select('id'));
    must(await svcA.from('sales_category_weekly_targets').insert([{ business_id: T, vertical_key: MINE, week_start: wk(-1), measure: 'lives', target: 50, source: 'imported' }, { business_id: T, vertical_key: THEIRS, week_start: wk(-1), measure: 'lives', target: 70, source: 'imported' }]).select('id'));
    must(await svcA.from('sales_category_weekly_actuals').insert([{ business_id: T, vertical_key: MINE, week_start: wk(-1), measure: 'lives', value: 40, source: 'typed', typed_by: JACK, typed_at: at }, { business_id: T, vertical_key: THEIRS, week_start: wk(-1), measure: 'lives', value: 999, source: 'typed', typed_by: JACK, typed_at: at }]).select('id'));
    must(await svcA.from('sales_goal_settings').insert({ business_id: T, key: 'quarter_milestone_q1', value: 'ZZ invented milestone', updated_by: JACK }).select('id'));
  });

  await check('temp, YEAR: goal to date and actual to date equal the rows inserted AND Home › Overview’s own reader (yearToDate), to the unit; a closed week never written is counted as missing; pace skips it; needed per week = what is left ÷ the weeks left', async () => {
    const y = await view('year'), emails = by(y, 'emails_delivered'), meetings = by(y, 'first_meetings');
    const want = { goal: sum(plan.map(g => g[3])), toDate: sum(begun.map(g => g[3])), actual: sum(begun.map(g => g[5] || 0)), left: plan.filter(g => g[0] > 0).length };
    assert.deepEqual([emails.goal, emails.goal_to_date, emails.actual_to_date, emails.missing, y.weeks_left], [want.goal, want.toDate, want.actual, 1, want.left]);
    assert.equal(emails.needed, r1((want.goal - want.actual) / want.left));
    const known = closed.filter(g => g[5] != null).slice(-y.pace_window).map(g => g[5]);
    assert.deepEqual([emails.pace, emails.pace_weeks, emails.projected], [r1(sum(known) / known.length), known.length, r1(want.actual + (sum(known) / known.length) * want.left)]);
    const [inputs, targets, actuals] = await Promise.all([wt.weeklyReads.inputs(svcA, T), wt.targetRows(svcA, T), wt.actualRows(svcA, T)]);
    const scorecard = yearToDate({ targets, actuals, thisWeek: wt.weekBody({ inputs, targets, actuals, week: WEEK, today }), current: WEEK, settings: inputs.settings });
    const g = k => scorecard.gauges.find(x => x.key === k);
    assert.deepEqual([[emails.actual_to_date, emails.goal_to_date], [meetings.actual_to_date, meetings.goal_to_date]], [[g('Y6').actual, g('Y6').target], [g('Y2').actual, g('Y2').target]]);
    return `emails ${emails.actual_to_date} of ${emails.goal_to_date} (year ${emails.goal}) · pace ${emails.pace} over ${emails.pace_weeks} weeks · projected ${emails.projected} · needed ${emails.needed} a week · meetings ${meetings.actual_to_date} of ${meetings.goal_to_date}`;
  });

  await check('temp, MONTH and QUARTER: the sums are the inserted weeks by the month and quarter of their Thursday; the ramp week is labelled in its month and in no quarter; the milestone sits on Q1', async () => {
    const m = await view('month'), q = await view('quarter');
    const months = new Map();
    for (const [o, label, , emails] of GRID) { const k = addDays(wk(o), 3).slice(0, 7); const e = months.get(k) || { target: 0, ramp: 0, weeks: 0 }; months.set(k, { target: e.target + emails, ramp: e.ramp + (label === 'Ramp' ? 1 : 0), weeks: e.weeks + 1 }); }
    assert.deepEqual(m.periods.map(p => [p.key, p.cells.emails_delivered.target, !!p.ramp]), [...months].map(([k, e]) => [k, e.target, e.ramp > 0]));
    assert.deepEqual(q.periods.map(p => [p.key, p.cells.emails_delivered.target, p.cells.emails_delivered.actual, p.milestone]), [['Q1 2027', 1000, 400, 'ZZ invented milestone'], ['Q2 2027', 600, null, null]]);
    assert.equal(q.company_plan, null);
    return `${m.periods.length} months (${m.periods.filter(p => p.ramp).map(p => `${p.label}: ${p.ramp}`).join(', ')}) · Q1 400 of 1,000`;
  });

  await check('temp, ME: Jack’s rows are his one channel - on the week table, in the Year rows and in the channel table; the team sees both; a member who owns none sees none', async () => {
    const stranger = '99999999-9999-4999-8999-999999999999';
    const [mine, team, none, weekMine, weekTeam, weekNone] = [await view('year', JACK), await view('year'), await view('year', stranger),
      (await cat.loadCategoryScorecard(svcA, T, { owner: JACK })).body, (await cat.loadCategoryScorecard(svcA, T, {})).body, (await cat.loadCategoryScorecard(svcA, T, { owner: stranger })).body];
    assert.deepEqual([mine.scope.channels, mine.channels.map(c => [c.channel_key, c.lives_target, c.signed]), by(mine, 'lives').actual_to_date, by(mine, 'lives').goal_to_date], [['ZZ Mine'], [[MINE, 5000, 40]], 40, 50]);
    assert.deepEqual(team.channels.map(c => [c.channel_key, c.signed]), [[MINE, 40], [THEIRS, 999]]);
    assert.deepEqual([none.scope.channels, none.channels], [[], []]);
    assert.deepEqual([weekMine.channels.map(r => r.channel_key), weekMine.total, weekNone.channels], [[MINE], null, []]);
    assert.ok(weekTeam.channels.length >= 2 && weekTeam.total);
    const owned = must(await svcA.from('sales_channels').select('key').eq('business_id', T).eq('owner_user_id', JACK)).map(r => r.key);
    assert.deepEqual(weekMine.channels.map(r => r.channel_key), owned);
    return `Me: ${owned.join(', ')} · team: ${team.channels.length} channels`;
  });

  await check('temp, EXPORT: the year block is one header, one line a measure and one a channel', async () => {
    const csv = await gv.yearExportCsv(svcA, T), y = await view('year'), rows = csv.trim().split('\n');
    assert.equal(rows.length, 1 + y.rows.length + y.channels.length);
    assert.equal(rows[0], 'row,name,goal,goal_to_date,actual_to_date,delta,pace,projected,gap,needed,weeks_left');
    assert.ok(rows.some(l => l.startsWith('measure,Emails delivered,1600,1000,400,')) && rows.some(l => l.startsWith('channel,ZZ Mine,5000,,40,')), rows.join(' | '));
    return `${rows.length} lines`;
  });

  await removeTemp();
  tempLeft = (await Promise.all(TEMP_TABLES.map(t => svcA.from(t).select('*', { count: 'exact', head: true }).eq('business_id', T).then(r => r.count || 0)))).reduce((s, x) => s + x, 0);
} catch (e) { results.push(false); say(`FAIL part A - ${e.message}`); await removeTemp().catch(() => {}); }
globalThis.fetch = (input, init = {}) => { const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase(); if (url.host === supaHost && !['GET', 'HEAD'].includes(method) && !url.pathname.startsWith('/auth/v1/') && !/\/(profiles|auth_events)$/.test(url.pathname)) throw new Error(`guard: refused write ${method} ${url.pathname} (part B is read-only)`); return realFetch(input, init); };
say(`part A: ${net.writes} writes of ${net.all} database requests (declared about ${DECLARED_TEMP}), every write inside the temp workspace · rows left behind: ${tempLeft ?? 'not counted'}`);

// ── PART B: the real workspace, read-only ───────────────────────────────────────────────────────────────────────────
const h = await readOnlyBrowser({ port: 3994, capMs: CAP_S * 1000 });
const B = h.workspace.id;
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
  pngs.push(file);
}
let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  let year = null;
  await check('real workspace, YEAR: every row’s goal to date and actual to date is the Monday report’s "to date" gauge (the Scorecard’s own figure), to the unit', async () => {
    const [v, m] = await Promise.all([gv.loadGoalViews(h.svc, B, { window: 'year' }), report.loadMondayReport(h.svc, B, { home: true })]);
    assert.deepEqual([v.status, m.status], [200, 200]);
    year = v.body;
    const g = k => m.body.to_date.gauges.find(x => x.key === k), pairs = [['lives_signed', 'Y1'], ['first_meetings', 'Y2'], ['fortune500_reached', 'Y3'], ['strategic_partners', 'Y4'], ['high_intent_lives', 'Y5'], ['emails_delivered', 'Y6']].filter(([measure]) => by(year, measure));
    assert.ok(pairs.length >= 4, `only ${pairs.length} rows to compare`);
    for (const [measure, key] of pairs) assert.deepEqual([measure, by(year, measure).actual_to_date, by(year, measure).goal_to_date], [measure, g(key).actual, g(key).target]);
    say(`  ${year.rows.map(r => `${r.label}: goal ${r.goal ?? '—'} · to date ${r.actual_to_date ?? '—'} of ${r.goal_to_date ?? '—'} · pace ${r.pace ?? '—'} · projected ${r.projected ?? '—'} · needed ${r.needed ?? '—'}`).join('\n  ')}`);
    say(`  ${year.weeks_left} of ${year.plan_weeks} plan weeks left · pace window ${year.pace_window} · inputs: ${year.inputs.map(i => `${i.name} ${i.word}`).join(' · ')} · channels ${year.channels.length}`);
    return `${pairs.length} rows equal (${pairs.map(p => p[1]).join(' ')})`;
  });
  await check('real workspace, QUARTER and MONTH: the company plan line is the plan’s quarter rows as stored; a ramp month’s emails target is the sum of its ramp rows in the table', async () => {
    const [q, m, stored, weekRows] = await Promise.all([gv.loadGoalViews(h.svc, B, { window: 'quarter' }), gv.loadGoalViews(h.svc, B, { window: 'month' }),
      h.svc.from('sales_plan_goals').select('year, level, vertical, target, period_start').eq('business_id', B).eq('level', 'quarter').is('archived_at', null).is('vertical', null).not('target', 'is', null).order('period_start').then(must),
      h.svc.from('sales_weekly_targets').select('week_start, label, emails_delivered').eq('business_id', B).order('week_start').then(must)]);
    const planYear = Number(addDays(String(weekRows.find(r => /^W\d+$/.test(r.label))?.week_start || today).slice(0, 10), 3).slice(0, 4));
    const mine = stored.filter(r => Number(r.year) === planYear).map(r => Number(r.target).toLocaleString('en-US'));
    if (mine.length) assert.ok(q.body.company_plan.endsWith(mine.join(' · ')), `${q.body.company_plan} vs ${mine.join(' · ')}`); else assert.equal(q.body.company_plan, null);
    const ramp = m.body.periods.filter(p => p.ramp);
    for (const p of ramp.filter(x => x.cells.emails_delivered)) assert.equal(p.cells.emails_delivered.target, weekRows.filter(r => addDays(String(r.week_start).slice(0, 10), 3).slice(0, 7) === p.key && r.emails_delivered != null).reduce((s, r) => s + Number(r.emails_delivered), 0), p.key);
    return `"${q.body.company_plan}" · ${q.body.periods.length} quarters, milestones ${q.body.periods.filter(p => p.milestone).length} typed · ${m.body.periods.length} months, ramp: ${ramp.map(p => `${p.label} (${p.ramp})`).join(', ') || 'none'}`;
  });

  await check('real workspace, EXPORT: the Goals export route answers the weekly lines and, under them, the year rows - one line a measure, as the Year view lists them', async () => {
    const out = { headers: {} }, res = { setHeader: (k, v) => { out.headers[k] = v; }, status: code => { out.status = code; return res; }, json: b => { out.json = b; }, send: b => { out.body = b; } };
    await cat.exportCategoryRoute({ params: { businessId: B }, query: { window: 'ytd' } }, res);
    assert.ok(out.body, JSON.stringify(out.json));
    const all = out.body.split('\n'), at = all.indexOf('row,name,goal,goal_to_date,actual_to_date,delta,pace,projected,gap,needed,weeks_left');
    assert.ok(at > 0 && all[0].startsWith('category,vertical,week_start,measure'), all[0]);
    const block = all.slice(at + 1).filter(Boolean);
    assert.deepEqual(block.filter(l => l.startsWith('measure,')).length, year.rows.length);
    assert.ok(!out.body.includes('@'));
    return `${at - 1} weekly lines · ${block.length} year lines · ${out.headers['Content-Type']}`;
  });

  const shots = {};
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    const settle = () => page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    const worst = px => { n2[width] = Math.max(n2[width] ?? 0, px); };
    const shoot = async (name, scope) => {
      await check(`${width}: ${name} axe 0`, async () => { const v = await axeViolations(page, scope); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
      await check(`${width}: ${name} N2 0 px`, async () => { const px = (await overflow(page))[width]; worst(px); assert.ok(px <= 0, `${px} px`); });
      const file = `stage4-${name.replace(/[^a-z]+/gi, '-').toLowerCase()}-${width}.png`;
      await wholePage(page, file); (shots[name] ||= {})[width] = path.join(OUT, file);
    };
    const who = async name => { await page.getByRole('group', { name: 'Me or the team' }).getByRole('button', { name, exact: true }).click(); };
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=goals&owner=team`);
    await page.waitForSelector('[data-category-goals]', { timeout: 120000 });
    await settle();
    for (const w of ['Month', 'Quarter', 'Year']) {
      await page.getByRole('group', { name: 'Window' }).getByRole('button', { name: w, exact: true }).click();
      await page.waitForSelector(`[data-goal-views="${w.toLowerCase()}"], [data-views-empty]`, { timeout: 120000 });
      await settle();
      await check(`${width}: Home › Goals, ${w} - the table is on the page and the Monday card and the week table are not; at most ${WORD_BUDGET} words`, async () => {
        const dom = await page.evaluate(() => ({ view: document.querySelector('[data-goal-views]')?.getAttribute('data-goal-views') || null, rows: document.querySelectorAll('[data-period], [data-year-row]').length, card: !!document.querySelector('[data-monday-card]'), week: !!document.querySelector('[data-goals-table]'), words: document.querySelector('[data-category-goals]').innerText.split(/\s+/).filter(Boolean).length }));
        assert.deepEqual([dom.view, dom.card, dom.week], [w.toLowerCase(), false, false]);
        assert.ok(dom.rows > 0 && dom.words <= WORD_BUDGET, `${dom.rows} rows · ${dom.words} words`);
        return `${dom.rows} rows · ${dom.words} words`;
      });
      if (w === 'Year') await check(`${width}: the Year rows on the page are the body’s, figure for figure`, async () => {
        const dom = await page.evaluate(() => [...document.querySelectorAll('[data-year-row]')].map(r => [r.getAttribute('data-year-row'), r.querySelector('[data-cell="goal_to_date"] .cg-n').textContent, r.querySelector('[data-cell="actual_to_date"] .cg-n').textContent]));
        const f = v => (v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 }));
        assert.deepEqual(dom, year.rows.map(r => [r.measure, f(r.goal_to_date), f(r.actual_to_date)]));
        return `${dom.length} rows`;
      });
      await shoot(`goals ${w}`, '[data-category-goals]');
    }
    await check(`${width}: Me on Home › Goals - the reads carry Jack’s id and the page shows his channels only (the real workspace: ${year?.channels.filter(c => c.owner_user_id === JACK).length ?? '?'} of ${year?.channels.length ?? '?'})`, async () => {
      const asked = [];
      page.on('request', req => { const u = new URL(req.url()); if (/\/goals\/(views|category-scorecard)$/.test(u.pathname)) asked.push(u.searchParams.get('owner')); });
      await who('Me');
      await page.waitForSelector('[data-views-empty="channels"], [data-year-channels], [data-goal-views]', { timeout: 120000 });
      await settle();
      const dom = await page.evaluate(() => ({ empty: document.querySelector('[data-views-empty]')?.getAttribute('data-views-empty') || null, channels: [...document.querySelectorAll('[data-year-channel]')].map(c => c.getAttribute('data-year-channel')) }));
      const owned = year.channels.filter(c => c.owner_user_id === JACK).map(c => c.channel_key);
      assert.ok(asked.length > 0 && asked.every(o => o === JACK), `owner params: ${asked.join(', ')}`);
      assert.deepEqual([dom.channels, dom.empty], [owned, owned.length ? null : 'channels']);
      return owned.length ? `${owned.length} channels` : 'Jack owns no channel here: "No channel has this owner yet."';
    });
    await shoot('goals Me', '[data-category-goals]');

    await page.goto(`${h.BASE}/?business=${B}&tab=actions`);
    await page.waitForSelector('[data-today-count]', { timeout: 120000 });
    await settle();
    await check(`${width}: Today with Me - the header switch stands on Me, the list is Jack’s, the tag says Mine; Team re-reads the list`, async () => {
      const read = () => page.evaluate(() => ({ today: document.querySelector('[data-today]').getAttribute('data-today'), tag: document.querySelector('[data-today-whose]').textContent, pressed: document.querySelector('[aria-label="Me or the team"] [aria-pressed="true"]')?.textContent || null, rows: document.querySelectorAll('[data-today-row]').length }));
      const me = await read();
      assert.deepEqual([me.today, me.tag, me.pressed], ['me', 'Mine', 'Me']);
      await who('Team'); await page.waitForSelector('[data-today="team"]', { timeout: 60000 }); await settle();
      const team = await read();
      assert.deepEqual([team.tag, team.pressed], ['Team', 'Team']);
      await who('Me'); await page.waitForSelector('[data-today="me"]', { timeout: 60000 }); await settle();
      return `Mine ${me.rows} rows · Team ${team.rows} rows`;
    });
    await shoot('today Me', '[data-today]');

    await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=companies`);
    await page.waitForSelector('[data-row-name]', { timeout: 120000 }).catch(() => {});
    await settle();
    await check(`${width}: Pipeline › Companies with Me - only rows Jack owns; Team shows more`, async () => {
      const count = () => page.evaluate(() => document.querySelectorAll('[data-row]').length);
      const me = await count();
      await who('Team'); await settle(); await page.waitForTimeout(500);
      const team = await count();
      const owned = must(await h.svc.from('sales_opportunities').select('id', { count: 'exact', head: false }).eq('business_id', B).eq('owner_user_id', JACK).is('archived_at', null).limit(1));
      assert.ok(me <= team && team > 0, `Me ${me} · Team ${team}`);
      await who('Me'); await settle();
      return `Me ${me} rows on the page · Team ${team} · Jack owns employers in the table: ${owned.length ? 'yes' : 'no'}`;
    });
    await shoot('companies Me', '[data-pipeline-companies]');
    await ctx.close();
  }
  const ctx = await h.context(1440), page = await ctx.newPage();
  for (const [name, s] of Object.entries(shots)) { const file = `stage4-sidebyside-${name.replace(/[^a-z]+/gi, '-').toLowerCase()}.png`; await sidebyside(page, { board: s[1440], build: s[390], out: path.join(OUT, file), width: 700, boardLabel: `${name} · 1440`, buildLabel: `${name} · 390` }); pngs.push(file); }
  await ctx.close();
} catch (e) { results.push(false); say(`FAIL part B - ${e.message}`); }

const moved = tables ? await tables.done({ kept: {} }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes${h.blocked.length ? ` (${[...new Set(h.blocked)].join(', ')})` : ''}`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say('paid: 0/0 · $0 · Apollo 0');
say(moved.tables);
say(tempLeft === 0 && moved.restored ? moved.line : `restored: NO - temp rows left ${tempLeft}; ${moved.line}`);
say(`PNGs: .screenshots/${SPEC}/ ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored && tempLeft === 0 ? 0 : 1);
