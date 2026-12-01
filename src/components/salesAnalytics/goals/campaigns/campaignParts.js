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

// Stage 2b K4: the verdict is a word with a glyph (never color alone); a partial campaign's says it was read on held rows.
const VERDICT = { scale: ['▲', SA.good], keep_testing: ['◆', SA.soft], stop_or_rewrite: ['■', SA.warn], too_small: ['○', SA.muted], partial_history: ['○', SA.muted], draft: ['□', SA.muted] };
export function Verdict({ c, line = false }) {
  const [glyph, color] = VERDICT[c.verdict] || ['○', SA.muted];
  return (
    <span data-campaign-verdict={c.verdict} title={c.verdict_line} style={{ display: 'inline-flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <span style={{ color, fontSize: 12.5, fontWeight: 500, whiteSpace: 'nowrap' }}><span aria-hidden="true" style={{ fontSize: 9, marginRight: 5 }}>{glyph}</span>{c.verdict_word}</span>
      {line ? <span style={{ fontSize: 12.5, color: SA.soft }}>{c.verdict_line}{c.verdict_basis ? ` · ${c.verdict_basis}` : ''}</span> : c.verdict_basis && <span style={{ fontSize: 11.5, color: SA.muted }}>{c.verdict_basis}</span>}
    </span>
  );
}
