import { useState, useEffect } from 'react';
import { KIT2 } from '../../../ui/tokens';
import { SectionHead, K2Button } from '../../../ui/kit2';
import { say } from '../../../ui/overlay/Toast';
import { goalsApi } from './goalsApi';
import { ErrorNote } from './goalsUi';
import { GAUGE_INK } from './Dial';
import { gaugeFigure, gaugeNumber, colourWord, COLOUR_WORD } from '../../../utils/weeklyTargets';
import { engineFigure, NO_BOTTLENECK, NO_BOTTLENECK_NO_TARGET, NO_DECISION } from '../../../utils/mondayReport';

// scorecard-2027-v1 Stage 3 (S5) + dashboard-rev-v1 D5 - Home › Overview's "This week vs target" panel, under the
// 2027 targets: the closed week's gauges in one line, meetings by engine against the engine-target rows, the
// bottleneck with the gauges red weeks running, and at the foot the one decision - a single button until the owner
// types it (Undo on the toast), then the line. Every figure is GET
// goals/weekly-targets/monday's - the read HomeView shares with the 2027 targets strip; this file only formats.
const MONO = "'Geist Mono', ui-monospace, monospace";
const DECISION_MAX = 500;
const CSS = `
.mp-grid{display:grid;border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;overflow:hidden;color:${KIT2.text};margin-top:14px}
.mp-cell{padding:16px 18px;min-width:0;box-sizing:border-box}
.mp-h{font:600 14.5px 'Geist',ui-sans-serif,system-ui,sans-serif;margin:0 0 10px}
.mp-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid ${KIT2.hairline};font:400 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif}
.mp-row:first-of-type{border-top:0}
.mp-n{font-variant-numeric:tabular-nums;white-space:nowrap}
.mp-s{font:400 12.5px ${MONO};color:${KIT2.muted};line-height:1.5;overflow-wrap:anywhere;margin:4px 0 0}
.mp-big{font:600 17px 'Geist',ui-sans-serif,system-ui,sans-serif;line-height:1.35;overflow-wrap:anywhere;margin:0}
.mp-input{width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border-radius:10px;border:1px solid ${KIT2.line};background:transparent;color:${KIT2.text};font:400 14px 'Geist',ui-sans-serif,system-ui,sans-serif}
.mp-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.mp-foot{display:flex;align-items:baseline;gap:8px 14px;flex-wrap:wrap;margin-top:12px}
.mp-foot form{flex:1 1 320px;min-width:0}
@media (min-width:1000px){.mp-grid{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}.mp-cell{border-right:1px solid ${KIT2.hairline}}.mp-cell:last-child{border-right:0}}
@media (max-width:999px){.mp-grid{grid-template-columns:minmax(0,1fr)}.mp-cell{border-top:1px solid ${KIT2.hairline}}.mp-cell:first-child{border-top:0}}
`;
if (typeof document !== 'undefined' && !document.getElementById('monday-panel-css')) {
  const el = document.createElement('style');
  el.id = 'monday-panel-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
const weekWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export default function MondayPanel({ businessId, monday: data, error: readError, reload: load }) {
  const [saveError, setSaveError] = useState('');
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(null); setSaveError(''); }, [businessId]);
  const error = saveError || readError;

  const save = async () => {
    setBusy(true); setSaveError('');
    try {
      const r = await goalsApi.saveDecision(businessId, { week: data.week_start, text: draft });
      setDraft(null);
      await load();
      if (r.applied) say({ text: r.decision.decision_text ? 'Decision saved' : 'Decision cleared', undo: async () => { await goalsApi.undoWeeklyImport(businessId, r.event.id); await load(); } });
    } catch (e) { setSaveError(e.message); }
    finally { setBusy(false); }
  };

  const scope = data ? [`week of ${weekWord(data.week_start)}`, data.closed ? 'closed' : 'to date', data.target ? `targets: ${data.target.label}${data.target.phase ? ` · ${data.target.phase}` : ''}` : null].filter(Boolean).join(' · ') : error ? null : 'Loading…';
  const d = data?.decision;
  return (
    <section data-monday-panel={data ? data.week_start : 'loading'} aria-label="This week vs target" style={{ minWidth: 0 }}>
      <SectionHead title="This week vs target" scope={scope} />
      {error && <ErrorNote message={error} />}
      {data && (
        <>
          {data.has_target && (
            <p className="mp-s" data-monday-gauges>
              {data.gauges.map((g, i) => <span key={g.key}>{i > 0 && ' · '}<span style={{ color: KIT2.text }}>{g.key}</span> <span style={{ color: g.target == null ? KIT2.muted : GAUGE_INK[g.colour] }}>{gaugeFigure(g)}{colourWord(g) ? ` (${colourWord(g)})` : ''}</span></span>)}
            </p>
          )}
          <div className="mp-grid">
            <div className="mp-cell" data-monday-engines>
              <h3 className="mp-h">Meetings by engine</h3>
              {data.engines.map(e => (
                <div key={e.key} className="mp-row" data-engine={e.key} data-colour={e.colour}>
                  <span>{e.word}{e.companies.length > 0 && <span className="mp-s" style={{ display: 'block', margin: 0 }}>{e.companies.join(', ')}</span>}</span>
                  <span className="mp-n"><b style={{ color: e.colour === 'none' ? KIT2.text : GAUGE_INK[e.colour] }}>{engineFigure(e)}</b>{e.colour !== 'none' && <span style={{ color: GAUGE_INK[e.colour] }}> {COLOUR_WORD[e.colour]}</span>} <span style={{ color: KIT2.muted }}>· {gaugeNumber(e.sent)} sent · {gaugeNumber(e.replied)} replied</span></span>
                </div>
              ))}
              <p className="mp-s">{gaugeNumber(data.meetings)} first {data.meetings === 1 ? 'meeting' : 'meetings'} in the week, each under its typed source or else the company's engine. Targets are a week's, from the engine rows.</p>
            </div>
            <div className="mp-cell" data-monday-bottleneck={data.bottleneck ? data.bottleneck.key : 'none'}>
              <h3 className="mp-h">The bottleneck</h3>
              <p className="mp-big" style={data.bottleneck ? { color: KIT2.bad } : { color: KIT2.muted }}>{data.bottleneck ? data.bottleneck.line : data.has_target ? NO_BOTTLENECK : NO_BOTTLENECK_NO_TARGET}</p>
              {data.bottleneck && <p className="mp-s">The first gauge below amber ({data.settings.amber_pct} % of target), reading G1 to G6.</p>}
              {data.red.map(x => <p key={x.key} className="mp-s" style={{ color: KIT2.bad }} data-monday-red={x.key}>{x.line}</p>)}
              {!data.red.length && <p className="mp-s" data-monday-red="none">No gauge red {data.red_weeks} closed weeks running.</p>}
            </div>
          </div>
          <div className="mp-foot" data-monday-decision={d.text ? 'typed' : 'none'}>
            {draft != null ? (
              <form onSubmit={e => { e.preventDefault(); save(); }}>
                <label className="k2-sr" htmlFor="monday-decision">The one decision for the week of {weekWord(data.week_start)}</label>
                <input id="monday-decision" className="mp-input" value={draft} maxLength={DECISION_MAX} autoFocus onChange={e => setDraft(e.target.value)} placeholder="One decision, one line" />
                <p className="mp-s">{draft.trim() ? `${draft.trim().length} of ${DECISION_MAX}` : 'Saving it empty clears the line.'}</p>
                <div className="mp-acts">
                  <K2Button type="submit" disabled={busy || draft.trim() === (d.text || '')}>{busy ? 'Saving…' : 'Save'}</K2Button>
                  <K2Button disabled={busy} onClick={() => setDraft(null)}>Cancel</K2Button>
                </div>
              </form>
            ) : d.text ? (
              <>
                <p className="mp-big" style={{ flex: '1 1 320px', minWidth: 0 }}><span className="mp-s" style={{ display: 'block', margin: '0 0 2px' }}>One decision{d.by ? ` · ${d.by} · ${new Date(d.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</span>{d.text}</p>
                {data.can_decide && d.has_row && <K2Button onClick={() => setDraft(d.text)}>Edit</K2Button>}
              </>
            ) : data.can_decide && d.has_row ? (
              <K2Button onClick={() => setDraft('')}>Type the decision</K2Button>
            ) : (
              <p className="mp-s" style={{ margin: 0 }}>One decision: {data.can_decide ? 'the week has no target row to hold one. The weekly targets come in on Settings › Plan.' : NO_DECISION}</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
