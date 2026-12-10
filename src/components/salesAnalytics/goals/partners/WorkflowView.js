import { useState, useEffect } from 'react';
import { SA, saSans } from '../../theme';
import { WORKFLOW_STEPS, stepOf, isTouched, comparePartners } from '../../../../constants/partnerPipeline';
import { labelStyle, h3Style, subStyle, numStyle, ShowingChip } from '../goalsUi';
import { FAMILIES, familyOf, categoryNumber, categoryName } from './partnerTypes';
import PartnerRow from './PartnerRow';
import CompanyPanel from '../CompanyPanel';

// facade-v1 A22 / A23 - the expanded row IS the account card's partner layout (one partner editor): the same head,
// actions, facts, Journey, Network and Activity the company window shows, embedded under the row.
const cardRow = (p, lookup) => ({ type: 'partner', id: p.id, name: p.name, stage: p.pipeline_status || 'not_started', category: p.category || null, owner_user_id: p.owner_user_id || null,
  owner: p.owner_user_id ? lookup(p.owner_user_id).first : null, owner_team: p.owner_team || null, next_step: p.next_step || null, last_touch_at: p.last_touch_at || null, priority: p.priority ?? null });
const noop = () => {};
function PartnerCardRow({ partner, lookup, details }) {
  return (
    <div data-partner-card style={{ borderTop: `1px solid ${SA.border}` }}>
      <CompanyPanel embedded businessId={details.businessId} row={cardRow(partner, lookup)} canEdit={!!details.canEdit} members={details.members || []} meId={null} onPatch={noop} onChanged={details.onChanged || noop} onConvert={noop} onClose={noop} />
    </div>
  );
}

// sales-partners-workflow-v1 - Partners as a workflow: one bar of every
// partner by stage (click a segment to filter), the key, Top priorities,
// then one group per category with its top 5.
const TOP = 5;
// prospector_partners_key - per-viewer convenience: key collapsed or open.
// Closed until opened once (partner-details-drawers-v1); the stored choice wins after that.
const KEY_KEY = 'prospector_partners_key';
const readKeyOpen = () => { try { return localStorage.getItem(KEY_KEY) === 'open'; } catch { return false; } };
const writeKeyOpen = open => { try { localStorage.setItem(KEY_KEY, open ? 'open' : 'collapsed'); } catch { /* private mode */ } };
const PAUSED = { id: 'paused', label: 'Paused' };
// Stage colors for the overall bar: one sequential ramp towards the accent. ui-clarity-v1: every step starts at
// 55% accent so the ground-colour count on it reads at >= 4.5:1 and the segment edge clears 3:1 on the card.
const stageColor = i => `color-mix(in srgb, var(--sa-accent) ${55 + i * 6}%, var(--sa-track))`;
const stageKey = p => (stepOf(p.pipeline_status) === null ? 'paused' : WORKFLOW_STEPS[stepOf(p.pipeline_status)].id);
// stage filter: one stage id, or several (e.g. Pilot + Live from "Partners in pilot / live").
const stagesOf = stage => (stage ? [].concat(stage) : []);
const stageName = id => (id === 'paused' ? 'Paused' : WORKFLOW_STEPS.find(s => s.id === id)?.label);

