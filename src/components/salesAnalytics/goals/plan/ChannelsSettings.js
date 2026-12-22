import { useState, useEffect, useCallback } from 'react';
import { SA, saMono } from '../../theme';
import { goalsApi } from '../goalsApi';
import { cardStyle, h3Style, numStyle, rowStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { say } from '../../../../ui/overlay/Toast';
import { readShare, bandWord } from '../../../../utils/categoryScorecard';

// category-scorecard-v1 Stage 4b - Settings › Plan › Channels: the categories Home › Goals counts by. A channel is
// where lives come from in the plan; the owner types every row (nothing is seeded) and the category targets file
// names a channel by its name. An employer channel carries a headcount band; one of them is the default band, where a
// direct company with no headcount (or one no band holds) counts. Lives via channel is a model: amber.
// Every write is plan -> the confirm card -> act on the server, then a done line with Undo. The owner writes.
const UNDO_MS = 8000;
const monoStyle = { ...saMono, fontSize: 12, color: SA.muted, ...numStyle };
const fieldStyle = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: SA.muted, minWidth: 0 };
const n = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
const text = v => (v == null ? '' : String(v));
const amount = t => (String(t).trim() === '' ? null : Number(String(t).replace(/,/g, '')));
const draftOf = c => ({ name: c?.name || '', kind: c?.kind || 'employer', headcount_min: text(c?.headcount_min), headcount_max: text(c?.headcount_max), default_band: !!c?.default_band, lives_via_channel: text(c?.lives_via_channel), lives_basis: c?.lives_basis || '',
  lives_target: text(c?.lives_target), share: c?.share == null ? '' : text(Math.round(c.share * 1e4) / 100), deal_size: text(c?.deal_size), meetings_per_week: text(c?.meetings_per_week), owner_user_id: c?.owner_user_id || '', counts_as: c?.counts_as || '',
  eoy_goal_count: text(c?.eoy_goal_count), eoy_goal_label: c?.eoy_goal_label || '', status: c?.status || 'planned', parent_key: c?.parent_key || '' });
const bodyOf = d => ({ name: d.name.trim(), ...(d.kind === 'employer' ? { headcount_min: amount(d.headcount_min), headcount_max: amount(d.headcount_max), default_band: d.default_band } : {}), lives_via_channel: amount(d.lives_via_channel), lives_basis: d.lives_basis.trim() || null,
  lives_target: amount(d.lives_target), share: readShare(d.share), deal_size: amount(d.deal_size), meetings_per_week: amount(d.meetings_per_week), owner_user_id: d.owner_user_id || null, counts_as: d.counts_as || null,
  eoy_goal_count: amount(d.eoy_goal_count), eoy_goal_label: d.eoy_goal_label.trim() || null, status: d.status, parent_key: d.parent_key || null });
// The arithmetic beside the typed end-of-year goal, so a goal that disagrees with it shows (rulings Dec 21 22:00, 1).
export const dealsNeeded = (lives, size) => (lives > 0 && size > 0 ? `lives ÷ deal size = ${n(Math.round((lives / size) * 10) / 10)} deals` : 'deals needed: type the lives target and the deal size');
export const shareReads = t => { const v = readShare(t); return v == null ? 'type 25 or 0.25' : Number.isNaN(v) ? 'not a share: type 25 or 0.25' : `reads as ${n(v * 100)} %`; };

