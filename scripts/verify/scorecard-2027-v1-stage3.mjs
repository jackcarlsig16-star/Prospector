// scorecard-2027-v1 Stage 3 - live on localhost as Jack over the real HomeLover data. READ-ONLY unless a flag is given.
// The Monday report's body for the closed week and for the week of Dec 7 (gauges against the gauges route's own body;
// the decision against the row; the engine rows against the meeting reader and the settings rows; the red runs against
// the Needs-attention read), Home › Overview's "This week vs target" panel at 1440 and 390 (ONE monday read a page
// load; every row against that body; axe 0 on the panel, N2 0 px; the decision field opened, typed in, cancelled -
// never saved), the Needs-attention row on a FIXTURE (the attention answer with two red weeks injected in the
// browser; "Name a fix" opens Quick capture with the gauge named; nothing saved), Settings › Team emails' Monday
// report row (Off), the email built from the body (no send), amendment 3 on the daily row.
//   --write  ONE POST goals/weekly-targets/write-now { week: 2026-11-30, confirm, only: [new_employers_reached] }: the
//     ninth row for the week of Nov 30 and ONE write_actuals event, both KEPT (declared in the go). The week's other
//     rows are snapshotted before and compared after (value, source, read_at, updated_at). Ledgered: a second run
//     writes nothing.
//   --send   ONE POST goals/team-emails/test { kind: monday, week: 2026-12-07 } on PROD (the local server holds no
//     Microsoft keys), after a read-only preflight there (the route is served, the switch is OFF, the sender is ready
//     and is the signed-in owner). Ledgered BEFORE it is made; a second run sends nothing. Writes ONE
//     sales_team_email_sends row (kind monday, test true) - kept, it is the send log. One mail, to the sender's mailbox.
// 0 Claude, 0 Apollo (the local server has no Apollo key).
// DECLARED: 4 page loads (Home 1440 + 390, Home with the attention fixture, Settings › Team emails); about 8 funnel
// read sets (2 pages x gauges + monday, 3 direct monday / gauges reads, 1 for --write), each about 50 server-side
// SELECTs; about 200 browser data requests; est. 200 s; cap 290 s; warn at 3x, stop at 10x.
// PNGs: .screenshots/scorecard-2027-v1/stage3/.   Needs `npm run build` first.
// Usage: caffeinate -dimsu node scripts/verify/scorecard-2027-v1-stage3.mjs [--write] [--send]
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const WRITE = process.argv.includes('--write'), SEND = process.argv.includes('--send');
const DECLARED = 200, THIS = '2026-12-07', LAST = '2026-11-30', NINTH = 'new_employers_reached';
const h = await readOnlyBrowser({ port: 3992, capMs: 290000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { ORIGIN } = await import('../../api/sales/teamEmails/format.js');
const { buildMondayEmail } = await import('../../api/sales/teamEmails/mondayEmail.js');
const { scorecardRow } = await import('../../api/sales/teamEmails/scorecardBlock.js');
const { closedWeekStart } = await import('../../src/utils/weeklyTargets.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'scorecard-2027-v1', 'stage3');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const WRITE_LEDGER = path.join(OUT, 'write-ledger.json'), SEND_LEDGER = path.join(OUT, 'send-ledger.json');
const readJson = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
const ADDRESS = /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i;
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const at = base => async (p, method = 'GET', body = null) => { const r = await fetch(`${base}/api/sales/${B}/goals${p}`, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const local = at(h.BASE), prod = at(ORIGIN);
const WATCHED = ['sales_weekly_targets', 'sales_weekly_actuals', 'sales_weekly_events', 'sales_week_goals', 'sales_team_email_sends'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const num = n => (n == null ? '—' : (Math.round(Number(n) * 10) / 10).toLocaleString('en-US'));
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), CLOSED = closedWeekStart(today);
let total = 0, sends = 0, wrote = { [NINTH]: 0, events: 0 };
const watch = ctx => ctx.on('request', req => {
  const u = new URL(req.url());
  if ((u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST) {
    total++; if (total === DECLARED * 3) console.log(`WARNING: ${total} data requests, 3x the declared ${DECLARED}`);
    if (total > DECLARED * 10) throw new Error('STOP: 10x the declared requests');
  }
});
const settle = async (page, ms = 1200) => { await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(ms); };
async function a11y(page, name, scope) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ content: AXE });
  const r = await page.evaluate(async sel => ({ v: (await window.axe.run({ include: [[sel]] }, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: document.documentElement.scrollWidth - window.innerWidth }), scope);
  ok(`${name}: axe 0 (colour-contrast included)`, r.v.length === 0, r.v.join(' | '));
  ok(`${name}: N2 0 px`, r.n2 <= 0, `${r.n2} px`);
}

let before = null;
try {
  before = await counts();
  console.log(`mode: ${[WRITE && 'write (the ninth row, Nov 30)', SEND && 'send (one test, prod)'].filter(Boolean).join(' + ') || 'read-only'} · today ${today} · closed week ${CLOSED}`);
  console.log(`before: ${WATCHED.map(t => `${t} ${before[t]}`).join(' · ')}`);

  // ── A. the report body, the closed week ──────────────────────────────────────────────────────────────
  const rep = await local('/weekly-targets/monday'), gau = await local('/weekly-targets/gauges');
  ok(`GET weekly-targets/monday = ${rep.status}: week ${rep.body?.week_start} · closed ${rep.body?.closed}`, rep.status === 200 && rep.body.week_start === CLOSED && rep.body.closed === true && rep.body.can_decide === true);
  const r = rep.body, lastWeek = gau.body.last;
  const fig = g => `${g.key} ${num(g.actual)}/${num(g.target)} ${g.colour}`;
  ok('the six gauges are the gauges route\'s closed week, cell for cell', lastWeek.week_start === r.week_start && r.gauges.length === 6 && r.gauges.every((g, i) => fig(g) === fig(lastWeek.gauges[i])), r.gauges.map(fig).join(' · '));
  ok('nine measures, the ninth named', r.measures.length === 9 && r.measures[8].measure === NINTH, r.measures.map(m => `${m.label} ${m.value == null ? m.text || '—' : num(m.value)} (${m.from})`).join(' · '));
  const { data: trow } = await svc.from('sales_weekly_targets').select('label, first_meetings, high_intent_lives, emails_delivered, fortune500_reached, strategic_partners_to_date, lives_to_date, decision_text, decision_at').eq('business_id', B).eq('week_start', r.week_start).maybeSingle();
  const anyTarget = !!trow && ['first_meetings', 'high_intent_lives', 'emails_delivered', 'fortune500_reached', 'strategic_partners_to_date', 'lives_to_date'].some(k => trow[k] != null);
  ok(`has_target = whether the week's row sets one (row ${trow?.label || 'none'})`, r.has_target === anyTarget, `has_target ${r.has_target}`);
  ok('the decision is the row\'s', (r.decision.text ?? null) === (trow?.decision_text ?? null) && r.decision.has_row === !!trow, `"${r.decision.text || 'none typed'}"`);
  ok('the bottleneck = the first red gauge left to right (none without a target)', (r.bottleneck?.key ?? null) === (r.has_target ? r.gauges.find(g => g.colour === 'red')?.key ?? null : null), r.bottleneck?.line || 'none');
  const { data: srow } = await svc.from('sales_settings').select('scorecard_engine_target_visitors, scorecard_engine_target_outbound, scorecard_engine_target_partners, scorecard_red_weeks').eq('business_id', B).maybeSingle();
  const want = { visitor: srow?.scorecard_engine_target_visitors ?? 3, outbound: srow?.scorecard_engine_target_outbound ?? 1.5, partner: srow?.scorecard_engine_target_partners ?? 1.5 };
  ok('engine targets = the settings rows (NULL = 3 · 1.5 · 1.5)', ['visitor', 'outbound', 'partner'].every(k => r.engines.find(e => e.key === k)?.target === Number(want[k])) && r.engines.find(e => e.key === 'warm')?.target == null, r.engines.map(e => `${e.word} ${num(e.meetings)}${e.target == null ? '' : `/${num(e.target)}`} · ${num(e.sent)} sent · ${num(e.replied)} replied`).join(' | '));
  const g3 = r.measures.find(m => m.measure === 'emails_delivered');
  const sentAll = r.engines.reduce((t, e) => t + e.sent, 0);
  console.log(`    sent by engine ${num(sentAll)} vs Emails delivered ${num(g3.value)} (${g3.from}; the difference is mail to companies with no record key or delivered after the week was written)`);
  ok('red runs: the settings row\'s weeks, closed weeks only', r.red_weeks === (srow?.scorecard_red_weeks ?? 2) && r.red_through === CLOSED, `${r.red_weeks} weeks through ${r.red_through} · ${r.red.map(x => x.line).join(' · ') || 'none red'}`);
  const att = await local('/attention');
  ok('Needs attention carries the same red items (stored rows only)', att.status === 200 && Array.isArray(att.body.scorecard_red) && att.body.scorecard_red.map(x => x.key).join() === r.red.map(x => x.key).join(), `${att.body.scorecard_red?.length} item(s) · n ${att.body.n}`);

  // ── B. the week of Dec 7 (the report the test send carries) ─────────────────────────────────────────
  const wk = await local(`/weekly-targets/monday?week=${THIS}`);
  ok(`GET monday?week=${THIS} = ${wk.status}`, wk.status === 200 && wk.body.week_start === THIS, `closed ${wk.body?.closed} · has_target ${wk.body?.has_target} · ${wk.body?.meetings} first meeting(s) · bottleneck ${wk.body?.bottleneck?.line || 'none'}`);
  const mail = buildMondayEmail(wk.body), mailLast = buildMondayEmail(r);
  ok('the email for the week of Dec 7 builds, holds no address, and prints gauges only with a target set', !ADDRESS.test(mail.text) && !ADDRESS.test(mail.subject) && mail.gauges === (wk.body.has_target ? 6 : 0) && mailLast.gauges === (r.has_target ? 6 : 0), `"${mail.subject}" · ${mail.text.length} chars`);
  console.log(mail.text.split('\n').map(l => `    | ${l}`).join('\n'));
  const row = scorecardRow(gau.body);
  const setEither = [...gau.body.gauges, ...lastWeek.gauges].some(g => g.target != null);
  ok('amendment 3: the daily row prints only when a target is set in either week', !!row === setEither, row ? 'printed' : 'not printed (no target set this week or last)');
  ok('a week that has not started is refused', (await local('/weekly-targets/monday?week=2027-01-04')).status === 400);

  // ── C. Home › Overview, the panel ────────────────────────────────────────────────────────────────────
  for (const width of [1440, 390]) {
    const ctx = await h.context(width, width < 900 ? { height: 1700 } : {}); watch(ctx);
    const page = await ctx.newPage();
    const reads = [];
    page.on('response', async res => { if (new URL(res.url()).pathname === `/api/sales/${B}/goals/weekly-targets/monday`) reads.push(await res.json().catch(() => null)); });
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
    await page.waitForSelector('[data-monday-panel] [data-monday-decision]', { timeout: 90000 });
    await settle(page);
    ok(`${width}: the panel made ONE monday read`, reads.length === 1, `${reads.length} reads`);
    const b = reads[0];
    const order = await page.evaluate(() => { const s = document.querySelector('[data-targets-strip]'), m = document.querySelector('[data-monday-panel]'); return !!s && !!m && !!(s.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING); });
    ok(`${width}: the panel sits under the 2027 targets strip`, order);
    const rows = await page.locator('[data-monday-panel] [data-engine]').evaluateAll(list => list.map(e => ({ key: e.dataset.engine, colour: e.dataset.colour, text: e.textContent })));
    ok(`${width}: the engine rows are the body's`, rows.length === b.engines.length && rows.every((x, i) => x.key === b.engines[i].key && x.colour === b.engines[i].colour && x.text.includes(`${num(b.engines[i].sent)} sent`)), rows.map(x => `${x.key} ${x.colour}`).join(' · '));
    const neck = await page.locator('[data-monday-bottleneck]').getAttribute('data-monday-bottleneck');
    ok(`${width}: the bottleneck is the body's`, neck === (b.bottleneck?.key || 'none'), neck);
    const dec = await page.locator('[data-monday-decision]').getAttribute('data-monday-decision');
    ok(`${width}: the decision line is the body's`, dec === (b.decision.text ? 'typed' : 'none'), dec);
    await a11y(page, `panel ${width}`, '[data-monday-panel]');
    await page.locator('[data-monday-panel]').screenshot({ path: path.join(OUT, `panel-${width}.png`) });
    if (width === 1440) {
      const open = page.locator('[data-monday-decision] button');
      if (b.decision.has_row && await open.count()) {
        await open.first().click();
        await page.getByLabel(/^The one decision for the week of/).fill('verify: typed, never saved');
        await page.locator('[data-monday-panel]').screenshot({ path: path.join(OUT, 'panel-1440-decision-open.png') });
        await a11y(page, 'panel 1440, decision open', '[data-monday-panel]');
        await page.getByRole('button', { name: 'Cancel' }).click();
        ok('the decision field opens for the owner and Cancel leaves the line as it was', await page.locator('[data-monday-decision]').getAttribute('data-monday-decision') === dec);
      } else ok(`the owner is told why no decision can be typed (the week has ${b.decision.has_row ? 'a' : 'no'} target row)`, !b.decision.has_row && (await page.locator('[data-monday-decision]').textContent()).includes('no target row'));
    }
    await ctx.close();
  }

  // ── D. the Needs-attention row, on a fixture ────────────────────────────────────────────────────────
  {
    const FIXTURE = [{ key: 'G3', label: 'Emails delivered this week', weeks: 2, since: '2026-11-23', line: 'G3 red two weeks: name a fix', task: 'Fix for G3 Emails delivered (red two weeks running): ' }];
    const ctx = await h.context(1440); watch(ctx);
    const page = await ctx.newPage();
    await page.route(`**/api/sales/${B}/goals/attention*`, async route => { const res = await route.fetch(); const json = await res.json(); await route.fulfill({ response: res, json: { ...json, scorecard_red: FIXTURE } }); });
    await page.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=overview`);
    await page.locator('[data-attention-button] button:not([disabled])').first().waitFor({ timeout: 90000 });
    await settle(page, 600);
    await page.locator('[data-attention-button] button').first().click();
    const redRow = page.locator('[data-scorecard-red="G3"]');
    await redRow.waitFor({ timeout: 30000 });
    ok('FIXTURE (two red weeks injected in the browser): the drawer shows one named row', (await redRow.textContent()).includes('G3 red two weeks: name a fix'), await redRow.textContent());
    await a11y(page, 'attention drawer with the red row', '[data-attention-needs]');
    await page.locator('[data-ui-fixture="attention"]').screenshot({ path: path.join(OUT, 'attention-red-fixture-1440.png') });
    await redRow.getByRole('button', { name: 'Name a fix ▸' }).click();
    const field = page.getByRole('textbox', { name: 'New to-do' });
    await field.waitFor({ timeout: 15000 });
    ok('"Name a fix" opens Quick capture with the gauge named (nothing saved)', (await field.inputValue()).startsWith('Fix for G3 Emails delivered (red two weeks running)'), await field.inputValue());
    await page.screenshot({ path: path.join(OUT, 'attention-red-fixture-quick-capture-1440.png') });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }

  // ── E. Settings › Team emails ────────────────────────────────────────────────────────────────────────
  {
    const ctx = await h.context(1440); watch(ctx);
    const page = await ctx.newPage();
    await page.goto(`${h.BASE}/?business=${B}&tab=settings&view=team-emails`);
    const mrow = page.locator('[data-team-email-kind="monday"]');
    await mrow.waitFor({ timeout: 90000 });
    const text = await mrow.textContent(), on = await mrow.locator('input[type="checkbox"]').isChecked();
    const { data: es } = await svc.from('sales_team_email_settings').select('monday_on').eq('business_id', B).maybeSingle();
    ok('Settings › Team emails: the Monday report row, its switch the row\'s (ships OFF)', text.includes('Monday report') && text.includes('Mondays at 7:10 AM PT') && on === es.monday_on && es.monday_on === false, `monday_on ${es.monday_on}`);
    await mrow.screenshot({ path: path.join(OUT, 'team-emails-monday-row-1440.png') });
    await ctx.close();
  }

  // ── F. the ONE kept write: the ninth row for the week of Nov 30 ─────────────────────────────────────
  if (WRITE) {
    const ledger = readJson(WRITE_LEDGER, null);
    const cols = 'measure, value, source, read_at, typed_at, updated_at';
    const weekRows = async () => (await svc.from('sales_weekly_actuals').select(cols).eq('business_id', B).eq('week_start', LAST).order('measure')).data;
    const was = await weekRows();
    if (ledger) ok(`write: already made ${ledger.at} (${ledger.value} companies) - not written again`, was.some(x => x.measure === NINTH));
    else if (was.some(x => x.measure === NINTH)) ok('write: a ninth row is already on file and this script did not write it - NOT written', false);
    else if (checks.some(c => !c)) ok('write: NOT made - a check above failed', false);
    else {
      const w = await local('/weekly-targets/write-now', 'POST', { week: LAST, confirm: true, only: [NINTH] });
      const now = await weekRows(), ninth = now.find(x => x.measure === NINTH);
      wrote = { [NINTH]: ninth ? 1 : 0, events: w.status === 200 ? 1 : 0 };
      fs.writeFileSync(WRITE_LEDGER, JSON.stringify({ at: new Date().toISOString(), status: w.status, value: ninth?.value ?? null, event: w.body?.event?.id ?? null }, null, 1));
      ok(`write-now only [${NINTH}] for ${LAST}: HTTP ${w.status} · written ${JSON.stringify(w.body?.written?.map(x => [x.measure, x.value]))}`, w.status === 200 && w.body.written.length === 1 && w.body.written[0].measure === NINTH, JSON.stringify(w.body?.written?.[0]?.detail || w.body?.error));
      ok(`the week of ${LAST} gained ONE row (${was.length} → ${now.length}); the others are exactly as they were`, now.length === was.length + 1 && JSON.stringify(now.filter(x => x.measure !== NINTH)) === JSON.stringify(was), now.map(x => `${x.measure} ${x.value} ${x.source}`).join(' · '));
      ok('the event says so: kind write_actuals, only the ninth, nothing replaced', w.body?.event?.kind === 'write_actuals' && w.body.event.detail.only.join() === NINTH && w.body.event.before.rows.length === 0);
      const again = await local('/weekly-targets/monday');
      ok('the report reads the stored ninth row', again.body.measures.find(m => m.measure === NINTH)?.from === 'read', `${again.body.measures.find(m => m.measure === NINTH)?.value}`);
    }
  }

  // ── G. the ONE test send, on prod ────────────────────────────────────────────────────────────────────
  if (SEND) {
    const ledger = readJson(SEND_LEDGER, null);
    const served = await prod(`/weekly-targets/monday?week=${THIS}`);
    ok(`prod serves Stage 3: GET monday?week=${THIS} = ${served.status}`, served.status === 200 && served.body?.week_start === THIS, served.body?.error || `${served.body?.meetings} first meeting(s)`);
    const state = await prod('/team-emails');
    const mine = state.body?.sender?.user_id === h.owner.userId;
    ok(`prod Team emails: Monday switch ${state.body?.monday_on === false ? 'OFF' : state.body?.monday_on} · sender ready ${state.body?.ready} · the sender is the signed-in owner ${mine}${state.body?.banner ? ` · banner "${state.body.banner}"` : ''}`, state.status === 200 && state.body.monday_on === false && state.body.ready === true && mine);
    if (ledger) ok(`send: already made ${ledger.at} (HTTP ${ledger.status} · ${ledger.result}) - not sent again`, ledger.result === 'sent');
    else if (checks.some(c => !c)) ok('send: NOT made - a check above failed', false);
    else {
      fs.writeFileSync(SEND_LEDGER, JSON.stringify({ at: new Date().toISOString(), pending: true }, null, 1));
      const s = await prod('/team-emails/test', 'POST', { kind: 'monday', week: THIS });
      const b = s.body || {};
      sends += 1;
      fs.writeFileSync(SEND_LEDGER, JSON.stringify({ at: new Date().toISOString(), status: s.status, result: b.status || b.error || null, recipients: b.recipients ?? null, week_start: b.week_start ?? null, subject: b.subject ?? null }, null, 1));
      ok(`PROD test send: HTTP ${s.status} · status ${b.status} · recipients ${b.recipients} · week ${b.week_start} · subject "${b.subject}"${b.error || b.reason ? ` · ${b.error || b.reason}` : ''}`, s.status === 200 && b.status === 'sent' && b.recipients === 1 && b.week_start === THIS);
      const newest = (await svc.from('sales_team_email_sends').select('kind, test, recipients, status, error').eq('business_id', B).order('created_at', { ascending: false }).limit(1)).data?.[0];
      ok(`the send log's newest row: kind ${newest?.kind} · test ${newest?.test} · recipients ${newest?.recipients} · ${newest?.status}${newest?.error ? ` · ${newest.error}` : ''} (kept)`, newest?.kind === 'monday' && newest.test === true && newest.status === 'sent');
      ok('the switch is still OFF after the test', (await svc.from('sales_team_email_settings').select('monday_on').eq('business_id', B).maybeSingle()).data?.monday_on === false);
    }
  }

  const after = await counts();
  const expect = { ...before, sales_weekly_actuals: before.sales_weekly_actuals + wrote[NINTH], sales_weekly_events: before.sales_weekly_events + wrote.events, sales_team_email_sends: before.sales_team_email_sends + sends };
  ok(`writes by this run: ${wrote[NINTH]} actual row · ${wrote.events} event · ${sends} send-log row - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`, JSON.stringify(expect) === JSON.stringify(after), JSON.stringify(expect) === JSON.stringify(after) ? '' : 'a count moved beyond the declared writes: check who wrote it before blaming the run');
  console.log(`    non-GET refused in the browser: ${h.blocked.length}${h.blocked.length ? ` (${[...new Set(h.blocked)].slice(0, 5).join(', ')})` : ''}`);
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  await h.close();
  const pass = checks.filter(Boolean).length;
  console.log(`\n${pass}/${checks.length} checks · ${total} browser data requests (declared ${DECLARED}) · ${Math.round((Date.now() - T0) / 1000)} s · Claude 0 · Apollo 0 · sends ${sends}`);
  console.log(wrote[NINTH] || sends ? `restored: yes but for the declared kept writes (${[wrote[NINTH] && 'the ninth row + its event', sends && 'one send-log row'].filter(Boolean).join(', ')})` : 'restored: yes (nothing changed)');
  process.exit(pass === checks.length ? 0 : 1);
}
