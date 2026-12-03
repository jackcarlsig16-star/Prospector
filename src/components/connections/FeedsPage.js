import { useCallback, useEffect, useState } from 'react';
import { KitPage, K2Button, K2Tag, SectionHead, DotGrid, Eyebrow } from '../../ui/kit2';
import { KIT2, kit2Ink } from '../../ui/tokens';
import { goalsApi } from '../salesAnalytics/goals/goalsApi';
import { ConfirmCard } from '../scout/ScoutActionCard';
import { FeedPill, NA_CSS } from '../salesAnalytics/goals/attention/attentionUi';
import { runFeed, syncAllStale, doneWords, timeWords, isBroken, STATUS_WORD } from '../salesAnalytics/goals/attention/feedRuns';
import { MicrosoftBox, FathomBox, ApolloBox } from './AccountBoxes';

// facade-v1 Stage 1 (P4 (3), Board 1 "Connections") - Settings › Connections is THE feeds page: the page header (K11)
// with the screen's one dot grid and "Sync all stale"; FEEDS, every feed with the same names and status words as Needs
// attention (one read: goals/attention) and one verb each; ACCOUNTS, three outlined boxes (Microsoft, Fathom, Apollo).
// Buttons by role (N9): Viewer none · Member the feed verbs + their own Connect · Admin + Backfill 14 d, Fill headcounts,
// Connect for another member. A member sees other members by first name and status only, never an address.
const md = d => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '?');
const at = iso => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const n = v => Number(v || 0).toLocaleString('en-US');
const ORDER = { failed: 0, stale: 1, running: 2 };

function bringsIn(s, { admin, summary, apolloRun, compact, onTeamEmails }) {
  const c = s.people_pull?.counts || {};
  switch (s.id) {
    case 'apollo': return compact ? `${apolloRun?.counts?.apollo_calls ?? '?'} calls` : `sequences, opens, replies${apolloRun?.counts?.apollo_calls != null ? ` · ${n(apolloRun.counts.apollo_calls)} Apollo calls last run` : ''}`;
    case 'outlook': return s.status === 'not_connected' ? 'your mail + meetings, metadata only' : `mail + meetings, metadata only${summary && !summary.unavailable ? ` · sent ${n(summary.sent)} · received ${n(summary.received)} · events ${n(summary.events)}${summary.since ? ` since ${at(summary.since).split(',')[0]}` : ''}` : ''}`;
    case 'visitors': return s.window?.window_end ? `company visits · window ${md(s.window.window_start)}–${md(s.window.window_end)} · ${n(s.window.companies)} companies` : 'company visits · no completed pull yet';
    case 'visitor_people': return `people on the Apollo list${c.contacts != null ? ` · ${n(c.contacts)} contacts` : ''} · 0 credits`;
    case 'headcount': return <>employee counts · <span style={{ color: KIT2.gap }}>{admin ? `uses credits: ${s.spend?.month ?? 0} of ${s.spend?.cap ?? '?'} this month` : 'uses credits (Admin runs it)'}</span></>;
    case 'tidy': return 'suggestions on Today';
    case 'research': return s.error ? <span style={{ color: KIT2.bad }}>{s.error}</span> : 'company research runs';
    case 'visitor_email': return <>the team's morning email · <button type="button" className="na-link" onClick={onTeamEmails}>Team emails ▸</button></>;
    case 'call_notes': return `Fathom recordings → call notes · ${n(s.stored)} stored`;
    default: return '';
  }
}

