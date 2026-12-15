// targets-suggest-v1 - live on localhost as Jack over the real sales workspace: Settings › Plan's Suggested block
// against the API and the API against the stored rows, then ONE Scout ask.
//   caffeinate -i node scripts/verify/targets-suggest-v1.mjs [--free] [--cap <seconds>] [--paid <n>]
// DECLARED before it runs:
//   scope: 2 page loads (1440, 390) of Settings › Plan, about 40 data requests each · 3 service-key reads of
//          sales_weekly_targets (63 rows) · est. 90 s · cap 300 s (--cap)
//   PAID: --paid 1 = ONE ask ("what should my targets be this week") through POST /api/scout/ask: Claude <= 1 answer +
//          <= 2 plans. The suggestion read is timed for $0 first; over 5 s the ask is not made. --free asks nothing.
//   Apollo 0 · sends 0 · writes: the stored ask row and its usage rows only (kept). "Use this" is never clicked.
// PNGs: .screenshots/targets-suggest-v1/ · report: audits/targets-suggest-v1-live.txt
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { openLedger } from './lib/ledger.mjs';
import { watch } from './lib/watch.mjs';

const SPEC = 'targets-suggest-v1', STAGE = 'targets-suggest-v1';
const DECLARED_REQUESTS = 80;
const ASK = 'what should my targets be this week', READ_MAX_MS = 5000;
const ALLOW_POST = ['/api/scout/ask', '/api/scout/plan'];
const PAID_CALL_TYPES = ['scout_ask', 'scout_plan'];

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const FREE = process.argv.includes('--free'), CAP_S = arg('--cap', 300), PAID_CAP = FREE ? 0 : arg('--paid', 0);

