import { useState, useEffect, useCallback } from 'react';
import { SA, SA_THEME_CSS, SA_THEME_CLASS } from '../theme';
import { laWeekStart } from '../periods';
import { roleAtLeast } from '../../../constants/roles';
import { useShellMe, useShellMembers } from '../shellReads';
import { createNugget } from '../../../utils/nuggets';
import { goalsApi, OPEN_TASKS, OPEN_PIPELINE_RECORD } from '../goals/goalsApi';
import AddMenu, { ADD_GROUP } from '../goals/AddMenu';
import AddFlows from '../goals/AddFlows';
import { memberLookup, labelStyle, inputStyle, Btn, ErrorNote } from '../goals/goalsUi';
import { useLinkOptions } from '../tasks/linkTargets';
import QuickAdd from '../tasks/QuickAdd';
import CallNotesPanel from '../tasks/CallNotesPanel';
import Modal from '../../../ui/overlay/Modal';
import { K2Button, K2Seg } from '../../../ui/kit2';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';

// sales-ia-v1 Stage 3 - the "+" in the workspace header. One panel, three
// modes: Task mounts QuickAdd, Note mounts CallNotesPanel (Intake), Idea
// appends to the browser-only Ideas store through the setter App.js owns.
// one-plus-button-v1 P1: the "+" opens ONE menu - Capture: Task · Note · Idea (this panel, in that mode; C / T / N / I
// unchanged) | Add: Employer · Partner · Target · Person (AddFlows, the same forms Pipeline's "+ Add ▾" opens). After an
// add, Pipeline › Companies opens with the row highlighted and its window open (OPEN_PIPELINE_RECORD).
const MODES = [{ id: 'task', label: 'Task', meta: 'T' }, { id: 'note', label: 'Note', meta: 'N' }, { id: 'idea', label: 'Idea', meta: 'I' }];
const CAPTURE_GROUP = { id: 'capture', label: 'Capture', items: MODES.map(m => ({ id: `capture:${m.id}`, label: m.label, meta: m.meta })) };
const HEADER_GROUPS = [CAPTURE_GROUP, ADD_GROUP];
const MODE_KEYS = { t: 'task', n: 'note', i: 'idea' };
const WIDTH = 560;
const FORM_ID = 'quick-capture-task';

export const inTextField = el => !!el && (el.isContentEditable || !!el.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));

