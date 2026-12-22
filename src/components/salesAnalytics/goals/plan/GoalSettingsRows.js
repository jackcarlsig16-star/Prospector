import { useState, useEffect, useCallback, useRef } from 'react';
import { SA, saMono } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, labelStyle, numStyle, rowStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { say, toast } from '../../../../ui/overlay/Toast';
import { GOAL_SETTING_ROWS, GOAL_GROUPS, BASIS_MAX, NOT_SET, goalValueError, basisError, shapeError, isAssumption, goalText, goalParse, goalWord } from '../../../../utils/goalSettings';

// goals-loop-v1 Stage 2 - Settings › Plan "Goal settings": the inputs the weekly targets are generated from. Every
// row is its value, its basis (why this value) and when it last changed; nothing is seeded, so a row never typed
// reads "not set" and the target that needs it is not generated. A row whose basis says "assumption" prints amber.
// The owner types, imports the plan's settings file (plan -> the confirm card -> act -> Undo) and regenerates.
const UNDO_MS = 8000;
const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const monoStyle = { ...saMono, fontSize: 12, color: SA.muted, ...numStyle };
const changed = r => (r.updated_at ? `${when(r.updated_at)}${r.by ? ` · ${r.by}` : ''}` : 'never changed');

export default function GoalSettingsRows({ businessId, isOwner }) {
  const [data, setData] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [card, setCard] = useState(null);
  const pick = useRef(null);
  const load = useCallback(() => goalsApi.goalSettings(businessId).then(d => { setData(d); setDrafts({}); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>;

  const can = isOwner && data.can_edit;
  const stored = Object.fromEntries(data.rows.map(r => [r.key, r]));
  const inForce = Object.fromEntries(data.rows.map(r => [r.key, r.value]));
  const draft = (key, patch) => setDrafts(d => ({ ...d, [key]: { ...d[key], ...patch } }));
  const fail = e => { setError(e.message); setCard(null); };

  const save = async (row, value, basis) => {
    setBusy(row.key); setError('');
    try {
      const r = await goalsApi.saveGoalSetting(businessId, { key: row.key, value, basis });
      await load();
      say({ text: `${row.group} · ${row.name}: ${goalWord(row, value)}.`, ms: UNDO_MS,
        undo: r.event_id ? async () => { try { await goalsApi.undoGoalSetting(businessId, r.event_id); toast(`Undone. ${row.name} is as it was.`); } catch (e) { setError(e.message); } await load(); } : null });
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const ask = async (kind, run) => { setBusy(kind); setError(''); try { setCard({ kind, plan: await run() }); } catch (e) { fail(e); } finally { setBusy(''); } };
  const choose = async e => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (f) { const yaml = await f.text(); ask('import', () => goalsApi.planGoalImport(businessId, { yaml, filename: f.name })); }
  };
  const confirm = async () => {
    const importing = card.kind === 'import';
    setBusy('confirm');
    try {
      const r = await (importing ? goalsApi.actGoalImport : goalsApi.actRegenerate)(businessId, card.plan.confirm);
      setCard(null); await load();
      const undo = importing ? goalsApi.undoGoalImport : goalsApi.undoRegenerate;
      say({ text: r.done || r.nothing, ms: UNDO_MS, undo: r.event?.id ? async () => { try { await undo(businessId, r.event.id); toast('Undone.'); } catch (x) { setError(x.message); } await load(); } : null });
    } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const last = (word, e) => (e ? `${word} ${when(e.at)} · ${e.by}${e.undone ? ' · undone' : ''}` : `${word}: never`);

  return (
    <section data-goal-settings aria-labelledby="h-goal-settings" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', maxWidth: 960 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 id="h-goal-settings" style={{ ...h3Style, flex: 1 }}>Goal settings · what the targets are generated from</h2>
        {can && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => pick.current?.click()} data-import-settings>Import settings file</Button>}
        {can && <Button size="sm" variant="primary" disabled={!!busy} onClick={() => ask('regenerate', () => goalsApi.planRegenerate(businessId))} data-regenerate>{busy === 'regenerate' ? 'Checking…' : 'Regenerate targets'}</Button>}
        <input ref={pick} type="file" accept=".yaml,.yml,.txt,text/plain" aria-label="Goal settings file" onChange={choose} style={{ display: 'none' }} />
      </div>
      <span style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5, paddingTop: 4 }}>
        {can ? 'Nothing is filled in for you. A row not set generates no target; a typed or imported target always stands.' : 'The workspace owner sets these.'}
      </span>
      <span data-goal-last style={{ ...monoStyle, paddingTop: 4 }}>{last('Regenerated', data.last_regenerate)} · {last('Imported', data.last_import)}</span>
      {error && <ErrorNote message={error} />}
      {GOAL_GROUPS.map(group => (
        <div key={group} role="group" aria-label={group} data-goal-group={group}>
          <h3 style={{ ...labelStyle, margin: 0, padding: '20px 0 8px' }}>{group}</h3>
          {GOAL_SETTING_ROWS.filter(r => r.group === group).map(row => {
            const s = stored[row.key], d = drafts[row.key] || {}, id = `goal-${row.key}`;
            const text0 = goalText(row, s.value), text = d.text ?? text0, basis0 = s.basis || '', basisText = d.basis ?? basis0;
            const value = goalParse(row, text), basis = basisText.trim() || null;
            const dirty = text !== text0 || basisText !== basis0;
            const wrong = dirty ? goalValueError(row, value) || basisError(basis) || (row.key.startsWith('shape_') ? shapeError({ ...inForce, [row.key]: value }) : null) : null;
            const amber = s.value != null && isAssumption(row, basisText);
            const submit = () => { if (dirty && !wrong && !busy) save(row, value, value == null ? null : basis); };
            const field = { id, className: 'ui-input', value: text, 'aria-invalid': !!wrong, 'aria-describedby': wrong ? `${id}-alert` : undefined, onChange: e => draft(row.key, { text: e.target.value }) };
            return (
              <div key={row.key} data-row={row.key} data-assumption={amber || undefined} style={{ ...rowStyle, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <label htmlFor={can ? id : undefined} style={{ display: 'block', fontSize: 14, fontWeight: 500, color: SA.text }}>{row.name}</label>
                  <div style={{ fontSize: 13, color: SA.muted, lineHeight: 1.5 }}>{row.says}</div>
                </div>
                <div style={{ flex: '0 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {!can ? <span data-row-value style={{ fontSize: 14, color: amber ? SA.warn : SA.text, ...numStyle }}>{goalWord(row, s.value)}</span>
                    : row.kind === 'bool' ? <select {...field}><option value="">{NOT_SET}</option><option value="yes">Yes</option><option value="no">No</option></select>
                      : <input {...field} type={row.kind === 'date' ? 'date' : 'text'} inputMode={row.kind === 'number' ? 'decimal' : undefined} placeholder={row.kind === 'list4' ? 'Q1, Q2, Q3, Q4' : NOT_SET} maxLength={row.kind === 'text' ? row.max : undefined}
                        onKeyDown={e => { if (e.key === 'Enter') submit(); }} style={{ ...(row.kind === 'text' ? {} : numStyle), color: amber ? SA.warn : undefined }} />}
                  {wrong && <span id={`${id}-alert`} role="alert" style={{ fontSize: 13, color: SA.bad }}>{wrong}</span>}
                </div>
                <div style={{ flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {can ? <input className="ui-input" aria-label={`${row.name}: basis`} value={basisText} maxLength={BASIS_MAX} placeholder="basis: why this value" onChange={e => draft(row.key, { basis: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') submit(); }} data-row-basis />
                    : <span data-row-basis style={{ fontSize: 13, color: SA.muted }}>{s.basis || 'no basis'}</span>}
                  <span data-row-changed style={monoStyle}>{amber ? <span style={{ color: SA.warn }}>assumption · </span> : null}{s.value == null ? `${NOT_SET} · ` : ''}{changed(s)}</span>
                </div>
                <div style={{ flex: '0 0 64px', display: 'flex', justifyContent: 'flex-end' }}>
                  {can && dirty && <Button size="sm" variant="primary" disabled={!!wrong || !!busy} onClick={submit}>Save</Button>}
                </div>
              </div>
            );
          })}
        </div>
      ))}
      <div role="group" aria-label="Email capacity" data-goal-group="Email capacity">
        <h3 style={{ ...labelStyle, margin: 0, padding: '20px 0 8px' }}>Email capacity · typed on Scorecard settings</h3>
        {data.scorecard.map(r => (
          <div key={r.key} data-scorecard-input={r.key} style={{ ...rowStyle, flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 220px', fontSize: 14, fontWeight: 500, color: SA.text }}>{r.name}</span>
            <span style={{ flex: '0 1 220px', fontSize: 14, color: SA.text, ...numStyle }}>{r.value == null ? 'no date' : `${r.value}${r.unit ? ` ${r.unit}` : ''}`}</span>
            <span style={{ flex: '1 1 284px', minWidth: 0, ...monoStyle }}>{r.basis} · {changed(r)}</span>
          </div>
        ))}
      </div>
      {card && (
        <Modal bare label={card.kind === 'import' ? 'Confirm the import' : 'Confirm the regeneration'} width={520} onClose={() => setCard(null)}>
          <ConfirmCard title={card.plan.text} busy={busy === 'confirm'} confirm={card.kind === 'import' ? 'Import' : 'Regenerate'} canConfirm={!card.plan.unchanged} onConfirm={confirm} onCancel={() => setCard(null)} data-goal-confirm={card.kind}>
            <ul style={{ maxHeight: 320, overflowY: 'auto' }}>
              {card.kind === 'import'
                ? [...card.plan.rows.map(r => `${r.title}: ${r.from} → ${r.to}${r.basis ? ` · ${r.basis}` : ''}`), ...(card.plan.channels || []).map(c => `Channel ${c.title}: ${c.lines.join(' · ')}`), ...(card.plan.notes || []), ...card.plan.skipped.map(s => `Left out: ${s.name} (${s.why})`)].map(l => <li key={l}><span>{l}</span></li>)
                : card.plan.lines.map(l => <li key={l}><span>{l}</span></li>)}
            </ul>
          </ConfirmCard>
        </Modal>
      )}
    </section>
  );
}
