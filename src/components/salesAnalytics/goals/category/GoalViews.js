import { useState, useEffect } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { K2Pill } from '../../../../ui/kit2';
import { goalsApi } from '../goalsApi';
import { DialInfo } from '../Dial';
import { VIEW_WORD } from '../../../../utils/goalViews';

// goals-loop-v1 Stage 4 (D6) - the Month, Quarter and Year windows of Home › Goals. Every figure is GET goals/views';
// this file only formats. Month and Quarter: one row a period, one cell a measure (actual, target, delta, top down).
// Year: one row a measure across the eight §7 figures, then the channel table. The styles are CategoryGoalsView's
// (.cg-*, and .gv-* for a table whose column count is the data's).
const n = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 });
const shown = v => (v == null ? '—' : n(v));
const signed = v => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v))}`);
const SIGNED_FIELDS = ['delta', 'gap'];
const FIELD_SAYS = {
  pace: w => `The mean week over the last ${w} closed weeks that carry a figure.`,
  projected: () => 'Actual to date + pace × the weeks left.',
  gap: () => 'Projected year end − the annual goal.',
  needed: () => 'What is left of the goal ÷ the weeks left.',
};

function PeriodCell({ measure, c }) {
  return (
    <span role="cell" className="cg-cell" data-cell={measure.key} data-label={measure.label} aria-label={`${measure.label}: ${shown(c.actual)}${c.target != null ? ` of ${n(c.target)}` : ''}${c.delta != null ? `, delta ${signed(c.delta)}` : ''}`}>
      <span className="cg-n">{shown(c.actual)}</span>
      {c.target != null && <span className="cg-td" data-target>{n(c.target)}</span>}
      {c.delta != null && <span className="cg-w" style={{ color: KIT2.muted }} data-delta>{signed(c.delta)}</span>}
    </span>
  );
}

function Periods({ data, compact }) {
  const word = VIEW_WORD[data.window];
  return (
    <>
      <p className="cg-meta" data-views-key>actual · target · delta</p>
      {data.company_plan && <p className="cg-meta" data-company-plan>{data.company_plan}<DialInfo label="About the company plan line" lines={['Company plan', 'The quarter rows typed on Dashboard › Plan, as they are. The table under it is the weekly plan, summed.']} compact={compact} /></p>}
      <div role="table" aria-label={`Goals by ${word.toLowerCase()}`} data-goal-views={data.window} style={{ '--gv-n': data.measures.length }}>
        <div role="row" className="cg-tr cg-th gv-tr gv-th">
          <span role="columnheader">{word}</span>
          {data.measures.map(m => <span key={m.key} role="columnheader" data-head={m.key}>{m.label}</span>)}
        </div>
        {data.periods.map(p => (
          <div key={p.key} role="row" className="cg-tr gv-tr" data-period={p.key}>
            <span role="rowheader" className="cg-head">
              <span className="cg-vn" style={{ fontWeight: 600, color: KIT2.text }}>{p.label}</span>
              {p.ramp && <K2Pill data-ramp>{p.ramp}</K2Pill>}
              {'milestone' in p && <span className="gv-note" data-milestone={p.milestone ? 'set' : 'none'}>{p.milestone || 'no milestone'}</span>}
            </span>
            {data.measures.map(m => <PeriodCell key={m.key} measure={m} c={p.cells[m.key]} />)}
          </div>
        ))}
      </div>
    </>
  );
}

function YearCell({ field, row, window }) {
  const v = row[field.key], text = SIGNED_FIELDS.includes(field.key) ? signed(v) : shown(v);
  return (
    <span role="cell" className="cg-cell" data-cell={field.key} data-label={field.label} aria-label={`${field.label}: ${text}`}>
      <span className="cg-n">{text}</span>
      {field.key === 'goal' && row.floor != null && <span className="cg-td" data-floor>floor {n(row.floor)}</span>}
      {field.key === 'pace' && v != null && row.pace_weeks < window && <span className="cg-td">{row.pace_weeks} of {window} weeks</span>}
      {field.key === 'actual_to_date' && row.missing > 0 && <span className="cg-td" data-missing>{row.missing} {row.missing === 1 ? 'week' : 'weeks'} not written</span>}
    </span>
  );
}

function Year({ data, isOwner, compact, onNav }) {
  return (
    <>
      <p className="cg-meta" data-year-meta>
        <span>{n(data.weeks_left)} of {n(data.plan_weeks)} plan weeks left</span>
        {data.inputs.map(i => <span key={i.key} data-year-input={i.key} data-amber={i.amber || undefined} style={i.amber ? { color: KIT2.gap } : undefined}>· {i.name} {i.word}</span>)}
        {isOwner && data.inputs.some(i => !i.set) && <button type="button" className="ov-link" onClick={() => onNav('settings', 'plan')}>Set ▸</button>}
        {data.inputs.some(i => i.amber) && <DialInfo label="About the amber figures" lines={['Amber', 'An assumption typed on Settings › Plan, not a measured figure.']} compact={compact} />}
      </p>
      <div role="table" aria-label="The year by measure" data-goal-views="year" style={{ '--gv-n': data.fields.length }}>
        <div role="row" className="cg-tr cg-th gv-tr gv-th">
          <span role="columnheader">Measure</span>
          {data.fields.map(f => <span key={f.key} role="columnheader" data-head={f.key}>{f.label}{FIELD_SAYS[f.key] && <DialInfo label={`About ${f.label}`} lines={[f.label, FIELD_SAYS[f.key](data.pace_window)]} compact={compact} />}</span>)}
        </div>
        {data.rows.map(r => (
          <div key={r.measure} role="row" className="cg-tr gv-tr" data-year-row={r.measure}>
            <span role="rowheader" className="cg-head"><span className="cg-vn" style={{ fontWeight: 600, color: KIT2.text }}>{r.label}</span></span>
            {data.fields.map(f => <YearCell key={f.key} field={f} row={r} window={data.pace_window} />)}
          </div>
        ))}
      </div>
      {data.channels.length > 0 && (
        <div role="table" aria-label="The year by channel" data-year-channels style={{ '--gv-n': 3, marginTop: 22 }}>
          <div role="row" className="cg-tr cg-th gv-tr gv-th">
            <span role="columnheader">Channel</span><span role="columnheader">Lives target</span><span role="columnheader">Signed</span><span role="columnheader">Projected</span>
          </div>
          {data.channels.map(c => (
            <div key={c.channel_key} role="row" className={`cg-tr gv-tr${c.parent_key ? ' cg-sub-row' : ''}`} data-year-channel={c.channel_key}>
              <span role="rowheader" className="cg-head"><span className="cg-vn" style={{ fontWeight: 600, color: KIT2.text }}>{c.label}</span></span>
              <span role="cell" className="cg-cell" data-label="Lives target" aria-label={`Lives target: ${shown(c.lives_target)}`}><span className="cg-n">{shown(c.lives_target)}</span></span>
              <span role="cell" className="cg-cell" data-label="Signed" aria-label={`Signed: ${n(c.signed)}${c.modelled ? ', modelled' : ''}`}><span className="cg-n" style={c.modelled ? { color: KIT2.gap } : undefined} data-modelled={c.modelled || undefined}>{n(c.signed)}</span></span>
              <span role="cell" className="cg-cell" data-label="Projected" aria-label={`Projected: ${shown(c.projected)}${c.gap != null ? `, gap ${signed(c.gap)}` : ''}`}>
                <span className="cg-n">{shown(c.projected)}</span>
                {c.gap != null && <span className="cg-td">{signed(c.gap)}</span>}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export default function GoalViews({ businessId, window, owner = null, isOwner = false, compact = false, onNav }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    goalsApi.goalViews(businessId, window, owner).then(d => { if (live) setData(d); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [businessId, window, owner]);

  if (error) return <p role="alert" style={{ color: KIT2.bad, fontSize: 13 }}>{VIEW_WORD[window]}: {error}</p>;
  // A switch of window or of member renders once before its read begins: what is held is the earlier answer.
  if (!data || data.window !== window || data.scope.owner !== owner) return <p className="ov-mono" style={{ padding: 8 }}>Reading the {VIEW_WORD[window].toLowerCase()}…</p>;
  if (owner && !data.scope.channels.length) return <p className="cg-grey" style={{ padding: '14px 0', whiteSpace: 'normal' }} data-views-empty="channels">No channel has this owner yet.{isOwner && <> <button type="button" className="ov-link" onClick={() => onNav('settings', 'plan')}>Set a channel’s owner ▸</button></>}</p>;
  if (!data.weeks) return <p className="cg-grey" style={{ padding: '14px 0', whiteSpace: 'normal' }} data-views-empty="weeks">No weekly targets yet.{isOwner && <> <button type="button" className="ov-link" onClick={() => onNav('settings', 'plan')}>Set the plan ▸</button></>}</p>;
  return data.window === 'year' ? <Year data={data} isOwner={isOwner} compact={compact} onNav={onNav} /> : <Periods data={data} compact={compact} />;
}
