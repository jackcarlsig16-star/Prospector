import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { readOpenParam, clearOpenParam } from '../salesNav';
import { createPortal } from 'react-dom';
import { SA, SA_THEME_ROOT_ID } from '../theme';
import { goalsApi } from './goalsApi';
import { useShellMembers } from '../shellReads';
import { fetchOpportunities, createOpportunity, updateOpportunity, archiveOpportunity } from '../pipelineApi';
import OpportunityPanel from '../OpportunityPanel';
import CompanyPanel from './CompanyPanel';
import OwnerPill from '../OwnerPill';
import SheetUpdateDrawer from './SheetUpdateDrawer';
import SidePanel from '../SidePanel';
import VisitorReport from './VisitorReport';
import AddMenu from './AddMenu';
import AddFlows from './AddFlows';
import TypeChip, { typeSortValue } from './TypeChip';
import DataTable from '../../../ui/DataTable';
import EditableCell from '../../../ui/EditableCell';
import Button from '../../../ui/Button';
import Tag from '../../../ui/Tag';
import { priorityColor } from '../palette';
import * as Icons from '../../../ui/icons';
import CompaniesFilters, { FilterControls } from './CompaniesFilters';
import { KIT_EDITABLE } from '../../../ui/tokens';
import useMediaQuery from '../../../utils/useMediaQuery';
import { openTasks } from '../tasks/LinkedTasks';
import { laWeekStart } from '../periods';
import { FRAME_TOOLS_ID } from '../salesFrame';
import { numStyle, ErrorNote } from './goalsUi';
import { ownerChip } from './flowModel';
import { TEAM_LABEL } from '../../../constants/ownership';
import { CHANNEL_LABEL, CHANNEL_ICON, PRIORITY_WORD } from '../../../constants/salesChannels';
import { NOT_A_FIT, priorityValue } from './priorityActions';
import { toggleStar, pinAct, starLabel, EXPIRED_TITLE } from './pinStar';
import PinControl from './topTargets/PinControl';
import { TT_CSS } from './topTargets/topTargetsStyles';
import { PRIORITY_TYPES } from './companyPanelModel';
import { pageViews7d } from '../../../utils/visitorMetrics';
import {
  EMPTY_FILTERS, activeFilterCount, channelFromParam, companiesView, inChannel, ownersOf, stagesOf, readWindowParam, readVisitorParam, readAttentionParam, OPEN_COMPANIES_LIST, windowParam,
  readHidden, writeHidden, readSort, writeSort, readCollapsed, writeCollapsed, prioritySetLabel, PRIORITY_GROUPS, priorityGroup,
} from './companiesModel';

// sales-ia-v2 P1-P3 - Pipeline > Companies: every partner, employer and
// target (plus Apollo-only companies, website visitors and Scout signals
// under their channel buttons) on one table. Rows come from GET
// goals/pipeline-board; the UI filters, sorts and maps a color key to a token.
// companies-v2: the page actions sit in the frame row (#sales-frame-tools) in
// TABLE / SHEET / + Add groups (on a phone they wrap above the filter card);
// the filter card is CompaniesFilters; the table is grouped by priority
// (P3 / P4 / No priority folded by default, remembered), a header sort sorts
// inside each group, and the row bar + tint stay the stage band.
// Any row but a Scout signal opens CompanyPanel (P4: the same
// side panel + action bar for partner / employer / target / Apollo-only /
// visitor); "Open full card" from there goes to the record's own screen.
// Priority is read-only (the star is the pin, the one hand-set lift); every
// stage change, hide and remove gets a 10 s Undo.
export const BOARD_TOKENS = { green: SA.good, yellow: SA.warn, blue: SA.link, gray: SA.muted, light: SA.faint, faded: SA.track };
const TIER_RANK = { active: 0, 1: 1, 2: 2, 3: 3, 4: 4 };
const UNDO_MS = 10000; // REVISABLE (spec)
const md = d => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const tierLabel = t => (t === 'active' ? 'Active' : t ? `T${t}` : null);
const visitedLabel = r => (r.visited ? `${md(r.visited.last_visit)}${r.visited.visits_7d != null ? ` · ${r.visited.visits_7d}` : ''}` : null);
const tint = color => `color-mix(in srgb, ${BOARD_TOKENS[color]} 6%, transparent)`;
const HIGHLIGHT_MS = 1500;
const highlightTint = `color-mix(in srgb, ${SA.accent} 22%, transparent)`;
const Dim = () => <span className="ui-table__dim">—</span>;
const rowKey = r => `${r.type}-${r.id}`;
const CELL_FIELD = { next: 'next_step', due: 'next_step_due' };
const SIZE_TAG = { research: 'Research', manual: 'Typed', apollo: 'Apollo' };
const workCell = (n, late, what) => (n ? <span style={{ ...numStyle, color: late ? SA.bad : SA.text }} title={`${n} open ${what}${late ? ` · ${late} overdue` : ''}`}>{n}{late ? ' !' : ''}</span> : <Dim />);

