import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import FixtureDrawer from '../../../ui/overlay/FixtureDrawer';
import { toast } from '../../../ui/overlay/Toast';
import { K2Button, K2Tag, SectionHead, OutlinedBox } from '../../../ui/kit2';
import { KIT2 } from '../../../ui/tokens';
import { goalsApi, OPEN_ATTENTION, OPEN_CONNECTIONS, OPEN_TASKS, TODOS_CHANGED } from './goalsApi';
import { openTasks } from '../tasks/LinkedTasks';
import { ConfirmCard } from '../../scout/ScoutActionCard';
import { acceptSummary } from '../tasks/intakeBody';
import TodayFixes from './today/TodayFixes';
import NoteReview from './today/NoteReview';
import { OPEN_COMPANIES_LIST } from './companiesModel';
import { FeedPill, InfoNote, NA_CSS } from './attention/attentionUi';
import { runFeed, syncAllStale, planWords, doneWords, feedLast, timeWords, isBroken } from './attention/feedRuns';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';

// facade-v1 Stage 1 (P4, Board 1 N1-N13) - the "Needs attention" fixture: the header button and the 440 px drawer.
// The button's number is the server's n (your own items + 1 per stale or failed feed you can act on); the drawer
// title prints the same n. Order: Needs you (non-zero rows only, each opens the list it counted) -> Feeds (stale,
// failed and running lines only, one verb each, "Sync all stale", the OK feeds as one mono line) -> Fix the list
// (team clean-up, shown, never counted). Page load reads goals/attention; opening the drawer reads it once more with
// fixes=1 (one request, attention() computed once); only a Sync button sends fresh=1. Viewers read: no buttons.
const MAX_SHOWN = 99;
const countWords = n => (n > MAX_SHOWN ? `${MAX_SHOWN}+` : String(n));
const plural = (n, one, many) => (n === 1 ? one : many);
// [key, scope, label(n), target]
const NEEDS = [
  ['overdue_todos', 'You', n => plural(n, 'overdue to-do', 'overdue to-dos'), 'tasks'],
  ['campaign_sends', 'You', n => plural(n, 'campaign send due', 'campaign sends due'), 'campaigns'],
  ['campaign_replies', 'You', n => plural(n, 'campaign reply to answer', 'campaign replies to answer'), 'campaigns'],
  ['overdue_waiting', 'Team', () => 'overdue waiting-on', 'waiting'],
  ['held_apollo', 'Team', n => plural(n, 'held Apollo move', 'held Apollo moves'), 'partners'],
  ['held_outlook', 'Team', n => plural(n, 'held Outlook move', 'held Outlook moves'), 'partners'],
  ['funnel_gaps', 'Team', n => plural(n, 'funnel gap', 'funnel gaps'), 'funnel'],
  ['context_proposals', 'Team', n => plural(n, 'context proposal to accept', 'context proposals to accept'), 'context'],
];
const openConnections = () => window.dispatchEvent(new Event(OPEN_CONNECTIONS));

// A page-load pull / Tidy failure (loop-quickfixes Q5) adds its words to the line's error; it never changes a status,
// so the count stays the server's.
const PAGE_LOAD = { apollo: 'apollo', visitors: 'visits', tidy: 'tidy' };
export function withPageLoad(sources, failures = {}) {
  return sources.map(s => { const f = failures[PAGE_LOAD[s.id]]; return f && s.status !== 'ok' && s.status !== 'running' ? { ...s, error: `on page load: ${f}` } : s; });
}

function FeedLine({ s, canEdit, busy, onRun, compact }) {
  const verb = canEdit ? s.verb : null;
  return (
    <div className="na-row" data-source={s.id}>
      <FeedPill status={s.status} />
      <span className="na-rt"><b>{s.label}</b>{s.id === 'outlook' && <span className="na-mono"> · yours</span>}<br /><span className="na-mono" data-feed-last>{feedLast(s)}</span></span>
      {s.status === 'failed' && s.error && <InfoNote text={s.error} label={`${s.label}: what failed`} compact={compact} />}
      {verb === 'Connect'
        ? <button type="button" className="na-link" onClick={openConnections}>Connect ▸</button>
        : verb && s.status !== 'running' && <K2Button disabled={!!busy} onClick={() => onRun(s)}>{busy === s.id ? 'Working…' : verb}</K2Button>}
    </div>
  );
}

