// campaign-tracking-v1 Stage 2b.2 - live on the REAL HomeLover workspace, service key, no browser, no session.
//   node scripts/verify/campaign-tracking-v1-stage2b-stage2.mjs [--apply]
// DECLARED before it runs:
//   Default (read-only): the K7 DRY RUN (what each fill would write, by source), the 630 and the 362 as they stand, the
//     engine each record would be given, the credit of every meeting / opportunity / signing (A-2) beside what each
//     campaign merely touched, the verdicts on held rows (A-3), R6's parent (A-4), K8's delivery counts and K9's two
//     rows. About 6 loads of the funnel's row set (about 6,000 rows each) plus web_visits and the sequenced accounts:
//     ~40,000 rows, cap 80,000. Writes 0. ~60 s, run it under a 200 s cap.
//   --apply  the stage's writes, once, through the app's own functions:
//     runFills({ apply })   a vertical + vertical_via on each employer record the dry run names (expected: the dry run's
//                           count - 598 on Dec 1, cap 650) and ONE sales_flow_events row of kind vertical_fill per record (by_user
//                           NULL; undone through the record's Activity); a headcount on at most 21 records with a row to hold it (source
//                           apollo, stamped). A record holding a vertical or a headcount is never touched.
//     syncCampaigns()       the engine column on every record of an approached company (expected up to ~480 rows on
//                           the three record tables, no event - a derived value), and each campaign's stored verdict
//                           re-read (one 'sync' event per campaign whose verdict changed, expected up to 16).
//     Then the same read again: the before/after of the 630 and the 362. All KEPT - they are the stage's data.
//   Claude 0 · Apollo 0 · sends 0. Never creates a workspace or a user. Names and counts only - never an address.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const req = createRequire(ROOT + '/package.json');
req('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = req('@supabase/supabase-js');
const { loadAccountFunnelRows, loadAccountFunnel, forgetFunnel } = await import('../../api/sales/accountFunnelRoutes.js');
const { accountFunnel } = await import('../../api/sales/accountFunnel.js');
const { classifyRecords } = await import('../../api/sales/planMath.js');
const { runFills } = await import('../../api/sales/verticalFill.js');
const { recordEngines } = await import('../../api/sales/engineWrite.js');
const { creditOf } = await import('../../api/sales/campaignMetrics.js');
const { syncCampaigns, listCampaigns, loadRecommendations, campaignsThisWeek, forgetCampaigns } = await import('../../api/sales/campaignRoutes.js');
const { loadVisitorAttention } = await import('../../api/sales/visitorAttention.js');
const { VERTICAL_WORD } = await import('../../src/constants/verticals.js');

const APPLY = process.argv.includes('--apply');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data: bz } = await svc.from('businesses').select('id, name, features');
const W = bz.find(b => b.features?.goals_sales), B = W.id, T0 = Date.now();
if (!/homelover/i.test(W.name)) { console.log('ABORT: the sales workspace is not HomeLover'); process.exit(1); }
const mask = s => String(s).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[address]');
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(mask(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail && !pass ? ` - ${detail}` : ''}`)); };
const P = line => console.log(mask(line));
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const say = o => Object.entries(o).map(([k, v]) => `${k} ${n(v)}`).join(' · ') || 'none';
const WATCHED = ['sales_campaigns', 'sales_campaign_events', 'sales_flow_events', 'sales_opportunities', 'sales_targets', 'sales_goals', 'sales_meeting_sources', 'sales_week_goals', 'sales_settings'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const stored = async col => (await Promise.all(['sales_opportunities', 'sales_targets', 'sales_goals'].map(async t => (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B).not(col, 'is', null)).count))).reduce((a, b) => a + b, 0);

// The two numbers the spec follows: employers with no industry and no vertical (the 630), approached companies of
// unknown size (the 362).
async function standing() {
  const rows = await loadAccountFunnelRows(svc, B);
  const records = classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners });
  const employers = [...rows.opportunities.map(r => ['employer', r]), ...rows.targets.map(r => ['target', r])].filter(([type, r]) => records.get(`${type}:${r.id}`)?.kind === 'employer');
  const open = employers.filter(([type, r]) => !records.get(`${type}:${r.id}`).vertical);
  const companies = accountFunnel(rows);
  return { rows, companies, employers: employers.length, unclassified: open.length, no_industry_no_vertical: open.filter(([, r]) => !String(r.apollo_firmographics?.industry || '').trim()).length,
    headcount_unknown: companies.filter(c => c.type !== 'partner' && !c.employees).length, funnel_unclassified: companies.filter(c => c.kind === 'employer' && !c.vertical).length,
    by_via: Object.fromEntries([...new Set([...records.values()].map(r => r.via || 'none'))].sort().map(v => [v, [...records.values()].filter(r => (r.via || 'none') === v).length])) };
}

try {
  const before = await counts(), verticalsBefore = await stored('vertical_via'), enginesBefore = await stored('engine');
  const s0 = await standing();
  P(`BEFORE: employer records ${n(s0.employers)} · unclassified ${n(s0.unclassified)} · of those with no industry (the spec's 630) ${n(s0.no_industry_no_vertical)} · approached companies of unknown size (the spec's 362) ${n(s0.headcount_unknown)} · the Funnel's Employer · unclassified ${n(s0.funnel_unclassified)} of ${n(s0.companies.length)} approached`);

  // ── K7: the dry run, always first ───────────────────────────────────────────────────────────────────────────────────
  const dry = await runFills(svc, { businessId: B });
  const v = dry.plan.vertical, h = dry.plan.headcount;
  ok(`K7 DRY RUN vertical: ${n(v.fills.length)} of ${n(v.unclassified)} unclassified employer records would be filed · by source ${say(v.by_via)} · still unclassified ${n(v.still)}`, !dry.applied && v.fills.length + v.still === v.unclassified);
  P(`    of the ${n(v.no_industry_no_vertical)} with no industry and no vertical: would be filed ${n(v.fills.filter(f => f.no_industry).length)} · still ${n(v.no_industry_no_vertical - v.fills.filter(f => f.no_industry).length)}`);
  P(`    by vertical: ${Object.entries(v.by_vertical).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${VERTICAL_WORD[k]} ${n(c)}`).join(' · ') || 'none'}`);
  P(`    a source that names no vertical: NAICS ${n(v.unmapped.naics)} · cohort text ${n(v.unmapped.cohort)} · campaigns that disagree ${n(v.unmapped.campaign)}`);
  for (const via of ['naics', 'cohort', 'campaign']) P(`    ${via}: ${Object.entries(v.fills.filter(f => f.via === via).reduce((m, f) => { const k = `${via === 'naics' ? String(f.why).slice(0, 2) : f.why} → ${VERTICAL_WORD[f.vertical]}`; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, c]) => `${k} ${c}`).join(' · ') || 'none'}`);
  ok(`K7 DRY RUN headcount: ${n(h.fills.length)} of ${n(h.unknown)} unknown would be filled from the sequenced accounts · ${say(h.by)} · two different numbers ${n(h.conflicts)} · no record to hold it ${n(h.no_record)} · held back ${n(h.held)}`, h.fills.length <= 21 + 5);

  // ── A-1: the engine each record would hold ──────────────────────────────────────────────────────────────────────────
  const eng = recordEngines(s0.rows), tallyE = {};
  for (const e of eng.values()) tallyE[e || 'none'] = (tallyE[e || 'none'] || 0) + 1;
  ok(`A-1 records of approached companies ${n(eng.size)} · derived engine ${say(tallyE)} · stored today ${n(enginesBefore)}`, eng.size > 0);
  const byCompany = {}; for (const c of s0.companies) byCompany[c.engine || 'none'] = (byCompany[c.engine || 'none'] || 0) + 1;
  P(`    companies (${n(s0.companies.length)} approached): ${say(byCompany)} · first email not a sequence step ${n(s0.companies.filter(c => c.engine === 'outbound' && c.first_touch_sequence === false).length)} (outbound - the K3a pick)`);

  // ── A-2: credit ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const list = (await listCampaigns(svc, B)).body, credit = creditOf(s0.rows, { windowDays: list.credit.window_days });
  ok(`A-2 credit, ${list.credit.window_days}-day window: meetings ${n(credit.totals.meetings)} · opportunities ${n(credit.totals.opportunities)} · signed ${n(credit.totals.signed)} · undated ${n(credit.undated)} · each credited once`, credit.list.length === credit.totals.meetings + credit.totals.opportunities + credit.totals.signed);
  for (const c of list.campaigns.filter(c => c.metrics.touched.meetings || c.metrics.meetings.n || c.metrics.touched.clients || c.metrics.clients.n || c.metrics.opportunities.n)) P(`    “${c.name}”: meetings touched ${n(c.metrics.touched.meetings)} → credited ${n(c.metrics.meetings.n)} · opportunities credited ${n(c.metrics.opportunities.n)} · signed touched ${n(c.metrics.touched.clients)} → credited ${n(c.metrics.clients.n)}`);
  P(`    Outlook rows (computed): ${list.outlook_rows.map(o => `${o.name} · ${n(o.companies)} companies only Outlook reached · meetings ${n(o.meetings)} · opportunities ${n(o.opportunities)} · signed ${n(o.signed)}`).join(' | ') || 'none'}`);
  P(`    to an engine: ${Object.entries(credit.by_engine).map(([e, o]) => `${e} (meetings ${o.meetings} · opportunities ${o.opportunities} · signed ${o.signed})`).join(' · ') || 'none'}`);
  for (const r of credit.list) P(`      ${r.outcome} · ${r.company.name} · ${r.day || 'no date'} → ${r.to === 'campaign' ? `“${list.campaigns.find(c => c.sequence_id === r.sequence)?.name || 'a sequence not filed'}” (email ${r.touch_day})` : r.to === 'outlook' ? `Outlook (${r.touch_day})` : `engine ${r.engine}${r.undated ? ' · undated' : ''}`}`);

  // ── A-3 / A-4 ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const held = list.campaigns.filter(c => c.partial);
  ok(`A-3 ${n(list.campaigns.length)} campaigns · ${n(held.length)} read on held rows · none says Partial history`, list.campaigns.every(c => c.verdict !== 'partial_history') && held.every(c => c.verdict_basis === 'on held rows' && / held$/.test(c.verdict_line) && c.words.replies.note));
  for (const c of list.campaigns) P(`    ${c.verdict_word.padEnd(16)}“${c.name}” · ${c.verdict_line}${c.partial ? ` · rate: ${c.words.replies.note}` : ''} · ${c.delivery.words}`);
  const rec = await loadRecommendations(svc, B);
  const r3 = rec.recommendations.find(r => r.rule === 'R3');
  P(`    R3: ${r3 ? `${r3.suggestion} - ${r3.why}` : 'not on the list'}`);
  ok(`A-4 R6 ${rec.buckets.set ? `scores ${rec.buckets.rows.length} lines, each naming its parent` : `silent (“${rec.buckets.note.slice(0, 40)}…”)`}`, rec.buckets.set ? rec.buckets.rows.every(r => r.share_of.startsWith('share of: ')) : rec.buckets.rows.length === 0);
  for (const r of rec.buckets.rows) P(`    ${r.vertical_word} · ${r.why} · ${r.share_of}`);

  // ── K8 / K9 / engine= ───────────────────────────────────────────────────────────────────────────────────────────────
  ok(`K8 delivery, the workspace's mailboxes: ${list.delivery.words}`, list.delivery.delivered >= list.delivery.hard_bounced && !/%/.test(list.delivery.words));
  for (const m of list.delivery.by_member) P(`    ${m.owner.name}: ${m.words}`);
  const week = await campaignsThisWeek(svc, B);
  P(`    the weekly email's lines: ${week.by_engine.map(e => `${e.word} ${e.live} live · ${n(e.delivered)} delivered`).join(' · ') || 'no live campaign'} | Delivery this week: ${week.delivery.words}`);
  forgetFunnel(B);
  const att = await loadVisitorAttention(svc, B);
  ok(`K9 ${att.visited_never.title} | ${att.visited_since.title} | ${att.within.words}`, att.visited_never.rows.every(r => r.id) && att.visited_since.rows.every(r => r.last_visit > r.last_touch));
  const funnel = (await loadAccountFunnel(svc, B)).body, sums = funnel.engines.reduce((s, e) => s + e.approached, 0);
  const one = funnel.engines[0] ? (await loadAccountFunnel(svc, B, { engine: funnel.engines[0].engine })).body : null;
  ok(`engine= on the funnel: ${funnel.engines.map(e => `${e.word} ${n(e.approached)}`).join(' · ')} = ${n(sums)} of ${n(funnel.rollup.approached)} approached · ?engine=${funnel.engines[0]?.engine} reads ${n(one?.rollup.approached)}`, sums === funnel.rollup.approached && (!one || one.rollup.approached === funnel.engines[0].approached));
  ok('no address in any output', !/@/.test(JSON.stringify([list.outlook_rows, list.delivery, att, credit.list, week])));

  if (APPLY) {
    const done = await runFills(svc, { businessId: B, apply: true });
    ok(`K7 APPLIED: vertical on ${n(done.wrote.vertical)} records · ${n(done.wrote.events)} vertical_fill events · headcount on ${n(done.wrote.headcount)} records`, done.wrote.vertical === done.wrote.events && done.wrote.vertical === v.fills.length && done.wrote.headcount === h.fills.length, `the dry run said ${v.fills.length} and ${h.fills.length}`);
    forgetFunnel(B); forgetCampaigns(B);
    const sync = await syncCampaigns(svc, { businessId: B });
    ok(`the sync: campaigns created ${sync.created.length} · updated ${sync.updated.length} · engine stored on ${n(sync.engines.set)} of ${n(sync.engines.records)} records (${say(sync.engines.by_engine)}) · typed kept ${n(sync.engines.typed_kept)}`, sync.created.length === 0);
    for (const u of sync.updated) P(`    updated “${u.name}”: ${u.changed.join(', ')}`);
    const again = await syncCampaigns(svc, { businessId: B }), dry2 = await runFills(svc, { businessId: B });
    ok(`a second pass changes nothing: campaigns updated ${again.updated.length} · engines set ${again.engines.set} · fills left ${dry2.plan.vertical.fills.length} + ${dry2.plan.headcount.fills.length}`, !again.created.length && !again.updated.length && again.engines.set === 0 && dry2.plan.vertical.fills.length === 0 && dry2.plan.headcount.fills.length === 0);
    const s1 = await standing();
    P(`AFTER:  employer records ${n(s1.employers)} · unclassified ${n(s0.unclassified)} → ${n(s1.unclassified)} · no industry and no vertical (the 630) ${n(s0.no_industry_no_vertical)} → ${n(s1.no_industry_no_vertical)} · unknown size (the 362) ${n(s0.headcount_unknown)} → ${n(s1.headcount_unknown)} · the Funnel's Employer · unclassified ${n(s0.funnel_unclassified)} → ${n(s1.funnel_unclassified)}`);
    P(`    records by the rule that files them now: ${say(s1.by_via)}`);
    ok('the after-read matches the writes', s0.unclassified - s1.unclassified === done.wrote.vertical && s1.headcount_unknown <= s0.headcount_unknown);
  }
  const after = await counts();
  P(`writes by this run: ${APPLY ? 'the declared fills, engines and sync events (KEPT)' : 'none'} · records with a filled vertical ${n(verticalsBefore)} → ${n(await stored('vertical_via'))} · with a stored engine ${n(enginesBefore)} → ${n(await stored('engine'))} - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`);
  if (!APPLY) ok('read-only: no watched count moved', JSON.stringify(before) === JSON.stringify(after), 'a count moved - check who wrote it before assuming this run did');
} catch (e) { ok(`run failed: ${e.message}`, false, e.stack?.split('\n')[1] || ''); }
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
console.log(APPLY ? 'restored: n/a - the fills, the engine column and the sync events are this stage’s declared writes and are KEPT (nothing else was written; no session, workspace or user was created; Claude 0 · Apollo 0)' : 'restored: yes (nothing was written; no session was opened; Claude 0 · Apollo 0)');
process.exit(checks.every(Boolean) ? 0 : 1);
