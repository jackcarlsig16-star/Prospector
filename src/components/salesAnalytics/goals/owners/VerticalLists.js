import { useState, useEffect, useCallback } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { K2Button, K2Tag, FadedLine } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { toast } from '../../../../ui/overlay/Toast';
import { goalsApi } from '../goalsApi';
import { Section, num } from './ownersUi';

// category-scorecard-v1 Stage 3 + 4b - Settings › Verticals, "Channel, Apollo lists and lives": the channel each
// vertical's companies count under on Home › Goals (the rows of Settings › Plan › Channels; the employer channels are
// offered once, as Direct employers - headcount picks the band), which Apollo account lists each
// vertical reads its companies from (the owner's choice from the lists last read - nothing is seeded; a list whose
// name carries the row's code is offered first and still has to be picked), the lives a signed partner of the vertical
// stands for with its basis (a model: amber; empty = the channel's own figure), the last read's ledger line and "Read Apollo lists now". A row saves
// through the vertical writer: plan -> the confirm card -> act, with Undo on the toast (onDone, the page's own).
const COLS = 'minmax(120px,1fr) 150px minmax(180px,2fr) 100px minmax(120px,1.2fr) 60px';
const BASIS_MAX = 140;
const tokensOf = name => String(name || '').toUpperCase().split(/[^A-Z]+/).filter(Boolean);
export const suggestedFor = (v, labels) => (v.short_code ? labels.filter(l => tokensOf(l.name).includes(v.short_code)) : []);
const draftOf = (v, channel) => ({ channel: channel || '', ids: v.apollo_label_ids, lives: v.lives_via_channel == null ? '' : String(v.lives_via_channel), basis: v.lives_basis || '' });
const bodyOf = d => ({ channel_key: d.channel || null, apollo_label_ids: d.ids, lives_via_channel: d.lives.trim() === '' ? null : Number(d.lives), lives_basis: d.basis.trim() || null });