export default function AttentionDrawer({ businessId, canEdit, isAdmin = false, compact, pageLoadFailures, onNav, icon = null, short = false }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [synced, setSynced] = useState(null);
  const [headcounts, setHeadcounts] = useState(false);
  const [sendCard, setSendCard] = useState(false);
  const [review, setReview] = useState(null);

  const load = useCallback(({ fresh = false, fixes = false } = {}) => goalsApi.attention(businessId, { fresh, fixes }).then(d => { setData(prev => ({ ...d, fixes: d.fixes || (fixes ? null : prev?.fixes) })); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener(OPEN_TASKS, close);
    return () => window.removeEventListener(OPEN_TASKS, close);
  }, []);

  const show = () => { window.dispatchEvent(new Event(OPEN_ATTENTION)); setOpen(true); setNote(''); setSynced(null); load({ fixes: true }); };
  const after = () => load({ fresh: true, fixes: true });
  const run = async s => {
    if (s.id === 'visitor_email') { setSendCard(true); return; }
    setBusy(s.id); setNote('');
    try { setNote(await runFeed(businessId, s.id)); }
    catch (e) { setNote(`${s.label}: ${e.message}`); }
    finally { setBusy(null); await after(); }
  };
  const sendNow = async () => {
    setSendCard(false); setBusy('visitor_email');
    try { setNote(await runFeed(businessId, 'visitor_email')); } catch (e) { setNote(`Visitor email: ${e.message}`); }
    finally { setBusy(null); await after(); }
  };
  const syncAll = async () => {
    setBusy('all'); setNote(''); setSynced(null);
    try { setSynced(await syncAllStale(businessId, data.sync_all, { headcounts: isAdmin && headcounts })); }
    finally { setBusy(null); setHeadcounts(false); await after(); }
  };
  const go = target => {
    setOpen(false);
    if (target === 'tasks') openTasks({ link: null, filter: 'me', view: 'overdue' });
    else if (target === 'waiting') openTasks({ link: null, filter: 'team', view: 'waiting' });
    else if (target === 'funnel') onNav('dashboard', 'funnel');
    else if (target === 'context') onNav('settings', 'company-context');
    else onNav('pipeline', target);
  };
  const openList = ({ tab, view, attention }) => {
    setOpen(false);
    const url = new URL(window.location.href);
    onNav(tab, view);
    url.searchParams.set('tab', tab); url.searchParams.set('view', view); url.searchParams.set('attention', attention);
    window.history.replaceState(window.history.state, '', url);
    window.dispatchEvent(new CustomEvent(OPEN_COMPANIES_LIST, { detail: { attention } }));
  };

  const n = data ? data.n : 0;
  const viewer = data?.role === 'viewer';
  const sources = data ? withPageLoad(data.sources, pageLoadFailures) : [];
  const shown = sources.filter(s => isBroken(s) || s.status === 'running');
  const okFeeds = sources.filter(s => s.status === 'ok');
  const lastOk = okFeeds.map(s => s.last_at).filter(Boolean).sort().pop() || null;
  const needs = data && !viewer ? NEEDS.filter(([k]) => (data.counts[k] || 0) > 0) : [];
  const red = data && !viewer ? data.scorecard_red || [] : [];
  const writerGap = data && !viewer ? data.writer_gap || null : null;
  const nameFix = item => { setOpen(false); window.dispatchEvent(new CustomEvent(SCOUT_CAPTURE, { detail: { businessId, origin: 'card', text: item.task } })); };
  const fixes = data?.fixes?.items || [];
  const stale = sources.filter(s => s.status === 'stale').length, failed = sources.filter(s => s.status === 'failed').length;
  const clear = !!data && !needs.length && !red.length && !writerGap && !shown.length && data.fixes && !fixes.length;
  const plan = data?.sync_all;
  const hc = sources.find(s => s.id === 'headcount');
  const okLine = `${compact ? `${okFeeds.length} more feed${okFeeds.length === 1 ? '' : 's'}` : okFeeds.map(s => s.label).join(' · ')} — OK · last sync ${timeWords(lastOk)}`;

  const label = short ? undefined : 'Needs attention';
  const button = !data
    ? <K2Button disabled aria-label={short ? 'Checking needs attention' : undefined}>{short ? '…' : 'Checking…'}</K2Button>
    : n
      ? <K2Button aria-haspopup="dialog" aria-expanded={open} aria-label={short ? `Needs attention, ${n}` : undefined} onClick={show} style={short ? { minWidth: 44, height: 44 } : undefined}>{icon}{label}<b style={{ fontVariantNumeric: 'tabular-nums' }}>{countWords(n)}</b></K2Button>
      : <K2Button aria-haspopup="dialog" aria-expanded={open} aria-label={short ? 'Needs attention: all clear' : undefined} onClick={show} style={short ? { minWidth: 44, height: 44 } : undefined}>{short ? '✓' : '✓ All clear'}</K2Button>;

  const body = data && (
    <div className="na">
      <style>{NA_CSS}</style>
      {clear ? (
        <>
          <p style={{ margin: 0, fontSize: 14, color: 'inherit' }}>Nothing needs you, every feed is fresh and there is nothing to clean up.</p>
          <span className="na-mono">{okFeeds.length} feeds OK · last sync {timeWords(lastOk)} · <button type="button" className="na-link" onClick={() => { setOpen(false); openConnections(); }}>All feeds ▸</button></span>
        </>
      ) : <>
        <span className="na-mono" data-attention-summary style={{ marginTop: -6 }}>
          {viewer ? 'View only · the buttons are your team’s' : `Yours ${data.mine} · team clean-up ${fixes.length} kind${fixes.length === 1 ? '' : 's'} · feeds ${stale} stale, ${failed} failed`}
        </span>
        {(needs.length + red.length > 0 || writerGap) && (
          <section className="na-sec" aria-label="Needs you" data-attention-needs>
            <SectionHead title="Needs you" scope="only what isn't zero" />
            {needs.map(([key, scope, words, target]) => (
              <div key={key} className="na-row" data-count={key}>
                <K2Tag>{scope}</K2Tag>
                <span className="na-rt"><b>{data.counts[key]}</b> {words(data.counts[key])}</span>
                <button type="button" className="na-link" onClick={() => go(target)}>Open ▸</button>
              </div>
            ))}
            {red.map(item => (
              <div key={item.key} className="na-row" data-scorecard-red={item.key}>
                <K2Tag>Team</K2Tag>
                <span className="na-rt"><b>{item.key}</b> {item.line.slice(item.key.length + 1)}<br /><span className="na-mono">{item.label}</span></span>
                {canEdit && <button type="button" className="na-link" onClick={() => nameFix(item)}>Name a fix ▸</button>}
              </div>
            ))}
            {writerGap && (
              <div className="na-row" data-writer-gap={writerGap.week_start}>
                <K2Tag>Team</K2Tag>
                <span className="na-rt">{writerGap.line}</span>
              </div>
            )}
          </section>
        )}
        <section className="na-sec" aria-label="Feeds" data-attention-feeds>
          <SectionHead title="Feeds"><button type="button" className="na-link" onClick={() => { setOpen(false); openConnections(); }}>All feeds ▸</button></SectionHead>
          {shown.length > 0 && (
            <OutlinedBox style={{ marginTop: 8 }}>
              <div className="na-box">
                {shown.map(s => <FeedLine key={s.id} s={s} canEdit={canEdit} busy={busy} onRun={run} compact={compact} />)}
                {canEdit && plan && (plan.run.length > 0 || plan.skip.length > 0 || isAdmin) && (
                  <div className="na-foot">
                    {isAdmin && hc && (
                      <label className="na-check"><input type="checkbox" checked={headcounts} onChange={e => setHeadcounts(e.target.checked)} data-headcount-optin /> <span>Also fill headcounts · <span style={{ color: KIT2.gap }}>uses Apollo credits: {hc.spend?.month ?? 0} of {hc.spend?.cap ?? '?'} this month</span></span></label>
                    )}
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <K2Button disabled={!!busy || (!plan.run.length && !(isAdmin && headcounts))} onClick={syncAll} data-sync-all>{busy === 'all' ? 'Syncing…' : 'Sync all stale'}</K2Button>
                      <span className="na-mono" style={{ fontSize: 11.5 }} data-sync-plan>{planWords(plan, { headcounts: isAdmin && headcounts })}</span>
                    </span>
                    {synced && <span className="na-done" role="status" data-sync-done>✓ {doneWords(synced)} <span className="na-mono">{new Date(synced.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span></span>}
                  </div>
                )}
              </div>
            </OutlinedBox>
          )}
          {sendCard && (
            <div style={{ marginTop: 8 }} data-send-now-card>
              <ConfirmCard card={{ verb: 'send_now', count: sources.find(s => s.id === 'visitor_email')?.recipients ?? 0, rows: [], summary: { will: 1, skipped: 0 } }} onConfirm={sendNow} onCancel={() => setSendCard(false)} />
            </div>
          )}
          {note && <p role="status" className="na-mono" style={{ margin: '8px 0 0' }}>{note}</p>}
          {okFeeds.length > 0 && <p className="na-mono" style={{ margin: '10px 0 0' }} data-feeds-ok>{okLine}</p>}
        </section>
        <TodayFixes businessId={businessId} canEdit={canEdit} data={data.fixes} compact={compact} onChanged={() => { load({ fixes: true }); window.dispatchEvent(new Event(TODOS_CHANGED)); }}
          onReview={noteId => setReview(noteId)} onOpenList={openList} />
      </>}
      {error && <p role="alert" className="na-mono" style={{ color: KIT2.bad, margin: 0 }}>{error}</p>}
    </div>
  );

  return (
    <>
      <span data-attention-button style={{ flex: 'none', display: 'inline-flex' }}>{button}</span>
      {createPortal(
        <FixtureDrawer id="attention" label="Needs attention" compact={compact} open={open} onClose={() => setOpen(false)}
          title={<>{n || !data ? 'Needs attention' : 'All clear'} {n > 0 && <span className="k2-mono" style={{ color: KIT2.text, fontWeight: 400 }} data-attention-n>{n}</span>}</>}>
          {open && (body || <p className="na-mono" role="status">Checking…</p>)}
        </FixtureDrawer>, document.body)}
      {review && <NoteReview businessId={businessId} noteId={review} compact={compact} onClose={() => setReview(null)}
        onAccepted={(k, nt, out) => { setReview(null); toast(`From ${nt.title ? `“${nt.title}”` : 'the notes'}: ${acceptSummary(k, out)}`); window.dispatchEvent(new Event(TODOS_CHANGED)); load({ fixes: true }); }} />}
    </>
  );
}
