import React, { useEffect, useRef } from 'react';
import { K2Button } from '../kit2';

// facade-v1 P2b - THE dirty guard, the only one: what a modal shows when Esc, the backdrop or its Close button is
// pressed over typed text that is not saved. Never a silent loss.
// T2: a draft can't be saved, so it takes the copy + discard pair instead (onCopy where Save sits; Copy closes nothing).
export const UNSAVED_COPY = 'Not saved yet. Save it, or Discard.';
export const DRAFT_COPY = "This draft isn't kept anywhere. Copy it, or Discard.";
export default function DirtyGuard({ onSave, onCopy, onDiscard, onKeep, saving = false }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.querySelector('button')?.focus(); }, []);
  return (
    <div ref={ref} className="ov-guard" role="alertdialog" aria-label={onCopy ? 'Draft not kept' : 'Unsaved changes'} data-ui-dirty-guard={onCopy ? 'draft' : 'save'}>
      {onCopy
        ? <span style={{ flex: 1, minWidth: 180 }}><b>This draft isn't kept anywhere.</b> Copy it, or Discard.</span>
        : <span style={{ flex: 1, minWidth: 180 }}><b>Not saved yet.</b> Save it, or Discard.</span>}
      {onCopy && <K2Button onClick={onCopy}>Copy</K2Button>}
      {!onCopy && onSave && <K2Button shape="round" onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</K2Button>}
      <K2Button onClick={onDiscard}>Discard</K2Button>
      <button type="button" className="ov-link" onClick={onKeep}>Keep editing</button>
    </div>
  );
}
