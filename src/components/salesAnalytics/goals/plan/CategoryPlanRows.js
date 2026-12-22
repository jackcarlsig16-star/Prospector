import { useState, useEffect, useCallback, useRef } from 'react';
import { SA, saMono } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, numStyle, rowStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import Modal from '../../../../ui/overlay/Modal';
import { say, toast } from '../../../../ui/overlay/Toast';

// category-scorecard-v1 Stage 3 - Settings › Plan: the two rows behind Home › Goals. The start date the to-date
// columns count from (a Monday; empty = the first plan week) and the category targets file (D5): the file is read
// into a card first - new, changed, unchanged, typed kept, unmapped - and nothing is written before Import.
// The owner types and imports; everyone else reads.
const UNDO_MS = 8000;
const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayWord = d => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'no date');
const isMonday = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T12:00:00Z`).getUTCDay() === 1;
const monoStyle = { ...saMono, fontSize: 12, color: SA.muted, ...numStyle };

export default function CategoryPlanRows({ businessId, isOwner }) {
  const [start, setStart] = useState(null);
  const [text, setText] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const pick = useRef(null);
  const load = useCallback(() => goalsApi.categoryStart(businessId).then(d => { setStart(d); setText(null); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  if (error && !start) return <ErrorNote message={error} />;
  if (!start) return <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>;

  const initial = start.value || '', typed = text ?? initial, value = typed.trim() === '' ? null : typed;
  const dirty = typed !== initial, wrong = dirty && value != null && !isMonday(value) ? 'Pick a Monday' : null;
  const inForce = start.value || start.plan_week;
  const save = async () => {
    if (!dirty || wrong || busy) return;
    setBusy(true); setError('');
    try {
      const r = await goalsApi.saveCategoryStart(businessId, value);
      await load();
      say({ text: `Goals count from ${value ? dayWord(value) : start.plan_week ? `the first plan week, ${dayWord(start.plan_week)}` : 'no date'}.`, ms: UNDO_MS,
        undo: r.event_id ? async () => { await goalsApi.undoCategoryStart(businessId, r.event_id); await load(); toast('Undone. The start date is as it was.'); } : null });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const choose = async e => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const csv = await f.text();
    setFile({ name: f.name, csv, plan: null, refused: '' });
    try { const plan = await goalsApi.planCategoryTargets(businessId, { csv, filename: f.name }); setFile(x => x && { ...x, plan }); }
    catch (err) { setFile(x => x && { ...x, refused: err.message }); }
  };
  const apply = async () => {
    setBusy(true);
    try {
      const d = await goalsApi.actCategoryTargets(businessId, { csv: file.csv, filename: file.name, expect: file.plan.writes });
      setFile(null);
      say({ text: d.applied ? `Category targets imported: ${d.line}.` : d.nothing, ms: UNDO_MS, undo: d.applied && d.event?.id ? async () => { await goalsApi.undoCategoryImport(businessId, d.event.id); toast('Undone. The category targets are as they were before that import.'); } : null });
    } catch (err) { setFile(x => x && { ...x, plan: null, refused: err.message }); } finally { setBusy(false); }
  };
  const p = file?.plan, c = p?.counts;

  return (
    <section data-category-plan aria-label="Goals by category" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', maxWidth: 960 }}>
      <h2 style={{ ...h3Style, paddingBottom: 12 }}>Plan targets · Goals by category</h2>
      <div data-row="category_scorecard_start" style={{ ...rowStyle, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <label htmlFor={isOwner ? 'category-start' : undefined} style={{ display: 'block', fontSize: 14, fontWeight: 500, color: SA.text }}>Start</label>
          <div style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5 }}>The Monday the to-date columns on Home › Goals count from. Empty: the first plan week.</div>
        </div>
        <div style={{ flex: '0 0 200px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {isOwner
            ? <input id="category-start" className="ui-input" type="date" value={typed} aria-invalid={!!wrong} aria-describedby={wrong ? 'category-start-alert' : undefined} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); }} style={{ ...numStyle, width: 150 }} />
            : <span data-row-value style={{ fontSize: 14, color: SA.text, ...numStyle }}>{dayWord(inForce)}</span>}
          {wrong && <span id="category-start-alert" role="alert" style={{ fontSize: 13, color: SA.bad }}>{wrong}</span>}
        </div>
        <div data-row-changed style={{ flex: '1 1 170px', minWidth: 0, ...monoStyle, lineHeight: '34px' }}>
          {start.value ? '' : start.plan_week ? `first plan week ${dayWord(start.plan_week)} · ` : 'no plan week yet · '}{start.last ? `${start.last.undo ? 'undone ' : ''}${when(start.last.at)} · ${start.last.by}` : 'never changed'}
        </div>
        <div style={{ flex: '0 0 64px', display: 'flex', justifyContent: 'flex-end' }}>
          {isOwner && dirty && <Button size="sm" variant="primary" disabled={!!wrong || busy} onClick={save}>Save</Button>}
        </div>
      </div>
      <div data-row="category_targets" style={{ ...rowStyle, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 500, color: SA.text }}>Import category targets (CSV)</div>
          <div style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5 }}>Columns: category (a channel’s name), week_start or month, measure, target, lives_via_channel (optional). A month is split evenly over its Mondays. A typed target is never replaced.</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
          {isOwner && <Button size="sm" variant="secondary" disabled={busy} onClick={() => pick.current.click()}>Import…</Button>}
          <input ref={pick} type="file" accept=".csv,text/csv" aria-label="Category targets file" onChange={choose} style={{ display: 'none' }} />
        </div>
      </div>
      {error && <ErrorNote message={error} />}
      {file && (
        <Modal label="Import category targets" onClose={() => setFile(null)} dirty={!!p} onSave={apply} saving={busy}
          footer={<><Button size="sm" variant="secondary" onClick={() => setFile(null)}>Cancel</Button><Button size="sm" variant="primary" disabled={!p || busy || !(p.writes + p.lives.length)} onClick={apply}>{p ? `Import ${p.writes} targets` : 'Import'}</Button></>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14, color: SA.text }}>
            <span style={{ ...monoStyle, color: SA.soft }}>{file.name}</span>
            {file.refused && <ErrorNote message={file.refused} />}
            {!p && !file.refused && <span style={monoStyle}>Reading the file…</span>}
            {p && (
              <dl data-category-import style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 16px', margin: 0, ...numStyle }}>
                <dt>Rows in the file</dt><dd style={{ margin: 0 }}>{c.file_rows}</dd>
                <dt>New targets</dt><dd style={{ margin: 0 }}>{c.new}</dd>
                <dt>Targets that change</dt><dd style={{ margin: 0 }}>{c.changed}</dd>
                <dt>Left as they are</dt><dd style={{ margin: 0 }}>{c.unchanged}</dd>
                <dt>Typed targets kept</dt><dd style={{ margin: 0 }}>{c.kept_typed}</dd>
                <dt>From a month, split by week</dt><dd style={{ margin: 0 }}>{p.from_month}</dd>
                <dt>Lives via channel set</dt><dd style={{ margin: 0 }}>{c.lives}</dd>
              </dl>
            )}
            {p && p.unmapped.length > 0 && <span data-category-unmapped style={{ ...monoStyle, color: SA.warn }}>Unmapped, not written: {p.unmapped.slice(0, 20).join(' · ')}{p.unmapped.length > 20 ? ` · and ${p.unmapped.length - 20} more` : ''}</span>}
            <span style={monoStyle}>Nothing is written before Import. A category that is not a channel’s name (Channels, above) is listed and left out.</span>
          </div>
        </Modal>
      )}
    </section>
  );
}
