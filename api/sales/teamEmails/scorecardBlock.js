import { DARK, SANS, MONO, esc, dataTable } from './format.js';
import { gaugeFigure, gaugeBase, colourWord, gaugeNumber, qualifiedLine, GAUGE_SHORT } from '../../../src/utils/weeklyTargets.js';
import { hasTargetSet } from '../../../src/utils/mondayReport.js';

// scorecard-2027-v1 Stage 2 (S3 b, c, d) - the 2027 targets inside the team emails, pure over the body GET
// goals/weekly-targets/gauges returns (the one read; nothing here counts or colours): one row for the daily email, a
// section for the Friday email, six lines for the monthly snapshot. Plain dark, tables and inline styles only. A
// workspace with no target SET for this week or the last gets nothing - the email reads as it did (rulings Dec 10
// 6:10 PM, 3: a week's row with every target blank is not a target).
export const TARGETS_TITLE = '2027 targets';
const HUE = { green: DARK.good, amber: '#F2B544', red: DARK.bad, grey: DARK.muted, none: DARK.muted };
const md = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const set = g => !!g && (hasTargetSet(g.gauges) || hasTargetSet(g.last?.gauges));
const word = x => (colourWord(x) ? ` (${colourWord(x)})` : '');
const head = t => `<div style="font:600 11px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${DARK.muted}">${esc(t)}</div>`;
const tinted = x => `${esc(gaugeFigure(x))}${colourWord(x) ? ` <span style="color:${HUE[x.colour]}">(${esc(colourWord(x))})</span>` : ''}`;
const weekWords = g => `week of ${md(g.week_start)}${g.closed ? '' : ' to date'}`;

// The daily email: "label n / target (colour word)" six times, under the header.
export function scorecardRow(g) {
  if (!set(g)) return null;
  const title = `${TARGETS_TITLE} · ${weekWords(g)}`;
  return {
    gauges: g.gauges.length,
    text: `${title.toUpperCase()}\n${g.gauges.map(x => `${GAUGE_SHORT[x.key]} ${gaugeFigure(x)}${word(x)}`).join(' · ')}`,
    html: `${head(title)}<div style="font:13px ${SANS};color:${DARK.soft};line-height:1.7;margin-top:6px">${g.gauges.map(x => `<span style="white-space:nowrap"><span style="font-weight:600;color:${DARK.text}">${esc(GAUGE_SHORT[x.key])}</span> ${tinted(x)}</span>`).join(' &nbsp;·&nbsp; ')}</div>`,
  };
}

// The Friday email: the six gauges for the week that is closing beside the closed week, then the four lines that have
// no target of their own.
export function scorecardSection(g) {
  if (!set(g)) return null;
  const last = new Map((g.last?.gauges || []).map(x => [x.key, x]));
  const of = m => g.measures.find(x => x.measure === m);
  const shown = x => (x.value == null ? x.text || '—' : gaugeNumber(x.value));
  const lines = ['replies', 'linkedin_tasks', 'accounts_touched', 'new_employers_reached'].map(of).filter(Boolean).map(x => `${x.label}: ${shown(x)}${x.measure === 'new_employers_reached' && g.target?.new_employers_reached != null ? ` (target ${gaugeNumber(g.target.new_employers_reached)})` : ''}`);
  const title = `${TARGETS_TITLE} · ${weekWords(g)}`, under = g.gauges.map(qualifiedLine).find(Boolean) || null;
  const rows = g.gauges.map(x => [
    `<div style="font:600 13px ${SANS};color:${DARK.text};line-height:1.3">${esc(x.label)}</div>${gaugeBase(x) ? `<div style="font-size:11.5px;color:${DARK.muted};line-height:1.35;margin-top:2px">${esc(gaugeBase(x))}</div>` : ''}`,
    tinted(x), last.get(x.key) ? tinted(last.get(x.key)) : '—',
  ]);
  return {
    gauges: g.gauges.length, lines: lines.length,
    text: [title.toUpperCase(), ...g.gauges.map(x => `${x.label}: ${gaugeFigure(x)}${word(x)}${gaugeBase(x) ? ` · ${gaugeBase(x)}` : ''}${last.get(x.key) ? ` · last week ${gaugeFigure(last.get(x.key))}${word(last.get(x.key))}` : ''}`), ...(under ? [under] : []), ...lines].join('\n'),
    html: `${head(title)}
${dataTable(['Gauge', 'This week', `Last week · ${g.last ? md(g.last.week_start) : ''}`], [46, 27, 27], rows)}
<div style="font:12.5px ${SANS};color:${DARK.muted};line-height:1.6;margin-top:10px">${[under, ...lines].filter(Boolean).map(esc).join(' &nbsp;·&nbsp; ')}</div>`,
  };
}

// The monthly snapshot: six lines. The investor version carries the figure alone - no base, no colour word.
export function scorecardLines(g, { investor = false } = {}) {
  if (!set(g)) return null;
  const title = `${TARGETS_TITLE} · ${weekWords(g)}`;
  const lines = g.gauges.map(x => ({ label: x.label, figure: gaugeFigure(x), word: investor ? null : colourWord(x), colour: x.colour }));
  return {
    title, gauges: lines.length,
    text: [title.toUpperCase(), ...lines.map(l => `${l.label}: ${l.figure}${l.word ? ` (${l.word})` : ''}`)].join('\n'),
    rows: lines.map(l => [`<span style="font:600 13px ${SANS};color:${DARK.text}">${esc(l.label)}</span>`, `${esc(l.figure)}${l.word ? ` <span style="color:${HUE[l.colour]}">(${esc(l.word)})</span>` : ''}`]),
  };
}