function OverallBar({ partners, stage, onStage }) {
  const total = partners.length || 1;
  const segs = [...WORKFLOW_STEPS.map((s, i) => ({ ...s, color: stageColor(i) })), { ...PAUSED, color: SA.neutral }]
    .map(s => ({ ...s, count: partners.filter(p => stageKey(p) === s.id).length })).filter(s => s.count);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div role="group" aria-label="Partners by stage" style={{ display: 'flex', gap: 2, height: 28, borderRadius: 8, overflow: 'hidden' }}>
        {segs.map(s => {
          const on = stagesOf(stage).includes(s.id);
          return (
            <button key={s.id} type="button" aria-pressed={on} onClick={() => onStage(on ? null : s.id)} title={`${s.label}: ${s.count}`}
              aria-label={`${s.label} ${s.count}`}
              style={{ all: 'unset', cursor: 'pointer', flex: `${s.count / total} 1 0`, minWidth: 22, background: s.color, opacity: stage && !on ? 0.35 : 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, color: SA.ground, ...numStyle,
                outline: on ? `2px solid ${SA.text}` : undefined, outlineOffset: -2 }}>
              {s.count}
            </button>
          );
        })}
      </div>
      <div aria-hidden="true" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, color: SA.muted }}>
        {segs.map(s => (
          <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: stagesOf(stage).includes(s.id) ? SA.text : SA.muted }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />{s.label} <span style={numStyle}>{s.count}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Key({ open, onToggle }) {
  return (
    <div style={{ background: SA.inset, border: `1px solid ${SA.border}`, borderRadius: 10, padding: open ? '12px 14px' : '8px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <button type="button" aria-expanded={open} onClick={onToggle}
        style={{ all: 'unset', ...saSans, cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, color: SA.soft, minHeight: 28 }}>
        <span style={{ ...labelStyle }}>Key</span>
        {!open && <span style={{ ...subStyle, fontSize: 12 }}>8 stages · 6 partner types · Next moves one step</span>}
        <span className="ui-link" style={{ marginLeft: 'auto' }}>{open ? 'Hide ▾' : 'Show ▸'}</span>
      </button>
      {open && <>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, color: SA.muted }}>Stages, in order. Each row's bar fills up to where the partner is; the outlined step (labeled under it) is now.</span>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: 13 }}>
            {WORKFLOW_STEPS.map((s, i) => <li key={s.id}><span style={{ ...numStyle, color: SA.muted }}>{i + 1}</span> {s.label}</li>)}
            <li style={{ color: SA.muted }}>· Paused = parked, bar greyed</li>
          </ol>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, color: SA.muted }}>Partner type: the colored edge on each row and its stage bar.</span>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 13 }}>
            {FAMILIES.map(f => (
              <li key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 4, height: 16, borderRadius: 2, background: f.color }} />{f.mark && <span style={{ color: f.color }}>{f.mark}</span>}{f.label}
              </li>
            ))}
          </ul>
        </div>
        <span style={{ fontSize: 13, color: SA.soft }}>
          <b>Next</b> moves a partner one step · <b>⋯</b> has everything else (jump to a stage, assign, hot, snooze, note) · ▲▼ moves a row up or down · 🔥 hot · P1–P3 priority · days = since last touch (red at 7+; — = contacted, no date recorded)
        </span>
      </>}
    </div>
  );
}

// rowActions(partner) -> the row's actions (null for viewers). onRank(id,
// order) saves a move; reorder is off while a filter hides part of the
// group, because the order is the team's and a partial list can't place a
// row among rows you can't see.
// details: { canEdit, onUpdate, onEvents } for the drop-downs. focus: { id }
// from outside (the Stale list) - opens that row and scrolls to it.
function Group({ cat, items, lookup, compact, rowActions, onRank, movedNotes, details, focus }) {
  const [showAll, setShowAll] = useState(false);
  const [expandedId, setExpandedId] = useState(null); // one open drop-down per group
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const fam = familyOf(cat);
  const sorted = [...items].sort(comparePartners);
  const shown = showAll ? sorted : sorted.slice(0, TOP);
  const touched = items.filter(isTouched).length;
  const progressed = items.filter(p => (stepOf(p.pipeline_status) ?? 0) >= 2).length;
  const owners = new Map();
  for (const p of items) { const k = p.owner_user_id || 'none'; owners.set(k, (owners.get(k) || 0) + 1); }
  const n = categoryNumber(cat);
  const ids = sorted.map(p => p.id);
  useEffect(() => {
    if (!focus || !ids.includes(focus.id)) return;
    if (ids.indexOf(focus.id) >= TOP) setShowAll(true);
    setExpandedId(focus.id);
    setTimeout(() => document.querySelector(`section[aria-label="${CSS.escape(categoryName(cat))}"] [data-partner-id="${focus.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  const moveTo = (id, to) => {
    const from = ids.indexOf(id);
    if (from === to || to < 0 || to >= ids.length) return;
    const order = ids.filter(x => x !== id);
    order.splice(to, 0, id);
    onRank(id, order);
  };
  const rankFor = (p, i) => onRank && {
    canUp: i > 0, canDown: i < ids.length - 1,
    onUp: () => moveTo(p.id, i - 1), onDown: () => moveTo(p.id, i + 1),
    drag: compact ? null : {
      dragging: dragId === p.id, target: overId === p.id && dragId !== p.id,
      onStart: e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id); setDragId(p.id); },
      onOver: e => { if (dragId && ids.includes(dragId)) { e.preventDefault(); setOverId(p.id); } },
      onDrop: e => { e.preventDefault(); if (dragId && dragId !== p.id) moveTo(dragId, i); setDragId(null); setOverId(null); },
      onEnd: () => { setDragId(null); setOverId(null); },
    },
  };
  return (
    <section aria-label={categoryName(cat)} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={{ width: 4, height: 22, borderRadius: 2, background: fam.color }} />
        <h3 style={{ ...h3Style, display: 'flex', gap: 6, alignItems: 'baseline' }}>
          {n && <span style={{ ...numStyle, color: SA.muted, fontWeight: 500 }}>{n}.</span>}{fam.mark && <span style={{ color: fam.color }}>{fam.mark}</span>}{categoryName(cat)}
        </h3>
        <span style={{ ...subStyle, ...numStyle, fontSize: 13 }}>{touched} of {items.length} touched</span>
        <span role="img" aria-label={`${progressed} of ${items.length} past research`} title={`${progressed} of ${items.length} past research (drafted or further)`}
          style={{ width: 80, height: 4, borderRadius: 999, background: SA.track, overflow: 'hidden' }}>
          <span style={{ display: 'block', height: 4, width: `${Math.round((progressed / items.length) * 100)}%`, background: fam.color }} />
        </span>
        <span style={{ display: 'flex', gap: 8, marginLeft: 'auto', fontSize: 12, color: SA.muted }}>
          {[...owners.entries()].map(([id, c]) => {
            const o = id === 'none' ? { first: 'Unassigned', color: lookup(null).color } : lookup(id);
            return <span key={id} title={o.first} aria-label={`${o.first} ${c}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span style={{ width: 8, height: 8, borderRadius: 999, background: o.color }} />{c}</span>;
          })}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {shown.map((p, i) => {
          const actions = rowActions(p);
          return <PartnerRow key={p.id} partner={p} lookup={lookup} compact={compact} movedNote={movedNotes[p.id]} actions={actions && { ...actions, rank: rankFor(p, i) }}
            expanded={expandedId === p.id} onToggle={() => setExpandedId(expandedId === p.id ? null : p.id)}
            details={<PartnerCardRow partner={p} lookup={lookup} details={details} />} />;
        })}
      </div>
      {sorted.length > TOP && (
        <button type="button" className="ui-link" aria-expanded={showAll} onClick={() => setShowAll(s => !s)} style={{ fontSize: 13, minHeight: 28, alignSelf: 'flex-start' }}>
          {showAll ? 'Show top 5 ▴' : `Show ${sorted.length - TOP} more ▾`}
        </button>
      )}
    </section>
  );
}

