import { useState, useEffect, useCallback } from 'react';
import { SA } from '../theme';
import { goalsApi } from './goalsApi';
import { labelStyle } from './goalsUi';
import { md } from './plan/planText';

// campaign-tracking-v1 Stage 2b K3c - a meeting's SOURCE beside the meeting line, wherever a meeting is shown (the
// funnel's Meeting drill-down, the Calls tab, the company window): "source: visitor · derived" until a member types
// one of the six, then "typed: referral". A change is plan -> the confirm line -> act -> Undo (GET / POST
// goals/meeting-sources); empty gives the meeting back to the derived engine. Nothing here decides a source.
export function useMeetingSources(businessId, on = true) {
  const [data, setData] = useState(null);
  const load = useCallback(() => goalsApi.meetingSources(businessId).then(setData).catch(() => setData(null)), [businessId]);
  useEffect(() => { if (on) load(); }, [on, load]);
  return { data, reload: load };
}
export const meetingsOf = (data, row) => (data?.meetings || []).filter(m => m.company.type === row.type && String(m.company.id) === String(row.id));
const link = { background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 12.5 };

export function MeetingSourceLines({ businessId, data, meetings, canEdit, onChanged }) {
  const [plan, setPlan] = useState(null);
  const [said, setSaid] = useState(null);
  const [busy, setBusy] = useState(false);
  const keyOf = m => `${m.meeting_table}:${m.meeting_id}`;
  const run = async fn => { setBusy(true); try { await fn(); } catch (e) { setSaid({ text: e.message }); setPlan(null); } finally { setBusy(false); } };
  const ask = (m, source) => run(async () => { setSaid(null); const p = await goalsApi.planMeetingSource(businessId, { meeting_table: m.meeting_table, meeting_id: m.meeting_id, source: source || null }); setPlan(p.unchanged ? null : { key: keyOf(m), ...p }); });
  const confirm = () => run(async () => { const r = await goalsApi.actMeetingSource(businessId, plan.confirm); const key = plan.key; setPlan(null); await onChanged(); setSaid({ key, text: 'Source saved.', undo: r.event?.id || null }); });
  const undo = () => run(async () => { await goalsApi.undoMeetingSource(businessId, said.undo); const key = said.key; await onChanged(); setSaid({ key, text: 'Taken back.' }); });
  return (
    <ul data-meeting-sources style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      {meetings.map(m => (
        <li key={keyOf(m)} data-meeting-source={keyOf(m)} style={{ display: 'flex', gap: '4px 8px', alignItems: 'center', flexWrap: 'wrap', fontSize: 13, color: SA.soft }}>
          <span>{m.where}{m.day ? ` · ${md(m.day)}` : ' · no date'} · <span data-meeting-says style={{ color: SA.text }}>{m.says}</span>{m.typed && m.typed_by ? ` · ${m.typed_by}` : ''}</span>
          {canEdit && (
            <select aria-label={`Source of the ${m.where}${m.day ? ` of ${md(m.day)}` : ''} with ${m.company.name}`} className="ui-input ui-input--sm" disabled={busy} value={m.typed ? m.source : ''} onChange={e => ask(m, e.target.value)} style={{ width: 'auto', maxWidth: '100%' }}>
              <option value="">{m.derived ? `${data.source_words[m.derived]} (derived)` : 'None (derived)'}</option>
              {data.sources.map(s => <option key={s} value={s}>{data.source_words[s]}</option>)}
            </select>
          )}
          {plan?.key === keyOf(m) && (
            <span data-meeting-confirm role="group" aria-label="Confirm the source" style={{ display: 'inline-flex', gap: 8, alignItems: 'center', color: SA.text }}>
              {plan.from.says} → {plan.to.says}
              <button type="button" style={link} disabled={busy} onClick={confirm}>Confirm</button>
              <button type="button" style={{ ...link, color: SA.muted }} disabled={busy} onClick={() => setPlan(null)}>Cancel</button>
            </span>
          )}
          {said && (said.key === keyOf(m) || (!said.key && meetings[0] === m)) && <span role="status" style={{ color: SA.text }}>{said.text} {said.undo && <button type="button" style={link} disabled={busy} onClick={undo}>Undo</button>}</span>}
        </li>
      ))}
    </ul>
  );
}

// One company's meetings with their sources. shared = { data, reload } from a list that already read them (the Calls
// tab, the drill-down); without it the line reads them itself. Says nothing for a company with no counted meeting.
export default function MeetingSourceFact({ businessId, row, canEdit, shared = null, label = true }) {
  const own = useMeetingSources(businessId, !shared);
  const src = shared || own, meetings = meetingsOf(src.data, row);
  if (!meetings.length) return null;
  return (
    <div data-meeting-source-fact={meetings.length} style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', fontSize: 13, color: SA.muted }}>
      {label && <span style={labelStyle}>Meetings · {meetings.length}</span>}
      <MeetingSourceLines businessId={businessId} data={src.data} meetings={meetings} canEdit={canEdit} onChanged={src.reload} />
    </div>
  );
}
