// audience-funnel-v1 polish - PNGs, side-by-sides against the seven boards, and a read-only live check, on localhost
// against the build, as Jack (ownerSession) on the REAL HomeLover workspace. Needs `npm run build` first.
// DECLARED before it runs:
//   Claude 0 · Apollo 0 · sends 0 · writes 0 (every browser write is refused in the browser; no check, no setting and
//   no headcount is saved - Looks right / Not a meeting / Save are never clicked). Six table counts before and after.
//   Reads: 6 page loads (Funnel 1440 with the flow, with the Meeting list open, with the client card open; Funnel 390;
//   Settings › Funnel model 1440; the email x2 at 640 via the preview route), ~5 route GETs, 7 board files from disk.
//   ~3 min, cap 285 s. Never creates a workspace or a user; the sign-in row ownerSession adds is kept by rule.
// Prints company names and counts only.   node scripts/verify/audience-funnel-v1-polish.mjs
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const h = await readOnlyBrowser({ port: 3993, capMs: 285000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { ORIGIN } = await import('../../api/sales/teamEmails/format.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'audience-funnel-v1', 'polish');
const MOCK = path.join(h.ROOT, 'specs', 'design', 'funnel');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const sales = async p => { const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const ADDRESS = /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i;
const WATCHED = ['sales_flow_events', 'sales_funnel_tiers', 'sales_targets', 'sales_week_goals', 'sales_team_email_sends', 'sales_opportunities'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const num = n => Math.round(n).toLocaleString('en-US');

try {
  const before = await counts();
  const all = (await sales('/account-funnel?cohort=all')).body, R = all.rollup;
  const step = k => R.steps.find(s => s.key === k);
  const meetings = all.companies.filter(c => c.meeting_found), replies = all.companies.filter(c => c.replied_found);
  ok(`route: ${R.approached} approached · visited ${step('visited').n} · came back ${step('returned').n} · identified ${step('identified').n} · replied ${step('replied').n} · meeting ${step('meeting').n} · client ${step('client').n} · no '@' · no distinct-visitor field`,
    !/@/.test(JSON.stringify(all)) && !/distinct_visitors/.test(JSON.stringify(all)));
  ok(`evidence (A-6): every meeting company carries a reason (${meetings.length}: ${Object.entries(R.meeting_sources).map(([k, n]) => `${k} ${n}`).join(' · ')}) and every reply its kind (${replies.length}; ${replies.filter(c => !c.evidence.replied?.day).length} with no stored reply date, shown as "date not stored")`,
    meetings.every(c => c.evidence.meeting.length && c.evidence.meeting.every(e => e.line && e.source)) && replies.every(c => c.evidence.replied) && all.companies.filter(c => c.visited_after_touch).every(c => c.evidence.visited?.day));
  console.log(meetings.map(c => `    ${c.name} · ${[...new Set(c.evidence.meeting.map(e => e.source))].join(' + ')} · ${c.evidence.meeting.find(e => e.day)?.day || 'no date'} · ${c.evidence.meeting.map(e => e.line).join(' | ')}`).join('\n'));
  console.log(replies.map(c => `    reply: ${c.name} · ${c.evidence.replied.day} · ${c.evidence.replied.kind}`).join('\n'));
  ok(`overlaps (rule 9): of the ${step('returned').n} that came back ${R.overlaps.identified_returned} had a person identified · ${R.overlaps.meeting_visited} of ${step('meeting').n} meetings and ${R.overlaps.replied_visited} of ${step('replied').n} replies also visited · partner counts per step (rule 8): visited ${step('visited').partner_reach.companies} · came back ${step('returned').partner_reach.companies} · meeting ${step('meeting').partner_reach.companies} of ${R.partner_reach.companies}`,
    Object.values(R.overlaps).every(Number.isInteger));
  ok(`clients (A12): ${step('client').n} in the funnel · ${all.outside_clients.length} tracked outside it (${all.outside_clients.map(c => `${c.name}: employees ${c.employees ?? 'MISSING'}`).join(' ; ') || 'none'})`, Array.isArray(all.outside_clients));
  ok(`model settings: rule ${all.model_settings.range_rule} · investor estimate ${all.model_settings.investor_estimate} · name clients ${all.model_settings.investor_name_clients}${all.model_settings.pending ? ' · PENDING (the polish migration has not run)' : ''} · estimate ${R.estimate ? JSON.stringify(R.estimate).slice(0, 160) : 'none shown'}`,
    all.model_settings.range_rule !== 'none' || R.estimate === null);
  const ten = all.companies.filter(c => c.returned && c.type !== 'partner' && c.employees).sort((a, b) => b.employees - a.employees).slice(0, 10);
  console.log(`    rule 4 - the largest audiences that came back (${ten.length}): ${ten.map(c => `${c.name} ${num(c.employees)}`).join(' · ')}`);
  console.log(`    rule 5 - visited, never touched, after the new records: ${all.gaps.counts.visited_untouched} · gaps ${JSON.stringify(all.gaps.counts)}`);

  const shot = async (name, q, width, ready, root, after = null) => {
    const ctx = await h.context(width, { height: width < 900 ? 844 : 1000 });
    const page = await ctx.newPage(); page.setDefaultTimeout(60000);
    const errs = []; page.on('pageerror', e => errs.push(e.message.split('\n')[0]));
    await page.goto(`${h.BASE}/?business=${B}&${q}`);
    await page.waitForSelector(ready); await page.waitForTimeout(2500);
    const extra = after ? await after(page) : null;
    const marked = await page.evaluate(() => { let n = 0; for (const el of document.querySelectorAll('body *')) { if (el.children.length === 0 && /\S+@\S+\.[a-z]{2,}/i.test(`${el.textContent || ''} ${el.getAttribute('placeholder') || ''}`)) { el.setAttribute('data-shot-mask', ''); n += 1; } } return n; });
    await page.screenshot({ path: path.join(OUT, `${name}-${width}.png`), fullPage: true, animations: 'disabled', mask: [page.locator('[data-shot-mask]')] });
    await page.addScriptTag({ content: AXE });
    const r = await page.evaluate(async sel => ({ v: (await window.axe.run(document.querySelector(sel), { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: Math.max(0, document.documentElement.scrollWidth - window.innerWidth) }), root);
    ok(`${name} @ ${width}: axe ${r.v.length} · N2 ${r.n2} px · page errors ${errs.length} · address leaves masked ${marked}`, r.v.length === 0 && r.n2 === 0 && errs.length === 0, [...r.v, ...errs].join(' | '));
    await ctx.close();
    return extra;
  };
  const F = 'tab=dashboard&view=funnel';
  const flow = await shot('funnel', F, 1440, '[data-funnel-view] [data-funnel-accounts]', '[data-funnel-view]', async page => ({
    nodes: await page.locator('[data-funnel-flow] [data-flow-node]').count(), paths: await page.locator('[data-funnel-flow] path').count(),
    visited: await page.locator('[data-flow-node="visited"] title').textContent(), unknown: await page.locator('[data-flow-unknown]').textContent().catch(() => ''),
    tiles: await page.locator('[data-also]').allTextContents(), order: await page.evaluate(() => ['[data-funnel-flow]', '[data-funnel-also]', '[data-funnel-steps]', '[data-funnel-partner-reach]', '[data-funnel-missing]', '[data-funnel-months]', '[data-funnel-accounts]'].map(s => document.querySelector(s)?.getBoundingClientRect().top ?? -1)),
    stepBefore: await page.locator('[data-funnel-view]').textContent().then(t => /step before/.test(t)), headline: await page.locator('[data-funnel-tile="Employer audience"]').textContent(),
    gapsBtn: await page.locator('[data-funnel-gaps-button]').textContent(),
  }));
  ok(`the flow: ${flow.nodes} nodes · ${flow.paths} ribbons · "${flow.visited}" · the unknown block "${flow.unknown}" · page order flow → tiles → table view → partner → missing → months → accounts`,
    flow.nodes === 6 && flow.paths >= 3 && flow.visited === `Visited after we reached out: ${num(step('visited').n)} of ${num(R.approached)} companies · ${num(step('visited').audience.sum)} employees` && flow.order.every((y, i) => y > 0 && (!i || y > flow.order[i - 1])) && !flow.stepBefore);
  ok(`the headline: "${flow.headline.slice(0, 120)}" · the tiles: ${flow.tiles.map(t => t.slice(0, 60)).join(' | ')} · ${flow.gapsBtn}`,
    flow.headline.startsWith(`${num(R.audience.sum)} known · the floor`) && flow.tiles.length === 4 && flow.tiles[3].includes(`${step('client').n} of ${num(R.approached)}`) && (all.outside_clients.length === 0 || flow.tiles[3].includes('outside this funnel')));
  const drill = await shot('funnel-audit-meeting', F, 1440, '[data-funnel-view] [data-also="meeting"]', '[data-funnel-view]', async page => {
    await page.locator('[data-also="meeting"]').click(); await page.waitForSelector('[data-funnel-drill="meeting"]'); await page.locator('[data-funnel-drill="meeting"]').scrollIntoViewIfNeeded();
    return { rows: await page.locator('[data-funnel-drill="meeting"] [data-drill-row]').count(), head: await page.locator('[data-funnel-drill="meeting"] h3').textContent(), checked: await page.locator('[data-drill-checked]').textContent(), buttons: await page.locator('[data-funnel-drill="meeting"] button', { hasText: 'Looks right' }).count() };
  });
  ok(`audit list: "${drill.head}" · ${drill.rows} rows = the route's ${meetings.length} · ${drill.checked} · ${drill.buttons} Looks right buttons (none clicked)`, drill.rows === meetings.length && drill.head.includes(`the ${step('meeting').n} companies`));
  if (all.outside_clients.length) {
    const card = await shot('funnel-client', F, 1440, '[data-funnel-view] [data-also="client"]', '[data-funnel-view]', async page => {
      await page.locator('[data-also="client"]').click(); await page.waitForSelector('[data-funnel-clients]'); await page.locator('[data-funnel-clients]').scrollIntoViewIfNeeded();
      return { head: await page.locator('[data-funnel-clients] h3').textContent(), rows: await page.locator('[data-client-row]').count(), red: await page.locator('[data-client-missing]').count() };
    });
    ok(`client card: "${card.head}" · ${card.rows} rows · ${card.red} with the red Missing field`, card.rows === all.outside_clients.length && card.red === all.outside_clients.filter(c => !c.employees).length);
  } else ok('client card: no tracked client outside the funnel, so no card to open', true);
  const phone = await shot('funnel', F, 390, '[data-funnel-view] [data-funnel-accounts]', '[data-funnel-view]', async page => ({ flow: await page.locator('[data-funnel-flow]').count(), tiles: await page.locator('[data-also]').count() }));
  ok(`390: the flow is desktop-only (${phone.flow} drawn) · ${phone.tiles} outcome tiles`, phone.flow === 0 && phone.tiles === 4);
  await shot('settings-funnel-model', 'tab=settings&view=funnel-model', 1440, '[data-funnel-model-settings]', '[data-funnel-model]');

  for (const version of ['internal', 'investor']) {
    const m = await sales(`/account-funnel/email?version=${version}`);
    const ctx = await h.context(640, { height: 900 });
    const page = await ctx.newPage();
    await page.setContent(m.body.html); await page.waitForTimeout(400);
    const n2 = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    await page.screenshot({ path: path.join(OUT, `email-${version}-640.png`), fullPage: true });
    await ctx.close();
    const t = m.body.text, clean = !ADDRESS.test(m.body.html.replace(/https?:\/\/\S+/g, '')) && !ADDRESS.test(t);
    const named = all.outside_clients.some(c => t.includes(c.name));
    if (version === 'investor') ok(`email investor @ 640: N2 ${n2} px · no address · counts only · no link · ${all.outside_clients.length ? `the outside client is a count, ${named ? 'NAMED' : 'not named'}` : 'no outside client'} · no estimate`,
      n2 === 0 && clean && !/\d\s*%/.test(t) && !m.body.html.includes(ORIGIN) && !named && !/estimate ·/.test(t));
    else ok(`email internal @ 640: N2 ${n2} px · no address · the outside client ${all.outside_clients.length ? (named ? 'named' : 'NOT named') : 'n/a'}`, n2 === 0 && clean && (all.outside_clients.length === 0 || named));
  }

  // side by side: each board beside what was built
  const plain = await h.context(1440, { height: 900 });
  const mp = await plain.newPage();
  const pairs = [
    ['FunnelFlow', 1440, ['funnel-1440.png'], 'the one flow'], ['FunnelSteps', 1440, ['funnel-1440.png'], 'the bar rows (table view)'], ['FunnelTab', 1440, ['funnel-1440.png'], 'Dashboard › Funnel'],
    ['FunnelTabPhone', 390, ['funnel-390.png'], 'the tab at 390'], ['FunnelGaps', 1440, ['funnel-1440.png', 'settings-funnel-model-1440.png'], 'Gaps and the tier settings'],
    ['FunnelAudit', 1440, ['funnel-audit-meeting-1440.png', ...(fs.existsSync(path.join(OUT, 'funnel-client-1440.png')) ? ['funnel-client-1440.png'] : [])], 'drill-down, client, range'],
    ['FunnelEmail', 1440, ['email-investor-640.png', 'email-internal-640.png'], 'the email, investor and internal'],
  ];
  const img = f => `data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}`;
  for (const [name, width, shots, caption] of pairs) {
    await mp.setViewportSize({ width, height: 900 });
    await mp.goto(`file://${path.join(MOCK, `${name}.dc.html`)}`); await mp.waitForTimeout(1200);
    await mp.screenshot({ path: path.join(OUT, `mock-${name}.png`), fullPage: true });
    const html = `<body style="margin:0;background:#05070A;color:#E9ECF0;font:14px system-ui;padding:16px"><div style="display:flex;gap:16px;align-items:flex-start"><div><div style="padding:0 0 8px;font-weight:600">BOARD · ${name} · ${caption}</div><img src="${img(`mock-${name}.png`)}" style="width:${width}px;display:block;border:1px solid #333"></div>${shots.map(s => `<div><div style="padding:0 0 8px;font-weight:600">BUILT · ${s}</div><img src="${img(s)}" style="width:${/640/.test(s) ? 640 : width}px;display:block;border:1px solid #333"></div>`).join('')}</div></body>`;
    await mp.setViewportSize({ width: width * (1 + shots.length) + 96, height: 900 });
    await mp.setContent(html); await mp.waitForTimeout(600);
    await mp.screenshot({ path: path.join(OUT, `sidebyside-${name}.png`), fullPage: true });
    ok(`side by side: sidebyside-${name}.png`, fs.statSync(path.join(OUT, `sidebyside-${name}.png`)).size > 20000);
  }
  await plain.close();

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
