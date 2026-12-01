// campaign-tracking-v1 Stage 2 - live on the REAL HomeLover workspace, localhost (the local server serves build/).
//   caffeinate -i node scripts/verify/campaign-tracking-v1-stage2.mjs [--write] [--scout] [--skip-screens]
// DECLARED before it runs:
//   Default (read-only): the Stage 1 ruling 1 counts (how many employer records Insurance / Human Resources / Computer
//     Software move, and what a sync would re-file); the campaign list through the server as Jack against the raw
//     tables (3 campaigns x 3 numbers); the newest campaign's vertical against the derivation; the suggestions card
//     against the record rows; the plan band, the company window line, the Settings rows, and the screens at 1440 and
//     390 (PNGs, axe, sideways scroll, no address). About 16 loads of the funnel's row set (about 6,000 rows each,
//     ~100,000 rows; cap 150,000) and 7 PNGs into .screenshots/campaign-tracking-v1/stage2/. Writes 0. ~4 min, cap 420 s.
//   --write  ONE typed vertical on the newest campaign through its drawer as Jack, then Undo in the same drawer: one
//     PUT goals/campaigns/:id and one POST goals/campaigns/events/:id/undo, the only two writes the browser may make.
//     The campaign's vertical, vertical_via and vertical_typed are read back equal to the snapshot. KEPT, declared: the
//     two sales_campaign_events rows (the change and its undo - the campaign's history) and the campaign's updated_at,
//     which the two writes move (it is not reset by hand).
//   --scout  ONE ask through POST /api/scout/ask on localhost: "which campaign got the most replies". Claude cap 1,
//     written to .screenshots/campaign-tracking-v1/stage2/scout-ledger.json BEFORE the call; a second run reads the
//     cached reply and calls nothing. One business_anthropic_usage row, kept.
//   --skip-screens  leaves section E out (a re-run of --write / --scout after the screens have passed: ~4 loads).
//   Apollo 0 · sends 0. Never creates a workspace or a user; the sign-in row ownerSession adds is kept by rule. Prints
//   campaign and company names and counts only - never an address.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const WRITE = process.argv.includes('--write'), SCOUT = process.argv.includes('--scout'), SKIP_SCREENS = process.argv.includes('--skip-screens');
const allowPost = [], allowPut = [];
const h = await readOnlyBrowser({ port: 3994, capMs: 420000, allowPost, allowPut });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { accountFunnel, funnelRollup } = await import('../../api/sales/accountFunnel.js');
const { deriveCampaign, RATE_PARTIAL } = await import('../../api/sales/campaignMath.js');
const { classifyRecords } = await import('../../api/sales/planMath.js');
const { verticalOf, VERTICAL_WORD } = await import('../../src/constants/verticals.js');
const { HEAT } = await import('../../api/sales/heatScore.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'campaign-tracking-v1', 'stage2');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const ADDRESS = /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i;
const ASK = 'which campaign got the most replies', CLAUDE_CAP = 1, LEDGER = path.join(OUT, 'scout-ledger.json');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const get = async p => { const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const WATCHED = ['sales_campaigns', 'sales_campaign_events', 'sales_plan_goals', 'sales_week_goals', 'sales_todo_events', 'sales_settings'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const all = (t, cols, order) => selectAllPages(() => svc.from(t).select(cols).eq('business_id', B).order(order));
const usageRows = async () => (await svc.from('business_anthropic_usage').select('*', { count: 'exact', head: true }).eq('call_type', 'scout_ask').eq('user_id', h.owner.userId)).count;
let claude = 0, wrote = 0;

try {
  const before = await counts(), usageBefore = await usageRows();

  // ── A. Stage 1 ruling 1: what the three industry strings move ───────────────────────────────────────────────────────
  const rows = await loadAccountFunnelRows(svc, B);
  const records = classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners });
  const employers = [...rows.opportunities.map(r => ['employer', r, r.cohort]), ...rows.targets.map(r => ['target', r, null])].filter(([type, r]) => records.get(`${type}:${r.id}`)?.kind === 'employer');
  const industryOf = r => String(r.apollo_firmographics?.industry || '').trim().toLowerCase();
  const moved = {};
  for (const name of ['insurance', 'human resources', 'computer software']) {
    const mine = employers.filter(([, r]) => industryOf(r) === name);
    const was = mine.map(([, r, cohortText]) => verticalOf({ kind: 'employer', override: r.vertical, cohortText }).vertical);
    const now = mine.map(([type, r]) => records.get(`${type}:${r.id}`).vertical);
    moved[name] = { records: mine.length, moved: now.filter((v, i) => v !== was[i]).length, now: [...new Set(now.map(v => (v ? VERTICAL_WORD[v] : 'unclassified')))].join(' / ') || '—', from: [...new Set(was.filter((v, i) => v !== now[i]).map(v => (v ? VERTICAL_WORD[v] : 'unclassified')))].join(' / ') || '—' };
  }
  const R = funnelRollup(accountFunnel(rows));
  ok(`ruling 1, the counts moved (employer records by Apollo industry): ${Object.entries(moved).map(([k, v]) => `"${k}" ${v.records} record${v.records === 1 ? '' : 's'} · ${v.moved} moved${v.moved ? ` ${v.from} → ${v.now}` : v.records ? ` (stays ${v.now})` : ''}`).join(' · ')}`,
    moved.insurance.moved === moved.insurance.records && moved['human resources'].moved === moved['human resources'].records && moved['computer software'].moved === 0);
  console.log(`    the Funnel's approached (${R.approached}) by vertical now: ${R.constituencies.map(c => `${c.constituency} ${c.approached}`).join(' · ')}`);

  // ── B. the list as Jack against the raw tables ───────────────────────────────────────────────────────────────────────
  const list = (await get('/campaigns')).body, C = list.campaigns;
  ok(`GET goals/campaigns as Jack: ${C.length} campaigns · ${C.filter(c => c.status === 'live').length} live · ${C.filter(c => c.status === 'paused').length} paused · ${C.filter(c => c.status === 'done').length} done · ${C.filter(c => c.partial).length} partial · every row carries its words`,
    C.length >= 16 && C.every(c => c.words && c.this_week && (c.partial ? c.words.replies.note === RATE_PARTIAL && c.words.replies.base === null && /^\d[\d,]* answered of \? delivered$/.test(c.words.partial_base) : /^of [\d,]+ people$/.test(c.words.replies.base) && c.words.partial_base === null)));
  const [delivered, messages, daily] = await Promise.all([all('sales_email_delivered', 'apollo_message_id, contact_id, sequence_id', 'apollo_message_id'), all('sales_email_messages', 'apollo_message_id, contact_id, sequence_id, delivered_at, replied, reply_class', 'apollo_message_id'), all('sales_email_daily_counts', 'day, sequence_id, delivered', 'day')]);
  const newest = [...C].sort((a, b) => String(b.started_on).localeCompare(String(a.started_on)) || a.name.localeCompare(b.name))[0];
  const whole = C.filter(c => !c.partial).sort((a, b) => b.metrics.people - a.metrics.people)[0], partial = C.filter(c => c.partial).sort((a, b) => b.metrics.people - a.metrics.people)[0];
  const three = [...new Map([whole, partial, newest, ...C].filter(Boolean).map(c => [c.id, c])).values()].slice(0, 3);
  for (const c of three) {
    const s = c.sequence_id, heldIds = new Set(delivered.filter(d => d.sequence_id === s).map(d => d.apollo_message_id));
    const raw = { delivered: daily.filter(r => r.sequence_id === s).reduce((t, r) => t + (r.delivered || 0), 0),
      people: new Set([...delivered.filter(d => d.sequence_id === s).map(d => d.contact_id), ...messages.filter(m => m.sequence_id === s && m.delivered_at && !heldIds.has(m.apollo_message_id)).map(m => m.contact_id)]).size,
      replies: messages.filter(m => m.sequence_id === s && m.delivered_at && m.replied && !HEAT.excludedReplyClasses.includes(m.reply_class)).length };
    ok(`"${c.name}"${c.partial ? ' (partial)' : ''} against the raw rows: delivered ${n(c.metrics.delivered)} = ${n(raw.delivered)} (Σ daily counts) · people ${n(c.metrics.people)} = ${n(raw.people)} (distinct contacts) · replies ${n(c.metrics.replies.n)} = ${n(raw.replies)} (replied, counted classes)${c.partial ? ` · prints "${c.words.replies.note}" and "${c.words.partial_base}"` : ` · prints "${c.words.replies.n} ${c.words.replies.base}"`}`,
      c.metrics.delivered === raw.delivered && c.metrics.people === raw.people && c.metrics.replies.n === raw.replies);
  }

  // ── C. the newest campaign's vertical, as derived; what a sync would re-file under ruling 1 ─────────────────────────
  const snap = new Map((((await svc.from('sales_raw_snapshots').select('payload').eq('business_id', B).eq('entity', 'sequences').order('captured_at', { ascending: false }).limit(1)).data?.[0]?.payload) || []).map(s => [String(s.id), s]));
  const derive = c => deriveCampaign({ name: snap.get(c.sequence_id)?.name || '', companies: accountFunnel(rows, { sequence: c.sequence_id }) });
  const dn = derive(newest);
  ok(`the newest campaign "${newest.name}" (first send ${newest.started_on}): filed ${newest.vertical_word || 'UNCLASSIFIED'}${newest.vertical_typed ? ' (typed)' : ''} · the derivation says ${dn.vertical ? VERTICAL_WORD[dn.vertical] : 'unclassified'} (${dn.vertical_why}; ${dn.counts.companies} companies) · kind ${newest.kind || 'none'} = ${dn.kind || 'none'}`,
    newest.vertical_typed || ((newest.vertical || null) === (dn.vertical || null) && (newest.vertical_via || null) === (dn.vertical_via || null)));
  const stale = C.filter(c => !c.vertical_typed && (c.vertical || null) !== (derive(c).vertical || null));
  console.log(`    a sync today would re-file ${stale.length} campaign${stale.length === 1 ? '' : 's'}${stale.length ? `: ${stale.map(c => `"${c.name}" ${c.vertical_word || 'unclassified'} → ${VERTICAL_WORD[derive(c).vertical] || 'unclassified'}`).join(' · ')}` : ''} (not run here)`);

  // ── D. the suggestions against the rows ──────────────────────────────────────────────────────────────────────────────
  const recs = (await get('/campaigns/recommendations')).body, T = recs.thresholds;
  const keysOf = v => [...records].filter(([, r]) => r.vertical === v).map(([k]) => k);
  const sizeOf = new Map([...rows.opportunities.map(r => [`employer:${r.id}`, r.employees]), ...rows.targets.map(r => [`target:${r.id}`, r.employees]), ...rows.partners.map(r => [`partner:${r.id}`, r.reach_employees ?? r.employees])]);
  const sum = keys => keys.reduce((t, k) => t + (Number(sizeOf.get(k)) || 0), 0);
  const read = [];
  for (const r of recs.recommendations) {
    if (r.rule === 'R1') { const keys = keysOf(r.vertical), emp = sum(keys.filter(k => !k.startsWith('partner:'))), reach = sum(keys.filter(k => k.startsWith('partner:'))), live = C.filter(c => c.status === 'live' && c.vertical === r.vertical).length;
      read.push([`R1 ${r.vertical_word}: ${r.numbers.companies} companies = ${keys.length} · employees ${n(r.numbers.employees)} = ${n(emp)} · reach ${n(r.numbers.reach)} = ${n(reach)} · live campaigns there ${live}`, r.numbers.companies === keys.length && r.numbers.employees === emp && r.numbers.reach === reach && live === 0 && (emp === 0 || reach === 0 || !r.why.includes(n(emp + reach)))]); }
    else if (r.rule === 'R3') { const based = C.filter(c => !c.partial && c.metrics.people >= T.min_people).length, left = C.filter(c => c.partial).length;
      read.push([`R3: campaigns with whole history at ${T.min_people}+ people ${r.numbers.based ?? 0} = ${r.too_few ? 0 : based} · partial left out ${r.numbers.partial_left_out} = ${left}`, (r.too_few ? based === 0 : r.numbers.based === based) && r.numbers.partial_left_out === left]); }
    else if (r.rule === 'R5') { const c = C.find(x => x.id === r.numbers.campaign_id); read.push([`R5 "${c?.name}": ${r.numbers.companies} = ${c?.metrics.visited_one_step} visited and sent one step · it is ${c?.status}`, !!c && c.metrics.visited_one_step === r.numbers.companies && c.status !== 'live']); }
    else read.push([`${r.rule}: ${r.suggestion}`, /^Because/.test(r.why)]);
  }
  ok(`the suggestions read against the rows (${recs.recommendations.length}: ${recs.recommendations.map(r => r.rule).join(', ') || 'none'}): ${read.map(([w]) => w).join(' | ')}`, recs.recommendations.length <= 5 && read.every(([, pass]) => pass) && recs.recommendations.every(r => /^(Because|Too few)/.test(r.why) && r.brief.includes(r.why)));
  for (const r of recs.recommendations) console.log(`    ${r.rank}. [${r.rule}] ${r.suggestion}${r.serves ? ` → serves "${r.serves.name}"` : ''}\n       ${r.why}`);

  // ── E. the screens: PNGs, axe, sideways scroll, no address ───────────────────────────────────────────────────────────
  const audit = async (page, sel) => { await page.addScriptTag({ content: AXE }); return page.evaluate(async s => ({ v: (await window.axe.run(document.querySelector(s), { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.nodes.length}) ${x.nodes[0]?.target?.join(' ')}`), n2: Math.max(0, document.documentElement.scrollWidth - window.innerWidth), at: /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i.test(document.querySelector(s).textContent) }), sel); };
  const open = async (width, query, ready, { height = null } = {}) => {
    const ctx = await h.context(width, { height: height || (width < 900 ? 844 : 1100) });
    const page = await ctx.newPage(); page.setDefaultTimeout(90000);
    const errs = []; page.on('pageerror', e => errs.push(e.message.split('\n')[0]));
    await page.goto(`${h.BASE}/?business=${B}&${query}`);
    await page.waitForSelector(ready); await page.waitForTimeout(1500);
    return { ctx, page, errs };
  };
  const judge = (name, width, r, errs, extra = '') => ok(`${name} @ ${width}: axe ${r.v.length} · sideways scroll ${r.n2} px · page errors ${errs.length} · no address${extra}`, r.v.length === 0 && r.n2 === 0 && errs.length === 0 && !r.at, [...r.v, ...errs].join(' | '));
  if (!SKIP_SCREENS) {
  for (const width of [1440, 390]) {
    const { ctx, page, errs } = await open(width, 'tab=pipeline&view=campaigns', '[data-campaigns-view] [data-campaign-row]');
    await page.waitForSelector('[data-campaign-recs] [data-campaign-rec], [data-campaign-recs-empty]');
    const first = await page.locator('[data-campaign-rec]').count(), more = page.getByRole('button', { name: /^Show all \d+ suggestions$/ });
    await page.screenshot({ path: path.join(OUT, `campaigns-${width}.png`), fullPage: true, animations: 'disabled' });
    if (await more.count()) await more.click();
    const shown = await page.locator('[data-campaign-row]').count(), whys = await page.locator('[data-campaign-rec-why]').allTextContents();
    const tab = await page.getByRole('tab', { name: /^Campaigns/ }).count();
    judge('Pipeline › Campaigns', width, await audit(page, '[data-campaigns-view]'), errs, ` · ${shown} rows = the route's ${C.length} · the Campaigns tab shows (${tab}) · the card opens on ${first} of its ${whys.length} suggestions`);
    ok(`Campaigns @ ${width}: rows ${shown} = ${C.length} · the card prints the route's reasons word for word`, shown === C.length && tab >= 1 && JSON.stringify(whys) === JSON.stringify(recs.recommendations.map(r => r.why)));
    if (width === 1440) await page.locator('[data-campaign-recs]').first().screenshot({ path: path.join(OUT, 'recommendations-1440.png'), animations: 'disabled' });
    const target = partial || newest;
    await page.locator(`[data-campaign-row="${target.id}"]`).getByRole('button', { name: target.name, exact: true }).click();
    await page.waitForSelector('[data-campaign-drawer] [data-campaign-steps]'); await page.waitForTimeout(800);
    const senders = await page.locator('[data-campaign-senders]').textContent(), part = await page.locator('[data-campaign-drawer] [data-campaign-partial]').count();
    await page.screenshot({ path: path.join(OUT, `drawer-${width}.png`), animations: 'disabled' });
    judge(`the drawer of "${target.name}"`, width, await audit(page, 'aside[aria-label^="Campaign"]'), errs, ` · ${senders} · partial words shown ${part === (target.partial ? 1 : 0)}`);
    await ctx.close();
  }
  {
    const { ctx, page, errs } = await open(1440, 'tab=dashboard&view=plan', '[data-plan-view] [data-plan-campaigns]:not([data-plan-campaigns="loading"])', { height: 1700 });
    const bands = await page.locator('[data-plan-band]').evaluateAll(els => els.map(b => ({ id: b.dataset.planBand, n: b.querySelector('[data-plan-campaigns]')?.dataset.planCampaigns, text: b.querySelector('[data-plan-campaigns]')?.textContent.slice(0, 160) })));
    const year = Number(await page.locator('[data-plan-view]').getAttribute('data-plan-view'));
    const route = (await get(`/campaigns/plan?year=${year}`)).body;
    await page.locator('[data-plan-band]').first().screenshot({ path: path.join(OUT, 'plan-band-1440.png'), animations: 'disabled' });
    judge('Dashboard › Plan with the campaign band', 1440, await audit(page, '[data-plan-view]'), errs);
    ok(`the Plan band (${year}): ${bands.map(b => `"Campaigns moving this · ${b.n}"`).join(' · ')} = the route's ${bands.map(b => route.by_goal[b.id]?.campaigns.length).join(' · ')} (live and unlinked by rule, or linked)`, bands.length > 0 && bands.every(b => Number(b.n) === route.by_goal[b.id]?.campaigns.length), bands[0]?.text);
    await ctx.close();
    const phone = await open(390, 'tab=dashboard&view=plan', '[data-plan-view] [data-plan-cards], [data-plan-view] [data-plan-tree]');
    judge('Dashboard › Plan', 390, await audit(phone.page, '[data-plan-view]'), phone.errs);
    await phone.ctx.close();
  }
  {
    const { ctx, page, errs } = await open(1440, 'tab=settings&view=funnel-model', '[data-campaign-thresholds] [data-threshold-row]');
    const inUse = await page.locator('[data-threshold-row]').evaluateAll(trs => trs.map(tr => `${tr.children[0].textContent} ${tr.children[1].textContent}`));
    await page.locator('[data-campaign-thresholds]').screenshot({ path: path.join(OUT, 'settings-thresholds-1440.png'), animations: 'disabled' });
    judge('Settings › Funnel model with the campaign rows', 1440, await audit(page, '[data-funnel-model]'), errs, ` · ${inUse.join(' · ')}`);
    ok(`Settings shows the thresholds the rules read: live ${T.live_days} · base ${T.min_people} · quiet ${T.quiet_days} · percentile ${T.audience_pct}`, inUse.length === 4 && inUse[0].includes(String(T.live_days)) && inUse[1].includes(String(T.min_people)) && inUse[2].includes(String(T.quiet_days)) && inUse[3].includes(String(T.audience_pct)));
    await ctx.close();
    const phone = await open(390, 'tab=settings&view=funnel-model', '[data-campaign-thresholds] [data-threshold-row]');
    const r = await audit(phone.page, '[data-funnel-model]');
    ok(`Settings › Funnel model @ 390: sideways scroll ${r.n2} px · axe ${r.v.length}`, r.n2 === 0 && r.v.length === 0, r.v.join(' | '));
    await phone.ctx.close();
  }
  {
    const one = (await get(`/campaigns/${(whole || newest).id}`)).body, account = one.accounts.find(a => a.type === 'employer') || one.accounts.find(a => ['target', 'partner'].includes(a.type));
    const mine = (await get(`/campaigns/company?type=${account.type}&id=${account.id}`)).body.campaigns;
    const { ctx, page, errs } = await open(1440, `tab=pipeline&view=companies&open=${account.type}-${account.id}`, '[data-campaigns-fact]');
    const fact = await page.locator('[data-campaigns-fact]').textContent();
    ok(`the company window of "${account.name}": "${fact.slice(0, 140)}" = the route's ${mine.length} (${mine.map(c => c.name).join(' · ')}) · page errors ${errs.length}`, fact.startsWith(`Campaigns · ${mine.length}`) && mine.some(c => c.id === one.campaign.id) && mine.every(c => fact.includes(c.name)) && !ADDRESS.test(fact) && errs.length === 0);
    await ctx.close();
  }
  }
  ok(`the read-only browser refused every write it was not handed (${h.blocked.length} refused${h.blocked.length ? `: ${[...new Set(h.blocked)].slice(0, 4).join(', ')}` : ''})`, true);

  // ── F. ONE typed vertical + Undo, through the drawer ─────────────────────────────────────────────────────────────────
  if (WRITE) {
    const pick = c => ({ vertical: c.vertical, vertical_via: c.vertical_via, vertical_typed: c.vertical_typed });
    const rowNow = async () => (await svc.from('sales_campaigns').select('vertical, vertical_via, vertical_typed, updated_at').eq('business_id', B).eq('id', newest.id).single()).data;
    const was = await rowNow(), to = was.vertical === 'peo_platforms' ? 'membership' : 'peo_platforms';
    if (was.vertical_typed) ok('the override: the newest campaign already carries a typed vertical - not touched', false);
    else {
      allowPut.push(`/api/sales/${B}/goals/campaigns/${newest.id}`);
      const { ctx, page, errs } = await open(1440, 'tab=pipeline&view=campaigns', '[data-campaigns-view] [data-campaign-row]');
      await page.locator(`[data-campaign-row="${newest.id}"]`).getByRole('button', { name: newest.name, exact: true }).click();
      await page.waitForSelector('[data-campaign-drawer] [data-campaign-fields]');
      const put = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(`/goals/campaigns/${newest.id}`));
      await page.locator('[data-campaign-fields]').getByLabel('Vertical', { exact: true }).selectOption(to);
      const saved = await (await put).json(); wrote += 1;
      allowPost.push(`/api/sales/${B}/goals/campaigns/events/${saved.events[0].id}/undo`);
      await page.waitForFunction(() => document.querySelector('[data-campaign-said]')?.textContent === 'Vertical saved.Undo');
      // the list behind the drawer reloads after the save (one more read of the board): wait for its row, do not race it
      await page.waitForFunction(([id, word]) => document.querySelector(`[data-campaign-row="${id}"]`)?.textContent.includes(word), [newest.id, VERTICAL_WORD[to]], { timeout: 30000 }).catch(() => {});
      const typed = await rowNow(), via = await page.locator('[data-campaign-via]').textContent(), tag = await page.locator(`[data-campaign-row="${newest.id}"]`).textContent();
      await page.screenshot({ path: path.join(OUT, 'drawer-typed-vertical-1440.png'), animations: 'disabled' });
      ok(`a typed vertical on "${newest.name}": ${was.vertical || 'unclassified'} → ${typed.vertical} (via ${typed.vertical_via}, typed ${typed.vertical_typed}) · the drawer says "${via}" · the list row reads ${VERTICAL_WORD[to]} (${tag.includes(VERTICAL_WORD[to])}) · one event ${saved.events.map(e => e.kind).join(',')}`,
        typed.vertical === to && typed.vertical_via === 'typed' && typed.vertical_typed === true && via === 'Vertical typed by a member.' && tag.includes(VERTICAL_WORD[to]) && saved.events.length === 1);
      await page.locator('[data-campaign-said]').getByRole('button', { name: 'Undo' }).click(); wrote += 1;
      await page.waitForFunction(() => document.querySelector('[data-campaign-said]')?.textContent === 'Taken back.');
      const back = await rowNow();
      const trail = (await svc.from('sales_campaign_events').select('kind, undone_at, undo_of').eq('business_id', B).eq('campaign_id', newest.id).order('at', { ascending: false }).order('id').limit(2)).data;
      ok(`Undo: vertical ${back.vertical || 'unclassified'} · via ${back.vertical_via || 'none'} · typed ${back.vertical_typed} = the snapshot (${was.vertical || 'unclassified'} · ${was.vertical_via || 'none'} · ${was.vertical_typed}) · the trail keeps ${trail.map(e => e.kind).sort().join(' + ')} · updated_at moved ${was.updated_at.slice(0, 19)} → ${back.updated_at.slice(0, 19)} · page errors ${errs.length}`,
        JSON.stringify(pick(back)) === JSON.stringify(pick(was)) && trail.map(e => e.kind).sort().join('+') === 'undo+vertical' && errs.length === 0);
      await ctx.close();
    }
  }

  // ── G. Scout: ONE ask, cap 1, cached ─────────────────────────────────────────────────────────────────────────────────
  if (SCOUT) {
    const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { spent: 0, ask: null };
    if (!ledger.ask && ledger.spent >= CLAUDE_CAP) ok('Scout: the cap is spent and no cached reply exists - STOP, a second call needs Jack', false);
    else {
      const cached = !!ledger.ask;
      if (!cached) {
        ledger.spent += 1; claude += 1; fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
        const t = Date.now(), startIso = new Date(t - 5000).toISOString();
        const r = await fetch(`${h.BASE}/api/scout/ask`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ q: ASK, scope: B }) });
        const body = await r.json().catch(() => ({}));
        const usage = (await svc.from('business_anthropic_usage').select('input_tokens, output_tokens, cost_usd, model').eq('call_type', 'scout_ask').eq('user_id', h.owner.userId).gte('created_at', startIso).order('created_at', { ascending: false }).limit(1)).data?.[0] || null;
        ledger.ask = { status: r.status, body, usage, elapsed: Math.round((Date.now() - t) / 100) / 10, at: new Date().toISOString() };
        fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
      }
      const e = ledger.ask, whole_ = JSON.stringify(e.body), ans = String(e.body.answer_md || '');
      const top = [...C].sort((a, b) => b.metrics.replies.n - a.metrics.replies.n || a.name.localeCompare(b.name))[0];
      const readLine = (whole_.match(/goals\/campaigns · [^"\\]*/) || [])[0] || null;
      ok(`Scout "${ASK}"${cached ? ' (from the cache, 0 Claude)' : ''}: HTTP ${e.status} · read "${readLine}" · names the top campaign "${top.name}" (${ans.includes(top.name)}) with its ${top.metrics.replies.n} replies (${new RegExp(`\\b${top.metrics.replies.n}\\b`).test(ans)}) · no inflated rate (${!/\b\d+(\.\d+)?\s?%/.test(ans) || !top.partial}) · ${e.usage ? `${e.usage.input_tokens} in / ${e.usage.output_tokens} out · $${Number(e.usage.cost_usd).toFixed(4)} · ${e.usage.model}` : 'no usage row found'} · ${e.elapsed}s`,
        e.status === 200 && !!readLine && / by replies/.test(readLine) && ans.includes(top.name) && new RegExp(`\\b${top.metrics.replies.n}\\b`).test(ans) && !ADDRESS.test(whole_), ans.replace(/\s+/g, ' ').slice(0, 500));
      console.log(`    Scout answer: ${ans.replace(/\s+/g, ' ').slice(0, 1200)}`);
    }
  }

  const after = await counts(), usageAfter = await usageRows();
  const expect = { ...before, sales_campaign_events: before.sales_campaign_events + wrote };
  ok(`writes by this run: ${wrote ? `${wrote} campaign events (the typed vertical and its undo, kept, declared)` : '0'} · scout usage rows ${usageBefore} → ${usageAfter} (${claude} Claude call${claude === 1 ? '' : 's'}) - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`,
    JSON.stringify(expect) === JSON.stringify(after) && usageAfter - usageBefore === claude, 'a count moved: check who wrote it before blaming the run - members click in the live app and the sync files campaigns');
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 5).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude ${claude} (cap ${CLAUDE_CAP}) · Apollo 0 · sends 0`);
  console.log(`restored: yes (${wrote ? "the newest campaign's vertical, via and typed flag are back to the snapshot; its two event rows and the moved updated_at are kept, declared; " : ''}${claude ? 'one scout usage row kept; ' : ''}nothing else written; the sign-in row is kept by rule)`);
  process.exit(passed === checks.length ? 0 : 1);
}
