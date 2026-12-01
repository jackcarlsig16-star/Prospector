import { useState, useEffect, useId, useRef } from 'react';
import { SA } from '../../theme';
import { goalsApi } from '../goalsApi';
import { inputStyle, numStyle, ErrorNote } from '../goalsUi';
import SidePanel from '../../SidePanel';
import Button from '../../../../ui/Button';
import Segmented from '../../../../ui/Segmented';
import { HowChips, lbl, note, rule } from './PlanParts';
import { value, md, periodLong } from './planText';

// company-plan-v1 Stage 2 (P24-P30) - the 520 px panel a goal line is added and edited in (a full-height sheet on a
// phone). "To date" is never an input: it is printed with where it is read from. A count you confirm takes "+1
// confirmed" with a note; a yes / no line is marked done. A line's measure, vertical and period are fixed once it
// exists (ruling C-7) - they are shown, not offered. Weeks are always split evenly from the month; a Scorecard measure's
// weeks are written into the Scorecard's weekly goals by the server, a funnel measure's weeks have no goal.
// Follow-up (Nov 30): a click on Save is never silent - a Save that cannot go says what it needs, a save in flight
// reads "Saving…", one that gets no answer says so, and a click behind the panel does not throw typed fields away.
// + Goal offers the quarter split; the owner moves a vertical's line under a company goal with its measure, or out.
export const SAVE_WAIT_MS = 20000;
export const NO_ANSWER = 'No answer after 20 seconds, so nothing is confirmed saved. Reload the page and check before saving again.';
export const UNSAVED = 'Not saved yet. Save it, or Cancel to discard what you typed.';
const CHILD = { company: ['quarter', 'quarters', 4], quarter: ['month', 'months', 3], month: ['week', 'weeks', null] };
const input = { ...inputStyle, height: 32, fontSize: 13.5, width: '100%' };
const KIND_WORD = { create: 'created', edit: 'edited', target: 'target', split: 'split', assign: 'owner', confirm: '+1 confirmed', done: 'done', archive: 'archived', restore: 'restored', undo: 'confirmation taken back' };
export const noteLine = e => [md(e.at.slice(0, 10)), e.by, e.kind === 'target' ? `target ${e.before?.target ?? '—'} → ${e.after?.target ?? '—'}` : KIND_WORD[e.kind] || e.kind, e.note ? `“${e.note}”` : null, e.undone_at ? 'taken back' : null].filter(Boolean).join(' · ');

function Row({ label, hint, children, htmlFor }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      {htmlFor ? <label htmlFor={htmlFor} style={lbl}>{label}</label> : <span style={lbl}>{label}</span>}
      {children}
      {hint && <span style={note}>{hint}</span>}
    </div>
  );
}

