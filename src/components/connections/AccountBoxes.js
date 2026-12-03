import { useCallback, useEffect, useRef, useState } from 'react';
import { K2Button, OutlinedBox } from '../../ui/kit2';
import Popover from '../../ui/overlay/Popover';
import { KIT2 } from '../../ui/tokens';
import { FeedPill, InfoNote } from '../salesAnalytics/goals/attention/attentionUi';
import { fathomApi } from '../salesAnalytics/goals/fathomApi';
import { HELP as FATHOM_HELP } from '../salesAnalytics/goals/FathomCard';
import { mailboxConnectionProblem } from '../../utils/mailboxStatus';
import { connectMicrosoft, enableTeamSending, describeRun } from './microsoftConnect';

// facade-v1 Board 1 "Connections" › Accounts - three outlined boxes, hairline rows inside (no box in a box). Each
// keeps the routes its old card called. Other members show by first name and one pill - never an address, domain,
// access list, webhook id or count (N9).
const at = iso => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const WORD = { connected: 'Connected', failed: 'Needs attention', not_connected: 'Not connected' };
const pillOf = s => (s === 'connected' ? 'ok' : s === 'failed' ? 'failed' : 'not_connected');
const Head = ({ title, sub, children }) => <div className="cx-box-head"><b>{title} <span className="na-mono" style={{ fontWeight: 400 }}>· {sub}</span></b>{children}</div>;
const Other = ({ m, kind }) => <div className="cx-line" data-member-row={m.first}><span className="cx-who">{m.first}</span><FeedPill status={pillOf(m[kind])}>{WORD[m[kind]]}</FeedPill></div>;

