import React, { useEffect, useRef } from 'react';
import { K2Button } from '../kit2';

// facade-v1 P2b - THE dirty guard, the only one: what a modal shows when Esc, the backdrop or its Close button is
// pressed over typed text that is not saved. Never a silent loss.
export const UNSAVED_COPY = 'Not saved yet. Save it, or Discard.';
export default function DirtyGuard({ onSave, onDiscard, onKeep, saving = false }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.querySelector('button')?.focus(); }, []);
  return (
    <div ref={ref} className="ov-guard" role="alertdialog" aria-label="Unsaved changes" data-ui-dirty-guard>
      <span style={{ flex: 1, minWidth: 180 }}><b>Not saved yet.</b> Save it, or Discard.</span>
      {onSave && <K2Button shape="round" onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</K2Button>}
      <K2Button onClick={onDiscard}>Discard</K2Button>
      <button type="button" className="ov-link" onClick={onKeep}>Keep editing</button>
    </div>
  );
}
