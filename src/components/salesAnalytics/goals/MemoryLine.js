import { useState, useEffect } from 'react';
import { SA } from '../theme';
import { goalsApi } from './goalsApi';
import { numStyle, fmt } from './goalsUi';
import { agoOf } from './PulseTiles';

// sync-memory-v1 D1 - the memory line under Home › Diagnostics: the last sync's peak against the plan limit the
// workspace owner types. Read only while Diagnostics is open.
export const memoryWords = d => {
  const run = d.run, plan = d.render_memory_mb;
  const peak = !run ? 'No sync has recorded its memory yet'
    : `Last sync${agoOf(run.at) ? ` (${agoOf(run.at)})` : ''} peaked at ${fmt(run.peak_rss)} MB${plan ? ` of ${fmt(plan)} MB (${Math.round((run.peak_rss / plan) * 100)} %)` : ''}`;
  const step = run?.largest && run.largest.delta > 0 ? `largest step ${run.largest.step.replace(/_/g, ' ')} +${fmt(run.largest.delta)} MB` : null;
  const heap = `heap limit ${fmt(d.heap_limit)} MB${d.old_space ? '' : ' (not capped)'}`;
  const restart = d.old_space_asked !== d.old_space ? `${d.old_space_asked ? `capped from ${fmt(d.render_memory_mb)} MB` : 'not capped'} at the next restart` : null;
  return [peak, run?.near_limit, step, heap, restart].filter(Boolean).join(' · ');
};

export default function MemoryLine({ businessId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [text, setText] = useState(null);
  useEffect(() => {
    let live = true;
    setData(null); setError(''); setText(null);
    goalsApi.memory(businessId).then(d => { if (live) setData(d); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [businessId]);
  const save = () => {
    if (text == null) return;
    const mb = text.trim() === '' ? null : Number(text);
    if (mb === data.render_memory_mb) { setText(null); return; }
    goalsApi.saveMemoryLimit(businessId, mb).then(d => { setData(d); setError(''); setText(null); }).catch(e => setError(e.message));
  };
  if (!data) return <p data-home-memory="" style={{ margin: '14px 0 0', color: SA.muted }}>{error ? `Memory: ${error}` : 'Memory: loading…'}</p>;
  return (
    <p data-home-memory={data.run ? data.run.peak_rss : ''} style={{ margin: '14px 0 0', color: SA.muted, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', ...numStyle }}>
      <span>Memory · {memoryWords(data)}</span>
      {data.can_edit && (
        <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          Plan limit, MB
          <input className="ui-input" inputMode="numeric" placeholder="not set" value={text ?? (data.render_memory_mb ?? '')} aria-invalid={!!error} aria-describedby={error ? 'home-memory-alert' : undefined}
            onChange={e => setText(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') save(); }} style={{ ...numStyle, width: 90 }} />
        </label>
      )}
      {error && <span id="home-memory-alert" role="alert" style={{ color: SA.text }}>{error}</span>}
    </p>
  );
}
