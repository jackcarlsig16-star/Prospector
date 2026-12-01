// campaign-tracking-v1 Stage 1 - live on the REAL HomeLover workspace, localhost.
//   caffeinate -i node scripts/verify/campaign-tracking-v1-stage1.mjs [--backfill]
// DECLARED before it runs:
//   Default (read-only): the campaign list, three campaigns x three numbers against the raw tables, the recommendations
//     with their reasons, the routes through the local server as Jack (4 GETs), the shared org's other sequences named
//     once. ~8 loads of the funnel's row set (about 6,000 rows each). Writes 0. ~1 min, cap 240 s.
//   --backfill  K1's declared backfill through the app's own syncCampaigns (the function the Apollo sync and the Sync
//     button call): ONE sales_campaigns row and ONE 'create' event for every sequence with a stored send from a mailbox
//     this workspace owns. Expected today: 16 rows + 16 events (Stage 0 counted 16 such sequences), by_user NULL (the
//     sync). KEPT - they are the campaigns. A second run inside the same script must create 0 and change 0.
//   Claude 0 · Apollo 0 · sends 0. Never creates a workspace or a user; the sign-in row ownerSession adds is kept by
//   rule. Prints sequence names, counts and mailbox DOMAINS only - never an address.
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';

const BACKFILL = process.argv.includes('--backfill');
const h = await readOnlyBrowser({ port: 3992, capMs: 240000 });
const { SESSION_COOKIE } = await import('../../api/lib/authUser.js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { syncCampaigns, listCampaigns, getCampaign, loadRecommendations } = await import('../../api/sales/campaignRoutes.js');
const { HEAT } = await import('../../api/sales/heatScore.js');
const svc = h.svc, B = h.workspace.id, T0 = Date.now();
if (!/homelover/i.test(h.workspace.name)) { console.log('ABORT: the sales workspace is not HomeLover'); await h.close(); process.exit(1); }
const checks = [];
const ok = (name, pass, detail = '') => { checks.push(!!pass); console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); };
const n = v => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const WATCHED = ['sales_campaigns', 'sales_campaign_events', 'sales_plan_goals', 'sales_week_goals', 'sales_settings', 'sales_email_delivered', 'sales_outreach_campaigns'];
const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
const all = (t, cols, order) => selectAllPages(() => svc.from(t).select(cols).eq('business_id', B).order(order));
const domain = e => (String(e || '').includes('@') ? String(e).split('@')[1].toLowerCase() : 'unknown');
let made = 0;