// The focusTarget already opened (its n): this view unmounts when the window sends the user back to another Pipeline
// view, and the same target must not open its window again on the next visit to Companies.
let handledTarget = null;
export default function PipelineView({ businessId, canEdit, isAdmin = false, meId, onOpenPartner, onOpenCompanies, onOpenPeople, onReturn, focusTarget = null }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [pendingVisitor, setPendingVisitor] = useState(readVisitorParam); // FIX touch-truth T3: ?visitors=<company_key> resolves against the loaded rows
  const [channel, setChannel] = useState(() => (readVisitorParam() ? 'website' : channelFromParam(new URLSearchParams(window.location.search).get('channel'))));
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [pendingAttention, setPendingAttention] = useState(readAttentionParam); // campaign-tracking-v1 K9: ?attention=<kind> resolves against the attention route
  const [pendingWindow, setPendingWindow] = useState(readWindowParam); // visitor-trend-v1 T2: ?window=<start>_<end> resolves against the trend route
  useEffect(() => { const h = e => setPendingAttention(e.detail.attention); window.addEventListener(OPEN_COMPANIES_LIST, h); return () => window.removeEventListener(OPEN_COMPANIES_LIST, h); }, []);
  const [hidden, setHidden] = useState(readHidden);
  const [sort, setSort] = useState(readSort);
  const [chooser, setChooser] = useState(null); // DOMRect of the Columns button while the chooser is open
  const [sheetOpen, setSheetOpen] = useState(false); // phone filter sheet
  const [visitorsOpen, setVisitorsOpen] = useState(() => new URLSearchParams(window.location.search).get('visitors') === '1'); // the email's "30-day graph →" lands on the report
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [toast, setToast] = useState(null); // { text, undo? }
  const [busyId, setBusyId] = useState(null);
  const [panel, setPanel] = useState(undefined); // undefined = closed, null = new employer, object = edit
  const [panelKey, setPanelKey] = useState(readOpenParam); // row key open in the company panel (a copied link opens it)
  const [panelSection, setPanelSection] = useState(null); // 'people' = the window opens on its People card (FIX pipeline-quick-fixes-v1 A3)
  const [adding, setAdding] = useState(null); // 'partner' | 'target' | 'person' - the "+ Add ▾" side forms (Employer = the panel)
  const members = useShellMembers(businessId);
  const [reach, setReach] = useState(null); // homelover-flow-v1 F6: '<type>:<id>' -> { known, reached } (GET goals/reach)
  const [highlight, setHighlight] = useState(null); // row key kept tinted after the company panel closes (tinted while open via panelKey)
  const [editing, setEditing] = useState(null); // { key, col } of the one open cell editor
  const [saving, setSaving] = useState({}); // `${key}:${col}` -> value in flight, shown dimmed
  const [panelSaving, setPanelSaving] = useState(false);
  const [panelError, setPanelError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [toolsSlot, setToolsSlot] = useState(null);
  const undoTimer = useRef(null);
  const searchRef = useRef(null);
  const phone = useMediaQuery('(max-width: 760px)');
  // FIX pipeline-quick-fixes-v1 B2: "/" focuses the search when nothing is being typed into (desktop; the phone sheet has no shortcut).
  useEffect(() => {
    if (phone) return undefined;
    const onKey = e => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [phone]);
  useEffect(() => { setToolsSlot(document.getElementById(FRAME_TOOLS_ID)); }, []);
  // once per load: after the rows are in (it re-reads when they change), not once before and once after
  useEffect(() => { if (rows) goalsApi.reachAll(businessId).then(setReach).catch(() => setReach(null)); }, [businessId, rows]);
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => clearTimeout(t);
  }, [highlight]);
  useEffect(() => {
    if (!toast) return undefined;
    undoTimer.current = setTimeout(() => setToast(null), toast.undo ? UNDO_MS : 4000);
    return () => clearTimeout(undoTimer.current);
  }, [toast]);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (channel === 'all') url.searchParams.delete('channel'); else url.searchParams.set('channel', channel);
    window.history.replaceState(window.history.state, '', url);
  }, [channel]);
  // A copied ?window= link: the window comes from the trend route (its company and record keys), never from the URL alone;
  // an unknown window is dropped from the URL, so the list never sits on a dead filter.
  useEffect(() => {
    if (!pendingWindow) return undefined;
    let live = true;
    goalsApi.visitorsTrend(businessId, { days: 90 })
      .then(t => { if (!live) return; setFilters(f => ({ ...f, window: t.windows.find(x => x.start === pendingWindow.start && x.end === pendingWindow.end) || null })); })
      .catch(() => {}).finally(() => { if (live) setPendingWindow(null); });
    return () => { live = false; };
  }, [businessId, pendingWindow]);
  useEffect(() => {
    if (!pendingAttention) return undefined;
    let live = true;
    goalsApi.visitorsAttention(businessId)
      .then(a => { if (!live || !a[pendingAttention]) return; setFilters(f => ({ ...f, attention: { kind: pendingAttention, title: a[pendingAttention].title, record_keys: a[pendingAttention].rows.map(r => r.key) } })); })
      .catch(() => {}).finally(() => { if (live) setPendingAttention(null); });
    return () => { live = false; };
  }, [businessId, pendingAttention]);
  useEffect(() => {
    if (pendingWindow) return;
    const url = new URL(window.location.href);
    if (filters.window) url.searchParams.set('window', windowParam(filters.window)); else url.searchParams.delete('window');
    if (filters.attention) url.searchParams.set('attention', filters.attention.kind); else if (!pendingAttention) url.searchParams.delete('attention');
    if (filters.visitor) url.searchParams.set('visitors', filters.visitor.key);
    else if (!visitorsOpen && !pendingVisitor) url.searchParams.delete('visitors');
    window.history.replaceState(window.history.state, '', url);
  }, [filters.window, filters.visitor, filters.attention, pendingWindow, pendingVisitor, pendingAttention, visitorsOpen]);
  // A bar on the 30-day chart: that window's companies (companiesView shows them whatever the channel), the report closed
  // so the list is what's on screen.
  const pickWindow = w => { setFilters(f => ({ ...f, window: w })); setChannel('website'); setVisitorsOpen(false); load(); };
  useEffect(() => {
    if (!chooser) return undefined;
    const close = e => { if (!e.target.closest('[data-column-chooser]')) setChooser(null); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [chooser]);

  const load = useCallback(() => goalsApi.pipelineBoard(businessId, true)
    .then(r => { setRows(r); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);

  // company-workflow-v1 W3: Owner = the person (first name) wherever the record has one; the old text otherwise.
  const all = useMemo(() => {
    const first = new Map(members.map(m => [m.user_id, (m.name || '').split(' ')[0]]));
    return (rows || []).map(r => (r.owner_user_id && first.get(r.owner_user_id) ? { ...r, owner: first.get(r.owner_user_id) } : r));
  }, [rows, members]);
  const owners = useMemo(() => ownersOf(all), [all]);
  const stages = useMemo(() => stagesOf(all), [all]);
  const view = useMemo(() => companiesView(all, channel, filters), [all, channel, filters]);
  const set = (k, v) => setFilters(f => ({ ...f, [k]: v }));
  const nFilters = activeFilterCount(filters);
  const toggleGroup = id => setCollapsed(c => { const n = c.includes(id) ? c.filter(x => x !== id) : [...c, id]; writeCollapsed(n); return n; });
  const onSort = s => { setSort(s); writeSort(s); };
  const patchRow = (r, patch) => setRows(rs => rs.map(x => (rowKey(x) === rowKey(r) ? { ...x, ...patch } : x)));

  const starRow = async (r, action) => {
    const patch = await toggleStar(businessId, r, action);
    setRows(rs => rs.map(x => (x.id === r.id ? { ...x, ...patch } : x)));
  };
  // The company window's pin control: the star's reason popover, then the done line with Undo.
  const starWindow = async (r, action, reason) => {
    const out = await pinAct(businessId, r, action, reason);
    patchRow(r, out.patch);
    setToast({ text: out.text, undo: out.undo ? async () => patchRow(r, await out.undo()) : null });
  };
  const star = async r => {
    setBusyId(r.id);
    try { await starRow(r); } catch (e) { setToast({ text: e.message }); } finally { setBusyId(null); }
  };

  // A window opened from another Pipeline view (Top targets, People) goes back there when it closes.
  const returnTo = useRef(null);
  const panelRow = panelKey === null ? null : all.find(r => rowKey(r) === panelKey) || null;
  // The email's "Add →": the list narrows to that visitor and its window opens with Add to pipeline focused. A company
  // that has a record by now (added by hand or by the daily pull) has no visitor row left - the toast says so.
  useEffect(() => {
    if (!pendingVisitor || !rows) return;
    const hit = rows.find(r => r.type === 'visitor' && r.id === pendingVisitor);
    setPendingVisitor(null);
    if (!hit) { setToast({ text: 'That company is no longer waiting on the visitors list - it may already be in the pipeline.' }); return; }
    setFilters(f => ({ ...f, visitor: { key: hit.id, name: hit.name } }));
    setPanelSection('add');
    setPanelKey(rowKey(hit));
  }, [pendingVisitor, rows]);
  const closePanel = useCallback(() => {
    clearOpenParam();
    setPanelKey(null);
    setPanelSection(null);
    setHighlight(panelKey);
    const rowEl = document.querySelector(`[data-row][data-key="${panelKey}"]`);
    rowEl?.scrollIntoView({ block: 'nearest' });
    rowEl?.querySelector('[data-row-name]')?.focus({ preventScroll: true });
    const back = returnTo.current;
    returnTo.current = null;
    if (back) onReturn?.(back);
  }, [panelKey, onReturn]);
  const open = r => {
    returnTo.current = null;
    if (r.type === 'signal') return openTasks({ link: null, view: 'signals', filter: 'team' });
    return setPanelKey(rowKey(r));
  };
  // "Open full card": the record's own screen.
  const openFull = async r => {
    setPanelKey(null);
    if (r.type === 'partner') return onOpenPartner(r.id, r.name);
    if (r.type === 'target') return openTasks({ link: { type: 'target', id: r.id }, filter: 'team' });
    if (r.type === 'visitor') return setVisitorsOpen(true);
    if (r.type === 'apollo') return onOpenCompanies(laWeekStart(new Date(r.last_touch_at)));
    try {
      const opp = (await fetchOpportunities(businessId)).find(o => o.id === r.id);
      if (opp) { setPanel(opp); setPanelError(''); } else setToast({ text: `${r.name} is no longer in the pipeline.` });
    } catch (e) { setToast({ text: e.message }); }
  };
  // A visitor / Apollo-only row became (or already was) a record: show that record's panel.
  const converted = async created => { await load(); setPanelKey(`${created.type}-${created.id}`); };
  // FIX pipeline-quick-fixes-v1 A3: a record added from "+ Add ▾" - its row highlighted + scrolled to, its window open
  // (on the People card for a person); a parked person has no window, so the toast points at Pipeline › People.
  const added = async (record, { section = null, text = null } = {}) => {
    setAdding(null);
    await load();
    if (!record?.id) { if (text) setToast({ text }); return; }
    const key = `${record.type}-${record.id}`;
    setHighlight(key);
    setPanelSection(section);
    setPanelKey(key);
    setTimeout(() => document.querySelector(`[data-row][data-key="${key}"]`)?.scrollIntoView({ block: 'nearest' }), 0);
    if (text) setToast({ text });
  };
  const pickAdd = id => {
    if (id === 'employer') { setPanel(null); setPanelError(''); return; }
    setAdding(id);
  };
  // one-plus-button-v1: a record added from the header "+" (OPEN_PIPELINE_RECORD) - same landing as `added`.
  useEffect(() => {
    if (!focusTarget?.key || (focusTarget.n != null && focusTarget.n === handledTarget)) return;
    handledTarget = focusTarget.n ?? null;
    returnTo.current = focusTarget.from || null;
    added({ type: focusTarget.key.split('-')[0], id: focusTarget.key.slice(focusTarget.key.indexOf('-') + 1) }, { section: focusTarget.section || null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget]);
  const exportSheet = async () => {
    setExporting(true);
    try {
      const res = await fetch(goalsApi.pipelineBoardExportUrl(businessId, { type: filters.type, ownerTeam: filters.ownerTeam, owner: filters.owner, tier: filters.tier, q: filters.q }));
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Export failed (${res.status})`);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'joint-pipeline.xlsx';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { setToast({ text: e.message }); } finally { setExporting(false); }
  };
  const panelDo = async fn => {
    setPanelSaving(true); setPanelError('');
    try { await fn(); setPanel(undefined); load(); } catch (e) { setPanelError(e.message); } finally { setPanelSaving(false); }
  };
  const commitCell = async (r, col, value) => {
    const id = `${rowKey(r)}:${col}`;
    setEditing(null);
    setSaving(s => ({ ...s, [id]: value }));
    try {
      if (r.type === 'partner') await goalsApi.updatePartner(businessId, r.id, { next_step: value });
      else await updateOpportunity(businessId, r.id, col === 'next' ? { next_action: value } : { next_action_date: value });
      patchRow(r, { [CELL_FIELD[col]]: value });
    } catch (e) { setToast({ text: e.message }); } finally { setSaving(s => { const n = { ...s }; delete n[id]; return n; }); }
  };
  const editable = (r, col) => canEdit && (r.type === 'employer' || (r.type === 'partner' && col === 'next'));
  const cell = (r, col, type, render) => {
    if (!editable(r, col)) return render(r[CELL_FIELD[col]]);
    const key = rowKey(r);
    return (
      <EditableCell type={type} label={`${col === 'next' ? 'Next step' : 'Due'} for ${r.name}`} value={r[CELL_FIELD[col]]} render={render}
        editing={editing?.key === key && editing.col === col} saving={saving[`${key}:${col}`]}
        onEdit={() => setEditing({ key, col })} onCancel={() => setEditing(null)} onCommit={v => commitCell(r, col, v)}
        onTab={col === 'next' && r.type === 'employer' ? () => setEditing({ key, col: 'due' }) : undefined} />
    );
  };

  const starCell = r => {
    if (r.type !== 'partner' && r.type !== 'employer') return null;
    if (canEdit && r.pin_expired) return <PinControl row={r} canEdit onAct={action => starRow(r, action)} />;
    return canEdit
      ? <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm ui-btn--icon" disabled={busyId === r.id} aria-pressed={r.top} aria-label={starLabel(r)} onClick={() => star(r)}
        style={{ color: r.top ? SA.warn : SA.muted }}>{r.top ? '★' : '☆'}</button>
      : <span aria-label={r.top ? 'Top' : r.pin_expired ? EXPIRED_TITLE : undefined} data-pin-expired={r.pin_expired || undefined} title={r.pin_expired ? EXPIRED_TITLE : undefined} style={{ fontSize: 15, color: r.top || r.pin_expired ? SA.warn : SA.muted }}>{r.top ? '★' : '☆'}</span>;
  };
  const priorityCell = r => {
    if (!PRIORITY_TYPES.includes(r.type)) return <Dim />;
    const label = prioritySetLabel(r);
    const value = priorityValue(r);
    return value ? <Tag color={value === NOT_A_FIT ? SA.borderStrong : priorityColor(value)} title={label}><span style={numStyle}>{value === NOT_A_FIT ? 'Not a fit' : `P${value}`}</span></Tag> : <Dim />;
  };
  // homelover-flow-v1 F11: NEW (first seen on the site today) beside the name; F4: a deprioritized row says why; Tidy's "No date set" rides as a row hint.
  const nameCell = r => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <button type="button" data-row-name className="ui-link ui-link--cell" onClick={() => open(r)} style={r.deprioritized ? { color: SA.muted } : undefined}>{r.name}</button>
      {r.new_today && <span data-new-badge style={{ fontSize: 10, color: SA.accent, border: `1px solid ${SA.accent}`, borderRadius: 999, padding: '0 5px', flex: 'none' }}>NEW</span>}
      {r.deprioritized && <span data-deprioritized-hint title={r.deprioritized.note || undefined} style={{ fontSize: 11, color: SA.muted, whiteSpace: 'nowrap' }}>↓ deprioritized</span>}
      {!r.deprioritized && r.work?.todos_no_date > 0 && <span data-no-date-hint style={{ fontSize: 11, color: SA.warn, whiteSpace: 'nowrap' }} title={`${r.work.todos_no_date} open to-do${r.work.todos_no_date === 1 ? '' : 's'} without a date`}>No date set</span>}
    </span>
  );
  const ownerCell = r => { const o = ownerChip({ ownerUserId: r.owner_user_id, ownerTeam: r.owner_team, coOwnerName: r.co_owner_name, members, meId }); return r.owner || r.owner_user_id || o.kind === 'other' ? <span data-owner-cell={o.kind} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: o.dashed ? 'transparent' : o.color, border: o.dashed ? `1.5px dashed ${o.color}` : 'none', flex: 'none' }} />{r.owner || o.word}</span> : <Dim />; };
  const reachedCell = r => { const x = reach?.[`${r.type}:${r.id}`]; return x && x.known ? <span data-reached-cell style={numStyle} title={`${x.reached} of ${x.known} people reached · ${x.replies} replies`}>{x.reached}/{x.known}</span> : <Dim />; };
  const typeCell = r => <TypeChip row={r} />;
  const channelCell = r => {
    if (!r.channel || r.channel === 'unknown') return <Dim />;
    const Icon = Icons[CHANNEL_ICON[r.channel]];
    return <span data-channel-cell={r.channel} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: SA.soft }}>{Icon && <Icon size={14} />}{CHANNEL_LABEL[r.channel]}</span>;
  };
  const allColumns = [
    { id: 'top', label: 'Pinned', width: 38, fixed: true, render: r => <span style={{ display: 'block', textAlign: 'center' }}>{starCell(r)}</span> },
    { id: 'name', label: 'Company', width: 220, sticky: true, fixed: true, sortValue: r => r.name, render: nameCell, title: r => `${r.name}${r.record_id ? ` · ${r.record_id}` : ''}` },
    { id: 'type', label: 'Type', width: 116, sortValue: typeSortValue, render: typeCell },
    { id: 'channel', label: 'Channel', width: 112, sortValue: r => CHANNEL_LABEL[r.channel] || null, render: channelCell, title: r => CHANNEL_LABEL[r.channel] },
    { id: 'stage', label: 'Stage', width: 120, sortValue: r => r.stage_label, render: r => r.stage_label || <Dim />, title: r => r.stage_label },
    { id: 'priority', label: 'Priority', width: 150, sortValue: r => (r.not_a_fit ? 5 : r.priority), render: priorityCell },
    { id: 'tier', label: 'Tier', width: 56, sortValue: r => TIER_RANK[r.tier] ?? null, render: r => tierLabel(r.tier) || <Dim /> },
    { id: 'owner', label: 'Owner', width: 104, sortValue: r => r.owner, render: ownerCell, title: r => r.owner },
    { id: 'team', label: 'Team', width: 100, sortValue: r => TEAM_LABEL[r.owner_team] || null, render: r => (r.owner_team ? <OwnerPill row={r} /> : <Dim />) },
    { id: 'next', label: 'Next step', minWidth: 160, sortValue: r => r.next_step, render: r => cell(r, 'next', 'text', v => v || <Dim />), title: r => r.next_step },
    { id: 'due', label: 'Due', width: KIT_EDITABLE.dateWidth, sortValue: r => r.next_step_due, render: r => cell(r, 'due', 'date', v => (v ? <span style={numStyle}>{md(v)}</span> : <Dim />)),
      title: r => (r.type === 'partner' ? (r.next_step_due ? `Next meeting ${r.next_step_due}` : 'No next meeting set') : r.next_step_due) },
    { id: 'touch', label: 'Last touch', width: 84, sortValue: r => r.last_touch_at, render: r => (r.last_touch_at ? <span style={numStyle}>{md(r.last_touch_at)}</span> : <Dim />), title: r => r.last_touch_at && r.last_touch_at.slice(0, 10) },
    { id: 'visited', label: 'Visited', width: 92, sortValue: r => r.visited?.last_visit || null, render: r => (visitedLabel(r) ? <span style={numStyle}>{visitedLabel(r)}</span> : <Dim />),
      title: r => r.visited && `Last website visit ${r.visited.last_visit}${r.visited.visits_7d != null ? ` · ${pageViews7d(r.visited.visits_7d)}` : ''}${r.visited.priority ? ` · P${r.visited.priority}` : ''}` },
    { id: 'todos', label: 'To-dos', width: 72, sortValue: r => r.work?.todos || null, render: r => workCell(r.work?.todos, r.work?.todos_overdue, 'to-dos') },
    { id: 'waiting', label: 'Waiting', width: 76, sortValue: r => r.work?.waiting || null, render: r => workCell(r.work?.waiting, r.work?.waiting_overdue, 'waiting on them') },
    { id: 'lives', label: 'Covered lives', width: 104, sortValue: r => r.covered_lives, render: r => (r.covered_lives != null ? <span style={numStyle}>{r.covered_lives.toLocaleString('en-US')}</span> : <Dim />) },
    // company-workflow-v1 W4/W5: Employees (number + where it came from) and a partner's Reach / Clients - sortable.
    { id: 'employees', label: 'Employees', width: 116, sortValue: r => r.employees, render: r => (r.employees != null
      ? <span style={{ display: 'inline-flex', gap: 6, alignItems: 'baseline', whiteSpace: 'nowrap' }}><span style={numStyle}>{r.employees.toLocaleString('en-US')}</span>{SIZE_TAG[r.employees_source] && <span style={{ fontSize: 11, color: SA.muted }}>{SIZE_TAG[r.employees_source]}</span>}</span>
      : <Dim />), title: r => (r.employees != null ? `${r.employees.toLocaleString('en-US')} employees · ${SIZE_TAG[r.employees_source] || ''}` : undefined) },
    { id: 'reach', label: 'Reach', width: 92, sortValue: r => r.reach_employees, render: r => (r.reach_employees != null ? <span style={numStyle}>{r.reach_employees.toLocaleString('en-US')}</span> : <Dim />), title: () => 'Employees it covers across its clients (PEO / HR / benefit platforms)' },
    { id: 'clients', label: 'Clients', width: 76, sortValue: r => r.reach_clients, render: r => (r.reach_clients != null ? <span style={numStyle}>{r.reach_clients.toLocaleString('en-US')}</span> : <Dim />), title: () => 'Client companies it serves' },
    { id: 'record', label: 'Record ID', width: 92, sortValue: r => r.record_id, render: r => r.record_id || <Dim /> },
    // homelover-flow-v1 F6: reached n of m people (GET goals/reach, live).
    { id: 'reached', label: 'Reached', width: 80, sortValue: r => reach?.[`${r.type}:${r.id}`]?.reached ?? null, render: reachedCell, title: () => 'People reached of people known (emails · campaigns · logged touches)' },
  ];
  const columns = allColumns.filter(c => c.fixed || !hidden.includes(c.id));
  const toggleColumn = id => setHidden(h => { const n = h.includes(id) ? h.filter(x => x !== id) : [...h, id]; writeHidden(n); return n; });

  const compactRow = r => (
    <>
      <div style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontWeight: 500, color: SA.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nameCell(r)} {typeCell(r)}</span>
        <span style={{ fontSize: 12, color: SA.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {[r.stage_label, priorityValue(r) && (r.not_a_fit ? 'Not a fit' : `P${r.priority}`), tierLabel(r.tier), TEAM_LABEL[r.owner_team], r.owner, r.next_step_due && md(r.next_step_due), r.next_step && `Next: ${r.next_step}`,
            r.last_touch_at && `Touched ${md(r.last_touch_at)}`, visitedLabel(r) && `Visited ${visitedLabel(r)}`, r.work?.todos && `${r.work.todos} to-do${r.work.todos === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
        </span>
      </div>
      <span style={{ width: 44, height: 44, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{starCell(r)}</span>
    </>
  );

  const visible = view.rows;
  const sortLabel = sort && allColumns.find(c => c.id === sort.id)?.label;
  // "P1 · ACT TODAY 12": PRIORITY_WORD uppercased by CSS, in the level's pill hue; empty groups drop out.
  const groups = PRIORITY_GROUPS.map(id => {
    const p = id === 'none' ? null : Number(id.slice(1));
    const groupRows = visible.filter(r => priorityGroup(r) === id);
    return {
      id, rows: groupRows, collapsed: collapsed.includes(id), onToggle: () => toggleGroup(id),
      header: <><span className="ui-table__gword" style={p ? { '--gword-color': priorityColor(p) } : undefined}>{p ? `P${p} · ${PRIORITY_WORD[p]}` : 'No priority'}</span> <span className="ui-table__count">{groupRows.length}</span></>,
    };
  });
  const channelTotal = all.filter(r => inChannel(r, channel)).length;
  const rowStyle = r => ({ '--ui-row-tint': highlight === rowKey(r) || panelKey === rowKey(r) ? highlightTint : tint(r.color), '--ui-row-bar': BOARD_TOKENS[r.color] });

  // companies-v2 C2: TABLE · SHEET · + Add, each group with its tiny word; the short labels keep the old text as name + title.
  const actions = (
    <div data-page-actions className={phone ? 'ui-actions ui-actions--wrap no-print' : 'ui-actions no-print'}>
      <div role="group" aria-label="Table" data-action-group="table" className="ui-actions__group">
        <span className="ui-actions__word" aria-hidden="true">Table</span>
        {channel === 'website' && <button type="button" className="ui-btn ui-btn--secondary" onClick={() => setVisitorsOpen(true)} title="The 7-day visitor report, Export for Brad and the skip list"><Icons.IconGlobe size={14} />Visitor report</button>}
        {!phone && <button type="button" data-column-chooser className="ui-btn ui-btn--secondary" aria-expanded={!!chooser} onClick={e => { const rect = e.currentTarget.getBoundingClientRect(); setChooser(c => (c ? null : rect)); }}><Icons.IconColumns size={14} />Columns</button>}
      </div>
      {canEdit && <>
        <div role="group" aria-label="Sheet" data-action-group="sheet" className="ui-actions__group">
          <span className="ui-actions__word" aria-hidden="true">Sheet</span>
          <button type="button" className="ui-btn ui-btn--secondary" disabled={exporting} onClick={exportSheet} aria-label="Export joint sheet"
            title="Export joint sheet - Excel file of the partners, employers and targets under these filters (Apollo-only, visitors and signals left out), colored like the board"><Icons.IconDownload size={14} />{exporting ? 'Exporting…' : 'Export'}</button>
          <button type="button" className="ui-btn ui-btn--secondary" onClick={() => setUpdating(true)} aria-label="Update from sheet"
            title="Update from sheet - upload the joint sheet (.csv or .xlsx): preview what would change, tick, apply"><Icons.IconUpload size={14} />Update</button>
        </div>
        <div data-action-group="add" className="ui-actions__group"><AddMenu phone={phone} onPick={pickAdd} /></div>
      </>}
    </div>
  );
  const overlayRoot = document.getElementById(SA_THEME_ROOT_ID) || document.body;

  return (
    <section aria-label="Pipeline companies" data-pipeline-companies style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <style>{TT_CSS}</style>
      {phone ? actions : toolsSlot && createPortal(actions, toolsSlot)}
      <CompaniesFilters channel={channel} onChannel={setChannel} counts={rows ? view.counts : null} filters={filters} set={set} onClear={() => setFilters(EMPTY_FILTERS)}
        owners={owners} stages={stages} phone={phone} searchRef={searchRef} shown={visible.length} total={channelTotal} sortLabel={sortLabel || 'priority'}
        sheetOpen={sheetOpen} onOpenSheet={() => setSheetOpen(true)} />
      {error && <ErrorNote message={error} />}

      {rows && (
        // The module stays dark on screen in light mode; the kit's vars would go light here without the pin.
        <div className="ui-theme-dark">
          <DataTable label="Pipeline companies" columns={columns} groups={groups} rowKey={rowKey} rowStyle={rowStyle} sort={sort} onSort={onSort}
            dense pinUnder="[data-workspace-header]" compact={phone} renderCompact={compactRow} emptyText="No companies match these filters." />
        </div>
      )}

      {chooser && createPortal(
        <div data-column-chooser role="dialog" aria-label="Columns" className="no-print"
          style={{ position: 'fixed', top: chooser.bottom + 4, right: Math.max(8, window.innerWidth - chooser.right), zIndex: 4010, background: SA.surface, border: `1px solid ${SA.border}`, borderRadius: 10, padding: 8, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 200 }}>
          {allColumns.filter(c => !c.fixed).map(c => (
            <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', fontSize: 13, color: SA.text, cursor: 'pointer' }}>
              <input type="checkbox" checked={!hidden.includes(c.id)} onChange={() => toggleColumn(c.id)} />{c.label}
            </label>
          ))}
        </div>, overlayRoot)}
      {sheetOpen && createPortal(
        <div className="no-print" style={{ position: 'fixed', inset: 0, zIndex: 4003 }}>
          <div onClick={() => setSheetOpen(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)' }} />
          <div role="dialog" aria-label="Filters" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '80vh', overflowY: 'auto', background: SA.surface, borderTop: `1px solid ${SA.border}`, borderRadius: '14px 14px 0 0', padding: 16, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <FilterControls filters={filters} set={set} owners={owners} stages={stages} phone />
            {nFilters > 0 && <Button variant="tertiary" onClick={() => setFilters(EMPTY_FILTERS)}>Clear all</Button>}
            <button type="button" className="ui-btn ui-btn--secondary" style={{ width: '100%' }} onClick={() => setSheetOpen(false)}>Show {visible.length}</button>
          </div>
        </div>, overlayRoot)}
      {toast && createPortal(
        <div role="status" className="no-print" style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 4005, padding: '10px 16px', borderRadius: 10, background: SA.surface2, border: `1px solid ${SA.border}`, color: SA.text, fontSize: 14, display: 'flex', gap: 14, alignItems: 'center' }}>
          {toast.text}
          {toast.undo && <Button variant="tertiary" style={{ fontWeight: 600 }}
            onClick={async () => { const u = toast.undo; setToast(null); try { await u(); } catch (e) { setToast({ text: e.message }); } }}>Undo</Button>}
        </div>, overlayRoot)}

      {visitorsOpen && (
        <SidePanel label="Website visitors" width={1040} onClose={() => { setVisitorsOpen(false); load(); }}>
          <VisitorReport businessId={businessId} canEdit={canEdit} isAdmin={isAdmin} onPickWindow={pickWindow} />
        </SidePanel>
      )}
      {canEdit && <AddFlows businessId={businessId} members={members} adding={adding} onClose={() => setAdding(null)} companies={all.filter(r => ['partner', 'employer', 'target'].includes(r.type)).map(r => ({ type: r.type, id: r.id, name: r.name }))}
        onToast={setToast} onAdded={(record, opts) => added(record, opts)} />}
      {canEdit && updating && (
        <SheetUpdateDrawer businessId={businessId} onClose={() => setUpdating(false)}
          onApplied={r => { setToast({ text: `Updated ${r.applied}${r.failed.length ? ` · ${r.failed.length} not applied` : ''}` }); load(); }} />
      )}
      {panelRow && (
        <CompanyPanel businessId={businessId} row={panelRow} canEdit={canEdit} members={members} meId={meId} onStar={(action, reason) => starWindow(panelRow, action, reason)} onPatch={patch => patchRow(panelRow, patch)} onChanged={load} onToast={setToast}
          onConvert={converted} onClose={closePanel} onOpenFull={() => openFull(panelRow)} onOpenPeople={onOpenPeople && (c => { closePanel(); onOpenPeople(c); })} initialSection={panelSection} />
      )}
      {panel !== undefined && (
        <OpportunityPanel businessId={businessId} opportunity={panel} saving={panelSaving} error={panelError} readOnly={!canEdit} members={members} onClose={() => setPanel(undefined)}
          onSave={payload => panelDo(async () => {
            if (panel) return updateOpportunity(businessId, panel.id, payload);
            // The create route reuses a live opportunity with the same name first (opportunityMatch).
            const { reused, opportunity } = await createOpportunity(businessId, payload);
            if (reused) setToast({ text: `${opportunity.organization} is already in the pipeline - no new row added.` });
          })}
          onArchive={() => panelDo(() => archiveOpportunity(businessId, panel.id))} />
      )}
    </section>
  );
}
