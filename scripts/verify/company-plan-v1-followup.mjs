// company-plan-v1 follow-up (Nov 30 live findings) - live as Jack (ownerSession) on the REAL HomeLover plan, localhost.
// Needs `npm run build` first.   caffeinate -i node scripts/verify/company-plan-v1-followup.mjs [--pass]
// DECLARED before it runs:
//   Default: ~8 route GETs, 3 page loads, 2 email renders, ~45 s of panel probes whose POST / PATCH are answered or held
//     INSIDE the browser (the server never sees them). Writes 0. Claude 0 · Apollo 0 · sends 0. ~2 min, cap 300 s.
//   --pass   F-2's one-time pass, through the app's own attachVerticalLines as Jack: reads the 2027 plan's top-level
//     vertical lines (seven today) and puts each one that shares a measure and a period with a company-wide goal under
//     it. Expected today: 5 "Funnel · meetings" lines move under "Meetings with target accounts"; the 2 "Funnel ·
//     clients" lines have no company-wide goal and stay. Writes: parent_id + updated_at on each moved line, ONE
//     sales_plan_goal_events row each (kind edit, by Jack) - KEPT, they are the change. No target, owner or name is
//     touched; no row is added to sales_plan_goals. A second run moves nothing.
//   Never creates a workspace or a user; the sign-in row ownerSession adds is kept by rule. Never prints an address.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const PASS = process.argv.includes('--pass');
const h = await readOnlyBrowser({ port: 3995, capMs: 300000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { attachVerticalLines } = await import('../../api/sales/planRoutes.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'company-plan-v1', 'followup');
fs.mkdirSync(OUT, { recursive: true });
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const local = async p => { const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const WATCHED = ['sales_plan_goals', 'sales_plan_goal_events', 'sales_metric_targets', 'sales_flow_events', 'sales_week_goals'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const YEAR = 2027;
let moved = [];

try {
  const before = await counts();
  const was = (await local(`/plan?year=${YEAR}`)).body;
  const numbers = P => Object.fromEntries(P.goals.map(g => [g.id, [g.target, g.to_date, g.status, g.owner?.id || null, g.name]]));
  const tops0 = was.goals.filter(g => g.level === 'company' && !g.parent_id);
  console.log(`    before: ${tops0.length} top-level lines (${tops0.filter(g => g.vertical).length} for a vertical) · first on the page "${was.goals[0]?.name}"`);

  // ── A. F-2 the one-time pass ────────────────────────────────────────────────────────────────────────────────────────
  if (PASS) {
    moved = await attachVerticalLines(svc, { businessId: B, year: YEAR, userId: h.owner.userId });
    ok(`the pass moved ${moved.length} line${moved.length === 1 ? '' : 's'}: ${moved.map(m => `${m.name} → under "${m.under.name}"`).join(' · ') || 'none (already in place)'}`, moved.length <= tops0.filter(g => g.vertical).length);
  }
  const P = (await local(`/plan?year=${YEAR}`)).body;
  const tops = P.goals.filter(g => g.level === 'company' && !g.parent_id), lead = P.goals[0];
  const under = P.goals.filter(g => g.parent_id === lead.id && g.level === 'company');
  const alone = tops.filter(g => g.vertical);
  ok(`F-4 the company-wide goal is first on the Plan: "${lead.name}" (${lead.measure.tag}, goal ${n(lead.target)}) · then ${tops.slice(1).map(g => g.name).join(', ') || 'nothing else at the top'}`, !lead.vertical && !lead.parent_id && tops.findIndex(g => g.vertical) !== 0);
  ok(`F-2 ${under.length} vertical lines sit under it: ${under.map(g => `${g.vertical_word} ${n(g.target)}`).join(' · ')} · children add to ${n(under.reduce((s, g) => s + (g.target || 0), 0))} of ${n(lead.target)} · the page says ${lead.allocations.filter(a => a.level === 'company').map(a => a.line).join(' / ') || 'nothing (they add up)'}`,
    under.length >= 1 && under.every(g => g.measure.key === lead.measure.key && g.vertical) && (under.reduce((s, g) => s + (g.target || 0), 0) === lead.target) === !lead.allocations.some(a => a.level === 'company'));
  ok(`F-2 the lines with no company-wide goal on their measure stand alone: ${alone.map(g => `${g.name} (${g.measure.tag})`).join(' · ') || 'none'}`, alone.every(g => !tops.some(t => !t.vertical && t.measure.key === g.measure.key && t.measure.kind === g.measure.kind)));
  const a = numbers(was), b = numbers(P);
  ok(`no target, to-date, status, owner or name moved with the lines (${Object.keys(a).length} lines compared)`, Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(id => JSON.stringify(a[id]) === JSON.stringify(b[id])));
  if (PASS) {
    const ev = (await svc.from('sales_plan_goal_events').select('goal_id, kind, by_user, before, after, note').eq('business_id', B).order('at', { ascending: false }).limit(moved.length || 1)).data || [];
    ok(`the pass wrote one event per moved line, by Jack: ${ev.slice(0, moved.length).map(e => `${e.kind} "${e.note}"`).join(' · ') || 'none'}`, moved.every(m => ev.some(e => e.goal_id === m.id && e.kind === 'edit' && e.by_user === h.owner.userId && e.before.parent_id === null && e.after.parent_id === m.under.id)));
  }

  // ── B. F-4 the email and Home's pulse ───────────────────────────────────────────────────────────────────────────────
  for (const version of ['internal', 'investor']) {
    const m = (await local(`/plan/email?version=${version}`)).body || {}, l = (m.text || '').split('\n');
    const block = l.slice(l.indexOf('GOALS') + 2, l.indexOf('', l.indexOf('GOALS'))), wide = tops.filter(g => !g.vertical).map(g => g.name);
    ok(`email ${version}: the Goals table lists ${block.length} line${block.length === 1 ? '' : 's'} (${block.map(x => x.split(' · ')[0]).join(', ')}) = the company-wide goals · leads with "${l[l.indexOf('THE LEAD GOAL BY QUARTER') + 1]}" · By vertical still has its ${l.slice(l.indexOf('BY VERTICAL') + 2, l.indexOf('', l.indexOf('BY VERTICAL'))).length} rows`,
      JSON.stringify(block.map(x => x.split(' · ')[0])) === JSON.stringify(wide) && l[l.indexOf('THE LEAD GOAL BY QUARTER') + 1] === lead.name && l.slice(l.indexOf('BY VERTICAL') + 2, l.indexOf('', l.indexOf('BY VERTICAL'))).length === 7);
  }
  const pulse = (await local('/plan/pulse')).body;
  console.log(`    Home's pulse today: ${pulse.pulse ? `"${pulse.pulse.goal.name}"` : `none (no ${P.today.slice(0, 4)} goal; Home keeps its tiles) - the lead rule there is unit-tested`}`);

  // ── C. the Plan with the lines attached (PNGs), then the panel ──────────────────────────────────────────────────────
  const open = async (width, height) => {
    const ctx = await h.context(width, { height });
    const pg = await ctx.newPage(); pg.setDefaultTimeout(60000);
    const errs = []; pg.on('pageerror', e => errs.push(e.message.split('\n')[0]));
    await pg.goto(`${h.BASE}/?business=${B}&tab=dashboard&view=plan`);
    await pg.waitForSelector(width < 900 ? `[data-plan-view="${YEAR}"] [data-plan-card]` : `[data-plan-view="${YEAR}"] [data-plan-row="${lead.id}"]`); await pg.waitForTimeout(2500);
    return { ctx, pg, errs };
  };
  const big = await open(1440, 1300);
  await big.pg.screenshot({ path: path.join(OUT, 'plan-attached-1440.png'), fullPage: true, animations: 'disabled' });
  const order = await big.pg.locator('[data-plan-row]').evaluateAll(els => els.map(e => [e.dataset.planRow, e.dataset.level]));
  const shownUnder = order.filter(([id]) => under.some(g => g.id === id)).length;
  ok(`Plan 1440: the first row is "${lead.name}", open by default, with its ${shownUnder} vertical lines and its quarters under it · sideways scroll ${await big.pg.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))} px · page errors ${big.errs.length}`,
    order[0][0] === lead.id && shownUnder === under.length && order.some(([, level]) => level === 'quarter') && !big.errs.length, big.errs.join(' | '));
  const phone = await open(390, 844);
  await phone.pg.screenshot({ path: path.join(OUT, 'plan-attached-390.png'), fullPage: true, animations: 'disabled' });
  const cards = await phone.pg.locator('[data-plan-card]').evaluateAll(els => els.map(e => e.dataset.planCard));
  ok(`Plan 390: ${cards.length} cards, the first is the company-wide goal · sideways scroll ${await phone.pg.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))} px`, cards[0] === lead.id && cards.length === tops.length && !phone.errs.length);
  await phone.ctx.close();

  // F-1 / F-2 / F-3 in the real panel. Every POST / PATCH to goals/plan is answered or held here, in the browser.
  const pg = big.pg;
  let mode = 'hang';
  const sent = [];
  await pg.route(`**/api/sales/${B}/goals/plan**`, route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    sent.push({ method: req.method(), path: new URL(req.url()).pathname.split('/goals')[1], body: req.postDataJSON() });
    if (mode === 'hang') return undefined;
    if (mode === 'page') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>not the route</title>' });
    return route.fulfill({ status: req.method() === 'POST' ? 201 : 200, contentType: 'application/json', body: JSON.stringify({ goal: { id: '00000000-0000-4000-8000-000000000001' }, attached_under: null, attached_lines: [], split: sent.at(-1).body?.split ? { mode: sent.at(-1).body.split.mode } : undefined }) });
  });
  const panel = pg.locator('[data-plan-edit="new"]'), alert = () => pg.locator('[data-plan-edit] [role="alert"]').allTextContents();
  await pg.locator('[data-plan-add]').click(); await panel.waitFor();
  const need1 = await panel.locator('[data-plan-missing]').textContent();
  await panel.getByLabel('Name · your words').fill('Meetings with target accounts');
  const need2 = await panel.locator('[data-plan-missing]').textContent();
  ok(`F-1 a Save that cannot go says why: "${need1}" → "${need2}" · Save disabled ${await panel.getByRole('button', { name: 'Save' }).isDisabled()}`, /a name/.test(need1) && /measured by/.test(need2));
  await panel.getByLabel('Measured by').selectOption({ label: 'Meetings' });
  await panel.getByLabel('Target').fill('31');
  const splitGroup = panel.getByRole('group', { name: 'Split across quarters' });
  ok(`F-3 + Goal offers "Split across quarters": ${(await splitGroup.getByRole('button').allTextContents()).join(' / ')}`, await splitGroup.count() === 1);
  await splitGroup.getByRole('button', { name: 'Evenly' }).click();
  await pg.mouse.click(200, 500); await pg.waitForTimeout(400);
  ok(`F-1 a click behind the panel keeps what was typed: panel open ${await panel.count() === 1} · "${(await alert()).join(' ')}" · name still "${await panel.getByLabel('Name · your words').inputValue()}"`, await panel.count() === 1 && /Not saved yet/.test((await alert()).join(' ')));
  await panel.getByRole('button', { name: 'Save' }).click(); await pg.waitForTimeout(1500);
  const saving = await panel.getByRole('button', { name: 'Saving…' }).count();
  await pg.waitForTimeout(20500);
  ok(`F-1 the request never answers: the button read "Saving…" (${saving === 1}), then after 20 s "${(await alert()).join(' ')}" · Save works again ${!(await panel.getByRole('button', { name: 'Save' }).isDisabled())}`, saving === 1 && /No answer after 20 seconds/.test((await alert()).join(' ')));
  mode = 'page';
  await panel.getByRole('button', { name: 'Save' }).click(); await pg.waitForTimeout(1500);
  ok(`F-1 a 200 that is not the route's reply is NOT called saved: panel open ${await panel.count() === 1} · "${(await alert()).join(' ')}" · done line on the page: ${await pg.locator('[data-plan-said]').count()}`, await panel.count() === 1 && /did not confirm this save/.test((await alert()).join(' ')) && await pg.locator('[data-plan-said]').count() === 0);
  mode = 'ok';
  await panel.getByRole('button', { name: 'Save' }).click(); await pg.waitForSelector('[data-plan-said]');
  await pg.mouse.move(600, 600); await pg.mouse.wheel(0, 4000); await pg.waitForTimeout(600);
  const said = pg.locator('[data-plan-said]');
  const inView = await said.evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
  const body = sent.at(-1).body;
  ok(`F-1 the done line: "${await said.textContent()}" · still in view with the page scrolled to the Owners card: ${inView} · the ONE call carried the split ${JSON.stringify(body.split)}`, /Goal added · “Meetings with target accounts” · split across quarters/.test(await said.textContent()) && inView && body.split?.mode === 'even' && body.target === 31 && body.measure_key === 'meeting');
  await pg.screenshot({ path: path.join(OUT, 'plan-done-line-1440.png'), animations: 'disabled' });
  // the edit panel of a vertical's line: its place
  await pg.mouse.wheel(0, -4000); await pg.waitForTimeout(400);
  const child = under[0];
  await pg.locator(`[data-plan-row="${child.id}"] [data-plan-more]`).click();
  await pg.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = pg.locator(`[data-plan-edit="${child.id}"]`); await edit.waitFor();
  const place = edit.getByLabel('Under');
  const options = await place.locator('option').allTextContents();
  await edit.screenshot({ path: path.join(OUT, 'plan-edit-under-1440.png'), animations: 'disabled' }).catch(() => {});
  await place.selectOption({ label: 'Its own line' });
  await edit.getByRole('button', { name: 'Save' }).click(); await pg.waitForSelector('[data-plan-said]');
  const patch = sent.at(-1);
  ok(`F-2 the edit panel of "${child.name}" offers Under: ${options.join(' / ')} · picking "Its own line" sends ${patch.method} ${patch.path.replace(child.id, ':id')} parent_id ${JSON.stringify(patch.body.parent_id)} · "${await pg.locator('[data-plan-said]').textContent()}" (answered in the browser; the line did not move)`,
    options[0] === lead.name && options.at(-1) === 'Its own line' && patch.method === 'PATCH' && patch.body.parent_id === null);
  await big.ctx.close();

  const after = await counts();
  const expect = { ...before, sales_plan_goal_events: before.sales_plan_goal_events + moved.length };
  ok(`writes by this run: ${moved.length ? `${moved.length} lines moved, ${moved.length} events (the declared pass, kept)` : '0'} - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`, JSON.stringify(expect) === JSON.stringify(after), 'a count moved: check who wrote it before blaming the run - members click in the live app');
  const still = (await local(`/plan?year=${YEAR}`)).body.goals.filter(g => g.parent_id === lead.id && g.level === 'company').length;
  ok(`the browser probes changed nothing: ${still} vertical lines still under "${lead.name}" · ${sent.length} writes answered or held in the browser · refused ${h.blocked.length}`, still === under.length);
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude 0 · Apollo 0 · sends 0`);
  console.log(`restored: yes (${moved.length ? `the ${moved.length} moved lines and their ${moved.length} events are kept, declared; ` : ''}nothing else written; the sign-in row is kept by rule)`);
  process.exit(passed === checks.length ? 0 : 1);
}
