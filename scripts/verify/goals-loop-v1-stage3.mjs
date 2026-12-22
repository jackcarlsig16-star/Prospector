// goals-loop-v1 Stage 3 - the Monday card, the levers, inline cells, "Channels for <company>" (M4 / M5), live on localhost as Jack.
//   caffeinate -dis node scripts/verify/goals-loop-v1-stage3.mjs [--cap <seconds>]
// DECLARED before it runs:
//   scope  PART A (writes, ONE temp workspace "ZZ GL3 ..." on the real database, so the real CHECKs and unique indexes
//          answer): two invented channels + one sub-channel, one vertical pointed at one, ONE invented company; M5
//          through the modal's own writer (tag to a second channel -> both drawers, the total once; mark it signed ->
//          signed_channel_key from the primary, lives in that channel only; the signing moved; Undo removes the tag);
//          Set this week on an invented week row (typed cells + lever + week_set, Undo); a channel target typed and
//          undone; a lever's virtual row marked done and undone; Today with the stored lever. About 700 database
//          requests (a read of the scorecard or of Today is about 30). Deleted at the end (ON DELETE CASCADE), also
//          on abort. Every other write is refused at the fetch seam.
//          PART B (read-only, the real sales workspace): the card's body against the stored actuals; Home › Goals
//          closed and open, Today, at 1440 and 390 (6 page loads, about 330 data requests); the Monday email built
//          from the real report + card and rendered from a local file (never sent). est. 4 min, cap 480 s.
//   PAID   0 Claude calls · Apollo 0 · sends 0
// PNGs: .screenshots/goals-loop-v1/ · report: audits/goals-loop-v1-stage3-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { sidebyside } from './lib/sidebyside.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'goals-loop-v1', STAGE = 'goals-loop-v1-stage3';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const DECLARED_REQUESTS = 330, DECLARED_TEMP = 700, WORD_BUDGET = 400;
const WATCHED = ['sales_weekly_targets', 'sales_weekly_actuals', 'sales_weekly_events', 'sales_company_channels', 'sales_company_channel_events', 'sales_channels', 'sales_channel_events', 'sales_verticals', 'sales_opportunities', 'sales_goals', 'sales_category_weekly_targets', 'sales_category_scorecard_events', 'sales_week_goals', 'sales_todo_events', 'sales_client_events', 'sales_goal_settings'];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 480), T0 = Date.now();
const OUT = path.join(ROOT, '.screenshots', SPEC), REPORT = path.join(ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n').slice(0, 4).join(' ')}`); }
};
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
say(`${STAGE} · declared: a temp workspace for about ${DECLARED_TEMP} requests · 6 page loads + the email from a file, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · paid 0 · Apollo 0 · sends 0`);

