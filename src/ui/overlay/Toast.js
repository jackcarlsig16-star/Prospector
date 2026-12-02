import React, { useEffect, useState } from 'react';

// facade-v1 P2d - THE toast: toast('Saved', { undo }) from anywhere, one <ToastHost /> in the shell. One at a time (a
// new one replaces the last); it leaves on its own after `ms`, on its Undo, or on Dismiss. tone 'bad' = a failure.
export const TOAST = 'prospector:toast';
export const TOAST_MS = 6000;
export function toast(text, { undo = null, undoLabel = 'Undo', tone = null, ms = TOAST_MS } = {}) {
  window.dispatchEvent(new CustomEvent(TOAST, { detail: { text, undo, undoLabel, tone, ms, at: Date.now() } }));
}
export function ToastHost({ compact = false }) {
  const [t, setT] = useState(null);
  useEffect(() => { const on = e => setT(e.detail); window.addEventListener(TOAST, on); return () => window.removeEventListener(TOAST, on); }, []);
  useEffect(() => { if (!t) return undefined; const h = setTimeout(() => setT(null), t.ms); return () => clearTimeout(h); }, [t]);
  return (
    <div role="status" aria-live="polite" data-ui-toast-host>
      {t && (
        <div className={`ov-toast${t.tone === 'bad' ? ' ov-toast--bad' : ''}${compact ? ' ov-toast--phone' : ''} no-print`} data-ui-toast>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{t.text}</span>
          {t.undo && <button type="button" className="ov-link" onClick={() => { const u = t.undo; setT(null); u(); }}>{t.undoLabel}</button>}
          <button type="button" className="ov-x" aria-label="Dismiss" onClick={() => setT(null)}><span aria-hidden="true">✕</span></button>
        </div>
      )}
    </div>
  );
}
