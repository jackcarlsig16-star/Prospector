import { useState } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { K2Pill } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { say, toast } from '../../../../ui/overlay/Toast';
import { goalsApi } from '../goalsApi';
import { DialInfo } from '../Dial';

// goals-loop-v1 R2 / M3 - the owner's edits in place on Home › Goals: a channel's target cell for the week in view
// (click the figure, type, one confirm; it becomes 'typed' and stands over the formula), the row-head fields (lives
// target, share, owner, end-of-year goal, status) and "+ sub-channel". Each goes through the writer that already owns
// it (the channel-target writer, goals/channels plan -> act) and has an Undo; nothing here computes a figure.
const UNDO_MS = 8000;
const n = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
const parse = t => { const s = String(t).trim().replace(/,/g, ''); return s !== '' && /^\d*\.?\d+$/.test(s) ? Number(s) : NaN; };
const STATUS_WORD = { planned: 'Planned', proposed: 'Proposed' };

// A plan -> confirm card -> act -> Undo run, shared by every edit here.
function useConfirmed(onDone) {
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const ask = async (plan, act, undo) => {
    setBusy(true);
    try { const p = await plan(); if (p.unchanged) toast(p.title || 'Nothing to change.'); else setCard({ p, act, undo }); }
    catch (e) { toast(e.message, { tone: 'bad' }); } finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true);
    try {
      const r = await card.act(card.p.confirm), undo = card.undo;
      setCard(null);
      await onDone();
      say({ text: r.done || r.nothing || 'Saved.', ms: UNDO_MS, undo: r.event?.id ? async () => { await undo(r.event.id); await onDone(); toast('Undone.'); } : null });
    } catch (e) { setCard(null); toast(e.message, { tone: 'bad' }); await onDone(); } finally { setBusy(false); }
  };
  const modal = card && (
    <Modal label="Confirm the change" bare onClose={() => setCard(null)}>
      <ConfirmCard title={card.p.title || card.p.text} busy={busy} onConfirm={apply} onCancel={() => setCard(null)} data-goal-confirm>
        {card.p.lines?.length > 0 && <ul>{card.p.lines.map(l => <li key={l}><span>{l}</span></li>)}</ul>}
      </ConfirmCard>
    </Modal>
  );
  return { ask, busy, modal };
}

function TypeIn({ label, start = '', width = 84, onSave, onCancel }) {
  const [text, setText] = useState(start);
  return (
    <form style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }} onSubmit={e => { e.preventDefault(); onSave(text); }}>
      <input className="mc-in" style={{ width }} aria-label={label} autoFocus value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onCancel(); }} data-goal-input />
      <button type="submit" className="ov-link">Save</button>
    </form>
  );
}

// The target half of a channel's cell in the Week window: a button the owner types over.
export function TargetEdit({ businessId, channel, measure, week, cell, compact, onDone }) {
  const [typing, setTyping] = useState(false);
  const run = useConfirmed(onDone);
  const save = text => {
    const value = parse(text);
    if (Number.isNaN(value)) { toast('A target is a number of 0 or more.', { tone: 'bad' }); return; }
    setTyping(false);
    run.ask(() => goalsApi.planChannelTarget(businessId, { channel_key: channel.channel_key, measure: measure.key, week, value }), c => goalsApi.actChannelTarget(businessId, c), id => goalsApi.undoChannelTarget(businessId, id));
  };
  const name = `${channel.label}, ${measure.label} target`;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }} data-target-edit={measure.key}>
      {typing ? <TypeIn label={name} start={cell.target == null ? '' : String(cell.target)} onSave={save} onCancel={() => setTyping(false)} />
        : <button type="button" className="ov-link" style={{ font: 'inherit', fontSize: 12 }} disabled={run.busy} onClick={() => setTyping(true)} aria-label={`Type the ${name}: ${cell.target == null ? 'not set' : n(cell.target)}`}>{cell.target == null ? 'set target' : 'edit'}</button>}
      {cell.source === 'typed' && <><K2Pill color={KIT2.text} data-target-typed>typed</K2Pill>{cell.formula != null && <DialInfo label={`About the ${name}`} lines={[name, `typed · formula would be ${n(cell.formula)}`]} compact={compact} />}</>}
      {run.modal}
    </span>
  );
}