// row: the line being edited, or null to add one. preset (add only): { year, parent?, vertical?, owner_user_id? }.
export default function PlanEdit({ businessId, row = null, preset = {}, data, rows, isOwner, meId, narrow, onNav, onClose, onSaved }) {
  const ids = { name: useId(), measure: useId(), owner: useId(), target: useId(), under: useId(), obstacle: useId(), note: useId(), attach: useId(), confirm: useId(), vertical: useId() };
  const tops = rows.filter(r => r.level === 'company' && !r.parent_id && !r.vertical);
  const [name, setName] = useState(row?.name || (preset.vertical ? data.vertical_words[preset.vertical] : ''));
  const [measure, setMeasure] = useState('');
  const [under, setUnder] = useState(preset.under || (preset.vertical ? tops[0]?.id || '' : ''));
  const [vertical, setVertical] = useState(preset.vertical || '');
  const forVertical = !!(preset.vertical || preset.pickVertical);
  const verticals = data.verticals.rows.filter(r => r.vertical);
  const [owner, setOwner] = useState(row ? row.owner?.id || '' : preset.owner_user_id || '');
  const [target, setTarget] = useState(row?.target == null ? '' : String(row.target));
  const [how, setHow] = useState(row?.how || []);
  const [obstacle, setObstacle] = useState(row?.obstacle || '');
  const [text, setText] = useState('');
  const [split, setSplit] = useState('');
  const [place, setPlace] = useState(row?.parent_id || '');
  const [typed, setTyped] = useState([]);
  const [confirmNote, setConfirmNote] = useState('');
  const [events, setEvents] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (!row) return undefined; let on = true; goalsApi.planGoalEvents(businessId, row.id).then(e => on && setEvents(e)).catch(() => on && setEvents([])); return () => { on = false; }; }, [businessId, row]);

  const parent = row ? rows.find(r => r.id === row.parent_id) : rows.find(r => r.id === under) || null;
  const kind = row ? row.measure.kind : parent ? parent.measure.kind : measure.split('|')[0];
  const child = CHILD[row ? row.level : 'company'];
  const canSplit = !!child && !!kind && kind !== 'outcome_date';
  // Where a vertical's line may sit: under a company-wide goal with its measure, or on its own (the owner's call).
  const homes = row && row.level === 'company' && row.vertical && isOwner ? tops.filter(t => t.id !== row.id && t.measure.kind === row.measure.kind && t.measure.key === row.measure.key && t.period_start === row.period_start && t.period_end === row.period_end) : [];
  const canMove = homes.length > 0 || (!!row?.parent_id && row.level === 'company' && isOwner);
  const weekRow = row?.level === 'week' && (kind === 'scorecard' || kind === 'funnel');
  const takesTarget = kind !== 'outcome_date' && !weekRow;
  const n = child?.[2] ?? 0;
  const typedSum = typed.reduce((s, v) => s + (Number(v) || 0), 0);
  const num = v => (v === '' || v == null ? null : Number(v));
  const bad = v => v !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0);
  const missing = !name.trim() ? 'a name' : !(row || parent || measure) ? 'what it is measured by' : !row && forVertical && !vertical ? 'its vertical' : bad(target) ? 'a target that is a number, zero or more'
    : split === 'typed' && typed.some(bad) ? `${child[0]} targets that are numbers, zero or more` : !row && split === 'even' && target === '' ? 'a target to split evenly' : '';
  const snap = JSON.stringify([name, measure, under, vertical, owner, target, how, obstacle, text, split, typed, place, confirmNote]);
  const opened = useRef(snap);
  const leave = () => { if (busy) return; if (snap !== opened.current) setError(UNSAVED); else onClose(); };

  const act = async fn => {
    setBusy(true); setError('');
    let timer;
    try { await Promise.race([fn(), new Promise((_, no) => { timer = setTimeout(() => no(new Error(NO_ANSWER)), SAVE_WAIT_MS); })]); }
    catch (e) { setError(e.message); setBusy(false); }
    finally { clearTimeout(timer); }
  };
  const splitBody = () => (split === 'typed' ? { mode: 'typed', values: typed.map(num) } : { mode: 'even' });
  const save = () => act(async () => {
    if (!row) {
      const [mk, key] = measure.split('|');
      const more = canSplit && split ? { split: splitBody() } : {};
      const r = await goalsApi.createPlanGoal(businessId, parent
        ? { parent_id: parent.id, level: 'company', vertical, name: name.trim(), owner_user_id: owner || null, target: num(target), how, obstacle: obstacle.trim() || null, note: text.trim() || null, ...more }
        : { year: preset.year, name: name.trim(), measure_kind: mk, measure_key: key, ...(vertical ? { vertical } : {}), owner_user_id: owner || null, target: takesTarget ? num(target) : null, how, obstacle: obstacle.trim() || null, note: text.trim() || null, ...more });
      const n = r?.attached_lines?.length || 0;
      return onSaved([`Goal added · “${name.trim()}”`, r?.attached_under ? `under “${r.attached_under.name}” (same measure)` : null, n ? `${n} vertical line${n === 1 ? '' : 's'} now under it` : null,
        r?.split ? 'split across quarters' : r?.split_error ? `the split was NOT saved: ${r.split_error}` : null].filter(Boolean).join(' · '));
    }
    await goalsApi.updatePlanGoal(businessId, row.id, { name: name.trim(), ...(takesTarget ? { target: num(target) } : {}), ...(isOwner ? { owner_user_id: owner || null } : {}), how, obstacle: obstacle.trim() || null, note: text.trim() || null,
      ...(canMove && place !== (row.parent_id || '') ? { parent_id: place || null } : {}), expect_updated_at: row.updated_at });
    if (split) await goalsApi.splitPlanGoal(businessId, row.id, splitBody());
    onSaved('Saved');
  });
  const archive = () => act(async () => { const r = await goalsApi.archivePlanGoal(businessId, row.id); onSaved(`Archived${r.lines > 1 ? ` with the ${r.lines - 1} line${r.lines === 2 ? '' : 's'} under it` : ''}`, { restore: row.id }); });
  const confirm = () => act(async () => { await goalsApi.confirmPlanGoal(businessId, row.id, confirmNote.trim()); onSaved('+1 confirmed'); });
  const done = flag => act(async () => { await goalsApi.donePlanGoal(businessId, row.id, flag); onSaved(flag ? 'Marked done' : 'Marked not done'); });

  const options = data.measures.flatMap(g => g.items.map(i => ({ group: g.group, id: `${i.kind}|${i.key}`, label: i.label })));
  const measureWord = row ? row.measure.tag : parent ? parent.measure.tag : null;
  const free = data.how_features.filter(f => !how.includes(f.id));
  const title = row ? 'Edit goal' : vertical ? `Goal for ${data.vertical_words[vertical]}` : forVertical ? 'Goal for a vertical' : 'Add a goal';
  return (
    <SidePanel label={title} onClose={leave} width={narrow ? '100%' : 520}>
      <div data-plan-edit={row?.id || 'new'} style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, color: SA.text }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{title}</h2>
          {(row && parent) && <span style={note}>{row.level === 'company' ? row.vertical_word : row.name} · under “{parent.name}”</span>}
        </div>
        <Row label="Name · your words" htmlFor={ids.name}><input id={ids.name} value={name} maxLength={200} onChange={e => setName(e.target.value)} style={input} /></Row>
        {!row && preset.pickVertical && (
          <Row label="Vertical" htmlFor={ids.vertical}>
            <select id={ids.vertical} value={vertical} onChange={e => { setVertical(e.target.value); if (!name.trim() || verticals.some(v => v.word === name)) setName(data.vertical_words[e.target.value] || ''); }} style={input}><option value="">Pick one…</option>{verticals.map(v => <option key={v.vertical} value={v.vertical}>{v.word}</option>)}</select>
          </Row>
        )}
        {!row && forVertical && tops.length > 0 && (
          <Row label="Under" htmlFor={ids.under} hint="A vertical’s line sits under the company goal it shares a measure with. Typed on its own, it is still put under a company goal with the same measure.">
            <select id={ids.under} value={under} onChange={e => setUnder(e.target.value)} style={input}>{tops.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="">Its own line</option></select>
          </Row>
        )}
        {canMove && (
          <Row label="Under" htmlFor={ids.under} hint="Only a company goal with the same measure and period is offered.">
            <select id={ids.under} value={place} onChange={e => setPlace(e.target.value)} style={input}>{[...(row.parent_id && !homes.some(t => t.id === row.parent_id) && parent ? [parent] : []), ...homes].map(t => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="">Its own line</option></select>
          </Row>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : '1fr 160px', gap: 12 }}>
          {measureWord
            ? <Row label="Measured by" hint={row ? 'Fixed once the line exists - archive it and add another to change it.' : 'The same measure as the line above it.'}><span data-plan-measure style={{ ...input, display: 'flex', alignItems: 'center', color: SA.soft }}>{measureWord}</span></Row>
            : (
              <Row label="Measured by" htmlFor={ids.measure} hint="The Scorecard list is the weekly registry’s. Nothing new is computed for the plan.">
                <select id={ids.measure} value={measure} onChange={e => setMeasure(e.target.value)} style={input}>
                  <option value="">Pick one…</option>
                  {data.measures.map(g => <optgroup key={g.group} label={g.group}>{options.filter(o => o.group === g.group).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>)}
                </select>
              </Row>
            )}
          <Row label="Owner" htmlFor={ids.owner} hint={!isOwner ? 'The workspace owner changes a line’s owner.' : null}>
            <select id={ids.owner} value={owner} disabled={!isOwner} onChange={e => setOwner(e.target.value)} style={input}>
              <option value="">No owner</option>
              {data.members.map(m => <option key={m.user_id} value={m.user_id}>{m.name}{m.user_id === meId ? ' (you)' : ''}</option>)}
            </select>
          </Row>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : '160px 1fr', gap: 12 }}>
          {takesTarget
            ? <Row label="Target" htmlFor={ids.target} hint={bad(target) ? 'A number, zero or more.' : null}><input id={ids.target} inputMode="decimal" value={target} placeholder="No target yet" onChange={e => setTarget(e.target.value)} style={{ ...input, ...numStyle }} /></Row>
            : <Row label="Target"><span style={note}>{weekRow ? (kind === 'scorecard' ? 'This week’s goal lives in the Scorecard - split the month to write it.' : data.wording.week_funnel) : 'A yes / no line has a date, not a target.'}</span></Row>}
          <Row label="Period"><span data-plan-period style={{ ...input, display: 'flex', alignItems: 'center', color: SA.soft }}>{row ? periodLong(row) : parent ? periodLong(parent) : `${preset.year} · Jan 1 to Dec 31`}</span></Row>
        </div>
        {canSplit && (
          <Row label={`Split across ${child[1]}`} hint={child[0] === 'week' ? (kind === 'funnel' ? data.wording.week_funnel : kind === 'scorecard' ? 'Weeks are split evenly from the month and written into the Scorecard’s weekly goals.' : 'Weeks are split evenly from the month.') : 'Nothing is forced: leave it, or leave a typed box empty for a gap row.'}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <Segmented label={`Split across ${child[1]}`} dense value={split} onChange={v => { setSplit(s => (s === v ? '' : v)); if (v === 'typed') setTyped(t => (t.length === n ? t : Array.from({ length: n }, () => ''))); }}
                items={child[0] === 'week' ? [{ id: 'even', label: 'Evenly' }] : [{ id: 'even', label: 'Evenly' }, { id: 'typed', label: 'Typed' }]} />
              {split === 'typed' && typed.map((v, i) => <input key={i} aria-label={`${child[0]} ${i + 1} target`} inputMode="decimal" value={v} onChange={e => setTyped(t => t.map((x, j) => (j === i ? e.target.value : x)))} style={{ ...input, ...numStyle, width: 72 }} />)}
            </div>
            {split === 'typed' && <span data-plan-split-sum style={{ ...note, color: target !== '' && typedSum !== Number(target) ? SA.warn : SA.muted }}>adds up to {value(typedSum)}{target !== '' ? ` of ${value(Number(target))}` : ''}</span>}
            {split === 'even' && <span data-plan-split-even style={note}>{row?.split ? 'Re-splits' : 'Splits'} this line’s target evenly when you save.</span>}
          </Row>
        )}
        {row && (
          <Row label="To date">
            <div data-plan-edit-todate style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ ...numStyle, fontSize: 20, fontWeight: 600 }}>{value(row.to_date, row.measure.unit)}</span>
              <span style={note}>{row.to_date_source}{row.beside ? ` · ${row.beside}` : ''} · not editable here</span>
            </div>
            {kind === 'outcome_confirm' && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input id={ids.confirm} aria-label="A note with this confirmation" placeholder="What was confirmed" maxLength={300} value={confirmNote} onChange={e => setConfirmNote(e.target.value)} style={{ ...input, flex: '1 1 200px', width: 'auto' }} />
                <Button size="sm" disabled={busy} onClick={confirm}>+1 confirmed</Button>
              </div>
            )}
            {kind === 'outcome_date' && <div><Button size="sm" disabled={busy} onClick={() => done(row.status !== 'done')}>{row.status === 'done' ? 'Mark not done' : 'Mark done'}</Button></div>}
          </Row>
        )}
        <Row label="How Prospector moves this">
          <HowChips ids={how} features={data.how_features} onNav={onNav} onRemove={id => setHow(h => h.filter(x => x !== id))} />
          {free.length > 0 && <select id={ids.attach} aria-label="Attach a feature" value="" onChange={e => e.target.value && setHow(h => [...h, e.target.value])} style={{ ...input, width: 'auto', alignSelf: 'flex-start' }}><option value="">+ Attach a feature</option>{free.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select>}
        </Row>
        <Row label="Obstacle · one line" htmlFor={ids.obstacle}>
          <input id={ids.obstacle} value={obstacle} maxLength={140} placeholder="What is most likely to stop this" onChange={e => setObstacle(e.target.value)} style={input} />
          <span style={{ ...note, ...numStyle, alignSelf: 'flex-end' }}>{obstacle.length} / 140</span>
        </Row>
        <Row label="Notes" htmlFor={ids.note}>
          {row && (events === null ? <span style={note}>Loading…</span> : events.length ? <ul data-plan-notes style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 140, overflowY: 'auto' }}>{events.map(e => <li key={e.id} style={{ ...note, color: SA.soft }}>{noteLine(e)}</li>)}</ul> : <span style={note}>No notes yet.</span>)}
          <input id={ids.note} value={text} maxLength={300} placeholder="Add a note with this change" onChange={e => setText(e.target.value)} style={input} />
        </Row>
        {error && <ErrorNote message={error} />}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderTop: rule, paddingTop: 14, flexWrap: 'wrap' }}>
          {row ? <Button variant="danger" size="sm" disabled={busy} onClick={archive}>Archive goal</Button> : <span />}
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {missing && !busy && <span data-plan-missing style={note}>To save, this needs {missing}.</span>}
            <Button size="sm" onClick={onClose}>Cancel</Button><Button variant="primary" size="sm" disabled={busy || !!missing} disabledReason={missing ? `To save, this needs ${missing}.` : 'Saving…'} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
          </span>
        </div>
      </div>
    </SidePanel>
  );
}
