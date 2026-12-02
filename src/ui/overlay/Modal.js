import React, { useEffect, useId, useRef, useState, useCallback } from 'react';
import { OVERLAY_Z, FOCUSABLE } from './overlayCss';
import DirtyGuard from './DirtyGuard';

// facade-v1 P2b - THE modal, for every input surface: centre, backdrop, scroll lock, role=dialog, a focus trap and a
// real Close button; a full sheet on a phone. `dirty` = typed text that is not saved: Esc, the backdrop and Close then
// show the DirtyGuard instead of closing. Escape inside a modal never reaches anything underneath (the company
// window, a fixture). A modal is never stacked on a modal; over the company window or a fixture it closes alone.
let depth = 0;
export const modalDepth = () => depth;
const SCROLLERS = () => [document.body, document.getElementById('main-content')].filter(Boolean);

export default function Modal({ label, title = label, onClose, dirty = false, onSave, saving = false, width = 560, compact = false, footer = null, children, ...rest }) {
  const id = useId();
  const ref = useRef(null);
  const [guard, setGuard] = useState(false);
  const state = useRef({ dirty, onClose });
  state.current = { dirty, onClose };
  const ask = useCallback(() => { if (state.current.dirty) setGuard(true); else state.current.onClose(); }, []);
  useEffect(() => { if (!dirty) setGuard(false); }, [dirty]);

  useEffect(() => {
    if (depth > 0) console.error('Modal: a modal is never stacked on a modal - close the first, or make the second a step inside it');
    depth += 1;
    const back = document.activeElement;
    const locked = SCROLLERS().map(el => [el, el.style.overflow]);
    locked.forEach(([el]) => { el.style.overflow = 'hidden'; });
    const first = ref.current?.querySelector('[data-ui-modal-body]')?.querySelector(FOCUSABLE);
    (first || ref.current)?.focus();
    // capture phase on window: the Escape is this modal's alone, whatever is listening underneath
    const onKey = e => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); ask(); return; }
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
  }, [ask]);

  return (
    <>
      <div className="ov-scrim no-print" style={{ zIndex: OVERLAY_Z.modal }} onMouseDown={ask} data-ui-modal-scrim />
      <div ref={ref} tabIndex={-1} className={`ov-modal${compact ? ' ov-modal--sheet' : ''} no-print`} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} style={{ width, zIndex: OVERLAY_Z.modal + 1 }} data-ui-modal data-modal-shape={compact ? 'sheet' : 'centre'} {...rest}>
        <header className="ov-head">
          <h2 id={`${id}-t`}>{title}</h2>
          <button type="button" className="ov-x" aria-label={`Close ${label}`} onClick={ask}><span aria-hidden="true">✕</span></button>
        </header>
        <hr className="k2-fade" aria-hidden="true" style={{ marginLeft: 16 }} />
        <div className="ov-body" data-ui-modal-body>{children}</div>
        {guard
          ? <DirtyGuard saving={saving} onSave={onSave} onDiscard={() => { setGuard(false); onClose(); }} onKeep={() => { setGuard(false); ref.current?.querySelector('[data-ui-modal-body]')?.querySelector(FOCUSABLE)?.focus(); }} />
          : footer && <div className="ov-foot">{footer}</div>}
      </div>
    </>
  );
}
