import { useState, useEffect } from 'react';
import { goalsApi } from '../goals/goalsApi';
import Modal from '../../../ui/overlay/Modal';
import ConfirmCard from '../../../ui/overlay/ConfirmCard';
import { say } from '../../../ui/overlay/Toast';
import { K2Button } from '../../../ui/kit2';
import { SA } from '../theme';
import '../goals/cardCss';

// FIX linkedin-log-v1 L1 / L2 - "Log LinkedIn" on a person: the fields by hand come first (They replied · date · note,
// one row per message); under them the optional paste box - a thread copied from LinkedIn is read by its shape on the
// server (no model) and used in place of the fields. Then ONE confirm card says what will be filed; File files it and
// the Toast carries Undo for 15 s. Nothing is written before File; a message of ours keeps no text, a reply's words
// are its note with addresses, numbers and links removed.
export const REPLY_CLASS_WORD = { positive: 'Positive', neutral: 'Neutral', not_interested: 'Not interested' };
const CLASS_COLOR = { positive: SA.good, neutral: SA.muted, not_interested: SA.warn };
const UNDO_MS = 15000;
const laToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const dayWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const blank = () => ({ replied: false, date: laToday(), note: '' });

export function planRows(plan) {
  const rows = plan.turns.map((t, i) => ({
    key: `t${i}`, title: t.who === 'us' ? 'LinkedIn message' : 'LinkedIn reply', kind: dayWord(t.day),
    ...(t.already && (t.who === 'us' || t.reply_filed) ? { skipped: 'already filed' } : { to: t.who === 'us' ? 'touch' : `touch + reply · ${REPLY_CLASS_WORD[t.class]}`, note: t.who === 'them' ? t.note : null }),
  }));
  if (plan.todo) rows.push({ key: 'todo', title: plan.todo.text, kind: 'to-do', to: `due ${dayWord(plan.todo.due)}` });
  if (plan.profile) rows.push({ key: 'profile', title: 'LinkedIn profile link', kind: plan.person.name, to: 'saved (none on file)' });
  return rows;
}

