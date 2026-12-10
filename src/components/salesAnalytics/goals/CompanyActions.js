import { useState, useEffect, useRef } from 'react';
import { goalsApi } from './goalsApi';
import { apolloLine } from './partners/PartnerResearch';
import { needsRecord, playbookPrompt, stageOptions, stageLabel } from './companyPanelModel';
import { sourceText } from './companyPanelFacts';
import { bookMeeting, markContacted, ensureRecord as ensure } from './companyReach';
import { SIDE_LANES } from '../pipelineStages';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';
import Popover, { usePopoverDraft } from '../../../ui/overlay/Popover';
import { K2Button, PaidDot } from '../../../ui/kit2';
import './cardCss';

// facade-v1 A3-A8 - the ONE actions row, each action with this one trigger:
//   capture  Note (N) · To-do (T) · + Decision maker (C; "+ Contact" on a partner)
//   reach    Draft email ● (E) · Research ●          ● = the paid dot, "Uses a Claude call"; both spend on click only
//   decide   Make client (employers) / Add as employer + mark contacted (targets) / Add to pipeline (no record) · More ▾
// N / T / C / E are shortcuts for those buttons (there is no bare R); they listen on the window element only, never
// while focus is in a field or a popover / modal is open, never with a modifier. More ▾ is one Popover: the free
// items, a hairline, the destructive ones (A7, by record; Log call leads an employer's, Log touch a partner's); Jump to stage swaps More's rows for the stage list in
// place (A8) and every pick goes to the window's one stage write. Website is a one-line Popover; everything with
// more than one field opens a guarded Modal owned by the window (onModal). To-do opens the Quick capture modal with
// the company filled in. A row with no record (visitor / Apollo-only) copies a prompt instead of drafting: its
// button says so and carries no dot. On a phone the row scrolls sideways and the third set moves into More.
const SHORTCUT_KEYS = { n: 'note', t: 'todo', c: 'contact', e: 'draft' };
const kbd = k => <kbd aria-hidden="true" className="cw-kbd">{k}</kbd>;
const divider = <span aria-hidden="true" className="cw-div" />;

function WebsiteForm({ row, busy, onSave }) {
  const [text, setText, clear] = usePopoverDraft(`website:${row.type}:${row.id}`, row.domain || '');
  return (
    <form data-domain-form onSubmit={async e => { e.preventDefault(); if (await onSave(text)) clear(); }} className="cw-form" style={{ gap: 10, padding: 6 }}>
      <label className="cw-fld"><span className="cw-eb">Website</span>
        <input aria-label="Website" placeholder="company.com" value={text} maxLength={120} onChange={e => setText(e.target.value)} className="cw-in" />
      </label>
      <span className="cw-mono">A typed website is never overwritten.</span>
      <K2Button shape="round" type="submit" disabled={busy} style={{ alignSelf: 'flex-end' }}>{busy ? 'Saving…' : 'Save website'}</K2Button>
    </form>
  );
}

