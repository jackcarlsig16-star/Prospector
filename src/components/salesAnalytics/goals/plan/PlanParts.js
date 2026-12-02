import { useState, useEffect } from 'react';
import { SA, saMono } from '../../theme';
import { goalsApi } from '../goalsApi';
import { numStyle, ErrorNote } from '../goalsUi';
import { ROLE } from '../../../../ui/tokens';
import { num, md, bullet, STATUS_COLOR, GAP_WORD, FEATURE_NAV } from './planText';

// company-plan-v1 Stage 2 - the Plan tab's small parts, drawn to specs/design/plan/Plan.dc.html: the status pill (a
// word with a glyph, P10), the dashed amber gap pill (P11), the bullet bar with its pace tick (P8), the owner dot, the
// measure tag (P12), the generated-look feature chips (P14) and the detail band under a company goal with the compact
// funnel for the plan year (P13-P16) and, since campaign-tracking-v1, the campaigns moving it (handed in by the page).
const Svg = ({ d, size = 13 }) => <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{[].concat(d).map(p => <path key={p} d={p} />)}</svg>;
export const ICON = { pencil: 'M3 13.5V11l7.5-7.5 2.5 2.5L5.5 13.5z', warn: ['M8 2.5 14 13H2z', 'M8 6.5v3M8 11.3h.01'], check: 'M3.5 8.5l3 3 6-7', spark: 'M8 2v3M8 11v3M2 8h3M11 8h3M4 4l1.8 1.8M10.2 10.2 12 12M12 4l-1.8 1.8M5.8 10.2 4 12' };
export const Icon = ({ name, size }) => <Svg d={ICON[name]} size={size} />;
export const lbl = { ...saMono, fontSize: 10.5, letterSpacing: '.08em', textTransform: 'uppercase', color: SA.muted, fontWeight: 500 };
export const note = { fontSize: 12.5, lineHeight: 1.5, color: SA.muted };
export const rule = `1px solid ${SA.track}`;

