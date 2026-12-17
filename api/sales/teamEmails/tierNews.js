import { tierMoves, loadRuns, businessDaysBetween } from '../visitorTracks.js';
import { touchesFor } from '../touches.js';
import { laDateString } from '../laDate.js';
import { itemTrack, TRACK_SHORT } from '../../../src/utils/visitorTracks.js';
import { esc, DARK, SANS, MONO, dlink, dataTable } from './format.js';

// qualification-score-v2 Stage 3 - the daily email's tier news, read from the tier history (sales_qualification_runs):
//   NEW A / NEW B   companies whose track became A or B since the last email's day (window.first), A with the buyer
//                   title (else the influencer title that put it there)
//   A, NO TOUCH     every company on track A for more than NO_TOUCH_DAYS business days with none of OUR touches
//                   (touches.js) since it became A
// Titles only: no person's name reaches the email. 0 Apollo, 0 Claude, no write.
export const NO_TOUCH_DAYS = 1;
export const NEWS_TOP = 10;
const byScoreDesc = (a, b) => (b.score ?? -1) - (a.score ?? -1) || a.company.localeCompare(b.company);

export async function loadTierNews(supabase, businessId, { window: w, metrics }) {
  const m = tierMoves(await loadRuns(supabase, businessId, { fromDay: w.first }), { fromDay: w.first });
  const rowOf = (key, extra = {}) => {
    const i = metrics.qual.get(key);
    if (!i) return null;
    const buyer = i.parts?.buyer_titles?.[0] || null, influencer = i.parts?.influencer_titles?.[0] || null;
    return { company: i.name || 'Unnamed company', company_key: key, type: i.record?.type || null, id: i.record?.id || null, track: itemTrack(i), score: i.points ?? null, title: buyer || influencer, title_kind: buyer ? 'Buyer' : influencer ? 'Influencer' : null, ...extra };
  };
  const became = track => m.moves.filter(x => x.to === track).map(x => rowOf(x.company_key, { was: x.from })).filter(r => r && r.track === track).sort(byScoreDesc);
  const standing = [...metrics.qual.values()].filter(i => itemTrack(i) === 'A').map(i => {
    const since = m.now.get(i.key)?.track === 'A' ? m.now.get(i.key).since : i.computed_at;
    return rowOf(i.key, { since, days: since ? businessDaysBetween(laDateString(new Date(since)), w.date) : 0 });
  }).filter(r => r.days > NO_TOUCH_DAYS);
  const touches = standing.length ? await touchesFor(supabase, businessId, standing.map(r => (r.type ? { type: r.type, id: r.id } : { name: r.company }))) : [];
  const untouched = standing.filter((r, n) => !touches[n].last || String(touches[n].last.at) < String(r.since)).sort(byScoreDesc);
  return { has_history: m.has_history, starts: m.starts, from_day: w.first, new_a: became('A'), new_b: became('B'), a_untouched: untouched };
}

const md = d => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const sinceDay = iso => md(laDateString(new Date(iso)));
export const noHistoryLine = news => `The tier history starts ${news.starts ? md(news.starts) : 'with the next run'}: new A and new B are listed once a run on or before ${md(news.from_day)} is on file.`;

// url = the email's own row link (a record's window, else the Website visitors list on that company).
export function tierNewsBlock(news, { url }) {
  if (!news) return null;
  const titleOf = r => (r.title ? `${r.title_kind}: ${r.title}` : 'no buyer or influencer title on file');
  const wasOf = r => (r.was ? `was ${TRACK_SHORT[r.was]}` : 'first visit');
  const lists = [
    { key: 'new_a', head: `New A since ${md(news.from_day)}`, rows: news.new_a, empty: 'No company became A.', cells: r => [titleOf(r), wasOf(r)], heads: ['Company', 'Title seen', 'Before'] },
    { key: 'new_b', head: `New B since ${md(news.from_day)}`, rows: news.new_b, empty: 'No company became B.', cells: r => [titleOf(r), wasOf(r)], heads: ['Company', 'Title seen', 'Before'] },
  ];
  const untouched = { key: 'a_untouched', head: `A with no touch for more than ${NO_TOUCH_DAYS} business day`, rows: news.a_untouched, empty: 'Every A has a touch of ours since it became A.', cells: r => [titleOf(r), `A since ${sinceDay(r.since)}`], heads: ['Company', 'Title seen', 'On A'] };
  const shown = news.has_history ? [...lists, untouched] : [untouched];
  const more = l => (l.rows.length > NEWS_TOP ? `and ${l.rows.length - NEWS_TOP} more` : null);
  const h = t => `<div style="font:600 11px ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${DARK.faint};margin-top:14px">${esc(t)}</div>`;
  const line = t => `<div style="font:12.5px ${SANS};color:${DARK.muted};margin-top:4px">${esc(t)}</div>`;
  const html = [
    ...(news.has_history ? [] : [line(noHistoryLine(news))]),
    ...shown.map(l => `${h(`${l.head} · ${l.rows.length}`)}${l.rows.length ? dataTable(l.heads, [40, 40, 20], l.rows.slice(0, NEWS_TOP).map(r => [dlink(url(r), r.company, true), ...l.cells(r).map(esc)])) : line(l.empty)}${more(l) ? line(more(l)) : ''}`),
  ].join('\n');
  const text = [
    ...(news.has_history ? [] : [noHistoryLine(news)]),
    ...shown.flatMap(l => [`${l.head.toUpperCase()} · ${l.rows.length}`, ...(l.rows.length ? l.rows.slice(0, NEWS_TOP).map((r, n) => `${n + 1}. ${r.company} — ${l.cells(r).join(' · ')} · ${url(r)}`) : [l.empty]), ...(more(l) ? [more(l)] : [])]),
  ].join('\n');
  return { html, text, new_a: news.has_history ? news.new_a.length : 0, new_b: news.has_history ? news.new_b.length : 0, a_untouched: news.a_untouched.length };
}
