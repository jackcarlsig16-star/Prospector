import { filedText } from '../../../utils/filedText';
import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SA, SA_TYPE, SA_THEME_CLASS, SA_THEME_ROOT_ID, saSans } from '../theme';
import Button from '../../../ui/Button';
import Tag from '../../../ui/Tag';
import { goalsApi, OPEN_ATTENTION, OPEN_CONNECTIONS, OPEN_TASKS } from './goalsApi';
import { triggerSync } from '../salesApi';
import { openTasks } from '../tasks/LinkedTasks';
import { timeAgo } from '../huddleView';
import { ErrorNote, numStyle } from './goalsUi';
import TodayFixes from './today/TodayFixes';

// actions-home-attention-v1 D2/D3/D5 - the "Needs attention (n)" / "All clear"
// button in the Actions frame row and its drawer: each sync source's state
// with the existing manual control beside it, the counts that need you (each
// opens the list it counts) and Paste call notes (the Tasks drawer's panel).
// One read (GET goals/attention); the drawer opening re-reads the held moves.
// A page-load pull / Tidy failure (pageLoadFailures, loop-quickfixes Q5) shows
// as Failed "on page load" until the source reports OK again. Viewers read.
// actions-v2 A4: "Fix the list" (TodayFixes) sits on top - its fixes count toward the number on the button.
// Stage 3 (P1 / P2): the drawer is 440 px over the list (a full sheet under 1100 px), and "Data feeds" under the fixes
// lists every feed with its last run - a failed one first, in red, counted once.
const WIDTH = 440;
const FEED_ORDER = { failed: 0, stale: 1 };
export const feedsFirst = sources => [...sources].sort((a, b) => (FEED_ORDER[a.status] ?? 2) - (FEED_ORDER[b.status] ?? 2));
const STATUS = { ok: ['OK', SA.good], stale: ['Stale', SA.warn], failed: ['Failed', SA.bad], running: ['Running', SA.accent], not_connected: ['Not connected', SA.borderStrong] };
const PAGE_LOAD = { apollo: 'apollo', visitors: 'visits', tidy: 'tidy' };
const ERR_SHOWN = 90;
export const BACKFILL_DAYS = 14; // REVISABLE (FIX visit-window-v1 W2)
const md = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const peoplePullText = p => {
  if (!p) return null;
  const unlinked = p.no_record > 0 ? ` · ${p.no_record} ${p.no_record === 1 ? 'person' : 'people'} in all without a company record` : '';
  if (p.error && !p.last_on) return `Visitor people: ${p.error}${unlinked}`;
  if (!p.last_on) return `Visitor people: not pulled yet${unlinked}`;
  const c = p.counts || {};
  return `Visitor people pulled ${md(p.last_on)} · ${c.contacts ?? 0} contact${c.contacts === 1 ? '' : 's'} on the list · ${filedText(c)}${c.created ? ` · ${c.created} compan${c.created === 1 ? 'y' : 'ies'} created` : ''}${unlinked}${p.error ? ` · last try failed: ${p.error}` : ''}`;
};
// FIX visit-window-v1 W6: "Window Oct 13–Oct 27 · 138 companies · last ok 2 h ago", or the gap.
export const windowText = w => (!w || !w.window_end ? 'No completed pull yet' : `Window ${md(w.window_start)}–${md(w.window_end)} · ${w.companies} compan${w.companies === 1 ? 'y' : 'ies'}${w.last_ok_at ? ` · last ok ${timeAgo(w.last_ok_at)}` : ''}`);

export function withPageLoad(sources, failures = {}) {
  return sources.map(s => {
    const f = failures[PAGE_LOAD[s.id]];
    return f && s.status !== 'ok' && s.status !== 'running' ? { ...s, status: 'failed', error: `on page load: ${f}` } : s;
  });
}
export const attentionN = (sources, counts) => sources.filter(s => s.status === 'stale' || s.status === 'failed').length + Object.values(counts).filter(n => n > 0).length;