function ChannelModal({ businessId, channel, data, onClose, onDone }) {
  const [first] = useState(() => draftOf(channel));
  const [d, setD] = useState(first);
  const [step, setStep] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = patch => setD(x => ({ ...x, ...patch }));
  const body = bodyOf(d), dirty = JSON.stringify(body) !== JSON.stringify(bodyOf(first)) || (!channel && d.kind !== first.kind);
  const wrong = Object.values(body).some(v => typeof v === 'number' && Number.isNaN(v));
  const ask = async b => { setBusy(true); setError(''); try { setStep({ plan: await goalsApi.planChannel(businessId, b) }); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  // An edit sends only what moved, so a row keeps every figure the form did not touch.
  const save = () => { const was = bodyOf(first); ask(channel ? { op: 'edit', key: channel.key, ...Object.fromEntries(Object.entries(body).filter(([k, v]) => v !== was[k])) } : { op: 'create', kind: d.kind, ...body }); };
  const confirm = async () => { setBusy(true); setError(''); try { onDone(await goalsApi.actChannel(businessId, step.plan.confirm)); } catch (e) { setError(e.message); setStep(null); } finally { setBusy(false); } };
  const field = (label, key, props = {}, hint = null) => (
    <label style={fieldStyle} data-field={key}>{label}
      <input className="ui-input" value={d[key]} onChange={e => set({ [key]: e.target.value })} style={numStyle} {...props} />
      {hint && <span style={monoStyle}>{hint}</span>}
    </label>
  );
  const number = { inputMode: 'decimal' }, employer = d.kind === 'employer';
  const parents = data.channels.filter(c => c.kind === d.kind && !c.parent_key && c.key !== channel?.key);
  return (
    <Modal label={channel ? 'Edit channel' : 'Add a channel'} sub={channel ? `key ${channel.key} · never changes` : 'the key is made from the name, once'} width={560} dirty={dirty && !step} onSave={save} saving={busy} onClose={onClose} data-channel-modal={channel?.key || 'new'}
      footer={step ? null : <>
        {channel && <Button size="sm" variant="secondary" disabled={busy} onClick={() => ask({ op: 'archive', key: channel.key })}>Archive</Button>}
        <span style={{ flex: 1 }} />
        <Button size="sm" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button size="sm" variant="primary" disabled={busy || wrong || !d.name.trim() || (channel && !dirty)} onClick={save}>{busy ? 'Checking…' : 'Save'}</Button>
      </>}>
      {step ? (
        <ConfirmCard title={step.plan.text} busy={busy} confirm={step.plan.op === 'archive' ? 'Archive' : step.plan.op === 'create' ? 'Add' : 'Save'} canConfirm={!step.plan.unchanged} onConfirm={confirm} onCancel={() => setStep(null)} data-channel-confirm={step.plan.op}>
          <ul>{(step.plan.unchanged ? ['Nothing changed.'] : step.plan.lines).map(l => <li key={l}><span>{l}</span></li>)}</ul>
        </ConfirmCard>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
          <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 150px', gap: 14 }}>
            {field('Name · the targets file uses it', 'name', { maxLength: 80, 'data-guard-focus': true, style: undefined })}
            <label style={fieldStyle} data-field="kind">Kind{channel ? ' · set once' : ''}
              <select className="ui-input" value={d.kind} disabled={!!channel} onChange={e => set({ kind: e.target.value, ...(e.target.value === 'partner' ? { headcount_min: '', headcount_max: '', default_band: false } : {}) })}>{data.kinds.map(k => <option key={k.id} value={k.id}>{k.word}</option>)}</select>
            </label>
          </div>
          {employer && field('Headcount from', 'headcount_min', { inputMode: 'numeric', placeholder: 'any' })}
          {employer && field('Headcount under', 'headcount_max', { inputMode: 'numeric', placeholder: 'no limit' }, bandWord({ headcount_min: amount(d.headcount_min), headcount_max: amount(d.headcount_max) }) || 'no band')}
          {employer && (
            <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center', gap: 8, color: SA.text }} data-field="default_band">
              <input type="checkbox" checked={d.default_band} onChange={e => set({ default_band: e.target.checked })} />Default band · no headcount counts here
            </label>
          )}
          {field('Lives via channel · a model', 'lives_via_channel', { ...number, style: { ...numStyle, color: SA.warn }, placeholder: employer ? 'headcount' : '—' })}
          <div style={{ gridColumn: '1 / -1' }}>{field('Basis of the lives figure', 'lives_basis', { maxLength: 140, style: undefined, placeholder: 'where the figure comes from' })}</div>
          {field('Lives target · the year', 'lives_target', number)}
          {field('Share of the year’s lives', 'share', number, shareReads(d.share))}
          {field('Deal size · lives a deal', 'deal_size', number)}
          {field('First meetings a week', 'meetings_per_week', number)}
          <label style={fieldStyle} data-field="owner">Owner
            <select className="ui-input" value={d.owner_user_id} onChange={e => set({ owner_user_id: e.target.value })}><option value="">No owner</option>{data.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          </label>
          <label style={fieldStyle} data-field="counts_as">Counts as
            <select className="ui-input" value={d.counts_as} onChange={e => set({ counts_as: e.target.value })}><option value="">Not set</option>{data.counts_as.map(c => <option key={c.id} value={c.id}>{c.word}</option>)}</select>
          </label>
          {field('End-of-year goal', 'eoy_goal_count', { inputMode: 'numeric' }, dealsNeeded(amount(d.lives_target), amount(d.deal_size)))}
          {field('… of what', 'eoy_goal_label', { maxLength: 60, style: undefined, placeholder: 'employers live' })}
          <label style={fieldStyle} data-field="status">Status
            <select className="ui-input" value={d.status} onChange={e => set({ status: e.target.value })}>{data.statuses.map(s => <option key={s.id} value={s.id}>{s.word}</option>)}</select>
          </label>
          <label style={fieldStyle} data-field="parent_key">Under
            <select className="ui-input" value={d.parent_key} onChange={e => set({ parent_key: e.target.value })}><option value="">No parent · top level</option>{parents.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}</select>
          </label>
          {error && <div style={{ gridColumn: '1 / -1' }}><ErrorNote message={error} /></div>}
        </div>
      )}
    </Modal>
  );
}

export default function ChannelsSettings({ businessId, isOwner }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const load = useCallback(() => goalsApi.channels(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <span style={{ fontSize: 13, color: SA.muted }}>Loading…</span>;

  const can = isOwner && data.can_edit, rows = data.channels;
  const done = async r => {
    setModal(null); setCard(null);
    await load();
    if (r?.unchanged) return;
    say({ text: r.done, ms: UNDO_MS, undo: r.event?.id ? async () => { try { await goalsApi.undoChannel(businessId, r.event.id); } catch (e) { setError(e.message); } await load(); } : null });
  };
  const ask = async body => { setBusy(true); setError(''); try { setCard({ plan: await goalsApi.planChannel(businessId, body) }); } catch (e) { setError(e.message); load(); } finally { setBusy(false); } };
  const confirm = async () => { setBusy(true); try { await done(await goalsApi.actChannel(businessId, card.plan.confirm)); } catch (e) { setCard(null); setError(e.message); load(); } finally { setBusy(false); } };
  const arrow = { all: 'unset', cursor: 'pointer', color: SA.link || SA.text, padding: '4px 6px', fontSize: 14 };

  return (
    <section data-channels-settings aria-labelledby="h-channels" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', maxWidth: 960 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 12, flexWrap: 'wrap' }}>
        <h2 id="h-channels" style={{ ...h3Style, flex: 1 }}>Channels · the categories Goals counts by</h2>
        {can && <Button size="sm" variant="secondary" onClick={() => setModal({ channel: null })} data-add-channel>＋ Channel</Button>}
      </div>
      {error && <ErrorNote message={error} />}
      {!rows.length && <div data-channels-empty style={{ ...rowStyle, fontSize: 13, color: SA.muted, lineHeight: 1.5 }}>No channel yet: every company reports under Uncategorised on Home › Goals. Add the channels your plan names, then point each vertical at one on Settings › Verticals.</div>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} data-channels-list>
        {rows.map((c, i) => (
          <li key={c.key} data-channel={c.key} style={{ ...rowStyle, flexWrap: 'wrap', gap: '4px 12px' }}>
            <div style={{ flex: '1 1 240px', minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 500, color: SA.text, overflowWrap: 'anywhere', paddingLeft: c.parent ? 16 : 0 }}>{c.parent ? '↳ ' : ''}{c.name}{c.status === 'proposed' && <span data-channel-status style={{ ...monoStyle, marginLeft: 8, padding: '1px 6px', border: `1px solid ${SA.border}`, borderRadius: 999, color: SA.warn }}>proposed</span>}</div>
              <div style={monoStyle} data-channel-facts>
                {data.kinds.find(k => k.id === c.kind)?.word}{c.band ? ` · ${c.band}` : ''}{c.default_band ? ' · default band' : ''} · {c.verticals.length ? `${c.verticals.length} ${c.verticals.length === 1 ? 'vertical' : 'verticals'}` : 'no verticals mapped'}{c.owner ? ` · ${c.owner.name}` : ''}{c.parent ? ` · under ${c.parent}` : ''}
              </div>
            </div>
            <div style={{ flex: '0 1 250px', minWidth: 0, ...monoStyle }} data-channel-plan>
              {c.lives_via_channel != null && <span style={{ color: SA.warn }} title={c.lives_basis || undefined}>{n(c.lives_via_channel)} lives via channel</span>}
              {c.lives_via_channel != null && (c.lives_target != null || c.share != null) && ' · '}
              {[c.lives_target != null ? `target ${n(c.lives_target)}` : null, c.share != null ? `${n(c.share * 100)} %` : null].filter(Boolean).join(' · ')}
              {(c.eoy_goal_count != null || c.eoy_goal_label) && <div data-channel-eoy>EOY {[c.eoy_goal_count != null ? n(c.eoy_goal_count) : null, c.eoy_goal_label].filter(Boolean).join(' ')}{c.deals_needed != null ? ` · ${n(c.deals_needed)} deals by the arithmetic` : ''}</div>}
            </div>
            {can && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 2, flex: 'none' }}>
                <button type="button" style={arrow} aria-label={`Move ${c.name} up`} disabled={i === 0 || busy} onClick={() => ask({ op: 'reorder', key: c.key, to: i - 1 })}>↑</button>
                <button type="button" style={arrow} aria-label={`Move ${c.name} down`} disabled={i === rows.length - 1 || busy} onClick={() => ask({ op: 'reorder', key: c.key, to: i + 1 })}>↓</button>
                <Button size="sm" variant="secondary" aria-label={`Edit ${c.name}`} onClick={() => setModal({ channel: c })}>Edit</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {data.archived.length > 0 && (
        <div style={{ ...rowStyle, flexDirection: 'column', alignItems: 'stretch', gap: 6 }} data-channels-archived>
          <button type="button" style={{ ...arrow, padding: 0, fontSize: 13, color: SA.muted }} aria-expanded={showArchived} onClick={() => setShowArchived(s => !s)}>Archived: {data.archived.length} {showArchived ? '▾' : '▸'}</button>
          {showArchived && data.archived.map(c => (
            <div key={c.key} data-archived-channel={c.key} style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, color: SA.muted }}>
              <span style={{ flex: 1, minWidth: 0 }}>{c.name}</span>
              {can && <Button size="sm" variant="secondary" disabled={busy} aria-label={`Bring ${c.name} back`} onClick={() => ask({ op: 'restore', key: c.key })}>Bring back</Button>}
            </div>
          ))}
        </div>
      )}
      {modal && <ChannelModal businessId={businessId} channel={modal.channel} data={data} onClose={() => setModal(null)} onDone={done} />}
      {card && (
        <Modal bare label="Confirm the change" width={420} onClose={() => setCard(null)}>
          <ConfirmCard title={card.plan.text} busy={busy} confirm={card.plan.op === 'restore' ? 'Bring back' : 'Move'} canConfirm={!card.plan.unchanged} onConfirm={confirm} onCancel={() => setCard(null)} data-channel-confirm={card.plan.op}>
            <ul>{card.plan.lines.map(l => <li key={l}><span>{l}</span></li>)}</ul>
          </ConfirmCard>
        </Modal>
      )}
    </section>
  );
}
