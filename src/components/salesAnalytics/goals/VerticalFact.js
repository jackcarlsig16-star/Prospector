import { useState, useId } from 'react';
import { SA } from '../theme';
import { goalsApi } from './goalsApi';
import { labelStyle } from './goalsUi';
import { VIA_WORD } from '../../../constants/verticals';
import { verticalOptions, verticalWord } from './verticalWords';

// company-plan-v1 Q3 - the company window's Vertical: what the code table derives for this record (and from what), or
// the typed override, which wins. A member picks one of the table's verticals or gives the record back to the derivation; the
// change is one Activity line with Undo. The Plan and the Funnel read the same value.
export default function VerticalFact({ businessId, row, vertical, canEdit, onChanged, onToast }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  if (!vertical) return null;
  const pick = async value => {
    setBusy(true);
    try {
      const r = await goalsApi.setVertical(businessId, { type: row.type, id: row.id, vertical: value || null, expect: vertical.typed });
      onChanged();
      onToast({ text: `${row.name}: vertical ${value ? verticalWord(vertical, value) : 'back to derived'}`, ...(r.event ? { undo: async () => { await goalsApi.undoFlow(businessId, r.event.id); onChanged(); } } : {}) });
    } catch (e) { onToast({ text: e.message }); } finally { setBusy(false); }
  };
  const derived = vertical.derived ? `${verticalWord(vertical, vertical.derived)} · from its ${VIA_WORD[vertical.derived_via]}` : 'nothing stored says';
  return (
    <div data-vertical-fact={vertical.value || 'none'} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13, color: SA.muted }}>
      <label htmlFor={id} style={labelStyle}>Vertical</label>
      {canEdit ? (
        <select id={id} className="ui-input ui-input--sm" disabled={busy} value={vertical.typed || ''} onChange={e => pick(e.target.value)} style={{ width: 'auto', maxWidth: '100%' }}>
          <option value="">{vertical.derived ? `${verticalWord(vertical, vertical.derived)} (derived)` : 'Unclassified (derived)'}</option>
          {verticalOptions(vertical).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : <b id={id} style={{ fontWeight: 500, color: SA.text }}>{vertical.word}</b>}
      <span>{vertical.typed ? `typed · the derivation says ${derived}` : `derived · ${derived}`}</span>
      {vertical.tier && <span data-vertical-tier>{vertical.tier}</span>}
    </div>
  );
}