function ListRow({ v, labels, channels, channel, can, compact, onSave }) {
  const [d, setD] = useState(() => draftOf(v, channel));
  useEffect(() => { setD(draftOf(v, channel)); }, [v, channel]);
  const nameOf = id => labels.find(l => l.id === id)?.name || v.apollo_label_names[v.apollo_label_ids.indexOf(id)] || 'a list no longer in Apollo';
  const dirty = JSON.stringify(bodyOf(d)) !== JSON.stringify(bodyOf(draftOf(v, channel)));
  // The channel rides the save only when it moved: a row whose channel was archived can still save its lists.
  const sent = () => { const { channel_key, ...rest } = bodyOf(d); return d.channel === (channel || '') ? rest : { channel_key, ...rest }; };
  const livesWrong = d.lives.trim() !== '' && !(Number(d.lives) >= 0);
  const free = labels.filter(l => !d.ids.includes(l.id)), suggested = suggestedFor(v, free);
  const add = id => { if (id) setD(x => ({ ...x, ids: [...x.ids, id] })); };
  const lists = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', minWidth: 0 }} data-row-lists>
      {d.ids.map(id => <span key={id} className="ov-token" data-list={id}><span className="ov-clip">{nameOf(id)}</span>{can && <button type="button" aria-label={`Remove ${nameOf(id)} from ${v.label}`} onClick={() => setD(x => ({ ...x, ids: x.ids.filter(i => i !== id) }))}><span aria-hidden="true">✕</span></button>}</span>)}
      {!d.ids.length && !can && <span className="ov-mono">no list</span>}
      {can && suggested.map(l => <button key={l.id} type="button" className="ov-token" style={{ borderStyle: 'dashed', cursor: 'pointer', background: 'none', font: 'inherit', fontSize: 12.5 }} data-suggested={l.id} aria-label={`Add ${l.name} to ${v.label}: its name carries the code ${v.short_code}`} onClick={() => add(l.id)}>＋ {l.name}</button>)}
      {can && (labels.length
        ? <select className="ov-in" aria-label={`Add an Apollo list to ${v.label}`} value="" onChange={e => add(e.target.value)} style={{ width: 132, minHeight: 28, padding: '2px 8px', fontSize: 12.5 }}>
            <option value="">{d.ids.length ? 'Add a list' : 'No list · add'}</option>
            {free.map(l => <option key={l.id} value={l.id}>{l.name}{l.count != null ? ` · ${num(l.count)}` : ''}{l.mapped ? ' · read by a vertical' : ''}</option>)}
          </select>
        : !d.ids.length && <span className="ov-mono">read the lists first</span>)}
    </div>
  );
  const channelWord = channels.find(c => c.value === d.channel)?.label || 'No channel';
  const pickChannel = can
    ? (channels.length
      ? <select className="ov-in" aria-label={`Channel of ${v.label}`} value={d.channel} onChange={e => setD(x => ({ ...x, channel: e.target.value }))} data-row-channel style={{ minHeight: 32, padding: '4px 8px', fontSize: 13, width: '100%' }}>
          <option value="">No channel</option>
          {channels.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      : <span className="ov-mono" data-row-channel="none">add channels first</span>)
    : <span className={d.channel ? undefined : 'ov-mono'} data-row-channel style={{ fontSize: 13 }}>{channelWord}</span>;
  const lives = can
    ? <input className="ov-in" type="number" min="0" step="any" inputMode="decimal" aria-label={`Lives via channel, ${v.label} (a model)`} aria-invalid={livesWrong} value={d.lives} placeholder="channel’s" onChange={e => setD(x => ({ ...x, lives: e.target.value }))} style={{ color: KIT2.gap, minHeight: 32, padding: '4px 8px', fontVariantNumeric: 'tabular-nums' }} />
    : <span style={{ color: v.lives_via_channel == null ? KIT2.muted : KIT2.gap, fontVariantNumeric: 'tabular-nums' }}>{v.lives_via_channel == null ? '—' : num(v.lives_via_channel)}</span>;
  const basis = can
    ? <input className="ov-in" type="text" maxLength={BASIS_MAX} aria-label={`Basis of the lives figure, ${v.label}`} value={d.basis} placeholder="where the figure comes from" onChange={e => setD(x => ({ ...x, basis: e.target.value }))} style={{ minHeight: 32, padding: '4px 8px', fontSize: 13 }} />
    : <span className="ov-mono" style={{ overflowWrap: 'anywhere' }}>{v.lives_basis || '—'}</span>;
  const save = can && dirty && <button type="button" className="ov-link" disabled={livesWrong} aria-label={`Save ${v.label}'s channel, lists and lives`} onClick={() => onSave(v, sent())} data-save-lists>Save ▸</button>;
  const head = <><b className="ov-clip" style={{ fontWeight: 600 }} title={v.label}>{v.label}</b>{v.short_code && <> <K2Tag>{v.short_code}</K2Tag></>}</>;
  if (compact) return (
    <li data-list-row={v.key} style={{ borderTop: `1px solid ${KIT2.hairline}`, padding: '10px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}><span style={{ flex: 1, minWidth: 0 }}>{head}</span>{save}</div>
      {pickChannel}
      {lists}
      <div style={{ display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: 8, alignItems: 'center' }}>{lives}{basis}</div>
    </li>
  );
  return (
    <div role="row" className="ov-tr" data-list-row={v.key} style={{ gridTemplateColumns: COLS, padding: '6px 0' }}>
      <span role="cell" style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>{head}</span>
      <span role="cell">{pickChannel}</span>
      <span role="cell">{lists}</span>
      <span role="cell">{lives}</span>
      <span role="cell">{basis}</span>
      <span role="cell" style={{ textAlign: 'right' }}>{save}</span>
    </div>
  );
}

export default function VerticalLists({ businessId, can, compact = false, stamp, channels = [], channelBy = {}, onDone }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => goalsApi.categoryLists(businessId).then(d => { setState(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load, stamp]);
  if (!state) return error ? <p role="alert" style={{ color: KIT2.bad, fontSize: 13 }}>Apollo lists: {error}</p> : null;

  const rows = state.verticals.filter(v => !v.archived), labels = state.labels;
  const read = async () => { setBusy(true); setError(''); try { const r = await goalsApi.readCategoryLists(businessId); toast(`${r.line}.`); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const ask = async (v, body) => { setBusy(true); setError(''); try { setCard({ plan: await goalsApi.planVertical(businessId, { op: 'edit', key: v.key, ...body }) }); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const confirm = async () => { setBusy(true); try { const r = await goalsApi.actVertical(businessId, card.plan.confirm); setCard(null); await onDone(r); } catch (e) { setCard(null); setError(e.message); } finally { setBusy(false); } };
  const mapped = labels.filter(l => l.mapped).length;

  return (
    <div data-vertical-lists style={{ marginTop: 10 }}>
      <Section id="h-vertical-lists" title="Channel, Apollo lists and lives" scope={<span data-lists-ledger>{state.last_read?.line || 'The Apollo lists have not been read yet.'}</span>}>
        {can && <K2Button disabled={busy} onClick={read} data-read-lists>{busy ? 'Reading…' : 'Read Apollo lists now'}</K2Button>}
      </Section>
      <FadedLine />
      {error && <p role="alert" style={{ color: KIT2.bad, fontSize: 13, margin: '8px 0 0' }}>{error}</p>}
      {compact ? <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{rows.map(v => <ListRow key={v.key} v={v} labels={labels} channels={channels} channel={channelBy[v.key]} can={can} compact onSave={ask} />)}</ul> : (
        <div role="table" aria-labelledby="h-vertical-lists">
          <div role="row" className="ov-tr ov-th" style={{ gridTemplateColumns: COLS }}>
            {['Vertical', 'Channel', 'Reads the Apollo lists', 'Lives via channel', 'Basis'].map(h => <span key={h} role="columnheader" style={h === 'Lives via channel' ? { color: KIT2.gap } : undefined}>{h}</span>)}<span role="columnheader"><span className="k2-sr">Save</span></span>
          </div>
          {rows.map(v => <ListRow key={v.key} v={v} labels={labels} channels={channels} channel={channelBy[v.key]} can={can} onSave={ask} />)}
        </div>
      )}
      <p className="ov-mono" style={{ margin: '8px 0 0', lineHeight: 1.5 }} data-lists-foot>
        {labels.length ? `${num(mapped)} of ${num(labels.length)} Apollo lists are read by a vertical. A list with no vertical row yet reads nothing: add the row above, then pick the list.` : 'No list is on file yet: read the Apollo lists, then pick each vertical’s.'} Lives via channel is a model, shown amber; empty, the channel’s own figure stands.
      </p>
      {card && (
        <Modal bare label="Confirm the change" width={420} compact={compact} onClose={() => setCard(null)}>
          <ConfirmCard title={card.plan.text} busy={busy} confirm="Save" canConfirm={!card.plan.unchanged} onConfirm={confirm} onCancel={() => setCard(null)} data-vertical-confirm="lists">
            <ul>{(card.plan.unchanged ? ['Nothing changed.'] : card.plan.lines).map(l => <li key={l}><span>{l}</span></li>)}</ul>
          </ConfirmCard>
        </Modal>
      )}
    </div>
  );
}