export default function WorkflowView({ partners, shown, lookup, compact, stage, onStage, rowActions = () => null, onRank = null, movedNotes = {}, canEdit = false, details = {}, focus = null }) {
  const [keyOpen, setKeyOpen] = useState(readKeyOpen);
  const [topOpen, setTopOpen] = useState(null);
  const reorderOff = canEdit && (!onRank || stage);
  const visible = stage ? shown.filter(p => stagesOf(stage).includes(stageKey(p))) : shown;
  const top = visible.filter(p => p.priority === 1 || p.hot).sort(comparePartners).slice(0, TOP);
  const cats = [...new Set(visible.map(p => p.category || null))].sort((a, b) => (categoryNumber(a) ?? 99) - (categoryNumber(b) ?? 99) || String(a).localeCompare(String(b)));
  const stageLabel = stagesOf(stage).map(stageName).join(' + ');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 20 }}>
      <OverallBar partners={partners} stage={stage} onStage={onStage} />
      <Key open={keyOpen} onToggle={() => { setKeyOpen(o => !o); writeKeyOpen(!keyOpen); }} />
      {stage && <div><ShowingChip label={stageLabel} count={visible.length} onClear={() => onStage(null)} /></div>}
      {reorderOff && <span role="note" style={{ ...subStyle, fontSize: 12 }}>↕ Switch to Team, no filters, to reorder</span>}
      {top.length > 0 && (
        <section aria-label="Top priorities" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 14, borderRadius: 12, border: `1px solid color-mix(in srgb, var(--sa-accent) 30%, var(--sa-border))`, background: 'color-mix(in srgb, var(--sa-accent) 5%, transparent)' }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <h3 style={h3Style}>Top priorities</h3>
            <span style={{ ...subStyle, fontSize: 12 }}>P1 and 🔥 hot partners across every category, highest first</span>
          </div>
          {top.map(p => <PartnerRow key={p.id} partner={p} lookup={lookup} compact={compact} showCategory movedNote={movedNotes[p.id]} actions={rowActions(p)}
            expanded={topOpen === p.id} onToggle={() => setTopOpen(topOpen === p.id ? null : p.id)} details={<PartnerCardRow partner={p} lookup={lookup} details={details} />} />)}
        </section>
      )}
      {cats.map(c => <Group key={c || 'none'} cat={c} items={visible.filter(p => (p.category || null) === c)} lookup={lookup} compact={compact}
        rowActions={rowActions} onRank={stage ? null : onRank} movedNotes={movedNotes} details={details} focus={focus} />)}
    </div>
  );
}

