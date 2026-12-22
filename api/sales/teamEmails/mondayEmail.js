import { DARK, SANS, MONO, ORIGIN, esc, dlink, dataTable, darkShell } from './format.js';
import { SETTINGS_URL } from './visitorEmail.js';
import { gaugeFigure, gaugeBase, colourWord, gaugeNumber } from '../../../src/utils/weeklyTargets.js';
import { TRACK_SHORT, CANNOT_PLACE_WORD, LIVES_UNKNOWN, livesWord, trackLine } from '../../../src/utils/visitorTracks.js';
import { engineFigure, engineLine, NO_BOTTLENECK, NO_BOTTLENECK_NO_TARGET, NO_DECISION } from '../../../src/utils/mondayReport.js';

// scorecard-2027-v1 Stage 3 (S5) - "This week vs target": the Monday report as an email, pure over the body GET
// goals/weekly-targets/monday returns (nothing here counts or colours). Plain dark, tables and inline styles only,
// internal only. The six gauges print only when a target is set for the week (rulings Dec 10 6:10 PM, 3); the actuals,
// the meetings by engine, the bottleneck, the decision line and the red runs always do.
export const MONDAY_URL = `${ORIGIN}/?tab=dashboard&view=home`;
// goals-loop-v1 D4 / P2: the Monday card rides in the email read-only, with ONE link - the email never writes.
export const SET_WEEK_URL = `${ORIGIN}/?tab=dashboard&view=goals&card=open`;
export const SET_WEEK_WORD = 'Set this week ▸';
export const MONDAY_FOOT = 'Internal: do not forward. Prospector · HomeLover';
const HUE = { green: DARK.good, amber: '#F2B544', red: DARK.bad, grey: DARK.muted, none: DARK.muted };
const md = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const word = x => (colourWord(x) ? ` (${colourWord(x)})` : '');

