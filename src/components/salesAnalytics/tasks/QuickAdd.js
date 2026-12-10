import { useEffect, useState } from 'react';
import { laDateString } from '../periods';
import { OwnerPick, DuePick, LinkPick, TP_CSS } from './TodoPickers';

// The Task tab of Quick capture (facade-v1 TodayTasks C): type, Enter saves. Defaults: owner = me, this week, no due
// date, no link; Owner ▾ / Due ▾ / Link ▾ are popovers. The submit button lives in the modal's footer (form={formId}).
// prefill = { text, due_date, link: { type, id } } (scout-v3 R4: Scout opens this form filled in; saving is the user's).
// onDirty(bool): there is typed text that is not saved yet (the modal's guard).
export default function QuickAdd({ formId, meId, members, lookup, links, onAdd, onDirty, onBusy, prefill = null }) {
  const [text, setText] = useState(prefill?.text || '');
  const [owner, setOwner] = useState(undefined); // undefined = me (meId can arrive after first render)
  const [due, setDue] = useState(prefill?.due_date || null);
  const [link, setLink] = useState(prefill?.link || null);
  const [busy, setBusy] = useState(false);
  // facade-v1 A16: kind 'waiting' = something they owe us (the card's Waiting on them row) - who, no owner of ours
  const waiting = prefill?.kind === 'waiting';
  const [who, setWho] = useState('');
  const ownerId = owner === undefined ? meId || null : owner;
  useEffect(() => { onDirty?.(!!text.trim()); }, [text, onDirty]);
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);

  const submit = async e => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await onAdd({ text: text.trim(), owner_user_id: ownerId, due_date: due || null, link_type: link?.type ?? null, link_id: link?.id ?? null, waiting_on: who.trim() || null });
    setBusy(false);
    if (ok) { setText(''); setWho(''); setOwner(undefined); setDue(null); setLink(null); }
  };
  const field = { boxSizing: 'border-box', height: 40, borderRadius: 8, background: '#0B0D10', color: '#E9ECF0', padding: '0 12px', font: "14px 'Geist', ui-sans-serif, system-ui, sans-serif" };

  return (
    <form id={formId} onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-quick-add>
      <style>{TP_CSS}</style>
      <input value={text} onChange={e => setText(e.target.value)} aria-label={waiting ? 'Waiting on them' : 'New to-do'} placeholder={waiting ? 'What do they owe us' : 'Add a to-do'} disabled={busy} data-guard-focus
        style={{ ...field, border: '1px solid #8FA8FF' }} />
      {waiting && <input value={who} onChange={e => setWho(e.target.value)} aria-label="Who owes it" placeholder="Who owes it (optional)" maxLength={80} disabled={busy} style={{ ...field, border: '1px solid rgba(120,130,144,.42)' }} />}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!waiting && <OwnerPick value={ownerId} members={members} lookup={lookup} meId={meId} what="the new to-do" onPick={setOwner} />}
        <DuePick value={due} today={laDateString()} what="the new to-do" onPick={setDue} />
        <LinkPick link={link} links={links} what="the new to-do" onPick={(type, id) => setLink(type ? { type, id } : null)} />
      </div>
    </form>
  );
}
