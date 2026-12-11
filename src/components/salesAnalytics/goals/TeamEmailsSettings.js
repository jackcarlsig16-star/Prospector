import { useState, useEffect, useCallback, useRef } from 'react';
import { SA, SA_TYPE } from '../theme';
import { goalsApi } from './goalsApi';
import { ErrorNote, Btn, cardStyle, h3Style, inputStyle } from './goalsUi';
import { connectMicrosoft, enableTeamSending } from '../../connections/microsoftConnect';

// homelover-team-emails-v1 T2 (REV2) - Sales › Settings › Team emails. The owner edits everything; everyone else
// reads (counts only - the server never hands a non-owner an address). Every list change can be undone for 10 s.
const KIND_LABEL = { visitor: 'Visitor email', client: 'New-client alert', weekly: 'Weekly funnel email', funnel: 'Account funnel email', plan: 'Plan email', monday: 'Monday report' };
// audience-funnel-v1 T5: the monthly account funnel email - its own switch (OFF until the owner turns it on), the
// visitor email's list; a test goes to the owner in the version picked (internal, or the investor one to forward).
// Its row is absent until its migration has run.
const FUNNEL_VERSIONS = [['internal', 'Internal version'], ['investor', 'Investor version']];
// company-plan-v1 C5: the monthly plan email - the same shape (its own switch, OFF; a test to the owner in either
// version; the scheduled send is the internal one). Its row is absent until its migration has run.
const VERSIONED = ['funnel', 'plan'];
// weekly-funnel-v1 W7: the Friday weekly funnel email - its own switch (OFF until the owner turns it on), the visitor
// email's list, the same test send and Send to team now. Its row is absent until its migration has run.
const NOW_WORDS = { visitor: "today's visitor email", weekly: "this week's funnel email" };
const STATUS_LABEL = { sent: 'Sent', failed: 'Failed', needs_reconnect: 'Needs reconnect', skipped: 'Not sent' };
const when = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const small = { fontSize: 13, color: SA.muted };
const th = { ...SA_TYPE.label, color: SA.muted, fontWeight: 500, textAlign: 'left', padding: '6px 8px', borderBottom: `1px solid ${SA.border}` };
const td = { fontSize: 13, color: SA.text, padding: '8px', borderBottom: `1px solid ${SA.border}`, verticalAlign: 'middle' };
const n = (v, one, many) => `${v} ${v === 1 ? one : many}`;

