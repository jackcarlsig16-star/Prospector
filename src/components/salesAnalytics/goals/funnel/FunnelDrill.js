import MeetingSourceFact, { useMeetingSources, meetingsOf } from '../MeetingSourceFact';
import { useState } from 'react';
import { SA } from '../../theme';
import { goalsApi, OPEN_PIPELINE_RECORD } from '../goalsApi';
import { labelStyle, numStyle, h3Style, inputStyle, ErrorNote } from '../goalsUi';
import Button from '../../../../ui/Button';
import Tag from '../../../../ui/Tag';
import { exportWidgetCsv } from '../../exportCsv';
import { num, md, plural, audienceOf } from './funnelText';

// audience-funnel-v1 audit (A1-A19) - the companies behind one count, and why each one counts, so it can be checked.
//   Meeting    Counted because (Calendar · Logged · Stage) · Date · The evidence. A stage-only meeting is the weakest
//              evidence and sorts last.
//   Replied    Reply date · Kind of reply (no person is named here: the route carries companies only).
//   Identified People identified · Date identified.   Visited / Came back   First visit after touch · Weeks on site.
// Check: "Looks right" marks the company-step checked; "Not a meeting" / "Not a reply" takes the company out of that
// count - in the funnel only, the touch is never changed - and stays listed below with who marked it and Undo. Each is
// one Activity line on the record. A Viewer reads the list and the marks, and gets no button.
// ClientCard: the tracked clients no approached company answers to. Red means one thing here: a client with no
// employee count; it is typed in the row.
const STEP_TITLE = { visited: 'Visited after we reached out', returned: 'Came back', identified: 'A person identified', replied: 'Replied', meeting: 'Meeting', client: 'Client' };
const NOT = { meeting: ['not_meeting', 'Not a meeting'], replied: ['not_reply', 'Not a reply'] };
const SOURCE_WORD = { calendar: 'Calendar', logged: 'Logged', stage: 'Stage' };
const SOURCE_RANK = { calendar: 0, logged: 1, stage: 2 };
const th = { ...labelStyle, textAlign: 'left', padding: '8px 10px', whiteSpace: 'nowrap' };
const td = { padding: '8px 10px', borderTop: `1px solid ${SA.track}`, fontSize: 13, color: SA.text, verticalAlign: 'top' };
const openRecord = c => window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${c.type}-${c.id}` } }));
const found = { meeting: c => c.meeting_found, replied: c => c.replied_found, identified: c => c.people_identified > 0, visited: c => c.visited_after_touch, returned: c => c.returned, client: c => c.client };
const rankOf = c => Math.min(...(c.evidence.meeting.length ? c.evidence.meeting.map(e => SOURCE_RANK[e.source]) : [9]));
export const drillRows = (companies, step) => companies.filter(found[step]).sort((a, b) => (step === 'meeting' ? rankOf(a) - rankOf(b) : 0) || (audienceOf(b) || 0) - (audienceOf(a) || 0) || a.name.localeCompare(b.name));
const replyKind = k => (k ? String(k).replace(/_/g, ' ') : 'reply');

function columns(step) {
  if (step === 'meeting') return [
    ['Counted because', c => <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>{[...new Set(c.evidence.meeting.map(e => e.source))].map(s => <Tag key={s}>{SOURCE_WORD[s]}</Tag>)}</span>, c => [...new Set(c.evidence.meeting.map(e => SOURCE_WORD[e.source]))].join(' + ')],
    ['Date', c => <span style={{ whiteSpace: 'nowrap' }}>{md(c.evidence.meeting.find(e => e.day)?.day)}</span>, c => c.evidence.meeting.find(e => e.day)?.day || ''],
    ['The evidence', c => <span style={{ color: SA.soft }}>{[...new Set(c.evidence.meeting.map(e => e.line))].join(' · ')}</span>, c => [...new Set(c.evidence.meeting.map(e => e.line))].join(' · ')],
  ];
  if (step === 'replied') return [
    ['Reply date', c => (c.evidence.replied?.day ? md(c.evidence.replied.day) : <span style={{ color: SA.warn }}>date not stored</span>), c => c.evidence.replied?.day || ''],
    ['Kind of reply', c => <Tag>{replyKind(c.evidence.replied?.kind)}</Tag>, c => replyKind(c.evidence.replied?.kind)],
  ];
  if (step === 'identified') return [
    ['People identified', c => num(c.people_identified), c => c.people_identified],
    ['Date identified', c => md(c.evidence.identified?.day), c => c.evidence.identified?.day || ''],
  ];
  return [
    ['First visit after touch', c => md(c.evidence.visited?.day), c => c.evidence.visited?.day || ''],
    ['Weeks on site', c => num(c.visit_weeks), c => c.visit_weeks],
  ];
}

export default function FunnelDrill({ businessId, data, step, companies, canEdit, narrow, onChanged }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const rows = drillRows(companies, step);
  const counted = rows.filter(c => (step === 'meeting' ? c.meeting : step === 'replied' ? c.replied : true));
  const excluded = rows.filter(c => !counted.includes(c));
  const checked = counted.filter(c => c.checks?.[step]?.verdict === 'looks_right').length;
  // K3c: each meeting's source beside its evidence (typed by a member, else the company's derived engine).
  const sources = useMeetingSources(businessId, step === 'meeting');
  const cols = step === 'meeting' ? [...columns(step), ['Source', c => (c.id ? <MeetingSourceFact businessId={businessId} row={c} canEdit={canEdit} shared={sources} label={false} /> : null), c => meetingsOf(sources.data, c).map(m => m.says).join(' · ')]] : columns(step);
  const who = k => (k ? `${data.checkers?.[k.by] || 'A member'}, ${md(k.at)}` : '');
  const act = async (key, fn) => { setBusy(key); setError(''); try { await fn(); await onChanged(); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const mark = (c, verdict) => act(`${c.key}-${verdict}`, () => goalsApi.funnelCheck(businessId, { type: c.type, id: c.id, step, verdict }));
  const undo = c => act(`${c.key}-undo`, () => goalsApi.funnelUndoCheck(businessId, c.checks[step].id));
  const sourceLine = step === 'meeting' ? `By source: ${Object.entries(data.rollup.meeting_sources).map(([k, n]) => `${k} ${num(n)}`).join(' · ')}. A company can count for two reasons.` : null;
  const csv = () => exportWidgetCsv(`funnel_${step}`, rows, [{ label: 'Company', value: c => c.name }, ...cols.map(([label, , value]) => ({ label, value })), { label: 'Employees', value: c => audienceOf(c) ?? '' }, { label: 'Check', value: c => c.checks?.[step]?.verdict?.replace(/_/g, ' ') || '' }]);

  const check = c => {
    const k = c.checks?.[step];
    if (k?.verdict === 'looks_right') return <span data-check="looks_right" style={{ color: SA.good }}>✓ Checked · {who(k)}{canEdit && <> <button type="button" className="ui-link" style={{ fontSize: 12 }} disabled={!!busy} aria-label={`Undo the check on ${c.name}`} onClick={() => undo(c)}>Undo</button></>}</span>;
    if (k) return <span data-check={k.verdict} style={{ color: SA.soft }}>{NOT[step][1]} · {who(k)}{canEdit && <> <button type="button" className="ui-link" style={{ fontSize: 12 }} disabled={!!busy} aria-label={`Undo "${NOT[step][1]}" on ${c.name}`} onClick={() => undo(c)}>Undo</button></>}</span>;
    if (!canEdit) return <span style={{ color: SA.muted }}>Not checked</span>;
    if (!c.id) return <span style={{ color: SA.muted }}>No record to check</span>;
    return (
      <span style={{ display: 'inline-flex', gap: 6 }}>
        <Button size="sm" disabled={!!busy} aria-label={`${c.name} looks right`} onClick={() => mark(c, 'looks_right')}>Looks right</Button>
        {NOT[step] && <Button size="sm" variant="danger" disabled={!!busy} aria-label={`${NOT[step][1]}: ${c.name}`} onClick={() => mark(c, NOT[step][0])}>{NOT[step][1]}</Button>}
      </span>
    );
  };
  const company = c => (c.id ? <button type="button" className="ui-link" style={{ fontSize: 13, fontWeight: 600, textAlign: 'left' }} onClick={() => openRecord(c)}>{c.name}</button> : <span style={{ fontWeight: 600 }}>{c.name}</span>);
  const employees = c => (audienceOf(c) ? <span style={numStyle}>{num(audienceOf(c))}</span> : <span style={{ color: SA.warn }}>unknown</span>);

  return (
    <section data-funnel-drill={step} aria-label={`${STEP_TITLE[step]}: the companies`} style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, border: `1px solid ${SA.border}`, borderRadius: 10, padding: narrow ? 12 : 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={h3Style}>{STEP_TITLE[step]} · the {plural(counted.length, 'company', 'companies')}</h3>
        <span data-drill-checked style={{ fontSize: 13, color: SA.soft, ...numStyle }}>{num(checked)} of {num(counted.length)} checked</span>
        <span style={{ marginLeft: 'auto' }}><Button size="sm" variant="tertiary" disabled={!rows.length} onClick={csv}>CSV</Button></span>
      </div>
      <span style={{ fontSize: 13, color: SA.muted }}>Why each one counts, so it can be checked.{sourceLine ? ` ${sourceLine}` : ''}</span>
      {error && <ErrorNote message={error} />}
      {narrow ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map(c => (
            <li key={c.key} data-drill-row={c.name} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13, opacity: excluded.includes(c) ? 0.75 : 1 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>{company(c)}{employees(c)}</span>
              {cols.map(([label, cell]) => <span key={label} style={{ color: SA.soft }}><span style={{ color: SA.muted }}>{label}: </span>{cell(c)}</span>)}
              {check(c)}
            </li>
          ))}
        </ul>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th scope="col" style={th}>Company</th>{cols.map(([label]) => <th key={label} scope="col" style={th}>{label}</th>)}<th scope="col" style={{ ...th, textAlign: 'right' }}>Audience</th><th scope="col" style={th}>Check</th></tr></thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.key} data-drill-row={c.name} style={{ opacity: excluded.includes(c) ? 0.75 : 1 }}>
                  <td style={{ ...td, minWidth: 160, overflowWrap: 'anywhere' }}>{company(c)}</td>
                  {cols.map(([label, cell]) => <td key={label} style={{ ...td, overflowWrap: 'anywhere' }}>{cell(c)}</td>)}
                  <td style={{ ...td, textAlign: 'right' }}>{employees(c)}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{check(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <span style={{ fontSize: 12, color: SA.muted }}>
        {step === 'meeting' && '“Stage” with no dated meeting is the weakest evidence and sorts last. '}
        {NOT[step] ? `“${NOT[step][1]}” drops the company from this count only - the touch itself is not changed - and is logged with who marked it.` : 'A check is logged on the record with who made it.'}
        {excluded.length > 0 && ` ${plural(excluded.length, 'company is', 'companies are')} marked “${NOT[step][1]}” and not counted.`}
      </span>
    </section>
  );
}

export function ClientCard({ businessId, data, canEdit, narrow, onChanged }) {
  const [value, setValue] = useState({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const inside = data.companies.filter(c => c.client), outside = data.outside_clients;
  const missing = outside.filter(c => !c.employees).length;
  const save = async c => {
    setBusy(c.id); setError('');
    try { await goalsApi.editCompanyFields(businessId, 'employer', c.id, { employees: Number(value[c.id]) }); await onChanged(); }
    catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const ok = id => /^\d+$/.test(String(value[id] || '').trim()) && Number(value[id]) > 0;
  const employees = c => (c.employees ? <span style={numStyle}>{num(c.employees)}</span> : (
    <span data-client-missing style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', color: SA.bad }}>
      <span aria-hidden="true">●</span> Missing
      {canEdit && (
        <form onSubmit={e => { e.preventDefault(); if (ok(c.id)) save(c); }} style={{ display: 'inline-flex', gap: 6 }}>
          <input inputMode="numeric" aria-label={`Employees at ${c.name}`} placeholder="Employees" value={value[c.id] || ''} onChange={e => setValue(v => ({ ...v, [c.id]: e.target.value }))} style={{ ...inputStyle, height: 28, width: 100, fontSize: 13 }} />
          <Button size="sm" type="submit" disabled={!ok(c.id) || !!busy} aria-label={`Save employees for ${c.name}`}>Save</Button>
        </form>
      )}
    </span>
  ));
  const cells = c => [['Status', c.status || '—'], ['Eligible lives', num(c.eligible_lives)], ['Launch', c.launch_date ? md(c.launch_date) : '—'], ['Referred by', c.referred_by || '—'], ['Owner', c.owner || '—']];
  return (
    <section data-funnel-clients aria-label="Clients" style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, border: `1px solid ${missing ? SA.bad : SA.border}`, borderRadius: 10, padding: narrow ? 12 : 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={h3Style}>Client · {num(inside.length)} signed in this funnel{data.clients.verbal_words ? ` · ${data.clients.verbal_words.replace(/^\+ /, '')}` : ''}{outside.length ? ` · ${num(outside.length)} tracked, outside it` : ''}</h3>
        {missing > 0 && <span data-client-missing-chip style={{ fontSize: 12, color: SA.bad, border: `1px solid ${SA.bad}`, borderRadius: 999, padding: '1px 8px' }}>{plural(missing, 'client')} with no employee count</span>}
      </div>
      {inside.length > 0 && <span style={{ fontSize: 13, color: SA.soft }}>From our outreach: {inside.map(c => c.name).join(' · ')}.</span>}
      {outside.length > 0 && <span style={{ fontSize: 13, color: SA.muted }}>Not among the {num(data.rollup.approached)} approached: {outside.length === 1 ? 'it' : 'they'} came another way, not from our outreach. Shown so the picture is whole. Eligible lives is the client’s own figure and is not used as the audience.</span>}
      {error && <ErrorNote message={error} />}
      {outside.length > 0 && (narrow ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {outside.map(c => <li key={c.id} data-client-row={c.name} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}><b style={{ fontWeight: 600 }}>{c.name}</b><span style={{ color: SA.soft }}>{cells(c).map(([k, v]) => `${k} ${v}`).join(' · ')}</span>{employees(c)}</li>)}
        </ul>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Client', 'Status', 'Eligible lives', 'Launch', 'Referred by', 'Owner', 'Employees (audience)'].map(h => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>{outside.map(c => <tr key={c.id} data-client-row={c.name}><td style={{ ...td, fontWeight: 600 }}>{c.name}</td>{cells(c).map(([k, v]) => <td key={k} style={{ ...td, color: SA.soft }}>{v}</td>)}<td style={td}>{employees(c)}</td></tr>)}</tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
