import { useState, useEffect } from 'react';
import { SA } from '../theme';
import { goalsApi } from './goalsApi';
import { labelStyle } from './goalsUi';
import { md } from './plan/planText';

// campaign-tracking-v1 K4d - the company window's "Campaigns · n" line: the sequences this company was in, each with
// its first and last email of that sequence (GET goals/campaigns/company - the Funnel's own join decides "in it").
// Says nothing until it is read, nothing when the read fails, and nothing for a company in no sequence (the window
// shows no empty line).
const range = c => (c.first_email_on === c.last_email_on ? md(c.first_email_on) : `${md(c.first_email_on)} – ${md(c.last_email_on)}`);

export default function CampaignsFact({ businessId, row }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    let on = true;
    setList(null);
    goalsApi.companyCampaigns(businessId, row.type, row.id).then(l => on && setList(l)).catch(() => on && setList(null));
    return () => { on = false; };
  }, [businessId, row.type, row.id]);
  if (!list?.length) return null;
  return (
    <div data-campaigns-fact={list.length} style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', fontSize: 13, color: SA.muted }}>
      <span style={labelStyle}>Campaigns · {list.length}</span>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        {list.map(c => <li key={c.id}><span style={{ color: SA.text, fontWeight: 500 }}>{c.name}</span> · {c.status}{c.archived ? ' · archived' : ''} · {range(c)} · {c.people_emailed} {c.people_emailed === 1 ? 'person' : 'people'} emailed</li>)}
      </ul>
    </div>
  );
}
