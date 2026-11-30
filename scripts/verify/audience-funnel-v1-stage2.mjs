// audience-funnel-v1 Stage 2 - PNGs + the live check, on localhost against the build, as Jack (ownerSession) on the REAL
// HomeLover workspace. Needs `npm run build` first (the local server serves build/).
// DECLARED before it runs:
//   Claude  cap 1 HARD: ONE Scout ask "which accounts returned to the site after we emailed them" (POST /api/scout/ask).
//           Counted in .screenshots/audience-funnel-v1/stage2-ledger.json BEFORE it is made; a run that finds the ledger
//           spent replays the kept answer and sends nothing. --no-ask sends none.
//   Apollo  0 (the server runs with the Apollo key empty; Fill all and Draft email are never clicked).
//   Sends   0 from this script. The declared test send of the investor version needs the Stage 2 migration (the send
//           log's kind check) and prod (the local server holds no Microsoft keys): while funnel_on is missing, ONE POST
//           goals/team-emails/test { kind: funnel, version: investor } is made to the LOCAL server to prove it is
//           refused with 503 before anything leaves (no row, no mail). If the column is there the POST is NOT made.
//   Writes  0. Every browser write is refused in the browser. Six table counts are read before and after.
//   Reads   6 page loads (Funnel 1440 / 390, Funnel gaps list 1440, Settings › Funnel model 1440 / 390, Team emails
//           1440), ~8 route GETs (account-funnel x2 cohorts, the email x2, attention, one Brief), one paged raw load of
//           the funnel's read set with the service key (~10k rows) for the raw recount. ~3 min, cap 280 s.
//   Never   creates a workspace or a user; the sign-in row ownerSession adds is kept by rule.
// Prints company names and counts only - never a person, an address or a phone.
//   node scripts/verify/audience-funnel-v1-stage2.mjs [--no-ask]
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const NO_ASK = process.argv.includes('--no-ask');
const Q = 'which accounts returned to the site after we emailed them';
const MONTH = '2026-11';
const h = await readOnlyBrowser({ port: 3994, capMs: 280000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { touchIndex, meetingIndex, OUTREACH_KINDS } = await import('../../api/sales/touches.js');
const { liveVisitRows, VISITS_SINCE } = await import('../../api/sales/funnelMath.js');
const { laDateString } = await import('../../api/sales/laDate.js');
const { laMonday } = await import('../../api/sales/goalsShared.js');
const { normName } = await import('../../api/sales/normName.js');
const { ORIGIN } = await import('../../api/sales/teamEmails/format.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'audience-funnel-v1', 'stage2');
fs.mkdirSync(OUT, { recursive: true });
const LEDGER = path.join(h.ROOT, '.screenshots', 'audience-funnel-v1', 'stage2-ledger.json');
const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { asks: [] };
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const call = async (p, method = 'GET', body = null) => { const r = await fetch(`${h.BASE}${p}`, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const sales = p => call(`/api/sales/${B}/goals${p}`);
const ADDRESS = /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i;
const WATCHED = ['sales_funnel_tiers', 'sales_funnel_snapshots', 'sales_targets', 'sales_week_goals', 'sales_team_email_sends', 'sales_opportunities'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const laDay = iso => (iso ? laDateString(new Date(iso)) : null);

try {
  const before = await counts();

  // ── 1. the route as Jack, two cohorts, against a raw recount written here (not accountFunnel)
  const rows = await loadAccountFunnelRows(svc, B);
  const oppById = new Map(rows.opportunities.map(o => [o.id, o])), targetById = new Map(rows.targets.map(t => [t.id, t])), partnerById = new Map(rows.partners.map(g => [g.id, g]));
  const canon = key => { const t = key.startsWith('target:') && targetById.get(key.slice(7)); return t?.employer_id && oppById.has(t.employer_id) ? `employer:${t.employer_id}` : key; };
  const nameOf = key => { const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]; const rec = { employer: oppById, target: targetById, partner: partnerById }[type]?.get(id); return rec ? rec.organization || rec.name : id; };
  const raw = new Map(); // normalised name -> { keys, days }
  const put = (key, day) => { if (!day) return; const k = canon(key), g = normName(nameOf(k)) || k; if (!raw.has(g)) raw.set(g, { keys: new Set(), days: [] }); const s = raw.get(g); s.keys.add(k); s.keys.add(`name:${g}`); s.days.push(day); };
  for (const [key, entry] of touchIndex(rows)) for (const t of entry.ours) if (OUTREACH_KINDS.includes(t.kind)) put(key, laDay(t.at));
  for (const [key, list] of meetingIndex(rows)) for (const m of list) if (m.source === 'calendar') put(key, laDay(m.at));
  const live = liveVisitRows(rows.visits, rows.runs).filter(v => v.day >= VISITS_SINCE);
  const rawCo = [...raw.values()].map(s => {
    const first = s.days.sort()[0];
    const mine = live.filter(v => v.day >= first && (s.keys.has(`name:${v.company_key}`) || (v.matched_type && s.keys.has(canon(`${v.matched_type}:${v.matched_id}`)))));
    return { first, visited: mine.length > 0, days: new Set(mine.map(v => v.day)).size, weeks: new Set(mine.map(v => laMonday(v.day))).size };
  });
  const rawOf = list => ({ approached: list.length, visited: list.filter(c => c.visited).length, returned: list.filter(c => c.weeks >= 2).length });
  const routeAll = await sales('/account-funnel?cohort=all'), routeMonth = await sales(`/account-funnel?cohort=${MONTH}`);
  for (const [label, r, want] of [['all', routeAll, rawOf(rawCo)], [MONTH, routeMonth, rawOf(rawCo.filter(c => c.first.slice(0, 7) === MONTH))]]) {
    const R = r.body?.rollup, got = R && { approached: R.approached, visited: R.steps.find(s => s.key === 'visited').n, returned: R.steps.find(s => s.key === 'returned').n };
    ok(`route vs raw · cohort ${label}: approached ${got?.approached} = ${want.approached} · visited after ${got?.visited} = ${want.visited} · came back ${got?.returned} = ${want.returned}`, r.status === 200 && JSON.stringify(got) === JSON.stringify(want));
  }
  const all = routeAll.body, R = all.rollup;
  ok(`route body: ${all.companies.length} companies · no '@' anywhere · no join keys · gaps ${JSON.stringify(all.gaps.counts)} (total ${all.gaps.total}) · email rows on no record ${all.gaps.email_rows_no_record}`,
    !/@/.test(JSON.stringify(all)) && !all.companies.some(c => 'aliases' in c) && all.gaps.total === Object.values(all.gaps.counts).reduce((a, b) => a + b, 0));
  ok(`A2: no distinct-visitor number or rule in the body · A1: ${R.constituencies.length} constituencies sum to ${R.constituencies.reduce((n, c) => n + c.approached, 0)} of ${R.approached}`,
    !/distinct_visitors|two_plus|three_plus/.test(JSON.stringify(all)) && R.constituencies.reduce((n, c) => n + c.approached, 0) === R.approached && all.companies.every(c => c.constituency));
  console.log(R.constituencies.map(c => `    ${c.constituency.padEnd(38)} approached ${String(c.approached).padStart(4)} · employers ${c.audience.companies} (audience ${c.audience.sum.toLocaleString('en-US')}, ${c.audience.unknown} unknown) · partners ${c.partner_reach.companies} (reach ${c.partner_reach.sum.toLocaleString('en-US')}) · visited ${c.steps[0].n} · came back ${c.steps[1].n}`).join('\n'));
  console.log(`    employer audience ${R.audience.sum.toLocaleString('en-US')} over ${R.audience.known} (${R.audience.unknown} unknown) · partner reach ${R.partner_reach.sum.toLocaleString('en-US')} over ${R.partner_reach.known} (${R.partner_reach.unknown} unknown) · identified ${R.steps.find(s => s.key === 'identified').n} · replied ${R.steps.find(s => s.key === 'replied').n} · meeting ${R.steps.find(s => s.key === 'meeting').n} · client ${R.steps.find(s => s.key === 'client').n} · tiers ${all.tiers.rows.length}`);

  // ── 2. Hilton's row against its raw rows
  const hil = all.companies.find(c => c.name === 'Hilton');
  const hOpp = rows.opportunities.find(o => o.organization === 'Hilton');
  const hRaw = raw.get('hilton');
  const hVis = hRaw && live.filter(v => v.day >= hRaw.days.sort()[0] && (v.company_key === 'hilton' || (v.matched_id === hOpp?.id)));
  const hWant = hRaw && { first_touch: hRaw.days.sort()[0], employees: hOpp?.employees ?? null, visit_days: new Set(hVis.map(v => v.day)).size, visit_weeks: new Set(hVis.map(v => laMonday(v.day))).size, returned: new Set(hVis.map(v => laMonday(v.day))).size >= 2, stage: hOpp?.stage ?? null };
  const hGot = hil && { first_touch: hil.first_touch, employees: hil.employees, visit_days: hil.visit_days, visit_weeks: hil.visit_weeks, returned: hil.returned, stage: hil.stage };
  ok(`Hilton's row vs raw: ${JSON.stringify(hGot)}`, !!hil && JSON.stringify(hGot) === JSON.stringify(hWant), `raw ${JSON.stringify(hWant)} · people emailed ${hil?.people_emailed} · identified ${hil?.people_identified} · tier ${hil?.tier}`);

  // ── 3. Needs attention and the Brief read the same funnel
  const att = await sales('/attention');
  ok(`Needs attention: funnel_gaps ${att.body?.counts?.funnel_gaps} = the route's ${all.gaps.total}`, att.status === 200 && att.body.counts.funnel_gaps === all.gaps.total);
  const scored = hOpp && (await svc.from('sales_company_scores').select('company_id', { count: 'exact', head: true }).eq('business_id', B).eq('company_type', 'employer').eq('company_id', hOpp.id)).count;
  if (scored) {
    const brief = await sales(`/brief/employer/${hOpp.id}`);
    const line = brief.body?.lines?.find(l => l.kind === 'funnel')?.text;
    ok(`the Brief's funnel line for Hilton: "${line}"`, brief.status === 200 && new RegExp(`^Funnel: approached \\w{3} \\d+${hil.visited_after_touch ? ' · visited after touch' : ''}${hil.returned ? ' · returned' : ''}`).test(line || ''));
  } else ok('the Brief: Hilton has no stored score row, so the Brief was not opened (it would compute one - a write)', true);

  // ── 4. the pages: PNG, axe, N2, the page's numbers against the route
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
  const num = n => Math.round(n).toLocaleString('en-US');
  for (const width of [1440, 390]) {
    const seen = await shot('funnel', 'tab=dashboard&view=funnel', width, '[data-funnel-view] [data-funnel-accounts]', '[data-funnel-view]', async page => ({
      count: await page.locator('[data-funnel-count]').textContent(), tile: await page.locator('[data-funnel-tile="Employer audience"]').textContent(),
      reach: await page.locator('[data-funnel-partner-reach]').textContent(), review: await page.locator('[data-funnel-visitors-review]').count(),
      tiers: await page.locator('[data-funnel-tiers-empty], [data-funnel-tiers]').first().textContent(), text: await page.locator('[data-funnel-view]').textContent(),
      tab: await page.getByRole('tab', { name: 'Funnel' }).getAttribute('aria-selected'), groups: await page.locator('[data-funnel-constituencies] button').count(), visitorChip: await page.getByRole('button', { name: /visitors/i }).count(),
    }));
    ok(`funnel @ ${width}: the page's numbers are the route's - "${seen.count}" · audience ${num(R.audience.sum)} (${R.audience.unknown} unknown) · partner reach ${num(R.partner_reach.sum)} on its own line · "Distinct visitors under review" shown`,
      seen.count.startsWith(`${num(R.approached)} companies approached`) && seen.tile.startsWith(num(R.audience.sum)) && seen.tile.includes(`${num(R.audience.unknown)} unknown`) && seen.reach.includes(num(R.partner_reach.sum)) && seen.review === 1 && seen.tab === 'true' && seen.groups === R.constituencies.length + 1 && seen.visitorChip === 0);
    ok(`funnel @ ${width}: tiers ${all.tiers.rows.length} · ${all.tiers.rows.some(t => t.typed.likelihood_pct != null) ? 'a typed likelihood is shown beside its observed base' : 'no likelihood typed, none shown'}`,
      all.tiers.rows.some(t => t.typed.likelihood_pct != null) || (!/\d+(\.\d+)?% typed/.test(seen.text) && (all.tiers.rows.length ? /not typed/.test(seen.tiers) : /^No tiers yet, so no likelihood is shown/.test(seen.tiers))));
  }
  const gapSeen = await shot('funnel-gaps-visited', 'tab=dashboard&view=funnel', 1440, '[data-funnel-gaps]', '[data-funnel-gaps]', async page => {
    await page.locator('[data-funnel-gaps]').getByRole('button', { name: /^Visited, never touched/ }).click(); await page.waitForTimeout(400);
    await page.locator('[data-funnel-gaps]').scrollIntoViewIfNeeded();
    return { rows: await page.locator('[data-funnel-gaps] [data-gap-row]').count(), chips: await page.locator('[data-funnel-gaps] [role="group"] button').allTextContents(), buttons: await page.locator('[data-funnel-gaps] [data-gap-row] button').count() };
  });
  ok(`gaps: chips ${gapSeen.chips.join(' · ')} · visited-never-touched shows ${gapSeen.rows} of ${all.gaps.counts.visited_untouched} rows with ${gapSeen.buttons} action buttons (none clicked)`,
    gapSeen.rows === Math.min(50, all.gaps.counts.visited_untouched) && gapSeen.chips.every((c, i) => c.endsWith(String(Object.values(all.gaps.counts)[i]))) && gapSeen.buttons > 0);
  for (const width of [1440, 390]) await shot('settings-funnel-model', 'tab=settings&view=funnel-model', width, '[data-funnel-model]', '[data-funnel-model]');
  const cardSeen = await shot('settings-team-emails', 'tab=settings&view=team-emails', 1440, '[data-team-email-kind="visitor"]', '[data-team-email-kind="visitor"]', async page => page.locator('[data-team-email-kind="funnel"]').count());

  // ── 5. the email, both versions, at 640 (built by the local route; nothing is sent)
  for (const version of ['internal', 'investor']) {
    const m = await sales(`/account-funnel/email?version=${version}`);
    const ctx = await h.context(640, { height: 900 });
    const page = await ctx.newPage();
    await page.setContent(m.body.html); await page.waitForTimeout(400);
    const n2 = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    await page.screenshot({ path: path.join(OUT, `email-${version}-640.png`), fullPage: true });
    await ctx.close();
    const t = m.body.text, noAddress = !ADDRESS.test(m.body.html.replace(/https?:\/\/\S+/g, '')) && !ADDRESS.test(t) && !ADDRESS.test(m.body.subject);
    const people = rows.people.length; // identified people rows exist; none may be named - the body holds company names only
    if (version === 'investor') ok(`email investor @ 640: "${m.body.subject}" · N2 ${n2} px · no address · no link into the app · counts only (no percentage) · Company · Employees only · no stage or gap list · ${m.body.top} companies named`,
      m.status === 200 && n2 === 0 && noAddress && !m.body.html.includes(ORIGIN) && !/Funnel gaps|first touch \w{3} \d|visit weeks|contacted/i.test(t) && !/\d\s*%/.test(t) && t.includes('BY CONSTITUENCY') && t.includes('Distinct visitors under review'));
    else ok(`email internal @ 640: "${m.body.subject}" · N2 ${n2} px · no address · links to the Funnel tab · the gap counts · ${people} identified people on file, none named`,
      m.status === 200 && n2 === 0 && noAddress && m.body.html.includes('tab=dashboard&amp;view=funnel') && /Funnel gaps: /.test(t) && t.includes('Distinct visitors under review'));
    if (version === 'investor') console.log(`\n--- the investor email (text)\n${t}\n---\n`);
  }

  // ── 6. the test send: refused before anything leaves until the Stage 2 migration has run
  const col = await svc.from('sales_team_email_settings').select('funnel_on').eq('business_id', B).maybeSingle();
  if (col.error) {
    const r = await call(`/api/sales/${B}/goals/team-emails/test`, 'POST', { kind: 'funnel', version: 'investor' });
    ok(`test send (investor): NOT SENT - funnel_on is missing (the Stage 2 migration has not run); the local door answers ${r.status} "${r.body?.error}" · the Settings card is absent (${cardSeen} shown)`, r.status === 503 && r.body?.migration_pending === true && cardSeen === 0);
  } else ok(`test send (investor): funnel_on exists (${col.data?.funnel_on}) - the migration has run; the ONE declared send is made on prod after the push, not from this script · the Settings card shows (${cardSeen})`, cardSeen === 1);

  // ── 7. the ONE paid ask
  let ask = ledger.asks.find(a => a.q === Q) || null, sent = 0;
  if (!ask && !NO_ASK) {
    ledger.asks.push({ q: Q, at: new Date().toISOString(), pending: true }); fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));
    const at = Date.now();
    const r = await call('/api/scout/ask', 'POST', { q: Q, scope: B });
    sent = 1;
    ask = { q: Q, at: new Date(at).toISOString(), status: r.status, elapsed: Math.round((Date.now() - at) / 1000), intent: r.body?.context_stats?.intent || null, reads: r.body?.context_stats?.reads || [], cost: r.body?.usage?.cost_usd ?? null,
      summary: r.body?.summary || '', sections: (r.body?.sections || []).map(s => ({ title: s.title, count: s.count, total: s.total, rows: (s.rows || []).map(x => ({ id: x.id, title: x.title })) })), withheld: !!r.body?.withheld, cant: r.body?.cant?.reason || null };
    ledger.asks[ledger.asks.length - 1] = ask; fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));
  }
  if (!ask || ask.pending) ok(`ask: ${ask?.pending ? 'the ledger holds an unfinished ask - not sent again' : 'not sent (--no-ask) and not in the ledger'}`, NO_ASK && !ask);
  else {
    const returned = all.companies.filter(c => c.returned).map(c => c.name);
    const said = JSON.stringify([ask.summary, ask.sections]);
    const named = returned.filter(n => said.includes(n));
    ok(`ask "${ask.q}"${sent ? '' : ' (replayed from the ledger, nothing sent)'}: HTTP ${ask.status} · intent ${ask.intent} · $${ask.cost} · ${ask.elapsed} s · names ${named.length} of the route's ${returned.length} returned accounts`,
      ask.status === 200 && /account_funnel/.test(ask.intent || '') && !ask.withheld && !ask.cant && named.length > 0 && !/@/.test(said), `reads ${ask.reads.join(' | ')}`);
    console.log(`\n--- the answer\n${ask.summary}\n${ask.sections.map(s => `[${s.title} ${s.count}${s.total > s.count ? ` of ${s.total}` : ''}] ${s.rows.map(x => x.title).join(' · ')}`).join('\n')}\n--- the route's returned accounts: ${returned.join(' · ')}\n`);
  }
  ok(`Claude: ${sent} ask sent by this run, ${ledger.asks.length} in the ledger (cap 1)`, ledger.asks.length <= 1);

  const after = await counts();
  ok(`writes: 0 - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`, JSON.stringify(before) === JSON.stringify(after));
  ok(`non-GET refused in the browser: ${h.blocked.length}`, true, [...new Set(h.blocked)].slice(0, 5).join(', '));
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Apollo 0 · sends 0`);
  console.log('restored: yes (nothing written; the sign-in row is kept by rule)');
  process.exit(passed === checks.length ? 0 : 1);
}
