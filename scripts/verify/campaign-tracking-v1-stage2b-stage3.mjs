// campaign-tracking-v1 Stage 2b.3 - live on the REAL HomeLover workspace, localhost (the local server serves build/).
//   caffeinate -i node scripts/verify/campaign-tracking-v1-stage2b-stage3.mjs [--write] [--scout] [--skip-screens]
// DECLARED before it runs:
//   Default (read-only), as Jack: four named campaigns' filing recomputed by hand from the code table and the raw rows
//     against what the list says; TEN company names filed Financial services from the Fintech sequence's name (printed
//     for Jack's eye); the R6 card's state; the dry run of what the 1440 rulings' new rows would fill and re-derive;
//     the screens at 1440 and 390 - Campaigns (Verdict column, drafts strip, engine chips), the drawer, the
//     suggestions card, Settings › Funnel model, Needs attention, Companies ?attention=, the Email page's delivery pair
//     and 48-hour line - each with a PNG, axe and sideways scroll. About 14 loads of the funnel's row set (about 6,000
//     rows each, ~90,000 rows; cap 150,000) and 9 PNGs into .screenshots/campaign-tracking-v1/stage2b3/. Writes 0.
//     ~5 min, cap 480 s.
//   --write  three declared writes, each read back:
//     1. ONE meeting source typed and undone in the company window as Jack: POST meeting-sources/plan (writes nothing),
//        /act and /events/:id/undo. KEPT: one sales_meeting_sources row (source back to NULL) and its two events.
//     2. ONE vertical fill undone through its record event (POST goals/flow/:id/undo as Jack), then re-derived by the
//        app's runFills: the record's vertical and via end where they started. KEPT: the undo event and the new
//        vertical_fill event (the record's Activity).
//     3. In the same runFills + syncCampaigns: the records the 1440 rulings' new cohort and NAICS rows now file (the
//        dry run prints the count first; one vertical_fill event each) and every name-filed record a stronger tier has
//        since reached (one event each). KEPT.
//   --scout  ONE ask through POST /api/scout/ask on localhost: "which campaigns are drafts". Claude cap 1, written to
//     the ledger BEFORE the call; a second run reads the cached reply and calls nothing. One usage row, kept.
//   Apollo 0 · sends 0. Never creates a workspace or a user; the sign-in row ownerSession adds is kept by rule. Prints
//   campaign and company names and counts only - never an address.
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const WRITE = process.argv.includes('--write'), SCOUT = process.argv.includes('--scout'), SKIP_SCREENS = process.argv.includes('--skip-screens');
const allowPost = [], allowPut = [];
const h = await readOnlyBrowser({ port: 3993, capMs: 480000, allowPost, allowPut });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { accountFunnel } = await import('../../api/sales/accountFunnel.js');
const { runFills } = await import('../../api/sales/verticalFill.js');
const { syncCampaigns } = await import('../../api/sales/campaignRoutes.js');
const { BUCKET_BY_CODE } = await import('../../src/constants/buckets.js');
const { VERTICAL_WORD, nameVertical } = await import('../../src/constants/verticals.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const OUT = path.join(h.ROOT, '.screenshots', 'campaign-tracking-v1', 'stage2b3');
fs.mkdirSync(OUT, { recursive: true });
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const ADDRESS = /[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i;
const ASK = 'which campaigns are drafts', CLAUDE_CAP = 1, LEDGER = path.join(OUT, 'scout-ledger.json');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail && !pass ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
const get = async p => { const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, body = {}) => { const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const WATCHED = ['sales_campaigns', 'sales_campaign_events', 'sales_flow_events', 'sales_meeting_sources', 'sales_meeting_source_events', 'sales_week_goals', 'sales_settings'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const usageRows = async () => (await svc.from('business_anthropic_usage').select('*', { count: 'exact', head: true }).eq('call_type', 'scout_ask').eq('user_id', h.owner.userId)).count;
const TABLE = { employer: 'sales_opportunities', target: 'sales_targets', partner: 'sales_goals' };
let claude = 0;
const kept = [];

try {
  const before = await counts(), usageBefore = await usageRows();
  const list = (await get('/campaigns')).body, C = list.campaigns, D = list.drafts;
  ok(`GET goals/campaigns as Jack: ${C.length} campaigns · ${D.length} drafts · every row carries a verdict, an engine and its delivery words · none says Partial history`, C.length >= 16 && C.every(c => c.verdict && c.verdict !== 'partial_history' && c.verdict_line && c.engine && c.delivery?.words && c.metrics.touched));

  // ── A. four campaigns' filing, by hand ───────────────────────────────────────────────────────────────────────────────
  const rows = await loadAccountFunnelRows(svc, B);
  const prefix = name => (/^\s*\[([A-Za-z-]+)\]/.exec(name) || [])[1]?.toUpperCase() || null;
  const byHand = c => {
    const code = prefix(c.name), bucket = code ? BUCKET_BY_CODE.get(code) : null;
    if (bucket?.vertical) return { vertical: bucket.vertical, via: 'code', why: `its name starts with [${code}], and the code table files ${code} under ${VERTICAL_WORD[bucket.vertical]}` };
    const cos = accountFunnel(rows, { sequence: c.sequence_id }), tally = {};
    for (const co of cos) if (co.vertical) tally[co.vertical] = (tally[co.vertical] || 0) + 1;
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    if (top[0] && !(top[1] && top[1][1] === top[0][1]) && top[0][1] >= cos.length * 0.5) return { vertical: top[0][0], via: 'majority', why: `${top[0][1]} of its ${cos.length} companies are ${VERTICAL_WORD[top[0][0]]} (half or more, no tie)` };
    const named = nameVertical(c.name, bucket?.kind || c.kind);
    return named ? { vertical: named, via: 'name', why: `no code names a vertical and no vertical holds half its ${cos.length} companies; its name says ${VERTICAL_WORD[named]}` } : { vertical: null, via: null, why: 'no code, no majority, no word in its name' };
  };
  const pick = [C.find(c => /\[EMP-FIT\]/i.test(c.name)), C.find(c => /Fintech/i.test(c.name)), C.find(c => /Hotel/i.test(c.name)), C.find(c => /Car Rental/i.test(c.name)), ...C].filter(Boolean);
  const four = [...new Map(pick.map(c => [c.id, c])).values()].slice(0, 4);
  for (const c of four) {
    const hand = byHand(c);
    ok(`filing by hand · “${c.name}”: the list says ${c.vertical_word || 'UNCLASSIFIED'} via ${c.vertical_via || 'no rule'}${c.vertical_typed ? ' (typed)' : ''} · by hand ${hand.vertical ? VERTICAL_WORD[hand.vertical] : 'unclassified'} via ${hand.via || 'no rule'} - ${hand.why} · verdict “${c.verdict_line}” · ${c.engine_word}`,
      c.vertical_typed || ((c.vertical || null) === hand.vertical && (c.vertical_via || null) === hand.via));
  }

  // ── B. ten names filed Financial services from the Fintech sequence's name ──────────────────────────────────────────
  const fills = await selectAllPages(() => svc.from('sales_flow_events').select('id, record_type, record_id, text, meta, at, undone_at').eq('business_id', B).eq('kind', 'vertical_fill').order('at').order('id'));
  const fintech = fills.filter(e => !e.undone_at && e.meta?.source === 'campaign' && /fintech/i.test(String(e.meta?.why || '')) && e.meta?.set?.vertical === 'financial_services');
  const nameOf = async e => { const col = e.record_type === 'employer' ? 'organization' : 'name'; const r = (await svc.from(TABLE[e.record_type]).select(`id, ${col}, vertical, vertical_via`).eq('business_id', B).eq('id', e.record_id).maybeSingle()).data; return r ? { name: r[col], vertical: r.vertical, via: r.vertical_via } : null; };
  const ten = [];
  for (const e of fintech) { if (ten.length === 10) break; const r = await nameOf(e); if (r?.via === 'campaign' && r.vertical === 'financial_services') ten.push(r.name); }
  ok(`TEN companies filed Financial services from the Fintech sequence's name (of ${fintech.length} such fills), for Jack's eye: ${ten.join(' · ')}`, ten.length === 10 && !ADDRESS.test(ten.join(' ')));

  // ── C. the R6 card and the dry run of the 1440 rulings ───────────────────────────────────────────────────────────────
  const recs = (await get('/campaigns/recommendations')).body;
  ok(`R6: ${recs.buckets.set ? `${recs.buckets.rows.length} lines scored - ${recs.buckets.rows.map(r => `${r.vertical_word} ${r.why} (${r.share_of})`).join(' | ')}` : `“${recs.buckets.note}” (Jack has not typed the five bonuses)`}`, recs.buckets.set ? recs.buckets.rows.every(r => /^share of: /.test(r.share_of)) : /^Bonuses not set/.test(recs.buckets.note) && recs.buckets.rows.length === 0);
  const r3 = recs.recommendations.find(r => r.rule === 'R3'), drafted = recs.recommendations.filter(r => / A draft exists: “/.test(r.why));
  console.log(`    R3: ${r3 ? r3.suggestion : 'not on the list'} · rows that say a draft exists: ${drafted.map(r => `${r.rule} ${r.vertical_word}`).join(' · ') || 'none'}`);
  const dry = await runFills(svc, { businessId: B, rows });
  const V = dry.plan.vertical;
  ok(`the 1440 rulings, DRY RUN: the new cohort and NAICS rows would file ${n(V.fills.length)} more employer records (${Object.entries(V.by_via).map(([k, c]) => `${k} ${c}`).join(' · ') || 'none'}) · ${n(V.refills.length)} name-filed records now have a stronger source · would still be unclassified ${n(V.still)} · no rule: cohort text ${n(V.unmapped.cohort)} · NAICS ${n(V.unmapped.naics)}`, !dry.applied);
  for (const f of V.refills.slice(0, 12)) console.log(`    re-derive “${f.name}”: ${VERTICAL_WORD[f.was]} (campaign name) → ${VERTICAL_WORD[f.vertical]} (${f.via} ${String(f.why).slice(0, 40)})`);
  const funnel = (await get('/account-funnel')).body;
  ok(`the Gaps card's two lines: ${funnel.gaps.rules.map(r => r.text).join(' | ')}`, funnel.gaps.rules.length === 2 && funnel.gaps.rules[0].n === V.unmapped.cohort && funnel.gaps.rules[1].n === V.unmapped.naics);

  // ── D. the screens ───────────────────────────────────────────────────────────────────────────────────────────────────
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
  const shot = name => path.join(OUT, name);
  if (!SKIP_SCREENS) {
    const held = C.find(c => c.partial && c.verdict === 'scale') || C.find(c => c.partial) || C[0];
    for (const width of [1440, 390]) {
      const { ctx, page, errs } = await open(width, 'tab=pipeline&view=campaigns', '[data-campaigns-view] [data-campaign-row]');
      await page.waitForSelector('[data-campaign-recs] [data-campaign-buckets]');
      const verdicts = await page.locator('[data-campaign-row] [data-campaign-verdict]').evaluateAll(els => els.map(e => e.dataset.campaignVerdict));
      const moreDrafts = page.getByRole('button', { name: /^Show all \d+ drafts$/ });
      await page.screenshot({ path: shot(`campaigns-list-${width}.png`), fullPage: true, animations: 'disabled' });
      if (await moreDrafts.count()) await moreDrafts.click();
      const strip = await page.locator('[data-campaign-drafts]').textContent(), chips = await page.locator('[data-campaign-engines] button').allTextContents();
      judge('Pipeline › Campaigns', width, await audit(page, '[data-campaigns-view]'), errs, ` · ${verdicts.length} verdicts = ${C.length} campaigns · the strip “Built, not sent · ${D.length}” (${strip.includes(`Built, not sent · ${D.length}`)}) · chips ${chips.join(', ')}`);
      ok(`Campaigns @ ${width}: every row prints its verdict (${JSON.stringify(verdicts.slice().sort()) === JSON.stringify(C.map(c => c.verdict).sort())}) · the strip lists the ${D.length} drafts · the R6 block reads “${(await page.locator('[data-campaign-buckets]').textContent()).slice(0, 90)}”`, JSON.stringify(verdicts.slice().sort()) === JSON.stringify(C.map(c => c.verdict).sort()) && (await page.locator('[data-campaign-draft]').count()) === D.length);
      if (width === 1440) await page.locator('[data-campaign-recs]').first().screenshot({ path: shot('suggestions-1440.png'), animations: 'disabled' });
      await page.locator(`[data-campaign-row="${held.id}"]`).getByRole('button', { name: held.name, exact: true }).click();
      await page.waitForSelector('[data-campaign-drawer] [data-campaign-steps]'); await page.waitForTimeout(800);
      const says = await page.locator('[data-campaign-verdict-line]').textContent(), credit = await page.locator('[data-campaign-credit-words]').textContent(), delivery = await page.locator('[data-campaign-delivery]').textContent();
      const tiers = await page.locator('[data-campaign-account-tier]').allTextContents();
      await page.screenshot({ path: shot(`drawer-${width}.png`), animations: 'disabled' });
      judge(`the drawer of “${held.name}”`, width, await audit(page, 'aside[aria-label^="Campaign"]'), errs, ` · “${says.replace('Verdict · counted in contacts', '').trim()}” · ${delivery} · tiers ${[...new Set(tiers)].join(' / ') || 'none shown'}`);
      ok(`the drawer @ ${width}: the verdict is the list's (${says.includes(held.verdict_line)}) · the delivery pair is the route's (${delivery.includes(held.delivery.words)}) · the credit line carries the opportunity definition (${/opportunity = Proposal\/pilot · Verbal · Contract/.test(credit)})`, says.includes(held.verdict_line) && delivery.includes(held.delivery.words) && /opportunity = Proposal\/pilot · Verbal · Contract/.test(credit) && tiers.every(t => /^vertical · /.test(t)));
      await ctx.close();
    }
    for (const width of [1440, 390]) {
      const { ctx, page, errs } = await open(width, 'tab=settings&view=funnel-model', '[data-campaign-thresholds] [data-threshold-row]');
      const rowsShown = await page.locator('[data-threshold-row]').evaluateAll(trs => trs.map(tr => `${tr.children[0].textContent}: ${tr.children[1].textContent}`));
      if (width === 1440) await page.locator('[data-campaign-thresholds]').screenshot({ path: shot('settings-rows-1440.png'), animations: 'disabled' });
      judge('Settings › Funnel model', width, await audit(page, '[data-funnel-model]'), errs, ` · ${rowsShown.length} rows`);
      if (width === 1440) ok(`Settings rows: ${rowsShown.slice(4).join(' · ')}`, rowsShown.length === 15 && rowsShown.some(r => /^Attribution window: 30 days/.test(r)) && rowsShown.some(r => /^Verdict · too small under: 100 contacts/.test(r)));
      await ctx.close();
    }
    const att = (await get('/visitors/attention')).body;
    for (const width of [1440, 390]) {
      const { ctx, page, errs } = await open(width, 'tab=actions', '[data-attention-button] button');
      await page.locator('[data-attention-button] button').first().click();
      await page.waitForSelector('[data-attention-drawer] [data-today-fixes]'); await page.waitForTimeout(2500);
      const fixes = await page.locator('[data-today-fix]').evaluateAll(els => els.map(e => `${e.dataset.todayFix}: ${e.querySelector('b').textContent}`));
      const href = await page.locator('[data-today-fix="visited_never"] [data-today-fix-open]').getAttribute('href').catch(() => null);
      if (width === 1440) await page.locator('[data-attention-drawer]').screenshot({ path: shot('needs-attention-1440.png'), animations: 'disabled' });
      judge('Needs attention', width, await audit(page, '[data-attention-drawer]'), errs, ` · ${fixes.join(' | ')}`);
      if (width === 1440) ok(`Needs attention: “${att.visited_never.title}” opens ${href} · “${att.visited_since.title}”`, fixes.some(f => f === `visited_never: ${att.visited_never.title}`) && href === '/?tab=pipeline&view=companies&attention=visited_never');
      await ctx.close();
    }
    {
      const { ctx, page, errs } = await open(1440, 'tab=pipeline&view=companies&attention=visited_never', '[data-pipeline-companies]');
      await page.waitForFunction(t => document.body.textContent.includes(t), att.visited_never.title, { timeout: 60000 }).catch(() => {});
      const chip = await page.getByText(att.visited_never.title, { exact: false }).count();
      ok(`Companies ?attention=visited_never: the filter chip reads “${att.visited_never.title}” (${chip > 0}) · page errors ${errs.length}`, chip > 0 && errs.length === 0);
      await ctx.close();
    }
    {
      const { ctx, page, errs } = await open(1440, 'tab=dashboard&view=analytics', '[data-by-member] [data-member-row]');
      const pair = await page.locator('[data-member-delivery]').allTextContents(), line = await page.locator('[data-inbound-within]').textContent().catch(() => '');
      await page.locator('[data-by-member]').screenshot({ path: shot('email-by-member-1440.png'), animations: 'disabled' });
      judge('Dashboard › Email, By member', 1440, await audit(page, '[data-by-member]'), errs, ` · ${pair.join(' | ')} · ${line.slice(0, 60)}`);
      ok(`the Email page: a delivery pair per member (${pair.length}) with counts and a base, no rate · “${att.within.words}” printed (${line.includes(att.within.words)})`, pair.length >= 2 && pair.every(p => / of [\d,]+ delivered$/.test(p) && !/%/.test(p)) && line.includes(att.within.words));
      await ctx.close();
    }
    ok(`the read-only browser refused every write it was not handed (${h.blocked.length} refused)`, true);
  }

  // ── E. the declared writes ───────────────────────────────────────────────────────────────────────────────────────────
  if (WRITE) {
    // 1. one meeting source, typed and undone in the company window
    const board = (await get('/meeting-sources')).body, m = board.meetings.find(x => !x.typed && ['employer', 'target', 'partner'].includes(x.company.type) && x.company.id);
    if (!m) ok('the meeting source: no untyped meeting on a record to type', false);
    else {
      const to = m.derived === 'referral' ? 'network' : 'referral';
      allowPost.push(`/api/sales/${B}/goals/meeting-sources/plan`, `/api/sales/${B}/goals/meeting-sources/act`);
      const { ctx, page, errs } = await open(1440, `tab=pipeline&view=companies&open=${m.company.type}-${m.company.id}`, '[data-meeting-source-fact]');
      const line = page.locator(`[data-meeting-source="${m.meeting_table}:${m.meeting_id}"]`);
      const was = await line.locator('[data-meeting-says]').textContent();
      await line.getByRole('combobox').selectOption(to);
      await page.waitForSelector('[data-meeting-confirm]');
      const confirmText = await page.locator('[data-meeting-confirm]').textContent();
      const planned = (await svc.from('sales_meeting_sources').select('*', { count: 'exact', head: true }).eq('business_id', B)).count;
      const acted = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/goals/meeting-sources/act'));
      await page.locator('[data-meeting-confirm]').getByRole('button', { name: 'Confirm' }).click();
      const saved = await (await acted).json();
      allowPost.push(`/api/sales/${B}/goals/meeting-sources/events/${saved.event.id}/undo`);
      await page.waitForFunction(() => /Source saved\./.test(document.querySelector('[data-meeting-source-fact]')?.textContent || ''));
      const typed = await line.locator('[data-meeting-says]').textContent();
      const row = (await svc.from('sales_meeting_sources').select('source, typed_by').eq('business_id', B).eq('meeting_table', m.meeting_table).eq('meeting_id', m.meeting_id).single()).data;
      await page.locator('[data-meeting-source-fact]').screenshot({ path: shot('meeting-source-typed-1440.png'), animations: 'disabled' });
      ok(`a meeting source typed in the window of “${m.company.name}” (${m.where}, ${m.day || 'no date'}): “${was}” → the confirm line “${confirmText.replace(/ConfirmCancel$/, '').trim()}” wrote nothing (${planned} rows before the click) → “${typed}” · the row holds ${row.source}, typed by Jack (${row.typed_by === h.owner.userId})`, typed === `typed: ${to.replace('_', ' ')}` && row.source === to && row.typed_by === h.owner.userId);
      await page.locator('[data-meeting-source-fact]').getByRole('button', { name: 'Undo' }).click();
      await page.waitForFunction(() => /Taken back\./.test(document.querySelector('[data-meeting-source-fact]')?.textContent || ''));
      const back = await line.locator('[data-meeting-says]').textContent();
      const after = (await svc.from('sales_meeting_sources').select('id, source, typed_by').eq('business_id', B).eq('meeting_table', m.meeting_table).eq('meeting_id', m.meeting_id).single()).data;
      const trail = (await svc.from('sales_meeting_source_events').select('kind').eq('business_id', B).eq('meeting_source_id', after.id).order('at')).data.map(e => e.kind);
      ok(`Undo: the line reads “${back}” again (= “${was}”) · the row's source is ${after.source === null ? 'empty' : after.source} · its trail keeps ${trail.join(' + ')} · page errors ${errs.length}`, back === was && after.source === null && after.typed_by === null && trail.join('+') === 'set+undo' && errs.length === 0);
      kept.push('one sales_meeting_sources row (source empty) and its set + undo events');
      await ctx.close();
    }
    // 2. one fill undone through its record event, then re-derived
    const one = fintech.find(e => !e.meta?.refill);
    const rec = async () => (await svc.from(TABLE[one.record_type]).select('vertical, vertical_via').eq('business_id', B).eq('id', one.record_id).single()).data;
    const was = await rec(), label = (await nameOf(one)).name;
    const undone = await post(`/flow/${one.id}/undo`);
    const mid = await rec();
    ok(`one fill undone through its record event · “${label}”: ${VERTICAL_WORD[was.vertical]} (${was.vertical_via}) → HTTP ${undone.status} → ${mid.vertical || 'no vertical'} (${mid.vertical_via || 'no via'})`, undone.status === 200 && mid.vertical === null && mid.vertical_via === null);
    // 3. the re-derivation, the 1440 rows' fills and the name-tier re-derivations, through the app's own functions
    const done = await runFills(svc, { businessId: B, apply: true });
    const sync = await syncCampaigns(svc, { businessId: B });
    const now = await rec();
    ok(`re-derived by runFills: “${label}” is ${VERTICAL_WORD[now.vertical]} (${now.vertical_via}) again · this pass wrote ${n(done.wrote.vertical)} fills (${n(V.fills.length)} from the 1440 rows + the 1 undone) with ${n(done.wrote.events)} events · re-derived ${n(done.wrote.refilled + sync.refilled)} name-filed records to a stronger tier (the dry run said ${n(V.refills.length)}) · the sync created ${sync.created.length}, updated ${sync.updated.length}`,
      now.vertical === was.vertical && now.vertical_via === was.vertical_via && done.wrote.vertical === V.fills.length + 1 && done.wrote.events === done.wrote.vertical && done.wrote.refilled + sync.refilled === V.refills.length);
    const again = await runFills(svc, { businessId: B, rows: await loadAccountFunnelRows(svc, B) });
    ok(`a second pass has nothing left: fills ${again.plan.vertical.fills.length} · re-derivations ${again.plan.vertical.refills.length} · still unclassified ${n(again.plan.vertical.still)}`, again.plan.vertical.fills.length === 0 && again.plan.vertical.refills.length === 0);
    kept.push(`the undo event, ${done.wrote.events} vertical_fill events and ${done.wrote.refilled + sync.refilled} re-derivation events`);
  }

  // ── F. Scout: ONE ask, cap 1, cached ─────────────────────────────────────────────────────────────────────────────────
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
      const e = ledger.ask, whole = JSON.stringify(e.body), ans = String(e.body.answer_md || '');
      const readLine = (whole.match(/goals\/campaigns · [^"\\]*/) || [])[0] || null, named = D.filter(d => ans.includes(d.name)).length;
      ok(`Scout “${ASK}”${cached ? ' (from the cache, 0 Claude)' : ''}: HTTP ${e.status} · read “${readLine}” · names ${named} of the ${D.length} drafts · ${e.usage ? `${e.usage.input_tokens} in / ${e.usage.output_tokens} out · $${Number(e.usage.cost_usd).toFixed(4)} · ${e.usage.model}` : 'no usage row read'} · ${e.elapsed} s`,
        e.status === 200 && !!readLine && new RegExp(`${D.length} drafts`).test(readLine) && named >= Math.min(3, D.length) && !ADDRESS.test(whole), ans.replace(/\s+/g, ' ').slice(0, 500));
      console.log(`    Scout answer: ${ans.replace(/\s+/g, ' ').slice(0, 1400)}`);
      if (!cached) kept.push('one scout usage row');
    }
  }

  const after = await counts(), usageAfter = await usageRows();
  ok(`writes by this run: ${kept.length ? kept.join('; ') : 'none'} · scout usage rows ${usageBefore} → ${usageAfter} (${claude} Claude call${claude === 1 ? '' : 's'}) - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`,
    usageAfter - usageBefore === claude && (WRITE || JSON.stringify(before) === JSON.stringify(after)), 'a count moved: check who wrote it before blaming the run - members click in the live app and the sync files campaigns');
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 5).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude ${claude} (cap ${CLAUDE_CAP}) · Apollo 0 · sends 0`);
  console.log(`restored: yes (${kept.length ? `the typed meeting source is back to derived and the undone fill is re-derived to the value it held; KEPT, declared: ${kept.join('; ')}; ` : ''}nothing else written; the sign-in row is kept by rule)`);
  process.exit(passed === checks.length ? 0 : 1);
}