async function syncOutlook() {
  const r = await fetch('/api/microsoft/sync', { method: 'POST' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Outlook sync failed (${r.status})`);
  return d;
}

function SourceLine({ s, canEdit, isAdmin, busy, onRun }) {
  const [label, tone] = STATUS[s.status] || STATUS.ok;
  const [more, setMore] = useState(false);
  // FIX visitor-email-top10-v1 V3b: Send now whenever the server says the day is missed or failed (s.send_now); the
  // route still refuses once the day's email went out.
  const control = { apollo: 'Sync now', outlook: 'Sync Outlook', visitors: 'Pull now', tidy: 'Tidy now', headcount: isAdmin ? 'Fill headcounts' : null, visitor_email: isAdmin && s.send_now ? 'Send now' : null }[s.id];
  const long = s.error && s.error.length > ERR_SHOWN;
  return (
    <li data-source={s.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: `1px solid ${SA.track}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: s.status === 'failed' ? SA.bad : SA.text, flex: '1 1 auto', minWidth: 0 }}>{s.label}</span>
        <Tag color={tone}>{label}</Tag>
        {canEdit && control && s.status !== 'not_connected' && <Button size="sm" disabled={busy || s.status === 'running'} disabledReason={s.status === 'running' ? 'Running now' : 'Working…'} onClick={() => onRun(s.id)}>{busy ? 'Working…' : control}</Button>}
      </div>
      <span style={{ fontSize: 12, color: SA.soft, ...numStyle }}>
        {s.status === 'not_connected'
          ? <>Not connected — <button type="button" className="ui-link" onClick={() => window.dispatchEvent(new Event(OPEN_CONNECTIONS))}>Connections</button></>
          : s.last_at ? `last ${timeAgo(s.last_at)}` : 'no run yet'}
        {s.left > 0 && <> · <span data-backlog style={{ color: SA.warn }}>{s.left} message{s.left === 1 ? '' : 's'} left</span>{canEdit && s.status !== 'running' && <> — <button type="button" className="ui-link" disabled={busy} onClick={() => onRun(s.id)}>Sync again</button></>}</>}
      </span>
      {s.id === 'visitors' && s.window && (
        <span data-visit-window style={{ fontSize: 12, color: SA.soft, ...numStyle, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>{windowText(s.window)}</span>
          {s.window.gap && <span data-visit-gap style={{ color: SA.warn }}>{s.window.window_end ? `Gap: nothing pulled since ${md(s.window.window_end)}` : 'Gap: no pull on record'}</span>}
          {isAdmin && s.status !== 'running' && <Button size="sm" variant="tertiary" disabled={busy} disabledReason="Working…" onClick={() => onRun('backfill')}>{busy ? 'Working…' : `Backfill ${BACKFILL_DAYS} days`}</Button>}
        </span>
      )}
      {s.id === 'visitor_email' && s.line && <span data-visitor-email-line style={{ fontSize: 12, color: SA.soft }}>{s.line}</span>}
      {s.id === 'headcount' && (
        <span data-headcount-line style={{ fontSize: 12, color: SA.soft, ...numStyle, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{s.line || 'No fill yet - the free paths run on first sight and on page load; Fill headcounts runs them all'}</span>
          {s.spend && <span>Apollo this month: {s.spend.month} of {s.spend.cap} credits · today {s.spend.today?.lookups ?? 0} of {s.spend.daily_cap} lookups</span>}
          {s.missing_headcount > 0 && <span data-missing-headcount>{s.missing_headcount} sequenced compan{s.missing_headcount === 1 ? 'y has' : 'ies have'} no headcount · the fill paths above add them; the rest are typed in on the company</span>}
        </span>
      )}
      {s.id === 'visitors' && s.people_pull && (
        <span data-people-pull style={{ fontSize: 12, color: s.people_pull.error ? SA.bad : SA.soft, ...numStyle, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>{peoplePullText(s.people_pull)}</span>
          {canEdit && s.status !== 'running' && <Button size="sm" variant="tertiary" disabled={busy} disabledReason="Working…" title={`Pull the people on the Apollo list "${s.people_pull.list || 'Prospector · Website visitors (export)'}" into their companies (0 credits)`} onClick={() => onRun('people')}>{busy ? 'Working…' : 'Pull visitor people now'}</Button>}
        </span>
      )}
      {s.error && (
        <span role="note" title={s.error} style={{ fontSize: 12, color: SA.bad, overflowWrap: 'anywhere' }}>
          {long && !more ? `${s.error.slice(0, ERR_SHOWN)}…` : s.error}
          {long && <> <button type="button" className="ui-link" onClick={() => setMore(m => !m)}>{more ? 'less' : 'more'}</button></>}
        </span>
      )}
    </li>
  );
}

const COUNT_LINES = [
  ['overdue_todos', 'Your overdue to-dos', 'tasks'],
  ['overdue_waiting', 'Overdue waiting-on', 'waiting'],
  ['campaign_sends', 'Your campaign sends due', 'campaigns'],
  ['campaign_replies', 'Campaign replies to answer', 'campaigns'],
  ['held_apollo', 'Held Apollo moves', 'partners'],
  ['held_outlook', 'Held Outlook moves', 'partners'],
  ['funnel_gaps', 'Funnel gaps', 'funnel'],
  ['context_proposals', 'Context proposals to accept', 'context'],
];

// app-shell-v2 Q8: mounted in the shell's header. icon = a glyph before the words; short = the count alone (phone top bar).
export default function AttentionDrawer({ businessId, canEdit, isAdmin = false, compact, pageLoadFailures, onNav, icon = null, short = false }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [fixN, setFixN] = useState(0);
  const [noteFeed, setNoteFeed] = useState(null); // call-note intake: the one feed the sync status does not carry
  const onFixes = useCallback((n, feeds = []) => { setFixN(n); setNoteFeed(feeds.find(f => f.id === 'call_notes') || null); }, []);

  const load = useCallback(fresh => goalsApi.attention(businessId, { fresh }).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(false); goalsApi.todayFixes(businessId).then(d => onFixes(d.items.filter(i => !i.id.startsWith('feed:')).length, d.feeds)).catch(() => {}); }, [load, businessId, onFixes]);
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener(OPEN_TASKS, close);
    return () => window.removeEventListener(OPEN_TASKS, close);
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);

  const show = () => { window.dispatchEvent(new Event(OPEN_ATTENTION)); setOpen(true); setNote(''); load(true); };
  const run = async id => {
    const source = id === 'backfill' || id === 'people' ? 'visitors' : id;
    setBusy(source); setNote('');
    try {
      if (id === 'apollo') await triggerSync(businessId);
      else if (id === 'outlook') await syncOutlook();
      else if (id === 'visitors') await goalsApi.visitPull(businessId, { force: true });
      else if (id === 'backfill') {
        const r = await goalsApi.visitPull(businessId, { backfillDays: BACKFILL_DAYS });
        return setNote(r.ran ? `Backfilled ${md(r.window.window_start)}–${md(r.window.window_end)}: ${r.counts.companies} compan${r.counts.companies === 1 ? 'y' : 'ies'} · ${r.counts.signals} new signal${r.counts.signals === 1 ? '' : 's'}` : `Website visitors: ${r.reason}`);
      }
      else if (id === 'people') {
        const r = await goalsApi.visitPeoplePull(businessId, { force: true });
        const c = r.counts || {};
        return setNote(r.ran ? `Visitor people: ${c.contacts} contact${c.contacts === 1 ? '' : 's'} on the list · ${filedText(c)} · ${c.already_in} already on file · ${c.created} compan${c.created === 1 ? 'y' : 'ies'} created` : `Visitor people: ${r.reason}`);
      }
      else if (id === 'headcount') {
        const r = await goalsApi.headcountFill(businessId, {});
        return setNote(r.ran ? `Headcounts: ${r.line}${r.credits ? ` · ${r.credits} credits` : ' · 0 credits'}` : `Headcounts: ${r.reason}`);
      }
      else if (id === 'tidy') await goalsApi.runTidy(businessId, { force: true });
      else if (id === 'visitor_email') {
        const r = await goalsApi.teamEmailSendNow(businessId);
        return setNote(`Visitor email: ${r.status === 'sent' ? `sent to ${r.recipients} recipient${r.recipients === 1 ? '' : 's'}` : `${r.status}${r.error ? ` — ${r.error}` : ''}`}`);
      }
      setNote(`${data.sources.find(s => s.id === id).label}: done`);
    } catch (e) { setNote(`${data.sources.find(s => s.id === source).label}: ${e.message}`); }
    finally { setBusy(null); await load(true); }
  };
  const go = target => {
    setOpen(false);
    if (target === 'tasks') openTasks({ link: null, filter: 'me' });
    else if (target === 'waiting') openTasks({ link: null, filter: 'team', view: 'waiting' });
    else if (target === 'funnel') onNav('dashboard', 'funnel');
    else if (target === 'context') onNav('settings', 'company-context');
    else onNav('pipeline', target);
  };

  const sources = data ? feedsFirst(withPageLoad(data.sources, pageLoadFailures)) : [];
  const n = data ? attentionN(sources, data.counts) + fixN : 0;
  const button = !data
    ? <Button variant="tertiary" disabled disabledReason="Checking…">{short ? '…' : 'Checking…'}</Button>
    : n
      ? <Button aria-haspopup="dialog" aria-expanded={open} aria-label={short ? `Needs attention, ${n}` : undefined} onClick={show} style={short ? { height: 44, minWidth: 44 } : undefined}>{icon}{!short && 'Needs attention '}<b style={numStyle}>{n}</b></Button>
      : <Button variant="tertiary" aria-haspopup="dialog" aria-expanded={open} aria-label={short ? "Needs attention: all clear" : undefined} onClick={show} style={short ? { height: 44, minWidth: 44 } : undefined}>{short ? icon || '✓' : 'All clear'}</Button>;
  const root = document.getElementById(SA_THEME_ROOT_ID) || document.body;

  return (
    <>
      <span data-attention-button style={{ flex: 'none', display: 'inline-flex' }}>{button}</span>
      {open && createPortal(
        <>
          {compact && <div onClick={() => setOpen(false)} className="no-print" style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 4001 }} />}
          <div className={`${SA_THEME_CLASS} no-print`} role="dialog" aria-modal={compact ? true : undefined} aria-labelledby="attention-drawer-title" data-attention-drawer
            style={{ ...saSans, position: 'fixed', top: 0, right: 0, bottom: 0, width: compact ? '100vw' : WIDTH, maxWidth: '100vw', boxSizing: 'border-box', zIndex: 4002, background: SA.ground, color: SA.text, borderLeft: `1px solid ${SA.border}`, display: 'flex', flexDirection: 'column', boxShadow: '-12px 0 32px rgba(0,0,0,0.35)' }}>
            <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 12px 12px 16px', borderBottom: `1px solid ${SA.border}` }}>
              <h2 id="attention-drawer-title" style={{ ...SA_TYPE.cardTitle, fontSize: 17, margin: 0, color: SA.text }}>{n ? `Needs attention · ${n}` : 'All clear'}</h2>
              <div style={{ flex: 1 }} />
              <Button className="ui-btn--icon" onClick={() => setOpen(false)} aria-label="Close needs attention" style={{ width: 36, height: 36, fontSize: 20 }}>×</Button>
            </header>
            <div style={{ flex: '1 1 auto', overflowY: 'auto', padding: '8px 16px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
              {error && <ErrorNote message={error} />}
              {!canEdit && <p style={{ fontSize: 13, color: SA.muted, margin: 0 }}>You have view access, so this is read-only.</p>}
              <TodayFixes businessId={businessId} canEdit={canEdit} onCount={onFixes} />
              <section aria-label="Data feeds" data-attention-feeds>
                <h3 className="ui-group-label" style={{ margin: '8px 0 0' }}>Data feeds</h3>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {sources.map(s => <SourceLine key={s.id} s={s} canEdit={canEdit} isAdmin={isAdmin} busy={busy === s.id} onRun={run} />)}
                  {noteFeed && (
                    <li data-source="call_notes" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderTop: `1px solid ${SA.track}` }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 32 }}><span style={{ fontSize: 14, fontWeight: 600, color: SA.text, flex: '1 1 auto' }}>{noteFeed.label}</span><Tag color={noteFeed.status === 'ok' ? SA.good : SA.borderStrong}>{noteFeed.status === 'ok' ? 'OK' : 'None yet'}</Tag></div>
                      <span style={{ fontSize: 12, color: SA.soft, ...numStyle }}>{noteFeed.line}</span>
                    </li>
                  )}
                </ul>
                {note && <p role="status" style={{ fontSize: 12, color: SA.soft, margin: '6px 0 0' }}>{note}</p>}
              </section>
              <section aria-label="Needs you">
                <h3 className="ui-group-label" style={{ margin: 0 }}>Needs you</h3>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {COUNT_LINES.map(([key, label, target]) => {
                    const c = data?.counts?.[key] ?? 0;
                    return (
                      <li key={key} data-count={key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: `1px solid ${SA.track}`, fontSize: 14 }}>
                        <span style={{ flex: '1 1 auto', color: c ? SA.text : SA.soft }}>{label}</span>
                        {c
                          ? <button type="button" className="ui-link" style={numStyle} aria-label={`${label}: ${c} - open`} onClick={() => go(target)}>{c} →</button>
                          : <span style={{ ...numStyle, color: SA.soft }}>0</span>}
                      </li>
                    );
                  })}
                </ul>
              </section>
              {canEdit && (
                <section aria-label="Quick add">
                  <h3 className="ui-group-label" style={{ margin: '0 0 8px' }}>Quick add</h3>
                  <Button onClick={() => { setOpen(false); openTasks({ link: null, filter: 'me', paste: true }); }}>📝 Paste call notes</Button>
                </section>
              )}
            </div>
          </div>
        </>, root)}
    </>
  );
}
