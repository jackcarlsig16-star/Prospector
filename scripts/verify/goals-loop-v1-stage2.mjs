// goals-loop-v1 Stage 2 - the regenerator and the goal settings, live on localhost as Jack.
//   caffeinate -i node scripts/verify/goals-loop-v1-stage2.mjs [--free] [--cap <seconds>]
// DECLARED before it runs:
//   scope  PART A (writes, a temp workspace only, the real database so the real CHECKs answer): no settings -> 0
//          rows; an INVENTED settings file (never the plan's figures) with three channels through plan -> act; the
//          regeneration (about 50 weeks x 10 targets + the channel rows, all 'formula'); a typed figure standing and
//          an imported one giving way; one setting changed -> only its cells from this week on; the save-triggered
//          run; Undo of the regeneration and of the import. One temp workspace ("ZZ GL2 ..."): about 400 requests.
//          Deleted at the end (ON DELETE CASCADE), also on abort. Every non-GET that does not name the temp
//          workspace is refused at the fetch seam.
//          PART B (read-only, the real sales workspace): the regeneration ASKED, never applied (0 cells, every
//          missing key named, no event); Home › Overview's "to date" row with ramp weeks in and out, off ONE read
//          set; Settings › Plan at 1440 and 390 (2 page loads, about 60 data requests). est. 4 min, cap 420 s.
//   PAID   0 Claude calls · Apollo 0 (the local server has no key) · sends 0
// PNGs: .screenshots/goals-loop-v1/ · report: audits/goals-loop-v1-stage2-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'goals-loop-v1', STAGE = 'goals-loop-v1-stage2';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
delete process.env.ANTHROPIC_API_KEY;
const DECLARED_REQUESTS = 60, DECLARED_WRITES = 400;
const WATCHED = ['sales_goal_settings', 'sales_goal_setting_events', 'sales_weekly_targets', 'sales_weekly_actuals', 'sales_weekly_events', 'sales_category_weekly_targets', 'sales_channels', 'sales_channel_events', 'sales_settings_events'];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 420), T0 = Date.now();
const OUT = path.join(ROOT, '.screenshots', SPEC), REPORT = path.join(ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n').slice(0, 3).join(' ')}`); }
};
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
say(`${STAGE} · declared: a temp workspace for about ${DECLARED_WRITES} requests · 2 page loads, about ${DECLARED_REQUESTS} data requests + one read set in node · cap ${CAP_S} s · paid 0 · Apollo 0`);

