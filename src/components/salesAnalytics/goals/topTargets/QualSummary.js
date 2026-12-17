import { useState, useEffect } from 'react';
import { goalsApi } from '../goalsApi';
import { TIER_WORD, TIER_ORDER, livesWord } from './TierChip';

// qualification-score-v1 D6 / D7 - the numbers Seif reads, over the whole book (every visiting company, record or not):
// "Qualified (A+B): n companies · lives", the tier table with NQ by reason, and the Qualification CSV. Lives sum real
// headcounts only and say how many companies have one; nothing here is a constant.
const REASON_SHORT = { non_us: 'non-US', partner_kind: 'partner track', upside: 'Upside', under_500: 'under 500', under_20: 'under 20', size_unknown: 'size unknown', country_unknown: 'country unknown', low_intent: '0–1 points' };
const lives = t => `${livesWord(t.lives)} lives${t.known < t.companies ? ` (known for ${t.known} of ${t.companies})` : ''}`;

export default function QualSummary({ businessId, phone }) {
  const [sum, setSum] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    goalsApi.qualification(businessId).then(d => alive && setSum(d)).catch(() => alive && setSum(null));
    return () => { alive = false; };
  }, [businessId]);
  if (!sum || !sum.companies) return null;
  const nq = Object.entries(sum.nq_reasons || {}).filter(([, n]) => n > 0).map(([r, n]) => `${REASON_SHORT[r] || r} ${n}`).join(' · ');
  return (
    <div data-qual-summary className="tt-card" style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5, color: 'var(--sa-soft)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span data-qualified-line><b style={{ color: 'var(--sa-text)', fontWeight: 600 }}>Qualified (A+B): <span className="tt-num">{sum.qualified.companies}</span> companies</b> · <span className="tt-num">{lives(sum.qualified)}</span></span>
        <span style={{ color: 'var(--sa-muted)' }}>of {sum.companies} visiting companies{sum.always_on ? ` · ${sum.always_on} always-on` : ''}</span>
        <span style={{ marginLeft: phone ? 0 : 'auto', display: 'inline-flex', gap: 12 }}>
          <button type="button" className="tt-link" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Hide tiers' : 'Tiers'}</button>
          <a className="tt-link" href={goalsApi.qualificationCsvUrl(businessId)} target="_blank" rel="noreferrer">Qualification CSV</a>
        </span>
      </div>
      {open && (
        <table data-tier-table style={{ tableLayout: 'auto', width: phone ? '100%' : 'auto', fontSize: 12.5 }}>
          <thead><tr><th scope="col"><span className="tt-lbl">Tier</span></th><th scope="col"><span className="tt-lbl">Companies</span></th><th scope="col"><span className="tt-lbl">Lives</span></th></tr></thead>
          <tbody>
            {TIER_ORDER.map(t => (
              <tr key={t} data-tier-row={t}>
                <td style={{ height: 30, color: 'var(--sa-text)' }}>{TIER_WORD[t]}</td>
                <td className="tt-num" style={{ height: 30 }}>{sum.tiers[t].companies}</td>
                <td className="tt-num" style={{ height: 30, whiteSpace: phone ? 'normal' : 'nowrap' }}>{lives(sum.tiers[t])}</td>
              </tr>
            ))}
          </tbody>
          {nq && <caption style={{ captionSide: 'bottom', textAlign: 'left', paddingTop: 6, color: 'var(--sa-muted)' }}>NQ by reason: {nq}</caption>}
        </table>
      )}
    </div>
  );
}
