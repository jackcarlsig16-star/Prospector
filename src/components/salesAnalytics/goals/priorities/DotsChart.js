import { PAGE_VIEWS_HEAD, IDENTIFIED_HEAD } from '../../../../utils/visitorMetrics';
import { useState } from 'react';
import { SA } from '../../theme';
import { sourceColor, SOURCE_LABELS } from '../../palette';
import { numStyle } from '../goalsUi';
import { yValue, yScale, ringSpecs, haloLevel, hollowness, isDimmed, rowLabel, touchText, labelCandidates, labelText, placeLabels, shortChain, ownerKeyOf, dotRadius, RING_ORDER, TOP_LABELS, LABEL_MIN_CHARS } from './prioritiesModel';
import { BAND_WORD, FIT_WORD } from '../../../../constants/fitLevels';
import { ownerChip } from '../flowModel';

// intent-score-v1 S3 DOTS - companies on X in rank order, Y = the selected metric. Each dot: a core in the source
// hue, one translucent ring per component (RING_ORDER) in the same hue with radius ∝ points, a grey rank line
// threading the dots, band zones from the thresholds (priorities-v2: tint, dashed edge, letter + count left, the band word inside; rings only when Rings is on), an activity halo
// (bright <= 7 d, faint <= 30 d), hollow when unresearched. Switching Y moves each dot (CSS transform transition);
// colors, selection and the lit set never change with it. Hand-built SVG on kit tokens, no chart library.
// Names (FIX priorities-labels-v1): the selected dot, every P1 / P2 and the top 10 by the current Y carry their name
// beside the mark in the text color (mode 'all' = everyone the collision pass can fit); a phone has no hover, so the
// selected dot keeps its breakdown card open.
export const CHART_H = 360;
// FIX map-fill-space-v1 M1: the gutters are the band column (letter + count) and the Y tick labels; W is the card's
// measured width, so the plot spans the card.
const M = { l: 56, r: 36, t: 20, b: 40 };
// priorities-v2 G - the band zones' colors (status tokens, letter always shown beside them) and their tint.
export const BAND_COLOR = { P1: SA.good, P2: SA.warn, P3: SA.link, P4: SA.muted };
export const ZONE_TINT = 10; // percent of the band color over the chart surface; 10 keeps every source hue >= 3:1 on every zone (P3 worst, Inbound 3.03:1) - 11 drops P3 to 2.95
export const rankTicks = n => [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].filter(t => t <= n);
const ringKey = RING_ORDER.map(k => k[0].toUpperCase() + k.slice(1)).join(' · ');
// top-targets-v1 T6: a pinned company wears one small diamond at the dot's upper-right edge.
const pinGlyph = rad => { const c = rad * 0.72 + 1, s = 4; return `M${c} ${-c - s}l${s} ${s}-${s} ${s}-${s}-${s}z`; };
const Glyph = ({ children }) => <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">{children}</svg>;
// The key row under the chart: glyphs, then one sentence (priorities-v2 G). homelover-flow-v1 F5: color = owner,
// dashed = unassigned, size = intent, accent ring = NEW today; the touched halo stays.
export function ChartKey({ ringsOn = false }) {
  const item = (glyph, text) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{glyph}{text}</span>;
  return (
    <div data-chart-key style={{ display: 'flex', alignItems: 'center', gap: '6px 14px', flexWrap: 'wrap', fontSize: 12, color: SA.muted, padding: '4px 0 0 0' }}>
      <span className="ui-group-label" aria-hidden="true">Key</span>
      {item(<Glyph><circle cx="9" cy="9" r="4" fill="currentColor" /></Glyph>, 'owner color')}
      {item(<Glyph><circle cx="9" cy="9" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2" /></Glyph>, 'unassigned')}
      {item(<Glyph><circle cx="9" cy="9" r="8" fill="none" stroke={SA.accent} strokeWidth="2" /><circle cx="9" cy="9" r="3" fill="currentColor" /></Glyph>, 'ring = NEW today')}
      {item(<Glyph><circle cx="9" cy="9" r="3" fill="currentColor" /><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeOpacity=".5" /></Glyph>, 'size = intent')}
      {item(<Glyph><circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="9" cy="9" r="3" fill="currentColor" /></Glyph>, 'touched ≤ 7 d')}
      {item(<Glyph><circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" strokeOpacity=".4" strokeWidth="1.5" /><circle cx="9" cy="9" r="3" fill="currentColor" /></Glyph>, 'touched ≤ 30 d')}
      {item(<Glyph><circle cx="9" cy="9" r="8" fill="none" stroke={SA.text} strokeWidth="1.5" /><circle cx="9" cy="9" r="3" fill="currentColor" /></Glyph>, 'selected · row below')}
      {item(<Glyph><circle cx="9" cy="9" r="4" fill="currentColor" /><path d="M13.5 1.5l3 3-3 3-3-3z" fill={SA.accent} stroke={SA.inset} strokeWidth="1" /></Glyph>, 'pinned')}
      <span style={{ flex: '1 1 200px' }}>Color = owner · size = intent · accent ring = NEW today · white ring = touched.{ringsOn ? ` Rings: ${ringKey}.` : ' Page views, identified people, fit, engagement are columns below, not rings.'}</span>
    </div>
  );
}
const COMPONENT_LABEL = { visits: PAGE_VIEWS_HEAD, pages: 'Pages', apollo_intent: 'Apollo intent', people: IDENTIFIED_HEAD, fit: 'Fit', research: 'Research', source: 'Source', engagement: 'Engagement', stage: 'Stage', recency: 'Recency' };

// The breakdown card. Hover = a transient tooltip under the mark. FIX priorities-select-vs-open-v1: pinned = the
// selected mark's card, placed beside the dot on the side with room (above a bar), never over the mark; the name is a
// link that OPENS the company window and the quick menu renders inside (children). One card at a time; the PNG export
// skips it (data-html2canvas-ignore).
export const CARD_W = 340;
export function cardPlace({ x, y, W, kind = 'dot', pad = 16 }) {
  if (kind === 'bar') return { left: Math.max(0, Math.min(W - CARD_W, x - CARD_W / 2)), top: y - 12, transform: 'translateY(-100%)', side: 'above' };
  const right = x + pad + CARD_W <= W;
  return right ? { left: x + pad, top: Math.max(0, y - 24), side: 'right' } : { right: W - x + pad, top: Math.max(0, y - 24), side: 'left' };
}
export function Tooltip({ row, x, y, metric, pinned = false, place = null, onOpenName, ownerColor = null, children }) {
  const comps = Object.entries(row.components || {}).filter(([, c]) => c && c.points !== 0).sort((a, b) => Math.abs(b[1].points) - Math.abs(a[1].points));
  const pos = pinned && place ? { left: place.left, right: place.right, top: place.top, transform: place.transform, width: CARD_W } : { left: Math.max(0, x - 120), top: y + 14, width: 240 };
  const a11y = pinned ? { role: 'group', 'aria-label': `${row.name} - selected`, 'data-pinned-card': row.key, 'data-card-side': place?.side, 'data-html2canvas-ignore': 'true' } : { role: 'tooltip', 'data-dot-tooltip': true };
  return (
    <div {...a11y} style={{ position: 'absolute', ...pos, zIndex: pinned ? 7 : 5, pointerEvents: pinned ? 'auto' : 'none', background: SA.surface2, border: `1px solid ${pinned ? SA.accent : SA.border}`, borderRadius: 10, padding: '10px 12px', fontSize: 12, color: SA.text, boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: ownerColor || sourceColor(row.source_label), flex: 'none' }} />
        {row.new_today && <span data-new-badge style={{ fontSize: 10, color: SA.accent, border: `1px solid ${SA.accent}`, borderRadius: 999, padding: '0 6px' }}>NEW</span>}
        {pinned && onOpenName
          ? <button type="button" className="ui-link" data-card-name title="Open the company window" onClick={onOpenName} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: 13 }}>{row.name}</button>
          : <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>}
      </div>
      <div style={{ ...numStyle, color: SA.muted, marginTop: 2 }}>Intent {row.score} · {BAND_WORD[row.band] || row.band} · {SOURCE_LABELS[row.source_label] || row.source_label}{row.live ? ' · Live' : row.closed ? ' · Closed' : ''}{row.fit_level ? ` · Fit ${row.fit_level === 'deprioritized' ? 'deprioritized' : `${FIT_WORD[row.fit_level]}${row.fit_score != null ? ` ${row.fit_score}` : ''}`}` : ''}{row.due ? ` · Due ${row.due === 'week' ? 'this week' : row.due}` : ''}</div>
      {shortChain(row.chain) && <div data-card-chain title={row.chain.journey} style={{ ...numStyle, color: SA.muted }}>{shortChain(row.chain)}</div>}
      <div style={{ ...numStyle, color: SA.muted }}>{row.employees != null ? `${Number(row.employees).toLocaleString('en-US')} employees` : 'size unknown'} · {touchText(row)}</div>
      {metric !== 'intent' && <div style={{ color: SA.muted }}>{metric === 'size' ? 'Y = employees (log)' : 'Y = days since last touch'}</div>}
      {row.trend && row.band_changed && <div style={{ color: SA.muted }}>Since yesterday: {row.prev_band} → {row.band}</div>}
      <table style={{ marginTop: 6, borderCollapse: 'collapse', width: '100%' }}>
        <tbody>
          {comps.map(([k, c]) => (
            <tr key={k}><td style={{ padding: '1px 0', color: SA.muted }}>{COMPONENT_LABEL[k] || k}</td><td style={{ ...numStyle, textAlign: 'right', padding: '1px 0', color: c.points < 0 ? SA.bad : SA.text }}>{c.points > 0 ? '+' : ''}{c.points}</td></tr>
          ))}
          {!comps.length && <tr><td style={{ color: SA.muted }}>No points yet</td></tr>}
        </tbody>
      </table>
      {hollowness(row) !== 'solid' && <div style={{ marginTop: 4, color: SA.muted }}>{hollowness(row) === 'hollow' ? 'Not researched yet' : 'Research older than 60 days'}</div>}
      {pinned && children && <div style={{ marginTop: 8 }}>{children}</div>}
    </div>
  );
}
// Click = select (a double-click's second click never toggles), double-click = open; Enter / Space select, then open
// when already selected; "o" opens.
export const markHandlers = (r, selected, onSelect, onOpen) => ({
  onClick: e => { if (e.detail > 1) return; onSelect && onSelect(r); },
  onDoubleClick: () => onOpen && onOpen(r),
  onKeyDown: e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (selected && onOpen) onOpen(r); else if (onSelect) onSelect(r); }
    else if (e.key === 'o' || e.key === 'O') { e.preventDefault(); onOpen && onOpen(r); }
  },
});

