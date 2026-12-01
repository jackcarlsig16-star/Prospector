import { SA } from '../../theme';
import { numStyle } from '../goalsUi';
import { MeasureTag, lbl, note, rule } from '../plan/PlanParts';
import { num } from '../plan/planText';
import { StatusPill } from './campaignParts';
import CampaignRecs from './CampaignRecs';

// campaign-tracking-v1 K4b - under a company goal on the Plan: "Campaigns moving this · n" (GET goals/campaigns/plan -
// the campaigns a member linked to the line or to a vertical line under it, then the live ones the to-dos' rule
// matches), each with delivered, replies and meetings as the server words them, and the suggestions that would serve
// the line. band = { campaigns, recommendations } for this goal; undefined while it is being read.
const count = w => `${num(w.n)}${w.base ? ` ${w.base}` : ''}`;

export default function PlanCampaigns({ businessId, band, canEdit, onNav }) {
  if (!band) return <span data-plan-campaigns="loading" style={note}>Reading the campaigns…</span>;
  const list = band.campaigns;
  return (
    <div data-plan-campaigns={list.length} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={lbl}>Campaigns moving this · {num(list.length)}</span>
        <button type="button" onClick={() => onNav('pipeline', 'campaigns')} style={{ background: 'none', border: 0, padding: 0, color: SA.link, fontSize: 12.5, cursor: 'pointer', font: 'inherit' }}>Open Campaigns ▸</button>
      </div>
      {list.length === 0 ? <span style={note}>No campaign is linked to this line, and no live campaign matches it by rule.</span> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {list.map((c, i) => (
            <li key={c.id} data-plan-campaign={c.via} style={{ display: 'flex', alignItems: 'center', gap: '4px 12px', flexWrap: 'wrap', minHeight: 36, padding: '4px 0', borderTop: i ? rule : 0, fontSize: 13, color: SA.soft }}>
              <span style={{ color: SA.text, fontWeight: 500, flex: '1 1 220px', minWidth: 0 }}>{c.name}</span>
              <StatusPill status={c.status} />
              <MeasureTag>{c.via === 'linked' ? `Linked${c.line ? ` · ${c.line.name}` : ''}` : 'By rule'}</MeasureTag>
              <span style={numStyle}>{num(c.delivered)} delivered · replies {count(c.replies)} · meetings {count(c.meetings)}</span>
              {c.partial && <span style={{ fontSize: 11.5, color: SA.warn }}>{c.replies.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {band.recommendations.length > 0 && <CampaignRecs bare businessId={businessId} canEdit={canEdit} rows={band.recommendations} title="Next campaigns · suggested for this line" />}
    </div>
  );
}
