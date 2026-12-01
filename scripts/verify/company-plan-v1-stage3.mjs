// company-plan-v1 Stage 3 - live as Jack (ownerSession) on the REAL HomeLover workspace, over the lines Jack typed
// himself (the vision line, ONE 2027 company goal with a quarter split, one vertical line owned by another member).
// Nothing here writes a goal: this script seeds nothing, edits nothing and archives nothing.
// Needs `npm run build` first.   caffeinate -i node scripts/verify/company-plan-v1-stage3.mjs [--scout] [--send]
// DECLARED before it runs:
//   Default (localhost against the build, every browser write refused): ~14 route GETs, 4 page loads, 2 email renders.
//     · the plan Jack typed: a vision, a company goal with a target, its four quarters, a vertical line with an owner
//     · THREE to-dates to the digit: the company line, its current-or-first quarter and the vertical line, each against
//       the Funnel route (a funnel measure: goals/account-funnel for the line's own period and vertical) or the Scorecard
//       route (a Scorecard measure: goals/weekly summed over the line's weeks). Before Jan 1 a 2027 line reads 0 on both
//       sides, so each line is ALSO read through the same reader as an in-memory 2026 twin (same measure and vertical,
//       the 2026 period - never written) against the Funnel's 2026 cohort; and the 2026 remainder's weekly rows against
//       the Scorecard.
//     · the drill-down opens on the line and "Open Today" lands on Today (a click; no write)
//     · PNGs: the email at 640 in both versions, the Plan with the real line at 1440 and 390
//     Claude 0 · Apollo 0 · sends 0 · writes 0 (five table counts before and after). ~3 min, cap 300 s.
//   --scout  ONE ask through POST /api/scout/ask on localhost: "how are we doing against the plan". Claude cap 1, kept in
//     .screenshots/company-plan-v1/stage3/scout-ledger.json BEFORE the call; a second run reads the cached reply.
//   --send   ONE POST goals/team-emails/test { kind: plan, version: investor } on PROD (the local server holds no
//     Microsoft keys), after a read-only preflight there (the route is served, the switch is OFF, the sender is ready and
//     is the signed-in owner). Recorded in .screenshots/company-plan-v1/stage3/send-ledger.json BEFORE it is made; a
//     second run sends nothing. Writes: ONE sales_team_email_sends row (kind plan, test true) - kept, it is the send
//     log. One mail, to the sender's own mailbox.
//   Never creates a workspace or a user; the sign-in row ownerSession adds is kept by rule. Never prints an address.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const SCOUT = process.argv.includes('--scout'), SEND = process.argv.includes('--send');
const h = await readOnlyBrowser({ port: 3993, capMs: 300000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { ORIGIN } = await import('../../api/sales/teamEmails/format.js');
const planRoutes = await import('../../api/sales/planRoutes.js');
const { buildPlan, measureOf } = await import('../../api/sales/planMath.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'company-plan-v1', 'stage3');
fs.mkdirSync(OUT, { recursive: true });
const ADDRESS = /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i;
const ASK = 'how are we doing against the plan', CLAUDE_CAP = 1;
const SCOUT_LEDGER = path.join(OUT, 'scout-ledger.json'), SEND_LEDGER = path.join(OUT, 'send-ledger.json');
const readJson = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const at = base => async (p, method = 'GET', body = null) => { const r = await fetch(`${base}/api/sales/${B}/goals${p}`, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const local = at(h.BASE), prod = at(ORIGIN);
const WATCHED = ['sales_plan_goals', 'sales_plan_goal_events', 'sales_metric_targets', 'sales_flow_events', 'sales_week_goals'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const sendRows = async () => (await svc.from('sales_team_email_sends').select('*', { count: 'exact', head: true }).eq('business_id', B)).count;
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
let claude = 0, sends = 0;

// What the source route says for a line: the Funnel for its own period (to today) and vertical, or the Scorecard's weeks.
const FUNNEL_PICK = { approached: R => R.approached, audience: R => R.audience.sum, returned: R => R.steps.find(s => s.key === 'returned').n, meeting: R => R.steps.find(s => s.key === 'meeting').n, client: R => R.steps.find(s => s.key === 'client').n };
async function sourceOf(row, today) {
  if (row.measure.kind === 'funnel') {
    const to = row.period_end < today ? row.period_end : today;
    if (row.period_start > to) return { value: 0, from: 'Funnel · the period has not opened, so no company is first touched in it' };
    const q = `/account-funnel?cohort=${row.period_start}_${to}${row.vertical ? `&vertical=${row.vertical}` : ''}`;
    const r = await local(q);
    return { value: r.status === 200 ? FUNNEL_PICK[row.measure.key](r.body.rollup) : null, from: `Funnel ${q.slice(16)}` };
  }
  if (row.measure.kind === 'scorecard') {
    const r = await local('/weekly?weeks=52');
    const weeks = (r.body.metrics.find(m => m.key === row.measure.key)?.series || []).filter(w => w.week_start >= row.period_start && w.week_start <= row.period_end && w.value != null);
    return { value: weeks.length ? weeks.reduce((s, w) => s + w.value, 0) : null, from: `Scorecard ${row.measure.key} · ${weeks.length} weeks` };
  }
  return null;
}

try {
  const before = await counts();
  const col = await svc.from('sales_team_email_settings').select('plan_on').eq('business_id', B).maybeSingle();
  ok(`migration 20261206 ran: plan_on exists and the switch is ${col.data?.plan_on === false ? 'OFF' : col.data?.plan_on}`, !col.error && col.data?.plan_on === false, col.error?.message);

  // ── A. the plan Jack typed ──────────────────────────────────────────────────────────────────────────────────────────
  const thisYear = (await local('/plan')).body, year = thisYear.goals.length ? thisYear.year : thisYear.year + 1;
  const P = year === thisYear.year ? thisYear : (await local(`/plan?year=${year}`)).body, today = P.today;
  const tops = P.goals.filter(g => g.level === 'company' && !g.parent_id && g.measure);
  const lead = tops.find(g => !g.vertical) || tops[0] || null;
  const quarters = lead ? P.goals.filter(g => g.parent_id === lead.id && g.level === 'quarter') : [];
  const me = h.owner.session.user.id;
  const vertical = P.goals.find(g => g.level === 'company' && g.vertical && g.owner && g.owner.id !== me) || null;
  ok(`the ${year} plan, typed by Jack: vision ${P.vision ? `"${P.vision.text}"` : 'MISSING'} · ${tops.length} top-level line${tops.length === 1 ? '' : 's'} (${tops.filter(g => g.vertical).length} for a vertical, ${tops.filter(g => !g.vertical).length} company-wide) · lead "${lead?.name}" (${lead?.measure.tag}) goal ${n(lead?.target)} owner ${lead?.owner?.name || 'none'}`, !!P.vision && tops.length >= 1 && lead.target != null && !lead.vertical, lead?.vertical ? 'no company-wide goal is saved: the lead falls back to the first vertical line' : '');
  console.log(`    every top-level line: ${tops.map(g => `${g.name} · ${g.measure.tag} · ${g.owner?.name || 'no owner'} · goal ${n(g.target)} · to date ${n(g.to_date)} · ${g.status_word}${g.allocations.length ? ` · ${g.allocations.map(a => a.line).join(' / ')}` : ''}`).join('\n    ')}`);
  ok(`the quarter split (${lead?.split || 'not split'}): ${quarters.map(q => `${q.name} ${q.target == null ? 'no target' : n(q.target)}`).join(' · ') || 'none'}${lead?.allocations?.length ? ` · ${lead.allocations.map(a => a.line).join(' / ')}` : ' · adds to the goal'}`, quarters.length === 4 && quarters.some(q => q.target != null));
  if (!lead || !vertical || !P.vision) throw new Error('STOP: the plan is not typed yet - this run needs the vision line, one company goal and one vertical line with an owner, typed by Jack in the app');
  // Jack's ruling (Nov 30): the vertical lines stand at the top level as typed. What the adds-to line would say if the
  // ones on the lead's measure were its children - reported, nothing changed.
  const same = tops.filter(g => g.vertical && g.measure.key === lead.measure.key), other = tops.filter(g => g.vertical && g.measure.key !== lead.measure.key);
  const sum = same.reduce((t, g) => t + (g.target || 0), 0);
  console.log(`    roll-up, reported only: ${same.length} vertical lines on "${lead.measure.tag}" add to ${n(sum)} of ${n(lead.target)}${sum === lead.target ? ' (the adds-to line would be silent)' : sum < lead.target ? ` · unallocated ${n(lead.target - sum)}` : ` · over-allocated by ${n(sum - lead.target)}`} · standing alone: ${other.map(g => `${g.name} ${g.measure.tag} ${n(g.target)}`).join(', ') || 'none'} · the page prints ${lead.allocations.length ? lead.allocations.map(a => a.line).join(' / ') : 'no adds-to line (the vertical lines are not under the goal; the quarters add up)'}`);
  ok(`a vertical line owned by another member: "${vertical?.name}" · ${vertical?.vertical_word} · owner ${vertical?.owner?.name} · goal ${n(vertical?.target)}`, !!vertical && vertical.owner.id !== me && P.members.some(m => m.user_id === vertical.owner.id));
  const card = P.verticals.rows.find(r => r.vertical === vertical?.vertical);
  ok(`Owners × verticals: ${card?.word} is ${card?.owner?.name}'s with ${card?.lines} line · ${P.verticals.unowned} of ${P.verticals.of} verticals have no owner`, card?.owner?.id === vertical?.owner.id && card.lines >= 1);

  // ── B. three to-dates, to the digit ─────────────────────────────────────────────────────────────────────────────────
  const quarter = quarters.find(q => q.current) || quarters[0];
  const three = [['the company line', lead], ['its quarter', quarter], ['the vertical line', vertical]].filter(([, r]) => r);
  for (const [what, row] of three) {
    const src = await sourceOf(row, today);
    ok(`to date, ${what} "${row.name}" (${row.period_start} to ${row.period_end}${row.vertical_word ? ` · ${row.vertical_word}` : ''}): the plan ${n(row.to_date)} = ${src ? `${n(src.value)} (${src.from})` : 'its own confirmations (no source route)'} · ${row.status_word}`, !src || Number(row.to_date ?? 0) === Number(src.value ?? 0));
  }
  // The same reader over real rows that are not zero: an in-memory 2026 twin of each line, never written.
  const companies = await planRoutes.planReads.companies(svc, B);
  for (const [what, row] of three.filter(([, r]) => r.measure.kind === 'funnel')) {
    const twin = { id: `twin-${row.id}`, business_id: B, year: year - 1, parent_id: null, level: 'company', name: row.name, measure_kind: 'funnel', measure_key: row.measure.key, vertical: row.vertical, owner_user_id: null, period_start: `${year - 1}-01-01`, period_end: `${year - 1}-12-31`, target: null, how: [], created_at: today };
    const read = buildPlan([twin], { today, companies })[0];
    const src = await sourceOf({ ...twin, measure: measureOf(twin) }, today);
    ok(`the same reader over ${year - 1} (in memory, not written), ${what}: ${n(read.to_date)} = ${n(src.value)} (${src.from})`, read.to_date === src.value && read.to_date != null);
  }
  if (thisYear.year !== year) {
    const weekly = (await local('/weekly?weeks=2')).body.metrics.filter(m => m.this_week.goal != null);
    console.log(`    ${thisYear.year} remainder, the Scorecard's goals typed for this week: ${weekly.map(m => `${m.name} ${n(m.this_week.to_date)} of ${n(m.this_week.goal)}`).join(' · ') || 'none typed'}`);
  }
  const pulse = (await local('/plan/pulse')).body;
  console.log(`    Home's pulse today: ${pulse.pulse ? `"${pulse.pulse.goal.name}" · ${pulse.pulse.row.name} · ${pulse.pulse.row.status_word}` : `none (no ${thisYear.year} goal; Home keeps its tiles)`}`);

  // ── C. the page with the real line, and the drill-down to Today ─────────────────────────────────────────────────────
  const page = async (width, fn) => {
    const ctx = await h.context(width, { height: width < 900 ? 844 : 1300 });
    const pg = await ctx.newPage(); pg.setDefaultTimeout(60000);
    const errs = []; pg.on('pageerror', e => errs.push(e.message.split('\n')[0]));
    await pg.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=plan`);
    await pg.waitForSelector(width < 900 ? `[data-plan-view="${year}"] [data-plan-card]` : `[data-plan-view="${year}"] [data-plan-row="${lead.id}"]`); await pg.waitForTimeout(2000);
    const out = await fn(pg);
    await ctx.close();
    return { ...out, errs };
  };
  const big = await page(1440, async pg => {
    await pg.screenshot({ path: path.join(OUT, 'plan-real-1440.png'), fullPage: true, animations: 'disabled' });
    const top = await pg.locator(`[data-plan-row="${lead.id}"]`).textContent(), vision = await pg.locator('[data-plan-vision]').textContent();
    const sideways = await pg.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    await pg.locator(`[data-plan-row="${lead.id}"] [data-plan-more]`).click();
    await pg.getByRole('menuitem', { name: 'Drill down to Today' }).click();
    await pg.waitForSelector(`[data-plan-drill="${lead.id}"]`); await pg.waitForTimeout(1500);
    await pg.locator('[data-plan-drill]').scrollIntoViewIfNeeded();
    await pg.screenshot({ path: path.join(OUT, 'plan-real-drill-1440.png'), fullPage: true, animations: 'disabled' });
    const drill = { crumbs: await pg.locator('[data-plan-crumbs]').textContent(), toDate: await pg.locator('[data-plan-drill-stat="to_date"]').textContent(), todos: await pg.locator('[data-plan-todos-n]').textContent().catch(() => null) };
    await pg.locator('[data-plan-drill]').getByRole('button', { name: 'Open Today ▸' }).click();
    await pg.waitForFunction(() => new URLSearchParams(window.location.search).get('tab') === 'actions', null, { timeout: 15000 }).catch(() => {});
    return { top, vision, sideways, drill, landed: new URL(pg.url()).searchParams.get('tab') };
  });
  ok(`Plan 1440 with the real line: "${big.top.replace(/\s+/g, ' ').slice(0, 140)}" · the vision is on the page · sideways scroll ${big.sideways} px · page errors ${big.errs.length}`, big.top.includes(lead.name) && big.top.includes(n(lead.target)) && big.vision.includes(P.vision.text) && big.sideways === 0 && !big.errs.length, big.errs.join(' | '));
  const todos = (await local(`/plan/${lead.id}/todos`)).body;
  ok(`the drill-down: ${big.drill.crumbs} · "${big.drill.toDate}" · to-dos on Today that move it ${big.drill.todos ?? '—'} (the route says ${todos?.n ?? todos?.todos?.length ?? '—'}) · "Open Today" lands on tab=${big.landed}`, big.drill.crumbs.includes(String(year)) && big.landed === 'actions');
  const phone = await page(390, async pg => { await pg.screenshot({ path: path.join(OUT, 'plan-real-390.png'), fullPage: true, animations: 'disabled' }); return { cards: await pg.locator('[data-plan-card]').count(), sideways: await pg.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)) }; });
  ok(`Plan 390 with the real line: ${phone.cards} goal card${phone.cards === 1 ? '' : 's'} · sideways scroll ${phone.sideways} px · page errors ${phone.errs.length}`, phone.cards === tops.length && phone.sideways === 0 && !phone.errs.length);

  // ── D. the email, both versions, from the route ─────────────────────────────────────────────────────────────────────
  const names = P.members.map(m => m.name);
  const mailCtx = await h.context(640, { height: 900 });
  for (const version of ['internal', 'investor']) {
    const r = await local(`/plan/email?version=${version}`), m = r.body || {};
    const pg = await mailCtx.newPage();
    await pg.setContent(m.html || '<p>no email</p>');
    const sideways = await pg.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    await pg.screenshot({ path: path.join(OUT, `email-${version}-640.png`), fullPage: true });
    await pg.close();
    const body = `${m.subject}\n${m.text}`, leaked = names.filter(x => new RegExp(`\\b${x}\\b`).test(body));
    const line = (m.text || '').split('\n').find(l => l.startsWith(`${lead.name} · `)) || '';
    ok(`email ${version} @ 640: "${m.subject}" · the lead line "${line}" · sideways scroll ${sideways} px · tables only · no address · member names in it: ${leaked.join(', ') || 'none'}`,
      r.status === 200 && m.version === version && sideways === 0 && !ADDRESS.test(body) && !/<style|<img|<script|class=/i.test(m.html) && line.includes(n(lead.to_date)) && line.includes(n(lead.target)) && m.text.includes(P.vision.text) && /not a forecast/.test(m.text)
        && (version === 'investor' ? leaked.length === 0 && !/· Owner ·|OBSTACLES|What could stop it/.test(body) && !/<a /.test(m.html) : leaked.includes(vertical.owner.name)));
  }
  await mailCtx.close();

  // ── E. Scout: ONE ask, cap 1, cached ────────────────────────────────────────────────────────────────────────────────
  if (SCOUT) {
    const ledger = readJson(SCOUT_LEDGER, { spent: 0, ask: null });
    if (!ledger.ask && ledger.spent >= CLAUDE_CAP) ok('Scout: the cap is spent and no cached reply exists', false);
    else {
      const cached = !!ledger.ask;
      if (!cached) {
        ledger.spent += 1; claude += 1; fs.writeFileSync(SCOUT_LEDGER, JSON.stringify(ledger, null, 1));
        const t = Date.now(), startIso = new Date(t - 5000).toISOString();
        const r = await fetch(`${h.BASE}/api/scout/ask`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ q: ASK, scope: B }) });
        const body = await r.json().catch(() => ({}));
        const usage = (await svc.from('business_anthropic_usage').select('input_tokens, output_tokens, cost_usd, model').eq('call_type', 'scout_ask').eq('user_id', h.owner.userId).gte('created_at', startIso).order('created_at', { ascending: false }).limit(1)).data?.[0] || null;
        ledger.ask = { status: r.status, body, usage, elapsed: Math.round((Date.now() - t) / 100) / 10, at: new Date().toISOString() };
        fs.writeFileSync(SCOUT_LEDGER, JSON.stringify(ledger, null, 1));
      }
      const e = ledger.ask, all = JSON.stringify(e.body), ans = String(e.body.answer_md || '');
      const read = (all.match(/goals\/plan\?year=\d{4}[^"\\]*/) || [])[0] || null;
      const has = v => v != null && (ans.includes(n(v)) || ans.includes(String(v)));
      ok(`Scout "${ASK}"${cached ? ' (from the cache, 0 Claude)' : ''}: HTTP ${e.status} · read "${read}" · names the goal (${ans.includes(lead.name)}) · carries its goal ${n(lead.target)} (${has(lead.target)}) and its to-date ${n(lead.to_date)} (${has(lead.to_date)}) · ${e.usage ? `${e.usage.input_tokens} in / ${e.usage.output_tokens} out · $${Number(e.usage.cost_usd).toFixed(4)} · ${e.usage.model}` : 'no usage row found'} · ${e.elapsed}s`,
        e.status === 200 && !!read && ans.includes(lead.name) && has(lead.target) && !ADDRESS.test(ans), ans.replace(/\s+/g, ' ').slice(0, 500));
      console.log(`    Scout answer: ${ans.replace(/\s+/g, ' ').slice(0, 900)}`);
    }
  }

  // ── F. the ONE test send (investor), on prod ────────────────────────────────────────────────────────────────────────
  if (SEND) {
    const ledger = readJson(SEND_LEDGER, null);
    const mail = await prod('/plan/email?version=investor');
    ok(`prod serves Stage 3: GET plan/email?version=investor = ${mail.status} · "${mail.body?.subject || mail.body?.error || ''}"`, mail.status === 200 && mail.body?.version === 'investor' && !ADDRESS.test(mail.body.text));
    const state = await prod('/team-emails');
    const mine = state.body?.sender?.user_id === h.owner.userId;
    ok(`prod Team emails: plan switch ${state.body?.plan_on === false ? 'OFF' : state.body?.plan_on} · sender ready ${state.body?.ready} · the sender is the signed-in owner ${mine}${state.body?.banner ? ` · banner "${state.body.banner}"` : ''}`, state.status === 200 && state.body.plan_on === false && state.body.ready === true && mine);
    const was = await sendRows();
    if (ledger) ok(`send: already made ${ledger.at} (HTTP ${ledger.status} · ${ledger.result}) - not sent again`, ledger.result === 'sent');
    else if (checks.some(c => !c)) ok('send: NOT made - a check above failed', false);
    else {
      fs.writeFileSync(SEND_LEDGER, JSON.stringify({ at: new Date().toISOString(), pending: true }, null, 1));
      const r = await prod('/team-emails/test', 'POST', { kind: 'plan', version: 'investor' });
      const b = r.body || {};
      sends += 1;
      fs.writeFileSync(SEND_LEDGER, JSON.stringify({ at: new Date().toISOString(), status: r.status, result: b.status || b.error || null, recipients: b.recipients ?? null, version: b.version ?? null, subject: b.subject ?? null }, null, 1));
      ok(`PROD test send: HTTP ${r.status} · status ${b.status} · recipients ${b.recipients} · version ${b.version} · ${b.year} · ${b.goals} goals · subject "${b.subject}"${b.error || b.reason ? ` · ${b.error || b.reason}` : ''}`, r.status === 200 && b.status === 'sent' && b.recipients === 1 && b.version === 'investor');
      ok('the reply carries no address', !ADDRESS.test(JSON.stringify(b)));
      const now = await sendRows();
      const row = (await svc.from('sales_team_email_sends').select('kind, test, recipients, status, error').eq('business_id', B).order('created_at', { ascending: false }).limit(1)).data?.[0];
      ok(`send log ${was} → ${now}: the newest row is kind ${row?.kind} · test ${row?.test} · recipients ${row?.recipients} · ${row?.status}${row?.error ? ` · ${row.error}` : ''} (kept)`, now === was + 1 && row?.kind === 'plan' && row?.test === true);
      ok(`the switch is still OFF after the test: ${(await svc.from('sales_team_email_settings').select('plan_on').eq('business_id', B).maybeSingle()).data?.plan_on}`, (await svc.from('sales_team_email_settings').select('plan_on').eq('business_id', B).maybeSingle()).data?.plan_on === false);
    }
  }

  const after = await counts();
  ok(`writes by this run: 0 - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`, JSON.stringify(before) === JSON.stringify(after), 'a count moved: check who wrote it before blaming the run - members click in the live app');
  console.log(`    non-GET refused in the browser: ${h.blocked.length}${h.blocked.length ? ` (${[...new Set(h.blocked)].slice(0, 5).join(', ')})` : ''}`);
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude ${claude} of ${CLAUDE_CAP} · Apollo 0 · sends ${sends}`);
  console.log(`restored: yes (Jack's own plan lines are kept, declared; ${sends ? 'the one send-log row is kept by design; ' : ''}nothing else written; the sign-in row is kept by rule)`);
  process.exit(passed === checks.length ? 0 : 1);
}
