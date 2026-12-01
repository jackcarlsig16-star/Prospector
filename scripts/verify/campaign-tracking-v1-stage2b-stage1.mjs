// campaign-tracking-v1 Stage 2b.1 - live on the REAL HomeLover workspace, service key, no browser, no session.
//   node scripts/verify/campaign-tracking-v1-stage2b-stage1.mjs [--sync]
// DECLARED before it runs:
//   Default (read-only): what the new tables say over today's rows - K1 what each industry rule files; the 16 campaigns
//     as the rules would file them (code / majority / keyword / unclassified, the rule named per campaign) and the
//     sequences that would be drafts; the engine counts over the account funnel; the meetings with their derived
//     source; the verdict per campaign with its numbers; R6's state. About 5 loads of the funnel's row set (about
//     6,000 rows each, ~30,000 rows; cap 60,000). Writes 0. ~40 s, run it under a 150 s cap.
//   --sync  the app's own syncCampaigns (the function the Apollo sync and the Sync button call), once, then again:
//     every sent campaign row gains bucket_code / engine / verdict and its re-derived vertical (one 'sync' event per
//     row that changed - expected up to 16), and every snapshot sequence with no send is filed as a DRAFT (expected 16
//     rows + 16 'create' events, by_user NULL). KEPT - they are the campaigns. The second run must create 0, change 0.
//     No record's engine column is written (that waits for the K3a ruling).
//   Claude 0 · Apollo 0 · sends 0. Never creates a workspace or a user. Names and counts only - never an address.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const req = createRequire(ROOT + '/package.json');
req('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = req('@supabase/supabase-js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { accountFunnel, funnelRollup } = await import('../../api/sales/accountFunnel.js');
const { classifyRecords } = await import('../../api/sales/planMath.js');
const { syncCampaigns, listCampaigns, loadRecommendations } = await import('../../api/sales/campaignRoutes.js');
const { deriveCampaign } = await import('../../api/sales/campaignMath.js');
const { listMeetingSources } = await import('../../api/sales/meetingSources.js');
const { VERTICAL_WORD, UNCLASSIFIED_WORD } = await import('../../src/constants/verticals.js');

const SYNC = process.argv.includes('--sync');
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data: bz } = await svc.from('businesses').select('id, name, features');
const W = bz.find(b => b.features?.goals_sales), B = W.id, T0 = Date.now();
if (!/homelover/i.test(W.name)) { console.log('ABORT: the sales workspace is not HomeLover'); process.exit(1); }
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${String(name).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[address]')}${detail && !pass ? ` - ${String(detail).slice(0, 700)}` : ''}`); };
const P = line => console.log(String(line).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[address]'));
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const tally = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
const say = pairs => pairs.map(([k, v]) => `${k} ${n(v)}`).join(' · ') || 'none';
const WATCHED = ['sales_campaigns', 'sales_campaign_events', 'sales_meeting_sources', 'sales_meeting_source_events', 'sales_week_goals', 'sales_settings'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const engineSet = async () => (await Promise.all(['sales_opportunities', 'sales_targets', 'sales_goals'].map(async t => (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B).not('engine', 'is', null)).count))).reduce((a, b) => a + b, 0);
const RULE = { code: 'bucket code', majority: 'majority of its companies', name: 'name keyword', typed: 'typed by a member' };
let made = 0, changed = 0;

try {
  const before = await counts(), enginesBefore = await engineSet();
  const rows = await loadAccountFunnelRows(svc, B);
  const companies = accountFunnel(rows), R = funnelRollup(companies);

  // ── K1: what the table files now ────────────────────────────────────────────────────────────────────────────────────
  const records = classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners });
  const employers = [...rows.opportunities.map(r => ['employer', r]), ...rows.targets.map(r => ['target', r])].filter(([type, r]) => records.get(`${type}:${r.id}`)?.kind === 'employer');
  const filed = employers.filter(([type, r]) => records.get(`${type}:${r.id}`).vertical);
  ok(`K1 employer records ${employers.length} · filed to a vertical ${filed.length} (Stage 2 read 88) · unclassified ${employers.length - filed.length}`, filed.length >= 88);
  P(`    by vertical: ${say(tally(filed, ([type, r]) => VERTICAL_WORD[records.get(`${type}:${r.id}`).vertical]))}`);
  P(`    by rule: ${say(tally(filed, ([type, r]) => records.get(`${type}:${r.id}`).via))}`);
  for (const [word, list] of tally(filed.filter(([type, r]) => records.get(`${type}:${r.id}`).via === 'industry'), ([type, r]) => VERTICAL_WORD[records.get(`${type}:${r.id}`).vertical])) P(`    ${word} ← ${say(tally(filed.filter(([type, r]) => records.get(`${type}:${r.id}`).via === 'industry' && VERTICAL_WORD[records.get(`${type}:${r.id}`).vertical] === word), ([, r]) => String(r.apollo_firmographics?.industry || '').toLowerCase()))}  (${list})`);
  const left = employers.filter(([type, r]) => !records.get(`${type}:${r.id}`).vertical && String(r.apollo_firmographics?.industry || '').trim());
  P(`    industries still naming no vertical (${left.length} records): ${say(tally(left, ([, r]) => String(r.apollo_firmographics.industry).toLowerCase()).slice(0, 30))}`);
  const partners = rows.partners.filter(g => records.get(`partner:${g.id}`));
  P(`    partners ${partners.length}: ${say(tally(partners, g => { const x = records.get(`partner:${g.id}`); return x.vertical ? `${VERTICAL_WORD[x.vertical]} via ${x.via}` : UNCLASSIFIED_WORD.partner; }))}`);
  P(`    the Funnel's approached (${R.approached}) by vertical now: ${R.constituencies.map(c => `${c.constituency} ${c.approached}`).join(' · ')}`);

  // ── K2 + K5: the campaigns as the rules file them ───────────────────────────────────────────────────────────────────
  const snap = (await svc.from('sales_raw_snapshots').select('payload, captured_at').eq('business_id', B).eq('entity', 'sequences').order('captured_at', { ascending: false }).limit(1)).data?.[0];
  const stored = (await svc.from('sales_campaigns').select('id, sequence_id, name, vertical, vertical_via, vertical_typed, status, bucket_code, engine, verdict').eq('business_id', B).order('created_at')).data;
  const sentIds = new Set(stored.filter(c => c.status !== 'draft').map(c => c.sequence_id)), nameOf = new Map(snap.payload.map(x => [String(x.id), x]));
  const dry = stored.filter(c => c.status !== 'draft').map(c => ({ c, d: deriveCampaign({ name: nameOf.get(c.sequence_id)?.name || c.name, companies: accountFunnel(rows, { sequence: c.sequence_id }) }) }));
  const viaOf = x => (x.c.vertical_typed ? 'typed' : x.d.vertical_via || 'unclassified');
  ok(`K2 the ${dry.length} campaigns by the rule that files them: ${['code', 'majority', 'name', 'typed', 'unclassified'].map(v => `${v === 'name' ? 'keyword' : v} ${dry.filter(x => viaOf(x) === v).length}`).join(' · ')}`, dry.length === 16);
  for (const { c, d } of dry) P(`    "${c.name}" → ${d.vertical ? VERTICAL_WORD[d.vertical] : 'UNCLASSIFIED'} · rule: ${RULE[d.vertical_via] || 'none fits'} (${d.vertical_why}) · kind ${d.kind || 'none'} · engine ${d.engine}${c.vertical_typed ? ' · a typed vertical stands over it' : ''}${(c.vertical || null) !== (d.vertical || null) ? `   [stored today: ${c.vertical ? VERTICAL_WORD[c.vertical] : 'unclassified'}]` : ''}`);
  const would = snap.payload.filter(x => !sentIds.has(String(x.id))).map(x => ({ x, d: deriveCampaign({ name: x.name || '', companies: [] }) }));
  ok(`K5 sequences in the stored snapshot (${snap.captured_at.slice(0, 10)}, ${snap.payload.length} rows) with no send from our mailboxes: ${would.length} would be drafts · filed by code ${would.filter(w => w.d.vertical_via === 'code').length} · keyword ${would.filter(w => w.d.vertical_via === 'name').length} · unclassified ${would.filter(w => !w.d.vertical).length}`, would.length === snap.payload.length - sentIds.size);
  for (const { x, d } of would) P(`    draft "${x.name}" → ${d.vertical ? VERTICAL_WORD[d.vertical] : 'UNCLASSIFIED'}${d.vertical_via ? ` (${RULE[d.vertical_via]})` : ''} · ${x.num_steps ?? '?'} steps · built ${String(x.created_at || '').slice(0, 10) || 'unknown'} · Apollo says ${x.active ? 'active' : 'inactive'}${x.archived ? ', archived' : ''}`);

  // ── K3a: the engine over the account funnel ─────────────────────────────────────────────────────────────────────────
  const eng = c => (c.engine === 'outbound' ? (c.first_touch_sequence ? 'outbound · sequence email' : 'outbound · other email') : c.engine || 'none');
  const E = Object.fromEntries(tally(companies, eng));
  ok(`K3a engine over the ${companies.length} approached companies: partner ${n(E.partner || 0)} · visitor ${n(E.visitor || 0)} · outbound-sequence ${n(E['outbound · sequence email'] || 0)} · outbound-other-email ${n(E['outbound · other email'] || 0)} · none ${n(E.none || 0)}`, Object.values(E).reduce((a, b) => a + b, 0) === companies.length);
  P(`    the "none" (${n(E.none || 0)}) by first touch: ${say(tally(companies.filter(c => !c.engine), c => c.first_touch_kind))}`);
  P(`    overlaps the order hides: partner referrals that also visited first ${companies.filter(c => c.engine === 'partner' && c.inbound_before).length} · visitors whose first touch was a sequence email ${companies.filter(c => c.engine === 'visitor' && c.first_touch_sequence).length} · other email ${companies.filter(c => c.engine === 'visitor' && c.first_touch_kind === 'email' && !c.first_touch_sequence).length} · a call or meeting ${companies.filter(c => c.engine === 'visitor' && c.first_touch_kind !== 'email').length}`);
  P(`    by kind: ${['employer', 'partner', 'other'].map(k => `${k} (${say(tally(companies.filter(c => c.kind === k), eng))})`).join(' | ')}`);
  P(`    delivered rows ${rows.delivered.length}: with a sequence id ${rows.delivered.filter(x => x.sequence_id).length} · without ${rows.delivered.filter(x => !x.sequence_id).length} · typed engines on records today ${[...rows.opportunities, ...rows.targets, ...rows.partners].filter(r => r.engine_typed).length}`);
  const meetings = (await listMeetingSources(svc, B)).body;
  ok(`K3c meetings the funnel counts: ${meetings.meetings.length} · by source ${say(Object.entries(meetings.by_source).filter(([, v]) => v))} · typed ${meetings.meetings.filter(m => m.typed).length}`, meetings.meetings.every(m => m.company?.name && !m.typed));
  for (const m of meetings.meetings) P(`    ${m.day || 'no date'} · ${m.company.name} · ${m.where} · ${m.says}`);

  // ── the declared sync ───────────────────────────────────────────────────────────────────────────────────────────────
  if (SYNC) {
    const first = await syncCampaigns(svc, { businessId: B });
    made = first.created.length; changed = first.updated.length;
    ok(`the sync: created ${first.created.length} (drafts ${first.drafts}) · updated ${first.updated.length} · unchanged ${first.unchanged} · not this workspace's ${first.not_ours}`, first.created.length === would.length && first.created.every(c => c.status === 'draft') && first.updated.length <= 16);
    for (const u of first.updated) P(`    updated "${u.name}": ${u.changed.join(', ')}`);
    const again = await syncCampaigns(svc, { businessId: B });
    ok(`a second sync changes nothing: created ${again.created.length} · updated ${again.updated.length} · unchanged ${again.unchanged}`, again.created.length === 0 && again.updated.length === 0);
  }

  // ── K4: the verdict per campaign, as the list reads it ──────────────────────────────────────────────────────────────
  const list = (await listCampaigns(svc, B)).body, T = list.thresholds;
  ok(`K4 the list: ${list.campaigns.length} campaigns · verdicts ${say(tally(list.campaigns, c => c.verdict_word))} · thresholds ${T.verdict_min_contacts} contacts · ${T.verdict_replies_per_100} per 100 · ${T.verdict_stop_contacts} contacts (typed: ${Object.keys(T.set).filter(k => k.startsWith('verdict')).length}) · drafts listed ${list.drafts.length}`,
    list.campaigns.length === 16 && list.campaigns.every(c => c.verdict && c.verdict_line && (c.partial ? c.verdict === 'partial_history' : c.verdict !== 'partial_history')) && list.drafts.length === (SYNC ? would.length : stored.filter(c => c.status === 'draft').length));
  for (const c of list.campaigns) P(`    ${c.verdict_word.padEnd(15)} "${c.name}" · ${c.verdict_line}${SYNC ? ` · filed ${c.vertical_word || 'UNCLASSIFIED'} by ${c.vertical_via || 'no rule'}${c.bucket_code ? ` · ${c.bucket_code}` : ''} · ${c.engine_word}` : ''}`);
  if (SYNC) P(`    drafts: ${list.drafts.map(x => `"${x.name}" → ${x.vertical_word || 'unclassified'}`).join(' · ')}`);
  const recs = await loadRecommendations(svc, B);
  ok(`the rules now: ${recs.recommendations.map(r => r.rule).join(', ') || 'none'} over ${recs.verticals.length} verticals · R6 ${recs.buckets.set ? `${recs.buckets.rows.length} rows` : `silent - "${recs.buckets.note.slice(0, 16)}…"`} · bonuses typed ${Object.values(T.bonuses).filter(v => v != null).length} of 5`, recs.recommendations.length <= 5 && (recs.buckets.set || recs.buckets.rows.length === 0));
  for (const r of recs.recommendations) P(`    ${r.rank}. [${r.rule}] ${r.suggestion}${r.serves ? ` → serves "${r.serves.name}"` : ''}\n       ${r.why}`);
  P(`    plan lines R6 would score (a vertical line with a target under a company-wide line with one): ${recs.lines.filter(l => l.vertical && l.target > 0 && recs.lines.find(p => p.id === l.parent_id && !p.vertical && p.target > 0)).map(l => `${l.name} · ${l.vertical_word} · ${n(l.target)} of ${n(recs.lines.find(p => p.id === l.parent_id).target)} (${recs.lines.find(p => p.id === l.parent_id).name})`).join(' | ') || 'none'}`);
  ok('no address in any output', !/[^\s"<>]+@[^\s"<>]+\.[a-z]{2,}/i.test(JSON.stringify([list, recs.recommendations, meetings])));

  const after = await counts(), enginesAfter = await engineSet();
  const expect = { ...before, sales_campaigns: before.sales_campaigns + made, sales_campaign_events: before.sales_campaign_events + made + changed };
  ok(`writes by this run: ${SYNC ? `${made} draft rows + ${made} create events + ${changed} sync events (declared, kept)` : '0'} · record engines set ${enginesBefore} → ${enginesAfter} - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`, JSON.stringify(expect) === JSON.stringify(after) && enginesBefore === enginesAfter, 'a count moved: check who wrote it before blaming the run');
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 5).join(' | '));
} finally {
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude 0 · Apollo 0 · sends 0`);
  console.log(`restored: yes (${SYNC ? `the ${made} draft campaigns, their create events and the ${changed} sync events are kept, declared; ` : ''}nothing else written; no session was opened)`);
  process.exit(passed === checks.length ? 0 : 1);
}