export default function FeedsPage({ business, microsoftResult, compact = false, onNav }) {
  const businessId = business.id;
  const [att, setAtt] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState('');
  const [synced, setSynced] = useState(null);
  const [sendCard, setSendCard] = useState(false);
  const [apolloRun, setApolloRun] = useState(undefined);
  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState(null);

  const load = useCallback((fresh = false) => goalsApi.attention(businessId, { fresh }).then(d => { setAtt(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let live = true;
    fetch(`/api/sales/${businessId}/runs?limit=1`).then(r => (r.ok ? r.json() : { runs: [] })).then(d => { if (live) setApolloRun(d.runs?.[0] || null); }).catch(() => { if (live) setApolloRun(null); });
    fetch(`/api/sales/${businessId}/connections/accounts`).then(r => (r.ok ? r.json() : Promise.reject(new Error(`accounts ${r.status}`)))).then(d => { if (live) setAccounts(d); }).catch(() => { if (live) setAccounts({ members: [] }); });
    return () => { live = false; };
  }, [businessId]);
  const outlookOn = att?.sources?.find(s => s.id === 'outlook')?.status;
  useEffect(() => {
    if (!outlookOn || outlookOn === 'not_connected') return undefined;
    let live = true;
    fetch('/api/microsoft/sync-summary').then(async r => { const d = await r.json().catch(() => ({})); if (live) setSummary(r.ok ? d : { unavailable: d.error }); }).catch(() => {});
    return () => { live = false; };
  }, [outlookOn]);

  const role = att?.role || 'viewer';
  const canEdit = role !== 'viewer', admin = role === 'admin';
  const run = async id => {
    if (id === 'visitor_email') { setSendCard(true); return; }
    setBusy(id); setNote('');
    try { setNote(await runFeed(businessId, id)); } catch (e) { setNote(`${id === 'backfill' ? 'Backfill' : att.sources.find(s => s.id === id)?.label}: ${e.message}`); }
    finally { setBusy(null); await load(true); }
  };
  const syncAll = async () => {
    setBusy('all'); setNote(''); setSynced(null);
    try { setSynced(await syncAllStale(businessId, att.sync_all)); } finally { setBusy(null); await load(true); }
  };
  const teamEmails = () => onNav?.('settings', 'team-emails');
  const connectOutlook = () => { const back = window.location.pathname + window.location.search; window.location.assign(`/api/microsoft/connect?return=${encodeURIComponent(back)}`); };

  if (error && !att) return <p role="alert" style={{ color: KIT2.bad }}>Connections: {error}</p>;
  const sources = att ? [...att.sources] : [];
  if (compact) sources.sort((a, b) => (ORDER[a.status] ?? 3) - (ORDER[b.status] ?? 3));
  const count = st => sources.filter(s => s.status === st).length;
  const lastSync = sources.filter(s => s.status === 'ok').map(s => s.last_at).filter(Boolean).sort().pop() || null;
  const scope = att ? `${sources.length} feeds · ${count('ok')} OK · ${count('stale')} stale · ${count('failed')} failed${compact ? '' : ` · 3 accounts · last sync ${timeWords(lastSync)}`}` : 'Reading the feeds…';

  const action = s => {
    if (!canEdit) return null;
    if (s.id === 'research') return <span className="na-mono">no control</span>;
    if (s.id === 'call_notes') return <span className="na-mono">arrives by itself</span>;
    if (s.id === 'visitor_email' && !s.verb) return <span className="na-mono">{/^Sent/.test(s.line || '') ? 'sent today' : s.line || ''}</span>;
    if (s.id === 'headcount' && !s.verb) return <span className="na-mono">Admin only</span>;
    if (s.verb === 'Connect') return <K2Button onClick={connectOutlook}>Connect ▸</K2Button>;
    const verb = compact ? { 'Sync now': 'Sync', 'Sync Outlook': 'Sync', 'Pull now': 'Pull', 'Pull people': 'Pull', 'Tidy now': 'Run', 'Fill headcounts': 'Fill' }[s.verb] || s.verb : s.verb;
    return (
      <span style={{ display: 'inline-flex', gap: 12, alignItems: 'center', whiteSpace: 'nowrap' }}>
        {!compact && admin && s.id === 'visitors' && <button type="button" className="na-link" disabled={!!busy} onClick={() => run('backfill')}>Backfill 14 d</button>}
        {s.verb && <K2Button disabled={!!busy || s.status === 'running'} onClick={() => run(s.id)}>{busy === s.id ? 'Working…' : verb}</K2Button>}
      </span>
    );
  };
  const ctx = { admin, summary, apolloRun, compact, onTeamEmails: teamEmails };

  return (
    <KitPage style={{ position: 'relative', minWidth: 0, color: KIT2.text }}>
      <style>{NA_CSS}{FEEDS_CSS}</style>
      <div className="na" data-connections="feeds" style={{ gap: 34 }}>
        <div data-connections-head style={{ position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          {!compact && <DotGrid style={{ top: -10, right: 0, width: 260, height: 120 }} />}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, position: 'relative', minWidth: 0 }}>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Eyebrow color={kit2Ink(business.color || KIT2.accent)}>Settings</Eyebrow><K2Tag>{business.name}</K2Tag></span>
            <h1 style={{ margin: 0, fontSize: compact ? 30 : 44, fontWeight: 600, letterSpacing: '-.03em', lineHeight: 1 }}>Connections</h1>
            <span className="na-mono" data-connections-scope>{scope}</span>
          </div>
          {canEdit && att?.sync_all && <K2Button style={{ position: 'relative', height: 34 }} disabled={!!busy || !att.sync_all.run.length} onClick={syncAll} data-sync-all>{busy === 'all' ? 'Syncing…' : 'Sync all stale'}</K2Button>}
        </div>
        {(synced || note) && <p role="status" className={synced ? 'na-done' : 'na-mono'} style={{ margin: '-18px 0 0' }} data-sync-done={synced ? '' : undefined}>{synced ? `✓ ${doneWords(synced)}` : note}</p>}
        {sendCard && <ConfirmCard card={{ verb: 'send_now', count: sources.find(s => s.id === 'visitor_email')?.recipients ?? 0, rows: [], summary: { will: 1, skipped: 0 } }}
          onCancel={() => setSendCard(false)} onConfirm={async () => { setSendCard(false); setBusy('visitor_email'); try { setNote(await runFeed(businessId, 'visitor_email')); } catch (e) { setNote(`Visitor email: ${e.message}`); } finally { setBusy(null); load(true); } }} />}

        <section className="na-sec" aria-label="Feeds" data-connections-feeds>
          <SectionHead title="Feeds" scope={compact ? null : canEdit ? 'the same lines as Needs attention, every one shown here' : 'view only · the buttons are your team’s'} />
          {!att ? <p className="na-mono">…</p> : compact ? (
            <div>
              {sources.map(s => (
                <div key={s.id} className="na-row" data-feed-row={s.id}>
                  <span className="na-rt"><b>{s.label}</b>{s.id === 'outlook' && <span className="na-mono"> · yours</span>}<br /><span className="na-mono">{s.last_at ? at(s.last_at) : '—'} · {bringsIn(s, ctx)}</span></span>
                  <FeedPill status={s.status} />
                  {action(s)}
                </div>
              ))}
            </div>
          ) : (
            <table className="cx-table">
              <thead><tr><th style={{ width: 170 }}>Feed</th><th style={{ width: 130 }}>Status</th><th style={{ width: 150 }}>Last run</th><th>Brings in</th><th style={{ width: 210, textAlign: 'right' }}>Action</th></tr></thead>
              <tbody>
                {sources.map(s => (
                  <tr key={s.id} data-feed-row={s.id} data-broken={isBroken(s) || undefined}>
                    <td className="cx-name">{s.label}{s.id === 'outlook' && <span className="na-mono"> · yours</span>}</td>
                    <td><FeedPill status={s.status}>{STATUS_WORD[s.status]}</FeedPill></td>
                    <td className="na-mono">{s.last_at ? at(s.last_at) : '—'}</td>
                    <td>{bringsIn(s, ctx)}</td>
                    <td style={{ textAlign: 'right' }}>{action(s)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="na-sec" aria-label="Accounts" data-connections-accounts>
          <SectionHead title="Accounts" scope={compact ? null : 'who is connected · never an address or a key'} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 16 }}>
            <MicrosoftBox result={microsoftResult} others={(accounts?.members || []).filter(m => !m.me)} canEdit={canEdit} compact={compact} />
            <FathomBox businessId={businessId} canEdit={canEdit} others={accounts?.members || []} compact={compact} />
            <ApolloBox businessId={businessId} />
          </div>
        </section>
      </div>
    </KitPage>
  );
}

const FEEDS_CSS = `
.cx-table{width:100%;border-collapse:collapse;font-size:13.5px;color:${KIT2.body}}
.cx-table th{height:36px;text-align:left;border-bottom:1px solid ${KIT2.line};font:500 11px 'Geist Mono',ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted}}
.cx-table td{height:44px;padding:4px 12px 4px 0;border-top:1px solid ${KIT2.hairline};vertical-align:middle}
.cx-table tbody tr:first-child td{border-top:0}
.cx-table td:last-child,.cx-table th:last-child{padding-right:0}
.cx-name{color:${KIT2.text};font-weight:500}
.cx-box-head{display:flex;align-items:center;gap:12px;padding:14px 18px}
.cx-box-head b{font-size:15px;flex:1;font-weight:600}
.cx-line{border-top:1px solid ${KIT2.hairline};padding:10px 18px;font-size:13.5px;color:${KIT2.body};display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.cx-who{font-weight:500;color:${KIT2.text};min-width:110px}
.cx-in{height:30px;width:64px;padding:0 10px;border-radius:8px;border:1px solid ${KIT2.line};background:transparent;color:${KIT2.text};font:400 13px 'Geist Mono',monospace}
`;
