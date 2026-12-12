import { KIT2 } from '../../../ui/tokens';
import { SectionHead } from '../../../ui/kit2';
import { ErrorNote } from './goalsUi';
import { gaugeNumber, gaugeFigure, gaugeBase, colourWord, qualifiedLine, basisLine, NO_TARGET, BASIS_FOOTNOTE } from '../../../utils/weeklyTargets';

// scorecard-2027-v1 Stage 2 (S3a) - Home › Overview's "2027 targets" strip: the kit's KPI strip (an outlined box, a
// hairline between cells, a gauge track in the gauge's colour), six gauges for this week to date with the closed week
// under each. Every figure is GET goals/weekly-targets/monday's - the read HomeView shares with the Monday panel; this
// file only formats. Colours keep K21's meanings (green good · amber gap · red miss) and always stand beside their word.
const MONO = "'Geist Mono', ui-monospace, monospace";
export const GAUGE_INK = { green: KIT2.good, amber: KIT2.gap, red: KIT2.bad, grey: KIT2.muted, none: KIT2.muted };
const ALSO = ['replies', 'accounts_touched', 'linkedin_tasks', 'lives_signed'];
const CSS = `
.tg-strip{display:grid;border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;overflow:hidden;color:${KIT2.text};margin-top:14px}
.tg-cell{padding:16px 18px;min-width:0;box-sizing:border-box}
.tg-trk{position:relative;height:6px;border-radius:2px;background:${KIT2.ground};box-shadow:inset 0 0 0 1px ${KIT2.trackEdge};margin-bottom:14px}
.tg-fill{position:absolute;left:0;top:0;bottom:0;border-radius:2px}
.tg-mark{position:absolute;top:-3px;bottom:-3px;width:1px;background:${KIT2.muted}}
.tg-rule{height:1px;margin:2px 0 17px;background:repeating-linear-gradient(90deg,${KIT2.line} 0 4px,transparent 4px 8px)}
.tg-n{font:600 28px 'Geist',ui-sans-serif,system-ui,sans-serif;letter-spacing:-.03em;line-height:1;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.tg-n--words{font-size:17px;letter-spacing:-.01em;line-height:28px}
.tg-l{font:600 14.5px 'Geist',ui-sans-serif,system-ui,sans-serif;margin-top:12px}
.tg-s{font:400 12.5px ${MONO};color:${KIT2.muted};margin-top:5px;line-height:1.5;overflow-wrap:anywhere}
.tg-d{font:400 12.5px ${MONO};margin-top:4px;line-height:1.5;overflow-wrap:anywhere}
.tg-foot{font:400 12.5px ${MONO};color:${KIT2.muted};line-height:1.5;margin:10px 0 0;overflow-wrap:anywhere}
@media (min-width:1280px){.tg-strip{grid-template-columns:repeat(6,minmax(0,1fr))}.tg-cell{border-right:1px solid ${KIT2.hairline}}.tg-cell:nth-child(6n){border-right:0}}
@media (min-width:700px) and (max-width:1279px){.tg-strip{grid-template-columns:repeat(3,minmax(0,1fr))}.tg-cell{border-right:1px solid ${KIT2.hairline}}.tg-cell:nth-child(3n){border-right:0}.tg-cell:nth-child(n+4){border-top:1px solid ${KIT2.hairline}}}
@media (max-width:699px){.tg-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.tg-cell{border-right:1px solid ${KIT2.hairline};padding:14px}.tg-cell:nth-child(2n){border-right:0}.tg-cell:nth-child(n+3){border-top:1px solid ${KIT2.hairline}}}
`;
if (typeof document !== 'undefined' && !document.getElementById('targets-strip-css')) {
  const el = document.createElement('style');
  el.id = 'targets-strip-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
const weekWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
// What stands beside the big number: "/ target · n % · word", that no target is set, or - for a target cut on a basis
// Prospector does not measure - the target and that it is not read against.
export const againstTarget = g => (g.basis_unmatched ? basisLine(g) : g.target == null ? (g.actual == null ? null : NO_TARGET) : [`/ ${gaugeNumber(g.target)}`, g.pct == null ? null : `${g.pct} %`, colourWord(g)].filter(Boolean).join(' · '));
const share = (n, of) => Math.max(0, Math.min(100, (Number(n) / Number(of)) * 100));
export const capacityLine = (g, s) => `${gaugeNumber(g.actual)} of ${gaugeNumber(g.cap)} · week's capacity (${gaugeNumber(g.cap / (s.people_sending * 5))} a day × ${gaugeNumber(s.people_sending)} senders × 5)`;
// The track under a tile: null = the dotted rule (no target, or nothing to count); a target = the fill in the gauge's
// colour with the mark at the green share (grey = an empty track); Emails with no target fills against the week's
// capacity in the accent, with no mark.
export function trackOf(g, s) {
  if (g.target == null) return g.key === 'G3' && g.actual != null && g.cap > 0 ? { fill: share(g.actual, g.cap), ink: KIT2.accent, mark: null, label: capacityLine(g, s) } : null;
  if (g.colour === 'none') return null;
  return { fill: g.colour === 'grey' ? 0 : share(g.actual, g.target), ink: GAUGE_INK[g.colour], mark: Math.min(100, s.green_pct), label: againstTarget(g) };
}

function Cell({ g, last, settings }) {
  const words = g.actual == null;
  const track = trackOf(g, settings), capacity = track && g.target == null;
  const base = gaugeBase(g, capacity), under = g.key === 'G2' ? qualifiedLine(g) : null, against = againstTarget(g);
  return (
    <div className="tg-cell" role="listitem" data-gauge={g.key} data-colour={g.colour} title={g.source}>
      {track ? (
        <div className="tg-trk" role="img" aria-label={track.label} data-gauge-track data-fill={Math.round(track.fill)} data-mark={track.mark ?? 'none'}>
          <span className="tg-fill" style={{ width: `${track.fill}%`, background: track.ink }} />
          {track.mark != null && <span className="tg-mark" style={track.mark >= 100 ? { right: 0 } : { left: `${track.mark}%` }} />}
        </div>
      ) : <div className="tg-rule" data-gauge-rule aria-hidden="true" />}
      <div className={words ? 'tg-n tg-n--words' : 'tg-n'} style={words && g.text && g.text !== NO_TARGET ? { color: KIT2.gap } : undefined} data-gauge-actual>{words ? (g.text && g.text !== NO_TARGET ? g.text : '—') : gaugeNumber(g.actual)}</div>
      <div className="tg-l">{g.label}</div>
      {capacity && <div className="tg-s" data-gauge-capacity>{track.label}</div>}
      {against && <div className="tg-s" style={g.target == null ? undefined : { color: GAUGE_INK[g.colour] }} data-gauge-target data-basis={g.basis_unmatched ? 'unmatched' : undefined}>{against}</div>}
      {base && <div className="tg-s" data-gauge-base>{base}</div>}
      {under && <div className="tg-s" data-gauge-under>{under}</div>}
      {last && <div className="tg-d" style={{ color: last.target == null ? KIT2.muted : GAUGE_INK[last.colour] }} data-gauge-last>last week {gaugeFigure(last)}{colourWord(last) ? ` · ${colourWord(last)}` : ''}</div>}
    </div>
  );
}

// monday = GET goals/weekly-targets/monday's body: this_week (to date) over the closed week it reports.
export default function TargetsStrip({ monday, error }) {
  const data = monday ? { ...monday.this_week, last: monday } : null;
  const t = data?.target, s = monday?.settings;
  const scope = data ? [`week of ${weekWord(data.week_start)}`, 'to date', t ? `targets: ${t.label}${t.phase ? ` · ${t.phase}` : ''}` : NO_TARGET].join(' · ') : error ? null : 'Loading…';
  const last = new Map((data?.last?.gauges || []).map(g => [g.key, g]));
  const also = data ? ALSO.map(m => data.measures.find(x => x.measure === m)).filter(Boolean) : [];
  return (
    <section data-targets-strip={data ? data.week_start : 'loading'} aria-label="2027 targets" style={{ minWidth: 0 }}>
      <SectionHead title="2027 targets" scope={scope} />
      {error && <ErrorNote message={error} />}
      {data && (
        <>
          <div className="tg-strip" role="list" aria-label={`The six gauges, week of ${weekWord(data.week_start)}`}>
            {data.gauges.map(g => <Cell key={g.key} g={g} last={last.get(g.key)} settings={s} />)}
          </div>
          <p className="tg-foot" data-targets-also>Also this week: {also.map(m => `${m.label} ${m.value == null ? m.text || '—' : gaugeNumber(m.value)}`).join(' · ')}</p>
          {!t && !data.last?.target && <p className="tg-foot" data-targets-empty>No target row for this week or the last. The weekly targets come in on Settings › Plan.</p>}
          {data.gauges.some(g => g.basis_unmatched) && <p className="tg-foot" data-targets-basis>{BASIS_FOOTNOTE}</p>}
          <p className="tg-foot" data-targets-rule>Green from {s.green_pct} % of the week's target · amber from {s.amber_pct} % · red under it. Last week is the closed week of {weekWord(data.last.week_start)} as written.</p>
        </>
      )}
    </section>
  );
}
