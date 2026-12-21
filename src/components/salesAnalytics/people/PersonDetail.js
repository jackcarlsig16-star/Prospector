import { useState, useEffect, useRef } from 'react';
import { SA } from '../theme';
import { goalsApi } from '../goals/goalsApi';
import AssignButton, { AssignList } from './AssignPerson';
import { numStyle, ErrorNote } from '../goals/goalsUi';
import { markContacted } from '../goals/companyReach';
import { updateProspect } from '../huddleApi';
import Button from '../../../ui/Button';
import HeatPill from './HeatPill';
import HeatSparkline from './HeatSparkline';
import WriteEmail from '../goals/compose/WriteEmail';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';
import { say } from '../../../ui/overlay/Toast';
import { PaidDot } from '../../../ui/kit2';
import LinkedinPaste, { LinkedinReplies } from './LinkedinPaste';

// people-v2 Stage 2 (P4) - the pinned card under a selected row: the person's email timeline (sent / opened / clicked /
// replied with dates, automated opens and clicks said so - the one bot / scanner rule), their company's page-view line, their notes,
// and the quick menu. facade-v1 A27 - the same primitives as the account card: Open company · Assign (the one Assign
// list, swapped in place) · Draft email ● (the Write email modal; one Claude call on click - Prospector never sends) · Log call ·
// + To-do (the Quick capture modal with the company and the person filled in) · Mark contacted (company) · Not a fit
// (a prospect's status). Every done line is the one Toast, with Undo where the write has one. Every write goes through the existing paths;
// a person whose company is not in the pipeline gets the reasons, not greyed mysteries. Viewers: Open company only.
// heat-v2 Stage 2 (H5): the Heat block shows the one pill, the why lines and a 30-day sparkline from the detail route's
// history (sales_person_heat_days) - "—" until a day row exists.
const LINK_TYPE = { partner: 'partner', employer: 'employer', target: 'target' };
const KIND = { sent: ['Sent', SA.muted], open: ['Opened', SA.link], click: ['Clicked', SA.warn], reply: ['Replied', SA.good] };
const LA = 'America/Los_Angeles';
const when = iso => (iso ? new Date(iso).toLocaleString('en-US', { timeZone: LA, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'time unknown');
const mdy = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—');

export default function PersonDetail({ businessId, row, canEdit, members = [], onAssign, phone = false, onChanged, onOpenCompany, rule = null }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [writing, setWriting] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [linkedinTick, setLinkedinTick] = useState(0);
  const onToast = say;
  // people-assign-design A4: Assign swaps the quick menu's buttons for the member list in place (a back row above it).
  const [assigning, setAssigning] = useState(false);
  const assignBtn = useRef(null);
  const wasAssigning = useRef(false);
  useEffect(() => { if (wasAssigning.current && !assigning) assignBtn.current?.focus({ preventScroll: true }); wasAssigning.current = assigning; }, [assigning]);
  useEffect(() => {
    let live = true;
    setDetail(null); setError('');
    goalsApi.peopleActivityDetail(businessId, row.key).then(d => live && setDetail(d)).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [businessId, row.key]);
  const rec = row.company && LINK_TYPE[row.company.type] ? { type: row.company.type, id: row.company.id, name: row.company.name, stage: row.company.stage } : null;
  const prospect = row.key.startsWith('prospect:') ? { contact_id: row.key.slice('prospect:'.length), name: row.name } : null;
  const noRecord = 'Add the company to the pipeline first';
  const act = async (what, fn) => { setBusy(what); try { await fn(); } catch (e) { onToast({ text: e.message }); } finally { setBusy(''); } };
  const touch = (touchType, what) => act(what, () => markContacted({ businessId, row: rec, person: prospect, touchType, onChanged, onToast }));
  const addTodo = () => window.dispatchEvent(new CustomEvent(SCOUT_CAPTURE, { detail: { businessId, origin: 'card', link: { type: rec.type, id: rec.id }, person_key: row.key } }));
  const notAFit = () => act('dead', async () => {
    const before = row.status || 'new';
    await updateProspect(businessId, prospect.contact_id, { status: 'dead' });
    onChanged();
    onToast({ text: `${row.name} marked not a fit`, undo: async () => { await updateProspect(businessId, prospect.contact_id, { status: before, expect: { status: 'dead' } }); onChanged(); } });
  });
  const timeline = detail?.timeline || [];
  return (
    <div data-person-detail={row.key} style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, color: SA.text }}>
      {assigning && (
        <div role="group" aria-label="Quick menu" data-assign-swap className="asg-menu asg-menu--inline" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setAssigning(false); } }}>
          <button type="button" className="asg-back" aria-label="Back to the quick menu" onClick={() => setAssigning(false)}><span aria-hidden="true">‹</span>Assign</button>
          <AssignList members={members} ownerUserId={row.owner_user_id || null} label={`Assign ${row.name}`} onPick={onAssign} onClose={() => setAssigning(false)} />
        </div>
      )}
      {!assigning && <div role="group" aria-label="Quick menu" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button size="sm" disabled={!row.company?.id} disabledReason="No company record yet" onClick={() => onOpenCompany(row.company)}>Open company</Button>
        {canEdit && <>
          {phone
            ? <AssignButton sheet members={members} ownerUserId={row.owner_user_id || null} name={row.name} subtitle={[row.title, row.company?.name].filter(Boolean).join(' · ')} onPick={onAssign} className="ui-btn ui-btn--secondary ui-btn--sm">Assign ▸</AssignButton>
            : <button ref={assignBtn} type="button" data-assign className="ui-btn ui-btn--secondary ui-btn--sm" aria-label={`Assign ${row.name}`} aria-expanded={false} onClick={() => setAssigning(true)}>Assign ▸</button>}
          <Button size="sm" disabled={!rec} disabledReason={noRecord} title="Opens Write email and drafts it: one Claude call. Prospector never sends." onClick={() => setWriting(true)} className="k2-ai" data-ai data-person-draft>Draft email<PaidDot /></Button>
          <Button size="sm" disabled={!rec || busy === 'call'} disabledReason={noRecord} title="A call touch on the company, with Undo" onClick={() => touch('call', 'call')}>Log call</Button>
          <Button size="sm" disabled={!rec} disabledReason={noRecord} onClick={addTodo} data-person-todo>+ To-do</Button>
          <Button size="sm" title="LinkedIn messages and replies by hand, or one pasted thread; with Undo" onClick={() => setPasting(true)} data-person-linkedin>Log LinkedIn</Button>
          <Button size="sm" disabled={!rec || busy === 'contacted'} disabledReason={noRecord} title="An email touch on the company; a record behind Contacted moves there, with Undo" onClick={() => touch('email', 'contacted')}>Mark contacted</Button>
          <Button size="sm" variant="danger" disabled={!prospect || row.status === 'dead' || busy === 'dead'} disabledReason={prospect ? 'Already not a fit' : 'No archive for this source yet'} title="The prospect's status, with Undo" onClick={notAFit}>Not a fit</Button>
        </>}
      </div>}
      {writing && rec && <WriteEmail businessId={businessId} target={{ kind: 'compose', type: rec.type, id: rec.id, name: rec.name, person: { person_key: row.key, name: row.name, title: row.title || null }, to: row.name }} compact={phone} onClose={() => setWriting(false)} />}
      {pasting && <LinkedinPaste businessId={businessId} person={{ key: row.key, name: row.name }} compact={phone} onClose={() => setPasting(false)} onChanged={() => { setLinkedinTick(n => n + 1); onChanged(); }} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', gap: 14 }}>
        <section aria-label="Email timeline" style={{ minWidth: 0 }}>
          <span className="ui-group-label">Email timeline</span>
          {error && <ErrorNote message={error} />}
          {!detail && !error && <div style={{ color: SA.muted, marginTop: 6 }}>Loading…</div>}
          {detail && !timeline.length && <div style={{ color: SA.muted, marginTop: 6 }}>{row.sources.includes('Apollo') || row.sources.includes('Partner') ? 'No emails on record.' : 'Not in an email sequence - identified on the site, no email activity.'}</div>}
          {timeline.length > 0 && (
            <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {timeline.slice(0, 20).map((t, i) => {
                const [word, color] = KIND[t.kind] || ['Signal', SA.text];
                return <li key={`${t.kind}-${t.at}-${i}`} data-timeline-kind={t.kind} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}><span style={{ ...numStyle, color: SA.muted, width: 118, flex: 'none', fontSize: 12 }}>{when(t.at)}</span><span style={{ color, width: 60, flex: 'none' }}>{word}</span><span style={{ color: SA.soft, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[t.step != null ? `step ${t.step}` : null, t.automated ? (t.kind === 'open' ? 'automated open (scanner)' : 'scanner click') : null, t.subject, t.reply_class ? t.reply_class.replace(/_/g, ' ') : null, t.seen_at_sync ? 'time = when the sync saw it' : null].filter(Boolean).join(' · ')}</span></li>;
              })}
              {timeline.length > 20 && <li style={{ color: SA.muted, fontSize: 12 }}>and {timeline.length - 20} more</li>}
            </ul>
          )}
        </section>
        <section aria-label="Company and notes" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div><span className="ui-group-label">Company visits</span><div style={{ marginTop: 4 }}>{row.visits ? <><b style={numStyle}>{row.visits.visits_7d}</b> visits (Apollo, rolling 7 d) · last {mdy(row.visits.last_visit)}{row.visits.top_page ? ` · ${row.visits.top_page}` : ''}</> : <span style={{ color: SA.muted }}>No visits matched to {row.company?.name || 'this company'}.</span>}</div></div>
          <div>
            <span className="ui-group-label">Heat</span>
            <div style={{ marginTop: 4 }} data-heat-live>
              {!detail && !error && <span style={{ color: SA.muted }}>…</span>}
              {detail && !detail.heat && <span style={{ color: SA.muted }}>No signal yet - no email on record and no company visit.</span>}
              {detail?.heat && <>
                <HeatPill heat={detail.heat.score} band={detail.heat.band} />
                <ul data-heat-why style={{ listStyle: 'none', margin: '4px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12, color: SA.soft }}>
                  {detail.heat.why.length ? detail.heat.why.map((line, i) => <li key={i}>{line}</li>) : <li style={{ color: SA.muted }}>No points yet - sent, no opens, clicks, replies or visits.</li>}
                </ul>
              </>}
              {detail && <div data-heat-history style={{ marginTop: 6 }}><span style={{ fontSize: 11, color: SA.muted }}>Last 30 days</span><HeatSparkline history={detail.history || []} rule={rule || undefined} /></div>}
            </div>
          </div>
          <div><span className="ui-group-label">Emails</span><div style={{ marginTop: 4 }}><b style={numStyle}>{row.emails.sent}</b> sent · <b style={numStyle}>{row.emails.opened}</b> human opens{row.emails.bot_opens ? <span style={{ color: SA.muted }}> ({row.emails.bot_opens} automated)</span> : null} · <b style={numStyle}>{row.emails.clicked}</b> clicked · <b style={numStyle}>{row.emails.replied}</b> replied</div></div>
          <LinkedinReplies businessId={businessId} personKey={row.key} canEdit={canEdit} tick={linkedinTick} />
          <div><span className="ui-group-label">Notes</span><div style={{ marginTop: 4, color: detail?.notes ? SA.text : SA.muted, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{detail ? detail.notes || 'None.' : '…'}</div></div>
        </section>
      </div>
    </div>
  );
}
