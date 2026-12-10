import React, { useEffect, useId, useRef, useState, useCallback } from 'react';
import { OVERLAY_Z, FOCUSABLE } from './overlayCss';
import DirtyGuard from './DirtyGuard';

// facade-v1 P2b - THE modal, for every input surface: centre, backdrop, scroll lock, role=dialog, a focus trap and a
// real Close button; a full sheet on a phone. `dirty` = typed text that is not saved: Esc, the backdrop and Close then
// show the DirtyGuard instead of closing. Escape inside a modal never reaches anything underneath (the company
// window, a fixture). A modal is never stacked on a modal; over the company window or a fixture it closes alone.
// onCopy: the form can't be saved (a draft) - the guard offers Copy where Save sits (T2). ask: a guard the form raised
// itself (a rewrite over an edited draft) - { onDiscard }, shown in the footer's place. hold: Esc and the backdrop do
// nothing (a paid call is landing); Close still closes. footRule: a hairline over the footer. head: controls in the
// title's place (the title stays, for screen readers). bare: no head, no ✕ and no surface of its own - the body is a
// ConfirmCard, whose Cancel is the way out (Esc and the backdrop still cancel).
let depth = 0;
export const modalDepth = () => depth;
const SCROLLERS = () => [document.body, document.getElementById('main-content')].filter(Boolean);

export default function Modal({ label, title = label, head = null, sub = null, onClose, dirty = false, onSave, onCopy, ask = null, hold = false, footRule = false, bare = false, saving = false, width = 560, compact = false, footer = null, children, ...rest }) {
  const id = useId();
  const ref = useRef(null);
  const [guard, setGuard] = useState(false);
  const state = useRef({ dirty, onClose, hold });
  state.current = { dirty, onClose, hold };
  const close = useCallback(() => { if (state.current.dirty) setGuard(true); else state.current.onClose(); }, []);
  const soft = useCallback(() => { if (!state.current.hold) close(); }, [close]);
  useEffect(() => { if (!dirty) setGuard(false); }, [dirty]);
  // a guard the form raised (a rewrite) replaces a close guard that was up: its Discard is the rewrite's, never a close
  useEffect(() => { if (ask) setGuard(false); }, [ask]);

  useEffect(() => {
    if (depth > 0) console.error('Modal: a modal is never stacked on a modal - close the first, or make the second a step inside it');
    depth += 1;
    const back = document.activeElement;
    const locked = SCROLLERS().map(el => [el, el.style.overflow]);
    locked.forEach(([el]) => { el.style.overflow = 'hidden'; });
    const first = ref.current?.querySelector('[data-ui-modal-body]')?.querySelector(FOCUSABLE);
    (first || ref.current)?.focus();
    // capture phase on window: the Escape is this modal's alone, whatever is listening underneath - unless a popover is
    // open (inside it), which takes that Escape first
    const onKey = e => {
      if (e.key === 'Escape') { if (document.querySelector('[data-ui-popover]')) return; e.stopPropagation(); e.preventDefault(); soft(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const els = [...ref.current.querySelectorAll(FOCUSABLE)].filter(el => !el.closest('[hidden]'));
      if (!els.length) { e.preventDefault(); ref.current.focus(); return; }
      const at = els.indexOf(document.activeElement);
      if (e.shiftKey && at <= 0) { e.preventDefault(); els[els.length - 1].focus(); }
      else if (!e.shiftKey && (at === els.length - 1 || at < 0)) { e.preventDefault(); els[0].focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      depth -= 1;
      window.removeEventListener('keydown', onKey, true);
      locked.forEach(([el, was]) => { el.style.overflow = was; });
      if (back && typeof back.focus === 'function' && document.contains(back)) back.focus();
    };
  }, [soft]);

  return (
    <>
      <div className="ov-scrim no-print" style={{ zIndex: OVERLAY_Z.modal }} onMouseDown={soft} data-ui-modal-scrim />
      <div ref={ref} tabIndex={-1} className={`ov-modal${compact ? ' ov-modal--sheet' : ''}${bare ? ' ov-modal--bare' : ''} no-print`} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} style={{ width, zIndex: OVERLAY_Z.modal + 1 }} data-ui-modal data-modal-shape={compact ? 'sheet' : 'centre'} {...rest}>
        {bare ? <h2 id={`${id}-t`} className="k2-sr">{title}</h2> : <><div className="ov-head">
          {head ? <><h2 id={`${id}-t`} className="k2-sr">{title}</h2>{head}<span style={{ flex: 1 }} /></> : <h2 id={`${id}-t`}>{title}</h2>}
          {sub && <span className="k2-mono" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '55%' }} data-ui-modal-sub>{sub}</span>}
          <button type="button" className="ov-x" aria-label={`Close ${label}`} onClick={close}><span aria-hidden="true">✕</span></button>
        </div>
        <hr className="k2-fade" aria-hidden="true" style={{ marginLeft: 16 }} /></>}
        <div className="ov-body" data-ui-modal-body>{children}</div>
        {guard || ask
          ? <DirtyGuard saving={saving} onSave={onSave} onCopy={onCopy} onDiscard={() => { if (ask) ask.onDiscard(); else { setGuard(false); onClose(); } }} onKeep={() => { setGuard(false); ask?.onKeep?.(); const b = ref.current?.querySelector('[data-ui-modal-body]'); (b?.querySelector('[data-guard-focus]') || b?.querySelector(FOCUSABLE))?.focus(); }} />
          : footer && <div className="ov-foot" style={footRule ? { borderTop: '1px solid rgba(120,130,144,.20)' } : undefined}>{footer}</div>}
      </div>
    </>
  );
}
