import React, { useEffect, useRef } from 'react';
import { OVERLAY_Z, modalOpen } from './overlayCss';
import '../kit2';

// facade-v1 P2a - THE fixture drawer: right edge, under the 56 px header, no backdrop on a desktop (the page behind
// stays usable), Esc closes, one z-tier. It takes exactly three fixtures and nothing else may use the slot; opening
// one closes the others. On a phone it is a full sheet with a Back button.
export const FIXTURES = { scout: 640, attention: 440, tasks: 380 };
export const FIXTURE_OPEN = 'prospector:fixture-open';

export default function FixtureDrawer({ id, label, title = label, open, onClose, compact = false, tools = null, children }) {
  if (!(id in FIXTURES)) throw new Error(`FixtureDrawer: "${id}" is not a fixture (${Object.keys(FIXTURES).join(', ')}); an input surface is a Modal, a pick is a Popover`);
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    window.dispatchEvent(new CustomEvent(FIXTURE_OPEN, { detail: { id } }));
    const other = e => { if (e.detail?.id !== id) closeRef.current(false); };
    // a modal over the fixture, or a menu inside it, takes its own Esc first
    const onKey = e => { if (e.key === 'Escape' && !e.defaultPrevented && !modalOpen()) closeRef.current(true); };
    window.addEventListener(FIXTURE_OPEN, other);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener(FIXTURE_OPEN, other); window.removeEventListener('keydown', onKey); };
  }, [open, id]);
  useEffect(() => { if (open && compact) ref.current?.querySelector('.ov-x')?.focus(); }, [open, compact]);
  // a phone sheet is a dialog, which an <aside> may not be; on a desktop it stays a complementary region
  const Tag = compact ? 'div' : 'aside';
  return (
    <Tag ref={ref} className={`ov-fixture${compact ? ' ov-fixture--sheet' : ''} no-print`} role={compact ? 'dialog' : 'complementary'} aria-modal={compact ? true : undefined} aria-label={label} hidden={!open}
      style={{ width: FIXTURES[id], zIndex: OVERLAY_Z.fixture }} data-ui-fixture={id} data-fixture-shape={compact ? 'sheet' : 'drawer'}>
      <div className="ov-head">
        {compact && <button type="button" className="ov-x" onClick={() => onClose(true)} data-fixture-back><span aria-hidden="true">←</span>Back</button>}
        <h2>{title}</h2>
        {tools}
        {!compact && <button type="button" className="ov-x" aria-label={`Close ${label}`} onClick={() => onClose(true)}><span aria-hidden="true">✕</span></button>}
      </div>
      <hr className="k2-fade" aria-hidden="true" style={{ marginLeft: 16 }} />
      <div className="ov-body">{children}</div>
    </Tag>
  );
}
