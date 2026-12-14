// scout-v4 Stage 0 - read-only on the REAL HomeLover workspace. 0 Claude asks, 0 Apollo, 0 writes.
//   caffeinate -i node scripts/verify/scout-v4-stage0.mjs --reconcile
//   caffeinate -i node scripts/verify/scout-v4-stage0.mjs --tokens
// DECLARED before it runs:
//   --reconcile  in process, as Jack: 5 reads once each (the touch read set, listScores, the account funnel, top
//     targets, this week's visitor rows), about 15 MB, ~1 min, HARD cap 5 min. Six watched tables counted before and after.
//   --tokens     4 requests to Anthropic's count_tokens endpoint (no generation, $0, no usage row): the drafted tool
//     list on MODELS.FAST and MODELS.STANDARD, each with and without the tools. Sends tool names, descriptions and
//     schemas only - no workspace row, no name.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
process.env.APOLLO_API_KEY = ''; process.env.HK_SCHEDULER = ''; process.env.HOMELOVER_SCHEDULER = '';
const imp = f => import(pathToFileURL(path.join(ROOT, f)).href);
const OUT = path.join(ROOT, '.screenshots', 'scout-v4-stage0');
fs.mkdirSync(OUT, { recursive: true });
const save = (name, data) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 1));
const T0 = Date.now(), log = s => console.log(`[${Math.round((Date.now() - T0) / 1000)}s] ${s}`);

