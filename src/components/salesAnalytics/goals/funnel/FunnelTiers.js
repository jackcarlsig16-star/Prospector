import { SA } from '../../theme';
import { labelStyle, numStyle } from '../goalsUi';
import StatusPill from '../../../../ui/StatusPill';
import { num, ruleText, typedText, observedText } from './funnelText';

// audience-funnel-v1 T3 on the page: the likelihood tiers, read-only. Three numbers that never share a column: the
// likelihood an owner TYPED, the rate OBSERVED (clients of the companies that reached the tier, always with its base)
// and the MODEL (typed × the companies standing in the tier). Until a likelihood is typed its cell says so and no
// model is shown. The owner edits tiers in Settings › Funnel model.
const th = { ...labelStyle, textAlign: 'left', padding: '8px 10px', whiteSpace: 'nowrap' };
const td = { padding: '8px 10px', borderTop: `1px solid ${SA.track}`, fontSize: 13, color: SA.text, verticalAlign: 'top' };
export const NO_TIERS = 'No tiers yet, so no likelihood is shown. The workspace owner types them in Settings › Funnel model.';

export default function FunnelTiers({ tiers, narrow }) {
  if (!tiers.rows.length) return <span data-funnel-tiers-empty style={{ fontSize: 13, color: SA.muted }}>{NO_TIERS}</span>;
  const model = tiers.model;
  const cells = r => ({
    typed: <span data-tier-typed style={{ ...numStyle, color: r.typed.likelihood_pct == null ? SA.muted : SA.text }}>{typedText(r)}</span>,
    observed: <span data-tier-observed style={{ ...numStyle, color: SA.soft }}>{observedText(r)}</span>,
    model: r.model ? <span style={{ ...numStyle, color: SA.soft }}>{r.model.clients.toFixed(1)} clients · {num(r.model.audience)} audience</span> : <span style={{ color: SA.muted }}>—</span>,
    state: r.enabled ? null : <StatusPill status="off">Off</StatusPill>,
  });
  return (
    <div data-funnel-tiers style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      {narrow ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {tiers.rows.map(r => { const c = cells(r); return (
            <li key={r.id} data-tier={r.tier} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><b style={{ fontWeight: 600, color: SA.text }}>{r.tier}</b>{c.state}</span>
              <span style={{ color: SA.muted, overflowWrap: 'anywhere' }}>{ruleText(r.rule)}</span>
              <span style={{ color: SA.soft }}>{num(r.companies)} companies · typed {c.typed} · observed {c.observed}</span>
              {r.model && <span style={{ color: SA.soft }}>{r.model.label}: {c.model}</span>}
            </li>
          ); })}
        </ul>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Tier', 'Rule', 'Companies', 'Typed likelihood', 'Observed (clients of base)', 'Model (typed tiers)'].map(h => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {tiers.rows.map(r => { const c = cells(r); return (
                <tr key={r.id} data-tier={r.tier}>
                  <td style={{ ...td, fontWeight: 600 }}><span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{r.tier}{c.state}</span></td>
                  <td style={{ ...td, color: SA.soft, minWidth: 160, overflowWrap: 'anywhere' }}>{ruleText(r.rule)}</td>
                  <td style={{ ...td, ...numStyle }}>{num(r.companies)}</td>
                  <td style={td}>{c.typed}</td>
                  <td style={td}>{c.observed}</td>
                  <td style={td}>{c.model}</td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
      )}
      <span style={{ fontSize: 12, color: SA.muted }}>
        Typed likelihoods are assumptions the owners entered. Observed = clients ÷ companies that reached the tier.
        {tiers.untiered ? ` ${num(tiers.untiered)} companies stand in no tier.` : ''}
        {model ? ` Expected clients ${model.clients.toFixed(1)} · expected audience ${num(model.audience)} — ${model.label}${model.audience_unknown ? `, ${num(model.audience_unknown)} with unknown headcount left out` : ''}.` : ' No model is shown until a likelihood is typed.'}
      </span>
    </div>
  );
}
