import { useState, useEffect, useCallback } from 'react';
import { SA } from '../../theme';
import { goalsApi, OPEN_PIPELINE_RECORD } from '../goalsApi';
import { numStyle, inputStyle, ErrorNote } from '../goalsUi';
import SidePanel from '../../SidePanel';
import Button from '../../../../ui/Button';
import { MeasureTag, Gap, lbl, note, rule } from '../plan/PlanParts';
import { num, md } from '../plan/planText';
import { StatusPill, Verdict, VIA_WORD, KIND_WORD, peopleWord } from './campaignParts';

// campaign-tracking-v1 K4a - one campaign's drawer, read by GET goals/campaigns/:id: its numbers as the server words
// them (a count beside its base; a partial campaign says so ONCE, in the banner, and its tiles print the count and a
// dash), the weekly sends, the shape, the
// fields a member types (each write is one event with Undo; empty hands the field back to the derivation), the plan
// line it counts toward, the per-step counts and who sent it (members by the mailbox map - never a mailbox), and its
// companies with each one's funnel row. No number is computed here.
const METRICS = [['human_opens', 'Human opens'], ['human_clicks', 'Clicks'], ['replies', 'Replies'], ['visited', 'Visited after'], ['returned', 'Came back']];
const STEPS_OF = [['visited', 'visited after'], ['returned', 'came back'], ['replied', 'replied'], ['meeting', 'meeting'], ['client', 'client']];
const CHANGE = { create: 'filed the campaign', sync: 'refreshed it from the data', vertical: 'set the vertical', kind: 'set the kind', owner: 'set the owner', angle: 'wrote the angle', goal: 'set what it counts toward', status: 'set the status', note: 'wrote the note', undo: 'took a change back', archive: 'archived it', restore: 'restored it' };
const ACCOUNTS_SHOWN = 25;
const field = { ...inputStyle, height: 34, fontSize: 13, width: '100%', minWidth: 0 };
const linkBtn = { background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 12.5 };
const h = { ...lbl, margin: 0 };
const pct = r => (r == null ? '—' : `${(r * 100).toFixed(1)}%`);
const openRecord = a => window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${a.type}-${a.id}` } }));

function Tile({ label, value, under }) {
  return (
    <div style={{ background: SA.inset, border: `1px solid ${SA.border}`, borderRadius: 10, padding: '8px 10px', minWidth: 0 }}>
      <div style={{ ...lbl, fontSize: 9.5 }}>{label}</div>
      <div style={{ ...numStyle, fontSize: 17, fontWeight: 600, color: SA.text }}>{value}</div>
      {under && <div style={{ fontSize: 11.5, lineHeight: 1.35, color: SA.muted }}>{under}</div>}
    </div>
  );
}

function Weekly({ weekly }) {
  if (!weekly.length) return <span style={note}>No daily count is stored for it.</span>;
  const max = Math.max(1, ...weekly.map(w => w.delivered));
  return (
    <div>
      <div role="img" aria-label={`Delivered per week: ${weekly.map(w => `${md(w.week_start)} ${num(w.delivered)}`).join(', ')}`} style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 48 }}>
        {weekly.map(w => <i key={w.week_start} title={`Week of ${md(w.week_start)}: ${num(w.delivered)} delivered`} style={{ flex: 1, maxWidth: 28, height: Math.max(2, Math.round((48 * w.delivered) / max)), background: SA.soft, borderRadius: 2 }} />)}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', ...note, fontSize: 11.5, marginTop: 4 }}><span>week of {md(weekly[0].week_start)}</span><span>most in a week {num(max)}</span><span>week of {md(weekly[weekly.length - 1].week_start)}</span></div>
    </div>
  );
}

export default function CampaignDrawer({ businessId, id, canEdit, members, options, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [lines, setLines] = useState([]);
  const [error, setError] = useState('');
  const [said, setSaid] = useState(null);
  const [busy, setBusy] = useState(false);
  const [angle, setAngle] = useState('');
  const [memo, setMemo] = useState('');
  const [all, setAll] = useState(false);
  const load = useCallback(() => goalsApi.campaign(businessId, id).then(d => { setData(d); setAngle(d.campaign.angle || ''); setMemo(d.campaign.note || ''); }).catch(e => setError(e.message)), [businessId, id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { let on = true; goalsApi.planLines(businessId).then(l => on && setLines(l)).catch(() => on && setLines([])); return () => { on = false; }; }, [businessId]);

  const run = async (fn, done) => {
    setBusy(true); setError(''); setSaid(null);
    try { const r = await fn(); await load(); onChanged(); setSaid(done(r)); }
    catch (e) { setError(e.message); if (e.status === 409) load(); }
    finally { setBusy(false); }
  };
  const save = (body, what) => run(() => goalsApi.updateCampaign(businessId, id, { ...body, expect_updated_at: data.campaign.updated_at }), r => (r.unchanged ? { text: 'Nothing changed.' } : { text: `${what} saved.`, undo: r.events.length === 1 ? r.events[0].id : null }));
  const undo = eventId => run(() => goalsApi.undoCampaignEvent(businessId, eventId), () => ({ text: 'Taken back.' }));
  const archive = () => run(() => goalsApi.archiveCampaign(businessId, id), () => ({ text: 'Archived. It keeps its history.', restore: true }));
  const restore = () => run(() => goalsApi.restoreCampaign(businessId, id), () => ({ text: 'Restored.' }));

  if (!data) return <SidePanel label="Campaign" onClose={onClose} width={620}>{error ? <ErrorNote message={error} /> : <span style={note}>Loading the campaign…</span>}</SidePanel>;
  // A draft has no number: its filing, what Apollo says of it, and its changes.
  if (data.draft) {
    const dft = data.campaign;
    return (
      <SidePanel label={`Draft ${dft.name}`} onClose={onClose} width={620}>
        <div data-campaign-drawer={dft.id} data-campaign-draft-drawer style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: SA.text, overflowWrap: 'anywhere' }}>{dft.name}</h2>
            <Button size="sm" onClick={onClose}>Close</Button>
          </div>
          <Verdict c={dft} line />
          {dft.archived_in_apollo && <div data-campaign-archived-note style={{ ...note, color: SA.warn }}>Archived in Apollo {md(dft.archived_at.slice(0, 10))}. Restored in Apollo, it comes back with the next sync.</div>}
          <span style={{ fontSize: 13, lineHeight: 1.6, color: SA.soft }}>Built, not sent{dft.built_on ? ` · built ${md(dft.built_on)}` : ''}{dft.steps ? ` · ${num(dft.steps)} step${dft.steps === 1 ? '' : 's'}` : ''} · Apollo says {dft.active_in_apollo ? 'active' : 'inactive'} · {dft.vertical_word || 'vertical unclassified'}{dft.engine_word ? ` · ${dft.engine_word}` : ''}{dft.bucket_code ? ` · ${dft.bucket_code}` : ''}</span>
          <span style={note}>{dft.vertical_via ? `Vertical ${VIA_WORD[dft.vertical_via]}.` : 'Its name says no vertical and it has no company yet.'} It has no number and stands in no rate; its first send makes it a campaign on the next sync.</span>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, ...note }}>{data.events.slice(0, 6).map(e => <li key={e.id}>{md(e.at.slice(0, 10))} · {e.by} · {CHANGE[e.kind] || e.kind}</li>)}</ul>
        </div>
      </SidePanel>
    );
  }
  const c = data.campaign, m = c.metrics, w = c.words;
  const shape = [c.shape.steps ? `${num(c.shape.steps)} step${c.shape.steps === 1 ? '' : 's'}` : 'steps not read', c.shape.days_between_steps != null ? `${num(c.shape.days_between_steps)} days between steps` : null,
    data.senders.length ? `sent by ${data.senders.join(', ')}` : 'no mapped sender', c.angle ? `angle: ${c.angle}` : 'no angle written', c.vertical_word || 'vertical unclassified', c.kind ? KIND_WORD[c.kind] : 'no kind'].filter(Boolean).join(' · ');
  const shown = all ? data.accounts : data.accounts.slice(0, ACCOUNTS_SHOWN);
  const select = (label, value, opts, onPick) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <span style={h}>{label}</span>
      <select aria-label={label} value={value} disabled={busy || !canEdit} onChange={e => onPick(e.target.value || null)} style={field}>{opts.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </label>
  );
  const derived = word => ({ value: '', label: word });
  const th = { ...lbl, textAlign: 'left', padding: '6px 8px 6px 0', borderBottom: `1px solid ${SA.border}`, whiteSpace: 'nowrap' }, td = { fontSize: 12.5, color: SA.soft, padding: '6px 8px 6px 0', borderBottom: rule, verticalAlign: 'top' };

  return (
    <SidePanel label={`Campaign ${c.name}`} onClose={onClose} width={620}>
      <div data-campaign-drawer={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: SA.text, overflowWrap: 'anywhere' }}>{c.name}</h2>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
              <StatusPill status={c.status} />
              {c.vertical_word ? <MeasureTag>{c.vertical_word}</MeasureTag> : <Gap kind="no_vertical">Vertical unclassified</Gap>}
              {c.engine_word && <MeasureTag>{c.engine_word}</MeasureTag>}
              <span style={note}>{c.started_on ? `first send ${md(c.started_on)}` : 'no send stored'}{c.last_sent_on ? ` · last send ${md(c.last_sent_on)}` : ''}{c.owner ? ` · ${c.owner.name}` : ''}</span>
            </div>
          </div>
          <Button size="sm" onClick={onClose}>Close</Button>
        </div>
        {said && <div role="status" data-campaign-said style={{ fontSize: 13, color: SA.text, display: 'flex', gap: 12, alignItems: 'center', background: SA.surface2, border: `1px solid ${SA.border}`, borderRadius: 8, padding: '8px 12px' }}>{said.text}{said.undo && <button type="button" style={linkBtn} onClick={() => undo(said.undo)}>Undo</button>}{said.restore && <button type="button" style={linkBtn} onClick={restore}>Undo</button>}</div>}
        {error && <ErrorNote message={error} />}
        {c.archived_at && (c.archived_in_apollo
          ? <div data-campaign-archived-note style={{ ...note, color: SA.warn }}>Archived in Apollo {md(c.archived_at.slice(0, 10))}. Restored in Apollo, it comes back with the next sync.</div>
          : <div style={{ ...note, color: SA.warn }}>Archived {md(c.archived_at.slice(0, 10))}. {canEdit && <button type="button" style={linkBtn} onClick={restore}>Restore</button>}</div>)}

        <section aria-label="Verdict" data-campaign-verdict-line style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h3 style={h}>Verdict · counted in contacts</h3>
          <Verdict c={c} line />
        </section>

        <section aria-label="Numbers" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={h}>Numbers · the Funnel’s reads for this sequence</h3>
          {c.partial && <div data-campaign-partial style={{ fontSize: 12.5, lineHeight: 1.5, color: SA.warn, border: `1px dashed ${SA.warn}`, borderRadius: 8, padding: '8px 10px' }}>{w.replies.note} · {w.partial_base}. {data.partial_note}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(128px, 1fr))', gap: 8 }}>
            <Tile label="Companies" value={num(m.accounts)} under={`${peopleWord(m.people)} emailed`} />
            <Tile label="Delivered" value={num(m.delivered)} under={c.partial ? 'the daily count' : null} />
            {METRICS.map(([key, label]) => <Tile key={key} label={label} value={num(w[key].n)} under={w[key].base || '—'} />)}
          </div>
          <h3 style={{ ...h, marginTop: 4 }}>Credited to this campaign · each outcome counts once</h3>
          <div data-campaign-credit style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(128px, 1fr))', gap: 8 }}>
            <Tile label="Meetings" value={num(m.meetings.n)} under={`it touched ${num(m.touched.meetings)}`} />
            <Tile label="Opportunities" value={num(m.opportunities.n)} />
            <Tile label="Clients signed" value={num(m.clients.n)} under={`it touched ${num(m.touched.clients)}${m.verbal_yes ? ` · + ${num(m.verbal_yes)} verbal yes` : ''}`} />
          </div>
          <span data-campaign-credit-words style={note}>The last delivered email inside the {data.credit_words}.</span>
          <div data-campaign-delivery style={{ fontSize: 13, color: SA.soft }}><span style={h}>Delivery</span> <span style={{ ...numStyle, color: SA.text, marginLeft: 6 }}>{c.delivery.words}</span></div>
          <div data-campaign-audience style={{ fontSize: 13, color: SA.soft }}><span style={h}>Audience reached</span> <span style={{ ...numStyle, color: SA.text, marginLeft: 6 }}>{w.audience}</span></div>
        </section>

        <section aria-label="Sends per week" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={h}>Delivered per week</h3>
          <Weekly weekly={data.weekly} />
        </section>

        <section aria-label="Shape" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h3 style={h}>Shape</h3>
          <span data-campaign-shape style={{ fontSize: 13, lineHeight: 1.5, color: SA.soft }}>{shape}</span>
        </section>

        <section aria-label="Typed fields" data-campaign-fields style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: rule, paddingTop: 14 }}>
          <h3 style={h}>{canEdit ? 'Typed by a member · a typed value wins over every sync' : 'Fields'}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
            {select('Vertical', c.vertical_typed ? c.vertical : '', [derived(c.vertical_typed ? 'Back to derived' : c.vertical_word ? `Derived · ${c.vertical_word}` : 'Derived · unclassified'), ...Object.entries(options.vertical_words).map(([value, label]) => ({ value, label }))], v => save({ vertical: v }, 'Vertical'))}
            {select('Kind', c.kind_typed ? c.kind : '', [derived(c.kind_typed ? 'Back to derived' : c.kind ? `Derived · ${KIND_WORD[c.kind]}` : 'Derived · none'), ...options.kinds.map(k => ({ value: k, label: KIND_WORD[k] }))], v => save({ kind: v }, 'Kind'))}
            {select('Owner', c.owner_typed ? c.owner?.id || '' : '', [derived(c.owner_typed ? 'Back to the mailbox map' : c.owner ? `By mailbox · ${c.owner.name}` : 'By mailbox · none'), ...members.map(mem => ({ value: mem.user_id, label: mem.name.split(' ')[0] }))], v => save({ owner_user_id: v }, 'Owner'))}
            {select('Status', c.status_typed ? c.status : '', [derived(c.status_typed ? 'Back to derived' : `Derived · ${c.status}`), ...options.statuses.map(s => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))], v => save({ status: v }, 'Status'))}
          </div>
          <span data-campaign-via style={note}>{c.vertical_via ? `Vertical ${VIA_WORD[c.vertical_via]}.` : 'No rule names a vertical for it: fewer than half its companies share one and its name says none.'}</span>
          {select('Counts toward', c.goal_id || '', [{ value: '', label: 'No plan line' }, ...lines.map(l => ({ value: l.id, label: `${l.year} · ${l.name}${l.vertical_word ? ` · ${l.vertical_word}` : ''}` }))], v => save({ goal_id: v }, 'Counts toward'))}
          {canEdit ? (
            <>
              <form onSubmit={e => { e.preventDefault(); save({ angle: angle.trim() || null }, 'Angle'); }} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}><span style={h}>Angle</span><input aria-label="Angle" value={angle} maxLength={140} onChange={e => setAngle(e.target.value)} placeholder="What this campaign leads with" style={field} /></label>
                <Button size="sm" type="submit" disabled={busy || angle.trim() === (c.angle || '')}>Save</Button>
              </form>
              <form onSubmit={e => { e.preventDefault(); save({ note: memo.trim() || null }, 'Note'); }} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}><span style={h}>Note</span><input aria-label="Note" value={memo} maxLength={300} onChange={e => setMemo(e.target.value)} style={field} /></label>
                <Button size="sm" type="submit" disabled={busy || memo.trim() === (c.note || '')}>Save</Button>
              </form>
            </>
          ) : <span style={note}>{c.angle ? `Angle: ${c.angle}` : 'No angle written.'}{c.note ? ` Note: ${c.note}` : ''}</span>}
        </section>

        <section aria-label="Steps" data-campaign-steps style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: rule, paddingTop: 14 }}>
          <h3 style={h}>Steps · from the daily counts</h3>
          <span data-campaign-senders style={note}>{data.senders.length ? `Sent by ${data.senders.join(', ')}` : 'No sender is in the mailbox map'}{data.unmapped_mailboxes ? ` · ${num(data.unmapped_mailboxes)} sending mailbox${data.unmapped_mailboxes === 1 ? ' is' : 'es are'} not in the mailbox map` : ''}.</span>
          {data.steps.length === 0 ? <span style={note}>No per-step count is stored for it.</span> : (
            <table style={{ borderCollapse: 'collapse', width: '100%' }}>
              <thead><tr>{['Step', 'Delivered', 'Opened', 'Replied', 'Open rate', 'Reply rate'].map((x, i) => <th key={x} scope="col" style={{ ...th, textAlign: i ? 'right' : 'left' }}>{x}</th>)}</tr></thead>
              <tbody>{data.steps.map(s => (
                <tr key={s.step}><th scope="row" style={{ ...td, textAlign: 'left', fontWeight: 500, color: SA.text }}>Step {s.step}</th>
                  {[num(s.delivered), num(s.opened), num(s.replied), pct(s.open_rate), pct(s.reply_rate)].map((v, i) => <td key={i} style={{ ...td, ...numStyle, textAlign: 'right' }}>{v}</td>)}</tr>
              ))}</tbody>
            </table>
          )}
        </section>

        <section aria-label="Companies" data-campaign-accounts style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: rule, paddingTop: 14 }}>
          <h3 style={h}>Companies · {num(data.accounts.length)}{c.partial ? ' a kept email names' : ''}</h3>
          {data.accounts.length === 0 ? <span style={note}>No company is tied to a kept email of this sequence.</span> : (
            <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed' }}>
              <thead><tr>{[['Company', '38%'], ['First email', '16%'], ['Employees', '16%'], ['After it', '30%']].map(([x, width]) => <th key={x} scope="col" style={{ ...th, width }}>{x}</th>)}</tr></thead>
              <tbody>{shown.map(a => (
                <tr key={a.key} data-campaign-account={a.key}>
                  <th scope="row" style={{ ...td, textAlign: 'left', fontWeight: 500, color: SA.text, overflowWrap: 'anywhere' }}>{['employer', 'target', 'partner'].includes(a.type) ? <button type="button" style={{ ...linkBtn, textAlign: 'left' }} onClick={() => openRecord(a)}>{a.name}</button> : a.name}{a.vertical_tier && <div data-campaign-account-tier style={{ fontSize: 11.5, fontWeight: 400, color: SA.muted }}>{a.vertical_tier}</div>}</th>
                  <td style={{ ...td, ...numStyle }}>{md(a.first_touch)}</td>
                  <td style={{ ...td, ...numStyle }}>{a.employees ? num(a.employees) : 'unknown'}{a.employees_note && <div style={{ fontSize: 11.5, color: SA.muted }}>{a.employees_note}</div>}</td>
                  <td style={td}>{STEPS_OF.filter(([key]) => a[key]).map(([, word]) => word).join(' · ') || 'nothing yet'}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {data.accounts.length > ACCOUNTS_SHOWN && <button type="button" style={{ ...linkBtn, alignSelf: 'flex-start', minHeight: 28 }} aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? 'Show fewer' : `Show all ${num(data.accounts.length)}`}</button>}
        </section>

        <section aria-label="Changes" style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: rule, paddingTop: 14 }}>
          <h3 style={h}>Changes</h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, ...note }}>{data.events.slice(0, 6).map(e => <li key={e.id}>{md(e.at.slice(0, 10))} · {e.by} · {CHANGE[e.kind] || e.kind}{e.undone_at ? ' (taken back)' : ''}</li>)}</ul>
          {canEdit && !c.archived_at && <button type="button" style={{ ...linkBtn, alignSelf: 'flex-start', minHeight: 28, color: SA.muted }} disabled={busy} onClick={archive}>Archive this campaign</button>}
        </section>
      </div>
    </SidePanel>
  );
}