// ── the S1 tool list, drafted ───────────────────────────────────────────────────────────────────────────────────────
const str = description => ({ type: 'string', description });
const int = (description, max = 40) => ({ type: 'integer', minimum: 1, maximum: max, description });
const bool = description => ({ type: 'boolean', description });
const pick = (values, description) => ({ type: 'string', enum: values, description });
const OWNER = str('"me", "team", or a member\'s first name. Default: team.');
const LIMIT = int('How many rows, at most 40. Default 10.');
const BAND = pick(['P1', 'P2', 'P3', 'P4'], 'Intent band: P1 hot, P2 warm, P3 cool, P4 cold.');
const WINDOW = int('Look back this many days. Default 7.', 365);
const NOT_TOUCHED = int('Only companies with no touch of ours in this many days (never touched counts).', 365);
const NEVER = bool('Only companies we have never emailed.');
const NO_NEXT = bool('Only companies with no next step set.');
const SOURCE = str('Lead source word, e.g. "upside", "website", "referral", or a rep\'s first name.');
const tool = (name, description, properties = {}, required = []) => ({ name, description, input_schema: { type: 'object', properties, required, additionalProperties: false } });
export const TOOLS = [
  tool('agenda', 'The standing plan for a member or the team: open to-dos due in a window (overdue and undated ones listed, not just counted), this week\'s five, pinned and P1 companies with their next step, typed weekly goals, calls waiting for review, replies owed. Use for today / this week / next week / a weekday / "what should I do".', { owner: OWNER, from: str('First day, YYYY-MM-DD. Default today.'), to: str('Last day, YYYY-MM-DD. Default 6 days after from.') }),
  tool('top_targets', 'The one ranking of open companies: pinned first, then intent score, each with why, its five bars, pin days left and next step.', { owner: OWNER, limit: LIMIT, pinned_only: bool('Only pinned companies.'), no_next_step: NO_NEXT, not_touched_since: NOT_TOUCHED, company: str('One company\'s row, wherever it ranks.') }),
  tool('find_company', 'Resolve a company name to its record (partner, employer or target). Returns the record or says none exists; call company_brief next for its detail.', { name: str('The company name as typed.') }, ['name']),
  tool('company_brief', 'Everything on file for one company: stage, owner, score, page views, identified people, touches (ours), open to-dos listed apart from finished ones, call notes, next step and its 8 latest Outlook subjects. Also the record for a partner the question calls a "deal".', { name: str('The company name.') }, ['name']),
  tool('person', 'One person by name: title, company, heat, email counts, last email, their timeline and notes.', { name: str('The person\'s full name.') }, ['name']),
  tool('people', 'People ranked by heat with email engagement (sent, opened, clicked, replied) and their company\'s page views. Use for who to email, who opened or replied, hottest people, people at companies on the site.', { window: pick(['7', '30', '90', 'all'], 'Activity window in days. Default all.'), heat: pick(['hot', 'warm', 'cold'], 'Heat band.'), engaged: pick(['opened', 'clicked', 'replied'], 'Only people who did this.'), visiting_only: bool('Only people whose company was on the site, or who were identified there, in the window.'), company: str('Only people at this company.'), owner: OWNER, limit: LIMIT }),
  tool('open_todos', 'Open to-dos, overdue first, then due soonest, then undated; each with its owner and company.', { owner: OWNER, due: pick(['overdue', 'today', 'this_week', 'undated', 'any'], 'Default any.'), company: str('Only this company\'s to-dos.'), limit: LIMIT }),
  tool('visitors', 'Companies on the website in a window: page views, pages, identified titles, new or returning, their Prospector record, owner and our touches.', { window_days: WINDOW, band: BAND, in_prospector: bool('true = only companies with a record; false = only those without.'), never_emailed: NEVER, limit: LIMIT, sort: pick(['score', 'page_views', 'newest'], 'Default score.') }),
  tool('scores', 'Every scored company (partners, employers, targets) with score, band, rank, source, stage, owner, touches and last touch. The general company list: filter and sort it.', { segment: pick(['all', 'partners', 'employers', 'targets'], 'Default all.'), band: BAND, source: SOURCE, owner: OWNER, partner_category: str('Partner category words, e.g. "benefits brokers", "PEOs".'), not_touched_since: NOT_TOUCHED, never_emailed: NEVER, no_next_step: NO_NEXT, touched_since: str('Only companies touched on or after this day, YYYY-MM-DD.'), limit: LIMIT, sort: pick(['rank', 'newest', 'longest_untouched'], 'Default rank.') }),
  tool('weekly_funnel', 'The weekly funnel: each metric this week to date against the same point last week, pace, the typed goal and 12 weeks behind. With a member, that member\'s email numbers; with member "all", members side by side.', { metric: str('One metric by name, e.g. "open rate". Default: all with a number.'), member: str('A member\'s first name, "me", or "all".') }),
  tool('targets_gauges', 'The six 2027 target gauges this week: actual, target, colour, last week.', { red_only: bool('Only red gauges.') }),
  tool('plan', 'The company plan: goal lines with to-date, target, on-pace figure, status and owner.', { year: int('Plan year. Default this year.', 2100), show: pick(['all', 'behind', 'member'], 'Default all.'), owner: OWNER }),
  tool('email_to_site', 'Email to site rates for yesterday, 7 and 30 days: companies and people emailed who then visited, with opens, clicks, replies and meetings.'),
  tool('email_pulse', 'Email totals for a period: sent, delivered, opens, clicks, replies.', { period: pick(['week', 'month'], 'Default month.') }),
  tool('campaigns', 'The campaign list (Apollo sequences we sent): status, vertical, owner, send dates, companies, people, delivered, human opens, replies, visits after, meetings, verdict, steps.', { name: str('Campaign name words.'), status: pick(['live', 'paused', 'done', 'draft'], 'Default: every sent campaign.'), sort: pick(['replies', 'human_opens', 'visited', 'meetings', 'delivered', 'newest'], 'Default newest.'), limit: LIMIT }),
  tool('account_funnel', 'Companies we approached (email, call, meeting or LinkedIn): the roll-up, and per company first touch, visits after touch, returned, people identified, reply, meeting.', { engine: pick(['outbound', 'partner', 'visitor', 'referral', 'network', 'friends_family'], 'One engine.'), company: str('One company\'s funnel row.'), returned_only: bool('Only companies that came back to the site in two or more weeks.'), limit: LIMIT }),
  tool('sources_funnel', 'The referral and source funnel: totals, by rep and by partner.'),
  tool('attention', 'What needs attention for the caller: each source, its status and counts.'),
  tool('clients', 'Signed clients: status, covered lives, launch date, who referred them, owner.'),
  tool('calls_log', 'The calls log: title, date, company, reviewed or unreviewed, who recorded it, attendees, length. Titles and status only; use call_notes for what was said.', { owner: OWNER, unreviewed_only: bool('Only calls nobody has reviewed.'), since: str('YYYY-MM-DD.'), until: str('YYYY-MM-DD.'), company: str('Calls about this company.'), text: str('Words in the title.'), limit: LIMIT }),
  tool('call_notes', 'What was said on calls: the stored notes with the decisions, what they owe us and ideas extracted from each. Use for "what did we agree", "review the X call", "ideas from calls". Matches a company, a person or any word in the title or text.', { term: str('A company, a person\'s name, or a word to match.'), since: str('YYYY-MM-DD.'), until: str('YYYY-MM-DD.'), part: pick(['all', 'decisions', 'waiting_on', 'ideas'], 'Default all.'), limit: int('How many notes, at most 10. Default 3.', 10) }),
  tool('company_context', 'What we say about ourselves: accepted proof points, voice rules, angles, objections and answers, what we never say.', { kind: pick(['proof_point', 'objection', 'voice', 'never', 'angle', 'about'], 'One kind.'), segment: str('Audience words, e.g. "brokers".'), topic: str('A word the row must hold, e.g. "cost".') }),
  tool('search_records', 'Text search by name or words across partners, employers, targets, clients, people, to-dos, call notes, insights, intel, accounts and Outlook subjects. Use when no other tool fits or a name is uncertain.', { q: str('The words to find.'), entity: pick(['partners', 'employers', 'targets', 'clients', 'people', 'todos', 'call_notes', 'insights', 'intel', 'accounts', 'emails'], 'One table. Default all.') }, ['q']),
  tool('visitors_not_emailed', 'Companies on the site in a window that we have NEVER emailed, called, met or messaged, hottest first, with their page views and record. Joined on the server from the visitor rows and the one touch reader.', { window_days: WINDOW, band: BAND, limit: LIMIT }),
  tool('pins_gone_quiet', 'A member\'s pinned companies ordered by how long since our last touch, never touched first, each with days quiet, last touch kind, pin days left and next step.', { owner: OWNER, quiet_days: int('Only pins with no touch in this many days. Default 7.', 365), limit: LIMIT }),
  tool('partners_by_category_untouched', 'Partners in a category (e.g. benefits brokers, PEOs, perk marketplaces) that we have not touched, never touched first. No city or location is on file for any company.', { category: str('Category words.'), not_touched_since: NOT_TOUCHED, limit: LIMIT }, ['category']),
  tool('campaign_results', 'Campaigns ranked by result: replies, human opens and the verdict per campaign. Answers "best performing email / angle" by campaign; says when no angle is on file.', { by: pick(['replies', 'human_opens', 'visited', 'meetings'], 'Default replies.'), limit: LIMIT }),
];