// The open channel's own line: its plan fields, each typed in place, and "+ sub-channel".
export function HeadFields({ businessId, row, members = [], compact, onDone }) {
  const [field, setField] = useState(null);
  const run = useConfirmed(onDone);
  const h = row.head, owner = members.find(m => m.user_id === h.owner_user_id);
  const edit = patch => { setField(null); run.ask(() => goalsApi.planChannel(businessId, { op: 'edit', key: row.channel_key, ...patch }), c => goalsApi.actChannel(businessId, c), id => goalsApi.undoChannel(businessId, id)); };
  const number = (key, text, whole = false) => { const v = text.trim() === '' ? null : parse(text); if (Number.isNaN(v) || (whole && v != null && !Number.isInteger(v))) { toast(whole ? 'A whole number, or empty.' : 'A number, or empty.', { tone: 'bad' }); return; } edit({ [key]: v }); };
  const FIELDS = [
    ['lives_target', 'Lives target', h.lives_target == null ? 'not set' : n(h.lives_target), () => <TypeIn label={`${row.label} lives target`} start={h.lives_target == null ? '' : String(h.lives_target)} onSave={t => number('lives_target', t)} onCancel={() => setField(null)} />],
    ['share', 'Share', h.share == null ? 'not set' : `${n(h.share * 100)} %`, () => <TypeIn label={`${row.label} share, as a percentage`} start={h.share == null ? '' : String(Math.round(h.share * 1e4) / 100)} onSave={t => edit({ share: t.trim() === '' ? null : t.trim() })} onCancel={() => setField(null)} />],
    ['owner_user_id', 'Owner', owner ? owner.name : 'none', () => (
      <select className="mc-in" style={{ width: 150 }} aria-label={`${row.label} owner`} autoFocus defaultValue={h.owner_user_id || ''} onChange={e => edit({ owner_user_id: e.target.value || null })} onBlur={() => setField(null)}>
        <option value="">No owner</option>{members.map(m => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
      </select>)],
    ['eoy_goal_count', 'End-of-year goal', h.eoy_goal_count == null ? 'not set' : `${n(h.eoy_goal_count)}${h.eoy_goal_label ? ` ${h.eoy_goal_label}` : ''}`, () => <TypeIn label={`${row.label} end-of-year goal`} start={h.eoy_goal_count == null ? '' : String(h.eoy_goal_count)} onSave={t => number('eoy_goal_count', t, true)} onCancel={() => setField(null)} />],
    ['status', 'Status', STATUS_WORD[h.status] || h.status, () => (
      <select className="mc-in" style={{ width: 120 }} aria-label={`${row.label} status`} autoFocus defaultValue={h.status} onChange={e => edit({ status: e.target.value })} onBlur={() => setField(null)}>
        {Object.entries(STATUS_WORD).map(([id, w]) => <option key={id} value={id}>{w}</option>)}
      </select>)],
  ];
  const addSub = name => {
    if (!name.trim()) { setField(null); return; }
    setField(null);
    run.ask(() => goalsApi.planChannel(businessId, { op: 'create', name: name.trim(), kind: row.kind, parent_key: row.channel_key }), c => goalsApi.actChannel(businessId, c), id => goalsApi.undoChannel(businessId, id));
  };
  return (
    <div role="row" className="cg-drawrow"><div role="cell" className="cg-fields" data-head-fields={row.channel_key}>
      {FIELDS.map(([key, word, value, editor]) => (
        <span key={key} data-field={key} style={h.status === 'proposed' && key === 'status' ? { color: KIT2.gap } : undefined}>
          {word}: {field === key ? editor() : <button type="button" className="ov-link" style={{ font: 'inherit' }} disabled={run.busy} onClick={() => setField(key)} aria-label={`${row.label}, ${word}: ${value}. Edit`}>{value}</button>}
        </span>
      ))}
      {!row.parent_key && (field === 'sub'
        ? <TypeIn label={`A sub-channel of ${row.label}: its name`} width={170} onSave={addSub} onCancel={() => setField(null)} />
        : <button type="button" className="ov-link" style={{ font: 'inherit' }} disabled={run.busy} onClick={() => setField('sub')} data-add-sub>+ sub-channel</button>)}
      {run.modal}
    </div></div>
  );
}
