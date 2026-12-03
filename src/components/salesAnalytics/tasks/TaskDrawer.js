import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SA, SA_THEME_CSS, SA_THEME_CLASS } from '../theme';
import { laWeekStart, laDateString } from '../periods';
import { roleAtLeast } from '../../../constants/roles';
import { useShellMe, useShellMembers, useShellTodayBadge } from '../shellReads';
import { goalsApi, TODOS_CHANGED, OPEN_GOALS_WEEK, OPEN_TASKS, OPEN_GOALS_TARGET } from '../goals/goalsApi';
import { fetchFlags, completeFlag, dropFlag, reassignFlag, announceFlagsChanged, FLAGS_CHANGED } from '../huddleApi';
import { memberLookup, ErrorNote, ShowingChip } from '../goals/goalsUi';
import { buildTaskGroups } from './taskGroups';
import { splitSnoozed } from '../../../constants/todoSnooze';
import { useLinkOptions } from './linkTargets';
import TaskRow, { linkBtn } from './TaskRow';
import TargetsList, { openTargets } from './TargetsList';
import SuggestedList from './SuggestedList';
import WaitingList from './WaitingList';
import SignalsList from './SignalsList';
import { TP_CSS } from './TodoPickers';
import FixtureDrawer from '../../../ui/overlay/FixtureDrawer';
import Popover from '../../../ui/overlay/Popover';
import { toast } from '../../../ui/overlay/Toast';
import { K2Button, K2Seg, FadedLine } from '../../../ui/kit2';
import { SCOUT_CAPTURE } from '../../scout/scoutActions';
import { writeOpenParams, announceOpen } from '../../scout/scoutOpen';

// task-drawer-v1 - a second view of the Goals to-dos, on every page of a workspace with Sales & Marketing on. Writes
// reuse the Goals/flag routes.
// facade-v1 Stage 2 (T7, specs/design/facade-v1/today/TodayTasks A, B, D) - the Tasks FIXTURE on the built
// FixtureDrawer (380, no backdrop, the page behind usable). Header: "+ To-do" (soft) opens the one Quick capture modal;
// the drawer's own add field and Paste notes are gone (both live there). Whose (segmented) + "To-dos ▾": one popover
// with the lists and their counts. Rows: Owner / Due / Link popovers, "Open in Today ▸" lands on that row.
// Opened by OPEN_TASKS { filter, view?, link? } - view 'overdue' = only the Overdue group (Needs attention's "Open ▸").
// localStorage key (per viewer convenience): prospector_task_drawer_open = '1' | '0'
const OPEN_KEY = 'prospector_task_drawer_open';
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } };
const writeOpen = v => { try { localStorage.setItem(OPEN_KEY, v ? '1' : '0'); } catch { /* private mode */ } };
const VIEWS = ['tasks', 'overdue', 'targets', 'suggested', 'signals', 'snoozed', 'waiting'];
const VIEW_LABEL = { tasks: 'To-dos', overdue: 'Overdue', targets: 'Targets', suggested: 'Suggested', signals: 'Signals', snoozed: 'Snoozed', waiting: 'Waiting on' };

