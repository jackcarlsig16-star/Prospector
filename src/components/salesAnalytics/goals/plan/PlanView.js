import { Fragment, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SA } from '../../theme';
import { goalsApi, OPEN_ADMIN } from '../goalsApi';
import { numStyle, inputStyle, ErrorNote } from '../goalsUi';
import useMediaQuery from '../../../../utils/useMediaQuery';
import Button from '../../../../ui/Button';
import FilterSelect from '../../../../ui/FilterSelect';
import { exportWidgetCsv } from '../../exportCsv';
import { Status, Gap, Bullet, Owner, MeasureTag, DetailBand, Legend, Icon, lbl, note, rule } from './PlanParts';
import PlanEdit from './PlanEdit';
import PlanDrill from './PlanDrill';
import PlanCampaigns from '../campaigns/PlanCampaigns';
import { num, value, longDay, periodWord, defaultOpen, visibleRows, hasChildren, PLAN_CSV, csvRows } from './planText';

// company-plan-v1 Stage 2 - Dashboard › Plan, drawn to specs/design/plan (P1-P41): one vision sentence; one tree of
// goal lines (company goals -> quarters -> months -> weeks) with the owner, the period, the to-date, a bullet bar with
// the pace tick, the goal and a status word; gaps as dashed amber, never left out; a detail band with the compact funnel
// under a company goal; the owners x verticals card; the edit panel; the drill-down to Today. Every number is read by
// GET goals/plan - nothing here has an input for a "to date". A Viewer reads: no pencil, no ⋯, no + Goal (P30).
// Before a year has any line the page opens on the next one, and the current year reads as its remainder: this week's
// Scorecard goals, read-only (Q9).
// localStorage key prospector_plan_open: { '<workspace>:<year>': [ids of the opened lines] } - which carets were left
// open (P5). A convenience only: absent or malformed, the default open state stands.
// Every write ends in a done line under the header (or its error); opening a panel clears the last one, so a line on
// screen is always about the write just made.
const OPEN_KEY = 'prospector_plan_open';
const readOpen = key => { try { const v = JSON.parse(window.localStorage.getItem(OPEN_KEY) || '{}')[key]; return Array.isArray(v) ? new Set(v) : null; } catch { return null; } };
const writeOpen = (key, set) => { try { const all = JSON.parse(window.localStorage.getItem(OPEN_KEY) || '{}'); window.localStorage.setItem(OPEN_KEY, JSON.stringify({ ...(all && typeof all === 'object' ? all : {}), [key]: [...set] })); } catch { /* the page works without it */ } };
const GRID = '1fr 96px 92px 76px 150px 76px 112px 34px';
const card = { background: SA.surface, border: `1px solid ${SA.border}`, borderRadius: 14 };
const linkBtn = { background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 12.5, whiteSpace: 'nowrap' };
const iconBtn = { background: 'none', border: 0, color: SA.muted, cursor: 'pointer', font: 'inherit', padding: 4, borderRadius: 6, lineHeight: 1 };

function RowMenu({ row, canAddVertical, onEdit, onDrill, onVertical, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const away = e => { if (!ref.current?.contains(e.target)) onClose(); };
    const key = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('mousedown', away); window.addEventListener('keydown', key);
    ref.current?.querySelector('button')?.focus();
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', key); };
  }, [onClose]);
  const item = (label, fn) => <button type="button" role="menuitem" key={label} onClick={() => { onClose(); fn(); }} style={{ background: 'none', border: 0, color: SA.text, textAlign: 'left', padding: '8px 12px', cursor: 'pointer', font: 'inherit', fontSize: 13, whiteSpace: 'nowrap' }}>{label}</button>;
  return (
    <div ref={ref} role="menu" aria-label={`Actions for ${row.name}`} data-plan-menu style={{ position: 'absolute', right: 0, top: '100%', zIndex: 20, background: SA.surface2, border: `1px solid ${SA.border}`, borderRadius: 8, display: 'flex', flexDirection: 'column', minWidth: 170, boxShadow: '0 8px 24px rgba(0,0,0,.4)' }}>
      {row.can_edit && item('Edit', onEdit)}
      {item('Drill down to Today', onDrill)}
      {canAddVertical && item('+ A vertical’s line under it', onVertical)}
    </div>
  );
}

