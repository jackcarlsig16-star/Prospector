import { useState, useEffect, useCallback } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { K2Button, K2Tag } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { say, toast } from '../../../../ui/overlay/Toast';
import { goalsApi } from '../goalsApi';

// goals-loop-v1 M4 - "Channels for <company>": the one window that tags a company to more than one channel, moves its
// primary and (for a signed company) says which channel the signing counts under. target = { type, id, name }.
// A Member adds a channel; the primary, a removal and the signing are the workspace owner's - the server decides, this
// window only disables what it will refuse. plan -> the confirm card -> act -> Undo.
const UNDO_MS = 8000, NOTE_MAX = 140;
const rowStyle = { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: '0 14px', alignItems: 'center', minHeight: 44, borderTop: `1px solid ${KIT2.hairline}`, fontSize: 14, color: KIT2.text };
const small = { font: "400 12.5px 'Geist Mono', ui-monospace, monospace", color: KIT2.muted };

export default function CompanyChannelsModal({ businessId, target, compact = false, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [own, setOwn] = useState([]);
  const [primary, setPrimary] = useState(null);
  const [note, setNote] = useState('');
  const [signing, setSigning] = useState('');
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => goalsApi.companyChannels(businessId, target.type, target.id).then(d => { setData(d); setOwn(d.own); setPrimary(d.primary); setNote(d.note || ''); setSigning(d.signing?.key || ''); setError(''); }).catch(e => setError(e.message)), [businessId, target.type, target.id]);
  useEffect(() => { load(); }, [load]);

  const toggle = key => {
    const next = own.includes(key) ? own.filter(k => k !== key) : [...own, key];
    setOwn(next);
    if (!next.includes(primary)) setPrimary(next[0] || null);
    if (signing && !next.includes(signing)) setSigning('');
  };
  const body = () => ({ primary, others: own.filter(k => k !== primary), note: note.trim() || null, ...(data.signing && signing !== (data.signing.key || '') ? { signed_channel_key: signing || null } : {}) });
  const ask = async () => {
    setBusy(true); setError('');
    try { const plan = await goalsApi.planCompanyChannels(businessId, target.type, target.id, body()); if (plan.unchanged) toast(plan.title); else setCard(plan); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true); setError('');
    try {
      const r = await goalsApi.actCompanyChannels(businessId, target.type, target.id, card.confirm);
      setCard(null);
      onSaved?.();
      say({ text: r.done || 'Nothing changed.', ms: UNDO_MS, undo: r.event?.id ? async () => { await goalsApi.undoCompanyChannels(businessId, r.event.id); onSaved?.(); toast('Undone. The channels are as they were.'); } : null });
      onClose();
    } catch (e) { setCard(null); setError(e.message); await load(); } finally { setBusy(false); }
  };

  const title = `Channels for ${target.name}`;
  if (card) return (
    <Modal label={title} bare compact={compact} onClose={() => setCard(null)}>
      <ConfirmCard title={card.title} confirm="Save" busy={busy} onConfirm={apply} onCancel={() => setCard(null)} data-channels-confirm>
        <ul>{card.lines.map(l => <li key={l}><span>{l}</span></li>)}</ul>
      </ConfirmCard>
    </Modal>
  );
  return (
    <Modal label={title} compact={compact} onClose={onClose}>
      <div data-company-channels={target.id} style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, width: compact ? 'auto' : 460 }}>
        {error && <p role="alert" style={{ color: KIT2.bad, fontSize: 13, margin: 0 }}>{error}</p>}
        {!data && !error && <p style={small}>Reading the channels…</p>}
        {data && !data.channels.length && <p style={small}>No channel yet. The owner adds them on Settings › Plan › Channels.</p>}
        {data && data.channels.length > 0 && (
          <>
            <p style={{ ...small, margin: 0 }}>Tick every channel the company belongs to; it counts in each. Signed and lives count once, under the primary.</p>
            <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
              <legend className="k2-sr">Channels and the primary</legend>
              {data.channels.map(c => {
                const on = own.includes(c.key), wasOn = data.own.includes(c.key);
                return (
                  <div key={c.key} style={rowStyle} data-channel={c.key}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, minWidth: 0 }}>
                      <input type="checkbox" checked={on} disabled={!data.can_add || (wasOn && !data.can_recategorise)} onChange={() => toggle(c.key)} />
                      <span style={{ overflowWrap: 'anywhere' }}>{c.name}{c.parent && <span style={small}> · under {c.parent}</span>}</span>
                      {data.derived === c.key && <K2Tag>from its vertical</K2Tag>}
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, ...small, minHeight: 44 }}>
                      <input type="radio" name="primary-channel" checked={primary === c.key} disabled={!on || !data.can_recategorise} onChange={() => setPrimary(c.key)} aria-label={`${c.name} is the primary channel`} />primary
                    </label>
                  </div>
                );
              })}
            </fieldset>
            {data.signing?.signed && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: KIT2.body }}>The signing counts under
                <select className="mc-in" style={{ width: '100%', minHeight: 44 }} value={signing} disabled={!data.can_recategorise} onChange={e => setSigning(e.target.value)} data-signing>
                  <option value="">The primary channel</option>
                  {data.channels.filter(c => own.includes(c.key)).map(c => <option key={c.key} value={c.key}>{c.name}</option>)}
                </select>
              </label>
            )}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: KIT2.body }}>Note
              <input className="mc-in" style={{ width: '100%', minHeight: 44 }} value={note} maxLength={NOTE_MAX} disabled={!data.can_add} onChange={e => setNote(e.target.value)} placeholder="Why, in a line" />
            </label>
            {!data.can_recategorise && data.can_add && <p style={{ ...small, margin: 0 }}>You can add a channel. The workspace owner changes the primary or takes one off.</p>}
          </>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {data?.can_add && data.channels.length > 0 && <K2Button shape="round" disabled={busy} onClick={ask} data-channels-save>Save</K2Button>}
          <K2Button disabled={busy} onClick={onClose}>Close</K2Button>
        </div>
      </div>
    </Modal>
  );
}

// The company's channels on a head line (the company window, the client card): one pill a channel, the primary named,
// and the button that opens the window above. signing: the client card's line - the channel the signing counts under.
export function ChannelPills({ businessId, target, canEdit = false, compact = false, signing = false, onSaved }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => goalsApi.companyChannels(businessId, target.type, target.id).then(setData).catch(() => setData(null)), [businessId, target.type, target.id]);
  useEffect(() => { load(); }, [load]);
  if (!data || !data.channels.length) return null;
  const under = signing ? data.pills.find(p => p.key === data.signing?.counts_under) || data.pills.find(p => p.primary) : null;
  if (signing && !data.signing?.signed) return null;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }} data-channel-pills={target.id}>
      {signing ? <span style={small}>Signing counts under {under ? under.name : 'no channel'}</span>
        : data.pills.length ? data.pills.map(p => <K2Tag key={p.key} title={p.primary && data.pills.length > 1 ? 'Primary channel' : undefined}>{p.name}{p.primary && data.pills.length > 1 ? ' ★' : ''}</K2Tag>) : <span style={small}>no channel</span>}
      {canEdit && <button type="button" className="ov-link" style={{ fontSize: 12.5 }} onClick={() => setOpen(true)} aria-label={`Channels for ${target.name}`} data-channels-open>{signing ? 'Change ▸' : 'Channels ▸'}</button>}
      {open && <CompanyChannelsModal businessId={businessId} target={target} compact={compact} onClose={() => setOpen(false)} onSaved={() => { load(); onSaved?.(); }} />}
    </span>
  );
}