try {
  const before = await counts();
  if (BACKFILL) {
    const first = await syncCampaigns(svc, { businessId: B });
    made = first.created.length;
    ok(`the backfill filed ${first.created.length} campaigns (updated ${first.updated.length} · unchanged ${first.unchanged} · sequences that are not this workspace's ${first.not_ours})`, first.created.length + first.unchanged + first.updated.length === 16, `expected 16 sequences`);
    for (const c of first.created) console.log(`    "${c.name}" · ${c.started_on} → ${c.last_sent_on} · ${c.status} · ${c.kind || 'no kind'} · ${c.companies} companies · vertical ${c.vertical || 'UNCLASSIFIED'} (${c.vertical_why})`);
    const again = await syncCampaigns(svc, { businessId: B });
    ok(`a second sync changes nothing: created ${again.created.length} · updated ${again.updated.length} · unchanged ${again.unchanged}`, again.created.length === 0 && again.updated.length === 0);
  }
  const list = (await listCampaigns(svc, B)).body, C = list.campaigns;
  ok(`the list: ${C.length} campaigns · classified ${C.filter(c => c.vertical).length} (${C.filter(c => c.vertical).map(c => `${c.name} → ${c.vertical_word} by ${c.vertical_via}`).join(' · ') || 'none'}) · unclassified ${C.filter(c => !c.vertical).length} · live ${C.filter(c => c.status === 'live').length} · paused ${C.filter(c => c.status === 'paused').length} · done ${C.filter(c => c.status === 'done').length} · partial history ${C.filter(c => c.partial).length} · owners ${[...new Set(C.map(c => c.owner?.name || 'none'))].join(', ')}`,
    C.length === 16 && C.every(c => c.owner) && C.every(c => c.partial === (c.started_on < '2026-10-26')), 'expected 16 campaigns, every one with an owner, partial exactly when it started before Oct 26');
  for (const c of C) console.log(`    ${c.status.padEnd(6)} ${c.name} · accounts ${n(c.metrics.accounts)} · people ${n(c.metrics.people)} · delivered ${n(c.metrics.delivered)} (rows held ${n(c.metrics.messages_held)}) · human opens ${n(c.metrics.human_opens.n)} of ${n(c.metrics.human_opens.of)} · replies ${n(c.metrics.replies.n)} of ${n(c.metrics.replies.of)} people · visited ${n(c.metrics.visited.n)} of ${n(c.metrics.visited.of)} · meetings ${n(c.metrics.meetings.n)} · audience ${n(c.metrics.audience.sum)} (${n(c.metrics.audience.unknown)} unknown) · ${c.shape.steps ?? '—'} steps${c.shape.days_between_steps != null ? `, ${c.shape.days_between_steps} d between` : ''}${c.partial ? ' · PARTIAL' : ''}`);

  // three campaigns x three numbers, against the raw tables
  const [delivered, messages, daily] = await Promise.all([all('sales_email_delivered', 'apollo_message_id, contact_id, sequence_id', 'apollo_message_id'), all('sales_email_messages', 'apollo_message_id, contact_id, sequence_id, delivered_at, replied, reply_class', 'apollo_message_id'), all('sales_email_daily_counts', 'day, sequence_id, delivered', 'day')]);
  for (const c of [...C].sort((a, b) => b.metrics.delivered - a.metrics.delivered).slice(0, 3)) {
    const s = c.sequence_id, heldIds = new Set(delivered.filter(d => d.sequence_id === s).map(d => d.apollo_message_id));
    const raw = { delivered: daily.filter(r => r.sequence_id === s).reduce((t, r) => t + (r.delivered || 0), 0),
      people: new Set([...delivered.filter(d => d.sequence_id === s).map(d => d.contact_id), ...messages.filter(m => m.sequence_id === s && m.delivered_at && !heldIds.has(m.apollo_message_id)).map(m => m.contact_id)]).size,
      replies: messages.filter(m => m.sequence_id === s && m.delivered_at && m.replied && !HEAT.excludedReplyClasses.includes(m.reply_class)).length };
    ok(`"${c.name}" against the raw rows: delivered ${n(c.metrics.delivered)} = ${n(raw.delivered)} (Σ daily counts) · people ${n(c.metrics.people)} = ${n(raw.people)} (distinct contacts) · replies ${n(c.metrics.replies.n)} = ${n(raw.replies)} (replied, counted classes)`,
      c.metrics.delivered === raw.delivered && c.metrics.people === raw.people && c.metrics.replies.n === raw.replies);
  }
  const one = (await getCampaign(svc, B, { id: C[0].id })).body;
  ok(`one campaign "${one.campaign.name}": ${one.steps.length} step rows · ${one.accounts.length} accounts (= ${one.campaign.metrics.accounts}) · ${one.weekly.length} weeks of sends adding to ${n(one.weekly.reduce((t, w) => t + w.delivered, 0))} · events ${one.events.map(e => `${e.kind} by ${e.by}`).join(', ')}`,
    one.accounts.length === one.campaign.metrics.accounts && one.weekly.reduce((t, w) => t + w.delivered, 0) === one.campaign.metrics.delivered && one.events.length >= 1);

  const R = await loadRecommendations(svc, B);
  ok(`the recommendations: ${R.recommendations.length} row${R.recommendations.length === 1 ? '' : 's'} (${R.recommendations.map(r => r.rule).join(', ') || 'none'}) · thresholds live ${R.thresholds.live_days} d · base ${R.thresholds.min_people} people · quiet ${R.thresholds.quiet_days} d · audience percentile ${R.thresholds.audience_pct} (set by the owner: ${Object.keys(R.thresholds.set).length})`,
    R.recommendations.length <= 5 && R.recommendations.every(r => /^(Because|Too few)/.test(r.why) && r.brief.includes(r.why)));
  for (const r of R.recommendations) console.log(`    ${r.rank}. [${r.rule}] ${r.suggestion}${r.serves ? ` → serves "${r.serves.name}"` : ''}\n       ${r.why}`);
  console.log(`    the seven verticals: ${R.verticals.map(v => `${v.word} ${v.companies} companies / ${n(v.audience)} employees / ${v.approached} approached / ${v.untouched} untouched`).join(' · ')}`);
  ok('no address in any campaign output', !/@/.test(JSON.stringify([list, one, R.recommendations, R.verticals])));

  // ruling 6: the shared org's other sequences, named once (domain only where a sender is stored)
  const snap = (await svc.from('sales_raw_snapshots').select('payload').eq('business_id', B).eq('entity', 'sequences').order('captured_at', { ascending: false }).limit(1)).data?.[0]?.payload || [];
  const tags = new Map(((await svc.from('sales_sequence_tags').select('sequence_id, sender_email').eq('business_id', B)).data || []).map(t => [t.sequence_id, t.sender_email]));
  const mine = new Set(C.map(c => c.sequence_id)), other = snap.filter(s => !mine.has(String(s.id)));
  console.log(`    ruling 6 - the ${other.length} sequences the shared Apollo org lists that never file here (no stored send from a workspace mailbox):`);
  for (const s of other) console.log(`      "${String(s.name || '').replace(/\S+@\S+/g, '[address]')}" · ${s.active ? 'active' : 'inactive'}${s.archived ? ', archived' : ''} · sender domain ${tags.has(String(s.id)) ? domain(tags.get(String(s.id))) : 'not stored'}`);

  // the routes, through the server, as Jack
  const cookie = `${SESSION_COOKIE}=${encodeURIComponent(h.owner.session.access_token)}`;
  const get = async p => { const r = await fetch(`${h.BASE}/api/sales/${B}/goals${p}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const [a, b, c2, d] = await Promise.all([get('/campaigns'), get(`/campaigns/${C[0].id}`), get('/campaigns/recommendations'), get('/outreach-campaigns')]);
  ok(`the routes as Jack: GET campaigns ${a.status} (${a.body?.campaigns?.length}) · GET campaigns/:id ${b.status} · GET campaigns/recommendations ${c2.status} (${c2.body?.recommendations?.length}) · the outreach campaigns kept under GET outreach-campaigns ${d.status} (${d.body?.campaigns?.length})`,
    a.status === 200 && a.body.campaigns.length === C.length && b.status === 200 && b.body.campaign.id === C[0].id && c2.status === 200 && d.status === 200 && Array.isArray(d.body.campaigns));

  const after = await counts();
  const expect = { ...before, sales_campaigns: before.sales_campaigns + made, sales_campaign_events: before.sales_campaign_events + made };
  ok(`writes by this run: ${made ? `${made} campaigns + ${made} create events (the declared backfill, kept)` : '0'} - ${WATCHED.map(t => `${t} ${before[t]} → ${after[t]}`).join(' · ')}`, JSON.stringify(expect) === JSON.stringify(after), 'a count moved: check who wrote it before blaming the run - members click in the live app and the Apollo sync stores sends');
} catch (e) {
  ok('run', false, e.stack?.split('\n').slice(0, 4).join(' | '));
} finally {
  await h.close();
  const passed = checks.filter(Boolean).length;
  console.log(`\n${passed}/${checks.length} checks passed · Claude 0 · Apollo 0 · sends 0`);
  console.log(`restored: yes (${made ? `the ${made} campaigns and their ${made} create events are kept, declared; ` : ''}nothing else written; the sign-in row is kept by rule)`);
  process.exit(passed === checks.length ? 0 : 1);
}