// Q9: the current year before it has a plan - this week's Scorecard goals, read-only, so "Open Today" works from day one.
function Remainder({ businessId, year, onNav, narrow }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { let on = true; goalsApi.weekly(businessId, 2).then(d => on && setData(d)).catch(e => on && setError(e.message)); return () => { on = false; }; }, [businessId]);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <span style={note}>Loading this week’s goals…</span>;
  const rows = data.metrics.filter(m => m.this_week.goal != null);
  return (
    <section data-plan-remainder aria-label={`${year} remainder`} style={{ ...card, overflow: 'hidden' }}>
      <div style={{ padding: '14px 18px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <span><span style={{ fontWeight: 600, fontSize: 15, color: SA.text }}>{year} remainder</span><span style={{ ...note, marginLeft: 10 }}>This week’s Scorecard goals, read-only. There is no {year} goal above them.</span></span>
        <button type="button" style={linkBtn} onClick={() => onNav('actions', null)}>Open Today ▸</button>
      </div>
      {rows.length === 0 ? <div style={{ ...note, padding: '0 18px 16px' }}>No goal is typed for this week. Type one on the Scorecard.</div> : rows.map(m => {
        const unit = m.unit, row = { target: m.this_week.goal, to_date: m.this_week.to_date, expected: null, measure: { unit } };
        return (
          <div key={m.key} data-plan-remainder-row={m.key} style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr auto' : '1fr 90px 150px 90px 150px', gap: '4px 10px', alignItems: 'center', minHeight: 40, padding: '6px 18px', borderTop: rule, fontSize: 13, color: SA.soft }}>
            <span style={{ color: SA.text, fontWeight: 500 }}>{m.name} <MeasureTag>Scorecard · this week</MeasureTag></span>
            <span style={{ ...numStyle, textAlign: 'right', color: SA.text }}>{value(m.this_week.to_date, unit)}</span>
            {!narrow && <Bullet row={row} />}
            {!narrow && <span style={{ ...numStyle, textAlign: 'right' }}>{value(m.this_week.goal, unit)}</span>}
            {!narrow && <span style={note}>{m.this_week.pace == null ? '' : `on pace for ~${num(m.this_week.pace)}`}</span>}
          </div>
        );
      })}
    </section>
  );
}

// P17-P23 + ruling C-7: one row per vertical; an owner exists through a goal line, so Assign picks the member and opens
// "+ Goal for <vertical>" with the owner set. A vertical keeps its actuals with no owner and no lines.
function Owners({ data, lookup, isOwner, narrow, onAssign }) {
  const [picking, setPicking] = useState(null);
  const V = data.verticals;
  const ownerCell = r => (r.owner ? <Owner owner={r.owner} lookup={lookup} /> : r.vertical == null ? <span style={{ color: SA.faint }}>—</span> : (
    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <Gap kind="no_owner" />
      {isOwner && (picking === r.vertical
        ? <select aria-label={`Owner for ${r.word}`} autoFocus defaultValue="" onBlur={() => setPicking(null)} onChange={e => { setPicking(null); if (e.target.value) onAssign(r.vertical, e.target.value); }} style={{ ...inputStyle, height: 28, fontSize: 12.5, padding: '0 6px' }}><option value="">Pick a member…</option>{data.members.map(m => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}</select>
        : <button type="button" style={linkBtn} data-plan-assign={r.vertical} onClick={() => setPicking(r.vertical)}>Assign</button>)}
      {isOwner && picking !== r.vertical && <button type="button" style={linkBtn} data-plan-invite={r.vertical} onClick={() => window.dispatchEvent(new Event(OPEN_ADMIN))}>Invite</button>}
    </span>
  ));
  const lines = r => (r.vertical == null ? 'all lines roll up here' : `${r.lines} line${r.lines === 1 ? '' : 's'}`);
  const status = r => (r.status ? <Status row={r} /> : r.vertical == null ? <span style={{ color: SA.faint }}>—</span> : <Gap kind="no_lines">No goal lines</Gap>);
  const head = (
    <div style={{ padding: narrow ? '14px 14px 6px' : '14px 18px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
      <span><span style={{ fontWeight: 600, fontSize: 15, color: SA.text }}>Owners and verticals</span>{!narrow && <span style={{ ...note, marginLeft: 10 }}>Each owner’s lines roll up to the company goal. Actuals come from the funnel’s rows for that vertical, owner or not.</span>}</span>
      {V.unowned > 0 && <Gap kind="unowned">{narrow ? `${V.unowned} of ${V.of} no owner` : `${V.unowned} of ${V.of} verticals have no owner`}</Gap>}
    </div>
  );
  if (narrow) return (
    <section data-plan-owners aria-label="Owners and verticals" style={card}>
      {head}
      <ul style={{ listStyle: 'none', margin: 0, padding: '0 14px 8px' }}>
        {V.rows.filter(r => r.vertical).map(r => <li key={r.vertical} data-plan-vertical={r.vertical} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minHeight: 44, borderTop: rule, fontSize: 13, color: SA.text, flexWrap: 'wrap', padding: '6px 0' }}><span>{r.word}</span>{ownerCell(r)}</li>)}
      </ul>
    </section>
  );
  const th = { textAlign: 'left', fontWeight: 500, height: 34, padding: '0 10px', borderBottom: `1px solid ${SA.border}`, whiteSpace: 'nowrap' }, td = { height: 40, padding: '0 10px', borderBottom: rule, color: SA.soft, fontSize: 13 };
  return (
    <section data-plan-owners aria-label="Owners and verticals" style={{ ...card, overflow: 'hidden' }}>
      {head}
      <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontSize: 13 }}>
        <thead><tr>{['Vertical', 'Owner', 'Goal lines', 'Approached', 'Audience', 'Meetings', 'Clients', 'Status'].map((h, i) => <th key={h} scope="col" style={{ ...th, textAlign: i > 2 && i < 7 ? 'right' : 'left' }}><span style={lbl}>{h}</span></th>)}</tr></thead>
        <tbody>
          {V.rows.map(r => (
            <tr key={r.vertical || 'all'} data-plan-vertical={r.vertical || 'all'} style={r.vertical ? undefined : { background: SA.inset }}>
              <th scope="row" style={{ ...td, textAlign: 'left', color: SA.text, fontWeight: r.vertical ? 400 : 600 }}>{r.word}</th>
              <td style={td}>{ownerCell(r)}</td><td style={{ ...td, ...note }}>{lines(r)}</td>
              {['approached', 'audience', 'meeting', 'client'].map(k => <td key={k} style={{ ...td, ...numStyle, textAlign: 'right' }}>{num(r[k])}</td>)}
              <td style={td}>{status(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function PlanView({ businessId, isOwner, meId, lookup, onNav, onOpenFunnel }) {
  const narrow = useMediaQuery('(max-width: 760px)');
  const [year, setYear] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [menu, setMenu] = useState(null);
  const [edit, setEdit] = useState(null);
  const [drill, setDrill] = useState(null);
  const [vision, setVision] = useState(null);
  const [said, setSaid] = useState(null);
  const [busy, setBusy] = useState(false);
  const [campaigns, setCampaigns] = useState(null);
  const first = useRef(true);

  const load = useCallback(async y => {
    try {
      let d = await goalsApi.plan(businessId, y);
      // Q9: with no line in the current year, the page opens on the next one.
      const thisYear = Number(d.today.slice(0, 4));
      const empty = d.year === thisYear ? !d.goals.length : null;
      if (first.current && y == null && empty && !d.vision) d = await goalsApi.plan(businessId, thisYear + 1);
      first.current = false;
      setData(prev => ({ ...d, this_year: thisYear, this_year_empty: empty ?? prev?.this_year_empty ?? false }));
      setYear(d.year); setError('');
      setOpen(prev => prev || readOpen(`${businessId}:${d.year}`) || defaultOpen(d.goals));
    } catch (e) { setError(e.message); }
  }, [businessId]);
  useEffect(() => { load(null); }, [load]);
  // The goal bands' campaigns: one read per year shown. A failure leaves every band saying none is read, never a guess.
  useEffect(() => {
    if (year == null) return undefined;
    let on = true;
    setCampaigns(null);
    goalsApi.planCampaigns(businessId, year).then(d => on && setCampaigns(d.by_goal)).catch(() => on && setCampaigns({}));
    return () => { on = false; };
  }, [businessId, year]);

  const rows = useMemo(() => data?.goals || [], [data]);
  const shown = useMemo(() => (open ? visibleRows(rows, open) : []), [rows, open]);
  const kids = useMemo(() => hasChildren(rows), [rows]);
  const toggle = id => setOpen(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); writeOpen(`${businessId}:${year}`, next); return next; });
  const pickYear = y => { setOpen(null); setDrill(null); setData(null); setYear(Number(y)); load(Number(y)); };
  const reload = () => load(year);
  const saved = (text, undo = null) => { setEdit(null); setSaid({ text, undo }); reload(); };
  const openEdit = e => { setSaid(null); setError(''); setEdit(e); };
  const restore = async id => { try { await goalsApi.restorePlanGoal(businessId, id); setSaid({ text: 'Restored' }); reload(); } catch (e) { setSaid(null); setError(e.message); } };
  const saveVision = async () => {
    setBusy(true);
    try {
      if (data.vision) await goalsApi.updatePlanGoal(businessId, data.vision.id, { name: vision.trim(), expect_updated_at: data.vision.updated_at });
      else await goalsApi.createPlanGoal(businessId, { year, name: vision.trim() });
      setVision(null); setSaid({ text: 'Saved' }); await reload();
    } catch (e) { setSaid(null); setError(e.message); } finally { setBusy(false); }
  };

  if (error && !data) return <ErrorNote message={error} />;
  if (!data || !open) return <span style={{ fontSize: 13, color: SA.muted }}>Loading the plan…</span>;
  const remainder = year === data.this_year && rows.length === 0;
  const years = [data.this_year, data.this_year + 1].map(y => ({ value: String(y), label: y === data.this_year && data.this_year_empty ? `${y} (remainder)` : String(y) }));
  const drillRow = drill && rows.find(r => r.id === drill);
  const editRow = edit?.id ? rows.find(r => r.id === edit.id) : null;
  const tops = rows.filter(r => !r.parent_id);
  const byId = new Map(rows.map(r => [r.id, r]));
  const isUnder = (r, id) => { for (let p = r.parent_id; p; p = byId.get(p)?.parent_id) if (p === id) return true; return false; };

  const nameCell = (r, indent) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, color: SA.text, paddingLeft: indent }}>
      {kids(r.id)
        ? <button type="button" aria-expanded={open.has(r.id)} aria-label={`${open.has(r.id) ? 'Hide' : 'Show'} what is under ${r.name}`} onClick={() => toggle(r.id)} style={{ ...iconBtn, width: 20, padding: 0, flex: 'none' }}>{open.has(r.id) ? '▾' : '▸'}</button>
        : <span style={{ width: 20, flex: 'none' }} />}
      <b style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</b>
      {r.level === 'company' && <MeasureTag>{r.parent_id ? r.vertical_word : r.measure.tag}</MeasureTag>}
      {r.level === 'week' && r.current && <MeasureTag accent>This week</MeasureTag>}
      {r.current && r.level === 'week' && <button type="button" style={linkBtn} data-plan-open-today onClick={() => setDrill(r.id)}>Open Today ▸</button>}
    </div>
  );
  const more = r => (data.can.set_vertical ? (
    <div style={{ position: 'relative', textAlign: 'center' }}>
      <button type="button" aria-haspopup="menu" aria-expanded={menu === r.id} aria-label={`More for ${r.name}`} data-plan-more onClick={() => setMenu(m => (m === r.id ? null : r.id))} style={iconBtn}>⋯</button>
      {menu === r.id && <RowMenu row={r} canAddVertical={isOwner && r.level === 'company' && !r.parent_id && !r.vertical} onClose={() => setMenu(null)} onEdit={() => openEdit({ id: r.id })} onDrill={() => setDrill(r.id)} onVertical={() => openEdit({ preset: { year, under: r.id, pickVertical: true } })} />}
    </div>
  ) : <span />);
  const goalCell = r => (r.target == null ? <span title={r.target_note || undefined}>—</span> : value(r.target, r.measure.unit));

  const tree = (
    <div data-plan-tree role="table" aria-label={`${year} goals`} style={{ ...card, overflow: 'visible' }}>
      <div role="row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: '0 10px', alignItems: 'center', minHeight: 34, padding: '0 14px', borderBottom: `1px solid ${SA.border}` }}>
        {['Goal', 'Owner', 'Period', 'To date', 'To date · pace mark · goal', 'Goal', 'Status', ''].map((h, i) => <span role="columnheader" key={i} style={{ ...lbl, textAlign: i === 3 || i === 5 ? 'right' : 'left' }}>{h || <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Actions</span>}</span>)}
      </div>
      {shown.map(r => (
        <Fragment key={r.id}>
          <div role="row" data-plan-row={r.id} data-level={r.level} data-current={r.current && r.level === 'week' ? '' : undefined}
            style={{ display: 'grid', gridTemplateColumns: GRID, gap: '0 10px', alignItems: 'center', minHeight: r.level === 'company' && !r.parent_id ? 46 : 40, padding: '0 14px', borderBottom: rule, fontSize: 13, color: SA.soft, background: r.current && r.level === 'week' ? `color-mix(in srgb, ${SA.accent} 7%, transparent)` : r.level === 'company' && !r.parent_id ? SA.inset : undefined }}>
            <div role="cell" style={{ minWidth: 0 }}>{nameCell(r, r.depth * 22)}</div>
            <div role="cell"><Owner owner={r.owner} lookup={lookup} gap={r.level === 'company'} /></div>
            <div role="cell" style={numStyle}>{periodWord(r)}</div>
            <div role="cell" data-plan-todate title={r.beside || undefined} style={{ ...numStyle, textAlign: 'right', color: SA.text }}>{value(r.to_date, r.measure.unit)}</div>
            <div role="cell" title={r.on_pace_for != null && r.target != null ? `on pace for ~${num(r.on_pace_for)}` : undefined}><Bullet row={r} /></div>
            <div role="cell" data-plan-goal style={{ ...numStyle, textAlign: 'right' }}>{goalCell(r)}</div>
            <div role="cell"><Status row={r} /></div>
            <div role="cell">{more(r)}</div>
          </div>
          {r.level === 'company' && !r.parent_id && open.has(r.id) && <div role="row"><div role="cell"><DetailBand businessId={businessId} row={r} features={data.how_features} onNav={onNav} onOpenFunnel={onOpenFunnel} onNotes={r.can_edit ? () => openEdit({ id: r.id }) : undefined}><PlanCampaigns businessId={businessId} band={campaigns ? campaigns[r.id] || { campaigns: [], recommendations: [] } : undefined} canEdit={data.can.set_vertical} onNav={onNav} /></DetailBand></div></div>}
        </Fragment>
      ))}
      {rows.length === 0 && <div data-plan-empty style={{ padding: 18, ...note }}>No goal lines for {year} yet.{isOwner ? ' Add the first with + Goal: name it, pick what it is measured by, and type its target.' : ' The workspace owner adds them.'} Nothing is filled in for you.</div>}
    </div>
  );

  const cards = (
    <div data-plan-cards style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {tops.map(t => {
        const under = shown.filter(r => r.id !== t.id && isUnder(r, t.id));
        return (
          <section key={t.id} data-plan-card={t.id} aria-label={t.name} style={{ ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
              <b style={{ fontWeight: 600, fontSize: 15, color: SA.text }}>{t.name}</b>
              <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flex: 'none' }}><Status row={t} />{more(t)}</span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, color: SA.soft }}><Owner owner={t.owner} lookup={lookup} /><MeasureTag>{t.measure.tag}</MeasureTag></div>
            <div style={{ display: 'flex', gap: 14, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 13, color: SA.muted }}>
              <span><span data-plan-todate style={{ ...numStyle, fontSize: 22, fontWeight: 600, color: SA.text }}>{value(t.to_date, t.measure.unit)}</span> to date</span>
              {t.on_pace_for != null && t.target != null && <span>on pace for ~{num(t.on_pace_for)}</span>}
              <span>goal {value(t.target, t.measure.unit)}</span>
            </div>
            {open.has(t.id) && under.map(r => (
              <div key={r.id} data-plan-row={r.id} data-level={r.level} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, borderTop: rule, paddingLeft: (r.depth - 1) * 14, fontSize: 13, color: SA.soft, background: r.current && r.level === 'week' ? `color-mix(in srgb, ${SA.accent} 7%, transparent)` : undefined }}>
                {kids(r.id) ? <button type="button" aria-expanded={open.has(r.id)} aria-label={`${open.has(r.id) ? 'Hide' : 'Show'} what is under ${r.name}`} onClick={() => toggle(r.id)} style={{ ...iconBtn, width: 24, height: 44, padding: 0 }}>{open.has(r.id) ? '▾' : '▸'}</button> : <span style={{ width: 24 }} />}
                <span style={{ color: SA.text, flex: 1, minWidth: 0 }}>{r.level === 'company' ? r.vertical_word : r.name}{r.level === 'quarter' ? ` · ${periodWord(r)}` : ''}{r.current && r.level === 'week' ? ' · this week' : ''}</span>
                <span style={numStyle}>{value(r.to_date, r.measure.unit)} of {r.target == null ? '—' : value(r.target, r.measure.unit)}</span>
                <Status row={r} />
                {r.current && r.level === 'week' ? <button type="button" style={{ ...linkBtn, minHeight: 44 }} data-plan-open-today aria-label={`Open Today for ${r.name}`} onClick={() => setDrill(r.id)}>▸</button> : more(r)}
              </div>
            ))}
            {kids(t.id) && <button type="button" aria-expanded={open.has(t.id)} onClick={() => toggle(t.id)} style={{ ...linkBtn, alignSelf: 'flex-start', minHeight: 32 }}>{open.has(t.id) ? 'Hide quarters ▴' : 'Quarters ▾'}</button>}
          </section>
        );
      })}
      {rows.length === 0 && <div data-plan-empty style={{ ...card, padding: 14, ...note }}>No goal lines for {year} yet.{isOwner ? ' Add the first with + Goal.' : ''} Nothing is filled in for you.</div>}
    </div>
  );

  return (
    <div data-plan-view={year} style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, maxWidth: 1100 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <div style={lbl}>{year} · where we are going</div>
          {vision !== null ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              <input aria-label={`The ${year} vision sentence`} autoFocus value={vision} maxLength={200} onChange={e => setVision(e.target.value)} style={{ ...inputStyle, flex: '1 1 280px', height: 36 }} />
              <Button size="sm" variant="primary" disabled={busy || !vision.trim()} onClick={saveVision}>Save</Button><Button size="sm" onClick={() => setVision(null)}>Cancel</Button>
            </div>
          ) : (
            <div data-plan-vision style={{ fontSize: narrow ? 16 : 19, fontWeight: 600, letterSpacing: '-.01em', marginTop: 4, maxWidth: 720, lineHeight: 1.3, color: data.vision ? SA.text : SA.faint }}>
              {data.vision ? data.vision.text : 'No sentence written yet.'}
              {isOwner && <button type="button" aria-label={data.vision ? 'Edit the vision sentence' : 'Write the vision sentence'} onClick={() => setVision(data.vision?.text || '')} style={{ ...iconBtn, marginLeft: 6, verticalAlign: -1 }}><Icon name="pencil" /></button>}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flex: 'none', alignItems: 'center', flexWrap: 'wrap' }}>
          <FilterSelect label="Year" value={String(year)} options={years} onChange={pickYear} />
          <Button size="sm" disabled={!rows.length} onClick={() => exportWidgetCsv(`plan_${year}`, csvRows(rows), PLAN_CSV)}>Export CSV</Button>
          {data.can.add_goal && <Button size="sm" variant="primary" data-plan-add onClick={() => openEdit({ preset: { year } })}>+ Goal</Button>}
        </div>
      </div>
      <div data-plan-asof style={note}>{longDay(data.today)} · week {data.week_of_year} of 52 · {data.wording.to_date} On pace = within {data.tolerance.pct}% of the pace line ({data.tolerance.label}).</div>
      {said && <div role="status" data-plan-said style={{ fontSize: 13, color: SA.text, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', position: 'sticky', top: 8, zIndex: 5, background: SA.surface2, border: `1px solid ${SA.border}`, borderRadius: 8, padding: '8px 12px' }}>{said.text}{said.undo?.restore && <button type="button" style={linkBtn} onClick={() => restore(said.undo.restore)}>Undo</button>}</div>}
      {error && <ErrorNote message={error} />}
      {drillRow && <PlanDrill businessId={businessId} row={drillRow} rows={rows} wording={data.wording} onNav={onNav} onClose={() => setDrill(null)} narrow={narrow} />}
      {remainder && <Remainder businessId={businessId} year={year} onNav={onNav} narrow={narrow} />}
      {narrow ? cards : tree}
      {rows.length > 0 && !narrow && <Legend />}
      <Owners data={data} lookup={lookup} isOwner={isOwner} narrow={narrow} onAssign={(vertical, owner_user_id) => openEdit({ preset: { year, vertical, owner_user_id } })} />
      {edit && (editRow || edit.preset) && <PlanEdit businessId={businessId} row={editRow} preset={edit.preset || {}} data={data} rows={rows} isOwner={isOwner} meId={meId} narrow={narrow} onNav={onNav} onClose={() => setEdit(null)} onSaved={saved} />}
    </div>
  );
}

