import { SA } from '../../theme';

// campaign-tracking-v1 - the words and the status pill the Campaigns list and its drawer share. A status is a word with
// a glyph; the color is never the only signal.
export const peopleWord = count => `${Number(count || 0).toLocaleString('en-US')} ${count === 1 ? 'person' : 'people'}`;
export const KIND_WORD = { employer: 'Employers', partner: 'Partners', mixed: 'Mixed' };
export const VIA_WORD = { code: 'filed by the bucket code its name starts with', majority: 'derived from the majority of its companies', name: 'derived from its name', typed: 'typed by a member' };
const STATUS = { live: ['●', SA.good, 'Live'], paused: ['‖', SA.warn, 'Paused'], done: ['✓', SA.muted, 'Done'] };

export function StatusPill({ status }) {
  const [glyph, color, word] = STATUS[status] || ['○', SA.muted, status];
  return (
    <span data-campaign-status={status} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 22, padding: '0 9px', borderRadius: 999, border: `1px solid ${color}`, color, fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap', boxSizing: 'border-box' }}>
      <span aria-hidden="true" style={{ fontSize: 9 }}>{glyph}</span>{word}
    </span>
  );
}
