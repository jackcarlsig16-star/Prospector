import { useEffect, useRef } from 'react';
import { KIT2 } from '../../ui/tokens';
import { useOverlayShell } from './SidePanel';
import useMediaQuery from '../../utils/useMediaQuery';

// FIX company-panel-promote-research-v1 Part B - the company panel's shell:
// a window centered over the page, min(1040px, 92vw) wide and 88vh tall at
// most, `head` pinned at the top and the body scrolling inside. Under 760px
// it is a full-screen sheet. Esc closes (facade-v1 A1: the backdrop does not - the ✕ in the head and Esc are the
// two ways out, and a modal or popover open over the window takes the Escape first); page scroll is locked
// while it's open. The window takes focus on open; the caller puts focus
// back on the row when it closes. Same z-index and backdrop as SidePanel. A modal dialog (company-panel-v3: a nested
// complementary landmark failed axe).
export default function CenterWindow({ label, head, onClose, children }) {
  useOverlayShell(onClose);
  const phone = useMediaQuery('(max-width: 760px)');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const frame = phone
    ? { width: '100%', height: '100%', borderRadius: 0 }
    : { width: 'min(1040px, 92vw)', maxHeight: '88vh', borderRadius: KIT2.radius.card, border: `1px solid ${KIT2.line}`, boxShadow: '0 30px 80px rgba(0, 0, 0, 0.6)' };
  return (
    <div className="no-print" style={{ position: 'fixed', inset: 0, zIndex: 4003, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
      <div data-testid="side-panel-backdrop" style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)' }} />
      <div role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref} data-center-window={phone ? 'sheet' : 'window'} className="ui-theme-dark"
        style={{ position: 'relative', ...frame, background: KIT2.track, color: KIT2.text, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'hidden', outline: 'none' }}>
        <div data-window-head style={{ flex: 'none' }}>{head}</div>
        <div data-window-body style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>{children}</div>
      </div>
    </div>
  );
}
