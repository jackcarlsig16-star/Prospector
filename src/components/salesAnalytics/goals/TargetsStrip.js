import { KIT2 } from '../../../ui/tokens';
import { SectionHead } from '../../../ui/kit2';
import useMediaQuery from '../../../utils/useMediaQuery';
import { ErrorNote } from './goalsUi';
import Dial, { DialInfo, dialOf, draws, NO_TARGET_WORD } from './Dial';
import { livesWord } from './topTargets/TierChip';
import { gaugeNumber, gaugeFigure, gaugeBase, gaugeLine, colourWord, qualifiedLine, GAUGE_SHORT, BASIS_FOOTNOTE, COLOUR_WORD, NO_LIST } from '../../../utils/weeklyTargets';
import { phaseOf } from '../../../utils/goalViews';

// scorecard-2027-v1 S3a + dashboard-rev-v1 D1 / D2 / D6 - Home › Overview's "2027 targets": one outlined box, two rows
// of dials - the six gauges for this week to date, then "2027 to date". A dial's face is its number, "of n", the
// colour's word and one label; everything else (the base, last week, the typed measures, the definition) opens from
// its info mark. Every figure is GET goals/weekly-targets/monday's - the read HomeView shares with the Monday panel;
// this file only formats.
// overview-blank-state-v1 - a dial draws only with something to measure (Dial.js draws()); every other gauge is one
// line under its row, its info mark the same. Before the first plan week the "2027 to date" row is one line.
const MONO = "'Geist Mono', ui-monospace, monospace";
// The measures with no dial of their own, behind the dial they belong beside.
const ALSO = { G3: ['replies', 'accounts_touched', 'linkedin_tasks'], G6: ['lives_signed'] };
const CSS = `
.tg-box{border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;margin-top:14px;padding:6px 8px 10px;color:${KIT2.text}}
.tg-dials{display:grid;grid-template-columns:repeat(var(--tg-6),minmax(0,1fr))}
.tg-ny{list-style:none;margin:0 10px;padding:0}
.tg-ny li{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0;padding:7px 0;border-top:1px solid ${KIT2.hairline};font:400 12.5px ${MONO};color:${KIT2.muted};line-height:1.5}
.tg-ny:first-child li:first-child{border-top:0}
.tg-ny li > span{min-width:0;overflow-wrap:anywhere}
.tg-starts{margin-top:6px;padding-top:10px;border-top:1px solid ${KIT2.hairline}}
.tg-sub{font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted};margin:6px 10px 0;padding-top:14px;border-top:1px solid ${KIT2.hairline}}
.tg-q{font:400 12.5px ${MONO};color:${KIT2.muted};line-height:1.5;margin:4px 10px 4px;overflow-wrap:anywhere}
@media (min-width:700px) and (max-width:1279px){.tg-dials{grid-template-columns:repeat(var(--tg-3),minmax(0,1fr))}}
@media (max-width:699px){.tg-dials{grid-template-columns:repeat(var(--tg-2),minmax(0,1fr))}.tg-box{padding:4px 2px 8px}}
`;
if (typeof document !== 'undefined' && !document.getElementById('targets-strip-css')) {
  const el = document.createElement('style');
  el.id = 'targets-strip-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
const weekWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const plural = (n, one, many) => `${gaugeNumber(n)} ${Number(n) === 1 ? one : many}`;
export const capacityLine = (g, s) => `${gaugeNumber(g.actual)} of ${gaugeNumber(g.cap)} · week's capacity (${gaugeNumber(g.cap / (s.people_sending * 5))} a day × ${gaugeNumber(s.people_sending)} senders × 5)`;
export const quarterLine = q => `${q.quarter.split(' ')[0]} ends ${weekWord(q.ends)} · ${livesWord(q.lives_to_date)} covered lives`;
export const yearEndLine = e => `of ${livesWord(e.lives_to_date)} by ${weekWord(e.ends)}`;
export const startsLine = plan => `2027 starts ${weekWord(plan.starts)}${plan.ramp_weeks > 0 ? ` · ${plural(plan.ramp_weeks, 'ramp week', 'ramp weeks')} before it` : ''}`;
// The words of a gauge that draws no ring. planned = the running week is a plan week; starts = the first one.
export function notYetWord(g, d, { planned, starts }) {
  if (d.state === 'no-list') return g.text === NO_LIST ? 'no list yet' : g.text;
  if (d.state === 'none') return NO_TARGET_WORD;
  return !planned && starts && !(Number(g.target) > 0) ? `starts ${weekWord(starts)}` : d.word || COLOUR_WORD.grey;
}

// What opens from a weekly dial's info mark: the lines the tile used to print, in words.
export function weekFacts(g, { last, settings, measures = [], onType = null }) {
  const capacity = dialOf(g, settings).state === 'capacity';
  const also = (ALSO[g.key] || []).map(m => measures.find(x => x.measure === m)).filter(Boolean).map(m => (
    m.value == null && m.measure === 'linkedin_tasks' && onType
      ? <>{m.label} {m.text} · <button type="button" className="ui-link" data-type-linkedin onClick={onType}>Type ▸</button></>
      : `${m.label} ${m.value == null ? m.text || '—' : gaugeNumber(m.value)}`
  ));
  return [
    gaugeLine(g),
    capacity ? capacityLine(g, settings) : null,
    gaugeBase(g, capacity) || null,
    g.key === 'G2' ? qualifiedLine(g) : null,
    last ? `Last week: ${gaugeFigure(last)}${colourWord(last) ? ` (${colourWord(last)})` : ''}` : null,
    ...also,
    g.source || null,
  ];
}
// ...and from a "2027 to date" dial's.
export function yearFacts(g, toDate) {
  return [
    gaugeLine(g),
    g.basis === 'to_date' ? 'Read against the file’s to-date figure for this week.' : null,
    g.basis === 'sum' && g.weeks > 0 ? `Summed over ${plural(g.weeks, 'week', 'weeks')} from ${weekWord(g.from)}: the weeks that carry a target in the file. A closed week counts as written.` : null,
    g.basis === 'sum' && !g.weeks ? 'No week up to this one carries a target in the file yet.' : null,
    g.missing > 0 ? `${plural(g.missing, 'closed week has no stored count, so it adds', 'closed weeks have no stored count, so they add')} nothing.` : null,
    g.key === 'Y1' ? 'Clients signed in those weeks only; the weekly dial counts every signed client and strategic partner.' : null,
    g.key === 'Y1' && toDate.year_end?.lives_to_date != null ? `The file ends ${toDate.year_end.quarter} at ${gaugeNumber(toDate.year_end.lives_to_date)} covered lives.` : null,
  ];
}

// One row of gauges: the dials that draw in a grid as wide as their count, the rest as lines; never an empty grid.
function GaugeRow({ name, label, gauges, settings, compact, when, labelOf, factsOf, underOf = () => null, onImport = null }) {
  const all = gauges.map(g => ({ g, d: dialOf(g, settings) }));
  const drawn = all.filter(x => draws(x.d.state, x.g)), rest = all.filter(x => !draws(x.d.state, x.g)), n = drawn.length;
  return (
    <>
      {n > 0 && (
        <div className="tg-dials" role="list" aria-label={`Gauges, ${label}`} data-dials={name} style={{ '--tg-6': Math.min(n, 6), '--tg-3': Math.min(n, 3), '--tg-2': Math.min(n, 2) }}>
          {drawn.map(({ g }) => <Dial key={g.key} g={g} settings={settings} label={labelOf(g)} compact={compact} facts={factsOf(g)} under={underOf(g)} />)}
        </div>
      )}
      {rest.length > 0 && (
        <ul className="tg-ny" aria-label={`Not yet, ${label}`} data-not-yet={name}>
          {rest.map(({ g, d }) => (
            <li key={g.key} data-not-yet-row={g.key} data-dial={d.state}>
              <span data-not-yet-text>{labelOf(g)} · {notYetWord(g, d, when)}{d.state === 'no-list' && g.text === NO_LIST && onImport && <> · <button type="button" className="ui-link" data-import-list onClick={onImport}>Import ▸</button></>}</span>
              <DialInfo label={`About ${g.label}`} lines={factsOf(g)} compact={compact} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// monday = GET goals/weekly-targets/monday's body: this_week (to date) over the closed week it reports, and to_date.
export default function TargetsStrip({ monday, error, onType = null }) {
  const compact = useMediaQuery('(max-width: 899px)');
  const data = monday?.this_week || null, s = monday?.settings, year = monday?.to_date || null;
  const t = data?.target;
  const planned = !!t && phaseOf(t) === 'plan', when = { planned, starts: year?.plan?.starts || null };
  const onImport = monday?.can_decide ? onType : null;
  const last = new Map((monday?.gauges || []).map(g => [g.key, g]));
  const about = data ? [
    `Green from ${s.green_pct} % of the target · amber from ${s.amber_pct} % · red under it. The tick on each ring is the green line.`,
    t ? `This week’s targets: ${t.label}${t.phase ? ` · ${t.phase}` : ''}.` : !monday.target ? 'No target row for this week or the last. The weekly targets come in on Settings › Plan.' : 'No target is set for this week.',
    `Last week is the closed week of ${weekWord(monday.week_start)} as written.`,
    year && planned ? '2027 to date sums the weeks that carry a target in the file.' : null,
    [...data.gauges, ...(year?.gauges || [])].some(g => g.basis_unmatched) ? BASIS_FOOTNOTE : null,
  ] : [];
  return (
    <section data-targets-strip={data ? data.week_start : 'loading'} aria-label="2027 targets" style={{ minWidth: 0 }}>
      <SectionHead title="2027 targets" scope={data
        ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span data-targets-scope>week of {weekWord(data.week_start)} · to date</span><DialInfo label="About the 2027 targets" lines={['2027 targets', ...about]} compact={compact} /></span>
        : error ? null : 'Loading…'} />
      {error && <ErrorNote message={error} />}
      {data && (
        <div className="tg-box" data-targets-box>
          <GaugeRow name="week" label={`week of ${weekWord(data.week_start)}`} gauges={data.gauges} settings={s} compact={compact} when={when} onImport={onImport}
            labelOf={g => GAUGE_SHORT[g.key]} factsOf={g => weekFacts(g, { last: last.get(g.key), settings: s, measures: data.measures, onType: monday.can_decide ? onType : null })} />
          {year && planned && (
            <>
              <h3 className="tg-sub">2027 to date</h3>
              <GaugeRow name="year" label="2027 to date" gauges={year.gauges} settings={s} compact={compact} when={when} onImport={onImport}
                labelOf={g => g.short} factsOf={g => yearFacts(g, year)} underOf={g => (g.key === 'Y1' && year.year_end?.lives_to_date != null ? yearEndLine(year.year_end) : null)} />
              {year.quarter?.lives_to_date != null && <p className="tg-q" data-targets-quarter>{quarterLine(year.quarter)}</p>}
            </>
          )}
          {year && !planned && when.starts && <p className="tg-q tg-starts" data-year-starts>{startsLine(year.plan)}</p>}
        </div>
      )}
    </section>
  );
}
