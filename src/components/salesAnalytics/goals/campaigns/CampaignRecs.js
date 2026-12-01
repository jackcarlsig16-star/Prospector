import { useState, useEffect } from 'react';
import { SA } from '../../theme';
import { goalsApi, TODOS_CHANGED } from '../goalsApi';
import { ErrorNote } from '../goalsUi';
import { MeasureTag, lbl, note, rule } from '../plan/PlanParts';

// campaign-tracking-v1 K5 / K6 - "Next campaigns · suggested": the server's ranked rules, each row with the rule that
// fired, its reason in counts with their bases, and the plan line it would serve. Nothing here creates a campaign:
// "Draft a brief" copies the server's text, "Plan it" asks the server for one to-do on that plan line. Used on
// Pipeline › Campaigns (it reads the list itself; the first rows show, the rest behind "Show all", so the campaign list
// stays in view) and in the Plan's goal band (rows handed in, already narrowed).
const FIRST = 2;
const linkBtn = { background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 12.5, whiteSpace: 'nowrap' };

export default function CampaignRecs({ businessId, canEdit, rows = null, title = 'Next campaigns · suggested', bare = false }) {
  const [own, setOwn] = useState(null);
  const [buckets, setBuckets] = useState(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState(null);
  const [busy, setBusy] = useState(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (rows) return undefined;
    let on = true;
    goalsApi.campaignRecommendations(businessId).then(d => { if (!on) return; setOwn(d.recommendations); setBuckets(d.buckets || null); }).catch(e => on && setError(e.message));
    return () => { on = false; };
  }, [businessId, rows]);
  const list = rows || own;
  const key = r => `${r.rule}:${r.vertical || ''}:${r.numbers?.campaign_id || ''}`;
  const copy = async r => {
    try { await navigator.clipboard.writeText(r.brief); setSaid({ key: key(r), text: 'Brief copied. Paste it into Claude.' }); }
    catch { setSaid({ key: key(r), text: 'The browser blocked the copy.' }); }
  };
  const plan = async r => {
    setBusy(key(r)); setError('');
    try {
      const d = await goalsApi.planRecommendation(businessId, { rule: r.rule, vertical: r.vertical || null, campaign_id: r.numbers?.campaign_id || null });
      window.dispatchEvent(new Event(TODOS_CHANGED));
      setSaid({ key: key(r), text: `Added to Today: “${d.todo.text}”${d.serves ? `, counting toward ${d.serves.name}` : ''}.` });
    } catch (e) { setError(e.message); } finally { setBusy(null); }
  };

  const body = error && !list ? <ErrorNote message={error} /> : !list ? <span style={note}>Reading the rules…</span> : list.length === 0 ? <span data-campaign-recs-empty style={note}>No rule fires on today’s rows, so nothing is suggested.</span> : (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
      {(bare || all ? list : list.slice(0, FIRST)).map((r, i) => (
        <li key={key(r)} data-campaign-rec={r.rule} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 0', borderTop: i ? rule : 0 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ fontWeight: 600, fontSize: 13.5, color: SA.text }}>{r.suggestion}</b>
            <MeasureTag>{r.rule} · {r.rule_word}</MeasureTag>
          </div>
          <span data-campaign-rec-why style={{ fontSize: 13, lineHeight: 1.5, color: SA.soft }}>{r.why}</span>
          <div style={{ display: 'flex', gap: '4px 14px', alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, color: SA.muted }}>
            <span data-campaign-rec-serves>{r.serves ? <>Would serve <span style={{ color: SA.text }}>{r.serves.name}</span></> : 'Serves no plan line by name'}</span>
            <button type="button" style={{ ...linkBtn, minHeight: 24 }} onClick={() => copy(r)} aria-label={`Draft a brief for Claude: ${r.suggestion}`}>Draft a brief</button>
            {canEdit && !r.too_few && !r.no_signal && <button type="button" style={{ ...linkBtn, minHeight: 24 }} disabled={busy === key(r)} onClick={() => plan(r)} aria-label={`Plan it: ${r.suggestion}`}>{busy === key(r) ? 'Planning…' : 'Plan it'}</button>}
            {said?.key === key(r) && <span role="status" style={{ color: SA.text }}>{said.text}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
  if (bare) return <div data-campaign-recs style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={lbl}>{title}</span>{error && list && <ErrorNote message={error} />}{body}</div>;
  return (
    <section data-campaign-recs aria-label="Next campaigns, suggested" style={{ background: SA.surface, border: `1px solid ${SA.border}`, borderRadius: 14, padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 600, fontSize: 15, color: SA.text }}>{title}</span>
        <span style={note}>Ranked by rule, each with the counts that fired it. Nothing is created in Apollo.</span>
      </div>
      {error && list && <ErrorNote message={error} />}
      {body}
      {list?.length > FIRST && <button type="button" aria-expanded={all} onClick={() => setAll(v => !v)} style={{ ...linkBtn, alignSelf: 'flex-start', minHeight: 28 }}>{all ? 'Show fewer' : `Show all ${list.length} suggestions`}</button>}
      {buckets && (
        <div data-campaign-buckets style={{ borderTop: rule, paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={lbl}>R6 · bucket score · the plan’s share plus the evidence bonus</span>
          {!buckets.set ? <span data-campaign-buckets-unset style={note}>{buckets.note}</span> : buckets.rows.length === 0 ? <span style={note}>No vertical line with a target sits under a company-wide line with one, so nothing is scored.</span> : (
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {buckets.rows.map(r => <li key={r.serves.id} data-campaign-bucket={r.vertical} style={{ fontSize: 13, lineHeight: 1.5, color: SA.soft }}><b style={{ fontWeight: 600, color: SA.text }}>{r.vertical_word}</b> · {r.why} · <span data-campaign-bucket-parent>{r.share_of}</span> · {r.suggestion}</li>)}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
