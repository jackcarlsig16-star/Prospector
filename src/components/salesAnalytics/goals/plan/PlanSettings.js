import { useState, useEffect, useId } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, inputStyle, numStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';

// company-plan-v1 Q4 - Settings › Plan: how far from the pace line a goal still reads "On pace". The owner sets it once;
// everyone else reads it. Empty = the shipped default. It is a reading band, not a business figure.
export default function PlanSettings({ businessId, isOwner }) {
  const id = useId();
  const [tol, setTol] = useState(null);
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { let on = true; goalsApi.plan(businessId).then(d => { if (on) { setTol(d.tolerance); setText(d.tolerance.set ? String(d.tolerance.pct) : ''); } }).catch(e => on && setError(e.message)); return () => { on = false; }; }, [businessId]);
  if (error && !tol) return <ErrorNote message={error} />;
  if (!tol) return <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>;
  const n = text.trim() === '' ? null : Number(text), ok = n === null || (Number.isFinite(n) && n >= 0 && n <= tol.max);
  const save = async () => { setError(''); try { const t = await goalsApi.savePlanSettings(businessId, { tolerance_pct: n }); setTol(x => ({ ...x, ...t })); setSaid(n === null ? 'Back to the default' : 'Saved'); } catch (e) { setError(e.message); } };
  return (
    <section data-plan-settings aria-label="Plan settings" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 640 }}>
      <h2 style={h3Style}>Plan · On pace tolerance</h2>
      <span style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5 }}>A goal reads On pace while its to-date is within this share of the pace line, Ahead above it and Behind below it. Now: <b data-plan-tolerance style={{ color: SA.text, ...numStyle }}>{tol.pct}%</b>{tol.set ? '' : ' (the default)'}. Rates and levels are never paced.</span>
      {tol.pending && <span style={{ fontSize: 13, color: SA.warn }}>This setting needs a database update that has not been run yet.</span>}
      {isOwner ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label htmlFor={id} style={{ fontSize: 13, color: SA.soft }}>Tolerance, 0 to {tol.max}</label>
          <input id={id} inputMode="decimal" value={text} placeholder={`default ${tol.pct}`} onChange={e => { setText(e.target.value); setSaid(''); }} style={{ ...inputStyle, ...numStyle, width: 110, height: 36 }} />
          <Button size="sm" variant="primary" disabled={!ok || tol.pending} onClick={save}>Save</Button>
          {said && <span role="status" style={{ fontSize: 13, color: SA.soft }}>{said}</span>}
        </div>
      ) : <span style={{ fontSize: 13, color: SA.muted }}>The workspace owner sets this.</span>}
      {error && <ErrorNote message={error} />}
    </section>
  );
}
