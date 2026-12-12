import { gaugeFigure, gaugeColour, gaugePct, GAUGE_SHORT } from './weeklyTargets.js';

// scorecard-2027-v1 Stage 3 (S5) - the Monday report's rules, pure (the server module api/sales/mondayReport.js, the
// email and the Home panel import this; nothing here reads a table):
//   a target is SET when a gauge carries one - a week's row with every target blank sets none
//   the bottleneck = the first gauge below amber (red), reading G1 to G6
//   a gauge red in each of the last n closed weeks becomes one named item (n = the scorecard_red_weeks row)
//   meetings by engine: the three engines with a target row, the three typed warm sources as one row
export const hasTargetSet = gauges => (gauges || []).some(g => g.target != null);

export function bottleneckOf(gauges) {
  const g = (gauges || []).find(x => x.colour === 'red');
  return g ? { key: g.key, label: g.label, actual: g.actual, target: g.target, pct: g.pct, line: `${g.key} ${g.label}: ${gaugeFigure(g)}` } : null;
}
export const NO_BOTTLENECK = 'No gauge is below amber';
export const NO_BOTTLENECK_NO_TARGET = 'No target is set for the week, so no gauge can be read against one';

const COUNT_WORD = { 1: 'one week', 2: 'two weeks', 3: 'three weeks', 4: 'four weeks' };
export const weeksWord = n => COUNT_WORD[n] || `${n} weeks`;export const writerGapLine = weekStart => `Monday writer did not run for the week of ${new Date(`${weekStart}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
// weeks = newest first, each { week_start, gauges }. Fewer than n weeks on hand = nothing is said.
export function redRuns(weeks, n) {
  const run = (weeks || []).slice(0, n);
  if (!(n >= 1) || run.length < n) return [];
  return run[0].gauges.filter(g => run.every(w => w.gauges.find(x => x.key === g.key)?.colour === 'red')).map(g => ({
    key: g.key, label: g.label, weeks: n, since: run[run.length - 1].week_start,
    line: `${g.key} red ${weeksWord(n)}: name a fix`,
    task: `Fix for ${g.key} ${GAUGE_SHORT[g.key]} (red ${weeksWord(n)} running): `,
  }));
}

export const WARM_SOURCES = ['friends_family', 'network', 'referral'];
export const MONDAY_ENGINES = [
  { key: 'visitor', word: 'Visitors', setting: 'engine_target_visitors', sources: ['visitor'] },
  { key: 'outbound', word: 'Outbound', setting: 'engine_target_outbound', sources: ['outbound'] },
  { key: 'partner', word: 'Partners', setting: 'engine_target_partners', sources: ['partner'] },
  { key: 'warm', word: 'Warm', setting: null, sources: WARM_SOURCES },
];
export const NO_SOURCE = { key: 'none', word: 'No source', setting: null, sources: [null] };
export const engineKeyOf = source => (MONDAY_ENGINES.find(e => e.sources.includes(source)) || NO_SOURCE).key;

// tallies = { [engine key]: { meetings, sent, replied, companies: [name] } }. The "No source" row is printed only when
// it holds something.
export function engineRows(tallies, settings) {
  const row = e => {
    const t = tallies[e.key] || {}, meetings = t.meetings || 0, target = e.setting ? settings[e.setting] : null;
    return { key: e.key, word: e.word, meetings, target, pct: gaugePct(meetings, target), colour: target == null ? 'none' : gaugeColour(meetings, target, settings), sent: t.sent || 0, replied: t.replied || 0, companies: [...(t.companies || [])].sort() };
  };
  const none = row(NO_SOURCE);
  return [...MONDAY_ENGINES.map(row), ...(none.meetings || none.sent || none.replied ? [none] : [])];
}
const shown = v => (v == null ? '—' : (Math.round(Number(v) * 10) / 10).toLocaleString('en-US'));
export const engineFigure = r => (r.target == null ? shown(r.meetings) : `${shown(r.meetings)} / ${shown(r.target)}`);
export const engineLine = r => `${r.word}: ${engineFigure(r)} ${r.meetings === 1 && r.target == null ? 'meeting' : 'meetings'} · ${shown(r.sent)} sent · ${shown(r.replied)} replied`;
export const NO_DECISION = 'none typed';