// ── PART A: a temp workspace on the real database ───────────────────────────────────────────────────────────────────
const supaHost = new URL(process.env.SUPABASE_URL).host, MARK = 'ZZ GL3 ';
const realFetch = globalThis.fetch, temp = { id: null, events: [] }, net = { writes: 0, all: 0 };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase();
  if (url.host !== supaHost) throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
  if (++net.all === DECLARED_TEMP * 3) say(`WARNING: ${net.all} database requests = 3x the declared ${DECLARED_TEMP}`);
  if (['GET', 'HEAD'].includes(method)) return realFetch(input, init);
  const text = `${decodeURIComponent(url.search)} ${typeof init.body === 'string' ? init.body : ''}`;
  // The to-do writer stamps its own event by id alone: allowed for the event ids this run made in the temp workspace.
  const ownEvent = url.pathname.endsWith('/sales_todo_events') && method === 'PATCH' && temp.events.some(id => text.includes(id));
  if (!((temp.id && text.includes(temp.id)) || ownEvent || (url.pathname.endsWith('/businesses') && method === 'POST' && text.includes(MARK)))) throw new Error(`guard: refused write ${method} ${url.pathname} (not the temp workspace)`);
  net.writes++;
  return realFetch(input, init);
};
const { createClient } = require('@supabase/supabase-js');
const tempGuard = require(ROOT + '/scripts/verify/lib/tempGuard.cjs');
const svcA = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const removeTemp = async () => { if (!temp.id) return; must(await svcA.from('businesses').delete().eq('id', temp.id).select('id')); say(`temp workspace removed (${temp.id.slice(0, 8)})`); temp.id = null; };
tempGuard(removeTemp);
const cat = await import('../../api/sales/categoryScorecard.js');
const cc = await import('../../api/sales/companyChannels.js');
const ct = await import('../../api/sales/categoryTargets.js');
const mc = await import('../../api/sales/mondayCard.js');
const wt = await import('../../api/sales/weeklyTargets.js');
const tr = await import('../../api/sales/todayRoutes.js');
const tw = await import('../../api/sales/todoWrite.js');
const clients = await import('../../api/sales/clients.js');
const { mondayOf, addDays } = await import('../../src/utils/weeklyTargets.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const today = laDateString(new Date()), WEEK = mondayOf(today);
const TEMP_TABLES = ['sales_company_channels', 'sales_company_channel_events', 'sales_channels', 'sales_verticals', 'sales_opportunities', 'sales_weekly_targets', 'sales_weekly_events', 'sales_category_weekly_targets', 'sales_category_scorecard_events', 'sales_week_goals', 'sales_todo_events', 'sales_client_events', 'sales_goal_settings'];
let tempLeft = null;
try {
  const { loadVerticals } = await import('../../api/sales/verticals.js');
  const vr = await import('../../api/sales/verticalRoutes.js');
  const cr = await import('../../api/sales/channelRoutes.js');
  const JACK = must(await svcA.from('profiles').select('id').eq('is_platform_owner', true).single()).id;
  const tag = `${MARK}${Date.now().toString(36)}`;
  temp.id = must(await svcA.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id, DIRECT = 'ch_zz_direct', PEO = 'ch_zz_peos', SUB = 'ch_zz_regional_peos';
  const run = async (mod, plan, act, body) => { const p = await mod[plan](svcA, { businessId: T, body }); if (p.status !== 200) return p; return mod[act](svcA, { businessId: T, userId: JACK, body: p.body.confirm, now: Date.now() }); };
  const E1 = (await loadVerticals(svcA, T)).live.find(v => v.kind === 'employer').key;
  const read = async () => (await cat.loadCategoryScorecard(svcA, T, { window: 'week' })).body;
  const ctx = (role, body) => ({ businessId: T, type: 'employer', id: company.id, userId: JACK, role, body, now: Date.now() });
  const saveChannels = async (role, body) => { const p = await cc.planCompanyChannels(svcA, ctx(role, body)); if (p.status !== 200) return p; return cc.actCompanyChannels(svcA, ctx(role, p.body.confirm)); };
  let company = null, tagEvent = null;

  await check('temp: two invented channels and a sub-channel (parent_key through the channel writer), a vertical pointed at one, ONE invented company with a verbal yes; the sub-channel prints under its parent', async () => {
    const made = [await run(cr, 'planChannel', 'actChannel', { op: 'create', name: 'ZZ Direct', kind: 'employer' }), await run(cr, 'planChannel', 'actChannel', { op: 'create', name: 'ZZ PEOs', kind: 'partner', lives_via_channel: 777 }),
      await run(cr, 'planChannel', 'actChannel', { op: 'create', name: 'ZZ Regional PEOs', kind: 'partner', parent_key: PEO }), await run(vr, 'planVertical', 'actVertical', { op: 'edit', key: E1, channel_key: DIRECT })];
    assert.deepEqual(made.map(m => m.status), [201, 201, 201, 200], JSON.stringify(made.map(m => m.body.error)));
    company = must(await svcA.from('sales_opportunities').insert({ business_id: T, organization: 'ZZ Both Sides Co', org_type: 'employer', stage: 'verbal', client_status: 'verbal_yes', client_since: today, employees: 640, vertical: E1 }).select('id').single());
    const b = await read();
    assert.deepEqual(b.channels.map(r => [r.channel_key, r.parent_key]), [[DIRECT, null], [PEO, null], [SUB, PEO]]);
    assert.equal(b.channels[0].head.status, 'planned');
  });

  await check('M5 temp: tagged to a second channel through "Channels for <company>" (plan -> act, one event): the window reads both, a member-level add is allowed and a primary move is the owner’s', async () => {
    const before = (await cc.loadCompanyChannels(svcA, { businessId: T, type: 'employer', id: company.id, role: 'member' })).body;
    assert.deepEqual([before.derived, before.primary, before.own], [DIRECT, DIRECT, [DIRECT]]);
    assert.equal((await cc.planCompanyChannels(svcA, ctx('member', { primary: PEO, others: [DIRECT] }))).status, 403);
    const r = await saveChannels('member', { primary: DIRECT, others: [PEO], note: 'invented: landed both sides' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    tagEvent = r.body.event.id;
    const rows = must(await svcA.from('sales_company_channels').select('channel_key, source, is_primary, removed').eq('business_id', T).order('channel_key'));
    assert.deepEqual(rows, [{ channel_key: DIRECT, source: 'derived', is_primary: true, removed: false }, { channel_key: PEO, source: 'typed', is_primary: false, removed: false }]);
    const after = (await cc.loadCompanyChannels(svcA, { businessId: T, type: 'employer', id: company.id, role: 'owner' })).body;
    assert.deepEqual([after.own, after.pills.map(p => [p.name, p.primary])], [[DIRECT, PEO], [['ZZ Direct', true], ['ZZ PEOs', false]]]);
    return 'real unique index and CHECKs accepted the rows';
  });

  await check('M5 temp: marked signed through markClient - signed_channel_key is set from the primary; it is in BOTH drawers, the total counts it once and says so; lives are in the signing’s channel only', async () => {
    const r = await clients.markClient(svcA, { businessId: T, userId: JACK, id: company.id, to: 'signed', body: { expect_status: 'verbal_yes', signed_date: today } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(must(await svcA.from('sales_opportunities').select('signed_channel_key').eq('id', company.id).single()).signed_channel_key, DIRECT);
    const b = await read(), of = k => b.channels.find(x => x.channel_key === k), names = k => of(k).verticals.flatMap(v => v.companies.map(c => c.name));
    assert.deepEqual([names(DIRECT), names(PEO)], [['ZZ Both Sides Co'], ['ZZ Both Sides Co']]);
    assert.deepEqual([of(DIRECT).cells.signed.actual, of(DIRECT).cells.lives.actual, of(PEO).cells.signed.actual, of(PEO).cells.lives.actual], [1, 640, 0, 0]);
    assert.deepEqual([b.total.cells.signed.actual, b.total.cells.lives.actual, b.total.in_two, b.total.note], [1, 640, 1, '1 company counted in two channels']);
    return 'signed 1 · lives 640 under ZZ Direct only · total once';
  });

  await check('M5 temp: the owner moves the signing to the second channel in the same window - lives move with it, still once; a member may not', async () => {
    assert.equal((await cc.planCompanyChannels(svcA, ctx('member', { primary: DIRECT, others: [PEO], signed_channel_key: PEO }))).status, 403);
    const r = await saveChannels('owner', { primary: DIRECT, others: [PEO], note: 'invented: landed both sides', signed_channel_key: PEO });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const b = await read(), of = k => b.channels.find(x => x.channel_key === k);
    assert.deepEqual([of(DIRECT).cells.lives.actual, of(PEO).cells.signed.actual, of(PEO).cells.lives.actual, b.total.cells.lives.actual], [0, 1, 640, 640]);
    const undo = await cc.undoCompanyChannels(svcA, { businessId: T, userId: JACK, eventId: r.body.event.id, role: 'owner' });
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    assert.equal(must(await svcA.from('sales_opportunities').select('signed_channel_key').eq('id', company.id).single()).signed_channel_key, DIRECT);
  });

  await check('M5 temp: Undo of the tag removes the typed row and the drawer line; the total says nothing', async () => {
    const undo = await cc.undoCompanyChannels(svcA, { businessId: T, userId: JACK, eventId: tagEvent, role: 'owner' });
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    const b = await read(), of = k => b.channels.find(x => x.channel_key === k);
    assert.deepEqual([of(PEO).companies, of(DIRECT).companies, b.total.in_two, b.total.note], [0, 1, 0, null]);
    assert.deepEqual(must(await svcA.from('sales_company_channel_events').select('kind').eq('business_id', T).order('at')).map(e => e.kind), ['set', 'set', 'undo', 'undo']);
  });

  await check('temp: Set this week - the plan writes nothing; the act types two cells, stores the lever and leaves ONE week_set event (the real lever and kind CHECKs accept them); Undo puts the row back', async () => {
    must(await svcA.from('sales_weekly_targets').insert([{ business_id: T, week_start: addDays(WEEK, -7), label: 'Ramp', phase: 'ramp', first_meetings: 5, sources: {}, basis: {} }, { business_id: T, week_start: WEEK, label: 'Ramp', phase: 'ramp', emails_delivered: 300, sources: { emails_delivered: 'formula' }, basis: { emails_delivered: 'invented' } }]).select('id'));
    const plan = await mc.planSetWeek(svcA, { businessId: T, body: { values: { emails_delivered: 250, first_meetings: 3 }, lever: 'meetings_no_deal' } });
    assert.equal(plan.status, 200, JSON.stringify(plan.body));
    const row = async () => must(await svcA.from('sales_weekly_targets').select('emails_delivered, first_meetings, sources, lever').eq('business_id', T).eq('week_start', WEEK).single());
    assert.deepEqual(await row(), { emails_delivered: 300, first_meetings: null, sources: { emails_delivered: 'formula' }, lever: null });
    const act = await mc.actSetWeek(svcA, { businessId: T, userId: JACK, body: plan.body.confirm });
    assert.equal(act.status, 200, JSON.stringify(act.body));
    assert.deepEqual(await row(), { emails_delivered: 250, first_meetings: 3, sources: { emails_delivered: 'typed', first_meetings: 'typed' }, lever: 'meetings_no_deal' });
    const events = must(await svcA.from('sales_weekly_events').select('id, kind').eq('business_id', T));
    assert.deepEqual(events.map(e => e.kind), ['week_set']);
    const card = (await mc.loadMondayCard(svcA, T)).body;
    assert.deepEqual([card.lever, card.this.rows.find(r => r.column === 'emails_delivered').source, card.this.set?.event], [{ key: 'meetings_no_deal', word: 'Met, no proposal', source: 'stored' }, 'typed', events[0].id]);
    const undo = await wt.undoEvent(svcA, { businessId: T, userId: JACK, eventId: events[0].id });
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    assert.deepEqual(await row(), { emails_delivered: 300, first_meetings: null, sources: { emails_delivered: 'formula' }, lever: null });
    return 'typed 2 cells + lever · 1 event · undone';
  });

  await check('temp: a channel’s target typed in place (source typed, one type_target event) and undone - the real source CHECK accepts it', async () => {
    const ask = { channel_key: DIRECT, measure: 'first_meeting', week: WEEK, value: 2 };
    const act = await ct.actTarget(svcA, { businessId: T, userId: JACK, body: (await ct.planTarget(svcA, { businessId: T, body: ask })).body.confirm });
    assert.equal(act.status, 200, JSON.stringify(act.body));
    const b = await read();
    assert.deepEqual([b.channels[0].cells.first_meeting.target, b.channels[0].cells.first_meeting.source], [2, 'typed']);
    assert.equal((await ct.undoTarget(svcA, { businessId: T, userId: JACK, eventId: act.body.event.id })).status, 200);
    assert.equal(must(await svcA.from('sales_category_weekly_targets').select('id').eq('business_id', T)).length, 0);
  });

  await check('temp: Today - a stored lever with a company on it puts a virtual row in the top group named after the lever; a Member’s Done creates the to-do already done (the real origin CHECK accepts "plan"); Undo drops it', async () => {
    const lever = { key: 'meetings_no_deal', word: 'Met, no proposal', source: 'stored', says: 'A first meeting with no proposal after it.', setting: 'lever_deal_days', unset: false, count: 1, week_start: WEEK, rows: [{ key: `employer:${company.id}`, type: 'employer', id: company.id, name: 'ZZ Both Sides Co', reason: 'invented: first meeting · no proposal' }] };
    const was = tr.todayReads.lever; tr.todayReads.lever = async () => lever;
    try {
      const view = (await tr.loadToday(svcA, T, { levers: true })).view;
      assert.deepEqual([view.groups[0].id, view.groups[0].label, view.groups[0].rows.map(r => [r.kind, r.text, r.why])], ['lever', 'Met, no proposal', [['lever', 'Met, no proposal: ZZ Both Sides Co', 'invented: first meeting · no proposal']]]);
      const done = await tr.leverDoneAct(svcA, { businessId: T, userId: JACK, body: { key: view.groups[0].rows[0].key } });
      assert.equal(done.status, 201, JSON.stringify(done.body));
      const todo = must(await svcA.from('sales_week_goals').select('status, origin, link_type, link_id, text').eq('business_id', T).single());
      assert.deepEqual(todo, { status: 'done', origin: 'plan', link_type: 'employer', link_id: company.id, text: 'Met, no proposal: ZZ Both Sides Co' });
      assert.equal((await tr.loadToday(svcA, T, { levers: true })).view.groups[0].n, 0, 'the done company leaves the lever group');
      temp.events.push(done.body.event_id);
      await tw.undoTodoEvent(svcA, { businessId: T, eventId: done.body.event_id, actor: JACK });
      assert.equal(must(await svcA.from('sales_week_goals').select('status').eq('business_id', T).single()).status, 'dropped');
      assert.equal((await tr.loadToday(svcA, T, { levers: true })).view.groups[0].n, 1, 'undone: the row is back');
    } finally { tr.todayReads.lever = was; }
  });

  await check('temp: with no lever stored Today computes it from last week’s bottleneck (first meetings 0 of 5 = G1 -> Replied, no meeting) and says "computed"; its days setting is not typed, so the group says so and lists nothing', async () => {
    const view = (await tr.loadToday(svcA, T, { levers: true })).view;
    assert.deepEqual([view.lever?.key, view.lever?.source, view.lever?.unset, view.groups[0].id, view.groups[0].n], ['replies_no_meeting', 'computed', true, 'lever', 0]);
    assert.match(view.groups[0].note, /^lever_reply_days is not set on Settings › Plan · computed from last week’s bottleneck$/);
  });

  await removeTemp();
  tempLeft = (await Promise.all(TEMP_TABLES.map(t => svcA.from(t).select('*', { count: 'exact', head: true }).eq('business_id', T).then(r => r.count || 0)))).reduce((s, x) => s + x, 0);
} catch (e) { results.push(false); say(`FAIL part A - ${e.message}`); await removeTemp().catch(() => {}); }
globalThis.fetch = (input, init = {}) => { const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase(); if (url.host === supaHost && !['GET', 'HEAD'].includes(method) && !url.pathname.startsWith('/auth/v1/') && !/\/(profiles|auth_events)$/.test(url.pathname)) throw new Error(`guard: refused write ${method} ${url.pathname} (part B is read-only)`); return realFetch(input, init); };
say(`part A: ${net.writes} writes of ${net.all} database requests (declared about ${DECLARED_TEMP}), every write inside the temp workspace · rows left behind: ${tempLeft ?? 'not counted'}`);

// ── PART B: the real workspace, read-only ───────────────────────────────────────────────────────────────────────────
const h = await readOnlyBrowser({ port: 3993, capMs: CAP_S * 1000 });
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
  let card = null;
  await check('real workspace: the card’s body - last week’s rows are the stored actuals of the closed week, digit for digit; this week’s targets are the week row’s; nothing is typed by this run', async () => {
    card = (await mc.loadMondayCard(h.svc, B)).body;
    const last = card.last.week_start;
    const [stored, target] = await Promise.all([h.svc.from('sales_weekly_actuals').select('measure, value, source').eq('business_id', B).eq('week_start', last).then(must), h.svc.from('sales_weekly_targets').select('*').eq('business_id', B).in('week_start', [last, card.this.week_start]).then(must)]);
    const by = new Map(stored.map(r => [r.measure, Number(r.value)])), compared = card.last.rows.filter(r => by.has(r.measure));
    assert.ok(compared.length > 0, 'no stored actual for the closed week');
    for (const r of compared) assert.equal(r.actual, by.get(r.measure), r.measure);
    const lastT = target.find(t => String(t.week_start).slice(0, 10) === last), thisT = target.find(t => String(t.week_start).slice(0, 10) === card.this.week_start);
    for (const r of card.last.rows.filter(x => x.target != null)) assert.equal(r.target, Number(lastT[r.column]), r.column);
    for (const r of card.this.rows.filter(x => x.target != null)) assert.equal(r.target, Number(thisT[r.column]), r.column);
    say(`  last week ${last}: ${card.last.rows.map(r => `${r.label} ${r.actual ?? '—'}${r.target != null ? ` / ${r.target}` : ''}`).join(' · ')}`);
    say(`  this week ${card.this.week_start}: ${card.this.rows.filter(r => r.target != null).map(r => `${r.label} ${r.target} (${r.source})`).join(' · ') || 'no target'} · lever ${card.lever ? `${card.lever.word} (${card.lever.source})` : 'none'} · bottleneck ${card.last.bottleneck?.key || 'none'}`);
    say(`  levers: ${card.levers.map(l => `${l.word} ${l.unset ? 'not set' : l.count}`).join(' · ')}`);
    return `${compared.length} stored actuals matched`;
  });

  const shots = { goals: {}, today: {}, email: {} };
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=goals`);
    await page.waitForSelector('[data-monday-card]', { timeout: 120000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await check(`${width}: Home › Goals with the card closed - one line; the page is at most ${WORD_BUDGET} words`, async () => {
      const dom = await page.evaluate(() => ({ state: document.querySelector('[data-monday-card]').getAttribute('data-monday-card'), line: document.querySelector('[data-card-summary]').textContent, words: document.querySelector('[data-category-goals]').innerText.split(/\s+/).filter(Boolean).length }));
      assert.equal(dom.state, 'closed');
      assert.ok(dom.words <= WORD_BUDGET, `${dom.words} words`);
      return `${dom.words} words · "${dom.line}"`;
    });
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=goals&card=open`);
    await page.waitForSelector('[data-monday-card="open"] [data-card-this]', { timeout: 120000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await check(`${width}: the card open (the email’s link) - last week’s rows, this week’s cells as fields for the owner, the levers, Set this week; every figure is the body’s`, async () => {
      const dom = await page.evaluate(() => ({ last: [...document.querySelectorAll('[data-card-last] tr[data-row]')].map(r => r.getAttribute('data-row')), fields: document.querySelectorAll('[data-card-input]').length, levers: [...document.querySelectorAll('[data-lever]')].map(l => l.getAttribute('data-lever')), set: !!document.querySelector('[data-card-set]'), week: document.querySelector('[data-monday-card]').getAttribute('data-week') }));
      assert.deepEqual([dom.last, dom.levers, dom.week], [card.last.rows.map(r => r.measure), card.levers.map(l => l.key), card.this.week_start]);
      assert.equal(dom.fields, card.this.has_row ? card.this.rows.length : 0);
      assert.equal(dom.set, card.this.has_row);
      return `${dom.last.length} rows last week · ${dom.fields} fields · ${dom.levers.length} levers`;
    });
    await check(`${width}: Goals (card open) axe 0`, async () => { const v = await axeViolations(page, '[data-category-goals]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await check(`${width}: Goals (card open) N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await wholePage(page, `stage3-goals-card-${width}.png`); shots.goals[width] = path.join(OUT, `stage3-goals-card-${width}.png`);

    await page.goto(`${h.BASE}/?business=${B}&tab=actions`);
    await page.waitForSelector('[data-today-count]', { timeout: 120000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await check(`${width}: Today - the lever group is the first group when the week has a lever (the real week: ${card?.lever ? card.lever.word : 'none'}), named after it; every row there says why`, async () => {
      const dom = await page.evaluate(() => ({ groups: [...document.querySelectorAll('[data-today-group]')].map(g => g.getAttribute('data-today-group')), lever: document.querySelector('[data-today-group="lever"]')?.textContent || null, rows: document.querySelectorAll('[data-today-row][data-kind="lever"]').length, whys: document.querySelectorAll('[data-today-why]').length }));
      if (card.lever) { if (dom.groups.includes('lever')) { assert.equal(dom.groups[0], 'lever'); assert.ok(dom.lever.includes(card.lever.word)); assert.ok(dom.whys >= dom.rows); } }
      else assert.ok(!dom.groups.includes('lever'));
      return card.lever ? `${dom.groups.includes('lever') ? `group shown · ${dom.rows} virtual rows · ${dom.whys} whys` : 'the lever lists no company, so the phone list hides the empty group'}` : 'no lever, no group';
    });
    await check(`${width}: Today axe 0`, async () => { const v = await axeViolations(page, '[data-today]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await check(`${width}: Today N2 0 px`, async () => { const px = (await overflow(page))[width]; n2[width] = Math.max(n2[width] ?? 0, px); assert.ok(px <= 0, `${px} px`); });
    await wholePage(page, `stage3-today-${width}.png`); shots.today[width] = path.join(OUT, `stage3-today-${width}.png`);
    await ctx.close();
  }

  // The Monday email: built from the real report + card, written to a file, rendered - never sent.
  const report = await import('../../api/sales/mondayReport.js');
  const { buildMondayEmail, SET_WEEK_URL } = await import('../../api/sales/teamEmails/mondayEmail.js');
  const r = await report.loadMondayReport(h.svc, B, {});
  const mail = buildMondayEmail(r.body, card);
  const file = path.join(OUT, 'stage3-monday-email.html');
  fs.writeFileSync(file, mail.html);
  await check('the Monday email carries the card read-only: one link to the card, no form or button, no address; the plain text says the same', async () => {
    assert.equal(mail.html.split(SET_WEEK_URL.replace(/&/g, '&amp;')).length - 1, 1);
    assert.ok(!/<form|<input|<button/.test(mail.html) && !mail.text.includes('@'));
    assert.ok(mail.text.includes('THE WEEK’S GOALS') && mail.text.includes(SET_WEEK_URL));
    return `card block: ${mail.card.last} rows last week · ${mail.card.this} this week · ${mail.card.levers} levers · subject "${mail.subject}"`;
  });
  for (const width of [1440, 390]) {
    const ctx = await h.context(width), page = await ctx.newPage();
    await page.goto(`file://${file}`);
    await check(`${width}: the email renders with no sideways scroll`, async () => { const px = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); assert.ok(px <= 0, `${px} px`); });
    await page.screenshot({ path: path.join(OUT, `stage3-monday-email-${width}.png`), fullPage: true }); pngs.push(`stage3-monday-email-${width}.png`); shots.email[width] = path.join(OUT, `stage3-monday-email-${width}.png`);
    await ctx.close();
  }
  const ctx = await h.context(1440), page = await ctx.newPage();
  for (const [name, s] of Object.entries(shots)) { await sidebyside(page, { board: s[1440], build: s[390], out: path.join(OUT, `stage3-sidebyside-${name}.png`), width: 700, boardLabel: `${name} · 1440`, buildLabel: `${name} · 390` }); pngs.push(`stage3-sidebyside-${name}.png`); }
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
