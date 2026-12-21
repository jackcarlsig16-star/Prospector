import { useState } from 'react';
import { SA, SA_TYPE } from '../theme';
import { goalsApi } from './goalsApi';
import { unlinkProspect } from '../huddleApi';
import { eventText } from './partners/activityTimeline';
import { numStyle } from './goalsUi';
import { md, TIMELINE_KIND, signalText, linkedinSearchUrl, filterPeople, researchNumbers } from './companyPanelFacts';
import Tag from '../../../ui/Tag';
import { FadedLine } from '../../../ui/kit2';
import './cardCss';
import Drawer from '../../../ui/Drawer';
import { Link } from '../../../ui/Button';
import { SOURCE_LABEL } from '../../../constants/leadSources';
import AssignButton, { OwnerMark } from '../people/AssignPerson';
import LinkedinPaste from '../people/LinkedinPaste';
import { useAssign, AssignDoneLine } from '../people/AssignDoneLine';
import { SeenPersonModal } from './CompanyModals';

// company-panel-v2 L6 - the body cards. Each is a card with a label, a count
// pill and at most one link-button. LEFT: Signals & visits · Open to-dos ·
// Waiting on them · Notes & touches. RIGHT: Intel · People, then the cards a
// record has text for. Viewers get no link-buttons. Nothing here renders an
// email or a phone number.
const when = at => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const text = { ...SA_TYPE.body, fontSize: 13, color: SA.text, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const dim = { fontSize: 13, color: SA.muted };
const date = { ...numStyle, color: SA.muted, fontSize: 13, width: 48, flex: '0 0 48px' };
const row = { display: 'flex', alignItems: 'flex-start', gap: 10, minHeight: 24, fontSize: 13 };
const KIND_COLOR = { good: SA.good, warn: SA.warn, link: SA.link, accent: SA.accent };

// facade-v1 A31 / K20: no box inside the window - a section is its title, an optional line of status at the right, and
// a faded line (K1). bare (the Activity rows): the body alone - the row already carries the label and the count.
export function Card({ label, count, action, testId, bare = false, ai = false, children }) {
  if (bare) return <div data-section={testId} data-bare style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>{children}</div>;
  return (
    <section aria-label={label} data-section={testId} style={{ minWidth: 0 }}>
      <div className="cw-sec" data-card-head><h3>{label}{count != null && <span className="cw-mono" style={{ marginLeft: 8 }}>{count}</span>}</h3>{action}</div>
      <FadedLine ai={ai} />
      <div className="cw-secbody">{children}</div>
    </section>
  );
}
const Mini = ({ children, ...rest }) => <button type="button" className="ui-btn ui-btn--tertiary" style={{ height: 24, fontSize: 12 }} {...rest}>{children}</button>;
const Empty = ({ children }) => <span style={dim}>{children}</span>;

// A16: the Signals rows read only - Draft email is the one follow-up and Check Apollo (More) the one "who".
export function SignalsCard({ detail, bare = false }) {
  const items = detail.timeline;
  return (
    <Card label="Signals" count={items.length} testId="signals" bare={bare}>
      {!items.length && <Empty>No signals yet.</Empty>}
      {items.map(t => {
        const [word, tone] = TIMELINE_KIND[t.kind] || ['Signal', 'accent'];
        return (
          <div key={`${t.kind}-${t.id || t.at}`} style={row}>
            <span style={date}>{md(t.at)}</span>
            <span style={{ ...text, flex: 1, display: 'inline-flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: KIND_COLOR[tone], flex: 'none', alignSelf: 'center' }} />
              <span style={{ color: KIND_COLOR[tone], fontSize: 11, fontFamily: "'Geist Mono', ui-monospace, monospace", letterSpacing: '.06em', textTransform: 'uppercase' }}>{word}</span>
              <span>{signalText(t)}</span>
            </span>
          </div>
        );
      })}
    </Card>
  );
}

export function TodosCard({ detail, bare = false }) {
  return (
    <Card label="Open to-dos" count={detail.todos.length} testId="todos" bare={bare}>
      {!detail.todos.length && <Empty>None open.</Empty>}
      {detail.todos.map(t => <div key={t.id} style={row}><span style={date}>{t.due_date ? md(t.due_date) : '—'}</span><span style={{ ...text, flex: 1 }}>{t.text}</span><span style={dim}>{t.owner ? t.owner.split(' ')[0] : 'Unassigned'}</span></div>)}
    </Card>
  );
}

export function WaitingCard({ detail, bare = false }) {
  return (
    <Card label="Waiting on them" count={detail.waiting.length} testId="waiting" bare={bare}>
      {!detail.waiting.length && <Empty>Nothing owed.</Empty>}
      {detail.waiting.map(w => <div key={w.id} style={row}><span style={date}>{w.due_date ? md(w.due_date) : '—'}</span><span style={{ ...text, flex: 1 }}>{w.waiting_on ? `${w.waiting_on} · ` : ''}{w.text}</span></div>)}
    </Card>
  );
}

const RECENT_WORD = { touch: 'Touch', note: 'Note', status: 'Stage', undo: 'Undo', stage: 'Stage', todo_done: 'Done', client: 'Client', flow: 'Flow', call: 'Call' };
// homelover-flow-v1: the flow Activity (deprioritize, bring back, fit, assign, the automatic reply / meeting moves,
// They replied…, undo) reads here beside the notes and touches, newest first; an undone row says so.
// fathom-notes-v1 F12: the calls linked to this company lead the list (up to 3), whatever their date.
const callRows = detail => (detail.calls || []).slice(0, 3).map(c => ({ id: `call-${c.id}`, event: 'call', at: `${c.call_date}T12:00:00Z`, text: `${c.title}${c.status === 'reviewed' ? '' : ' · unreviewed'}` }));
export const notesRows = (detail, flow = []) => [...callRows(detail), ...[...detail.recent, ...flow.map(f => ({ id: f.id, event: 'flow', at: f.at, text: `${f.text}${f.by_user ? '' : f.kind === 'undo' ? '' : ' · automatic'}${f.undone_at ? ' · undone' : ''}` }))].sort((a, b) => String(b.at).localeCompare(String(a.at)))].slice(0, 8);
export const notesText = (e, lookup) => e.text || eventText(e, lookup);
export function NotesCard({ detail, lookup, flow = [], bare = false }) {
  const rows = notesRows(detail, flow);
  return (
    <Card label="Notes & touches" count={rows.length} testId="recent" bare={bare}>
      {!rows.length && <Empty>Nothing yet.</Empty>}
      {rows.map(e => (
        <div key={e.id} style={row}>
          <span style={date}>{when(e.at)}</span>
          <span style={{ fontSize: 10.5, fontFamily: "'Geist Mono', ui-monospace, monospace", letterSpacing: '.06em', textTransform: 'uppercase', color: SA.muted, width: 44, flex: '0 0 44px', paddingTop: 2 }}>{RECENT_WORD[e.event] || e.event}</span>
          <span style={{ ...text, flex: 1 }}>{e.text || eventText(e, lookup)}{e.event === 'touch' && e.note ? <span style={{ display: 'block', color: SA.soft, fontSize: 12 }}>{e.note}</span> : null}</span>
        </div>
      ))}
    </Card>
  );
}

const KV = ({ label, children }) => <><span className="ui-group-label" style={{ paddingTop: 2 }}>{label}</span><div style={{ ...text, minWidth: 0 }}>{children}</div></>;
const MORE_FIELDS = [['mission', 'Mission'], ['positioning', 'Positioning'], ['housing_perk', 'Housing perk'], ['first_angle', 'First angle'], ['watch_outs', 'Watch-outs'], ['titles', 'Titles to approach']];

// company-window-v4 B2: onUseEmployees(n) - while the Employees fact is empty and research found a headcount, the Size
// line offers "Use n →": the parent saves it with Undo and the fact's amber state clears.
// facade-v1 A17: Intel has no button - its header says when it was researched and that Research (the actions row)
// refreshes it.
export function IntelCard({ businessId, row, detail, canEdit, onChanged, onToast, onUseEmployees = null }) {
  const [busy, setBusy] = useState('');
  const latest = detail.research?.runs?.[0] || null;
  const running = latest?.status === 'running';
  const result = latest?.status === 'done' ? latest.result : null;
  const site = detail.record.site;
  const found = researchNumbers(detail).employees;
  const useN = canEdit && onUseEmployees && detail.record.employees == null && found != null ? found : null;
  const act = async (what, fn) => { setBusy(what); try { await fn(); onChanged(); } catch (e) { onToast({ text: e.message, tone: 'bad' }); } finally { setBusy(''); } };
  const confirmSite = () => act('site', async () => { await goalsApi.addPartnerDomain(businessId, row.id, { domain: site.domain }); onToast({ text: `${site.domain} confirmed for ${row.name}.` }); });
  const status = running ? 'researching…' : !latest ? `not researched yet${canEdit ? ' · run Research' : ''}` : latest.status === 'error' ? `failed ${when(latest.created_at)}: ${latest.error}` : `researched ${when(latest.created_at)}${canEdit ? ' · refresh with Research' : ''}`;
  const recent = result?.recent?.length ? result.recent : null;
  // a partner's sheet Intel, read-only (Dec 10 rulings): what to lead with, what never to say, the sequence to use
  const sheet = [['Angle', detail.record.sheet?.angle], ['Do not say', detail.record.sheet?.do_not_say], ['Sequence', detail.record.sheet?.sequence_to_use]].filter(([, v]) => v);
  return (
    <Card label="Intel" testId="research" ai action={<span role="status" className="cw-mono" data-intel-status>{status}</span>}>
      <div data-research-card style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {!result && !running && <Empty>Research reads the company's own site and one news source, one Claude call.</Empty>}
        {result?.summary && <p style={{ ...text, margin: 0, lineHeight: 1.5 }}>{result.summary}</p>}
        {(result || site || useN != null) && (
          <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px' }}>
            {result?.hq_city && <KV label="HQ">{result.hq_city}</KV>}
            {(result?.size || useN != null) && <KV label="Size">{result?.size || `${useN.toLocaleString('en-US')} employees (research)`}{useN != null && <button type="button" className="ui-link" data-use-employees onClick={() => onUseEmployees(useN)} style={{ marginLeft: 8, fontSize: 12 }}>Use {useN.toLocaleString('en-US')} →</button>}</KV>}
            {result?.sells_to && <KV label="Sells to">{result.sells_to}</KV>}
            {site && <KV label="Site"><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><Link href={`https://${site.domain}`} target="_blank" rel="noreferrer">{site.domain} ↗</Link>{site.confirmed ? <Tag color={SA.good}>✓ confirmed</Tag> : canEdit && row.type === 'partner' ? <Mini disabled={busy === 'site'} onClick={confirmSite}>Confirm site</Mini> : null}</span></KV>}
            {result?.why_homelover && <KV label="Why fit">{result.why_homelover}</KV>}
          </div>
        )}
        {sheet.length > 0 && (
          <div data-sheet-intel style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px' }}>
            {sheet.map(([label, v]) => <KV key={label} label={label}>{v}</KV>)}
          </div>
        )}
        {(recent || result?.recent_news) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="ui-group-label">Recent</span>
            {recent
              ? recent.map((r, i) => <div key={i} style={row}><span style={date}>{r.month || '—'}</span><span style={{ ...text, flex: 1 }}>{r.text}{r.url ? <> <Link href={r.url} target="_blank" rel="noreferrer">source ↗</Link></> : null}</span></div>)
              : <span style={text}>{result.recent_news}</span>}
          </div>
        )}
        {result && MORE_FIELDS.some(([k]) => result[k]) && (
          <Drawer label="More" summary={MORE_FIELDS.filter(([k]) => result[k]).map(([, l]) => l).join(' · ')}>
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px' }}>
              {MORE_FIELDS.filter(([k]) => result[k]).map(([k, label]) => <KV key={k} label={label}>{result[k]}</KV>)}
            </div>
          </Drawer>
        )}
      </div>
    </Card>
  );
}

export function PeopleCard({ businessId, row, detail, canEdit, members = [], onChanged, onToast, bare = false }) {
  const [q, setQ] = useState('');
  // person-owner-v1 O3: the row's Assign, shown at once (person key -> owner) until the window reloads.
  const [owners, setOwners] = useState({});
  const ownerNow = p => (p.person_key in owners ? owners[p.person_key] : p.owner_user_id || null);
  const assigner = useAssign({ businessId, members, onChanged, onLocal: (key, userId) => setOwners(o => { const n = { ...o }; if (userId === undefined) delete n[key]; else n[key] = userId; return n; }) });
  const assign = (p, to) => assigner.assign({ key: p.person_key, name: p.name, from: ownerNow(p) }, to);
  const [typing, setTyping] = useState(false);
  const [pasting, setPasting] = useState(null);
  const people = filterPeople(detail.people, q);
  const search = detail.people.length > 5 ? <input type="search" aria-label="Filter people" placeholder="Filter" value={q} onChange={e => setQ(e.target.value)} className="ui-input" style={{ width: 120, minHeight: 26, height: 26, padding: '0 8px', fontSize: 12 }} /> : null;
  const canType = canEdit && ['partner', 'employer', 'target', 'visitor'].includes(row.type);
  const filter = search || canType ? <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>{search}{canType && <Mini onClick={() => setTyping(true)} title="A visitor you saw in Apollo: name, title, the day seen">+ Seen visitor</Mini>}</span> : null;
  const unlink = async p => {
    try { await unlinkProspect(businessId, p.contact_id, row.type === 'partner' ? 'goal' : 'opportunity'); onChanged(); onToast({ text: `${p.name} is no longer linked to ${row.name}` }); } catch (e) { onToast({ text: e.message }); }
  };
  const canUnlink = canEdit && (row.type === 'partner' || row.type === 'employer');
  return (
    <Card label="People" count={detail.people.length} testId="people" bare={bare} action={filter}>
      {bare && filter && <div>{filter}</div>}
      {!detail.people.length && <Empty>{row.type === 'visitor' || row.type === 'apollo' ? 'None identified yet - More › Check Apollo looks.' : 'None on file.'}</Empty>}
      {people.map(p => (
        <div key={p.id || p.name} data-person={p.contact_id || undefined} title={p.note || undefined} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', margin: '0 -8px', borderRadius: 6, background: p.signal ? `color-mix(in srgb, ${SA.warn} 8%, transparent)` : 'transparent', fontSize: 13 }}>
          <span style={{ flex: 1, minWidth: 0, display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ color: SA.text, fontWeight: 600 }}>{p.name}</b>
            {p.title ? <span style={{ color: SA.muted }}>· {p.title}</span> : <span style={{ color: SA.muted }}>· no title</span>}
            {p.signal && <Tag color={p.signal.kind === 'reply' ? SA.good : SA.warn}>{p.signal.text}</Tag>}
            {p.source === 'upload' && p.source_kind === 'web_visit' && <Tag color={SA.warn}>{/^Identified visitor/.test(p.note || '') ? 'Identified visitor' : 'Found via visit'}</Tag>}
            {p.source === 'upload' && p.source_kind === 'web_visit' && /reveal to see full name/.test(p.note || '') && <Tag title="Apollo hides the last name until a reveal">reveal to see full name</Tag>}
            {p.source === 'upload' && p.source_kind && p.source_kind !== 'web_visit' && <Tag>{SOURCE_LABEL[p.source_kind] || p.source_kind}</Tag>}
          </span>
          {p.person_key && (canEdit
            ? <AssignButton members={members} ownerUserId={ownerNow(p)} name={p.name} onPick={to => assign(p, to)} style={{ flex: 'none', marginLeft: 0 }} />
            : <span style={{ fontSize: 13, flex: 'none' }}><OwnerMark members={members} userId={ownerNow(p)} /></span>)}
          {p.linkedin_url ? <Link href={p.linkedin_url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>LinkedIn ↗</Link> : <Link href={linkedinSearchUrl(p.name, row.name)} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: SA.muted }}>Find on LinkedIn</Link>}
          {canEdit && p.person_key && <Mini onClick={() => setPasting(p)} title="Log LinkedIn messages and replies with this person, by hand or from a pasted thread; with Undo" data-person-linkedin>+ LinkedIn</Mini>}
          {canUnlink && p.contact_id && <Mini onClick={() => unlink(p)} title="Clears the link; no sync sets it again">Not this company</Mini>}
        </div>
      ))}
      {detail.people.length > 0 && !people.length && <Empty>Nobody matches.</Empty>}
      <AssignDoneLine line={assigner.line} onClear={assigner.clear} />
      {pasting && <LinkedinPaste businessId={businessId} person={{ key: pasting.person_key, name: pasting.name }} onClose={() => setPasting(null)} onChanged={onChanged} />}
      {typing && <SeenPersonModal businessId={businessId} row={row} onClose={() => setTyping(false)} onChanged={onChanged} onToast={onToast} />}
    </Card>
  );
}

export function ExtraCards({ row, detail }) {
  const r = detail.record;
  return (
    <>
      {detail.decision_makers?.length > 0 && <Card label="Decision makers" count={detail.decision_makers.length}>{detail.decision_makers.map((l, i) => <div key={i} style={text}>{l}</div>)}</Card>}
      {(detail.decisions.length > 0 || detail.terms.length > 0) && (
        <Card label="Decisions & terms" testId="decisions">
          {detail.decisions.map((d, i) => <div key={`d${i}`} style={row}><span style={date}>{when(d.at)}</span><span style={{ ...text, flex: 1 }}>{d.text}</span></div>)}
          {detail.terms.map((t, i) => <div key={`t${i}`} style={text}>{t}</div>)}
        </Card>
      )}
      {r.evidence && <Card label="Evidence"><div style={text}>{r.evidence}</div></Card>}
      {r.research_notes && <Card label="Research notes"><div style={text}>{r.research_notes}</div></Card>}
      {r.notes && <Card label="Notes"><div style={text}>{r.notes}</div></Card>}
      {row.type === 'apollo' && <Card label="Apollo"><div style={text}>Sequenced since {md(r.first_sequenced_at)}{r.employees != null ? ` · ${r.employees.toLocaleString('en-US')} employees` : ''}</div></Card>}
    </>
  );
}
