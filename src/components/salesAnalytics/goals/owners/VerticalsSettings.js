import { useState, useEffect, useCallback, useRef } from 'react';
import { KIT2 } from '../../../../ui/tokens';
import { KitPage, K2Button, K2Seg, K2Tag, FadedLine, Eyebrow } from '../../../../ui/kit2';
import Modal from '../../../../ui/overlay/Modal';
import ConfirmCard from '../../../../ui/overlay/ConfirmCard';
import { say } from '../../../../ui/overlay/Toast';
import { goalsApi } from '../goalsApi';
import { PageHead, MemberDot, num } from './ownersUi';
import VerticalLists from './VerticalLists';

// owners-and-verticals-v1 V1 - Settings › Verticals (board Verticals.dc.html, O1-O8): the list every screen reads.
// A hairline table, no box: handle · Vertical · Code · Kind · Play · Promise · Fit · Lead · Rules · Edit. Play, promise
// and fit are typed and start empty ("— Set ▸", amber: a click here fixes it); "No lead ▸" is muted and goes to Owners,
// where a lead is set. One guarded modal edits a row; Archive is in its footer and nothing is ever deleted. Every write
// is plan -> the confirm card -> act on the server, then a done line with Undo. Everyone reads; the owner writes.
const UNDO_MS = 8000;
const COLS = '18px minmax(140px,1.5fr) 72px 78px minmax(84px,.9fr) 62px 48px minmax(80px,.7fr) minmax(150px,1.5fr) 56px';
const SIDES = ['any', 'employer', 'partner'];
const RULES = [['industries', 'Industries', 'Add an Apollo industry'], ['naics', 'NAICS sectors', 'Add a NAICS code'], ['name', 'Name words', 'Add a word a sequence name carries']];
const SIDE_WORD = { any: 'any kind', employer: 'employers only', partner: 'partners only' };
const tokensOf = rules => Object.fromEntries(RULES.map(([k]) => [k, SIDES.flatMap(side => (rules?.[k]?.[side] || []).map(text => ({ side, text })))]));
const rulesOf = tokens => Object.fromEntries(RULES.map(([k]) => [k, Object.fromEntries(SIDES.map(side => [side, tokens[k].filter(t => t.side === side).map(t => t.text)]).filter(([, list]) => list.length))]));
const draftOf = v => ({ label: v?.label || '', short_code: v?.short_code || '', kind: v?.kind || 'employer', play: v?.play || null, promise: v?.promise ?? null, fit: v?.fit ?? null, tokens: tokensOf(v?.rules) });
const bodyOf = d => ({ label: d.label.trim(), short_code: d.short_code.trim().toUpperCase() || null, kind: d.kind, play: d.play, promise: d.promise, fit: d.fit, rules: rulesOf(d.tokens) });
const rulesLine = c => `${num(c.industries)} ${c.industries === 1 ? 'industry' : 'industries'} · ${num(c.naics)} NAICS · ${num(c.words)} ${c.words === 1 ? 'word' : 'words'}`;

function TokenField({ label, hint, tokens, onChange, kind }) {
  const [text, setText] = useState('');
  const add = () => { const t = text.replace(/\s+/g, ' ').trim(); if (t && !tokens.some(x => x.text.toLowerCase() === t.toLowerCase())) onChange([...tokens, { side: kind, text: t }]); setText(''); };
  return (
    <div className="ov-fld">
      <Eyebrow>{label}</Eyebrow>
      <div className="ov-tokens" data-rule-tokens={label}>
        {tokens.map(t => <span key={`${t.side}:${t.text}`} className="ov-token" title={SIDE_WORD[t.side]}><span className="ov-clip">{t.text}</span><button type="button" aria-label={`Remove ${t.text} (${SIDE_WORD[t.side]})`} onClick={() => onChange(tokens.filter(x => x !== t))}><span aria-hidden="true">✕</span></button></span>)}
        <input aria-label={hint} placeholder={tokens.length ? '＋' : hint} value={text} onChange={e => setText(e.target.value)} onBlur={add} onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} />
      </div>
    </div>
  );
}