export default function CompanyActions({ businessId, row, record = null, source = null, fit = null, stage = null, isClient = false, phone = false, focusAdd = false, edits, onModal, onStage, onChanged, onToast, onConvert, onClose }) {
  const [busy, setBusy] = useState('');
  const [pop, setPop] = useState(null); // 'more' | 'jump' | 'website' | 'draft-kind'
  const rootRef = useRef(null);
  const moreRef = useRef(null);
  const draftRef = useRef(null);
  // FIX touch-truth T3: a window opened from the email's "Add →" lands on Add to pipeline (after the window's own focus).
  const addRef = useRef(null);
  useEffect(() => {
    if (!focusAdd) return undefined;
    const t = setTimeout(() => addRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [focusAdd]);
  const keysRef = useRef(null);
  useEffect(() => {
    const win = rootRef.current?.closest('[data-center-window]');
    if (!win) return undefined;
    const onKey = e => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const what = SHORTCUT_KEYS[e.key.toLowerCase()];
      if (!what || e.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
      if (document.querySelector('[data-ui-modal], [data-ui-popover], [role="menu"], [role="listbox"]')) return;
      e.preventDefault();
      keysRef.current?.(what);
    };
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, []);
  const type = row.type;
  const noRecord = needsRecord(type);
  const current = stage || row.stage;
  const deprioritized = fit?.level === 'deprioritized';
  const act = async (what, fn) => {
    setBusy(what);
    try { return await fn(); } catch (e) { onToast({ text: e.message, tone: 'bad' }); return undefined; } finally { setBusy(''); }
  };
  const ensureRecord = kind => ensure({ businessId, row, kind, onConvert });
  const todo = () => act('todo', async () => {
    const rec = await ensureRecord(); if (!rec) return;
    window.dispatchEvent(new CustomEvent(SCOUT_CAPTURE, { detail: { businessId, origin: 'card', link: { type: rec.type, id: rec.id } } }));
  });
  const copyPrompt = kind => act('draft', async () => {
    const rec = await ensureRecord(kind); if (!rec) return;
    setPop(null);
    const text = `${await goalsApi.copyBundle(businessId, rec.type, rec.id)}${playbookPrompt(rec)}\n`;
    await navigator.clipboard.writeText(text);
    onToast({ text: `Email prompt copied · ${text.length.toLocaleString('en-US')} characters. Paste it into a Claude chat. Nothing was sent.` });
  });
  const research = () => act('research', async () => {
    const rec = await ensureRecord(); if (!rec) return;
    await goalsApi.runCompanyResearch(businessId, rec.type, rec.id);
    onChanged(); onToast({ text: `Research started on ${rec.name}. It lands in Intel.` });
  });
  const checkApollo = () => act('apollo', async () => {
    const rec = await ensureRecord(); if (!rec) return;
    const a = await goalsApi.checkCompanyApollo(businessId, rec.type, rec.id);
    onChanged(); onToast({ text: apolloLine(a, rec.name) });
  });
  const recompute = () => act('recompute', async () => { await goalsApi.recomputeScores(businessId, { type, id: row.id }); onChanged(); onToast({ text: `${row.name}: score recomputed.` }); });
  const notAFit = () => act('reject', async () => {
    const r = await goalsApi.rejectTarget(businessId, row.id);
    onChanged(); onClose();
    onToast({ text: `${row.name}: Not a fit.`, undo: async () => { await goalsApi.rejectTarget(businessId, row.id, { undo: true, reopen: r.dropped }); onChanged(); } });
  });
  const bringBack = () => act('bring_back', async () => {
    const r = await goalsApi.bringBack(businessId, type, row.id);
    onChanged();
    onToast({ text: `${row.name}: brought back.`, undo: async () => { await goalsApi.undoFlow(businessId, r.event.id); onChanged(); } });
  });
  const reach = (what, fn, extra = {}) => act(what, () => fn({ businessId, row, onChanged, onToast, onConvert, ...extra }));
  const b = what => busy === what;
  const draftClick = () => (noRecord ? setPop(p => (p === 'draft-kind' ? null : 'draft-kind')) : onModal('write'));
  const contactWord = type === 'employer' ? '+ Decision maker' : '+ Contact';
  keysRef.current = what => (what === 'draft' ? draftClick() : what === 'todo' ? todo() : what === 'contact' ? (type === 'employer' || type === 'partner') && onModal('contact') : onModal(what));

  const pick = fn => () => { setPop(null); fn(); };
  const item = ({ id, label, sub, danger, onPick, keep }) => (
    <button key={id} type="button" role="menuitem" className="cw-mi" data-more={id} data-danger={danger ? 'true' : undefined} disabled={b(id)} onClick={keep ? onPick : pick(onPick)}>
      {label}{sub != null && <span>{sub}</span>}
    </button>
  );
  const src = source ? sourceText(source).text : null;
  const jumpable = (type === 'employer' || type === 'partner') && stageOptions({ ...row, stage: current }).length > 1;
  const free = [
    type === 'employer' && { id: 'call', label: 'Log call', sub: 'a call touch', onPick: () => reach('call', markContacted, { touchType: 'call' }) },
    type === 'partner' && { id: 'touch', label: 'Log touch', sub: 'email · call · meeting ▸', onPick: () => onModal('touch') },
    type === 'partner' && { id: 'referral', label: 'Add referred company', sub: 'a target ▸', onPick: () => onModal('referral') },
    type === 'partner' && { id: 'referred-client', label: 'Add referred client', sub: 'a client ▸', onPick: () => onModal('client', { preset: { source_kind: 'partner_referral', source_partner_id: row.id } }) },
    type === 'partner' && { id: 'book', label: 'Book check-in', sub: 'next step + to-do', onPick: () => reach('book', bookMeeting) },
    phone && (type === 'employer' || type === 'partner') && { id: 'contact', label: contactWord, onPick: () => onModal('contact') },
    phone && type === 'employer' && !isClient && { id: 'client', label: 'Make client', sub: '▸', onPick: () => onModal('client') },
    phone && type === 'target' && { id: 'contacted', label: 'Add as employer + mark contacted', onPick: () => reach('contacted', markContacted) },
    !noRecord && { id: 'source', label: 'Source', sub: `${src || 'Not set'} ▸`, onPick: () => onModal('source') },
    (type === 'employer' || type === 'target') && { id: 'website', label: 'Website', sub: `${row.domain || record?.site?.domain || 'Not set'} ▸`, keep: true, onPick: () => setPop('website') },
    jumpable && { id: 'jump', label: 'Jump to stage', sub: `${stageLabel({ ...row, stage: current })} ▸`, keep: true, onPick: () => setPop('jump') },
    type === 'employer' && { id: 'edit', label: 'Edit details', sub: '19 fields ▸', onPick: () => onModal('edit') },
    !noRecord && { id: 'recompute', label: 'Recompute score', sub: 'free', onPick: recompute },
    { id: 'apollo', label: 'Check Apollo', sub: 'free', onPick: checkApollo },
  ].filter(Boolean);
  const hard = [
    type !== 'apollo' && type !== 'target' && (deprioritized ? { id: 'bring_back', label: 'Bring back', onPick: bringBack } : { id: 'deprioritize', label: 'Deprioritize', sub: 'with a reason ▸', onPick: () => onModal('deprioritize') }),
    type === 'employer' && current !== 'lost' && { id: 'lost', label: 'Mark lost', danger: true, onPick: () => onStage('lost') },
    type === 'target' && { id: 'reject', label: 'Not a fit', danger: true, onPick: notAFit },
  ].filter(Boolean);
  const stages = jumpable ? stageOptions({ ...row, stage: current }) : [];
  const side = s => (type === 'employer' ? SIDE_LANES.includes(s.id) : s.id === 'paused');
  const StageItem = s => (
    <button key={s.id} type="button" role="menuitem" className="cw-mi" data-jump={s.id} aria-current={s.dir === 'now' ? 'true' : undefined} disabled={s.dir === 'now'} onClick={pick(() => onStage(s.id))}>
      {s.label}<span>{s.dir === 'now' ? '✓ now' : side(s) ? 'side lane' : s.dir === 'back' ? 'back' : ''}</span>
    </button>
  );
  const btn = (id, children, rest = {}) => <K2Button data-action={id} disabled={b(id)} {...rest}>{children}</K2Button>;
  return (
    <section ref={rootRef} aria-label="Actions" data-actions-row className="cw-act">
      {btn('note', <>Note {kbd('N')}</>, { 'aria-keyshortcuts': 'N', onClick: () => onModal('note') })}
      {btn('todo', <>To-do {kbd('T')}</>, { 'aria-keyshortcuts': 'T', onClick: todo })}
      {!phone && (type === 'employer' || type === 'partner') && btn('contact', <>{contactWord} {kbd('C')}</>, { 'aria-keyshortcuts': 'C', onClick: () => onModal('contact') })}
      {divider}
      {noRecord
        ? <K2Button ref={draftRef} data-action="draft" aria-keyshortcuts="E" aria-haspopup="menu" aria-expanded={pop === 'draft-kind'} disabled={b('draft')} onClick={draftClick} title="Copies the record and a short prompt for Claude. Never sends.">{b('draft') ? 'Copying…' : 'Copy email prompt'} {kbd('E')}</K2Button>
        : btn('draft', <>Draft email<PaidDot /> {kbd('E')}</>, { ai: true, 'aria-keyshortcuts': 'E', onClick: draftClick, title: 'Opens Write email and drafts it: one Claude call. Never sends.' })}
      {btn('research', <>{b('research') ? 'Starting…' : 'Research'}<PaidDot /></>, { ai: true, onClick: research, title: 'One Claude call with up to 3 web searches; 5 per company per day' })}
      {divider}
      {!phone && type === 'employer' && !isClient && btn('client', 'Make client', { tone: 'good', onClick: () => onModal('client') })}
      {!phone && type === 'target' && btn('contacted', b('contacted') ? 'Saving…' : 'Add as employer + mark contacted', { onClick: () => reach('contacted', markContacted), title: 'Adds it to the pipeline as an employer at Contacted (Undo removes it).' })}
      {noRecord && <K2Button ref={addRef} data-action="add" onClick={() => onModal('add')}>Add to pipeline</K2Button>}
      <K2Button ref={moreRef} data-action="more" aria-haspopup="menu" aria-expanded={pop === 'more' || pop === 'jump' || pop === 'website'} onClick={() => setPop(p => (p ? null : 'more'))}>More ▾</K2Button>

      {(pop === 'more' || pop === 'jump') && (
        <Popover key={pop} anchorRef={moreRef} label={pop === 'jump' ? 'Jump to stage' : 'More'} role="menu" roving="[role=menuitem]:not(:disabled)" align="end" width={250} compact={phone} onClose={() => setPop(null)} data-more-menu={pop}>
          {pop === 'more' ? (
            <div className="cw-pop">
              {free.map(item)}
              {hard.length > 0 && <hr className="cw-hr" />}
              {hard.map(item)}
            </div>
          ) : (
            <div className="cw-pop">
              <button type="button" role="menuitem" className="cw-mi k2-eb" style={{ justifyContent: 'flex-start', gap: 6 }} onClick={() => setPop('more')}><span aria-hidden="true">‹</span> Jump to stage</button>
              {stages.filter(s => !side(s)).map(StageItem)}
              {stages.some(side) && <hr className="cw-hr" />}
              {stages.filter(side).map(StageItem)}
            </div>
          )}
        </Popover>
      )}
      {pop === 'website' && (
        <Popover anchorRef={moreRef} label="Website" align="end" width={300} compact={phone} onClose={() => setPop(null)} data-more-menu="website">
          <WebsiteForm row={row} busy={edits.busy === 'domain'} onSave={async d => { const ok = await edits.saveDomain(d); if (ok) setPop(null); return ok; }} />
        </Popover>
      )}
      {pop === 'draft-kind' && (
        <Popover anchorRef={draftRef} label={`Add ${row.name} as a target first`} role="menu" roving="[role=menuitem]" width={280} compact={phone} onClose={() => setPop(null)}>
          <div className="cw-pop">
            <span className="cw-mono" style={{ padding: '4px 10px' }}>Add {row.name} as a target first:</span>
            <button type="button" role="menuitem" className="cw-mi" disabled={b('draft')} onClick={() => copyPrompt('employer')}>Employer</button>
            <button type="button" role="menuitem" className="cw-mi" disabled={b('draft')} onClick={() => copyPrompt('partner')}>Partner</button>
          </div>
        </Popover>
      )}
    </section>
  );
}
