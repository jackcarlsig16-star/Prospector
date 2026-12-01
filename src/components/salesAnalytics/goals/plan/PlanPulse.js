import { useState, useEffect } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { numStyle } from '../goalsUi';
import { Status, Bullet, MeasureTag, lbl, note } from './PlanParts';
import { value, num, periodWord } from './planText';

// company-plan-v1 C7 / P35 - Home's plan pulse: the current week's row of the lead goal (the company-wide goal first), with the same
// status pill the Plan prints, read from GET goals/plan/pulse. Nothing when there is no goal - Home's tiles stand alone.
export default function PlanPulse({ businessId, onOpenPlan }) {
  const [pulse, setPulse] = useState(null);
  useEffect(() => { let on = true; setPulse(null); goalsApi.planPulse(businessId).then(p => on && setPulse(p)).catch(() => {}); return () => { on = false; }; }, [businessId]);
  if (!pulse) return null;
  const r = pulse.row, unit = r.measure.unit;
  return (
    <section data-home-plan={r.id} aria-label="The plan this week" style={{ background: SA.surface, border: `1px solid ${SA.border}`, borderRadius: 14, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '10px 18px', flexWrap: 'wrap', minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 240px' }}>
        <span style={lbl}>{pulse.year} plan · {r.level === 'week' ? 'this week' : r.level === 'company' ? 'this year' : `this ${r.level}`} · {periodWord(r)}</span>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', color: SA.text, fontWeight: 600, fontSize: 15 }}>{pulse.goal.name}<MeasureTag>{r.measure.tag}</MeasureTag></span>
      </div>
      <span style={{ ...numStyle, fontSize: 24, fontWeight: 600, color: SA.text, whiteSpace: 'nowrap' }}>{value(r.to_date, unit)} <span style={{ fontSize: 13, fontWeight: 400, color: SA.muted }}>of {r.target == null ? '—' : value(r.target, unit)}</span></span>
      <Bullet row={r} />
      {r.on_pace_for != null && r.target != null && <span style={note}>on pace for ~{num(r.on_pace_for)}</span>}
      <Status row={r} />
      <button type="button" onClick={onOpenPlan} style={{ background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 12.5, whiteSpace: 'nowrap' }}>Open the Plan ▸</button>
    </section>
  );
}