// ── PART A: a temp workspace on the real database ───────────────────────────────────────────────────────────────────
const supaHost = new URL(process.env.SUPABASE_URL).host, MARK = 'ZZ GL2 ';
const realFetch = globalThis.fetch, temp = { id: null }, net = { writes: 0, all: 0 };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase();
  if (url.host !== supaHost) throw new Error(`guard: refused ${method} ${url.host}${url.pathname}`);
  if (++net.all === DECLARED_WRITES * 3) say(`WARNING: ${net.all} database requests = 3x the declared ${DECLARED_WRITES}`);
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
const engine = await import('../../api/sales/goalsEngine.js');
const gs = await import('../../api/sales/goalSettings.js');
const wt = await import('../../api/sales/weeklyTargets.js');
const { mondayOf, addDays } = await import('../../src/utils/weeklyTargets.js');
const { yearToDate } = await import('../../src/utils/yearToDate.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const today = laDateString(new Date()), open = mondayOf(today);
const TEMP_TABLES = ['sales_goal_settings', 'sales_goal_setting_events', 'sales_weekly_targets', 'sales_weekly_events', 'sales_category_weekly_targets', 'sales_channels', 'sales_channel_events', 'sales_settings', 'sales_settings_events'];
let tempLeft = null;
try {
  const tag = `${MARK}${Date.now().toString(36)}`;
  temp.id = must(await svcA.from('businesses').insert({ name: tag, website_url: 'https://example.com', color: '#777777', owner_email: `${tag.replace(/\s+/g, '-').toLowerCase()}@example.com`, access_code: tag, features: { goals_sales: true } }).select('id').single()).id;
  const T = temp.id, W1 = addDays(open, -14), week = no => addDays(W1, 7 * (no - 1));
  // The real clock throughout: the save-triggered run stamps its own event, and Undo goes by the latest.
  const now = () => Date.now();
  // INVENTED figures: the plan starts two weeks ago, so this week is W3.
  const FILE = `count_lives_from: ${W1}
ramp_start: ${addDays(W1, -21)}
quarter_added_lives: [1300, 2600, 3900, 5200]
direct_total: 5000
q1_all_direct: true
in_quarter_shape: {start: 0.5, end: 1.5}
senders: 3
email_cap: 10
email_cap_after: 20
after_date: ${week(5)}
meetings: {dec: 1, q1_start: 2, q1_end: 8, q2: 9, q3: 10, q4: 11}
reply_rate: 0.02            # basis: an invented rate
close_rate: 0.25            # basis: plan assumption, an invented one
sign_lag_weeks: 4
qualified_per_week: 3
partners_target_q: [1, 2, 3, 4]
channels:
  zz_alpha: {name: ZZ Alpha, kind: partner, lives_target: 2600, meetings_per_week: 1.5, owner: Nobody}
  zz_beta:  {name: ZZ Beta, kind: partner, share: 50, status: proposed, eoy_goal_count: 3, eoy_goal_label: invented things}
  zz_sub:   {name: ZZ Sub, kind: partner, parent: zz_beta}
`;
  const targets = async () => must(await svcA.from('sales_weekly_targets').select('*').eq('business_id', T).order('week_start'));
  const channelRows = async () => must(await svcA.from('sales_category_weekly_targets').select('*').eq('business_id', T));
  const count = async (table, build = q => q) => (await build(svcA.from(table).select('id', { count: 'exact', head: true }).eq('business_id', T))).count;
  const regen = (extra = {}) => engine.regenerate(svcA, { businessId: T, apply: true, now: now(), ...extra });

  await check('temp: nothing typed - regenerate writes 0 rows, files no event and names what is missing', async () => {
    const r = await regen();
    assert.deepEqual([r.status, r.body.applied, r.body.cells, await count('sales_weekly_targets'), await count('sales_weekly_events')], [200, false, 0, 0, 0]);
    assert.deepEqual(r.body.missing.weeks, ['count_lives_from', 'ramp_start']);
    assert.deepEqual(r.body.missing.emails_delivered, ['senders', 'email_cap']);
    return `${r.body.missing_keys.length} keys named`;
  });

  let imported = null;
  await check('temp: the invented settings file - plan lists every key and the three channels and writes nothing; act writes them under one batch id + ONE settings_import event', async () => {
    const plan = await gs.planImport(svcA, { businessId: T, body: { yaml: FILE, filename: 'invented.yaml' } });
    assert.equal(plan.status, 200, plan.body.error);
    assert.deepEqual([plan.body.keys, plan.body.channels.length, await count('sales_goal_settings'), await count('sales_channels')], [22, 3, 0, 0]);
    assert.deepEqual(plan.body.notes, ['ZZ Alpha: owner not matched (Nobody), left empty']);
    imported = await gs.actImport(svcA, { businessId: T, userId: null, body: plan.body.confirm, now: now() });
    assert.equal(imported.status, 200, imported.body.error);
    const events = must(await svcA.from('sales_goal_setting_events').select('batch_id, kind').eq('business_id', T));
    assert.deepEqual([await count('sales_goal_settings'), events.length, new Set(events.map(e => e.batch_id)).size, await count('sales_weekly_events', q => q.eq('kind', 'settings_import')), await count('sales_channels')], [18, 18, 1, 1, 3]);
    const ch = must(await svcA.from('sales_channels').select('key, status, parent_key, share, eoy_goal_count').eq('business_id', T).order('key'));
    assert.deepEqual(ch, [{ key: 'ch_zz_alpha', status: 'planned', parent_key: null, share: null, eoy_goal_count: null }, { key: 'ch_zz_beta', status: 'proposed', parent_key: null, share: 0.5, eoy_goal_count: 3 }, { key: 'ch_zz_sub', status: 'planned', parent_key: 'ch_zz_beta', share: null, eoy_goal_count: null }]);
    return `${imported.body.done}`;
  });

  let first = null;
  await check('temp: regenerate - the expected weeks x measures, every cell marked formula, this week on; one regenerate event; the channel rows formula too', async () => {
    first = await regen();
    assert.equal(first.status, 200, first.body.error);
    const rows = await targets();
    assert.deepEqual([first.body.applied, first.body.weeks, first.body.new_weeks, rows.length, rows[0].week_start, rows[0].label, rows[49].label], [true, 50, 50, 50, open, 'W3', 'W52']);
    assert.equal(first.body.measures.length, 10);
    assert.deepEqual(first.body.missing_keys, []);
    assert.ok(rows.every(r => r.phase === 'plan' && Object.values(r.sources).every(s => s === 'formula') && Object.keys(r.sources).length >= 8));
    assert.deepEqual([Number(rows[0].emails_delivered), Number(rows[2].emails_delivered), Number(rows[0].first_meetings), Number(rows[0].replies_target), Number(rows[49].lives_to_date), Number(rows[49].strategic_partners_to_date)], [150, 300, 3, 3, 13000, 10]);
    const q2 = rows.filter(r => r.label === 'W14' || (Number(r.label.slice(1)) > 13 && Number(r.label.slice(1)) <= 26));
    assert.equal(q2.reduce((s, r) => s + Number(r.lives_signed_total), 0), 2600);
    const ch = await channelRows();
    assert.ok(ch.length === first.body.channel_rows.written && ch.every(r => r.source === 'formula' && r.basis));
    assert.equal(ch.filter(r => r.vertical_key === 'ch_zz_beta' && r.measure === 'lives').length, 50);
    assert.equal(await count('sales_weekly_events', q => q.eq('kind', 'regenerate')), 1);
    return `${first.body.cells} targets in ${first.body.weeks} weeks · ${ch.length} channel rows · the real CHECKs took 'formula' and the basis`;
  });

  await check('temp: a typed figure stands, an imported one gives way to the formula (R5), an earlier week is never rewritten', async () => {
    const before = await targets(), w10 = before.find(r => r.label === 'W10'), w11 = before.find(r => r.label === 'W11');
    must(await svcA.from('sales_weekly_targets').update({ first_meetings: 99, sources: { ...w10.sources, first_meetings: 'typed' } }).eq('business_id', T).eq('id', w10.id).select('id'));
    const { lives_signed_total: _gone, ...rest } = w11.sources;
    must(await svcA.from('sales_weekly_targets').update({ lives_signed_total: 1, sources: rest }).eq('business_id', T).eq('id', w11.id).select('id'));
    must(await svcA.from('sales_weekly_targets').insert({ business_id: T, week_start: week(2), label: 'W2', quarter: 'Q1', phase: 'plan', first_meetings: 1, sources: { first_meetings: 'formula' }, basis: {} }).select('id'));
    const r = await regen();
    assert.equal(r.status, 200, r.body.error);
    const rows = await targets(), of = l => rows.find(x => x.label === l);
    assert.deepEqual([Number(of('W10').first_meetings), of('W10').sources.first_meetings, Number(of('W11').lives_signed_total), of('W11').sources.lives_signed_total, Number(of('W2').first_meetings)], [99, 'typed', Number(w11.lives_signed_total), 'formula', 1]);
    assert.equal(Number(of('W14').signed_employers_target), Math.round(99 * 0.25 * 10) / 10);
    return `W10 typed 99 kept and carried into W14's signed employers · W11 back to ${Number(w11.lives_signed_total)} · W2 untouched`;
  });

  let second = null;
  await check('temp: one setting saved (Q3 first meetings 10 -> 20) and the save-triggered run (R3) - ONE event naming the key, only its cells move', async () => {
    const before = new Map((await targets()).map(r => [r.week_start, r]));
    const saved = await gs.saveGoalSetting(svcA, { businessId: T, userId: null, body: { key: 'meetings_q3', value: 20, basis: 'an invented change' }, now: now() });
    assert.equal(saved.body.applied, true, saved.body.error);
    second = await engine.regenerateSoon(T, { trigger: 'meetings_q3', supabase: svcA, wait: 50 });
    assert.equal(second.status, 200, second.body?.error);
    assert.deepEqual([second.body.measures, second.body.weeks], [['first_meetings', 'signed_employers_target'], 17]);
    const rows = await targets(), moved = rows.filter(r => engine.FORMULA_COLUMNS.some(c => Number(r[c] ?? -1) !== Number(before.get(r.week_start)?.[c] ?? -1)));
    assert.ok(moved.every(r => r.week_start >= open) && moved.length === 17);
    const ev = must(await svcA.from('sales_weekly_events').select('detail').eq('business_id', T).eq('id', second.body.event.id).single());
    assert.deepEqual(ev.detail.triggers, ['meetings_q3']);
    return `${second.body.cells} cells in ${moved.length} weeks (${moved[0].label} to ${moved[moved.length - 1].label})`;
  });

  await check('temp: Undo - the latest regeneration goes back; the import goes back as one (18 keys, the 4 scorecard inputs, 3 channels archived)', async () => {
    const undone = await engine.undoRegenerate(svcA, { businessId: T, userId: null, eventId: second.body.event.id, now: now() });
    assert.equal(undone.status, 200, undone.body.error);
    assert.equal(Number((await targets()).find(r => r.label === 'W30').first_meetings), 10);
    assert.equal((await engine.undoRegenerate(svcA, { businessId: T, userId: null, eventId: first.body.event.id, now: now() })).status, 409);
    const back = await gs.undoGoalSetting(svcA, { businessId: T, userId: null, eventId: must(await svcA.from('sales_goal_setting_events').select('id').eq('business_id', T).is('batch_id', null).eq('kind', 'set').single()).id, now: now() });
    assert.equal(back.status, 200, back.body.error);
    const all = await gs.undoImport(svcA, { businessId: T, userId: null, eventId: imported.body.event.id, now: now() });
    assert.equal(all.status, 200, all.body.error);
    const left = must(await svcA.from('sales_goal_settings').select('key, value').eq('business_id', T)), card = must(await svcA.from('sales_settings').select('scorecard_people_sending, scorecard_email_cap, scorecard_email_cap_after, scorecard_email_cap_after_date').eq('business_id', T).maybeSingle());
    assert.deepEqual([left.filter(r => r.value != null).length, Object.values(card || {}).filter(v => v != null).length, await count('sales_channels', q => q.is('archived_at', null))], [0, 0, 0]);
    return `${all.body.keys} keys and ${all.body.channels} channels put back`;
  });

  await removeTemp();
  tempLeft = (await Promise.all(TEMP_TABLES.map(t => svcA.from(t).select('*', { count: 'exact', head: true }).eq('business_id', T).then(r => r.count || 0)))).reduce((s, x) => s + x, 0);
} catch (e) { results.push(false); say(`FAIL part A - ${e.message}`); await removeTemp().catch(() => {}); }
// Part B is read-only by its own means (the browser refuses writes; node only asks): a GET-only seam from here on.
globalThis.fetch = (input, init = {}) => { const url = new URL(typeof input === 'string' ? input : input.url), method = (init.method || 'GET').toUpperCase(); if (url.host === supaHost && !['GET', 'HEAD'].includes(method) && !url.pathname.startsWith('/auth/v1/') && !/\/(profiles|auth_events)$/.test(url.pathname)) throw new Error(`guard: refused write ${method} ${url.pathname} (part B is read-only)`); return realFetch(input, init); };
say(`part A: ${net.writes} writes of ${net.all} database requests (declared about ${DECLARED_WRITES}), every write inside the temp workspace · rows left behind: ${tempLeft ?? 'not counted'}`);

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
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 }));
let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  await check('real workspace: regenerate ASKED, not applied - 0 cells, 0 weeks, every missing key named, no event filed', async () => {
    const typed = must(await h.svc.from('sales_goal_settings').select('key').eq('business_id', B)).length;
    const r = await engine.regenerate(h.svc, { businessId: B });
    assert.equal(r.status, 200, r.body.error);
    say(`  goal settings typed: ${typed} · would write: ${r.body.cells} cells in ${r.body.weeks} weeks, ${r.body.channel_rows.written} channel rows`);
    say(`  missing (${r.body.missing_keys.length}): ${r.body.missing_keys.join(', ')}`);
    for (const line of r.body.notes) say(`  note: ${line}`);
    if (typed === 0) assert.deepEqual([r.body.cells, r.body.weeks, r.body.channel_rows.written, r.body.unchanged], [0, 0, 0, true]);
    assert.equal((await h.svc.from('sales_weekly_events').select('id', { count: 'exact', head: true }).eq('business_id', B).eq('kind', 'regenerate')).count, 0);
    return typed === 0 ? `0 rows · ${r.body.missing_keys.length} keys named` : `${typed} settings are typed now, so the 0-row expectation no longer applies; nothing was applied`;
  });
  await check('real workspace: Home › Overview "to date", ramp weeks in (before) and out (after) - one read set', async () => {
    const { loadMondayReport } = await import('../../api/sales/mondayReport.js');
    const [report, targets, actuals] = await Promise.all([loadMondayReport(h.svc, B, { home: true }), wt.targetRows(h.svc, B), wt.actualRows(h.svc, B)]);
    assert.equal(report.status, 200, report.body.error);
    const after = report.body.to_date, before = yearToDate({ targets: targets.map(t => ({ ...t, phase: null, label: t.label === 'Ramp' ? 'W1' : t.label })), actuals, thisWeek: report.body.this_week, current: open, settings: report.body.settings });
    say(`  running week ${open} (${targets.find(t => String(t.week_start).slice(0, 10) === open)?.label || 'no row'})`);
    for (const g of after.gauges) { const b = before.gauges.find(x => x.key === g.key); say(`  ${g.short}: before ${n(b.actual)} / ${n(b.target)}${b.weeks != null ? ` (${b.weeks} wk)` : ''} -> after ${n(g.actual)} / ${n(g.target)}${g.weeks != null ? ` (${g.weeks} wk)` : ''}`); }
    return 'printed above';
  });
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=settings&view=plan`);
    await page.waitForSelector('[data-goal-settings] [data-row]', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await check(`${width}: Settings › Plan › Goal settings - 31 rows, the four scorecard inputs, the owner's two buttons; the page's values = the GET`, async () => {
      const api = await page.evaluate(async url => (await fetch(url)).json(), `/api/sales/${B}/goals/goal-settings`);
      const dom = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-goal-settings] [data-row]').length, set: [...document.querySelectorAll('[data-goal-settings] [data-row]')].filter(r => !/not set/.test(r.querySelector('[data-row-changed]').textContent)).length, inputs: document.querySelectorAll('[data-scorecard-input]').length, buttons: [!!document.querySelector('[data-regenerate]'), !!document.querySelector('[data-import-settings]')], words: document.querySelector('[data-goal-settings]').innerText.split(/\s+/).filter(Boolean).length }));
      assert.deepEqual([dom.rows, dom.set, dom.inputs, dom.buttons], [31, api.rows.filter(r => r.value != null).length, 4, [true, true]]);
      return `${dom.set} of 31 set · ${dom.words} words on the card`;
    });
    await check(`${width}: axe 0 on the card`, async () => { const v = await axeViolations(page, '[data-goal-settings]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await check(`${width}: Channels list still renders beside it`, async () => { assert.ok(await page.$('[data-channels-settings]')); });
    await wholePage(page, `stage2-settings-plan-${width}.png`);
    await ctx.close();
  }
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
