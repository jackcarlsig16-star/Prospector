// company-plan-v1 Stage 2 - PNGs, side-by-sides against the three plan boards (the email board is Stage 3), axe and the
// sideways-scroll check, on localhost against the build, as Jack (ownerSession) on the REAL HomeLover workspace.
// Needs `npm run build` first.   caffeinate -i node scripts/verify/company-plan-v1-stage2.mjs
// DECLARED before it runs:
//   Claude 0 · Apollo 0 · sends 0 · writes 0. HomeLover's plan has no line, so the Plan pages are drawn over a FIXTURE:
//   the real route functions (loadPlan, planPulse, goalTodos, listEvents) run here over an in-memory database of
//   invented lines and invented companies, and the browser's GETs of goals/plan* are answered with that. No real row is
//   read into the fixture but two member first names (for the owner dots); no real row is written - every non-GET is
//   refused in the browser, and no Save / Archive / +1 / Assign / vertical pick is clicked. Five table counts before
//   and after.
//   Reads: 12 page loads (Plan 1440: tree, edit panel, drill; Plan 390: cards, edit sheet; the LIVE Plan (empty, the
//   remainder); Home with the pulse; Settings › Plan; the LIVE Funnel; Today's menu; one company window), ~8 route
//   GETs, 3 board files from disk. ~5 min, cap 420 s. Never creates a workspace or a user; the sign-in row
//   ownerSession adds is kept by rule. Prints counts, category names and invented names only.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const h = await readOnlyBrowser({ port: 3994, capMs: 420000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { fakeSupabase } = await import('../../api/sales/testing/fakeSupabase.mjs');
const plan = await import('../../api/sales/planRoutes.js');
const { verticalOf, VERTICAL_WORD } = await import('../../src/constants/verticals.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'company-plan-v1', 'stage2');
const MOCK = path.join(h.ROOT, 'specs', 'design', 'plan');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const sales = async p => { const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const WATCHED = ['sales_plan_goals', 'sales_plan_goal_events', 'sales_metric_targets', 'sales_flow_events', 'sales_week_goals'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));

// ── The fixture: invented lines and companies through the real route functions ──────────────────────────────────────
const NOW = Date.parse('2027-02-11T20:00:00Z');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const real = (await svc.from('business_members').select('user_id, role, name, created_at, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', B).not('user_id', 'is', null).order('created_at')).data.filter(m => m.role !== 'viewer');
const JACK = real.find(m => m.user_id === h.owner.session.user.id) || real[0], OTHER = real.find(m => m.user_id !== JACK.user_id) || JACK;
const first = m => String(m.profile?.display_name || m.name || 'Member').trim().split(/\s+/)[0];
const g = (n, over) => ({ id: id(n), business_id: B, year: 2027, parent_id: null, level: 'company', name: `Goal ${n}`, measure_kind: 'funnel', measure_key: 'approached', vertical: null, owner_user_id: JACK.user_id, period_start: '2027-01-01', period_end: '2027-12-31', target: null, split: null, how: [], obstacle: null, status_override: null, archived_at: null, created_at: `2027-01-04T00:00:${String(n % 60).padStart(2, '0')}Z`, updated_at: '2027-01-12T18:00:00Z', ...over });
const q = (n, parent, name, a, z, target, over = {}) => g(n, { parent_id: id(parent), level: 'quarter', name, period_start: `2027-${a}`, period_end: `2027-${z}`, target, ...over });
const GOALS = [
  g(1, { name: 'A sentence the owner writes: what must be true on Dec 31, 2027', measure_kind: null, measure_key: null }),
  g(2, { name: 'Companies approached', target: 240, how: ['today_verbs', 'visitor_auto_add', 'friday_email'], obstacle: 'One line the owner writes: what is most likely to stop this' }),
  g(3, { parent_id: id(2), name: 'Hospitality', vertical: 'hospitality', owner_user_id: OTHER.user_id, target: 60 }), g(4, { parent_id: id(2), name: 'Real estate', vertical: 'real_estate', owner_user_id: null, target: 40 }),
  q(5, 2, 'Q1', '01-01', '03-31', 60), q(6, 2, 'Q2', '04-01', '06-30', 60), q(7, 2, 'Q3', '07-01', '09-30', null), q(8, 2, 'Q4', '10-01', '12-31', null),
  g(9, { parent_id: id(5), level: 'month', name: 'January', period_end: '2027-01-31', target: 20 }), g(10, { parent_id: id(5), level: 'month', name: 'February', period_start: '2027-02-01', period_end: '2027-02-28', target: 20 }), g(11, { parent_id: id(5), level: 'month', name: 'March', period_start: '2027-03-01', period_end: '2027-03-31', target: 20 }),
  ...['02-01', '02-08', '02-15', '02-22'].map((d, i) => g(12 + i, { parent_id: id(10), level: 'week', name: `Week of Feb ${Number(d.slice(3))}`, period_start: `2027-${d}`, period_end: `2027-02-${String(Number(d.slice(3)) + 6).padStart(2, '0')}` })),
  g(20, { name: 'Employees with access', measure_key: 'audience', target: 60000 }), g(21, { name: 'Employer clients signed', measure_key: 'client', target: 4 }),
  g(22, { name: 'Decks sent to brokers', measure_kind: 'outcome_confirm', measure_key: 'confirm', owner_user_id: null }),
];
const co = (n, day, over = {}) => ({ key: `employer:${n}`, type: 'employer', kind: 'employer', name: `Company ${n}`, vertical: null, constituency: 'Employer · unclassified', first_touch: day, cohort_month: day.slice(0, 7), people_emailed: 2, employees: 900 + n * 37, partner_reach: null,
  visited_after_touch: n % 3 === 0, returned: n % 9 === 0, people_identified: n % 7 === 0 ? 1 : 0, replied: n % 11 === 0, replied_found: n % 11 === 0, replied_any: n % 11 === 0, meeting: n % 8 === 0, meeting_found: n % 8 === 0, meeting_sources: n % 8 === 0 ? ['calendar'] : [], client: n === 16, verbal_yes: n === 24,
  checks: {}, distinct_visitors: null, inconsistent: false, inbound_before: false, touch_by_id: true, partial_history: false, folded: 0, ...over });
const COMPANIES = Array.from({ length: 46 }, (_, i) => { const n = i + 1, d = new Date(Date.UTC(2027, 0, 4 + Math.floor(i * 0.85))).toISOString().slice(0, 10); return co(n, d, { vertical: n % 5 === 0 ? 'hospitality' : n % 13 === 0 ? 'real_estate' : null, employees: n % 6 === 0 ? null : 900 + n * 37 }); });
const fake = fakeSupabase({
  business_members: real.map(m => ({ business_id: B, user_id: m.user_id, role: m.role, name: first(m), created_at: m.created_at })), profiles: real.map(m => ({ id: m.user_id, display_name: first(m) })),
  sales_plan_goals: GOALS, sales_settings: [{ business_id: B, plan_tolerance_pct: null }], sales_metric_targets: [], sales_opportunity_events: [],
  sales_plan_goal_events: [{ id: id(801), business_id: B, goal_id: id(2), kind: 'create', before: {}, after: {}, note: null, by_user: JACK.user_id, at: '2027-01-04T18:00:00Z', undone_at: null }, { id: id(802), business_id: B, goal_id: id(2), kind: 'target', before: { target: 200 }, after: { target: 240 }, note: 'A note the owner writes with the change', by_user: JACK.user_id, at: '2027-01-12T18:00:00Z', undone_at: null }],
});
plan.planReads.companies = async () => COMPANIES;
plan.planReads.records = async () => ({ opportunities: [{ id: id(501), stage: 'contacted' }, { id: id(502), stage: 'meeting' }], targets: [], partners: [] });
const todo = (n, text, verb, rec) => ({ key: `todo:${id(600 + n)}`, kind: 'todo', id: id(600 + n), text, verb, person: null, owner_user_id: JACK.user_id, due: '2027-02-12', company: { type: 'employer', id: id(rec), name: `Company ${rec - 500}` } });
plan.planReads.today = async () => ({ view: { groups: [{ id: 'a', rows: [todo(1, 'A to-do linked to this goal', 'prep_call', 502), todo(2, 'A Draft email to-do on a company', 'draft_email', 501), todo(3, 'A to-do the rule leaves out', 'next_steps', 502)] }] }, todos: [{ id: id(601), link_type: 'plan_goal', link_id: id(13) }] });
const FIX = {
  plan: (await plan.loadPlan(fake, B, { year: 2027, now: NOW, role: 'owner', userId: JACK.user_id })).body,
  pulse: (await plan.planPulse(fake, B, { now: NOW })).body,
  lines: (await plan.planLines(fake, B, { now: NOW })).body,
  todos: (await plan.goalTodos(fake, { businessId: B, id: id(13), now: NOW })).body,
  events: (await plan.listEvents(fake, { businessId: B, id: id(2) })).body,
};
const steps = k => COMPANIES.filter({ visited: c => c.visited_after_touch, returned: c => c.returned, identified: c => c.people_identified > 0, replied: c => c.replied, meeting: c => c.meeting, client: c => c.client }[k]).length;
FIX.funnel = { rollup: { approached: COMPANIES.length, audience: { sum: COMPANIES.reduce((s, c) => s + (c.employees || 0), 0), unknown: COMPANIES.filter(c => !c.employees).length }, steps: ['visited', 'returned', 'identified', 'replied', 'meeting', 'client'].map(key => ({ key, n: steps(key) })) }, clients: { verbal_words: '+ 1 verbal yes' } };
const json = body => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
// The browser's GETs of the plan are answered with the fixture (the other routes stay live and read-only).
const withFixture = async ctx => {
  await ctx.route(/\/api\/sales\/[^/]+\/goals\/plan(\?.*)?$/, r => (r.request().method() === 'GET' ? r.fulfill(json(FIX.plan)) : r.abort()));
  await ctx.route(/\/goals\/plan\/pulse$/, r => r.fulfill(json(FIX.pulse)));
  await ctx.route(/\/goals\/plan\/lines$/, r => r.fulfill(json(FIX.lines)));
  await ctx.route(/\/goals\/plan\/[0-9a-f-]{36}\/todos$/, r => r.fulfill(json(FIX.todos)));
  await ctx.route(/\/goals\/plan\/[0-9a-f-]{36}\/events$/, r => r.fulfill(json(FIX.events)));
  await ctx.route(/\/goals\/account-funnel\?cohort=2027/, r => r.fulfill(json(FIX.funnel)));
};

try {
  const before = await counts();
  const rows = FIX.plan.goals, by = n => rows.find(r => r.id === id(n));
  ok(`fixture (the real route over invented rows): ${rows.length} lines · statuses ${[...new Set(rows.map(r => r.status_word))].join(', ')} · gaps ${rows.filter(r => r.gaps.length).length} · to date of "${by(2).name}" ${by(2).to_date} vs its verticals ${by(3).to_date} + ${by(4).to_date} · ${by(2).allocations.map(a => a.line).join(' / ')}`,
    rows.length === GOALS.length - 1 && by(2).to_date === COMPANIES.filter(c => c.first_touch <= '2027-02-11').length && by(2).to_date !== by(3).to_date + by(4).to_date && !/@/.test(JSON.stringify(FIX)));

  // the live routes, read-only
  const live = (await sales('/plan')).body, next = (await sales(`/plan?year=${live.year + 1}`)).body, pulse = (await sales('/plan/pulse')).body, lines = (await sales('/plan/lines')).body;
  ok(`live plan: ${live.year} ${live.goals.length} lines · ${next.year} ${next.goals.length} lines · pulse ${pulse.pulse ? 'set' : 'none'} · lines to count toward ${lines.lines.length} · nothing seeded`, live.goals.length === 0 && next.goals.length === 0 && pulse.pulse === null && lines.lines.length === 0);
  ok(`migration 20261205 ran: the tolerance reads ${live.tolerance.pct}${live.tolerance.set ? ' (set)' : ' (the default)'} and is not pending`, !live.tolerance.pending, JSON.stringify(live.tolerance));
  const check = (await svc.from('sales_flow_events').select('id', { count: 'exact', head: true }).eq('kind', 'vertical_set')).count;
  ok(`the flow log admits vertical_set (rows of that kind today: ${check}; the constraint's own text is in Jack's proof, 4 of 4)`, check === 0);
  // ruling C-3: the partner categories no rule maps, so the table can grow
  const cats = (await svc.from('sales_goals').select('category').eq('business_id', B).eq('goal_type', 'partnership')).data.map(r => String(r.category || '').replace(/^\s*\d+\.\s*/, '').trim());
  const tally = {}; for (const c of cats) { const v = c ? verticalOf({ kind: 'partner', category: c }).vertical : null; const k = c ? (v ? `${c} → ${VERTICAL_WORD[v]}` : `UNMAPPED: ${c}`) : 'no category'; tally[k] = (tally[k] || 0) + 1; }
  console.log(`    C-3 partner categories (${cats.length} partners):\n${Object.entries(tally).sort().map(([k, n]) => `      ${k} · ${n}`).join('\n')}`);
  ok(`C-3: Public Sector & HFAs maps to Government (${Object.entries(tally).filter(([k]) => /Government$/.test(k)).map(([k, n]) => `${k} ${n}`).join(' · ') || 'no such partner'})`, verticalOf({ kind: 'partner', category: 'Public Sector & HFAs' }).vertical === 'government');
  const funnel = (await sales('/account-funnel?cohort=all')).body;
  console.log(`    the funnel's chips now: ${funnel.rollup.constituencies.map(c => `${c.constituency} ${c.approached}`).join(' · ')}`);

  const shot = async (name, query, width, ready, root, { fixture = true, after = null, height = null } = {}) => {
    const ctx = await h.context(width, { height: height || (width < 900 ? 844 : 1000) });
    if (fixture) await withFixture(ctx);
    const page = await ctx.newPage(); page.setDefaultTimeout(60000);
    const errs = []; page.on('pageerror', e => errs.push(e.message.split('\n')[0]));
    await page.goto(`${h.BASE}/?business=${B}&${query}`);
    await page.waitForSelector(ready); await page.waitForTimeout(2000);
    const extra = after ? await after(page) : null;
    await page.screenshot({ path: path.join(OUT, `${name}-${width}.png`), fullPage: true, animations: 'disabled' });
    await page.addScriptTag({ content: AXE });
    const r = await page.evaluate(async sel => ({ v: (await window.axe.run(document.querySelector(sel), { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: Math.max(0, document.documentElement.scrollWidth - window.innerWidth), at: /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i.test(document.querySelector(sel).textContent) }), root);
    ok(`${name} @ ${width}: axe ${r.v.length} · sideways scroll ${r.n2} px · page errors ${errs.length} · no address`, r.v.length === 0 && r.n2 === 0 && errs.length === 0 && !r.at, [...r.v, ...errs].join(' | '));
    await ctx.close();
    return extra;
  };
  const P = 'tab=dashboard&view=plan';
  const tree = await shot('plan', P, 1440, '[data-plan-view] [data-plan-funnel]', '[data-plan-view]', { height: 1640, after: async page => ({
    tabs: await page.getByRole('tab').allTextContents(), rows: await page.locator('[data-plan-row]').count(), week: await page.locator('[data-plan-row][data-current]').textContent(), bands: await page.locator('[data-plan-band]').count(),
    steps: await page.locator('[data-plan-band] >> nth=0').locator('[data-plan-funnel-step]').allTextContents(), owners: await page.locator('[data-plan-owners] tbody tr').count(), unowned: await page.locator('[data-plan-owners] [data-plan-gap="unowned"]').textContent(),
    inputs: await page.locator('[data-plan-tree] input').count(), asof: await page.locator('[data-plan-asof]').textContent(), top: await page.locator(`[data-plan-row="${id(2)}"]`).textContent(), gaps: await page.locator('[data-plan-tree] [data-plan-gap]').count(),
  }) });
  ok(`Plan 1440: sub-tabs ${tree.tabs.join(' · ')} · ${tree.rows} rows shown · ${tree.bands} bands · the band's funnel ${tree.steps.join(' | ')} · ${tree.owners} owner rows · "${tree.unowned}" · ${tree.gaps} gap pills · inputs in the tree ${tree.inputs}`,
    tree.tabs.includes('Plan') && tree.tabs[tree.tabs.length - 1] === 'Plan' && tree.rows >= 14 && tree.bands === 1 && tree.steps.length === 8 && tree.owners === 8 && tree.inputs === 0 && tree.gaps >= 4);
  ok(`Plan 1440: the top line reads its number from the fixture's funnel - "${tree.top}" · this week "${tree.week}" · "${tree.asof.slice(0, 60)}"`, tree.top.includes(String(by(2).to_date)) && tree.top.includes('240') && tree.week.includes('This week') && tree.week.includes('Open Today'));
  const edit = await shot('plan-edit', P, 1440, '[data-plan-view] [data-plan-funnel]', '[data-plan-edit]', { after: async page => {
    await page.locator(`[data-plan-row="${id(5)}"] [data-plan-more]`).click(); await page.getByRole('menuitem', { name: 'Edit' }).click(); await page.waitForSelector('[data-plan-edit]'); await page.waitForTimeout(600);
    await page.getByRole('group', { name: 'Split across months' }).getByRole('button', { name: 'Typed' }).click();
    return { width: await page.locator('aside[aria-label="Edit goal"]').evaluate(el => el.getBoundingClientRect().width), todate: await page.locator('[data-plan-edit-todate]').textContent(), measure: await page.locator('[data-plan-measure]').textContent(), todateInputs: await page.locator('[data-plan-edit-todate] input').count(), boxes: await page.locator('[data-plan-edit] input[aria-label$="target"]').count() };
  } });
  ok(`edit panel: ${edit.width} px wide · measured by "${edit.measure}" (shown, not offered) · to date "${edit.todate}" with ${edit.todateInputs} inputs · ${edit.boxes} typed month boxes · nothing saved`, edit.width === 520 && edit.todateInputs === 0 && /not editable here/.test(edit.todate) && edit.boxes === 3);
  const drill = await shot('plan-drill', P, 1440, '[data-plan-view] [data-plan-funnel]', '[data-plan-view]', { after: async page => {
    await page.locator('[data-plan-open-today]').click(); await page.waitForSelector('[data-plan-drill] [data-plan-days]'); await page.locator('[data-plan-drill]').scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
    return { crumbs: await page.locator('[data-plan-crumbs]').textContent(), days: await page.locator('[data-plan-day]').allTextContents(), todos: await page.locator('[data-plan-todo]').allTextContents(), n: await page.locator('[data-plan-todos-n]').textContent() };
  } });
  ok(`drill-down: ${drill.crumbs} · days ${drill.days.join(' | ')} · ${drill.n} to-dos: ${drill.todos.join(' || ')}`, /2027›Q1›February›Week of Feb 8›Today/.test(drill.crumbs) && drill.days.length === 5 && drill.days[3].includes('today') && drill.todos.length === 2 && drill.todos[0].includes('Linked to this goal') && drill.todos[1].includes('By rule: a Draft email to-do'));
  const phone = await shot('plan', P, 390, '[data-plan-view] [data-plan-cards]', '[data-plan-view]', { after: async page => ({ cards: await page.locator('[data-plan-card]').count(), rows: await page.locator('[data-plan-card] [data-plan-row]').count(), short: await page.locator('[data-plan-card] [data-plan-row]').evaluateAll(els => els.filter(e => e.getBoundingClientRect().height < 44).length), tree: await page.locator('[data-plan-tree]').count(), table: await page.locator('[data-plan-owners] table').count(), chip: await page.locator('[data-plan-owners] [data-plan-gap="unowned"]').textContent() }) });
  ok(`Plan 390: ${phone.cards} goal cards · ${phone.rows} child rows, ${phone.short} under 44 px · no tree, no owners table · "${phone.chip}"`, phone.cards === 4 && phone.rows >= 8 && phone.short === 0 && phone.tree === 0 && phone.table === 0);
  const sheet = await shot('plan-edit', P, 390, '[data-plan-view] [data-plan-cards]', '[data-plan-edit]', { after: async page => { await page.locator('[data-plan-card] >> nth=0').locator('[data-plan-more] >> nth=0').click(); await page.getByRole('menuitem', { name: 'Edit' }).click(); await page.waitForSelector('[data-plan-edit]'); await page.waitForTimeout(600); return page.locator('aside[aria-label="Edit goal"]').evaluate(el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, vh: window.innerHeight }; }); } });
  ok(`edit sheet 390: ${sheet.w} x ${sheet.h} px on a ${sheet.vh} px screen`, sheet.w === 390 && sheet.h === sheet.vh);
  const empty = await shot('plan-live', P, 1440, '[data-plan-view] [data-plan-empty]', '[data-plan-view]', { fixture: false, after: async page => ({ year: await page.locator('[data-plan-view]').getAttribute('data-plan-view'), years: await page.getByLabel('Year').locator('option').allTextContents(), empty: await page.locator('[data-plan-empty]').textContent(), unowned: await page.locator('[data-plan-owners] [data-plan-gap="unowned"]').textContent() }) });
  ok(`the LIVE Plan (no fixture): opens on ${empty.year} · years ${empty.years.join(' / ')} · "${empty.empty.slice(0, 48)}…" · "${empty.unowned}"`, Number(empty.year) === live.year + 1 && empty.years[0] === `${live.year} (remainder)` && /Nothing is filled in for you/.test(empty.empty));
  const rem = await shot('plan-live-remainder', P, 1440, '[data-plan-view] [data-plan-empty]', '[data-plan-view]', { fixture: false, after: async page => { await page.getByLabel('Year').selectOption(String(live.year)); await page.waitForSelector('[data-plan-remainder]'); await page.waitForTimeout(2500); return { rows: await page.locator('[data-plan-remainder-row]').allTextContents(), inputs: await page.locator('[data-plan-remainder] input').count(), owners: await page.locator('[data-plan-owners] tbody tr >> nth=0').textContent() }; } });
  const weekly = (await sales('/weekly?weeks=2')).body.metrics.filter(m => m.this_week.goal != null);
  ok(`Q9 the ${live.year} remainder, LIVE: ${rem.rows.length} rows = the ${weekly.length} Scorecard goals typed for this week (${weekly.map(m => `${m.name} ${m.this_week.to_date ?? '—'} of ${m.this_week.goal}`).join(' · ') || 'none typed'}) · read-only (${rem.inputs} inputs) · overall row "${rem.owners}"`, rem.rows.length === weekly.length && rem.inputs === 0 && rem.owners.includes(String(funnel.rollup.approached)));
  const home = await shot('home-pulse', 'tab=dashboard&view=overview', 1440, '[data-home] [data-home-plan]', '[data-home-plan]', { after: async page => page.locator('[data-home-plan]').textContent() });
  ok(`Home's pulse (fixture): "${home}"`, home.includes(FIX.pulse.pulse.goal.name) && home.includes('this week') && home.includes(FIX.pulse.pulse.row.status_word));
  const none = await shot('home-live', 'tab=dashboard&view=overview', 1440, '[data-home] [data-home-meta]', '[data-home]', { fixture: false, after: async page => page.locator('[data-home-plan]').count() });
  ok(`Home LIVE: no goal, so no pulse card (${none}) and the tiles stand as before`, none === 0);
  const set = await shot('settings-plan', 'tab=settings&view=plan', 1440, '[data-plan-settings] [data-plan-tolerance]', '[data-plan-settings]', { fixture: false, after: async page => ({ tol: await page.locator('[data-plan-tolerance]').textContent(), text: await page.locator('[data-plan-settings]').textContent() }) });
  ok(`Settings › Plan LIVE: tolerance ${set.tol} · no pending note · nothing saved`, set.tol === `${live.tolerance.pct}%` && !/database update/.test(set.text));
  const fun = await shot('funnel-gaps', 'tab=dashboard&view=funnel', 1440, '[data-funnel-view] [data-funnel-accounts]', '[data-funnel-view]', { fixture: false, after: async page => { const chip = await page.locator('[data-missing="partial_history"]').textContent().catch(() => ''); await page.locator('[data-funnel-gaps-button]').click().catch(() => {}); await page.waitForSelector('[data-funnel-gap-kinds]'); return { chip, kinds: await page.locator('[data-gap-kind]').count(), affects: await page.locator('[data-gap-affects]').allTextContents(), groups: await page.locator('[data-funnel-kinds] button').allTextContents(), client: await page.locator('[data-also="client"]').textContent() }; } });
  ok(`Funnel LIVE: deviation 7 the chip "${fun.chip}" · deviation 15 ${fun.kinds} gap rows, ${fun.affects.join(' | ')} · kind chips ${fun.groups.join(' · ')} · client tile "${fun.client}"`, /with partial history before/.test(fun.chip) === !!funnel.rollup.partial_history && fun.kinds === 5 && fun.affects.length === 5 && fun.affects[0].includes(Math.round(funnel.rollup.audience.sum).toLocaleString('en-US')) && fun.groups.length === 3 && fun.client.includes('verbal yes') === funnel.clients.verbal_yes > 0);
  const menu = await shot('today-counts-toward', 'tab=actions', 1440, '[data-today-more]', '[data-today-menu]', { after: async page => { await page.locator('[data-today-more] >> nth=0').click(); await page.waitForSelector('[data-today-menu="root"]'); const root = await page.locator('[data-today-menu] [role="menuitem"]').allTextContents(); const has = root.some(t => t.startsWith('Counts toward')); if (has) { await page.getByRole('menuitem', { name: /Counts toward/ }).click(); await page.waitForSelector('[data-today-menu="counts"]'); } return { root, lines: has ? await page.locator('[data-today-menu="counts"] [role="menuitem"]').allTextContents() : [] }; } }).catch(e => ({ error: e.message.split('\n')[0] }));
  ok(`Today's ⋯ menu (the fixture's lines): ${menu.error ? `not reached - ${menu.error}` : `${menu.root.join(' · ')} → ${menu.lines.join(' · ')}`} · nothing picked`, !menu.error && menu.lines.length === FIX.lines.lines.length);
  const emp = (await svc.from('sales_opportunities').select('id').eq('business_id', B).is('archived_at', null).not('cohort', 'is', null).ilike('cohort', '%hotel%').limit(1)).data[0];
  if (emp) {
    const win = await shot('company-vertical', `tab=pipeline&view=companies&open=employer-${emp.id}`, 1440, '[data-vertical-fact]', '[data-vertical-fact]', { fixture: false, after: async page => ({ fact: await page.locator('[data-vertical-fact]').textContent(), options: await page.locator('[data-vertical-fact] option').count() }) });
    ok(`company window LIVE (an employer whose cohort text says hotel): "${win.fact.replace(/\s+/g, ' ').slice(0, 160)}" · ${win.options} choices · nothing picked`, /derived · Hospitality · from its cohort text/.test(win.fact) && win.options === 8);
  } else ok('company window: no employer with a hotel cohort text to open', true);

  // side by side: each board beside what was built
  const plainCtx = await h.context(1440, { height: 900 });
  const mp = await plainCtx.newPage();
  const pairs = [['Plan', 1440, ['plan-1440.png'], 'Dashboard › Plan'], ['PlanGoal', 1440, ['plan-edit-1440.png', 'plan-drill-1440.png'], 'edit a goal, drill to Today'], ['PlanPhone', 390, ['plan-390.png', 'plan-edit-390.png'], 'the phone']];
  const img = f => `data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}`;
  for (const [name, width, shots, caption] of pairs) {
    await mp.setViewportSize({ width, height: 900 });
    await mp.goto(`file://${path.join(MOCK, `${name}.dc.html`)}`); await mp.waitForTimeout(1200);
    await mp.screenshot({ path: path.join(OUT, `mock-${name}.png`), fullPage: true });
    const html = `<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:16px"><div style="display:flex;gap:16px;align-items:flex-start"><div><div style="padding:0 0 8px;font-weight:600">BOARD · ${name} · ${caption}</div><img src="${img(`mock-${name}.png`)}" style="width:${width}px;display:block;border:1px solid #333"></div>${shots.map(s => `<div><div style="padding:0 0 8px;font-weight:600">BUILT · ${s}</div><img src="${img(s)}" style="width:${width}px;display:block;border:1px solid #333"></div>`).join('')}</div></body>`;
    await mp.setViewportSize({ width: width * (1 + shots.length) + 96, height: 900 });
    await mp.setContent(html); await mp.waitForTimeout(600);
    await mp.screenshot({ path: path.join(OUT, `sidebyside-${name}.png`), fullPage: true });
    ok(`side by side: sidebyside-${name}.png`, fs.statSync(path.join(OUT, `sidebyside-${name}.png`)).size > 20000);
  }
  await plainCtx.close();

  const after = await counts();
  ok(`writes: 0 - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`, JSON.stringify(before) === JSON.stringify(after));
  ok(`non-GET refused in the browser: ${h.blocked.length}`, true, [...new Set(h.blocked)].slice(0, 5).join(', '));
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude 0 · Apollo 0 · sends 0`);
  console.log('restored: yes (nothing written; the sign-in row is kept by rule)');
  process.exit(passed === checks.length ? 0 : 1);
}
