import { selectAllPages } from '../../lib/selectAllPages.js';
import { memberColor } from '../../../src/constants/memberColors.js';
import { laClock } from './scheduler.js';
import { touchesFor, TOUCH_KIND_WORD, TOUCHES_LEGEND } from '../touches.js';
import { mergeWeights } from '../intentScoreRun.js';
import { seenBeforeKeys, isNewCompany } from '../visitRules.js';
import { DEFAULT_WEIGHTS } from '../intentScore.js';
import { esc, recordUrl, visitorUrl, MAP_URL, VISITORS_URL, ORIGIN, DARK, BAND_HUE, SANS, MONO, dlink, tagPill, outlinePill, memberDot, tileGrid, dataTable, darkShell } from './format.js';
import { STEPS, STEP_WORD } from '../funnelMath.js';
import { scorecardRow } from './scorecardBlock.js';
import { itemTrack, TRACK_WORD } from '../../../src/utils/visitorTracks.js';
import { tierNewsBlock } from './tierNews.js';
import { GLOSSARY, DEFAULTS as METRIC_DEFAULTS, ALWAYS_ON_TAG, PAGE_VIEWS_WEEK_TILE, figuresLine, notCountedLine } from '../../../src/utils/visitorMetrics.js';

// homelover-team-emails-v1 T4 (REV2) - the weekday visitor email. Pure builder over rows the loader reads; no person
// names, emails or phones ever reach it (people = a count + job titles).
// FIX visitor-email-top10-v1 V1 - list A gated to real intent (highIntent: the stored tier A or B), never padded; list B = the top TOP_N of the whole ranked book (loadRankedBook: the Map's order with
// live / closed / duplicates / Deprioritized out) with ▲ ▼ against the last sales_company_score_days snapshot.
// FIX visitor-email-period-v1 - P1 the window is the previous CALENDAR day in LA; Monday's covers Fri + Sat + Sun, each
// row tagged with the day(s) its pull window covered - never a silent merge. A row belongs to the window when the pull
// that produced it asked Apollo for a window starting inside it (seen_from) and ending by the send day (seen_to), so a
// visit is never reported twice. is_new = no earlier pull window ever listed the company.
// FIX daily-visitor-email-accuracy-v1 - every page-view / identified-people figure comes from visitorMetrics (the row
// line, the always-on tag, the footnote); the lists and the header count hold VISITING COMPANIES only (a company the
// stored gate calls partner track or outside the US, or one on the exclusions list, is named in the footer count).
// FIX visitor-email-v2 - three lists: A0 "New yesterday" (is_new, ranked by intent: score desc, then visitors), A "Worth
// a look yesterday" (qualifies, the same rank) and B "Top 10 right now - whole book"; NEW / RETURNING as filled tags on
// every A0 / A row; the stat tiles 2 x 2; the intent line with outlined band pills; "How to read this" with the band
// thresholds read from the scores route's weights (never constants here - they ride on the ranked book); the dark
// table-based HTML with % column widths so a 390 phone keeps all four columns.
export const TOP_N = 10;
const DAY_MS = 864e5;
// qualification-score-v2 Stage 3: "worth a look" is the stored tier, A or B - the one definition G2 and the funnel
// call high intent. The email's own rule (a band, a person, 2+ weeks or 2+ pages) is retired.
export const highIntent = c => c.tier === 'A' || c.tier === 'B';
export const HIGH_INTENT_WORDS = 'tier A (sales-ready) or B (employee-led interest)';
export const BANDS = ['P1', 'P2', 'P3', 'P4'];
export const BAND_WORD = { P1: 'Hot', P2: 'Warm', P3: 'Cool', P4: 'Cold' };
export const SETTINGS_URL = `${ORIGIN}/?tab=settings&view=team-emails`;
// visitor-trend-v1 T3: the Web visitors report with the 30-day chart (PipelineView opens it on ?visitors=1).
export const TREND_URL = `${VISITORS_URL}&visitors=1`;
export const STRIP_WINDOWS = 7;
export const FOOTER_WORDS = 'Sent by Prospector to the HomeLover team · manage recipients · Sales › Settings › Team emails';
const TYPE = { employer: 'employer', target: 'target', partner: 'partner' };
const KIND_LABEL = { employer: 'Employer', target: 'Target', partner: 'Partner' };
const sentence = s => { const t = String(s || '').replace(/_/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const dayLabel = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).replace(',', '');
const wdOf = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const mdOf = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDay = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' });
const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dowOf = d => new Date(`${d}T12:00:00Z`).getUTCDay();
// FIX touch-truth T2: a row's Touches cell from the one reader - the count of OUR touches, the last one's day, kind word
// and who (a first name). Never a to-do's text (it can name a person) and never their opens or visits.
const touchCellOf = (t, nameOf) => ({ count: t.count, at: t.last?.at || null, what: t.last ? TOUCH_KIND_WORD[t.last.kind] : null, by: (t.last?.by && nameOf.get(t.last.by)) || null });

// The UTC instant of <LA date> <HH:MM> (PDT or PST, whichever that day is on).
export function laInstant(date, hm) {
  const [y, m, d] = date.split('-').map(Number), [h, min] = hm.split(':').map(Number);
  for (const off of [7, 8]) {
    const t = Date.UTC(y, m - 1, d, h + off, min);
    const c = laClock(t);
    if (c.date === date && c.hm === hm) return t;
  }
  throw new Error(`no LA instant for ${date} ${hm}`);
}

// P1: the calendar day(s) an email sent on <LA date> covers - yesterday; after a weekend, Friday through Sunday. Pure
// calendar dates, so a DST change never moves the window.
export function dayWindowFor(date, { weekendOn = false } = {}) {
  const days = [addDay(date, -1)];
  while (!weekendOn && [0, 6].includes(dowOf(days[0]))) days.unshift(addDay(days[0], -1));
  return { date, days, first: days[0], last: days[days.length - 1] };
}
export const windowDays = w => (w.days.length > 1 ? `${dayLabel(w.first)} – ${dayLabel(w.last)}` : dayLabel(w.first));
// A row's day tag inside a multi-day window: the days of its pull window that fall in the email's days ("Fri–Sun", "Sat").
export function dayTag(row, w) {
  if (w.days.length < 2) return null;
  const from = row.seen_from > w.first ? row.seen_from : w.first, to = row.seen_to < w.last ? row.seen_to : w.last;
  return from === to ? wdOf(from) : `${wdOf(from)}–${wdOf(to)}`;
}

// List B: the whole ranked book, the Map's order, top `top` rows with their trend since the last daily snapshot, and
// the band thresholds the Map scores with (V3: the email reads them from here, never from constants of its own).
export async function loadRankedBook(supabase, businessId, { now = Date.now(), members, top = TOP_N }) {
  const today = laClock(now).date;
  const [stored, settings] = await Promise.all([
    selectAllPages(() => supabase.from('sales_company_scores').select('company_type, company_id, score, band, closed, flagged_out, duplicate_of, components, qual_always_on').eq('business_id', businessId).order('score', { ascending: false }).order('company_id')),
    supabase.from('sales_settings').select('score_weights').eq('business_id', businessId).maybeSingle().then(r => r.data),
  ]);
  const ranked = stored.filter(s => !s.flagged_out && !s.duplicate_of && !s.closed && s.components?.meta?.fit?.level !== 'deprioritized');
  const picked = ranked.slice(0, top);
  const prevDay = must(await supabase.from('sales_company_score_days').select('day').eq('business_id', businessId).lt('day', today).order('day', { ascending: false }).limit(1))[0]?.day || null;
  const prev = new Map();
  if (prevDay && picked.length) for (const r of must(await supabase.from('sales_company_score_days').select('company_type, company_id, score').eq('business_id', businessId).eq('day', prevDay).in('company_id', picked.map(p => p.company_id)))) prev.set(`${r.company_type}:${r.company_id}`, r.score);
  const nameOf = new Map(members.map(m => [m.userId, m.firstName]));
  const colorOf = new Map(members.map((m, i) => [m.userId, memberColor(i)]));
  const touches = picked.length ? await touchesFor(supabase, businessId, picked.map(s => ({ type: s.company_type, id: s.company_id }))) : [];
  const rows = picked.map((s, i) => {
    const meta = s.components?.meta || {};
    const p = prev.get(`${s.company_type}:${s.company_id}`);
    return {
      rank: i + 1, company: meta.name || 'Unnamed company', type: s.company_type, id: s.company_id, score: s.score, band: s.band, stage: meta.stage || null, always_on: !!s.qual_always_on,
      owner: meta.owner_user_id ? nameOf.get(meta.owner_user_id) || meta.owner || 'Unassigned' : meta.owner || 'Unassigned', owner_color: meta.owner_user_id ? colorOf.get(meta.owner_user_id) || null : null,
      trend: p == null ? 'new' : s.score > p ? 'up' : s.score < p ? 'down' : 'flat', prev_score: p ?? null,
      touches: touchCellOf(touches[i], nameOf),
    };
  });
  return { rows, total: ranked.length, prev_day: prevDay, thresholds: mergeWeights(settings?.score_weights).thresholds };
}

// P2: every company Prospector has identified, from the first pull on (the start date read from the data).
export async function loadCumulative(supabase, businessId) {
  const rows = await selectAllPages(() => supabase.from('web_visits').select('id, company_key, pulled_on').eq('business_id', businessId).order('id'));
  return { companies: new Set(rows.map(r => r.company_key)).size, since: rows.map(r => r.pulled_on).filter(Boolean).sort()[0] || null };
}

// The companies seen in the window w (dayWindowFor): the pull rows whose Apollo window started inside the days and ended
// by the send day, the latest row per company. is_new = the one rule in visitRules.js (seenBeforeKeys / isNewCompany,
// visitor-trend-v1 R5): no pull window before the first day ever listed the company - the query below is the DB prefilter.
// metrics = loadVisitorMetrics's result: each company's figures and whether it counts as a visiting company - the one
// test (metrics.visiting) over this window's own pulls, so the header count is the gauge's count for these days.
export const NO_VIEWS_ADDED = 'no page views added';
export async function loadVisitorData(supabase, businessId, { window: w, members, metrics }) {
  const rows = await selectAllPages(() => supabase.from('web_visits').select('id, company_key, company_name, domain, top_paths, intent_score, priority, matched_type, matched_id, pulled_on, seen_from, seen_to').eq('business_id', businessId).gte('seen_from', w.first).lte('seen_to', w.date).order('id'));
  const latest = new Map();
  for (const r of rows) { const cur = latest.get(r.company_key); if (!cur || r.pulled_on > cur.pulled_on || (r.pulled_on === cur.pulled_on && r.seen_to > cur.seen_to)) latest.set(r.company_key, r); }
  const visits = [...latest.values()];
  const pulledIn = new Map();
  for (const r of rows) pulledIn.set(r.company_key, (pulledIn.get(r.company_key) || new Set()).add(r.pulled_on));
  const keys = visits.map(v => v.company_key);
  const seenBefore = seenBeforeKeys(keys.length ? await selectAllPages(() => supabase.from('web_visits').select('id, company_key, seen_from, seen_to').eq('business_id', businessId).in('company_key', keys).lt('seen_from', w.first).order('id')) : [], w.first);
  const ids = t => [...new Set(visits.filter(v => v.matched_type === t && v.matched_id).map(v => v.matched_id))];
  const buyerTitles = ((await supabase.from('sales_settings').select('buyer_titles').eq('business_id', businessId).maybeSingle()).data?.buyer_titles || []).map(b => String(b).toLowerCase());
  const isBuyer = t => { const x = String(t || '').toLowerCase(); return !!x && buyerTitles.some(b => x.includes(b) || b.includes(x)); };
  const [opps, targets, partners, scores, people] = await Promise.all([
    ids('employer').length ? must(await supabase.from('sales_opportunities').select('id, organization, stage, owner_user_id, client_status').eq('business_id', businessId).in('id', ids('employer'))) : [],
    ids('target').length ? must(await supabase.from('sales_targets').select('id, name, status, owner_user_id').eq('business_id', businessId).in('id', ids('target'))) : [],
    ids('partner').length ? must(await supabase.from('sales_goals').select('id, name, pipeline_status, owner_user_id').eq('business_id', businessId).in('id', ids('partner'))) : [],
    must(await supabase.from('sales_company_scores').select('company_type, company_id, score, band').eq('business_id', businessId).in('company_id', [...ids('employer'), ...ids('target'), ...ids('partner')])),
    visits.length ? selectAllPages(() => supabase.from('sales_people').select('id, visit_id, title').eq('business_id', businessId).in('visit_id', visits.map(v => v.id)).is('archived_at', null).order('id')) : [],
  ]);
  const rec = new Map([
    ...opps.map(o => [o.id, { stage: o.client_status ? 'client' : o.stage, owner: o.owner_user_id }]),
    ...targets.map(t => [t.id, { stage: t.status, owner: t.owner_user_id }]),
    ...partners.map(p => [p.id, { stage: p.pipeline_status, owner: p.owner_user_id }]),
  ]);
  const score = new Map(scores.map(s => [`${s.company_type}:${s.company_id}`, s]));
  const nameOf = new Map(members.map(m => [m.userId, m.firstName]));
  const colorOf = new Map(members.map((m, i) => [m.userId, memberColor(i)]));
  const out = visits.map(v => {
    const type = TYPE[v.matched_type] || null;
    const s = type ? score.get(`${type}:${v.matched_id}`) : null;
    const r = type ? rec.get(v.matched_id) : null;
    const ppl = people.filter(p => p.visit_id === v.id);
    const titles = [...new Set([...ppl.filter(p => isBuyer(p.title)), ...ppl].map(p => p.title).filter(Boolean))].slice(0, 3);
    const paths = Array.isArray(v.top_paths) ? v.top_paths.map(p => String(p?.path || p)).filter(Boolean) : [];
    return {
      company: v.company_name, company_key: v.company_key, type, id: v.matched_id || null, visit_id: v.id,
      tier: metrics.qual.get(v.company_key)?.tier || null, track: itemTrack(metrics.qual.get(v.company_key)),
      score: s ? s.score : v.intent_score != null ? Math.round(Number(v.intent_score)) : null, band: s ? s.band : v.priority,
      figures: metrics.figuresOf(v.company_key, { asOf: w.date }), not_counted: metrics.notCounted(v.company_key) || (metrics.visiting(v.company_key, d => pulledIn.get(v.company_key).has(d)) ? null : NO_VIEWS_ADDED), buyers: ppl.filter(p => isBuyer(p.title)).length, titles,
      pages: paths.length, paths: paths.slice(0, 2), top_page: paths[0] || null,
      stage: r?.stage || null, owner: r?.owner ? nameOf.get(r.owner) || 'Unassigned' : 'Unassigned', owner_color: r?.owner ? colorOf.get(r.owner) || null : null,
      is_new: isNewCompany(v.company_key, seenBefore), days: dayTag(v, w),
    };
  });
  // Touches for the rows the two lists can show (A0 = the new, A = tier A or B): a record by its id, a company with no
  // record by its name (the Apollo emails the funnel's join ties to that name) - one read set for all of them.
  const counted = out.filter(c => !c.not_counted);
  const shown = [...new Set([...rankVisitors(counted.filter(c => c.is_new)).slice(0, TOP_N), ...rankVisitors(counted.filter(highIntent)).slice(0, TOP_N)])];
  const touches = shown.length ? await touchesFor(supabase, businessId, shown.map(c => (c.type ? { type: c.type, id: c.id } : { name: c.company }))) : [];
  shown.forEach((c, i) => { c.touches = touchCellOf(touches[i], nameOf); });
  return out;
}

// V1: both visitor lists rank by intent - score desc, then page views this week, then pages, then the name.
export const rankVisitors = companies => [...companies].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.figures.this_week - a.figures.this_week || (b.pages || 0) - (a.pages || 0) || a.company.localeCompare(b.company));
const home = p => (p === '/' ? '/ (home)' : p);
// Line 2: "Page views: 9 this week · 138 since Oct 16 · active 8 of 8 weeks · identified people: 0 · pages: / (home), /about +3".
export const detailOf = (c, settings = METRIC_DEFAULTS) => [
  figuresLine(c.figures, settings),
  (c.paths || []).length ? `pages: ${c.paths.map(home).join(', ')}${c.pages > c.paths.length ? ` +${c.pages - c.paths.length}` : ''}` : null,
  c.figures.identified > 0 && (c.titles || []).length ? `titles: ${c.titles.slice(0, 2).join(', ')}` : null,
].filter(Boolean).join(' · ');
export const thresholdWords = t => `Hot ≥ ${t.P1} · Warm ${t.P2}–${t.P1 - 1} · Cool ${t.P3}–${t.P2 - 1} · Cold < ${t.P3}`;

