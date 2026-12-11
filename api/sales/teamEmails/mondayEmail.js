import { DARK, SANS, MONO, ORIGIN, esc, dlink, dataTable, darkShell } from './format.js';
import { SETTINGS_URL } from './visitorEmail.js';
import { gaugeFigure, gaugeBase, colourWord, gaugeNumber } from '../../../src/utils/weeklyTargets.js';
import { engineFigure, engineLine, NO_BOTTLENECK, NO_BOTTLENECK_NO_TARGET, NO_DECISION } from '../../../src/utils/mondayReport.js';

// scorecard-2027-v1 Stage 3 (S5) - "This week vs target": the Monday report as an email, pure over the body GET
// goals/weekly-targets/monday returns (nothing here counts or colours). Plain dark, tables and inline styles only,
// internal only. The six gauges print only when a target is set for the week (rulings Dec 10 6:10 PM, 3); the actuals,
// the meetings by engine, the bottleneck, the decision line and the red runs always do.
export const MONDAY_URL = `${ORIGIN}/?tab=dashboard&view=home`;
export const MONDAY_FOOT = 'Internal: do not forward. Prospector · HomeLover';
const HUE = { green: DARK.good, amber: '#F2B544', red: DARK.bad, grey: DARK.muted, none: DARK.muted };
const md = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const word = x => (colourWord(x) ? ` (${colourWord(x)})` : '');

export function buildMondayEmail(r) {
  const title = `This week vs target · week of ${md(r.week_start)}`;
  const sub = `${r.closed ? 'The closed week, as written' : 'The week so far, read now'} · ${r.target ? `targets: ${r.target.label}${r.target.phase ? ` · ${r.target.phase}` : ''}` : 'no target row'}`;
  const bottleneck = r.bottleneck ? r.bottleneck.line : r.has_target ? NO_BOTTLENECK : NO_BOTTLENECK_NO_TARGET;
  const decision = r.decision?.text || NO_DECISION;
  const subject = `${title} — ${r.bottleneck ? `bottleneck ${r.bottleneck.key}` : r.has_target ? 'no gauge below amber' : 'no target set'}`;
  const actuals = r.measures.map(m => `${m.label}: ${m.value == null ? m.text || '—' : gaugeNumber(m.value)}`);
  const engineTotal = `${gaugeNumber(r.meetings)} first ${r.meetings === 1 ? 'meeting' : 'meetings'} in the week`;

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
${h('Actuals')}
<div style="font:12.5px ${SANS};color:${DARK.soft};line-height:1.7;margin-top:10px">${actuals.map(esc).join(' &nbsp;·&nbsp; ')}</div>
${h('Meetings by engine')}
${dataTable(['Engine', 'Meetings / target', 'Sent', 'Replied'], [34, 34, 16, 16], r.engines.map(e => [strong(e.word), engineCell(e), esc(gaugeNumber(e.sent)), esc(gaugeNumber(e.replied))]))}
<div style="font:12px ${SANS};color:${DARK.muted};line-height:1.5;margin-top:8px">${esc(`${engineTotal}. A company counts once, at its first dated meeting, under that meeting's typed source or else its engine. Sent and replied are that engine's companies.`)}</div>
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
    'ACTUALS', actuals.join(' · '), '',
    'MEETINGS BY ENGINE', ...r.engines.map(e => `${engineLine(e)}${e.companies.length ? ` · ${e.companies.join(', ')}` : ''}`), engineTotal, '',
    'THE BOTTLENECK', bottleneck, '',
    'ONE DECISION', `${decision}${r.decision?.text && r.decision.by ? ` (typed by ${r.decision.by})` : ''}`, '',
    ...(r.red.length ? [`RED ${r.red[0].weeks} WEEKS RUNNING`, ...r.red.map(x => x.line), ''] : []),
    `Open Home › Overview: ${MONDAY_URL}`, MONDAY_FOOT,
  ].join('\n');
  return { subject, html, text, gauges: r.has_target ? r.gauges.length : 0, engines: r.engines.length, red: r.red.length };
}