export default function LinkedinPaste({ businessId, person, initialText = '', origin = 'manual', compact = false, onClose, onChanged }) {
  const [text, setText] = useState(initialText);
  const [rows, setRows] = useState([blank()]);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pasted = !!text.trim();
  const input = () => (pasted ? { text } : { manual: rows.map(m => ({ who: m.replied ? 'them' : 'us', date: m.date, note: m.replied ? m.note.trim() : '' })) });
  const read = async () => {
    setBusy(true); setError('');
    try {
      const p = await goalsApi.linkedinPlan(businessId, person.key, input());
      if (p.ok) setPlan(p); else setError(p.reason);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const file = async () => {
    setBusy(true); setError('');
    try {
      const r = await goalsApi.linkedinFile(businessId, person.key, { ...input(), origin });
      onClose(); onChanged?.();
      say({ text: r.text, ms: UNDO_MS, undo: async () => { await goalsApi.linkedinUndo(businessId, r.batch_id); onChanged?.(); } });
    } catch (e) { setError(e.message); setBusy(false); }
  };
  const setRow = (i, k, v) => setRows(list => list.map((m, n) => (n === i ? { ...m, [k]: v } : m)));
  const nothing = plan && !plan.counts.touches && !plan.counts.replies;
  const can = pasted || rows.every(m => m.date && (!m.replied || m.note.trim()));

  if (plan) {
    return (
      <Modal label={`Log LinkedIn · ${person.name}`} bare compact={compact} onClose={() => setPlan(null)} data-linkedin-modal="confirm">
        <ConfirmCard title={plan.title} rows={planRows(plan)} busy={busy} canConfirm={!nothing} confirm="File" onConfirm={file} onCancel={() => setPlan(null)} cancel="Back" data-linkedin-confirm
          warn={<>
            {plan.name_differs && <span className="cw-err" role="note">The thread names {plan.thread_name}; this files on {plan.person.name}.</span>}
            {error && <span className="cw-err" role="alert">{error}</span>}
          </>} />
      </Modal>
    );
  }
  return (
    <Modal label={`Log LinkedIn · ${person.name}`} compact={compact} dirty={rows.some(m => m.note.trim()) || (pasted && text !== initialText)} saving={busy} onSave={read} onClose={onClose} footRule data-linkedin-modal="paste"
      footer={<><K2Button onClick={onClose} disabled={busy}>Cancel</K2Button><K2Button shape="round" onClick={read} disabled={busy || !can} data-modal-save>{busy ? 'Reading…' : 'Review'}</K2Button></>}>
      <div className="cw-form">
        {rows.map((m, i) => (
          <div key={i} role="group" aria-label={`Message ${i + 1}`} style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : '120px 150px minmax(0, 1fr)', gap: 8, alignItems: 'end', opacity: pasted ? 0.5 : 1 }}>
            <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', minHeight: 32, fontSize: 13 }}><input type="checkbox" data-guard-focus={i === 0 ? '' : undefined} checked={m.replied} disabled={pasted} onChange={e => setRow(i, 'replied', e.target.checked)} />They replied</label>
            <label className="cw-fld"><span className="cw-eb">Date</span><input aria-label="Date" type="date" className="cw-in" value={m.date} max={laToday()} disabled={pasted} onChange={e => setRow(i, 'date', e.target.value)} /></label>
            <label className="cw-fld"><span className="cw-eb">{m.replied ? 'Note (what they said)' : 'Note (a message of ours keeps none)'}</span><input aria-label="Note" className="cw-in" value={m.note} maxLength={500} disabled={pasted || !m.replied} onChange={e => setRow(i, 'note', e.target.value)} /></label>
          </div>
        ))}
        <span><K2Button onClick={() => setRows(list => [...list, blank()])} disabled={pasted || rows.length >= 20}>+ Message</K2Button></span>
        <label className="cw-fld"><span className="cw-eb">Or paste the thread, as copied from LinkedIn (optional — it is used in place of the fields)</span>
          <textarea aria-label="LinkedIn thread" rows={6} className="cw-in" value={text} onChange={e => setText(e.target.value)} placeholder={'Tuesday\nJack Carlson sent the following message at 10:42 AM\n…'} />
        </label>
        <span className="cw-eb">Read by its shape, not by a model. Stored: the dates, and a reply's words as its note with any email, phone or link removed.</span>
        {error && <span className="cw-err" role="alert">{error}</span>}
      </div>
    </Modal>
  );
}

// The person's LinkedIn replies, each with its class as a pill a Member can change.
export function LinkedinReplies({ businessId, personKey, canEdit, tick = 0 }) {
  const [replies, setReplies] = useState(null);
  useEffect(() => {
    let live = true;
    goalsApi.linkedinReplies(businessId, personKey).then(r => live && setReplies(r.replies)).catch(() => live && setReplies([]));
    return () => { live = false; };
  }, [businessId, personKey, tick]);
  const change = async (r, cls) => {
    try { const out = await goalsApi.linkedinReplyClass(businessId, r.id, cls); setReplies(list => list.map(x => (x.id === r.id ? out.reply : x))); }
    catch (e) { say({ text: e.message, tone: 'bad' }); }
  };
  if (!replies?.length) return null;
  return (
    <div data-linkedin-replies>
      <span className="ui-group-label">LinkedIn replies</span>
      <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {replies.map(r => (
          <li key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ color: SA.muted, fontSize: 12 }}>{dayWord(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date(r.replied_at)))}</span>
              {canEdit
                ? <select aria-label="Reply class" className="k2-pill" data-k2-shape="round" data-reply-class={r.class} value={r.class} onChange={e => change(r, e.target.value)} style={{ color: CLASS_COLOR[r.class], background: 'transparent', cursor: 'pointer' }}>{Object.entries(REPLY_CLASS_WORD).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
                : <span className="k2-pill" data-k2-shape="round" data-reply-class={r.class} style={{ color: CLASS_COLOR[r.class] }}>{REPLY_CLASS_WORD[r.class]}</span>}
            </span>
            {r.note && <span style={{ color: SA.soft, fontSize: 12, overflowWrap: 'anywhere' }}>{r.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
