import { useState } from 'react';
import { SA, saSans } from '../theme';
import { SEMANTIC } from '../palette';
import SourceNote from './SourceNote';
import { OwnerPick, DuePick, LinkPick } from './TodoPickers';

export const md = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
// ui-clarity-v1 R6 tertiary: a text action is identifiable only as a link, so it is underlined.
export const linkBtn = { all: 'unset', cursor: 'pointer', color: SA.link, fontSize: 13, minHeight: 28, display: 'inline-flex', alignItems: 'center', textDecoration: 'underline', textUnderlineOffset: 3 };

// round: the to-do's done circle (Kit v2 K6); square elsewhere (a pick in a list).
export function Box({ checked, disabled, title, onClick, label, round = false }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={checked} aria-label={label} title={title}
      style={{ width: round ? 20 : 22, height: round ? 20 : 22, flex: 'none', borderRadius: round ? 999 : 6, border: `1.5px solid ${checked ? SEMANTIC.healthy : SA.borderStrong}`, background: checked ? SEMANTIC.healthy : 'transparent', cursor: disabled ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
      {checked && <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke={SA.ground} strokeWidth="2.4" aria-hidden="true"><path d="m3 8.5 3.2 3L13 4.5" /></svg>}
    </button>
  );
}

function AddStep({ taskText, onAdd }) {
  const [text, setText] = useState('');
  const submit = async e => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await onAdd(text.trim())) setText('');
  };
  return (
    <form onSubmit={submit}>
      <input value={text} onChange={e => setText(e.target.value)} aria-label={`Add a step to ${taskText}`} placeholder="+ Add a step"
        style={{ ...saSans, width: '100%', fontSize: 13, height: 32, boxSizing: 'border-box', background: 'transparent', border: `1px dashed ${SA.border}`, borderRadius: 8, color: SA.text, padding: '0 10px' }} />
    </form>
  );
}

// One to-do or flag (facade-v1 T7, TodayTasks A): the round check, the text, one mono line (company · due · steps);
// opened, no box (hairlines only): Owner ▾ · Due ▾ · Link ▾ (popovers), the steps, Open in Today ▸ · Drop.
// `can` = { edit, remove } where remove is 'delete' (FIX-5: creator within 2 min, or Owner/Admin) or 'drop'.
export default function TaskRow({ t, isFlag, isOpen, onToggle, members, lookup, meId, links, today, week, can, act }) {
  const owner = lookup(t.owner_user_id);
  const nDone = t.steps.filter(s => s.done).length;
  const done = t.st === 'done';
  // All steps ticked makes a to-do done by itself; only a step reopens it.
  const doneBySteps = done && t.status !== 'done';
  const overdue = !done && t.due_date && t.due_date < today;
  const link = t.link_type ? { type: t.link_type, id: t.link_id } : null;
  const late = overdue ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${t.due_date}T12:00:00Z`)) / 864e5) : 0;
  const meta = [
    link && links.labelFor(link.type, link.id),
    t.due_date && (overdue ? <span key="d" style={{ color: SA.bad }}>{late} d late</span> : `due ${md(t.due_date)}`),
    t.steps.length > 0 && `${nDone}/${t.steps.length} steps`,
    (!isOpen && t.owner_user_id !== meId) && owner.first,
  ].filter(Boolean);
  return (
    <li data-task-id={t.id} style={{ borderTop: `1px solid rgba(120,130,144,.20)`, padding: '10px 0' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <div style={{ paddingTop: 1 }}>
          <Box round checked={done} disabled={!can.edit || doneBySteps || (isFlag && done)} label={`Done: ${t.text}`}
            title={doneBySteps ? 'Every step is ticked - untick a step to reopen' : isFlag ? 'Mark contacted and close the flag' : undefined}
            onClick={() => act.setDone(t, !done)} />
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <button type="button" className="ui-link ui-link--quiet" onClick={onToggle} aria-expanded={isOpen}
            style={{ fontSize: 14, fontWeight: isOpen ? 500 : 400, color: done ? SA.muted : SA.text, textDecoration: done ? 'line-through' : 'none', overflowWrap: 'anywhere', textAlign: 'left' }}>
            {isFlag && '🚩 '}{t.text}
          </button>
          {meta.length > 0 && <span className="k2-mono" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{meta.map((m, i) => <span key={i}>{i ? ' · ' : ''}{m}</span>)}</span>}
          {isOpen && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 6 }}>
              {can.edit ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <OwnerPick value={t.owner_user_id || null} members={members} lookup={lookup} meId={meId} allowNone={!isFlag} what={t.text} onPick={id => act.reassign(t, id || '')} />
                  {!isFlag && <DuePick value={t.due_date || null} today={today} what={t.text} onPick={d => act.update(t, { due_date: d })} />}
                  {!isFlag && <LinkPick link={link} links={links} what={t.text} onPick={(type, id) => act.update(t, { link_type: type, link_id: id })} />}
                </div>
              ) : <span style={{ fontSize: 12, color: SA.muted }}>{owner.first}{t.due_date ? ` · due ${md(t.due_date)}` : ''}</span>}
              {t.steps.length > 0 && (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {t.steps.map(s => (
                    <li key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13 }}>
                      <Box checked={s.done} disabled={!can.edit} label={`Step done: ${s.text}`} onClick={() => act.toggleStep(t, s)} />
                      <span style={{ color: s.done ? SA.muted : SA.text, textDecoration: s.done ? 'line-through' : 'none', paddingTop: 2 }}>{s.text}</span>
                    </li>
                  ))}
                </ul>
              )}
              {can.edit && <AddStep taskText={t.text} onAdd={text => act.addStep(t, text)} />}
              {t.flag_note && <span style={{ fontSize: 13, color: SA.soft }}>From {lookup(t.flagged_by).first}: “{t.flag_note}”</span>}
              {t.contacts.length > 0 && <span style={{ fontSize: 13, color: SA.muted }}>With {t.contacts.join(', ')}</span>}
              {t.source_note_id && <SourceNote noteId={t.source_note_id} category={t.category} canRead={can.edit} load={act.loadNote} />}
              {t.week_start !== week && <span style={{ fontSize: 12, color: SA.warn }}>From the week of {md(t.week_start)}</span>}
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                {!isFlag && <button type="button" style={linkBtn} onClick={() => act.openInToday(t)} data-task-open-today>Open in Today ▸</button>}
                {can.edit && can.remove === 'delete' && <button type="button" style={{ ...linkBtn, color: SA.bad }} onClick={() => act.remove(t)}>Delete</button>}
                {can.edit && can.remove === 'drop' && <button type="button" style={{ ...linkBtn, color: SA.bad }} onClick={() => act.drop(t)}>{isFlag ? 'Drop flag' : 'Drop'}</button>}
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