// One modal for everything on a row (O4). vertical = null: a new one - the key is made from the label once.
function VerticalModal({ businessId, vertical, focus, data, compact, onClose, onDone }) {
  const [first] = useState(() => draftOf(vertical));
  const [d, setD] = useState(first);
  const [step, setStep] = useState(null); // { plan } - the confirm card, inside this modal (a modal is never stacked)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const body = useRef(null);
  useEffect(() => { if (focus) body.current?.querySelector(`[data-field="${focus}"] button, [data-field="${focus}"] input`)?.focus(); }, [focus]);
  const set = patch => setD(x => ({ ...x, ...patch }));
  // A rule typed under the old kind follows the vertical to its new kind - else it would stop filing anything.
  const setKind = kind => setD(x => ({ ...x, kind, tokens: Object.fromEntries(Object.entries(x.tokens).map(([k, list]) => [k, list.map(t => (t.side === x.kind ? { ...t, side: kind } : t))])) }));
  const dirty = JSON.stringify(bodyOf(d)) !== JSON.stringify(bodyOf(first));
  const ask = async body => { setBusy(true); setError(''); try { setStep({ plan: await goalsApi.planVertical(businessId, body) }); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const save = () => ask(vertical ? { op: 'edit', key: vertical.key, ...bodyOf(d) } : { op: 'create', ...bodyOf(d) });
  const confirm = async () => {
    setBusy(true); setError('');
    try { onDone(await goalsApi.actVertical(businessId, step.plan.confirm)); }
    catch (e) { setError(e.message); setStep(null); } finally { setBusy(false); }
  };
  const seg = (field, max = 5) => <K2Seg label={field === 'promise' ? 'Promise, 1 to 5' : 'Fit, 1 to 5'} items={Array.from({ length: max }, (_, i) => [i + 1, String(i + 1)])} value={d[field]} onChange={v => set({ [field]: d[field] === v ? null : v })} />;
  const title = vertical ? 'Edit vertical' : 'Add a vertical';
  return (
    <Modal label={title} sub={vertical ? `key ${vertical.key} · never changes` : 'the key is made from the label, once'} width={560} compact={compact} dirty={dirty && !step} onSave={save} saving={busy} onClose={onClose} footRule data-vertical-modal={vertical?.key || 'new'}
      footer={step ? null : <>
        {vertical && <K2Button style={{ color: KIT2.bad }} disabled={busy} onClick={() => ask({ op: 'archive', key: vertical.key })}>Archive</K2Button>}
        <span style={{ flex: 1 }} />
        <K2Button onClick={onClose}>Discard</K2Button>
        <K2Button shape="round" disabled={busy || !d.label.trim() || (vertical && !dirty)} onClick={save}>{busy ? 'Checking…' : 'Save'}</K2Button>
      </>}>
      {step ? (
        <ConfirmCard title={step.plan.text} busy={busy} confirm={step.plan.op === 'archive' ? 'Archive' : step.plan.op === 'create' ? 'Add' : 'Save'} canConfirm={!step.plan.unchanged} onConfirm={confirm} onCancel={() => setStep(null)} data-vertical-confirm={step.plan.op}>
          <ul>{(step.plan.unchanged ? ['Nothing changed.'] : step.plan.lines).map(l => <li key={l}><span>{l}</span></li>)}</ul>
        </ConfirmCard>
      ) : (
        <div ref={body} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : '1fr 120px 150px', gap: 14 }}>
            <label className="ov-fld" data-field="label"><Eyebrow>Label</Eyebrow><input className="ov-in" value={d.label} maxLength={60} onChange={e => set({ label: e.target.value })} data-guard-focus /></label>
            <label className="ov-fld" data-field="code"><Eyebrow>Code</Eyebrow><input className="ov-in" value={d.short_code} maxLength={4} placeholder="2-4 letters" onChange={e => set({ short_code: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} style={{ fontFamily: "'Geist Mono', monospace" }} /></label>
            <label className="ov-fld" data-field="kind"><Eyebrow>Kind</Eyebrow><select className="ov-in" value={d.kind} onChange={e => setKind(e.target.value)}>{data.kinds.map(k => <option key={k.id} value={k.id}>{k.word}</option>)}</select></label>
          </div>
          <div className="ov-fld" data-field="play"><Eyebrow>Play</Eyebrow><div style={{ overflowX: 'auto' }}><K2Seg label="Play" items={data.plays.map(p => [p.id, p.word])} value={d.play} onChange={v => set({ play: d.play === v ? null : v })} /></div></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div className="ov-fld" data-field="promise"><Eyebrow>Promise · typed, never computed</Eyebrow>{seg('promise')}</div>
            <div className="ov-fld" data-field="fit"><Eyebrow>Fit · typed</Eyebrow>{seg('fit')}</div>
          </div>
          <div className="ov-fld" data-field="rules" style={{ gap: 8 }}>
            <Eyebrow>Rules · what files a company or a sequence here</Eyebrow>
            {RULES.map(([k, label, hint]) => <TokenField key={k} label={label} hint={hint} kind={d.kind} tokens={d.tokens[k]} onChange={list => set({ tokens: { ...d.tokens, [k]: list } })} />)}
          </div>
          {error && <p role="alert" style={{ margin: 0, color: KIT2.bad, fontSize: 13 }}>{error}</p>}
        </div>
      )}
    </Modal>
  );
}

export default function VerticalsSettings({ businessId, lookup, compact = false, onNav }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // { vertical | null, focus }
  const [card, setCard] = useState(null); // { plan } - a move or a bring-back
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [drag, setDrag] = useState(null); // { key, over }
  const load = useCallback(() => goalsApi.verticals(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);

  const done = async r => {
    setModal(null); setCard(null);
    await load();
    if (r?.unchanged) return;
    say({ text: r.done, ms: UNDO_MS, undo: r.event?.id ? async () => { await goalsApi.undoVertical(businessId, r.event.id); await load(); } : null });
  };
  const ask = async body => { setBusy(true); setError(''); try { setCard({ plan: await goalsApi.planVertical(businessId, body) }); } catch (e) { setError(e.message); if (e.status === 409 || e.status === 404) load(); } finally { setBusy(false); } };
  const confirm = async () => { setBusy(true); try { await done(await goalsApi.actVertical(businessId, card.plan.confirm)); } catch (e) { setCard(null); setError(e.message); load(); } finally { setBusy(false); } };

  if (!data) return error ? <p role="alert" style={{ color: KIT2.bad }}>Verticals: {error}</p> : <p className="ov-mono" style={{ padding: 8 }}>Reading the verticals…</p>;
  const can = data.can_edit, rows = data.verticals;
  const move = (v, to) => { if (to >= 0 && to < rows.length && to !== rows.indexOf(v)) ask({ op: 'reorder', key: v.key, to }); };
  const setLink = (v, field, word) => (can
    ? <button type="button" className="ov-link" style={{ fontWeight: 400 }} aria-label={`Set the ${field} of ${v.label}`} onClick={() => setModal({ vertical: v, focus: field })}><span className="ov-gap" aria-hidden="true">—</span> Set ▸</button>
    : <span className="ov-mono" aria-label={`${word} not set`}>—</span>);
  const cell = (v, field, value) => (value == null ? setLink(v, field, field) : can ? <button type="button" className="ov-quiet" style={{ color: KIT2.body, fontSize: 13.5 }} aria-label={`${v.label} ${field}: ${value}. Edit`} onClick={() => setModal({ vertical: v, focus: field })}>{value}</button> : <span style={{ color: KIT2.body }}>{value}</span>);
  const code = v => (v.short_code
    ? <span style={{ whiteSpace: 'nowrap' }}><K2Tag style={v.code_source === 'prospector' ? { borderStyle: 'dashed' } : undefined} data-code-source={v.code_source}>{v.short_code}</K2Tag>{v.code_source === 'prospector' && <><span aria-hidden="true" style={{ color: KIT2.muted, fontSize: 11, marginLeft: 3 }}>＊</span><span className="k2-sr">(not in the Apollo standard)</span></>}</span>
    : <span className="ov-gap">no code</span>);
  const lead = v => (v.lead
    ? <MemberDot color={lookup(v.lead.id).color} name={v.lead.name} />
    : can ? <button type="button" className="ov-quiet" aria-label={`${v.label} has no lead. Open Settings › Owners`} onClick={() => onNav('settings', 'owners')}>No lead ▸</button> : <span className="ov-mono">No lead</span>);

  return (
    <KitPage>
      <section className="ov-page" aria-labelledby="h-verticals" data-verticals-settings>
        <PageHead crumb="Settings › Verticals" title={<span id="h-verticals">Verticals</span>} compact={compact}
          sub="The list every screen reads: the Funnel, the Plan, campaigns, the context segments. Add, rename, reorder or archive here. Play, promise and fit are typed by the owner and start empty." />
        {data.migration_pending && <p role="status" className="ov-gap" style={{ fontSize: 13 }}>Not set up yet: the owners-and-verticals migration has not run, so this is the default list and nothing can be changed.</p>}
        {error && <p role="alert" style={{ color: KIT2.bad, fontSize: 13, margin: '0 0 8px' }}>{error}</p>}
        <div style={{ display: 'flex', gap: 8, marginBottom: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {can && <K2Button onClick={() => setModal({ vertical: null, focus: 'label' })} data-add-vertical>＋ Vertical</K2Button>}
          <span className="ov-mono">{can ? 'drag ⋮⋮ to reorder · Undo on every change' : 'Only the workspace owner changes this list.'}</span>
        </div>
        <FadedLine />
        {compact ? (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} data-verticals-list>
            {rows.map((v, i) => (
              <li key={v.key} data-vertical={v.key} style={{ borderTop: i ? `1px solid ${KIT2.hairline}` : 0, padding: '10px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><b style={{ fontWeight: 600, flex: 1, minWidth: 0 }}>{v.label}</b>{code(v)}<span style={{ color: KIT2.body }}>{data.kinds.find(k => k.id === v.kind)?.word}</span></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '2px 14px', flexWrap: 'wrap', fontSize: 13 }}>
                  <span className="ov-mono">Play</span>{cell(v, 'play', data.plays.find(p => p.id === v.play)?.word ?? null)}
                  <span className="ov-mono">Promise</span>{cell(v, 'promise', v.promise)}
                  <span className="ov-mono">Fit</span>{cell(v, 'fit', v.fit)}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>{lead(v)}<span className="ov-mono ov-clip" style={{ flex: 1, minWidth: 0 }}>{rulesLine(v.rules_count)}</span>
                  {can && <><button type="button" className="ov-link" aria-label={`Move ${v.label} up`} disabled={i === 0 || busy} onClick={() => move(v, i - 1)}>↑</button><button type="button" className="ov-link" aria-label={`Move ${v.label} down`} disabled={i === rows.length - 1 || busy} onClick={() => move(v, i + 1)}>↓</button><button type="button" className="ov-link" aria-label={`Edit ${v.label}`} onClick={() => setModal({ vertical: v, focus: null })}>Edit ▸</button></>}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div role="table" aria-label="Verticals" data-verticals-list>
            <div role="row" className="ov-tr ov-th" style={{ gridTemplateColumns: COLS }}>
              <span role="columnheader"><span className="k2-sr">Order</span></span>{['Vertical', 'Code', 'Kind', 'Play', 'Promise', 'Fit', 'Lead', 'Rules'].map(h => <span key={h} role="columnheader">{h}</span>)}<span role="columnheader"><span className="k2-sr">Edit</span></span>
            </div>
            {rows.map((v, i) => (
              <div key={v.key} role="row" className="ov-tr" data-vertical={v.key} style={{ gridTemplateColumns: COLS, ...(drag?.over === v.key && drag.key !== v.key ? { boxShadow: `inset 0 2px 0 ${KIT2.accent}` } : null), ...(drag?.key === v.key ? { opacity: 0.4 } : null) }}
                onDragOver={can && drag ? e => { e.preventDefault(); if (drag.over !== v.key) setDrag({ ...drag, over: v.key }); } : undefined}
                onDrop={can && drag ? e => { e.preventDefault(); const from = rows.find(r => r.key === drag.key); setDrag(null); if (from) move(from, i); } : undefined}>
                <span role="cell">{can && <button type="button" className="ov-grip" draggable aria-label={`Reorder ${v.label}: place ${i + 1} of ${rows.length}. Arrow up or down moves it`} onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', v.key); setDrag({ key: v.key, over: null }); }} onDragEnd={() => setDrag(null)}
                  onKeyDown={e => { if (e.key === 'ArrowUp') { e.preventDefault(); move(v, i - 1); } if (e.key === 'ArrowDown') { e.preventDefault(); move(v, i + 1); } }}><span aria-hidden="true">⋮⋮</span></button>}</span>
                <b role="cell" className="ov-clip" style={{ fontWeight: 600 }} title={v.label}>{v.label}</b>
                <span role="cell">{code(v)}</span>
                <span role="cell" style={{ color: KIT2.body }}>{data.kinds.find(k => k.id === v.kind)?.word}</span>
                <span role="cell" className="ov-clip">{cell(v, 'play', data.plays.find(p => p.id === v.play)?.word ?? null)}</span>
                <span role="cell">{cell(v, 'promise', v.promise)}</span>
                <span role="cell">{cell(v, 'fit', v.fit)}</span>
                <span role="cell" className="ov-clip">{lead(v)}</span>
                <span role="cell" className="ov-mono" style={{ lineHeight: 1.35, padding: '4px 0' }}>{rulesLine(v.rules_count)}</span>
                <span role="cell" style={{ textAlign: 'right' }}>{can && <button type="button" className="ov-link" aria-label={`Edit ${v.label}`} onClick={() => setModal({ vertical: v, focus: null })}>Edit ▸</button>}</span>
              </div>
            ))}
          </div>
        )}
        <div className="ov-tr" style={{ gridTemplateColumns: compact ? '1fr' : '1fr auto', color: KIT2.muted, padding: compact ? '8px 0' : 0 }} data-verticals-archived>
          <span>{data.archived.length ? <button type="button" className="ov-link" aria-expanded={showArchived} onClick={() => setShowArchived(s => !s)}>Archived: {num(data.archived.length)} {showArchived ? '▾' : '▸'}</button> : <>Archived: <b style={{ color: KIT2.body, fontVariantNumeric: 'tabular-nums' }}>0</b></>} · an archived vertical keeps its records, filed as “archived: label”</span>
          <span className="ov-mono">＊ not in the Apollo standard · {num(data.counts.live)} verticals, {num(data.counts.codes)} codes</span>
        </div>
        {showArchived && data.archived.map(v => (
          <div key={v.key} className="ov-tr" data-archived-vertical={v.key} style={{ gridTemplateColumns: '1fr auto', color: KIT2.muted }}>
            <span>{v.label} {v.short_code && <K2Tag>{v.short_code}</K2Tag>}</span>
            {can && <button type="button" className="ov-link" disabled={busy} aria-label={`Bring ${v.label} back`} onClick={() => ask({ op: 'restore', key: v.key })}>Bring back</button>}
          </div>
        ))}
        <VerticalLists businessId={businessId} can={can} compact={compact} stamp={rows.map(v => v.stamp).join()} channels={data.channels || []} channelBy={Object.fromEntries(rows.map(v => [v.key, v.channel]))} onDone={done} />
      </section>
      {modal && <VerticalModal businessId={businessId} vertical={modal.vertical} focus={modal.focus} data={data} compact={compact} onClose={() => setModal(null)} onDone={done} />}
      {card && (
        <Modal bare label="Confirm the change" width={420} compact={compact} onClose={() => setCard(null)}>
          <ConfirmCard title={card.plan.text} busy={busy} confirm={card.plan.op === 'restore' ? 'Bring back' : 'Move'} canConfirm={!card.plan.unchanged} onConfirm={confirm} onCancel={() => setCard(null)} data-vertical-confirm={card.plan.op}>
            <ul>{card.plan.lines.map(l => <li key={l}><span>{l}</span></li>)}</ul>
          </ConfirmCard>
        </Modal>
      )}
    </KitPage>
  );
}