// app-shell-v2 Q8: hideTrigger = no "+" of its own - the shell's "+ To-do" opens this panel (SCOUT_CAPTURE), C still does.
// facade-v1 Stage 2 (TodayTasks C) - the ONE Quick capture, in the built Modal with the dirty guard: every "+ To-do" (the
// header's, the Tasks fixture's) opens it; Task / Note / Idea in the head; the Task tab's round "Add to-do" (T9: a modal
// is its own screen while open). Esc / backdrop / ✕ with text typed ask first.
export default function QuickCapture({ businessId, features, activeUser, onSaveNuggets, compact, hideTrigger = false }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('task');
  const [week] = useState(() => laWeekStart());
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [idea, setIdea] = useState('');
  const [savingIdea, setSavingIdea] = useState(false);
  const [adding, setAdding] = useState(null);
  const [addNote, setAddNote] = useState('');
  const [prefill, setPrefill] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [taskBusy, setTaskBusy] = useState(false);
  const enabled = !!features?.goals_sales;

  const me = useShellMe({ skip: !enabled });
  const members = useShellMembers(businessId, { skip: !(open || adding), onError: e => setError(e.message) });
  const links = useLinkOptions(businessId, week);

  const close = useCallback(() => { setOpen(false); setStatus(''); setError(''); setPrefill(null); setDirty(false); }, []);
  // scout-v3 R4: Scout's "+ Task" / "add a task …" opens this panel on Task, filled in.
  useEffect(() => {
    const onCapture = e => {
      const d = e.detail || {};
      if (d.businessId !== businessId) return;
      // the header's and the Tasks fixture's "+ To-do" send a blank form: only a form Scout filled in is Scout's (origin)
      // facade-v1 A16 / A27: the account card and the person card open it with the company filled in (origin 'card' -
      // the to-do is the person's own, not Scout's); kind 'waiting' = the card's Waiting on them row.
      const scout = d.origin !== 'card' && !!(d.text || d.due_date || d.link?.id || d.person_key);
      setPrefill({ at: Date.now(), scout, kind: d.kind === 'waiting' ? 'waiting' : 'todo', text: d.text || '', due_date: d.due_date || '', link: d.link?.id ? { type: d.link.type, id: d.link.id } : null, person_key: d.person_key || null });
      setMode('task'); setStatus(''); setError(''); setOpen(true);
    };
    window.addEventListener(SCOUT_CAPTURE, onCapture);
    return () => window.removeEventListener(SCOUT_CAPTURE, onCapture);
  }, [businessId]);
  const canEdit = !!me && (me.profile?.is_platform_owner || roleAtLeast(me.memberships?.find(m => m.business_id === businessId)?.role, 'member'));
  const show = enabled && canEdit;

  useEffect(() => {
    if (!show) return;
    const onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (inTextField(e.target)) return;
      const k = e.key.toLowerCase();
      if (!open) { if (k === 'c') { e.preventDefault(); setOpen(true); } return; }
      if (MODE_KEYS[k]) { e.preventDefault(); setMode(MODE_KEYS[k]); setStatus(''); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [show, open]);
  useEffect(() => { setDirty(false); }, [mode]);
  // a mode switch puts the cursor in that mode's field (the Modal focuses only on open)
  useEffect(() => {
    if (!open) return;
    const body = document.querySelector('[data-capture-panel] [data-ui-modal-body]');
    (body?.querySelector('textarea') || body?.querySelector('input'))?.focus();
  }, [open, mode]);
  useEffect(() => { if (!addNote) return undefined; const t = setTimeout(() => setAddNote(''), 5000); return () => clearTimeout(t); }, [addNote]);

  if (!show) return null;

  const lookup = memberLookup(members);
  const meId = me.profile?.id;
  const openTasks = filter => window.dispatchEvent(new CustomEvent(OPEN_TASKS, { detail: { link: null, filter } }));
  const addTask = async body => {
    setError('');
    try {
      // something THEY owe us: no owner of ours, waiting_on names who (the existing waiting writer)
      if (prefill?.kind === 'waiting') {
        const { waiting_on: who, owner_user_id: _own, ...rest } = body;
        await goalsApi.createWeekGoal(businessId, { ...rest, kind: 'waiting', week_start: week, owner_user_id: null, waiting_on: who || null });
        setStatus(`Waiting on them: ${body.text}`);
        return true;
      }
      // todo-events-v1 T2 / T7: a to-do saved from the form Scout opened is Scout's (origin), and keeps the person it was about
      const { waiting_on: _who, ...todo } = body;
      await goalsApi.createWeekGoal(businessId, { ...todo, kind: 'todo', week_start: week, ...(prefill?.scout ? { origin: 'scout', ...(prefill.person_key ? { person_key: prefill.person_key } : {}) } : prefill?.person_key ? { person_key: prefill.person_key } : {}) });
      setStatus(body.owner_user_id === meId ? `Added: ${body.text}` : `Added for ${lookup(body.owner_user_id).first}: ${body.text}`);
      return true;
    } catch (e) { setError(e.message); return false; }
  };
  const noteCreated = () => { close(); openTasks('team'); };
  const pick = id => {
    setAddNote('');
    if (id.startsWith('capture:')) { setMode(id.slice('capture:'.length)); setStatus(''); setOpen(true); return; }
    setAdding(id);
  };
  const added = (record, { section = null, text = null } = {}) => {
    setAdding(null);
    if (text) setAddNote(text);
    if (record?.id) window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${record.type}-${record.id}`, section } }));
  };
  const saveIdea = async () => {
    if (!idea.trim() || savingIdea) return;
    setSavingIdea(true); setError(''); setDirty(false);
    const nugget = await createNugget({ text: idea, myName: activeUser?.name || 'AE' });
    onSaveNuggets(ns => [nugget, ...ns]);
    setIdea(''); setSavingIdea(false); setStatus('Saved to Ideas on this browser');
  };

  const head = <K2Seg label="Capture mode" items={MODES.map(m => [m.id, <>{m.label} <span className="k2-mono" style={{ marginLeft: 4 }}>{m.meta}</span></>])} value={mode} onChange={m => { setMode(m); setStatus(''); }} />;
  const footer = mode === 'task' ? (
    <>
      <span className="k2-mono" style={{ flex: 1, minWidth: 160 }}>Enter saves · the guard asks if you close with text typed</span>
      <K2Button shape="round" type="submit" form={FORM_ID} disabled={taskBusy} data-capture-add>{taskBusy ? 'Adding…' : 'Add to-do'}</K2Button>
    </>
  ) : null;

  return (
    <>
      <style>{SA_THEME_CSS}</style>
      {!hideTrigger && <AddMenu phone={!!compact} groups={HEADER_GROUPS} label="Capture or add" onPick={pick} buttonLabel="+"
        buttonProps={{ 'aria-label': 'Quick capture', title: 'Capture (C) or add a company / person', 'data-capture-button': true, style: { width: 32, padding: 0, fontSize: 20, lineHeight: 1, flexShrink: 0 } }} />}
      {adding && <span className={`${SA_THEME_CLASS} ui-theme-dark no-print`}><AddFlows businessId={businessId} members={members} adding={adding} onClose={() => setAdding(null)} onAdded={added} /></span>}
      {addNote && <span role="status" data-add-note style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 4062, padding: '10px 16px', borderRadius: 10, background: SA.surface2, border: `1px solid ${SA.border}`, color: SA.text, fontSize: 14 }}>{addNote}</span>}
      {open && (
        <Modal label="Quick capture" head={head} width={WIDTH} compact={!!compact} onClose={close} dirty={dirty} footer={footer}
          onSave={mode === 'task' ? () => document.getElementById(FORM_ID)?.requestSubmit() : undefined} data-capture-panel>
          <div className={SA_THEME_CLASS} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {mode === 'task' && <QuickAdd key={prefill?.at || 'blank'} formId={FORM_ID} prefill={prefill} meId={meId} members={members} lookup={lookup} links={links} onAdd={addTask} onDirty={setDirty} onBusy={setTaskBusy} />}
            {mode === 'note' && (
              <div onInput={() => setDirty(true)} style={{ margin: '-14px -16px -20px', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <CallNotesPanel businessId={businessId} members={members} lookup={lookup} links={links} onClose={close} onCreated={noteCreated} onShowCalls={() => { close(); openTasks('team'); }} onFiled={t => { setDirty(false); setMode('task'); setStatus(t); }} />
              </div>
            )}
            {mode === 'idea' && (
              <div onInput={() => setDirty(true)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <span style={{ ...labelStyle, color: SA.soft }}>Idea</span>
                <textarea value={idea} onChange={e => setIdea(e.target.value)} aria-label="Idea" disabled={savingIdea} rows={4}
                  placeholder="What would make this better? Be specific."
                  onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveIdea(); } }}
                  style={{ ...inputStyle, height: 'auto', minHeight: 96, padding: '10px 12px', resize: 'vertical', lineHeight: 1.5, fontSize: 14 }} />
                <footer style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: SA.muted }}>Saves to Ideas on this browser</span>
                  <Btn primary style={{ marginLeft: 'auto' }} disabled={!idea.trim() || savingIdea} onClick={saveIdea}>{savingIdea ? 'Saving…' : 'Save idea ⌘↵'}</Btn>
                </footer>
              </div>
            )}
            {(status || error) && (
              <div>
                {status && <span role="status" style={{ fontSize: 13, color: SA.good }} data-capture-status>{status}</span>}
                {error && <ErrorNote message={error} />}
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