const h = await readOnlyBrowser({ port: 3990, capMs: CAP_S * 1000, allowPost: FREE ? [] : ALLOW_POST });
const B = h.workspace.id, T0 = Date.now();
const WATCHED = ['sales_weekly_targets', 'sales_weekly_actuals', 'sales_weekly_events', 'sales_settings_events', { table: 'sales_scout_asks', where: q => q.eq('business_id', B) }];
const KEPT = { sales_scout_asks: 'the one stored ask, kept by rule' };
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const ledger = openLedger(path.join(OUT, 'ledger.json'), { cap: PAID_CAP });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0]}`); }
};
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
async function wholePage(page, file) {
  const size = page.viewportSize();
  const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map(e => e.scrollHeight - e.clientHeight)));
  await page.setViewportSize({ width: size.width, height: size.height + extra });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  await page.setViewportSize(size);
  pngs.push(path.join('.screenshots', SPEC, file));
}
const shown = v => (v == null ? '—' : (Math.round(Number(v) * 10) / 10).toLocaleString('en-US'));
const day = v => String(v || '').slice(0, 10);

say(`${STAGE} · declared: 2 page loads of Settings › Plan, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · paid cap ${PAID_CAP}${FREE ? ' (--free)' : ''} (1 ask = <= 1 answer + <= 2 plans) · Apollo 0 · "Use this" never clicked`);
let tables = null, api = null, readMs = null;
try {
  tables = await watch(h.svc, WATCHED);
  for (const width of [1440, 390]) {
    const ctx = await h.context(width);
    ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=settings&view=plan`);
    await page.waitForSelector('[data-suggested-targets] [data-row]', { timeout: 60000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});

    if (width === 1440) {
      await check('the API: GET goals/targets-suggest answers, timed (the read Scout\'s tool makes)', async () => {
        const t = Date.now();
        const r = await page.evaluate(async b => { const res = await fetch(`/api/sales/${b}/goals/targets-suggest`); return { status: res.status, body: await res.json() }; }, B);
        readMs = Date.now() - t;
        assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
        api = r.body;
        return `${readMs} ms · week of ${api.week_start} · ${api.order.length} measures · rates over ${api.rate_weeks} closed weeks ${api.window.from} to ${api.window.to}`;
      });
      await check('the API against the stored rows: the week\'s plan-file figures, the year goal and the weeks left', async () => {
        const { data: rows, error } = await h.svc.from('sales_weekly_targets').select('*').eq('business_id', B).order('week_start');
        assert.ifError(error);
        const row = rows.find(r => day(r.week_start) === api.week_start) || null, last = [...rows].reverse().find(r => r.lives_to_date != null) || null;
        assert.equal(api.target_row?.label ?? null, row?.label ?? null, 'the week\'s row');
        assert.equal(api.goal?.value ?? null, last ? Number(last.lives_to_date) : null, 'the year goal');
        assert.equal(api.weeks_left, last ? rows.filter(r => day(r.week_start) > api.week_start && day(r.week_start) <= day(last.week_start)).length : 0, 'weeks left');
        for (const k of api.order) if (k !== 'replies') assert.equal(api.measures[k].file, row && row[k] != null ? Number(row[k]) : null, `the plan file's ${k}`);
        const signed = api.measures.lives_signed_total;
        if (api.goal && api.weeks_left) assert.equal(signed.suggested, Math.round(Math.max(0, api.goal.value - api.covered) / api.weeks_left), 'remaining ÷ weeks left');
        const { data: settings } = await h.svc.from('sales_settings').select('scorecard_rate_weeks').eq('business_id', B).maybeSingle();
        assert.equal(api.rate_weeks, settings?.scorecard_rate_weeks ?? 8, 'the settings row');
        return `${rows.length} target rows · goal ${shown(api.goal?.value)} (${api.goal?.label}) − ${shown(api.covered)} to date = ${shown(api.remaining)} over ${api.weeks_left} weeks · rate weeks ${api.rate_weeks}`;
      });
      if (api) {
        say(`SUGGESTION TABLE · week of ${api.week_start} · the plan file's row ${api.target_row?.label ?? 'none'}`);
        for (const k of api.order) { const m = api.measures[k]; say(`  ${m.label} | this week's target ${m.file == null ? (m.file_text || '—') : shown(m.file)} | ${api.words.suggested} ${m.no_rate ? '—' : shown(m.suggested)} | ${api.words.today} ${m.no_rate ? '—' : shown(m.today.value)}${m.today.capacity ? ` (${m.today.capacity.text})` : ''} | ${m.no_rate ? 'no rate' : m.today.tag || '—'}`); }
        say(`  THE GAP: ${api.gap ? api.gap.text : 'none'}`);
        for (const k of api.order) { const m = api.measures[k]; if (m.today.arithmetic !== m.arithmetic) { say(`  ${m.label} · plan: ${m.arithmetic}`); say(`  ${m.label} · today: ${m.today.arithmetic}`); } }
      }
    }

    await check(`${width}: the Suggested block prints the API's two columns - this week's target, the plan-rate figure, today's-rate figure and tag; Use this only beside the first`, async () => {
      assert.ok(api, 'no API body');
      const ui = await page.$$eval('[data-suggested-targets] [data-row]', els => els.map(e => ({ key: e.dataset.row, file: e.querySelector('[data-row-file]').textContent, suggested: e.querySelector('[data-row-suggested]').textContent, today: e.querySelector('[data-row-today]').textContent, todayButtons: e.querySelectorAll('[data-row-today] button').length, use: [...e.querySelectorAll('button')].some(b => b.textContent === 'Use this') })));
      assert.deepEqual(ui.map(r => r.key), api.order);
      for (const r of ui) {
        const m = api.measures[r.key];
        assert.equal(r.file, `${m.no_rate ? 'no rate · ' : ''}this week’s target ${m.file == null ? 'not set' : shown(m.file)}`, r.key);
        assert.equal(r.suggested, `At the plan file’s rates${m.no_rate ? '—' : shown(m.suggested)}`, r.key);
        assert.equal(r.today, m.no_rate ? 'What today’s rates imply—' : `What today’s rates imply${shown(m.today.value)}${[m.today.tag || (m.today.value == null ? 'not suggested' : 'the year goal'), m.today.capacity?.text].filter(Boolean).join(' · ')}`, r.key);
        assert.equal(r.todayButtons, 0, `${r.key}: today's column has no button`);
        assert.equal(r.use, !!api.target_row && !!m.column && m.suggested != null && m.suggested !== m.file, `${r.key}: Use this`);
      }
      const cap = api.measures.emails_delivered.today.capacity;
      return `${ui.length} rows · Use this on ${ui.filter(r => r.use).length} (not clicked) · emails today ${cap ? cap.text : 'within capacity'}`;
    });
    await check(`${width}: why opens both arithmetics`, async () => {
      const key = api.order.find(k => api.measures[k].today.arithmetic !== api.measures[k].arithmetic) || api.order[1], m = api.measures[key];
      await page.click(`[data-suggested-targets] [data-row="${key}"] button[aria-haspopup="dialog"]`);
      if (m.today.arithmetic === m.arithmetic) assert.equal(await page.textContent(`[data-suggest-why="${key}"]`), m.arithmetic);
      else {
        assert.equal(await page.textContent(`[data-suggest-why="${key}"] [data-why-plan]`), m.arithmetic);
        assert.equal(await page.textContent(`[data-suggest-why="${key}"] [data-why-today]`), `${m.today.arithmetic}${m.today.capacity ? ` · ${m.today.capacity.text}` : ''}`);
      }
      await page.keyboard.press('Escape');
      return `${key}: ${m.arithmetic.slice(0, 90)} | ${m.today.arithmetic.slice(0, 90)}`;
    });
    await check(`${width}: axe 0`, async () => { const v = await axeViolations(page, '[data-suggested-targets]'); violations += v.length; assert.equal(v.length, 0, v.join(' | ')); });
    await check(`${width}: N2 0 px`, async () => { n2[width] = (await overflow(page))[width]; assert.ok(n2[width] <= 0, `${n2[width]} px`); });
    await wholePage(page, `${STAGE}-${width}.png`);

    if (width === 1440 && !FREE) {
      await check(`Scout: "${ASK}" answers from targets_suggest and alters no figure`, async () => {
        assert.ok(readMs != null && readMs <= READ_MAX_MS, `the $0 read took ${readMs} ms (over ${READ_MAX_MS}): not asked`);
        const field = page.getByRole('combobox', { name: 'Search or ask Scout' });
        const r = await ledger.ask(ASK, async () => {
          await field.click(); await field.fill(ASK); await page.waitForTimeout(400);
          const [res] = await Promise.all([page.waitForResponse(x => x.url().endsWith('/api/scout/ask'), { timeout: 120000 }), field.press('Enter')]);
          return { status: res.status(), body: await res.json() };
        });
        if (r.skipped) return 'already asked by an earlier run (the ledger): not asked again';
        assert.ok(!r.capped, 'HARD CAP reached - not asked');
        const { status, body } = r.value;
        assert.equal(status, 200, JSON.stringify(body).slice(0, 200));
        const picked = (body.context_stats?.plan || []).map(p => p.tool);
        assert.ok(picked.includes('targets_suggest'), `tools picked: ${picked.join(', ') || 'none'}`);
        const known = new Set(JSON.stringify(api).match(/\d[\d,]*(?:\.\d+)?/g).map(x => x.replace(/,/g, '')));
        const strange = (String(body.summary || '').match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g) || []).filter(x => !known.has(x.replace(/,/g, '')));
        assert.deepEqual(strange, [], 'a figure in the answer that no line carries');
        await page.waitForTimeout(1500);
        assert.equal(await page.getByRole('button', { name: 'Use this' }).count() - await page.locator('[data-suggested-targets] button', { hasText: 'Use this' }).count(), 0, 'Scout offers no Use button');
        await wholePage(page, `${STAGE}-scout-ask.png`);
        say(`  ANSWER (first 60 words): ${String(body.summary || '').split(/\s+/).filter(Boolean).slice(0, 60).join(' ')}`);
        return `HTTP 200 · tools ${picked.join(', ')} · plan calls ${body.usage?.plan_calls ?? '?'} · $${Number(body.usage?.cost_usd || 0).toFixed(4)}`;
      });
    }
    await ctx.close();
  }
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const spent = await ledger.spent(h.svc, { userId: h.owner.userId, callTypes: PAID_CALL_TYPES });
const moved = tables ? await tables.done({ kept: KEPT }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say(`${ledger.line(spent)} · usage rows since the ledger began: ${spent.calls}`);
say(moved.tables);
say(moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
