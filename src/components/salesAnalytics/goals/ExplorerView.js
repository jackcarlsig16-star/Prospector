import { useState, useEffect, useRef, useMemo } from 'react';
import useMediaQuery from '../../../utils/useMediaQuery';
import { SA } from '../theme';
import { KIT2 } from '../../../ui/tokens';
import { FadedLine, K2Seg, K2Button } from '../../../ui/kit2';
import { LAYERS, LAYER_IDS, BREAKDOWNS, MODES, BAND } from '../../../constants/explorerLayers';
import { goalsApi } from './goalsApi';
import { exportWidgetCsv } from '../exportCsv';
import { numStyle, ErrorNote } from './goalsUi';
import { DEFAULTS, readPrefs, writePrefs, savedState, viewPatch, membersModel, fmtValue, heightPx, scales, niceMax, ticks, geometry, bucketAt, labelEvery, csvOf } from './explorerModel';
import { ViewMenu, MeasureMenu, Glyph } from './ExplorerMenus';
import ExplorerMembers, { MembersTable, Name } from './ExplorerMembers';
import { EX } from './explorerCss';

// dashboard-v3 Stage 3 (E) - the Explorer: one chart over GET goals/explorer (every number the route's; this file draws
// and formats). explorer-card-rev-v1 (Board 6): two rows of controls. WHO Team · Members comes first; Team = the
// MEASURES (square tags: a square = a count on the left axis as columns, a dash = a rate on the right axis as a line;
// a colour on this card is always a measure, never a person); Members = ExplorerMembers (one measure, Alone · Over the
// team). VIEW ▾ holds Show · By · Height · Break down the team by (Mailbox · Sequence · Cohort open as a TABLE, never
// lines) · Saved views · Save this view… · Download (PNG via html2canvas from the CDN + the CSV); the last two are
// Members', a Viewer sees neither. This period shaded; hover = a card with every ON series' value; click = pin.
// Threshold band behind a delivery layer: good < 2 %, concerning ≥ 5 %. No card round it: a faded line under the title.
const HTML2CANVAS = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const WHO = [['team', 'Team'], ['members', 'Members']];
const GRID = EX.grid, SHADE = EX.shade, SURFACE = '#1E242C';
function loadHtml2canvas() {
  if (window.html2canvas) return Promise.resolve(window.html2canvas);
  return new Promise((resolve, reject) => { const s = document.createElement('script'); s.src = HTML2CANVAS; s.onload = () => resolve(window.html2canvas); s.onerror = () => reject(new Error('Could not load the screenshot library')); document.head.appendChild(s); });
}