export function MicrosoftBox({ result, others = [], canEdit }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [runs, setRuns] = useState(null);
  const load = () => fetch('/api/microsoft/status').then(r => r.json()).then(setStatus).catch(() => setStatus({ scopes: [], error: 'Couldn’t load the Microsoft connection' }));
  useEffect(() => { load(); }, []);
  const connected = !!status?.connected, healthy = connected && !status.error;
  const post = async (what, url) => { setBusy(what); setNote(''); const r = await fetch(url, { method: 'POST' }); const d = await r.json().catch(() => ({})); setBusy(''); load(); return { r, d }; };
  const check = async () => { const { r, d } = await post('check', '/api/microsoft/check'); setNote(r.ok ? `Checked just now - Microsoft answered${d.domain ? ` for a ${d.domain} mailbox` : ''}` : d.error || `Check failed (${r.status})`); };
  const disconnect = async () => { await post('disconnect', '/api/microsoft/disconnect'); setNote('Disconnected - Prospector deleted its stored Microsoft token'); setRuns(null); };
  const preview = async () => { const { r, d } = await post('preview', '/api/microsoft/sync?dry_run=1'); setRuns(r.ok ? d.folders : { error: d.error || `Preview failed (${r.status})` }); };
  const copyConsent = async () => { try { await navigator.clipboard.writeText(`${status.admin_consent.note}\n\n${status.admin_consent.url}`); setNote('Admin consent link copied - send it to your Microsoft admin'); } catch { setNote(status.admin_consent.url); } };
  const pill = status === null ? ['not_connected', '…'] : healthy ? ['ok', 'Connected'] : connected ? ['failed', 'Needs attention'] : ['not_connected', 'Not connected'];
  return (
    <OutlinedBox label="Microsoft" data-account="microsoft">
      <Head title="Microsoft" sub="your mailbox"><FeedPill status={pill[0]}>{pill[1]}</FeedPill></Head>
      {result && <div className="cx-line" role="status" style={{ color: result.ok ? KIT2.good : KIT2.bad }}>{result.text}</div>}
      {status?.configured === false && <div className="cx-line" data-microsoft-unconfigured style={{ color: KIT2.gap }}>This server has no Microsoft app settings, so it can't connect or refresh a mailbox. A stored connection is unchanged.</div>}
      {status?.problem
        ? <div className="cx-line" role="alert" data-microsoft-problem={status.problem.family} style={{ color: KIT2.bad }}>What is wrong: {status.problem.text}.</div>
        : status?.error && <div className="cx-line" role="alert" style={{ color: KIT2.bad }}>{status.error}</div>}
      {connected && <div className="cx-line" data-microsoft-facts>Mailbox at {status.domain || '—'} · organization {status.organization || '—'} · connected {at(status.connected_at)} · last refresh {status.last_refresh ? `${status.last_refresh.ok ? '' : 'failed '}${at(status.last_refresh.at)}` : 'not yet'}</div>}
      {connected && <div className="cx-line"><span className="na-mono">{status.scopes.filter(s => !/^(openid|offline_access)$/i.test(s)).join(' · ')} — reads mail and calendar; sends only the team emails, to the team's own list</span></div>}
      {healthy && status.team_email && status.team_email !== 'ready' && <div className="cx-line" data-team-email-reconnect><b>{status.team_email}.</b> The daily and Friday team emails wait for it.</div>}
      {canEdit && status && (
        <div className="cx-line">
          <K2Button disabled={status.configured === false || !!busy} onClick={connectMicrosoft}>{connected ? 'Reconnect' : 'Connect your Outlook'}</K2Button>
          {connected && <K2Button disabled={!!busy} onClick={check}>{busy === 'check' ? 'Checking…' : 'Check connection'}</K2Button>}
          {healthy && status.is_owner && !status.can_send && <K2Button disabled={!!busy} onClick={enableTeamSending}>Enable team email sending</K2Button>}
          {connected && <button type="button" className="na-link" disabled={!!busy} onClick={disconnect}>{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}</button>}
          {status.admin_consent && <button type="button" className="na-link" onClick={copyConsent}>Copy admin consent link</button>}
          <span style={{ flex: 1 }} />
          {healthy && <button type="button" className="na-link" disabled={!!busy} onClick={preview}>{busy === 'preview' ? 'Previewing…' : 'Preview sync ▸'}</button>}
        </div>
      )}
      {runs && <div className="cx-line na-mono" role="status" style={{ display: 'grid', gap: 3 }}>{runs.error ? runs.error : <><span>Preview - nothing stored:</span>{runs.map(f => <span key={f.folder}>{describeRun(f)}</span>)}</>}</div>}
      {note && <div className="cx-line na-mono" role="status">{note}</div>}
      {others.map(m => <Other key={m.user_id} m={m} kind="microsoft" />)}
    </OutlinedBox>
  );
}

// A one-line form in the built Popover (P2c): the key is pasted, sealed on the server and never shown again.
function KeyPop({ label, opener, busy, onConnect, compact }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  return (
    <>
      <button ref={ref} type="button" className="k2-btn" data-k2-shape="soft" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>{opener}</button>
      {open && (
        <Popover anchorRef={ref} label={label} align="end" width={320} compact={compact} onClose={() => setOpen(false)}>
          <form style={{ display: 'flex', gap: 8, padding: 6 }} onSubmit={e => { e.preventDefault(); if (key.trim()) { onConnect(key.trim()); setOpen(false); setKey(''); } }}>
            <input type="password" autoComplete="off" spellCheck={false} aria-label={label} placeholder="Paste the Fathom API key" value={key} onChange={e => setKey(e.target.value)} className="cx-in" style={{ flex: 1, width: 'auto' }} />
            <K2Button type="submit" disabled={busy || !key.trim()}>Connect</K2Button>
          </form>
        </Popover>
      )}
    </>
  );
}

export function FathomBox({ businessId, canEdit, others = [], compact }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [cap, setCap] = useState('');
  const load = useCallback(() => fathomApi.status(businessId).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  if (!data) return <OutlinedBox label="Fathom" data-account="fathom"><Head title="Fathom" sub="one per member" /><div className="cx-line na-mono">{error || '…'}</div></OutlinedBox>;
  const act = async (what, fn, done) => { setBusy(what); setNote(''); try { const r = await fn(); if (done) setNote(done(r)); await load(); } catch (e) { setNote(`${what} failed: ${e.message}`); } finally { setBusy(''); } };
  const byId = new Map(data.members.map(m => [m.user_id, m]));
  const rows = (others.length ? others : [{ user_id: data.me, first: 'You', me: true }]).map(o => ({ ...o, conn: byId.get(o.user_id) || null }));
  const x = data.extracts;
  const row = r => {
    const c = r.conn, on = !!c?.connected;
    const mine = r.user_id === data.me, may = canEdit && (mine || data.owner);
    const u = mine ? null : r.user_id;
    return (
      <div key={r.user_id} className="cx-line" data-fathom-row={on ? 'connected' : 'disconnected'}>
        <span className="cx-who">{r.first}{mine && <span className="na-mono"> (you)</span>}</span>
        <FeedPill status={on ? 'ok' : 'not_connected'}>{on ? 'Connected' : 'Not connected'}</FeedPill>
        <span className="na-mono" style={{ flex: 1 }}>{on && (mine || data.owner) ? [c.last_recording ? `last recording ${day(c.last_recording)}` : 'no recording yet', `${c.stored} stored`, c.webhook ? `webhook …${c.webhook_id_tail}` : 'webhook not registered'].join(' · ') : ''}</span>
        {may && on && <>
          <K2Button disabled={!!busy} onClick={() => act('Test', () => fathomApi.test(businessId, u), t => (t.last_recording ? `Fathom answered · last recording ${day(t.last_recording)}` : 'Fathom answered · no recording yet'))}>{busy === 'Test' ? 'Testing…' : 'Test'}</K2Button>
          {!c.webhook && <K2Button disabled={!!busy || window.location.protocol !== 'https:'} onClick={() => act('Register webhook', () => fathomApi.register(businessId, u), () => 'Webhook registered - the next recording arrives by itself')}>Register webhook</K2Button>}
          {!c.pull.finished && <K2Button disabled={!!busy} onClick={() => act('Pull', () => fathomApi.pull(businessId, u), p => `${p.stored} stored · ${p.already} already here`)}>{c.pull.more ? 'Pull more' : 'Pull 30 days'}</K2Button>}
          <button type="button" className="na-link" disabled={!!busy} onClick={() => act('Disconnect', () => fathomApi.disconnect(businessId, u), d => (d.webhook_deleted ? 'Disconnected - the webhook was removed from Fathom' : 'Disconnected - delete the webhook in Fathom › API Access'))}>Disconnect</button>
        </>}
        {may && !on && <KeyPop label={mine ? 'Your Fathom API key' : `Fathom API key for ${r.first}`} opener={mine ? 'Connect' : `Connect for ${r.first} ▾`} busy={!!busy} compact={compact}
          onConnect={k => act('Connect', () => fathomApi.connect(businessId, k, u), () => 'Connected - press Test to check the key')} />}
      </div>
    );
  };
  return (
    <OutlinedBox label="Fathom" data-account="fathom">
      <Head title="Fathom" sub="one per member"><InfoNote text={FATHOM_HELP.join(' ')} label="About Fathom" compact={compact} /></Head>
      {rows.map(row)}
      <div className="cx-line" data-fathom-cap>
        <span className="na-mono" style={{ flex: 1 }}>Calls read automatically today: {x.used} of {x.cap} · past the cap a call waits on Today for an Extract click</span>
        {canEdit && data.owner ? (
          <form style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} onSubmit={e => { e.preventDefault(); const v = Number(cap); if (cap === '' || !Number.isInteger(v)) return; act('Set cap', () => fathomApi.setCap(businessId, v), () => `Daily cap is now ${v}`).then(() => setCap('')); }}>
            <input type="number" min="0" max="200" aria-label="Daily cap" placeholder={String(x.cap)} value={cap} onChange={e => setCap(e.target.value)} className="cx-in" />
            <K2Button type="submit" disabled={!!busy || cap === ''}>Set cap</K2Button>
            <span className="na-mono">moves to Settings › Workspace in Stage 5</span>
          </form>
        ) : <span className="na-mono">cap: Owner / Admin</span>}
      </div>
      {note && <div className="cx-line na-mono" role="status" data-fathom-note>{note}</div>}
    </OutlinedBox>
  );
}

// Read-only (Apollo is managed in Apollo): the last snapshot's mailboxes, numbered - never the address. A leftover error
// code on an active mailbox is hover history (FIX connections-mailbox-status, unchanged).
export function ApolloBox({ businessId }) {
  const [boxes, setBoxes] = useState(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/sales/${businessId}/entities`).then(r => (r.ok ? r.json() : Promise.reject(new Error(`entities ${r.status}`)))).then(e => { if (live) setBoxes(e.mailboxes || []); }).catch(err => { if (live) setBoxes({ error: err.message }); });
    return () => { live = false; };
  }, [businessId]);
  const list = Array.isArray(boxes) ? boxes : [];
  const pill = boxes === null ? ['not_connected', '…'] : !list.length ? ['not_connected', 'Not connected'] : list.some(m => mailboxConnectionProblem(m)) ? ['failed', 'Needs attention'] : ['ok', 'Connected'];
  return (
    <OutlinedBox label="Apollo" data-account="apollo">
      <Head title="Apollo" sub="managed in Apollo · read-only here"><FeedPill status={pill[0]}>{pill[1]}</FeedPill></Head>
      {boxes?.error && <div className="cx-line" style={{ color: KIT2.bad }}>{boxes.error}</div>}
      {list.map((m, i) => {
        const problem = mailboxConnectionProblem(m), code = m.unlink_error_code;
        return (
          <div key={m.id || i} className="cx-line" data-mailbox-row>
            <span style={{ flex: 1 }}>Mailbox {i + 1}</span>
            {code && !problem
              ? <span className="na-mono" data-mailbox-history title={`Last error from Apollo: ${code}`} style={{ opacity: 0.6 }}>old error · {at(m.last_synced_at)}</span>
              : <span className="na-mono">{problem && code ? `${code} · ` : ''}{at(m.last_synced_at)}</span>}
            <FeedPill status={problem ? 'failed' : 'ok'}>{problem || 'Active'}</FeedPill>
          </div>
        );
      })}
    </OutlinedBox>
  );
}