// T3: the last STRIP_WINDOWS pull windows of the trend route as one table row of cells - "Thu 5 · 25 (9 new)" over a bar
// drawn with cell backgrounds (NEW in the P1 hue, RETURNING in P3, the rest empty), every width a %, so a 390 phone keeps
// all seven. The route's numbers, never a second count. Pure; -> { html, text } or null when there is no window.
const stripWord = w => `${wdOf(w.days[0])}${w.days.length > 1 ? `–${wdOf(w.days[w.days.length - 1])}` : ''} ${Number(w.days[0].slice(8, 10))}${w.days.length > 1 ? `–${Number(w.days[w.days.length - 1].slice(8, 10))}` : ''}`;
export const STRIP_CAPTION = 'Companies identified per day · new / returning ·';
export function trendStrip(trend) {
  const wins = (trend?.windows || []).slice(-STRIP_WINDOWS);
  if (!wins.length) return null;
  const max = Math.max(1, ...wins.map(w => w.companies));
  const pct = v => (v ? Math.max(1, Math.round((v / max) * 100)) : 0);
  const cellW = Math.floor(100 / wins.length);
  const bar = w => { const a = pct(w.new), b = Math.min(100 - a, pct(w.returning)); return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;table-layout:fixed;margin-top:4px"><tr>${a ? `<td width="${a}%" style="height:8px;background:${BAND_HUE.P1};font-size:0;line-height:0">&nbsp;</td>` : ''}${b ? `<td width="${b}%" style="height:8px;background:${BAND_HUE.P3};font-size:0;line-height:0">&nbsp;</td>` : ''}${100 - a - b > 0 ? `<td width="${100 - a - b}%" style="height:8px;background:${DARK.surface};font-size:0;line-height:0">&nbsp;</td>` : ''}</tr></table>`; };
  const cell = w => `<td width="${cellW}%" valign="bottom" style="padding:0 3px;vertical-align:bottom"><div style="font:600 11px ${SANS};color:${DARK.text};white-space:nowrap">${esc(stripWord(w))}</div><div style="font:11px ${SANS};color:${DARK.muted};white-space:nowrap">${w.companies} <span style="color:${BAND_HUE.P1}">(${w.new} new)</span></div>${bar(w)}</td>`;
  const html = `<div style="font:600 10.5px ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${DARK.faint};margin-top:14px">Companies identified · last ${wins.length} pull windows</div>
<div style="font:11.5px ${SANS};color:${DARK.muted};margin-top:3px">${esc(STRIP_CAPTION)} ${dlink(TREND_URL, '30-day graph →', true)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;table-layout:fixed;margin-top:6px"><tr>${wins.map(cell).join('')}</tr></table>
<div style="font:11.5px ${SANS};color:${DARK.faint};margin-top:6px">A Monday pull covers Fri–Sun as one window · ${tagPill('NEW', BAND_HUE.P1).replace('margin-left:6px', 'margin-left:0')} first time on the site</div>`;
  const text = [`COMPANIES IDENTIFIED · LAST ${wins.length} PULL WINDOWS`, ...wins.map(w => `${w.label} · ${plural(w.companies, 'company', 'companies')} (${w.new} new) · ${Number(w.visits_7d || 0).toLocaleString('en-US')} ${PAGE_VIEWS_WEEK_TILE}`), `${STRIP_CAPTION} 30-day graph → ${TREND_URL}`].join('\n');
  return { html, text, windows: wins.length };
}

// -> { subject, html, text, rows, new_rows, qualified, visited, not_counted, more, overall, new, returning, cumulative }. date = the LA
// date it is sent on; window = dayWindowFor(date); overall = loadRankedBook's result (list B + the thresholds);
// cumulative = loadCumulative's; pullNote = the "Visitor pull failed …" line.
// email-funnel-v1 F4 (rulings R2 / R3 / R5) - the three small tables at the top of the email, from the funnel route's
// body (funnelMath, the one function): 1 the steps for the send window · last 7 d · last 30 d with their share of
// delivered (cohort: "of emails sent that day/week, so far"); 2 the two rates with their fractions and the 30-day arrow
// (absent until 60 days exist); 3 this week vs last week. Nothing here when the delivered rows do not reach the funnel's
// first day (R5: `ready`). Table-based, % widths, no SVG; the text part = the same three tables aligned.
export const FUNNEL_WINDOWS = ['7d', '30d', 'this_week', 'last_week'];
const pctOf = x => (x == null ? '—' : `${(100 * x).toFixed(1)} %`);
export function funnelTables(funnel, { when = 'yesterday' } = {}) {
  if (!funnel?.ready || !funnel.windows) return null;
  const W = funnel.windows, first = W.window || W.yesterday, w7 = W['7d'], w30 = W['30d'], tw = W.this_week, lw = W.last_week;
  if (!first || !w7 || !w30) return null;
  const firstLabel = when === 'yesterday' ? 'Yesterday' : 'Fri–Sun';
  const muted = s => `<span style="color:${DARK.faint}">${esc(s)}</span>`;
  const bold = s => `<b style="color:${DARK.text}">${esc(s)}</b>`;
  const heads = ['', firstLabel, 'Last 7 d', 'Last 30 d'], widths = [37, 21, 21, 21];
  const stepCell = (w, s) => (s === 'delivered' ? bold(w[s].toLocaleString('en-US')) : `<span style="white-space:nowrap">${esc(String(w[s]))} ${muted(`· ${pctOf(w.delivered ? w[s] / w.delivered : null)}`)}</span>`);
  const stepRows = STEPS.map(s => [esc(STEP_WORD[s]), ...[first, w7, w30].map(w => stepCell(w, s))]);
  const arrowOf = t => (t ? ` <span style="color:${t.arrow === '▲' ? DARK.good : t.arrow === '▼' ? DARK.bad : DARK.faint}">${t.arrow}</span>` : '');
  const rateCell = (r, unit, arrow = null) => `<span style="white-space:nowrap">${bold(pctOf(r.rate))}${arrowOf(arrow)}</span> ${muted(`· ${r.n} of ${r.d} ${unit}`)}`;
  const rateRows = [
    ['Company rate', ...[first, w7, w30].map((w, i) => rateCell(w.company_rate, 'companies', i === 2 ? funnel.trend_30d : null))],
    ['Person rate', ...[first, w7, w30].map(w => rateCell(w.person_rate, 'people'))],
  ];
  const delta = (a, b) => (a === b ? '—' : a > b ? `+${a - b}` : `−${b - a}`);
  const WEEK_STEPS = ['delivered', 'companies_visited', 'replies', 'meetings'];
  const weekRows = tw && lw ? WEEK_STEPS.map(s => [esc(STEP_WORD[s]), bold(String(tw[s])), esc(String(lw[s])), muted(delta(tw[s], lw[s]))]) : null;
  const h = (t, sub) => `<div style="font:600 11px ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${DARK.faint};margin-top:14px">${esc(t)}</div>${sub ? `<div style="font:11.5px ${SANS};color:${DARK.faint};margin-top:2px;line-height:1.45">${esc(sub)}</div>` : ''}`;
  const html = [
    `${h('Email funnel', `Counts with their share of delivered · opens, clicks, replies and meetings are ${funnel.wording.cohort}.`)}${dataTable(heads, widths, stepRows)}`,
    `${h('Email → site', `${funnel.wording.company} ${funnel.wording.person}`)}${dataTable(heads, widths, rateRows)}`,
    weekRows ? `${h('This week vs last week', `Mon ${mdOf(tw.from)} → today against Mon ${mdOf(lw.from)} → Sun ${mdOf(lw.to)}.`)}${dataTable(['', 'This week', 'Last week', 'Change'], widths, weekRows)}` : '',
    `<div style="font:11.5px ${SANS};color:${DARK.faint};margin-top:8px">${esc(funnel.wording.since)}</div>`,
  ].filter(Boolean).join('\n');
  const pad = (s, n) => String(s).padEnd(n);
  const line = (label, cells) => `${pad(label, 20)}${cells.map(c => pad(c, 22)).join('')}`.trimEnd();
  const text = [
    `EMAIL FUNNEL · ${firstLabel.toUpperCase()} · LAST 7 D · LAST 30 D (opens, clicks, replies, meetings ${funnel.wording.cohort})`,
    ...STEPS.map(s => line(STEP_WORD[s], [first, w7, w30].map(w => (s === 'delivered' ? String(w[s]) : `${w[s]} · ${pctOf(w.delivered ? w[s] / w.delivered : null)}`)))),
    '', 'EMAIL → SITE',
    line('Company rate', [first, w7, w30].map((w, i) => `${pctOf(w.company_rate.rate)}${i === 2 && funnel.trend_30d ? ` ${funnel.trend_30d.arrow}` : ''} (${w.company_rate.n} of ${w.company_rate.d})`)),
    line('Person rate', [first, w7, w30].map(w => `${pctOf(w.person_rate.rate)} (${w.person_rate.n} of ${w.person_rate.d})`)),
    ...(weekRows ? ['', 'THIS WEEK VS LAST WEEK · this · last · change', ...WEEK_STEPS.map(s => line(STEP_WORD[s], [String(tw[s]), String(lw[s]), delta(tw[s], lw[s])]))] : []),
    funnel.wording.since,
  ].join('\n');
  return { html, text, tables: weekRows ? 3 : 2 };
}

// metrics = { footnote, settings } from loadVisitorMetrics (the footnote text is built there, once).
export function buildVisitorEmail(companies, { date, window: w = dayWindowFor(date), pullNote = null, overall = null, cumulative = null, trend = null, businessId = null, funnel = null, funnelTablesOn = false, thresholds = overall?.thresholds || DEFAULT_WEIGHTS.thresholds, metrics, scorecard = null, tierNews = null }) {
  const strip = trendStrip(trend), targets = scorecardRow(scorecard);
  const notCounted = notCountedLine(companies.map(c => c.not_counted));
  const sorted = rankVisitors(companies.filter(c => !c.not_counted));
  const n = sorted.length, multi = w.days.length > 1, days = windowDays(w);
  const when = multi ? 'Fri–Sun' : 'yesterday', whose = multi ? "Fri–Sun's" : "yesterday's";
  // FIX email-simplify-v1 E2: the tables ship only when the owner's switch is on (HTML and text alike).
  const funnelT = funnelTablesOn ? funnelTables(funnel, { when }) : null;
  const fresh = sorted.filter(c => c.is_new), returning = n - fresh.length;
  const qualified = sorted.filter(highIntent), q = qualified.length;
  const listNew = fresh.slice(0, TOP_N), listQ = qualified.slice(0, TOP_N);
  const book = overall?.rows || [];
  const bands = Object.fromEntries(BANDS.map(b => [b, sorted.filter(c => c.band === b).length]));
  const matched = t => sorted.filter(c => c.type === t).length;
  const notIn = sorted.filter(c => !c.type).length, newIn = fresh.filter(c => c.type).length;
  const sentDay = wdOf(date);

  const eyebrow = `HomeLover · Website visitors · ${when}`;
  const head = `${days} — ${plural(n, 'company', 'companies')} visited, ${fresh.length} for the first time`;
  const subWords = `Companies Apollo matched to page views on homelover.com, ${multi ? 'Friday through Sunday, ' : ''}midnight to midnight PT. Sent ${sentDay} 7:00 AM.`;
  const subject = `Website visitors · ${days} — ${fresh.length} new, ${q} worth a look${book[0] ? `, top: ${book[0].company}` : ''}`;
  const tiles = [[n, 'visited', `companies on the site ${when}`], [fresh.length, 'new', 'never seen before', BAND_HUE.P1], [returning, 'returning', 'seen before, came back', BAND_HUE.P3], [q, 'worth a look', HIGH_INTENT_WORDS]];
  const inProspectorWords = `already in Prospector: ${plural(matched('employer'), 'employer', 'employers')} · ${plural(matched('target'), 'target', 'targets')} · ${plural(matched('partner'), 'partner', 'partners')}`;
  const intentWords = n ? `Intent of ${whose} ${n}: ${BANDS.map(b => `${BAND_WORD[b]} ${bands[b]}`).join(' · ')} · ${inProspectorWords} · ${notIn} not yet` : `No identified visitors ${when} — most traffic stays anonymous.`;
  const newSub = fresh.length ? `${plural(fresh.length, 'company', 'companies')} we had never seen on the site before. ${newIn ? `${newIn} already in Prospector — Add puts the rest on the Map as targets.` : 'None are in Prospector yet — Add puts them on the Map as a target.'}` : `No new companies ${when}.`;
  const newFoot = fresh.length > TOP_N ? `Showing ${TOP_N} of ${fresh.length} · all ${fresh.length} on the Map →` : null;
  const qSub = q ? `${q > TOP_N ? `The ${TOP_N} strongest of the ${q} in tier A or B` : `All ${q} in tier A or B`}, ranked by intent. Worth a look = ${HIGH_INTENT_WORDS}.` : `No company in tier A or B ${when} (${HIGH_INTENT_WORDS}).`;
  const qFoot = n ? [q > TOP_N ? `and ${q - TOP_N} more in tier A or B` : null, n - q > 0 ? `${n - q} in other tiers` : null, `all ${n} on the Map →`].filter(Boolean).join(' · ') : null;
  const bookSub = overall ? `All ${overall.total.toLocaleString('en-US')} ranked companies in the Map's order, not just ${whose} visitors. ▲ ▼ = score change since the last email.` : null;
  const cumulativeWords = cumulative ? `${cumulative.companies.toLocaleString('en-US')} companies identified since ${cumulative.since ? mdOf(cumulative.since) : 'the first pull'}.` : null;
  const glossary = [
    ['NEW / RETURNING', `whether we had seen the company on the site before ${when}.`],
    ...GLOSSARY.filter(g => g.shown !== false).map(g => [g.term, g.means]),
    ['Tier', 'the title decides it: A sales-ready (a buyer seen, or an influencer with 2+ active weeks) · B employee-led interest · C the rest that pass the gate · Review = an Always-on company with no buyer or influencer seen. Worth a look = A or B.'],
    ['Always-on', 'a page view in every week since tracking began and no decision maker identified yet: the next task is to find the buyer.'],
    ['Pages', 'the paths Apollo reported on this pull.'],
    ['Intent', `the Map's score, 0–100: ${thresholdWords(thresholds)}.`],
    ['In Prospector', 'the record type and stage, or "Not in Prospector" with an Add link.'],
  ];
  const anonymous = `Most visitors stay anonymous; Apollo names a company only when it can match the traffic.${cumulativeWords ? ` ${cumulativeWords}` : ''}`;

  const intent = c => (c.band in BAND_WORD ? `${BAND_WORD[c.band]}${c.score != null ? ` ${c.score}` : ''}` : c.score != null ? String(c.score) : '—');
  const alwaysOn = c => !!(c.figures ? c.figures.always_on : c.always_on);
  // Tier C prints its letter alone: the email carries no action word for it.
  const trackWord = c => (!c.track ? null : c.track === 'C' ? 'Tier C' : TRACK_WORD[c.track]);
  const intentText = c => `${intent(c)}${trackWord(c) ? ` · ${trackWord(c)}` : ''}${alwaysOn(c) ? ` · ${ALWAYS_ON_TAG}` : ''}`;
  const tagOf = c => (c.is_new ? 'NEW' : 'RETURNING');
  const inProspector = c => (c.type ? `${KIND_LABEL[c.type]} · ${c.stage ? sentence(c.stage) : 'No stage'} · ${c.owner || 'Unassigned'}` : 'Not in Prospector');
  const touch = c => (c.touches?.count ? `${c.touches.count} · last ${[shortDay(c.touches.at), c.touches.what].filter(Boolean).join(' ')}${c.touches.by ? ` · ${c.touches.by}` : ''}` : 'None yet');
  const trendText = c => (c.trend === 'up' ? `▲ ${c.prev_score}→${c.score}` : c.trend === 'down' ? `▼ ${c.prev_score}→${c.score}` : c.trend === 'new' ? 'new' : '—');
  // A row's link names its workspace (?business=), so it opens there even in a browser that has no workspace open.
  const inWorkspace = u => (businessId ? `${u}&business=${businessId}` : u);
  const url = c => inWorkspace(c.type ? recordUrl(c.type, c.id) : c.company_key ? visitorUrl(c.company_key) : VISITORS_URL);
  const news = tierNewsBlock(tierNews, { url });

  const textRow = (c, i) => [`${i + 1}. ${c.company} [${tagOf(c)}${c.days ? ` · ${c.days}` : ''}] — ${intentText(c)} · ${inProspector(c)}${c.type ? '' : ` · Add → ${url(c)}`} · Touches ${touch(c)}`, `   ${detailOf(c, metrics.settings)}`, `   ${url(c)}`].join('\n');
  const textBook = c => [`${c.rank}. ${c.company} — ${intentText(c)} · ${trendText(c)} · ${inProspector(c)} · Touches ${touch(c)}`, `   ${url(c)}`].join('\n');
  const text = [
    eyebrow.toUpperCase(), head, `${subWords} Open the Map → ${MAP_URL}`, '',
    ...(targets ? [targets.text, ''] : []),
    ...(strip ? [strip.text, ''] : []),
    ...(funnelT ? [funnelT.text, ''] : []),
    `${n} visited · ${fresh.length} new · ${returning} returning · ${q} worth a look`, intentWords, '',
    ...(news ? [news.text, ''] : []),
    `NEW ${when.toUpperCase()}`, newSub, ...listNew.map(textRow), ...(newFoot ? [`${newFoot} ${MAP_URL}`] : []), '',
    `WORTH A LOOK ${when.toUpperCase()}`, qSub, ...listQ.map(textRow), ...(qFoot ? [`${qFoot} ${MAP_URL}`] : []),
    ...(overall ? ['', `TOP ${TOP_N} RIGHT NOW — WHOLE BOOK`, bookSub, ...(book.length ? book.map(textBook) : ['No ranked companies yet'])] : []),
    '', TOUCHES_LEGEND,
    '', 'HOW TO READ THIS', ...glossary.map(([k, v]) => `${k} — ${v}`), anonymous,
    '', metrics.footnote, ...(notCounted ? [notCounted] : []),
    ...(pullNote ? ['', pullNote] : []),
    '', '—', FOOTER_WORDS,
  ].join('\n');

  const h2 = (t, tag = null) => `<div style="font:600 17px ${SANS};color:${DARK.text}">${esc(t)}${tag ? tagPill(tag, tag === 'NEW' ? BAND_HUE.P1 : BAND_HUE.P3) : ''}</div>`;
  const sub = t => `<div style="font:13px ${SANS};color:${DARK.muted};margin-top:3px">${esc(t)}</div>`;
  const foot = t => `<div style="font:12.5px ${SANS};color:${DARK.muted};margin-top:10px">${esc(t.replace(/ · all .*$/, ''))}${/ · all /.test(t) ? ` · ${dlink(MAP_URL, t.slice(t.indexOf('all ')))}` : dlink(MAP_URL, t)}</div>`;
  const section = inner => `<tr><td style="padding:26px 0 0">${inner}</td></tr>`;
  const pillOf = c => `${c.band in BAND_HUE ? outlinePill(intent(c), BAND_HUE[c.band]) : `<span style="color:${DARK.faint}">${esc(intent(c))}</span>`}${trackWord(c) ? `<div style="font-size:11px;color:${DARK.soft};line-height:1.35;margin-top:4px">${esc(trackWord(c))}</div>` : ''}${alwaysOn(c) ? `<div style="font-size:11px;color:${DARK.muted};line-height:1.35;margin-top:4px">${esc(ALWAYS_ON_TAG)}</div>` : ''}`;
  const whoCell = c => (c.type ? `${esc(`${KIND_LABEL[c.type]} · ${c.stage ? sentence(c.stage) : 'No stage'}`)} · ${memberDot(c.owner_color)}${esc(c.owner || 'Unassigned')}</span>` : `<span style="color:${DARK.muted}">Not in Prospector</span> · ${dlink(url(c), 'Add →', true)}`);
  const touchCell = c => (c.touches?.count ? esc(touch(c)) : `<span style="color:${DARK.faint}">None yet</span>`);
  const row = c => [
    `<div style="font-size:14px;line-height:1.3">${dlink(url(c), c.company, true)}${tagPill(tagOf(c), c.is_new ? BAND_HUE.P1 : BAND_HUE.P3)}${c.days ? ` <span style="font-size:11px;color:${DARK.faint}">· ${esc(c.days)}</span>` : ''}</div><div style="font-size:12px;color:${DARK.muted};line-height:1.45;margin-top:3px">${esc(detailOf(c, metrics.settings))}</div>`,
    pillOf(c), whoCell(c), touchCell(c),
  ];
  const bookRow = c => [
    `<div style="font-size:14px;line-height:1.3">${dlink(url(c), `${c.rank}. ${c.company}`, true)}</div>`, pillOf(c),
    `<span style="white-space:nowrap;color:${c.trend === 'up' ? DARK.good : c.trend === 'down' ? DARK.bad : DARK.faint}">${esc(trendText(c))}</span>`,
    whoCell(c), touchCell(c),
  ];
  const HEADS = ['Company · why', 'Intent', 'In Prospector · owner', 'Touches'], WIDTHS = [40, 18, 22, 20];
  const body = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
${targets ? `<tr><td style="padding:18px 0 4px">${targets.html}</td></tr>` : ''}
${strip ? `<tr><td style="padding:0">${strip.html}</td></tr>` : ''}
${funnelT ? `<tr><td style="padding:4px 0 0">${funnelT.html}</td></tr>` : ''}
<tr><td style="padding:18px 0 0">${tileGrid(tiles)}</td></tr>
<tr><td style="padding:12px 0 0;font:12.5px ${SANS};color:${DARK.muted}">${n ? `Intent of ${esc(whose)} ${n}: ${BANDS.map(b => outlinePill(`${BAND_WORD[b]} ${bands[b]}`, BAND_HUE[b])).join(' ')} &nbsp;·&nbsp; ${esc(inProspectorWords)} &nbsp;·&nbsp; ${notIn} not yet` : esc(intentWords)}</td></tr>
${news ? `<tr><td style="padding:6px 0 0">${news.html}</td></tr>` : ''}
${section(`${h2(`New ${when}`, 'NEW')}${sub(newSub)}${listNew.length ? dataTable(HEADS, WIDTHS, listNew.map(row)) : ''}${newFoot ? foot(newFoot) : ''}`)}
${section(`${h2(`Worth a look ${when}`, 'RETURNING')}${sub(qSub)}${listQ.length ? dataTable(HEADS, WIDTHS, listQ.map(row)) : ''}${qFoot ? foot(qFoot) : ''}`)}
${overall ? section(`${h2(`Top ${TOP_N} right now — whole book`)}${sub(bookSub)}${book.length ? dataTable(['Company', 'Intent', 'Trend', 'In Prospector · owner', 'Touches'], [25, 17, 16, 22, 20], book.map(bookRow)) : sub('No ranked companies yet')}`) : ''}
<tr><td style="padding:14px 0 0;font:11.5px ${SANS};color:${DARK.faint}">${esc(TOUCHES_LEGEND)}</td></tr>
${pullNote ? `<tr><td style="padding:16px 0 0;font:12.5px ${SANS};color:${DARK.muted}"><i>${esc(pullNote)}</i></td></tr>` : ''}
<tr><td style="padding:26px 0 0"><div style="border-top:1px solid ${DARK.rule};padding-top:20px"><div style="font:600 11px ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${DARK.faint};margin-bottom:8px">How to read this</div>
<div style="font:12.5px ${SANS};color:${DARK.muted};line-height:1.55">${glossary.map(([k, v]) => `<b style="color:${DARK.soft}">${esc(k)}</b> — ${esc(v)}`).join('<br>')}<br>${esc(anonymous)}</div>
<div style="font:12.5px ${SANS};color:${DARK.muted};line-height:1.55;margin-top:10px">${esc(metrics.footnote)}${notCounted ? `<br>${esc(notCounted)}` : ''}</div>
<div style="font:12px ${SANS};color:${DARK.faint};margin-top:14px">Sent by Prospector to the HomeLover team · ${dlink(SETTINGS_URL, 'manage recipients')} · Sales › Settings › Team emails</div></div></td></tr>
</table>`;
  const html = darkShell({ eyebrow, title: head, sub: `${esc(subWords)} ${dlink(MAP_URL, 'Open the Map →')}`, body });
  return { subject, html, text, rows: listQ.length, new_rows: listNew.length, qualified: q, visited: n, not_counted: companies.length - n, more: Math.max(0, q - listQ.length), overall: book.length, new: fresh.length, returning, cumulative: cumulative?.companies ?? null, strip: strip?.windows ?? 0, funnel: funnelT?.tables ?? 0, scorecard: targets?.gauges ?? 0, new_a: news?.new_a ?? 0, new_b: news?.new_b ?? 0, a_untouched: news?.a_untouched ?? 0 };
}