// visitor-trend-v1 R6 - two props, both default off so the Explorer draws exactly as before: stacked = the count columns
// stack in one column per bucket (the left axis tops out at the tallest stack); countLine = a count series flagged
// { line: true } draws as a line on the right axis with count ticks instead of a column (Apollo's rolling 7-day visits
// beside the companies identified - a line never reads as "visits that day").
// weekly-funnel-v1 W6 - the Scorecard's expanded row draws on the same chart: a series flagged { goal: true } is the
// week goals, a dotted segment across each week that has one (no dots, no end label); hollowCurrent draws the point of
// the current bucket hollow (it is to date, not a finished week) and a series' end_note rides its end label.
export function Chart({ data, show, height, hover, pinned, onHover, onPin, stacked = false, countLine = false, hollowCurrent = false, surface = SURFACE }) {
  const n = data.labels.length;
  const H = heightPx(height);
  const g = geometry(n, H);
  const lineCounts = countLine ? data.series.filter(s => s.kind === 'count' && s.line) : [];
  const plain = data.series.filter(s => !lineCounts.includes(s));
  const sc = scales(plain);
  const counts = plain.filter(s => s.kind === 'count'), rates = plain.filter(s => s.kind === 'rate');
  const asColumns = show === 'columns' ? plain : counts;
  if (stacked && asColumns.length > 1) sc.maxCount = niceMax(Math.max(0, ...data.labels.map((l, i) => asColumns.reduce((t, s) => t + (s.values[i] || 0), 0))));
  if (lineCounts.length) { sc.hasRates = true; sc.maxRate = niceMax(Math.max(0, ...lineCounts.flatMap(s => s.values.filter(v => v != null)))); }
  const rightFmt = lineCounts.length ? v => Number(v).toLocaleString('en-US') : v => `${Math.round(v * 100)}%`;
  const asLines = [...(show === 'columns' ? [] : rates), ...lineCounts];
  const yOf = s => (v => (s.kind === 'count' && !s.line ? g.yCount(v, sc.maxCount) : g.yRate(v, sc.maxRate)));
  const cw = Math.min(g.maxColumn, (g.slot * 0.8) / Math.max(1, stacked ? 1 : asColumns.length));
  const stackBase = (k, i) => asColumns.slice(0, k).reduce((t, s) => t + (s.values[i] || 0), 0);
  const band = data.series.some(s => LAYERS[s.layer]?.band) && sc.hasRates && !lineCounts.length;
  const every = labelEvery(n);
  const active = pinned ?? hover;
  const svgRef = useRef(null);
  const toIndex = e => { const r = svgRef.current.getBoundingClientRect(); return bucketAt(((e.clientX - r.left) / r.width) * g.W, g, n); };
  return (
    <svg ref={svgRef} width="100%" viewBox={`0 0 ${g.W} ${H}`} style={{ display: 'block', cursor: 'crosshair' }} role="img" aria-label={data.label || `Explorer: ${data.series.map(s => s.label).join(', ')} by ${data.by}`}
      data-explorer-chart onMouseMove={e => onHover(toIndex(e))} onMouseLeave={() => onHover(null)} onClick={e => { const i = toIndex(e); if (i != null) onPin(pinned === i ? null : i); }}>
      {band && <>
        <rect x={g.x0} y={g.yRate(Math.min(BAND.good, sc.maxRate), sc.maxRate)} width={g.plotW} height={g.y0 - g.yRate(Math.min(BAND.good, sc.maxRate), sc.maxRate)} fill="rgba(61,214,140,.08)" data-band="good" />
        {sc.maxRate > BAND.concerning && <rect x={g.x0} y={g.padT} width={g.plotW} height={g.yRate(BAND.concerning, sc.maxRate) - g.padT} fill="rgba(255,120,120,.08)" data-band="concerning" />}
      </>}
      {data.labels.map((l, i) => (l.current || i === active) && <rect key={`s${i}`} x={g.x0 + i * g.slot} y={g.padT} width={g.slot} height={g.plotH} fill={i === active && !l.current ? GRID : SHADE} data-shade={l.current ? 'current' : 'active'} />)}
      {ticks(1).map((t, i) => { const y = g.padT + g.plotH - t * g.plotH; return (
        <g key={i}>
          <line x1={g.x0} x2={g.x0 + g.plotW} y1={y} y2={y} stroke={GRID} />
          {sc.hasCounts && <text x={g.x0 - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#6B7480">{Math.round(t * sc.maxCount).toLocaleString('en-US')}</text>}
          {sc.hasRates && <text x={g.x0 + g.plotW + 6} y={y + 3} fontSize="10" fill="#6B7480">{rightFmt(t * sc.maxRate)}</text>}
        </g>); })}
      {asColumns.map((s, k) => s.values.map((v, i) => v == null ? null : stacked ? (
        <rect key={`${k}-${i}`} x={g.x0 + i * g.slot + (g.slot - cw) / 2} y={yOf(s)(stackBase(k, i) + v)} width={Math.max(1, cw - 1)} height={Math.max(0, yOf(s)(stackBase(k, i)) - yOf(s)(stackBase(k, i) + v))} fill={s.color} fillOpacity=".7" rx={k === asColumns.length - 1 ? 2 : 0} data-col={s.layer} data-stack={k} />
      ) : (
        <rect key={`${k}-${i}`} x={g.x0 + i * g.slot + (g.slot - cw * asColumns.length) / 2 + k * cw} y={yOf(s)(v)} width={Math.max(1, cw - 1)} height={Math.max(0, g.y0 - yOf(s)(v))} fill={s.color} fillOpacity=".55" rx="2" data-col={s.layer} />
      )))}
      {asLines.map((s, k) => {
        const pts = s.values.map((v, i) => (v == null ? null : [g.center(i), yOf(s)(v)]));
        let d = '', on = false;
        pts.forEach(p => { if (!p) { on = false; return; } d += `${on ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)} `; on = true; });
        const lastI = s.values.map((v, i) => (v == null ? -1 : i)).filter(i => i >= 0).pop();
        if (s.goal) return <g key={`l${k}`} data-goal-line>{pts.map((p, i) => p && <line key={i} x1={p[0] - g.slot / 2} x2={p[0] + g.slot / 2} y1={p[1]} y2={p[1]} stroke={s.color} strokeWidth="1.5" strokeDasharray="2 4" />)}</g>;
        const hollow = i => hollowCurrent && data.labels[i].current;
        return (
          <g key={`l${k}`} data-line={s.layer}>
            <path d={d} fill="none" stroke={s.color} strokeWidth="2" />
            {pts.map((p, i) => p && (hollow(i) ? <circle key={i} data-point="current" cx={p[0]} cy={p[1]} r="3.6" fill={surface} stroke={s.color} strokeWidth="2" /> : <circle key={i} cx={p[0]} cy={p[1]} r="2.6" fill={s.color} />))}
            {lastI != null && lastI >= 0 && <text x={g.center(lastI) + 8} y={pts[lastI][1] + 3} fontSize="10.5" fontWeight="600" fill={s.color} data-end-label={s.layer} {...(s.end_note && data.labels[lastI].current ? { textAnchor: 'end', x: g.center(lastI) - 8, y: pts[lastI][1] + (pts[lastI - 1] && pts[lastI - 1][1] < pts[lastI][1] ? 16 : -8) } : {})}>{fmtValue(s.line ? 'count' : 'rate', s.values[lastI])}{s.end_note && data.labels[lastI].current ? ` · ${s.end_note}` : ''}</text>}
          </g>
        );
      })}
      {data.labels.map((l, i) => (i % every === 0 || i === n - 1) && <text key={`t${i}`} x={g.center(i)} y={H - 7} textAnchor="middle" fontSize="10.5" fill="#A8B2C0">{l.label}</text>)}
      {pinned != null && <line x1={g.center(pinned)} x2={g.center(pinned)} y1={g.padT} y2={g.y0} stroke="#E9ECF0" strokeDasharray="3 3" data-pin-line />}
    </svg>
  );
}

export function HoverCard({ data, index, pinned, geom }) {
  const l = data.labels[index];
  const left = Math.min(92, Math.max(0, ((geom.center(index) - geom.padL) / geom.plotW) * 100));
  return (
    <div data-hover-card={pinned ? 'pinned' : 'hover'} role={pinned ? 'status' : undefined} style={{ position: 'absolute', top: 8, left: `${left}%`, transform: left > 60 ? 'translateX(-100%)' : 'none', zIndex: 3, minWidth: 180, padding: '8px 10px', borderRadius: 8, background: SA.surface2, border: `1px solid ${SA.borderStrong}`, boxShadow: '0 8px 24px rgba(0,0,0,.4)', fontSize: 12, pointerEvents: 'none' }}>
      <div style={{ fontWeight: 600, color: SA.text, marginBottom: 4 }}>{data.by === 'day' ? l.label : `Week of ${l.label}`}{l.current ? ' · this ' + data.by : ''}{pinned ? ' · pinned' : ''}</div>
      {data.series.map(s => (
        <div key={`${s.layer}:${s.split_key}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, color: SA.soft }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i aria-hidden="true" style={{ width: 8, height: s.kind === 'count' ? 8 : 2, borderRadius: 2, background: s.color, display: 'inline-block' }} />{s.label}</span>
          <span style={{ ...numStyle, color: SA.text }}>{fmtValue(s.kind, s.values[index])}</span>
        </div>
      ))}
    </div>
  );
}

export default function ExplorerView({ businessId, canEdit, context = 'home', defaults = DEFAULTS }) {
  const phone = useMediaQuery('(max-width: 760px)');
  const [state, setState] = useState(() => readPrefs(context, defaults));
  const { layers, show, by, split, height, measure } = state;
  const set = patch => setState(s => ({ ...s, ...patch }));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [hover, setHover] = useState(null);
  const [pinned, setPinned] = useState(null);
  const [views, setViews] = useState([]);
  const [menu, setMenu] = useState(null);
  const [member, setMember] = useState(null);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const shotRef = useRef(null);
  const viewRef = useRef(null);
  const measureRef = useRef(null);
  const members = split === 'person';
  const mode = phone ? 'over' : state.mode;
  const asked = members ? measure : layers.join(',');
  useEffect(() => { writePrefs(context, state); }, [context, state]);
  useEffect(() => {
    let live = true;
    setError('');
    goalsApi.explorer(businessId, { layers: asked, by, split }).then(d => { if (live) { setData(d); setPinned(null); } }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [businessId, asked, by, split]);
  useEffect(() => { goalsApi.explorerViews(businessId).then(setViews).catch(() => setViews([])); }, [businessId]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t); }, [toast]);

  // The read on screen answers the question asked: a Who switch never draws the last read in the new shape.
  const ready = data && data.split === split && (!members || data.layers[0] === measure) ? data : null;
  const model = useMemo(() => (ready && members ? membersModel(ready, measure) : null), [ready, members, measure]);
  const geom = useMemo(() => (ready ? geometry(ready.labels.length, heightPx(height)) : null), [ready, height]);
  const toggleLayer = id => set({ layers: layers.includes(id) ? (layers.length > 1 ? layers.filter(l => l !== id) : layers) : [...layers, id] });
  const picked = model ? (model.members.some(m => m.key === member) ? member : model.opensOn) : null;
  const solo = model && model.members.some(m => m.key === member) ? member : null;
  const closeMenu = (refocus, ref) => { setMenu(null); if (refocus) ref.current?.focus(); };
  const applyView = v => { set(viewPatch(v.state, defaults)); setMember(null); setToast(`View "${v.name}" applied`); };
  const saveView = async typed => {
    const name = typed || `Explorer ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
    setBusy('save');
    try { const r = await goalsApi.saveExplorerView(businessId, { name, state: savedState(state) }); setViews(r.views); setToast(`Saved "${name}"`); return true; }
    catch (err) { setToast(err.message); return false; } finally { setBusy(''); }
  };
  const deleteView = async v => { try { setViews(await goalsApi.deleteExplorerView(businessId, v.id)); } catch (err) { setToast(err.message); } };
  const download = async () => {
    if (!ready) return;
    setBusy('download');
    try {
      const { rows, columns } = csvOf(ready);
      exportWidgetCsv('explorer', rows, columns);
      if (shotRef.current) {
        const h2c = await loadHtml2canvas();
        const canvas = await h2c(shotRef.current, { backgroundColor: KIT2.ground, scale: 2, useCORS: true, logging: false });
        const a = document.createElement('a'); a.download = `explorer-${ready.from}-${ready.to}.png`; a.href = canvas.toDataURL('image/png'); a.click();
      }
      setToast('PNG and CSV downloading');
    } catch (err) { setToast(err.message); } finally { setBusy(''); }
  };
  const active = pinned ?? hover;
  const breakdown = BREAKDOWNS.find(([id]) => id === split);
  const scope = ['8 weeks + this week', members ? LAYERS[measure].label : breakdown ? `Team by ${breakdown[1].toLowerCase()}` : 'Team', data?.cached_at ? 'cached' : null].filter(Boolean).join(' · ');
  const measureButton = (
    <K2Button ref={measureRef} aria-haspopup="listbox" aria-expanded={menu === 'measure'} aria-label={`Measure: ${LAYERS[measure].label}`} data-measure-pick={measure} onClick={() => setMenu(m => (m === 'measure' ? null : 'measure'))}>
      <Glyph id={measure} color={KIT2.muted} />{LAYERS[measure].label} ▾
    </K2Button>
  );
  const table = (
    <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label={breakdown ? `Team by ${breakdown[1].toLowerCase()}, a table` : 'Team, a table'}>
      <table className="ex-t" data-explorer-table={breakdown ? split : 'team'}>
        <thead><tr><th scope="col">{by === 'day' ? 'Day' : 'Week of'}</th>{ready?.series.map(s => <th key={`${s.layer}:${s.split_key}`} scope="col">{s.label}</th>)}</tr></thead>
        <tbody>
          {ready?.labels.map((l, i) => (
            <tr key={l.key} data-current={l.current || undefined} style={l.current ? { background: SHADE } : undefined}>
              <td>{l.label}{l.current ? ` · this ${ready.by}` : ''}</td>
              {ready.series.map(s => <td key={`${s.layer}:${s.split_key}`} data-cell={`${s.layer}:${s.split_key}:${l.key}`}>{fmtValue(s.kind, s.values[i])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section ref={shotRef} aria-labelledby="h-explorer" data-explorer={context} data-explorer-state={`${show}|${by}|${split}|${height}`} data-explorer-who={members ? `members|${mode}` : 'team'} style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, position: 'relative', color: KIT2.text }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', paddingBottom: 8 }}>
          <h2 id="h-explorer" style={{ margin: 0, fontSize: 15, fontWeight: 600, color: KIT2.text }}>Explorer</h2>
          <span className="ex-mono" data-explorer-scope>{scope}</span>
        </div>
        <FadedLine />
      </div>
      <div className="ex-ctl no-print" data-html2canvas-ignore="true" data-explorer-controls>
        {!phone && <span className="ex-gl" aria-hidden="true">Who</span>}
        <span className="ex-who"><K2Seg label="Who" items={WHO} value={members ? 'members' : 'team'} onChange={v => set({ split: v === 'members' ? 'person' : 'team' })} /></span>
        {members && !phone && <K2Seg label="Members position" items={MODES} value={mode} onChange={v => { set({ mode: v }); setMember(null); }} />}
        {members && !phone && <><span className="ex-gl" aria-hidden="true">Measure</span>{measureButton}</>}
        {!phone && <span style={{ flex: 1 }} />}
        <K2Button ref={viewRef} aria-haspopup="dialog" aria-expanded={menu === 'view'} onClick={() => setMenu(m => (m === 'view' ? null : 'view'))}>View ▾</K2Button>
      </div>
      {members ? (
        <div className="ex-ctl" role="group" aria-label="Members" data-explorer-members style={{ gap: 6 }}>
          {(model?.members || []).map(m => <button key={m.key} type="button" className="ex-mc" data-member-chip={m.key} aria-pressed={mode === 'alone' ? !solo || solo === m.key : picked === m.key} onClick={() => setMember(mode === 'alone' && solo === m.key ? null : m.key)}><Name m={m} you /></button>)}
          {phone && measureButton}
          {!phone && mode === 'alone' && model && <span className="ex-mono" style={{ marginLeft: 6 }}>{solo ? 'click it again to show everyone' : 'click a member to show only theirs'}</span>}
        </div>
      ) : (
        <div className="ex-ctl" role="group" aria-label="Measures" style={{ gap: 6 }}>
          {!phone && <span className="ex-gl" aria-hidden="true" style={{ marginRight: 4 }}>Measures</span>}
          {LAYER_IDS.map(id => {
            const L = LAYERS[id];
            const note = data?.notes?.[id] || L.sub;
            return <button key={id} type="button" className="ex-ly" data-layer-chip={id} aria-pressed={layers.includes(id)} title={`${layers.includes(id) ? 'Hide' : 'Show'} ${L.label}`} onClick={() => toggleLayer(id)}><Glyph id={id} color={L.color} />{L.label}{note && <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>{note}</span>}</button>;
          })}
        </div>
      )}
      {menu === 'view' && <ViewMenu anchorRef={viewRef} onClose={r => closeMenu(r, viewRef)} phone={phone} state={state} set={set} views={views} canEdit={canEdit} canDownload={!!ready} busy={busy} onApply={applyView} onDelete={deleteView} onSave={saveView} onDownload={download} />}
      {menu === 'measure' && <MeasureMenu anchorRef={measureRef} onClose={r => closeMenu(r, measureRef)} phone={phone} value={measure} notes={data?.notes} onPick={id => set({ measure: id })} />}
      {error && <ErrorNote message={error} />}
      {ready && model && (show === 'table' ? <MembersTable data={ready} model={model} /> : <ExplorerMembers data={ready} model={model} mode={mode} picked={picked} solo={solo} onPick={setMember} height={height} phone={phone} />)}
      {ready && breakdown && (
        <>
          <div className="ex-mono" data-breakdown={split}>Team by {breakdown[1].toLowerCase()} · a table, one column per {breakdown[1].toLowerCase()} · <button type="button" className="ui-link" onClick={() => set({ split: 'team' })}>Back to the chart</button></div>
          {table}
        </>
      )}
      {ready && !members && !breakdown && show !== 'table' && (
        <div style={{ position: 'relative', minWidth: 0, ...(phone ? { overflowX: 'auto' } : {}) }} {...(phone ? { tabIndex: 0, role: 'region', 'aria-label': 'Chart (scrolls sideways)' } : {})}>
          <div style={phone ? { minWidth: 720 } : undefined}>
            <Chart data={ready} show={show} height={height} hover={hover} pinned={pinned} onHover={setHover} onPin={setPinned} surface={KIT2.ground} />
          </div>
          {active != null && geom && <HoverCard data={ready} index={active} pinned={pinned != null} geom={geom} />}
        </div>
      )}
      {ready && !members && !breakdown && show === 'table' && table}
      {!ready && !error && <div style={{ height: heightPx(height), display: 'flex', alignItems: 'center', justifyContent: 'center', color: SA.muted, fontSize: 13 }}>Loading…</div>}
      {!members && (
        <div className="ex-mono" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>{breakdown || show === 'table' ? `This ${by} is shaded and to date.` : `Columns = a count, left axis. Lines = a rate, right axis. Hover a ${by} for every measure's value; click to pin it. The shaded ${by} is to date.`}</span>
          <span>{ready ? `${ready.labels.length} ${ready.by}s · ${ready.from} – ${ready.to}` : ''}</span>
        </div>
      )}
      {toast && <div role="status" style={{ position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)', padding: '8px 14px', borderRadius: 10, background: SA.surface2, border: `1px solid ${SA.border}`, fontSize: 13, color: SA.text, zIndex: 4 }}>{toast}</div>}
    </section>
  );
}