if (process.argv.includes('--tokens')) {
  const { MODELS } = await imp('src/config/models.js');
  const count = async (model, tools) => {
    const r = await fetch('https://api.anthropic.com/v1/messages/count_tokens', { method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'x' }], ...(tools ? { tools, tool_choice: { type: 'any' } } : {}) }) });
    const d = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${d.error?.message}`);
    return d.input_tokens;
  };
  const out = { tools: TOOLS.length, chars: JSON.stringify(TOOLS).length, description_chars: TOOLS.reduce((n, t) => n + t.description.length, 0), models: {} };
  for (const [tier, model] of [['FAST', MODELS.FAST], ['STANDARD', MODELS.STANDARD]]) {
    const bare = await count(model, null), withTools = await count(model, TOOLS);
    out.models[tier] = { model, bare, with_tools: withTools, tools_cost: withTools - bare };
    log(`${tier} ${model}: ${withTools} with the ${TOOLS.length} tools · ${bare} without · tools = ${withTools - bare}`);
  }
  out.per_tool_chars = TOOLS.map(t => [t.name, JSON.stringify(t).length]);
  save('tokens.json', out);
  fs.writeFileSync(path.join(ROOT, 'audits', 'scout-v4-stage0-tools.json'), JSON.stringify(TOOLS, null, 1));
  log(`count_tokens calls: 4 · tool list ${out.chars} chars`); process.exit(0);
}

if (process.argv.includes('--reconcile')) {
  const { createClient } = require('@supabase/supabase-js');
  const tempGuard = require(ROOT + '/scripts/verify/lib/tempGuard.cjs');
  const cleanup = tempGuard(async () => {}, { capMs: 5 * 60e3 });
  const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { data: all } = await svc.from('businesses').select('id, name, features').order('created_at');
  const W = all.find(b => b.features?.goals_sales);
  if (!W || !/homelover/i.test(W.name)) { console.log('ABORT: the sales workspace is not HomeLover'); process.exit(1); }
  const B = W.id;
  const WATCHED = ['sales_goals', 'sales_targets', 'sales_opportunities', 'sales_flow_events', 'sales_partner_events', 'sales_call_notes'];
  const counts = async () => Object.fromEntries(await Promise.all(WATCHED.map(async t => [t, (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count])));
  const { getScoutSupabase } = await imp('api/scout/registry.js');
  const { authForUser } = await imp('api/lib/requireAuth.js');
  const { laDateString } = await imp('api/sales/laDate.js');
  const { addDays, laMonday } = await imp('api/sales/goalsShared.js');
  const { normName } = await imp('api/sales/normName.js');
  const { loadTouchRows, touchIndex, summarize, OUTREACH_KINDS } = await imp('api/sales/touches.js');
  const I = await imp('api/sales/scoutIntents.js');
  const R = I.salesReads, sb = await getScoutSupabase();
  const { data: owners } = await svc.from('profiles').select('id, email').eq('is_platform_owner', true);
  const { auth } = await authForUser(svc, { id: owners[0].id, email: owners[0].email });
  const now = Date.now(), today = laDateString(new Date(now)), day = v => (v ? String(v).slice(0, 10) : null);
  const before = await counts();
  // The 16 the audit named when it spoke of touches (#3 #5 #8 #10 #11 #15), then 6 more it named elsewhere.
  const NAMED = ['Cloudflare', 'Flowserve', "Macy's", 'Brown & Brown', 'BenefitHub', 'PerkSpot', 'Bass Pro', 'Snap-on', 'Hilton', 'Toshiba', 'Goldman Sachs', 'UFP Industries', 'Upside', 'GreyOrange', 'Chicago Tribune', 'CaptivateIQ'];
  const EXTRA = ['Justworks', 'Corestream', 'MetLife', 'Gallagher', 'The Peninsula Hotels', 'ADP TotalSource'];
  const time = async (name, f) => { const t = Date.now(); const v = await f(); log(`${name}: ${Date.now() - t} ms · ${JSON.stringify(v ?? null).length} chars`); return v; };
  const scoresBody = (await time('listScores', () => R.listScores(sb, B, {}, { now }))).body;
  const scores = scoresBody.rows;
  const touchRows = await time('loadTouchRows (workspace)', () => loadTouchRows(sb, B));
  const index = touchIndex(touchRows);
  const af = (await time('loadAccountFunnel', () => R.loadAccountFunnel(sb, B, { cohort: 'all', now }))).body.companies;
  const members = (await svc.from('business_members').select('user_id, name, profile:profiles!business_members_user_id_fkey(display_name)').eq('business_id', B).not('user_id', 'is', null)).data.map(m => ({ userId: m.user_id, firstName: ((m.profile?.display_name || m.name || '').trim().split(/\s+/)[0]) || 'Member' }));
  const metrics = await R.loadVisitorMetrics(sb, B);
  const first = laMonday(today), last = addDays(today, -1) < first ? first : addDays(today, -1); const days = []; for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const vis = (await time('loadVisitorData this week', () => R.loadVisitorData(sb, B, { window: { date: today, days, first, last }, members, metrics }))).filter(c => !c.not_counted);
  const outreach = k => OUTREACH_KINDS.reduce((n, x) => n + (k[x] || 0), 0);
  const line = name => {
    const key = normName(name);
    const recs = scores.filter(x => normName(x.name) === key); const hits = recs.length ? recs : scores.filter(x => normName(x.name).includes(key));
    const s = hits[0] || null;
    const t = summarize(s ? index.get(`${s.type}:${s.id}`) || null : null);
    const n = summarize(index.get(`name:${normName(s?.name || name)}`) || null);
    const f = af.find(c => normName(c.name) === normName(s?.name || name)) || af.find(c => normName(c.name).includes(key)) || null;
    const v = vis.find(c => (s && c.type === s.type && String(c.id) === String(s.id)) || normName(c.company) === normName(s?.name || name)) || null;
    return { asked: name, record: s ? `${s.name} (${s.type})` : null, same_name_records: hits.length,
      touches_js: { count: t.count, outreach: outreach(t.kinds), last: day(t.last?.at), last_kind: t.last?.kind || null, kinds: Object.fromEntries(Object.entries(t.kinds).filter(([, c]) => c)) },
      touches_js_by_name: { count: n.count, last: day(n.last?.at) },
      list_scores: s ? { touches: s.touches, last: day(s.last_touch_at), channel: s.last_touch_channel || null } : null,
      account_funnel: f ? { key: f.key, type: f.type, first_touch: f.first_touch, kind: f.first_touch_kind, last_touch: f.last_touch, touches: f.touches, touch_by_id: f.touch_by_id } : null,
      visitor_row: v ? { has_last_touch_key: 'last_touch' in v, last_touch: v.last_touch ?? null, touches_cell: v.touches || null } : 'not on the site this week' };
  };
  const rows = [...NAMED.map(n => ({ set: 16, ...line(n) })), ...EXTRA.map(n => ({ set: 'extra', ...line(n) }))];
  const after = await counts();
  save('reconcile.json', { today, scores_computed_at: scoresBody.computed_at, scores_stale: scoresBody.stale, visitor_week: { first, last, rows: vis.length, with_last_touch_key: vis.filter(c => 'last_touch' in c).length, with_last_touch: vis.filter(c => c.last_touch).length, with_touches_cell: vis.filter(c => c.touches).length, cell_count_over_0: vis.filter(c => c.touches?.count > 0).length },
    index_keys: { records: [...index.keys()].filter(k => !k.startsWith('name:')).length, names: [...index.keys()].filter(k => k.startsWith('name:')).length }, rows, watched: { before, after, moved: JSON.stringify(before) !== JSON.stringify(after) } });
  for (const r of rows) console.log([r.set, r.asked, r.record || 'NO RECORD', `x${r.same_name_records}`, `T ${r.touches_js.count}/${r.touches_js.outreach} ${r.touches_js.last || '-'} ${r.touches_js.last_kind || ''}`, `name ${r.touches_js_by_name.count}`, r.list_scores ? `S ${r.list_scores.touches} ${r.list_scores.last || '-'} ${r.list_scores.channel || ''}` : 'S -', r.account_funnel ? `F ${r.account_funnel.first_touch} ${r.account_funnel.kind} n${r.account_funnel.touches} last ${r.account_funnel.last_touch} ${r.account_funnel.key} byId ${r.account_funnel.touch_by_id}` : 'F -', typeof r.visitor_row === 'string' ? 'V off-site' : `V key ${r.visitor_row.has_last_touch_key} cell ${r.visitor_row.touches_cell ? r.visitor_row.touches_cell.count : 'none'}`].join(' | '));
  log(`scores computed_at ${scoresBody.computed_at} stale ${scoresBody.stale} · visitor rows ${vis.length}: last_touch key on ${vis.filter(c => 'last_touch' in c).length}, touches cell on ${vis.filter(c => c.touches).length} (${vis.filter(c => c.touches?.count > 0).length} over 0)`);
  log(`watched tables ${JSON.stringify(before) === JSON.stringify(after) ? 'unchanged' : `MOVED ${JSON.stringify(before)} -> ${JSON.stringify(after)}`}`);
  await cleanup(); process.exit(0);
}