export default function DotsChart({ rows, lit, y = 'intent', thresholds, caps, counts = {}, selectedKey, onSelect, onOpen, menu = null, showTrend = false, width = 960, anchors = {}, names = 'on', phone = false, height = CHART_H, rings: ringsOn = false, members = [], meId = null, yfit = false }) {
  const owner = r => ownerChip({ ownerUserId: r.owner_user_id, ownerTeam: r.owner_team, coOwnerName: r.co_owner_name, members, meId });
  const [hover, setHover] = useState(null);
  const n = rows.length;
  const H = height;
  const W = Math.max(320, width), plotW = W - M.l - M.r, plotH = H - M.t - M.b;
  const scale = yScale(y, rows, { yfit });
  const [d0, d1] = scale.domain || [0, 100];
  const slot = n ? plotW / n : plotW;
  const base = Math.max(4, Math.min(9, slot * 0.3));
  const cx = i => M.l + slot * (i + 0.5);
  const cy = v => M.t + plotH * (1 - scale.to(v));
  const pts = rows.map((r, i) => ({ r, x: cx(i), y: cy(yValue(r, y)), unknown: yValue(r, y) == null }));
  // Band zones (Y = intent): [band, from, to] in score points, from the route's thresholds.
  // M2: a zone draws only its part inside the Y range; a band wholly outside keeps its letter + count in the gutter and
  // a "Hot ↑ 75+" / "Cold ↓ <25" label at that edge (stacked when two bands sit past the same edge).
  const zones = (y === 'intent' && thresholds ? [['P1', thresholds.P1, 100], ['P2', thresholds.P2, thresholds.P1], ['P3', thresholds.P3, thresholds.P2], ['P4', 0, thresholds.P3]] : []).map(([band, lo, hi]) => {
    const vLo = Math.max(lo, d0), vHi = Math.min(hi, d1);
    return { band, lo, hi, vLo, vHi, out: vHi <= vLo ? (lo >= d1 ? 'top' : 'bottom') : null };
  });
  const EDGE_STEP = 28;
  zones.filter(z => z.out).forEach((z, i, arr) => { z.edgeY = z.out === 'top' ? M.t + 10 + EDGE_STEP * arr.slice(0, i).filter(o => o.out === 'top').length : M.t + plotH - 10 - EDGE_STEP * arr.slice(0, i).filter(o => o.out === 'bottom').length; });
  const litList = [...lit];
  const byKey = new Map(pts.map(p => [p.r.key, p]));
  const maxChars = Math.max(LABEL_MIN_CHARS, Math.min(24, Math.floor((slot * 3) / 6.3)));
  const scoreY = p => p.y - (base + (haloLevel(p.r) ? 20 : 8));
  const obstacles = pts.flatMap((p, i) => [{ x0: p.x - base - 2, x1: p.x + base + 2, y0: p.y - base - 2, y1: p.y + base + 2 }, ...(i < TOP_LABELS ? [{ x0: p.x - 8, x1: p.x + 8, y0: scoreY(p) - 10, y1: scoreY(p) + 2 }] : [])]);
  const labels = placeLabels(
    labelCandidates(rows, { mode: names, selectedKey, phone, y }).map(r => { const p = byKey.get(r.key); return { key: r.key, text: labelText(r.name, maxChars), x: p.x, y: p.y, pad: base + 7 }; }),
    { minX: M.l, maxX: W - M.r, minY: M.t - 12, maxY: H - M.b + 12, obstacles },
  );
  const pinned = pts.find(p => p.r.key === selectedKey) || null;
  return (
    <div data-dots-chart style={{ position: 'relative', width: '100%' }}>
      <svg width={phone ? W : '100%'} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Companies ranked by intent, Y axis ${scale.label}${zones.length ? ', grouped into P1 to P4 bands' : ''}`} style={{ display: 'block', overflow: 'visible', fontFamily: 'inherit' }}>
        {zones.map(({ band, lo, hi, vLo, vHi, out, edgeY }) => {
          const mid = out ? edgeY : (cy(vLo) + cy(vHi)) / 2;
          return (
            <g key={band} data-band-zone={band} data-band-out={out || undefined}>
              {!out && <rect x={M.l} y={cy(vHi)} width={plotW} height={Math.max(0, cy(vLo) - cy(vHi))} fill={`color-mix(in srgb, ${BAND_COLOR[band]} ${ZONE_TINT}%, transparent)`} />}
              {!out && lo > d0 && <line x1={M.l} x2={W - M.r} y1={cy(lo)} y2={cy(lo)} stroke={SA.borderStrong} strokeWidth={1} strokeDasharray="3 4" data-band-guide={band} />}
              <text x={M.l - 10} y={mid - 6} textAnchor="end" dominantBaseline="middle" fontSize={10.5} fontFamily="'Geist Mono', ui-monospace, monospace" letterSpacing=".06em" fill={BAND_COLOR[band]}>{band}</text>
              <text x={M.l - 10} y={mid + 7} textAnchor="end" dominantBaseline="middle" fontSize={11} fill={SA.muted} style={numStyle} data-band-count={band}>{counts[band] ?? 0}</text>
              {!out && <text x={M.l + 8} y={cy(vHi) + 12} dominantBaseline="middle" fontSize={11} fill={BAND_COLOR[band]} fillOpacity={0.8} data-band-word={band}>{BAND_WORD[band]}</text>}
              {out && <text x={M.l + 8} y={mid} dominantBaseline="middle" fontSize={11} fill={BAND_COLOR[band]} fillOpacity={0.8} data-band-edge={band}>{out === 'top' ? `${BAND_WORD[band]} ↑ ${lo}+` : `${BAND_WORD[band]} ↓ <${hi}`}</text>}
            </g>
          );
        })}
        {scale.ticks.map(t => (
          <g key={t.v}>
            <line x1={M.l} x2={W - M.r} y1={cy(t.v)} y2={cy(t.v)} stroke={SA.track} strokeWidth={1} />
            <text x={W - M.r + 6} y={cy(t.v)} dominantBaseline="middle" fontSize={10} fill={SA.muted} style={numStyle} data-y-tick>{t.label}</text>
          </g>
        ))}
        {!zones.length && <text x={W - M.r} y={M.t - 8} textAnchor="end" fontSize={11} fill={SA.muted}>{scale.label}</text>}
        {rankTicks(n).map(t => <text key={t} x={cx(t - 1)} y={H - M.b + 18} textAnchor="middle" fontSize={11} fill={SA.muted} style={numStyle} data-x-tick>{t}</text>)}
        <text x={M.l} y={H - 6} fontSize={10.5} fontFamily="'Geist Mono', ui-monospace, monospace" letterSpacing=".08em" fill={SA.muted}>RANK →</text>
        <line x1={M.l} x2={W - M.r} y1={M.t + plotH} y2={M.t + plotH} stroke={SA.borderStrong} strokeWidth={1} />
        {litList.map(s => pts.filter(p => ownerKeyOf(p.r, meId) === s).map(p => (
          <line key={`${s}-${p.r.key}`} data-thread={s} x1={anchors[s] ?? M.l} y1={0} x2={p.x} y2={p.y} stroke={owner(p.r).color} strokeWidth={1} opacity={0.18} style={{ transition: 'x2 400ms, y2 400ms' }} />
        )))}
        {n > 1 && <polyline data-rank-line points={pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} fill="none" stroke={SA.track} strokeWidth={1} />}
        {pts.map((p, i) => {
          const r = p.r, oc = owner(r), color = oc.color, dim = isDimmed(r, lit, meId), hollow = hollowness(r), halo = haloLevel(r), selected = r.key === selectedKey;
          const rings = !ringsOn || hollow === 'hollow' ? [] : ringSpecs(r.components, caps, { base });
          const rad = dotRadius(base, r.score);
          return (
            <g key={r.key} data-dot={r.key} data-source={r.source_label} data-owner={oc.kind === 'member' ? (r.owner_user_id === meId ? 'me' : r.owner_user_id) : oc.kind} data-new={r.new_today ? 'true' : undefined} data-dimmed={dim ? 'true' : undefined} data-hollow={hollow} data-halo={halo || undefined} data-selected={selected ? 'true' : undefined}
              role="button" tabIndex={0} aria-label={rowLabel(r, SOURCE_LABELS)} aria-pressed={selected}
              {...markHandlers(r, selected, onSelect, onOpen)}
              onMouseEnter={() => setHover({ row: r, x: p.x, y: p.y })} onMouseLeave={() => setHover(null)} onFocus={() => setHover({ row: r, x: p.x, y: p.y })} onBlur={() => setHover(null)}
              style={{ transform: `translate(${p.x}px, ${p.y}px)`, transition: 'transform 400ms ease, opacity 200ms', opacity: dim ? 0.4 : 1, cursor: 'pointer', outline: 'none' }}>
              {halo && <circle r={base + 16} fill="none" stroke={SA.text} strokeWidth={halo === 'bright' ? 2 : 1} opacity={halo === 'bright' ? 0.85 : 0.3} data-halo-ring />}
              {rings.map(rg => <circle key={rg.key} data-ring={rg.key} r={rg.r} fill="none" stroke={color} strokeWidth={1.5} opacity={hollow === 'decayed' ? 0.12 : 0.24} />)}
              <circle r={rad + 1.5} fill={SA.inset} />
              {r.new_today && <circle data-new-ring r={rad + 4} fill="none" stroke={SA.accent} strokeWidth={2} />}
              {oc.dashed
                ? <circle data-core r={rad} fill="none" stroke={color} strokeWidth={1.5} strokeDasharray="3 2" />
                : hollow === 'hollow'
                  ? <circle data-core r={rad} fill={`color-mix(in srgb, ${color} 35%, ${SA.inset})`} stroke={color} strokeWidth={1.5} strokeDasharray={p.unknown ? '2 2' : undefined} />
                  : <circle data-core r={rad} fill={color} opacity={hollow === 'decayed' ? 0.6 : 1} stroke={p.unknown ? color : 'none'} strokeDasharray={p.unknown ? '2 2' : undefined} />}
              {selected && <circle r={base + 5} fill="none" stroke={SA.text} strokeWidth={2} data-selection-ring />}
              {r.pinned && <path data-pin-glyph d={pinGlyph(rad)} fill={SA.accent} stroke={SA.inset} strokeWidth={1} />}
              {i < TOP_LABELS && <text y={-(base + (halo ? 20 : 8))} textAnchor="middle" fontSize={11} fontWeight={600} fill={SA.text} style={numStyle} data-direct-label>{r.score}</text>}
              {showTrend && r.band_changed && r.trend && r.trend !== 'flat' && <text y={base + 14} textAnchor="middle" fontSize={10} fill={r.trend === 'up' ? SA.good : SA.bad} data-trend={r.trend}>{r.trend === 'up' ? '▲' : '▼'}</text>}
              <circle r={Math.max(12, base + 6)} fill="transparent" />
            </g>
          );
        })}
        <g data-name-labels aria-hidden="true" style={{ pointerEvents: 'none' }}>
          {labels.map(l => <text key={l.key} data-name-label={l.key} x={0} y={0} textAnchor={l.anchor} dominantBaseline="central" fontSize={11} fontWeight={500} fill={SA.text} style={{ transform: `translate(${l.x}px, ${l.y}px)`, transition: 'transform 400ms ease', paintOrder: 'stroke', stroke: SA.inset, strokeWidth: 3, strokeLinejoin: 'round' }}>{l.text}</text>)}
        </g>
        {!n && <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill={SA.muted}>No companies under these filters</text>}
      </svg>
      {names === 'all' && n > 0 && <div data-names-count style={{ fontSize: 11, color: SA.muted, padding: '0 0 0 56px' }}>{labels.length} of {n} named - see Table for all</div>}
      <ChartKey ringsOn={ringsOn} />
      {hover && !pinned && <Tooltip row={hover.row} x={hover.x} y={hover.y} metric={y} />}
      {pinned && <Tooltip row={pinned.r} x={pinned.x} y={pinned.y} metric={y} pinned place={cardPlace({ x: pinned.x, y: pinned.y, W, pad: base + 14 })} onOpenName={() => onOpen && onOpen(pinned.r)} ownerColor={owner(pinned.r).color}>{menu}</Tooltip>}
    </div>
  );
}