export const MOVES_SHOWN = 20;
// card = GET goals/monday-card's body (mondayCard.js), or null: the email reads as it did.
export function buildMondayEmail(r, card = null) {
  const title = `This week vs target · week of ${md(r.week_start)}`;
  const sub = `${r.closed ? 'The closed week, as written' : 'The week so far, read now'} · ${r.target ? `targets: ${r.target.label}${r.target.phase ? ` · ${r.target.phase}` : ''}` : 'no target row'}`;
  const bottleneck = r.bottleneck ? r.bottleneck.line : r.has_target ? NO_BOTTLENECK : NO_BOTTLENECK_NO_TARGET;
  const decision = r.decision?.text || NO_DECISION;
  const subject = `${title} — ${r.bottleneck ? `bottleneck ${r.bottleneck.key}` : r.has_target ? 'no gauge below amber' : 'no target set'}`;
  const actuals = r.measures.map(m => `${m.label}: ${m.value == null ? m.text || '—' : gaugeNumber(m.value)}`);
  const engineTotal = `${gaugeNumber(r.meetings)} first ${r.meetings === 1 ? 'meeting' : 'meetings'} in the week`;

  // qualification-score-v2 Stage 3: the tracks block - counts and lives as stored now, and the moves since the week's Monday.
  const t = r.tracks && !r.tracks.error ? r.tracks : null;
  const moveWord = x => `${x.company}: ${x.from ? TRACK_SHORT[x.from] : 'first visit'} → ${TRACK_SHORT[x.to]}`;
  const cannotLine = t ? `${CANNOT_PLACE_WORD} (inside Not qualified): ${gaugeNumber(t.cannot_place)} ${t.cannot_place === 1 ? 'company' : 'companies'} · ${LIVES_UNKNOWN}` : null;
  const movesHead = t ? `Track moves since ${md(t.moves_from)}` : null;
  const movesNone = t ? (t.has_history ? 'No company changed track.' : `The tier history starts ${t.history_starts ? md(t.history_starts) : 'with the next run'}: moves are listed once it reaches back to ${md(t.moves_from)}.`) : null;
  const movesShown = t && t.has_history ? t.moves.slice(0, MOVES_SHOWN) : [];
  const movesMore = t && t.has_history && t.moves.length > MOVES_SHOWN ? `and ${t.moves.length - MOVES_SHOWN} more` : null;

  // category-scorecard-v1 D10: "By category" - the week's actual / target and the to-date pair, per category.
  const cats = r.categories && !r.categories.error && r.categories.rows.length ? r.categories : null;
  const pair = c => `${gaugeNumber(c.actual)}${c.target != null ? ` / ${gaugeNumber(c.target)}` : ''}`;
  const toDate = c => (c.to_date && (c.to_date.actual || c.to_date.target != null) ? `to date ${pair(c.to_date)}` : null);
  const catShown = c => c.actual || c.target != null || toDate(c);
  const catLine = row => `${row.label}: ${cats.measures.filter(m => catShown(row.cells[m.key])).map(m => `${m.label} ${pair(row.cells[m.key])}${toDate(row.cells[m.key]) ? ` · ${toDate(row.cells[m.key])}` : ''}`).join('; ')}`;
  const catNote = cats ? `Actual / target for the week${cats.start ? `, and to date since ${md(cats.start)}` : ''}. A company counts once per stage, in the week it first reached it.` : null;

  // The Monday card: last week's delta, this week's targets as they stand, the levers.
  const signed = v => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${gaugeNumber(Math.abs(v))}`);
  const lastRows = card ? card.last.rows.filter(x => x.target != null) : [];
  const thisRows = card ? card.this.rows.filter(x => x.target != null) : [];
  const leverLine = l => `${l.word}: ${l.unset ? `${l.setting} not set` : gaugeNumber(l.count)}${l.chosen ? ' · this week’s lever' : ''}`;
  const cardText = card ? [
    'THE WEEK’S GOALS',
    ...(lastRows.length ? [`Last week (${md(card.last.week_start)})`, ...lastRows.map(x => `${x.label}: ${gaugeNumber(x.actual)} / ${gaugeNumber(x.target)} · ${signed(x.delta)}${x.word ? ` (${x.word})` : ''}`)] : ['Last week: no target was set.']),
    ...(thisRows.length ? [`This week (${md(card.this.week_start)})`, ...thisRows.map(x => `${x.label}: ${gaugeNumber(x.target)} · ${x.source}`)] : ['This week: no target is set yet.']),
    'Close the gap', ...card.levers.map(leverLine), `${SET_WEEK_WORD} ${SET_WEEK_URL}`, '',
  ] : [];

  const h = t => `<div style="font:600 11px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${DARK.muted};margin-top:26px">${esc(t)}</div>`;
  const tinted = x => `${esc(gaugeFigure(x))}${colourWord(x) ? ` <span style="color:${HUE[x.colour]}">(${esc(colourWord(x))})</span>` : ''}`;
  const strong = t => `<span style="font:600 13px ${SANS};color:${DARK.text}">${esc(t)}</span>`;
  const small = t => `<div style="font-size:11.5px;color:${DARK.muted};line-height:1.35;margin-top:2px">${esc(t)}</div>`;
  const box = (inner, edge = DARK.rule) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin-top:12px"><tr><td style="background:${DARK.surface};border:1px solid ${edge};border-radius:10px;padding:12px 14px;font:13px ${SANS};color:${DARK.soft};line-height:1.55">${inner}</td></tr></table>`;
  const engineCell = e => `<span style="color:${e.colour === 'none' ? DARK.soft : HUE[e.colour]}">${esc(engineFigure(e))}</span>${e.companies.length ? small(e.companies.join(', ')) : ''}`;

  const html = darkShell({
    eyebrow: 'HomeLover · Monday report', title, sub: esc(sub),
    body: `${r.has_target ? `${h('The six gauges')}
${dataTable(['Gauge', 'Actual / target'], [56, 44], r.gauges.map(x => [`${strong(x.label)}${gaugeBase(x) ? small(gaugeBase(x)) : ''}`, tinted(x)]))}` : box(esc('No target is set for this week: the gauges are not printed. The actuals are below.'))}
${card ? `${h('The week’s goals')}
${lastRows.length ? dataTable([`Last week · ${md(card.last.week_start)}`, 'Actual / target', 'Delta'], [44, 32, 24], lastRows.map(x => [strong(x.label), esc(`${gaugeNumber(x.actual)} / ${gaugeNumber(x.target)}`), `<span style="color:${HUE[x.colour]}">${esc(signed(x.delta))}${x.word ? ` (${esc(x.word)})` : ''}</span>`])) : box(esc('Last week: no target was set.'))}
${thisRows.length ? dataTable([`This week · ${md(card.this.week_start)}`, 'Target', 'From'], [44, 32, 24], thisRows.map(x => [strong(x.label), esc(gaugeNumber(x.target)), esc(x.source)])) : box(esc('This week: no target is set yet.'))}
${box(`${card.levers.map(l => `<div style="color:${l.chosen ? DARK.text : DARK.soft};font-weight:${l.chosen ? 600 : 400}">${esc(leverLine(l))}</div>`).join('')}<div style="margin-top:10px">${dlink(SET_WEEK_URL, SET_WEEK_WORD, true)}</div>`, DARK.accent)}` : ''}
${h('Actuals')}
<div style="font:12.5px ${SANS};color:${DARK.soft};line-height:1.7;margin-top:10px">${actuals.map(esc).join(' &nbsp;·&nbsp; ')}</div>
${cats ? `${h('By category')}
${dataTable(['Category', 'Actual / target'], [30, 70], cats.rows.map(row => [strong(row.label), cats.measures.filter(m => catShown(row.cells[m.key])).map(m => { const c = row.cells[m.key]; return `<span style="white-space:nowrap">${esc(m.label)} <span style="color:${c.target == null ? DARK.text : HUE[c.colour]}">${esc(pair(c))}</span></span>${toDate(c) ? ` <span style="color:${DARK.muted}">(${esc(toDate(c))})</span>` : ''}`; }).join(' &nbsp;·&nbsp; ')]))}
<div style="font:12px ${SANS};color:${DARK.muted};line-height:1.5;margin-top:8px">${esc(catNote)}</div>` : ''}
${h('Meetings by engine')}
${dataTable(['Engine', 'Meetings / target', 'Sent', 'Replied'], [34, 34, 16, 16], r.engines.map(e => [strong(e.word), engineCell(e), esc(gaugeNumber(e.sent)), esc(gaugeNumber(e.replied))]))}
<div style="font:12px ${SANS};color:${DARK.muted};line-height:1.5;margin-top:8px">${esc(`${engineTotal}. A company counts once, at its first dated meeting, under that meeting's typed source or else its engine. Sent and replied are that engine's companies.`)}</div>
${t ? `${h(`Web visitors by track${t.as_of ? ` · as of ${md(t.as_of)}` : ''}`)}
${dataTable(['Track', 'Companies', 'Lives'], [50, 22, 28], t.rows.map(x => [strong(x.word), esc(gaugeNumber(x.companies)), esc(x.known ? `${livesWord(x.lives)}${x.known < x.companies ? ` · ${x.known} of ${x.companies} with headcount` : ''}` : x.companies ? LIVES_UNKNOWN : '0')]))}
<div style="font:12px ${SANS};color:${DARK.muted};line-height:1.5;margin-top:8px">${esc(cannotLine)}</div>
${h(`${movesHead} · ${t.has_history ? t.moves.length : 0}`)}
<div style="font:12.5px ${SANS};color:${DARK.soft};line-height:1.7;margin-top:10px">${movesShown.length ? movesShown.map(x => esc(moveWord(x))).join('<br>') : esc(movesNone)}${movesMore ? `<br>${esc(movesMore)}` : ''}</div>` : ''}
${h('The bottleneck')}
${box(`<span style="font:600 14px ${SANS};color:${r.bottleneck ? DARK.bad : DARK.text}">${esc(bottleneck)}</span>${r.bottleneck ? small('The first gauge below amber, reading G1 to G6.') : ''}`, r.bottleneck ? DARK.bad : DARK.rule)}
${h('One decision')}
${box(`<span style="font:600 14px ${SANS};color:${r.decision?.text ? DARK.text : DARK.muted}">${esc(decision)}</span>${r.decision?.text && r.decision.by ? small(`typed by ${r.decision.by}`) : ''}`, DARK.accent)}
${r.red.length ? `${h(`Red ${r.red[0].weeks} weeks running`)}
${box(r.red.map(x => `<div style="color:${DARK.bad};font-weight:600">${esc(x.line)}</div>`).join(''), DARK.bad)}` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:18px"><tr><td style="border-top:1px solid ${DARK.rule};padding-top:14px;font:12px ${SANS};color:${DARK.faint};line-height:1.6">${dlink(MONDAY_URL, 'Open Home › Overview →', true)}<br>${esc(MONDAY_FOOT)} · ${dlink(SETTINGS_URL, 'manage recipients')}</td></tr></table>`,
  });

  const text = [
    title, sub, '',
    ...(r.has_target ? ['THE SIX GAUGES', ...r.gauges.map(x => `${x.label}: ${gaugeFigure(x)}${word(x)}${gaugeBase(x) ? ` · ${gaugeBase(x)}` : ''}`), ''] : ['No target is set for this week: the gauges are not printed.', '']),
    ...cardText,
    'ACTUALS', actuals.join(' · '), '',
    ...(cats ? ['BY CATEGORY', ...cats.rows.map(catLine), catNote, ''] : []),
    'MEETINGS BY ENGINE', ...r.engines.map(e => `${engineLine(e)}${e.companies.length ? ` · ${e.companies.join(', ')}` : ''}`), engineTotal, '',
    ...(t ? ['WEB VISITORS BY TRACK', ...t.rows.map(trackLine), cannotLine, '', movesHead.toUpperCase(), ...(movesShown.length ? movesShown.map(moveWord) : [movesNone]), ...(movesMore ? [movesMore] : []), ''] : []),
    'THE BOTTLENECK', bottleneck, '',
    'ONE DECISION', `${decision}${r.decision?.text && r.decision.by ? ` (typed by ${r.decision.by})` : ''}`, '',
    ...(r.red.length ? [`RED ${r.red[0].weeks} WEEKS RUNNING`, ...r.red.map(x => x.line), ''] : []),
    `Open Home › Overview: ${MONDAY_URL}`, MONDAY_FOOT,
  ].join('\n');
  return { subject, html, text, gauges: r.has_target ? r.gauges.length : 0, engines: r.engines.length, red: r.red.length, tracks: t ? t.rows.length : 0, categories: cats ? cats.rows.length : 0, card: card ? { last: lastRows.length, this: thisRows.length, levers: card.levers.length } : null, moves: t?.has_history ? t.moves.length : 0 };
}