export default function TeamEmailsSettings({ businessId, isOwner, meId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState(null); // { text, changeId? }
  const [clients, setClients] = useState([]);
  const [testClient, setTestClient] = useState('');
  const [version, setVersion] = useState({ funnel: 'internal', plan: 'internal' });
  const [sendNow, setSendNow] = useState(null); // FIX visitor-email-top10-v1 follow-up: { kind, step: 'ask' | 'again' | 'again2', sent_at?, recipients? }
  const [capDraft, setCapDraft] = useState(null); // FIX touch-truth T4: the typed auto-add cap until it is saved
  const [weekendAsk, setWeekendAsk] = useState(null); // visitor-trend-v1 T4: 'ask' | 'sure' - two confirms before weekends turn on
  const undoTimer = useRef(null);

  const load = useCallback(() => goalsApi.teamEmails(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!isOwner) return undefined;
    let live = true;
    goalsApi.clients(businessId).then(d => live && setClients(d.clients || [])).catch(() => {});
    return () => { live = false; };
  }, [businessId, isOwner]);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const flash = (text, changeId = null) => {
    clearTimeout(undoTimer.current);
    setNote({ text, changeId });
    undoTimer.current = setTimeout(() => setNote(null), 10e3);
  };
  const act = async (key, fn, done) => {
    setBusy(key); setError('');
    try { const r = await fn(); if (done) done(r); await load(); }
    catch (e) { setError(e.message); }
    finally { setBusy(''); }
  };
  const undo = id => act('undo', () => goalsApi.undoTeamEmailChange(businessId, id), r => flash(`Undone · ${n(r.count, 'address', 'addresses')} on the list`));
  // "Send to team now" (owner): ask the server whether today's went out, then one confirm - or, if it did, two.
  const openSendNow = kind => act(`send-now-${kind}`, () => goalsApi.teamEmailSendNow(businessId, { kind, check: true }), r => setSendNow(r.sent_today ? { kind, step: 'again', sent_at: r.sent_at, recipients: r.recipients } : { kind, step: 'ask' }));
  const doSendNow = again => { const { kind } = sendNow; setSendNow(null); act(`send-now-${kind}`, () => goalsApi.teamEmailSendNow(businessId, again ? { kind, again: true } : { kind }), r => flash(r.status === 'sent' ? `Sent to the team (${n(r.recipients, 'recipient', 'recipients')})${again ? ' - a second copy' : ''}` : `Not sent: ${STATUS_LABEL[r.status] || r.status}${r.error ? ` · ${r.error}` : ''}`)); };

  if (!data) return error ? <ErrorNote message={error} /> : <span style={small}>Loading…</span>;
  const isSender = data.sender?.user_id === meId;
  const domains = (data.domains || []).map(d => `@${d}`).join(' or ');

  const needsSend = /Mail\.Send/.test(data.banner || '');
  const banner = data.banner && (
    <div role="alert" data-team-email-banner style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 14px', borderRadius: 8, border: `1px solid ${SA.warn}`, background: SA.inset }}>
      <span style={{ fontSize: 14, color: SA.text, flex: '1 1 260px' }}>
        <b style={{ color: SA.warn }}>{data.banner}.</b>{' '}
        {needsSend ? (isSender && data.is_owner ? 'Approve "Send mail as you" on Microsoft\'s screen; nothing is sent until then.' : 'The owner enables it under Connections; nothing is sent until then.')
          : isSender ? 'Reconnect Microsoft; nothing is sent until then.' : `${data.sender?.first_name || 'The sender'} needs to reconnect Microsoft; nothing is sent until then.`}
      </span>
      {isSender && (needsSend ? data.is_owner && <Btn primary onClick={enableTeamSending}>Enable team email sending →</Btn> : <Btn primary onClick={connectMicrosoft}>Reconnect Microsoft →</Btn>)}
    </div>
  );

  const emailRow = kind => {
    const on = data[`${kind}_on`];
    const c = data.counts[kind];
    return (
      <div key={kind} data-team-email-kind={kind} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 0', borderTop: `1px solid ${SA.border}` }}>
        <div style={{ flex: '1 1 260px', display: 'grid', gap: 2 }}>
          <b style={{ fontSize: 14, color: SA.text, fontWeight: 600 }}>{KIND_LABEL[kind]}</b>
          <span style={small}>
            {kind === 'visitor' ? `${data.weekend_on ? 'Every day' : 'Weekdays'} at 7:00 AM PT · ` : kind === 'weekly' ? 'Fridays at 7:00 AM PT · the Scorecard’s rows with a 12-week strip each · the visitor email’s list · ' : kind === 'funnel' ? 'The 1st of each month at 7:15 AM PT · the Dashboard’s account funnel, internal version · the visitor email’s list · ' : kind === 'plan' ? 'The 1st of each month at 7:20 AM PT · the Plan as the monthly snapshot keeps it, internal version · the visitor email’s list · ' : kind === 'monday' ? 'Mondays at 7:10 AM PT · the closed week against its targets, meetings by engine, the bottleneck, the decision · the visitor email’s list · ' : 'Once per new client · '}
            {on ? n(c.count, 'recipient', 'recipients') : 'Off'}
            {c.dropped ? ` · ${c.dropped} outside ${domains} skipped` : ''}{c.capped ? ` · ${c.capped} over the ${data.max} cap` : ''}
          </span>
        </div>
        {isOwner ? (
          <>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, color: SA.text }}>
              <input type="checkbox" checked={on} disabled={!!busy} onChange={e => act(`on-${kind}`, () => goalsApi.updateTeamEmails(businessId, { [`${kind}_on`]: e.target.checked }))} /> On
            </label>
            {kind === 'client' && (
              <select aria-label="Client for the test alert" value={testClient} onChange={e => setTestClient(e.target.value)} style={{ ...inputStyle, height: 36, maxWidth: 200 }}>
                <option value="">Pick a client…</option>
                {clients.map(cl => <option key={cl.id} value={cl.id}>{cl.name}</option>)}
              </select>
            )}
            {VERSIONED.includes(kind) && (
              <select aria-label={`Version for the ${KIND_LABEL[kind].toLowerCase()} test`} value={version[kind]} onChange={e => setVersion(v => ({ ...v, [kind]: e.target.value }))} style={{ ...inputStyle, height: 36, maxWidth: 200 }}>
                {FUNNEL_VERSIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            )}
            <Btn disabled={!!busy || !data.ready || (kind === 'client' && !testClient)} style={{ height: 36 }}
              onClick={() => act(`test-${kind}`, () => goalsApi.teamEmailTest(businessId, kind === 'client' ? { kind, opportunity_id: testClient } : VERSIONED.includes(kind) ? { kind, version: version[kind] } : { kind }),
                r => flash(r.status === 'sent' ? `Test sent to your mailbox (${n(r.recipients, 'recipient', 'recipients')})` : `Test not sent: ${STATUS_LABEL[r.status] || r.status}${r.reason ? ` · ${r.reason}` : ''}`))}>
              {busy === `test-${kind}` ? 'Sending…' : 'Send a test to me only'}
            </Btn>
            {NOW_WORDS[kind] && (
              <Btn disabled={!!busy || !data.ready || !on} title={`${NOW_WORDS[kind][0].toUpperCase()}${NOW_WORDS[kind].slice(1)} to the whole recipient list, now`} style={{ height: 36 }} onClick={() => openSendNow(kind)}>
                {busy === `send-now-${kind}` ? 'Sending…' : 'Send to team now'}
              </Btn>
            )}
          </>
        ) : <span style={small}>{on ? 'On' : 'Off'}</span>}
      </div>
    );
  };
  // T4 / R4: the weekend switch. The copy quotes this month's measured pull runs (the state's pull_runs_month), never a
  // constant; ON takes two confirms; the switch changes the schedule only - the server fires no pull and no send on it.
  const prm = data.pull_runs_month || { runs: 0, credits: 0, calls_min: 0, calls_max: 0 };
  const perRun = prm.runs ? (Number.isInteger(prm.credits / prm.runs) ? prm.credits / prm.runs : (prm.credits / prm.runs).toFixed(1)) : null;
  const measured = prm.runs ? `measured ${perRun} Apollo ${perRun === 1 ? 'credit' : 'credits'} per run this month (${n(prm.runs, 'run', 'runs')}, ${prm.calls_min === prm.calls_max ? prm.calls_min : `${prm.calls_min}–${prm.calls_max}`} API calls each)` : 'no pull runs measured this month yet';
  const setWeekend = on => { setWeekendAsk(null); act('weekend', () => goalsApi.updateTeamEmails(businessId, { weekend_on: on }), () => flash(on ? 'Weekend pulls and emails on - the schedule changes from Saturday; nothing was pulled or sent now' : 'Weekend pulls and emails off - Mon–Fri as before')); };
  const weekendRow = 'weekend_on' in data && (
    <div data-weekend-row style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 0', borderTop: `1px solid ${SA.border}` }}>
      <div style={{ flex: '1 1 260px', display: 'grid', gap: 2 }}>
        <b style={{ fontSize: 14, color: SA.text, fontWeight: 600 }}>Weekend pulls and emails (Sat · Sun)</b>
        <span data-weekend-copy style={small}>Adds Saturday and Sunday pulls and emails · {measured}</span>
      </div>
      {isOwner ? (
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, color: SA.text }}>
          <input type="checkbox" aria-label="Weekend pulls and emails" checked={!!data.weekend_on} disabled={!!busy} onChange={e => (e.target.checked ? setWeekendAsk('ask') : setWeekend(false))} /> On
        </label>
      ) : <span style={small}>{data.weekend_on ? 'On' : 'Off'}</span>}
    </div>
  );
  // FIX touch-truth T4: the owner's daily cap on visitor companies the pull adds as targets on its own (US 500+ or a
  // buyer-title visitor). 0 = never add automatically; the email then keeps "Add →" on them.
  const saveCap = () => { const v = Number(capDraft); act('auto-add-cap', () => goalsApi.updateTeamEmails(businessId, { auto_add_cap: v }), () => { setCapDraft(null); flash(v ? `Up to ${v} visitor ${v === 1 ? 'company' : 'companies'} a day are added as targets - from the next pull; nothing was added now` : 'Automatic adds off - visitors wait for Add'); }); };
  const capValid = capDraft != null && /^\d{1,3}$/.test(String(capDraft)) && Number(capDraft) <= 500 && Number(capDraft) !== data.auto_add_cap;
  const capRow = 'auto_add_cap' in data && (
    <div data-auto-add-row style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 0', borderTop: `1px solid ${SA.border}` }}>
      <div style={{ flex: '1 1 260px', display: 'grid', gap: 2 }}>
        <b style={{ fontSize: 14, color: SA.text, fontWeight: 600 }}>Add visiting companies as targets automatically</b>
        <span style={small}>A visitor with no record that is US 500+ or has a buyer-title visitor becomes an unassigned target on the daily pull · at most this many a day · 0 turns it off</span>
      </div>
      {isOwner ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <input type="number" min={0} max={500} step={1} aria-label="Automatic adds per day" className="ui-input" style={{ width: 84, height: 36 }} value={capDraft ?? data.auto_add_cap} disabled={!!busy} onChange={e => setCapDraft(e.target.value)} />
          <Btn disabled={!!busy || !capValid} style={{ height: 36 }} onClick={saveCap}>{busy === 'auto-add-cap' ? 'Saving…' : 'Save'}</Btn>
        </span>
      ) : <span style={small}>{data.auto_add_cap ? `${data.auto_add_cap} a day` : 'Off'}</span>}
    </div>
  );
  // FIX email-simplify-v1 E2: the funnel tables in the daily email, off by default; the switch changes the next email
  // only - the server fires no send on it. Absent until the migration has run (the state then has no funnel_tables).
  const setFunnelTables = on => act('funnel', () => goalsApi.updateTeamEmails(businessId, { funnel_tables: on }), () => flash(on ? 'Funnel tables on - from the next visitor email; nothing was sent now' : 'Funnel tables off - the next visitor email opens with the graph strip'));
  const funnelRow = 'funnel_tables' in data && (
    <div data-funnel-row style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 0', borderTop: `1px solid ${SA.border}` }}>
      <div style={{ flex: '1 1 260px', display: 'grid', gap: 2 }}>
        <b style={{ fontSize: 14, color: SA.text, fontWeight: 600 }}>Show the email funnel tables (delivered → visits → replies)</b>
        <span data-funnel-copy style={small}>on when the delivered history is complete</span>
      </div>
      {isOwner ? (
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, color: SA.text }}>
          <input type="checkbox" aria-label="Show the email funnel tables" checked={!!data.funnel_tables} disabled={!!busy} onChange={e => setFunnelTables(e.target.checked)} /> On
        </label>
      ) : <span style={small}>{data.funnel_tables ? 'On' : 'Off'}</span>}
    </div>
  );
  const weekendDialog = weekendAsk && (
    <div role="dialog" aria-label="Weekend pulls and emails" data-weekend-dialog style={{ display: 'grid', gap: 10, padding: '12px 14px', borderRadius: 8, border: `1px solid ${SA.border}`, background: SA.inset }}>
      <span style={{ fontSize: 14, color: SA.text }}>
        {weekendAsk === 'ask' && `Turn on weekend pulls and emails? Adds 2 Apollo pull runs and 2 visitor emails a week (Saturday and Sunday, 6:30 / 7:00 AM PT) · ${measured}.`}
        {weekendAsk === 'sure' && 'This changes the schedule only - nothing is pulled or sent right now; the first Saturday run is the check. Monday\u2019s email then covers Sunday only. Are you sure?'}
      </span>
      <div style={{ display: 'flex', gap: 8 }}>
        {weekendAsk === 'ask' && <Btn style={{ height: 32 }} onClick={() => setWeekendAsk('sure')}>Continue</Btn>}
        {weekendAsk === 'sure' && <Btn primary style={{ height: 32 }} onClick={() => setWeekend(true)}>Yes, turn on weekends</Btn>}
        <Btn style={{ height: 32 }} onClick={() => setWeekendAsk(null)}>Cancel</Btn>
      </div>
    </div>
  );
  const sendNowDialog = sendNow && (
    <div role="dialog" aria-label="Send to team now" data-send-now-dialog style={{ display: 'grid', gap: 10, padding: '12px 14px', borderRadius: 8, border: `1px solid ${SA.border}`, background: SA.inset }}>
      <span style={{ fontSize: 14, color: SA.text }}>
        {sendNow.step === 'ask' && `Send ${NOW_WORDS[sendNow.kind]} to ${n(data.counts[sendNow.kind].count, 'recipient', 'recipients')}?`}
        {sendNow.step === 'again' && `${NOW_WORDS[sendNow.kind][0].toUpperCase()}${NOW_WORDS[sendNow.kind].slice(1)} already went out at ${when(sendNow.sent_at)} to ${n(sendNow.recipients, 'recipient', 'recipients')}. Send again?`}
        {sendNow.step === 'again2' && `This sends a second copy to ${n(data.counts[sendNow.kind].count, 'recipient', 'recipients')}. Are you sure?`}
      </span>
      <div style={{ display: 'flex', gap: 8 }}>
        {sendNow.step === 'ask' && <Btn primary style={{ height: 32 }} onClick={() => doSendNow(false)}>Send now</Btn>}
        {sendNow.step === 'again' && <Btn style={{ height: 32 }} onClick={() => setSendNow({ ...sendNow, step: 'again2' })}>Send again</Btn>}
        {sendNow.step === 'again2' && <Btn primary style={{ height: 32 }} onClick={() => doSendNow(true)}>Yes, send a second copy</Btn>}
        <Btn style={{ height: 32 }} onClick={() => setSendNow(null)}>Cancel</Btn>
      </div>
    </div>
  );

  const add = body => act('add', () => goalsApi.addTeamRecipient(businessId, body), r => { setAddress(''); flash(`Added · ${n(r.count, 'address', 'addresses')} on the list`, r.change_id); });
  const recipients = isOwner && (
    <section aria-label="Recipients" data-team-email-recipients style={{ display: 'grid', gap: 10 }}>
      <h3 style={h3Style}>Recipients</h3>
      <span style={small}>Only addresses at {domains || 'the sending mailbox’s domain'} can get team emails · up to {data.max}.</span>
      {data.recipients.length ? (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 480 }}>
            <thead><tr>{['Address', 'Visitor email', 'New-client alert'].map(h => <th key={h} scope="col" style={th}>{h}</th>)}<th scope="col" style={{ ...th, position: 'relative' }}><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>Actions</span></th></tr></thead>
            <tbody>
              {data.recipients.map(r => (
                <tr key={r.id} data-recipient-row={r.id}>
                  <td style={td}>{r.address}{!r.allowed && <span style={{ color: SA.warn, marginLeft: 8 }}>outside {domains} - won’t receive</span>}</td>
                  {['visitor_email', 'client_alert'].map(k => (
                    <td key={k} style={td}>
                      <input type="checkbox" aria-label={`${k === 'visitor_email' ? 'Visitor email' : 'New-client alert'} for ${r.address}`} checked={r[k]} disabled={!!busy}
                        onChange={e => act(`edit-${r.id}`, () => goalsApi.editTeamRecipient(businessId, r.id, { [k]: e.target.checked }), x => flash('Saved', x.change_id))} />
                    </td>
                  ))}
                  <td style={{ ...td, textAlign: 'right' }}>
                    <button type="button" className="ui-btn ui-btn--tertiary" disabled={!!busy} style={{ height: 28 }}
                      onClick={() => act(`remove-${r.id}`, () => goalsApi.removeTeamRecipient(businessId, r.id), x => flash(`Removed · ${n(x.count, 'address', 'addresses')} on the list`, x.change_id))}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <span style={small}>No recipients yet - nobody gets the team emails until you add them.</span>}
      <form onSubmit={e => { e.preventDefault(); if (address.trim()) add({ address: address.trim() }); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input type="email" aria-label="Add an address" placeholder={`name${data.domains[0] ? `@${data.domains[0]}` : '@company.com'}`} value={address} onChange={e => setAddress(e.target.value)}
          style={{ ...inputStyle, flex: '1 1 240px', height: 36 }} />
        <Btn primary type="submit" disabled={!!busy || !address.trim() || data.recipients.length >= data.max} style={{ height: 36 }}>Add</Btn>
      </form>
      {data.suggestions.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={small}>Members:</span>
          {data.suggestions.map(s => <Btn key={s.user_id} disabled={!!busy} style={{ height: 30, fontSize: 13 }} onClick={() => add({ member_user_id: s.user_id })}>Add {s.first_name}</Btn>)}
        </div>
      )}
    </section>
  );

  const sender = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 14, color: SA.text }}>Sent from</span>
      {isOwner && data.senders.length > 1 ? (
        <select aria-label="Sending mailbox" value={data.sender?.user_id || ''} disabled={!!busy} onChange={e => act('sender', () => goalsApi.updateTeamEmails(businessId, { sender_user_id: e.target.value }))} style={{ ...inputStyle, height: 36 }}>
          {data.senders.map(s => <option key={s.user_id} value={s.user_id}>{s.first_name}’s Microsoft 365 mailbox</option>)}
        </select>
      ) : <b style={{ fontSize: 14, color: SA.text }}>{data.sender ? `${data.sender.first_name}’s Microsoft 365 mailbox` : 'No sender yet'}</b>}
      {!isOwner && <span style={small}>The owner manages team emails.</span>}
    </div>
  );

  return (
    <section aria-label="Team emails" data-team-emails style={{ ...cardStyle, padding: 20, display: 'grid', gap: 16, maxWidth: 900 }}>
      <div style={{ display: 'grid', gap: 4 }}>
        <h2 style={{ ...h3Style, fontSize: 18 }}>Team emails</h2>
        <span style={small}>{'weekly_on' in data ? 'Three' : 'Two'} internal emails to the HomeLover team, sent from one member’s Microsoft 365 mailbox. Nothing here emails anyone outside {domains || 'the company'}.</span>
      </div>
      {banner}
      {sender}
      {data.scheduler && (
        <span data-scheduler-line style={small}>
          {data.scheduler.on ? `Scheduler: on since ${when(data.scheduler.boot_at)} · last tick ${data.scheduler.last_tick_at ? when(data.scheduler.last_tick_at) : 'not yet'} · ${data.scheduler.line}`
            : `Scheduler: not running in this server process (Render runs it; its startup log line reads "HomeLover scheduler on: ${data.scheduler.line}")`}
        </span>
      )}
      <div>{['visitor', 'client', ...('weekly_on' in data ? ['weekly'] : []), ...('funnel_on' in data ? ['funnel'] : []), ...('plan_on' in data ? ['plan'] : []), ...('monday_on' in data ? ['monday'] : [])].map(emailRow)}{weekendRow}{capRow}{funnelRow}</div>
      {weekendDialog}
      {sendNowDialog}
      {!isOwner && <span style={small}>{n(data.total, 'address is', 'addresses are')} on the list.</span>}
      {recipients}
      {note && (
        <div role="status" style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, color: SA.text }}>
          {note.text}
          {note.changeId && isOwner && <button type="button" className="ui-btn ui-btn--tertiary" style={{ height: 26 }} disabled={!!busy} onClick={() => { const id = note.changeId; setNote(null); undo(id); }}>Undo</button>}
        </div>
      )}
      {error && <ErrorNote message={error} />}
      <section aria-label="Last sends" style={{ display: 'grid', gap: 6 }}>
        <h3 style={h3Style}>Last 10 sends</h3>
        {data.sends.length ? data.sends.map(s => (
          <div key={s.id} data-send-row style={{ ...small, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ minWidth: 120 }}>{when(s.at)}</span>
            <span style={{ color: SA.text }}>{KIND_LABEL[s.kind]}{s.test ? ' (test)' : ''}</span>
            <span>{n(s.recipients, 'recipient', 'recipients')}</span>
            <span style={{ color: s.status === 'sent' ? SA.good : s.status === 'skipped' ? SA.muted : SA.warn }}>{STATUS_LABEL[s.status] || s.status}{s.error ? ` · ${s.error}` : ''}</span>
          </div>
        )) : <span style={small}>Nothing sent yet.</span>}
      </section>
      {data.changes.length > 0 && (
        <section aria-label="List changes" style={{ display: 'grid', gap: 6 }}>
          <h3 style={h3Style}>List changes</h3>
          {data.changes.map(c => (
            <div key={c.id} style={{ ...small, display: 'flex', gap: 10 }}>
              <span style={{ minWidth: 120 }}>{when(c.at)}</span>
              <span>{c.action === 'undo' ? 'Undo' : c.action === 'add' ? 'Added' : c.action === 'remove' ? 'Removed' : 'Edited'} · recipients: {c.count_before} → {c.count_after}{c.undone_at ? ' (undone)' : ''}</span>
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
