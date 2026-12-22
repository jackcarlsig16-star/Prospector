import { useState, useEffect, useCallback } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { K2Button, K2Pill } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { say, toast } from '../../../../ui/overlay/Toast';
import { goalsApi } from '../goalsApi';
import { DialInfo } from '../Dial';

// goals-loop-v1 D4 - the Monday card on Home › Goals: last week against its targets, this week's targets (the owner
// types over any of them in place), the levers that close the gap, the one decision, and Set this week. Every figure
// is GET goals/monday-card's; this file only formats. Set this week asks the server what would change, shows it on the
// confirm card and only then writes - the typed cells, the lever on the week, one event - with an Undo.
// The card is closed to one line until opened; ?card=open (the Monday email's link) opens it.
const MONO = "'Geist Mono', ui-monospace, monospace";
const UNDO_MS = 8000, DECISION_MAX = 500;
const INK = { green: KIT2.good, amber: KIT2.gap, red: KIT2.bad };
const CSS = `
.mc{border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;padding:12px 16px;margin:0 0 16px;min-width:0}
.mc-top{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;justify-content:space-between}
.mc-line{font:400 12.5px ${MONO};color:${KIT2.muted};overflow-wrap:anywhere}
.mc-h{font:600 14.5px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.text};margin:0}
.mc-h3{font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted};margin:18px 0 6px}
.mc-t{width:100%;border-collapse:collapse;font:400 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.body}}
.mc-t th{text-align:left;font:500 10.5px ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${KIT2.muted};padding:4px 10px 4px 0}
.mc-t td{padding:6px 10px 6px 0;border-top:1px solid ${KIT2.hairline};vertical-align:middle;font-variant-numeric:tabular-nums}
.mc-t th[scope=row]{font:500 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif;letter-spacing:0;text-transform:none;color:${KIT2.text};border-top:1px solid ${KIT2.hairline}}
.mc-in{width:92px;box-sizing:border-box;min-height:32px;padding:4px 8px;border-radius:8px;border:1px solid ${KIT2.line};background:transparent;color:${KIT2.text};font:500 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums}
.mc-in:focus-visible,.mc-wide:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:1px}
.mc-wide{width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border-radius:10px;border:1px solid ${KIT2.line};background:transparent;color:${KIT2.text};font:400 14px 'Geist',ui-sans-serif,system-ui,sans-serif}
.mc-lever{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;padding:7px 0;border-top:1px solid ${KIT2.hairline};font-size:13.5px;color:${KIT2.body}}
.mc-lever label{display:inline-flex;align-items:center;gap:8px;min-height:32px;font-weight:500;color:${KIT2.text}}
.mc-foot{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:14px}
@media (max-width:899px){
  .mc-t thead{display:none}
  .mc-t tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;padding:8px 0;border-top:1px solid ${KIT2.hairline}}
  .mc-t td,.mc-t th[scope=row]{border-top:0;padding:0}
  .mc-t th[scope=row]{grid-column:1 / -1}
  .mc-in{min-height:44px;width:112px}
  .mc-lever label{min-height:44px}
}
`;
if (typeof document !== 'undefined' && !document.getElementById('monday-card-css')) {
  const el = document.createElement('style');
  el.id = 'monday-card-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
const n = v => (v == null ? '—' : (Math.round(Number(v) * 10) / 10).toLocaleString('en-US'));
const signed = v => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v))}`);
const dayWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const parse = t => { const s = String(t).trim().replace(/,/g, ''); return s !== '' && /^\d*\.?\d+$/.test(s) ? Number(s) : NaN; };
const opensFromUrl = () => { try { return new URLSearchParams(window.location.search).get('card') === 'open'; } catch { return false; } };

export default function MondayCard({ businessId, compact = false, onNav, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(opensFromUrl);
  const [drafts, setDrafts] = useState({});
  const [lever, setLever] = useState(undefined);
  const [channels, setChannels] = useState(false);
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState(null);
  const load = useCallback(() => goalsApi.mondayCard(businessId).then(d => { setData(d); setDrafts({}); setLever(undefined); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);

  if (!data) return error ? <p role="alert" style={{ color: KIT2.bad, fontSize: 13 }}>This week: {error}</p> : null;
  const can = !!data.can_set && data.this.has_row;
  const picked = lever === undefined ? data.lever?.key || null : lever;
  const values = Object.fromEntries(Object.entries(drafts).filter(([, t]) => String(t).trim() !== '').map(([k, t]) => [k, parse(t)]));
  const bad = Object.values(values).some(Number.isNaN);
  const leverMoves = can && picked !== (data.lever?.source === 'stored' ? data.lever.key : null);
  const dirty = Object.keys(values).length > 0 || leverMoves;
  const setCount = data.this.rows.filter(r => r.target != null).length;
  const summary = [`week of ${dayWord(data.this.week_start)}`, setCount ? `${setCount} target${setCount === 1 ? '' : 's'}` : 'no target yet', data.lever ? `lever: ${data.lever.word}${data.lever.source === 'computed' ? ' (computed)' : ''}` : null, data.this.set ? `set by ${data.this.set.by}` : 'not set yet'].filter(Boolean).join(' · ');

  const done = async () => { await load(); onChanged?.(); };
  const ask = async () => {
    setBusy(true); setError('');
    try { const plan = await goalsApi.planSetWeek(businessId, { values, ...(leverMoves ? { lever: picked } : {}) }); if (plan.unchanged) { toast(plan.title); await load(); } else setCard(plan); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true); setError('');
    try {
      const r = await goalsApi.actSetWeek(businessId, card.confirm);
      setCard(null);
      await done();
      say({ text: r.applied ? `This week is set: ${card.rows.length} change${card.rows.length === 1 ? '' : 's'}.` : r.nothing, ms: UNDO_MS,
        undo: r.event?.id ? async () => { await goalsApi.undoWeeklyImport(businessId, r.event.id); await done(); toast('Undone. The week is as it was.'); } : null });
    } catch (e) { setCard(null); setError(e.message); await load(); } finally { setBusy(false); }
  };
  const saveDecision = async () => {
    setBusy(true); setError('');
    try {
      const r = await goalsApi.saveDecision(businessId, { week: data.decision.week_start, text: decision });
      setDecision(null);
      await load();
      if (r.applied) say({ text: r.decision.decision_text ? 'Decision saved' : 'Decision cleared', undo: async () => { await goalsApi.undoWeeklyImport(businessId, r.event.id); await load(); } });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const d = data.decision, last = data.last, ch = last.channels;
  return (
    <section className="mc" aria-labelledby="h-monday-card" data-monday-card={open ? 'open' : 'closed'} data-week={data.this.week_start}>
      <div className="mc-top">
        <span style={{ display: 'flex', alignItems: 'baseline', gap: '4px 12px', flexWrap: 'wrap', minWidth: 0 }}>
          <h2 id="h-monday-card" className="mc-h">This week</h2>
          <span className="mc-line" data-card-summary>{summary}</span>
        </span>
        <K2Button aria-expanded={open} aria-controls="monday-card-body" onClick={() => setOpen(o => !o)} data-card-toggle>{open ? 'Close' : 'Open ▸'}</K2Button>
      </div>
      {error && <p role="alert" style={{ color: KIT2.bad, fontSize: 13, margin: '8px 0 0' }}>{error}</p>}
      {open && (
        <div id="monday-card-body">
          <h3 className="mc-h3">Last week · {dayWord(last.week_start)}</h3>
          {last.rows.length ? (
            <table className="mc-t" data-card-last>
              <thead><tr><th scope="col">Measure</th><th scope="col">Actual / target</th><th scope="col">Delta</th></tr></thead>
              <tbody>
                {last.rows.map(r => (
                  <tr key={r.measure} data-row={r.measure} data-colour={r.colour}>
                    <th scope="row">{r.label}</th>
                    <td>{r.actual == null ? r.text || '—' : n(r.actual)}{r.target != null && <> / {n(r.target)}</>}</td>
                    <td style={{ color: INK[r.colour] || KIT2.muted }}>{r.target == null ? 'no target' : <>{signed(r.delta)}{r.word ? ` · ${r.word}` : ''}</>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="mc-line">No target and no actual on file for the week.</p>}
          <p className="mc-line" style={{ margin: '8px 0 0', color: last.bottleneck ? KIT2.bad : KIT2.muted }} data-card-bottleneck={last.bottleneck?.key || 'none'}>{last.bottleneck ? `Bottleneck: ${last.bottleneck.line}` : last.has_target ? 'No gauge is below amber.' : 'No target was set, so nothing is read against one.'}</p>
          {!ch.error && ch.rows.length > 0 && (
            <p className="mc-line" style={{ margin: '6px 0 0' }}>
              <button type="button" className="ov-link" aria-expanded={channels} onClick={() => setChannels(c => !c)} data-card-channels>{channels ? '▾' : '▸'} By channel · {ch.rows.length}</button>
              {data.can_set && <> · <button type="button" className="ov-link" onClick={() => onNav('settings', 'plan')}>edit on Channels ▸</button></>}
            </p>
          )}
          {channels && !ch.error && (
            <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0 }} data-card-channel-rows>
              {ch.rows.map(row => (
                <li key={row.channel_key} className="mc-line" style={{ padding: '3px 0 3px 14px', color: KIT2.body }}>
                  <b style={{ color: INK[row.colour] || KIT2.text, fontWeight: 600 }}>{row.label}</b>{' '}
                  {ch.measures.filter(m => row.cells[m.key].actual || row.cells[m.key].target != null).map(m => `${m.label} ${n(row.cells[m.key].actual)}${row.cells[m.key].target != null ? ` / ${n(row.cells[m.key].target)}` : ''}`).join(' · ') || 'nothing in the week'}
                </li>
              ))}
            </ul>
          )}

          <h3 className="mc-h3">This week · {dayWord(data.this.week_start)}{data.this.label ? ` · ${data.this.label}` : ''}</h3>
          {!data.this.has_row && <p className="mc-line" data-card-norow>The week has no target row yet: set the plan’s start on Settings › Plan, or import the weekly targets.</p>}
          <table className="mc-t" data-card-this>
            <thead><tr><th scope="col">Measure</th><th scope="col">Target</th><th scope="col">So far</th><th scope="col">Today’s rates imply <DialInfo label="About today’s rates" lines={['What today’s rates imply', `The year goal walked back through the rates measured over the last ${data.implied.rate_weeks} closed weeks. Read-only: it is the gap, not a target.`, data.implied.gap].filter(Boolean)} compact={compact} /></th></tr></thead>
            <tbody>
              {data.this.rows.map(r => {
                const id = `mc-${r.column}`, text = drafts[r.column] ?? '';
                return (
                  <tr key={r.column} data-row={r.column} data-source={r.source || 'none'}>
                    <th scope="row"><label htmlFor={can ? id : undefined}>{r.label}</label></th>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {can ? <input id={id} className="mc-in" inputMode="decimal" value={text} placeholder={r.target == null ? 'not set' : n(r.target)} aria-invalid={text.trim() !== '' && Number.isNaN(parse(text))} onChange={e => setDrafts(x => ({ ...x, [r.column]: e.target.value }))} data-card-input={r.column} />
                          : <b style={{ color: KIT2.text, fontWeight: 600 }}>{r.target == null ? 'not set' : n(r.target)}</b>}
                        {r.source && <K2Pill color={r.source === 'typed' ? KIT2.text : KIT2.muted} data-card-source>{r.source}</K2Pill>}
                        {r.source === 'typed' && r.formula != null && <DialInfo label={`About the ${r.label} target`} lines={[r.label, `typed · formula would be ${n(r.formula)}`]} compact={compact} />}
                      </span>
                    </td>
                    <td>{r.actual == null ? r.text || '—' : n(r.actual)}</td>
                    <td style={{ color: KIT2.muted }}>{r.implied ? <>{n(r.implied.value)}{r.implied.tag ? ` · ${r.implied.tag}` : ''}</> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <h3 className="mc-h3" id="h-card-levers">Close the gap</h3>
          <div role={can ? 'radiogroup' : 'list'} aria-labelledby="h-card-levers" data-card-levers>
            {data.levers.map(l => (
              <div key={l.key} role={can ? undefined : 'listitem'} className="mc-lever" data-lever={l.key} data-chosen={picked === l.key || undefined}>
                {can ? <label><input type="radio" name="monday-lever" checked={picked === l.key} onChange={() => setLever(l.key)} />{l.word}</label> : <b style={{ fontWeight: picked === l.key ? 600 : 500, color: KIT2.text }}>{l.word}{picked === l.key ? ' · this week’s lever' : ''}</b>}
                <span className="mc-line" style={{ flex: '1 1 200px' }}>{l.unset ? `${l.setting} is not set on Settings › Plan` : <><b style={{ color: KIT2.text }}>{n(l.count)}</b> · {l.says}{l.names.length ? ` ${l.names.join(', ')}${l.count > l.names.length ? '…' : ''}` : ''}</>}</span>
                {!l.unset && l.count > 0 && <button type="button" className="ov-link" onClick={() => onNav('actions', null)} data-lever-open>Open in Today ▸</button>}
              </div>
            ))}
          </div>

          <h3 className="mc-h3">One decision · week of {dayWord(d.week_start)}</h3>
          <div data-card-decision={d.text ? 'typed' : 'none'}>
            {decision != null ? (
              <form onSubmit={e => { e.preventDefault(); saveDecision(); }}>
                <label className="k2-sr" htmlFor="monday-decision">The one decision for the week of {dayWord(d.week_start)}</label>
                <input id="monday-decision" className="mc-wide" value={decision} maxLength={DECISION_MAX} autoFocus onChange={e => setDecision(e.target.value)} placeholder="One decision, one line" />
                <div className="mc-foot" style={{ marginTop: 8 }}>
                  <K2Button type="submit" disabled={busy || decision.trim() === (d.text || '')}>{busy ? 'Saving…' : 'Save'}</K2Button>
                  <K2Button disabled={busy} onClick={() => setDecision(null)}>Cancel</K2Button>
                </div>
              </form>
            ) : (
              <span style={{ display: 'flex', gap: '8px 14px', alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span style={{ font: "600 15px 'Geist',ui-sans-serif,system-ui,sans-serif", color: d.text ? KIT2.text : KIT2.muted, overflowWrap: 'anywhere' }}>{d.text || 'none typed'}</span>
                {d.text && d.by && <span className="mc-line">{d.by}</span>}
                {data.can_set && d.has_row && <K2Button onClick={() => setDecision(d.text || '')} data-card-decide>{d.text ? 'Edit' : 'Type the decision'}</K2Button>}
              </span>
            )}
          </div>

          {can && (
            <div className="mc-foot">
              <K2Button shape="round" disabled={busy || bad || !dirty} onClick={ask} data-card-set>Set this week</K2Button>
              {bad && <span className="mc-line" role="alert" style={{ color: KIT2.bad }}>A target is a number of 0 or more.</span>}
            </div>
          )}
        </div>
      )}
      {card && (
        <Modal label="Set this week" bare compact={compact} onClose={() => setCard(null)}>
          <ConfirmCard title={card.title} rows={card.rows} confirm="Set this week" busy={busy} onConfirm={apply} onCancel={() => setCard(null)} data-card-confirm />
        </Modal>
      )}
    </section>
  );
}
