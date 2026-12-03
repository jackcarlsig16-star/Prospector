import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { OVERLAY_Z } from './overlayCss';

// facade-v1 P2c - THE popover, for a one-pick or a one-line form: anchored to its opener, no backdrop, Esc or a press
// outside closes it (Esc hands focus back to the opener). On a phone it is a bottom sheet. `roving` = the selector
// of its rows when it is a menu or a listbox: the arrow keys move through them.
//   onClose(refocus)   anchorRef: the opener   align: 'start' | 'end' (which edge of the opener it lines up with)
export default function Popover({ anchorRef, label, role = 'dialog', onClose, compact = false, align = 'start', width = 240, gap = 8, roving = null, className, style, children, ...rest }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [pos, setPos] = useState(null);
  const place = useCallback(() => {
    const a = anchorRef?.current?.getBoundingClientRect();
    if (!a || compact) { setPos(null); return; }
    const h = ref.current?.offsetHeight || 0, vw = window.innerWidth, vh = window.innerHeight;
    const left = Math.max(8, Math.min(align === 'end' ? a.right - width : a.left, vw - width - 8));
    const below = a.bottom + gap, top = h && below + h > vh - 8 && a.top - gap - h >= 8 ? a.top - gap - h : below;
    setPos({ left, top });
  }, [anchorRef, compact, align, width, gap]);
  useLayoutEffect(() => { place(); }, [place]);
  // focus moves in once the popover is placed: a hidden element can't take focus (Stage 2 found Esc then reaching the
  // fixture underneath, with focus still on the opener)
  const placed = compact || !!pos;
  const focused = useRef(false);
  useEffect(() => {
    if (!placed || focused.current) return;
    focused.current = true;
    const first = roving ? ref.current?.querySelector(`[aria-selected=true], ${roving}`) : ref.current?.querySelector('input, textarea, select, button');
    first?.focus();
  }, [placed, roving]);
  useEffect(() => {
    const out = e => { if (!ref.current?.contains(e.target) && !anchorRef?.current?.contains(e.target)) closeRef.current(false); };
    // capture phase on window, like the Modal: the Escape is the popover's alone, wherever focus is
    const esc = e => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); closeRef.current(true); anchorRef?.current?.focus(); };
    document.addEventListener('mousedown', out);
    window.addEventListener('keydown', esc, true);
    window.addEventListener('resize', place);
    return () => { document.removeEventListener('mousedown', out); window.removeEventListener('keydown', esc, true); window.removeEventListener('resize', place); };
  }, [anchorRef, place]);
  const onKeyDown = e => {
    if (!roving || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const rows = [...ref.current.querySelectorAll(roving)], i = rows.indexOf(document.activeElement);
    e.preventDefault();
    rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus();
  };
  return (
    <>
      {compact && <div className="ov-scrim no-print" style={{ zIndex: OVERLAY_Z.popover }} onMouseDown={() => onClose(false)} />}
      <div ref={ref} className={['ov-pop', compact && 'ov-pop--sheet', 'no-print', className].filter(Boolean).join(' ')} role={role} aria-modal={compact && role === 'dialog' ? true : undefined} aria-label={label} onKeyDown={onKeyDown}
        style={{ width, zIndex: OVERLAY_Z.popover + 1, ...(pos || (compact ? null : { visibility: 'hidden', left: 0, top: 0 })), ...style }} data-ui-popover data-popover-shape={compact ? 'sheet' : 'anchored'} {...rest}>
        {children}
      </div>
    </>
  );
}

// A one-line form's typed text outlives a press outside: it is kept under its key until the popover is opened again
// (where it is put back), saved (clear) or the page changes (clearPopoverDrafts, called by the shell on a nav click).
const drafts = new Map();
export const clearPopoverDrafts = () => drafts.clear();
export function usePopoverDraft(key, initial = '') {
  const [text, setText] = useState(() => (drafts.has(key) ? drafts.get(key) : initial));
  const set = useCallback(v => { setText(v); if (v) drafts.set(key, v); else drafts.delete(key); }, [key]);
  const clear = useCallback(() => { drafts.delete(key); setText(''); }, [key]);
  return [text, set, clear];
}