export default function TaskDrawer({ businessId, compact, onOpenGoals }) {
  const [open, setOpen] = useState(readOpen);
  const [week] = useState(() => laWeekStart());
  const me = useShellMe();
  const [todos, setTodos] = useState([]);
  const [flags, setFlags] = useState([]);
  const [filter, setFilter] = useState('me');
  const [linkFilter, setLinkFilter] = useState(null); // { type, id } from a Goals "open tasks" link
  const [expanded, setExpanded] = useState(() => new Set());
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState('');
  const [targets, setTargets] = useState([]);
  const [suggested, setSuggested] = useState({ suggestions: [], last_run: null });
  const [view, setView] = useState('tasks');
  const [signals, setSignals] = useState([]);
  const [waiting, setWaiting] = useState([]);
  const [listsOpen, setListsOpen] = useState(false);
  const listsRef = useRef(null);

  const load = useCallback(() => Promise.all([goalsApi.weekGoals(businessId, week, week, 'todo'), fetchFlags(businessId), goalsApi.prospectTargets(businessId), goalsApi.suggestions(businessId), goalsApi.signals(businessId)])
    .then(([t, f, ts, sg, si]) => { setTodos(t); setFlags(f); setTargets(ts); setSuggested(sg); setSignals(si); setError(''); })
    .catch(e => setError(e.message)), [businessId, week]);
  // REV5 - what counterparts owe us, across partners; never mixed into our to-dos.
  const loadWaiting = useCallback(() => goalsApi.waitingRows(businessId).then(setWaiting).catch(() => setWaiting([])), [businessId]);
  // actions-v2 A7 / facade-v1 P3: the badge is Today's (the shell's read when the shell is there). The lists load on OPEN.
  const shellBadge = useShellTodayBadge(businessId);
  const [ownBadge, setOwnBadge] = useState(0);
  const badge = shellBadge ?? ownBadge;
  const hasShellBadge = shellBadge !== null;
  const loadBadge = useCallback(() => (hasShellBadge ? Promise.resolve() : goalsApi.today(businessId, { owner: 'me' }).then(d => setOwnBadge(d.badge || 0)).catch(() => setOwnBadge(0))), [businessId, hasShellBadge]);
  const members = useShellMembers(businessId, { onError: e => setError(e.message) });

  useEffect(() => {
    loadBadge();
    window.addEventListener(TODOS_CHANGED, loadBadge);
    return () => window.removeEventListener(TODOS_CHANGED, loadBadge);
  }, [loadBadge]);
  useEffect(() => {
    if (!open) return undefined;
    load(); loadWaiting();
    window.addEventListener(TODOS_CHANGED, load);
    window.addEventListener(TODOS_CHANGED, loadWaiting);
    window.addEventListener(FLAGS_CHANGED, load);
    return () => { window.removeEventListener(TODOS_CHANGED, load); window.removeEventListener(TODOS_CHANGED, loadWaiting); window.removeEventListener(FLAGS_CHANGED, load); };
  }, [open, load, loadWaiting]);
  useEffect(() => {
    const onOpenTasks = e => { const d = e.detail || {}; setLinkFilter(d.link || null); setFilter(d.filter || 'team'); setView(VIEWS.includes(d.view) ? d.view : 'tasks'); setOpen(true); };
    window.addEventListener(OPEN_TASKS, onOpenTasks);
    return () => window.removeEventListener(OPEN_TASKS, onOpenTasks);
  }, []);
  // A Goals link's filter lasts until the drawer closes; the next open is the plain list.
  useEffect(() => { writeOpen(open); if (!open) { setLinkFilter(null); setView('tasks'); setListsOpen(false); } }, [open]);
  const links = useLinkOptions(businessId, week);
  // Link chip names: fetched only once something is linked (metric names are built in).
  const needsNames = [...todos, ...flags].some(t => t.link_type && t.link_type !== 'metric') || (linkFilter && linkFilter.type !== 'metric');
  const loadLinks = links.load;
  useEffect(() => { if (open && needsNames) loadLinks(); }, [open, needsNames, loadLinks]);

  const lookup = useMemo(() => memberLookup(members), [members]);
  const meId = me?.profile?.id;
  const myRole = me?.memberships?.find(m => m.business_id === businessId)?.role;
  const canEdit = !!me && (me.profile?.is_platform_owner || roleAtLeast(myRole, 'member'));
  const canAdmin = !!me && (me.profile?.is_platform_owner || roleAtLeast(myRole, 'admin'));
  const today = laDateString();
  const inLink = t => !linkFilter || (t.link_type === linkFilter.type && t.link_id === linkFilter.id);
  // todo-events-v1 T6: a snoozed to-do is off the lists and the badge until its day (the one rule); Snoozed shows them.
  const { shown: liveTodos, snoozed: snoozedTodos } = splitSnoozed(todos, today);
  const snoozedView = view === 'snoozed';
  const listView = ['tasks', 'overdue', 'snoozed'].includes(view);
  const allGroups = meId ? buildTaskGroups({ todos: (snoozedView ? snoozedTodos : liveTodos).filter(inLink), flags: snoozedView ? [] : flags.filter(inLink), filter, meId, today }) : [];
  const groups = view === 'overdue' ? allGroups.filter(g => g.id === 'overdue') : allGroups;
  const flagIds = new Set(flags.map(f => f.id));
  const overdueN = (meId ? buildTaskGroups({ todos: liveTodos.filter(inLink), flags: flags.filter(inLink), filter, meId, today }) : []).find(g => g.id === 'overdue')?.items.length || 0;

  const run = async fn => { setError(''); try { await fn(); return true; } catch (e) { setError(e.message); return false; } };
  // todo-events-v1: Undo is the server's - the event the write returned (T4); a to-do is deleted by an admin only (T9).
  const undoWrite = g => () => run(() => goalsApi.undoTodoEvent(businessId, g.event_id));
  const removeMode = t => (!flagIds.has(t.id) && canAdmin ? 'delete' : 'drop');
  const setDone = (t, done) => run(async () => {
    if (flagIds.has(t.id)) {
      const who = t.contacts[0] || 'this prospect';
      if (!window.confirm(`Mark ${who} contacted and close the flag? (Same as Mark contacted in the Huddle.)`)) return;
      await completeFlag(businessId, t.id);
      announceFlagsChanged();
      return toast(`${who} marked contacted · flag closed`);
    }
    const g = await goalsApi.updateWeekGoal(businessId, t.id, { status: done ? 'done' : 'open' }, t);
    toast(done ? `Done: ${t.text}` : `Reopened: ${t.text}`, { undo: undoWrite(g) });
  });
  const toggleStep = (t, s) => run(async () => {
    await goalsApi.updateStep(businessId, s.id, { done: !s.done });
    if (flagIds.has(t.id)) announceFlagsChanged();
  });
  const reassign = (t, userId) => run(async () => {
    if (flagIds.has(t.id)) { await reassignFlag(businessId, t.id, userId); announceFlagsChanged(); }
    else await goalsApi.updateWeekGoal(businessId, t.id, { owner_user_id: userId || null }, t);
    toast(`${t.text} → ${lookup(userId || null).first}`);
  });
  const update = (t, patch) => run(() => goalsApi.updateWeekGoal(businessId, t.id, patch, t));
  const addStep = (t, text) => run(async () => {
    await goalsApi.createStep(businessId, t.id, { text, sort_order: t.steps.length });
    if (flagIds.has(t.id)) announceFlagsChanged();
  });
  const remove = t => run(async () => {
    if (!window.confirm(`Delete "${t.text}"? This can't be undone.`)) return;
    await goalsApi.deleteWeekGoal(businessId, t.id);
    toast(`Deleted: ${t.text}`);
  });
  const drop = t => run(async () => {
    if (flagIds.has(t.id)) {
      if (!window.confirm(`Drop the flag "${t.text}"? It closes without marking anyone contacted.`)) return;
      await dropFlag(businessId, t.id);
      announceFlagsChanged();
      return toast(`Flag dropped: ${t.text}`);
    }
    const g = await goalsApi.updateWeekGoal(businessId, t.id, { status: 'dropped' }, t);
    toast(`Dropped: ${t.text}`, { undo: undoWrite(g) });
  });
  // "Open in Today ▸": Today with that to-do's row in view (Scout's opener, ?tab=actions&open=todo:<id>).
  const openInToday = t => {
    const params = { tab: 'actions', open: `todo:${t.id}` };
    writeOpenParams(params);
    onOpenGoals();
    window.dispatchEvent(new Event(OPEN_GOALS_WEEK));
    announceOpen({ page: 'sales', params });
    if (compact) setOpen(false);
  };
  const toggleExpanded = id => setExpanded(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  // "Already here" from a promote: show that record in Sales & Marketing > Pipeline.
  const goPipeline = (view2, target = null) => {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', 'pipeline'); url.searchParams.set('view', view2); url.searchParams.delete('gview');
    window.history.replaceState(window.history.state, '', url);
    onOpenGoals();
    if (target) window.dispatchEvent(new CustomEvent(OPEN_GOALS_TARGET, { detail: { target } }));
    if (compact) setOpen(false);
  };
  const openRecord = already => goPipeline(already.type === 'partner' ? 'partners' : 'companies');
  // A duplicate pair from Suggested: Pipeline > Partner workflow filtered to both rows.
  const openPair = (ids, label) => goPipeline('partners', { partners: { ids, open: ids[0], label } });
  const addTodo = () => window.dispatchEvent(new CustomEvent(SCOUT_CAPTURE, { detail: { businessId, text: '' } }));

  const counts = { tasks: allGroups.filter(g => g.id !== 'done').reduce((n, g) => n + g.items.length, 0), overdue: overdueN, targets: openTargets(targets).length, suggested: suggested.suggestions.length, signals: signals.length, snoozed: snoozedTodos.length, waiting: waiting.length };
  const whose = [['me', 'Me'], ...members.filter(m => m.user_id !== meId).map(m => [m.user_id, lookup(m.user_id).first]), ['team', 'Team'], ['unassigned', 'Unassigned']];
  const loadNote = noteId => goalsApi.callNote(businessId, noteId);
  const act = { setDone, reassign, update, toggleStep, addStep, remove, drop, openInToday, loadNote };
  const row = t => (
    <TaskRow key={t.id} t={t} isFlag={flagIds.has(t.id)} isOpen={expanded.has(t.id)} onToggle={() => toggleExpanded(t.id)}
      members={members} lookup={lookup} meId={meId} links={links} today={today} week={week}
      can={{ edit: canEdit, remove: removeMode(t) }} act={act} />
  );
  const title = <>Tasks {badge > 0 && <span className="k2-mono" aria-label={`${badge} open`} style={{ marginLeft: 6 }}>{badge}</span>}</>;

  return (
    <FixtureDrawer id="tasks" label="Tasks" title={title} open={open} compact={compact} onClose={() => setOpen(false)}
      tools={canEdit ? <K2Button style={{ height: 32 }} onClick={addTodo} data-tasks-add>＋ To-do</K2Button> : null}>
      {open && (
        <div className={SA_THEME_CLASS} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-tasks-body>
          <style>{SA_THEME_CSS}{TP_CSS}{'[data-tasks-body] .k2-seg{flex-wrap:wrap}'}</style>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <K2Seg label="Whose to-dos" items={whose} value={listView ? filter : null} onChange={id => { setFilter(id); if (!listView) setView('tasks'); }} />
            <button ref={listsRef} type="button" className="k2-btn" style={{ height: 32 }} aria-haspopup="dialog" aria-expanded={listsOpen} onClick={() => setListsOpen(o => !o)} data-tasks-lists>{VIEW_LABEL[view]} ▾</button>
          </div>
          {listsOpen && (
            <Popover anchorRef={listsRef} label="Lists" width={240} roving="[role=option]" onClose={() => setListsOpen(false)}>
              <div role="listbox" aria-label="Lists">
                {VIEWS.map(v => <button key={v} type="button" role="option" aria-selected={view === v} className="tp-opt" onClick={() => { setView(v); setListsOpen(false); }} data-tasks-list={v}>{VIEW_LABEL[v]}<em>{counts[v]}</em></button>)}
              </div>
            </Popover>
          )}
          {view === 'targets' && <TargetsList businessId={businessId} targets={targets} canEdit={canEdit} onChanged={load} onOpenRecord={openRecord} members={members} />}
          {view === 'waiting' && <WaitingList businessId={businessId} rows={waiting} canEdit={canEdit} onChanged={loadWaiting}
            partnerName={id => (links.labelFor('partner', id) || '').replace(/^[^:]+: /, '')} />}
          {view === 'waiting' && !waiting.length && <p style={{ fontSize: 14, color: SA.muted, margin: 0 }}>Nothing owed to us right now.</p>}
          {view === 'signals' && <SignalsList businessId={businessId} signals={signals} canEdit={canEdit} onChanged={load}
            onOpenRecord={m => (m.type === 'target' ? setView('targets') : openRecord(m))} />}
          {view === 'suggested' && <SuggestedList businessId={businessId} data={suggested} canEdit={canEdit} onChanged={load} onOpenPair={openPair} />}
          {listView && linkFilter && <div><ShowingChip label={links.labelFor(linkFilter.type, linkFilter.id)} count={groups.reduce((n, g) => n + g.items.length, 0)} onClear={() => setLinkFilter(null)} /></div>}
          {me && !canEdit && <p style={{ fontSize: 13, color: SA.muted, margin: 0 }}>You have view access, so {listView ? 'to-dos are' : `${VIEW_LABEL[view].toLowerCase()} are`} read-only.</p>}
          {error && <ErrorNote message={error} />}
          {listView && groups.filter(g => g.items.length).map(g => (
            <section key={g.id} aria-label={g.label} data-tasks-group={g.id}>
              {g.id === 'done' ? (
                <button type="button" onClick={() => setShowDone(v => !v)} aria-expanded={showDone} style={{ ...linkBtn, textDecoration: 'none' }}>
                  {showDone ? '▾' : '▸'} {g.label} · <span className="td-num">{g.items.length}</span>
                </button>
              ) : (
                <>
                  <h3 style={{ margin: '0 0 8px', font: "600 14px 'Geist', ui-sans-serif, system-ui, sans-serif", color: g.id === 'overdue' ? SA.bad : g.id === 'flagged' ? SA.warn : SA.text }}>{g.label} <span className="k2-mono">{g.items.length}</span></h3>
                  <FadedLine />
                </>
              )}
              {(g.id !== 'done' || showDone) && <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} className="tk-list">{g.items.map(row)}</ul>}
            </section>
          ))}
          {listView && meId && !groups.some(g => g.items.length) && !error && <p style={{ fontSize: 14, color: SA.muted, margin: 0 }}>{view === 'overdue' ? 'Nothing overdue.' : snoozedView ? 'Nothing snoozed.' : 'Nothing here for this week.'}</p>}
        </div>
      )}
    </FixtureDrawer>
  );
}
