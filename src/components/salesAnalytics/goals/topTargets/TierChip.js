import { ALWAYS_ON_TAG } from '../../../../utils/visitorMetrics';
// qualification-score-v1 D6 - the qualification tier as one chip: the letter is always shown, so "Hot" never reads as
// the intent band. The hover says why (the gate reason, or the four parts); always-on sits beside it as a flag.
export const TIER_WORD = { A: 'A · Hot', B: 'B · Qualified', C: 'C · Watch', NQ: 'NQ' };
export const TIER_ORDER = ['A', 'B', 'C', 'NQ'];
const TONE = { A: 'var(--sa-accent)', B: 'var(--sa-text)', C: 'var(--sa-soft)', NQ: 'var(--sa-muted)' };

// 956,000 -> "956K", 3,400,000 -> "3.4M"; never a bare "(n)" (the scrubber reads digit runs as phone numbers).
export const livesWord = n => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n || 0));

export default function TierChip({ qual, short = false }) {
  if (!qual) return <span data-tier="none" style={{ color: 'var(--sa-muted)', fontSize: 12 }}>—</span>;
  const tone = TONE[qual.tier] || 'var(--sa-muted)';
  return (
    <span data-tier={qual.tier} style={{ display: 'inline-flex', alignItems: 'center', gap: '2px 6px', flexWrap: 'wrap', whiteSpace: 'nowrap', maxWidth: '100%' }}>
      <span title={qual.why || undefined} aria-label={`Tier ${TIER_WORD[qual.tier]}${qual.why ? `: ${qual.why}` : ''}`} role="img"
        style={{ display: 'inline-flex', alignItems: 'center', height: 22, padding: '0 8px', borderRadius: 999, border: `1px solid ${tone}`, color: tone, fontSize: 12, fontWeight: 600, boxSizing: 'border-box' }}>
        {short ? qual.tier : TIER_WORD[qual.tier]}
      </span>
      {qual.always_on && <span data-always-on title="A page view in every week since tracking began and no decision maker identified yet - the next task is to find the buyer" style={{ fontSize: 11, color: 'var(--sa-muted)', whiteSpace: 'normal' }}>{ALWAYS_ON_TAG}</span>}
    </span>
  );
}