const GLYPH = { ahead: '▲', on_pace: '●', behind: '▼', not_started: '○', no_pace: '○' };
export function Status({ row }) {
  if (!row.status) return null;
  // P11: a line with no target is a gap whatever its period - before it opens too.
  if (row.status === 'no_target' || row.gaps?.includes('no_target')) return <Gap kind="no_target" />;
  const color = STATUS_COLOR[row.status];
  return (
    <span data-plan-status={row.status} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 22, padding: '0 9px', borderRadius: 999, border: `1px solid ${color}`, color, fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap', boxSizing: 'border-box' }}>
      <span aria-hidden="true" style={{ fontSize: 9, display: 'inline-flex' }}>{row.status === 'done' ? <Icon name="check" size={12} /> : GLYPH[row.status]}</span>{row.status_word}
    </span>
  );
}
export const Gap = ({ kind, children }) => (
  <span data-plan-gap={kind} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 22, padding: '0 9px', borderRadius: 999, border: `1px dashed ${SA.warn}`, color: SA.warn, fontSize: 12, whiteSpace: 'nowrap', boxSizing: 'border-box' }}>
    <Icon name="warn" />{children || GAP_WORD[kind]}
  </span>
);
export function Bullet({ row, width = 150 }) {
  const b = bullet(row);
  const base = { height: 6, borderRadius: 3, background: SA.inset, position: 'relative', width, maxWidth: '100%', boxSizing: 'border-box' };
  if (!b) return <div data-plan-bar="empty" role="img" aria-label="no goal to measure against yet" style={{ ...base, border: `1px dashed ${SA.track}` }} />;
  return (
    <div data-plan-bar={b.fill} role="img" aria-label={`to date against goal${b.mark == null ? '' : ', with the pace mark'}`} style={{ ...base, border: rule }}>
      <i style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${b.fill}%`, borderRadius: 3, background: SA.soft }} />
      {b.mark != null && <u data-plan-mark={b.mark} style={{ position: 'absolute', top: -4, bottom: -4, left: `${b.mark}%`, width: 2, background: SA.accent }} />}
    </div>
  );
}
export const Owner = ({ owner, lookup, gap = true }) => (owner
  ? <span data-plan-owner style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}><i style={{ width: 8, height: 8, borderRadius: 999, background: lookup(owner.id).color, flex: 'none' }} />{owner.name}</span>
  : gap ? <Gap kind="no_owner" /> : <span style={{ color: SA.faint }}>—</span>);
export const MeasureTag = ({ children, accent = false }) => <span style={{ ...saMono, fontSize: 9.5, fontWeight: 500, letterSpacing: '.06em', textTransform: 'uppercase', color: accent ? SA.accent : SA.muted, border: `1px solid ${accent ? SA.accent : SA.border}`, borderRadius: 999, padding: '1px 6px', flex: 'none', whiteSpace: 'nowrap' }}>{children}</span>;

const how = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 24, padding: '0 9px', borderRadius: 999, border: `1px solid color-mix(in srgb, ${ROLE.generateAccent} 50%, transparent)`, background: `color-mix(in srgb, ${ROLE.generateAccent} 7%, transparent)`, color: '#FFB36B', fontSize: 12, whiteSpace: 'nowrap', font: 'inherit', boxSizing: 'border-box' };
export function HowChips({ ids, features, onNav, onRemove = null }) {
  if (!ids.length) return <span style={{ color: SA.faint }}>Nothing attached yet</span>;
  return (
    <span data-plan-how style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {ids.map(id => {
        const label = features.find(f => f.id === id)?.label || id, to = FEATURE_NAV[id];
        if (onRemove) return <span key={id} style={{ ...how, fontSize: 12 }}><Icon name="spark" size={12} />{label}<button type="button" aria-label={`Remove ${label}`} onClick={() => onRemove(id)} style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: '0 0 0 2px', font: 'inherit' }}>✕</button></span>;
        return to && onNav
          ? <button key={id} type="button" data-plan-feature={id} onClick={() => onNav(to[0], to[1])} style={{ ...how, fontSize: 12, cursor: 'pointer' }}><Icon name="spark" size={12} />{label}</button>
          : <span key={id} data-plan-feature={id} style={{ ...how, fontSize: 12 }}><Icon name="spark" size={12} />{label}</span>;
      })}
    </span>
  );
}

// P13 / P16 (D12): the account funnel for the companies first approached in the plan year - the Funnel route's own
// roll-up for that cohort (and the line's vertical), drawn small. A bar is the step's companies out of the approached.
const STEPS = [['visited', 'Visited'], ['returned', 'Came back'], ['identified', 'Identified'], ['replied', 'Replied'], ['meeting', 'Meeting'], ['client', 'Client']];
export function CompactFunnel({ businessId, year, vertical = null }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { let on = true; goalsApi.accountFunnel(businessId, String(year), vertical).then(d => on && setData(d)).catch(e => on && setError(e.message)); return () => { on = false; }; }, [businessId, year, vertical]);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <span style={note}>Loading the funnel…</span>;
  const R = data.rollup, cells = [['approached', 'Approached', R.approached], ...STEPS.map(([key, label]) => [key, label, R.steps.find(s => s.key === key).n])];
  return (
    <div data-plan-funnel style={{ display: 'flex', alignItems: 'center', background: SA.inset, border: `1px solid ${SA.border}`, borderRadius: 10, padding: '8px 6px', overflowX: 'auto' }}>
      {cells.map(([key, label, n], i) => (
        <div key={key} data-plan-funnel-step={key} style={{ flex: 1, minWidth: 64, padding: '0 10px', borderLeft: i ? rule : 0 }}>
          <div style={{ ...lbl, fontSize: 9.5 }}>{label}</div>
          <div style={{ ...numStyle, fontSize: 16, fontWeight: 600, color: SA.text }}>{num(n)}</div>
          <div style={{ height: 4, borderRadius: 2, background: SA.surface2, marginTop: 4 }}><div style={{ height: 4, borderRadius: 2, width: `${R.approached ? Math.round((100 * n) / R.approached) : 0}%`, background: SA.soft }} /></div>
          {key === 'client' && data.clients?.verbal_words && <div data-plan-funnel-verbal style={{ fontSize: 11.5, color: SA.muted, whiteSpace: 'nowrap', marginTop: 2 }}>{data.clients.verbal_words}</div>}
        </div>
      ))}
      <div data-plan-funnel-step="audience" style={{ padding: '0 10px', borderLeft: rule }}>
        <div style={{ ...lbl, fontSize: 9.5 }}>Audience</div>
        <div style={{ ...numStyle, fontSize: 16, fontWeight: 600, whiteSpace: 'nowrap', color: SA.text }}>{num(R.audience.sum)}</div>
        {R.audience.unknown > 0 && <div style={{ fontSize: 11.5, color: SA.warn, whiteSpace: 'nowrap' }}>{num(R.audience.unknown)} unknown</div>}
      </div>
    </div>
  );
}

const LAST = { create: 'created the line', edit: 'edited the line', target: 'changed the target', split: 'split the line', assign: 'changed the owner', confirm: 'confirmed one', done: 'marked it done', archive: 'archived it', restore: 'restored it', undo: 'took a confirmation back' };
export const lastChange = c => (c ? `${c.by || 'Someone'} ${LAST[c.kind] || c.kind} · ${md(c.at.slice(0, 10))}${c.note ? ` · “${c.note}”` : ''}` : 'No change yet');
export function DetailBand({ businessId, row, features, onNav, onOpenFunnel, onNotes, narrow, children = null }) {
  return (
    <div data-plan-band={row.id} style={{ padding: narrow ? '12px 0 4px' : '12px 14px 14px 48px', borderBottom: narrow ? 0 : rule, background: SA.inset, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={lbl}>The funnel under this goal · companies first approached in {row.year}{row.vertical_word ? ` · ${row.vertical_word}` : ''}</span>
        <button type="button" onClick={() => onOpenFunnel(row.year)} style={{ background: 'none', border: 0, padding: 0, color: SA.link, fontSize: 12.5, cursor: 'pointer', font: 'inherit' }}>Open the Funnel ▸</button>
      </div>
      <CompactFunnel businessId={businessId} year={row.year} vertical={row.vertical} />
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : '150px 1fr', gap: narrow ? '4px 0' : '8px 14px', fontSize: 13, alignItems: 'center' }}>
        <span style={lbl}>How Prospector moves this</span><HowChips ids={row.how} features={features} onNav={onNav} />
        <span style={lbl}>Obstacle</span><span data-plan-obstacle style={{ color: row.obstacle ? SA.soft : SA.faint }}>{row.obstacle || 'None written'}</span>
        <span style={lbl}>Last change</span>
        <span style={note}>{lastChange(row.last_change)}{row.notes > 0 && !onNotes && <> · {row.notes} note{row.notes === 1 ? '' : 's'}</>}{row.notes > 0 && onNotes && <> · <button type="button" onClick={onNotes} style={{ background: 'none', border: 0, padding: 0, color: SA.link, cursor: 'pointer', font: 'inherit', fontSize: 12.5 }}>{row.notes} note{row.notes === 1 ? '' : 's'}</button></>}</span>
      </div>
      {children}
      {row.allocations.map(a => <span key={a.level} data-plan-allocation={a.level} style={{ fontSize: 12.5, color: SA.warn }}>{a.level === 'company' ? 'Verticals' : `${a.level[0].toUpperCase()}${a.level.slice(1)}s`}: {a.line}</span>)}
    </div>
  );
}

export const Legend = () => (
  <div data-plan-legend style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', ...note }}>
    {[['ahead', 'Ahead'], ['on_pace', 'On pace'], ['behind', 'Behind'], ['done', 'Done'], ['not_started', 'Not started']].map(([status, status_word]) => <Status key={status} row={{ status, status_word }} />)}
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: SA.warn }}><Icon name="warn" />a gap: no target or no owner</span>
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><u style={{ width: 2, height: 14, background: SA.accent, display: 'inline-block' }} />where pace says you should be today</span>
  </div>
);
