import { useRef, useState } from 'react';
import { KIT2 } from '../../../ui/tokens';
import { SA } from '../theme';
import { fmtValue, heightPx, geometry, bucketAt, ticks, lastValue, memberHead } from './explorerModel';
import { EX } from './explorerCss';

// explorer-card-rev-v1 X2 / X4 (Board 6, E6-E19) - Who › Members: ONE measure, each member alone or over the team.
// A member's colour is only ever the round dot beside the name (chip, panel head, line end, hover card, table head);
// every line is the text ink (the member in view), grey (the other members) or dashed grey (the team). Alone = one
// small chart per member on the same y-axis, the team dashed behind; Over the team = one chart, one member picked.
// A phone gets Over the team only, with rows under the chart in place of end labels. Every value is the route's.
export const Dot = ({ color }) => <i aria-hidden="true" className="ex-dot" data-member-dot style={{ background: color }} />;
export const Name = ({ m, you = false }) => <span className="ex-name"><Dot color={m.color} />{m.label}{you && m.you ? ' · you' : ''}</span>;
const INK = { team: EX.faint, other: EX.faint, picked: KIT2.text };
const PAD = { left: 38, right: 12, ends: 132 };
const bucketWord = (data, l) => `${data.by === 'day' ? l.label : `Week of ${l.label}`}${l.current ? ` · this ${data.by}` : ''}`;

// lines: [{ key, role: 'team' | 'picked' | 'other', values, member? }], drawn in that order. ends = dot · name · last
// value at each line's end (the picked one bold), nudged apart when two lines finish close together.
export function MemberLines({ data, model, lines, W, H, ends = false, teamInk = EX.faint, weight = 2, hover, pinned, onHover, onPin, label }) {
  const n = data.labels.length;
  const g = geometry(n, H, { W, padL: PAD.left, padR: ends ? PAD.ends : PAD.right, padT: 12, padB: 24, maxColumn: 0 });
  const y = v => g.yCount(v, model.max);
  const svgRef = useRef(null);
  const toIndex = e => { const r = svgRef.current.getBoundingClientRect(); return bucketAt(((e.clientX - r.left) / r.width) * g.W, g, n); };
  const active = pinned ?? hover;
  const every = Math.max(1, Math.ceil(n / (W < 600 ? 5 : 9)));
  const rows = W < 600 ? 2 : 4;
  const labels = ends ? lines.map(l => ({ l, v: lastValue(l.values) })).filter(x => x.v != null).map(x => ({ ...x, at: y(x.v) })).sort((a, b) => a.at - b.at) : [];
  labels.forEach((x, i) => { if (i && x.at - labels[i - 1].at < 15) x.at = labels[i - 1].at + 15; });
  for (let i = labels.length - 1; i >= 0; i--) labels[i].at = Math.min(labels[i].at, i === labels.length - 1 ? g.y0 - 2 : labels[i + 1].at - 15);
  return (
    <svg ref={svgRef} width="100%" viewBox={`0 0 ${g.W} ${H}`} style={{ display: 'block', cursor: 'crosshair' }} role="img" aria-label={label} data-explorer-chart="members"
      onMouseMove={e => onHover(toIndex(e))} onMouseLeave={() => onHover(null)} onClick={e => { const i = toIndex(e); if (i != null) onPin(pinned === i ? null : i); }}>
      {data.labels.map((l, i) => (l.current || i === active) && <rect key={`s${i}`} x={g.x0 + i * g.slot} y={g.padT} width={g.slot} height={g.plotH} fill={i === active && !l.current ? EX.grid : EX.shade} data-shade={l.current ? 'current' : 'active'} />)}
      {ticks(1, rows).map((t, i) => { const at = g.y0 - t * g.plotH; return (
        <g key={i}>
          <line x1={g.x0} x2={g.x0 + g.plotW} y1={at} y2={at} stroke={i ? EX.grid : KIT2.line} />
          <text x={g.x0 - 8} y={at + 3.5} textAnchor="end" fontSize="10.5" fill={EX.faint}>{model.kind === 'rate' ? `${+(t * model.max * 100).toFixed(1)}%` : Math.round(t * model.max).toLocaleString('en-US')}</text>
        </g>); })}
      {data.labels.map((l, i) => (n - 1 - i) % every === 0 && <text key={`t${i}`} x={g.center(i)} y={H - 6} textAnchor="middle" fontSize="10.5" fill={l.current ? KIT2.muted : EX.faint}>{l.label}</text>)}
      {lines.map(l => {
        const pts = l.values.map((v, i) => (v == null ? null : [g.center(i), y(v)]));
        let d = '', on = false;
        pts.forEach(p => { if (!p) { on = false; return; } d += `${on ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)} `; on = true; });
        const picked = l.role === 'picked';
        return (
          <g key={l.key} data-line={l.role} data-member={l.member?.key}>
            <path d={d} fill="none" stroke={l.role === 'team' ? teamInk : INK[l.role]} strokeWidth={picked ? weight : 1.5} strokeDasharray={l.role === 'team' ? '5 5' : undefined} strokeLinejoin="round" />
            {picked && pts.map((p, i) => p && (data.labels[i].current ? <circle key={i} data-point="current" cx={p[0]} cy={p[1]} r="3.6" fill={KIT2.ground} stroke={KIT2.text} strokeWidth="2" /> : <circle key={i} cx={p[0]} cy={p[1]} r="2.6" fill={KIT2.text} />))}
          </g>
        );
      })}
      {labels.map(({ l, v, at }) => {
        const x = g.x0 + g.plotW - g.slot / 2 + 13, picked = l.role === 'picked';
        return (
          <g key={`e${l.key}`} data-end-label={l.key}>
            {l.member && <circle data-member-dot cx={x} cy={at} r="4.5" fill={l.member.color} stroke={KIT2.ground} strokeWidth="2" />}
            <text x={l.member ? x + 10 : x - 5} y={at + 4} fontSize="11.5" fontWeight={picked ? 600 : 400} fill={picked ? KIT2.text : KIT2.muted}>{l.member ? l.member.label : 'Team'} {fmtValue(model.kind, v)}</text>
          </g>
        );
      })}
      {pinned != null && <line x1={g.center(pinned)} x2={g.center(pinned)} y1={g.padT} y2={g.y0} stroke={KIT2.text} strokeDasharray="3 3" data-pin-line />}
    </svg>
  );
}

// E17: the bucket and the measure, then Team, the member in view (bold), the others, Unassigned. Dots, not swatches.
export function MembersHover({ data, model, index, picked, pinned, W, ends = false }) {
  const left = ((PAD.left + ((index + 0.5) / data.labels.length) * (W - PAD.left - (ends ? PAD.ends : PAD.right))) / W) * 100;
  const line = (key, name, values, bold) => (
    <div key={key} data-hover-row={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 24, color: bold ? KIT2.text : KIT2.muted, fontWeight: bold ? 600 : 400, borderTop: bold ? `1px solid ${KIT2.hairline}` : 0 }}>
      <span>{name}</span><span style={{ fontVariantNumeric: 'tabular-nums', color: bold || key === 'team' ? KIT2.text : undefined, fontWeight: bold || key === 'team' ? 600 : 400 }}>{fmtValue(model.kind, values[index])}</span>
    </div>
  );
  const first = model.members.find(m => m.key === picked);
  return (
    <div data-hover-card={pinned ? 'pinned' : 'hover'} role={pinned ? 'status' : undefined} style={{ position: 'absolute', top: 8, left: `${left}%`, transform: left > 55 ? 'translateX(-104%)' : 'translateX(4%)', zIndex: 3, minWidth: 200, padding: '10px 12px', borderRadius: 10, background: KIT2.track, border: `1px solid ${KIT2.line}`, boxShadow: '0 18px 40px rgba(0,0,0,.55)', fontSize: 13, pointerEvents: 'none' }}>
      <div style={{ fontWeight: 600, color: KIT2.text, marginBottom: 6 }}>{bucketWord(data, data.labels[index])} · {model.label}{pinned ? ' · pinned' : ''}</div>
      {line('team', 'Team', model.team.values, false)}
      {first && line(first.key, <Name m={first} />, first.values, true)}
      {model.members.filter(m => m !== first).map(m => line(m.key, <Name m={m} />, m.values, false))}
      {model.unassigned && line('unassigned', 'Unassigned', model.unassigned.values, false)}
    </div>
  );
}

// E18: Week of · Team · one column per member · Unassigned - the accessible view of both Members positions.
export function MembersTable({ data, model }) {
  const cols = [{ key: 'team', head: 'Team', values: model.team.values }, ...model.members.map(m => ({ key: m.key, head: <Name m={m} />, values: m.values })), { key: 'unassigned', head: 'Unassigned', values: model.unassigned?.values || data.labels.map(() => (model.kind === 'count' ? 0 : null)) }];
  return (
    <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label={`${model.label} by member, a table`}>
      <table className="ex-t" data-explorer-table="members">
        <thead><tr><th scope="col">{data.by === 'day' ? 'Day' : 'Week of'}</th>{cols.map(c => <th key={c.key} scope="col">{c.head}</th>)}</tr></thead>
        <tbody>
          {data.labels.map((l, i) => (
            <tr key={l.key} data-current={l.current || undefined} style={l.current ? { background: EX.shade } : undefined}>
              <td>{l.label}{l.current ? ` · this ${data.by}` : ''}</td>
              {cols.map(c => <td key={c.key} data-cell={`${model.layer}:${c.key}:${l.key}`}>{fmtValue(model.kind, c.values[i])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ExplorerMembers({ data, model, mode, picked, solo, onPick, height, phone }) {
  const [hover, setHover] = useState(null);
  const [pinned, setPinned] = useState(null);
  const at = (panel, i) => (i == null ? null : { panel, i });
  const span = `${data.labels.length} ${data.by}s`;
  const team = { key: 'team', role: 'team', values: model.team.values };
  const unit = model.kind === 'count' ? ` ${model.label.toLowerCase()}` : '';
  if (mode === 'alone') {
    const shown = solo ? model.members.filter(m => m.key === solo) : model.members;
    const one = shown.length === 1;
    const cols = Math.min(3, shown.length), panelW = one ? 1140 : Math.round(1140 / cols) - 16;
    return (
      <>
        <div className="ex-panels" data-members="alone" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {shown.map((m, i) => (
            <div key={m.key} className="ex-panel" data-member-panel={m.key} style={i % cols ? undefined : { paddingLeft: 0, borderLeft: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', padding: '10px 0 6px' }}>
                <b style={{ fontSize: 15, color: KIT2.text }}><Name m={m} /></b>
                <span className="ex-mono" data-member-head>{m.you ? 'you · ' : ''}{memberHead(model, m, data)}</span>
              </div>
              <div style={{ position: 'relative' }}>
                <MemberLines data={data} model={model} lines={[team, { key: m.key, role: 'picked', values: m.values, member: m }]} W={panelW} H={one ? heightPx(height) : 190}
                  hover={hover?.panel === m.key ? hover.i : null} pinned={pinned?.panel === m.key ? pinned.i : null} onHover={i => setHover(at(m.key, i))} onPin={i => setPinned(at(m.key, i))}
                  label={`${m.label}, ${model.label} by ${data.by}: ${memberHead(model, m, data)}. Solid = ${m.label}, dashed = the team.`} />
                {(pinned?.panel === m.key || (!pinned && hover?.panel === m.key)) && <MembersHover data={data} model={model} index={(pinned || hover).i} picked={m.key} pinned={!!pinned} W={panelW} />}
              </div>
            </div>
          ))}
        </div>
        <div className="ex-mono" data-members-foot>Solid = the member. Dashed = the team, on the same axis in every panel.{model.unassigned ? ` Unassigned mailboxes: ${model.kind === 'count' ? `${fmtValue('count', model.unassigned.total)}${unit}, ` : ''}listed in the table, no panel.` : ''}</div>
      </>
    );
  }
  const lines = [{ ...team }, ...model.members.filter(m => m.key !== picked).map(m => ({ key: m.key, role: 'other', values: m.values, member: m })), ...model.members.filter(m => m.key === picked).map(m => ({ key: m.key, role: 'picked', values: m.values, member: m }))];
  const now = data.labels.length - 1;
  const who = model.members.find(m => m.key === picked);
  return (
    <>
      <div style={{ position: 'relative' }} data-members="over">
        <MemberLines data={data} model={model} lines={lines} W={phone ? 358 : 1140} H={phone ? 230 : heightPx(height)} ends={!phone} teamInk={KIT2.muted} weight={2.5}
          hover={hover?.i ?? null} pinned={pinned?.i ?? null} onHover={i => setHover(at('over', i))} onPin={i => setPinned(at('over', i))}
          label={`${model.label} by ${data.by}, ${who ? who.label : 'each member'} over the team, ${span}. The table under View, Show, Table lists every value.`} />
        {(pinned || hover) && <MembersHover data={data} model={model} index={(pinned || hover).i} picked={picked} pinned={!!pinned} W={phone ? 358 : 1140} ends={!phone} />}
      </div>
      {phone ? (
        <div data-member-rows>
          <div className="ex-row ex-row--team"><span>Team <span className="ex-mono">dashed</span></span><b style={{ color: SA.text, fontVariantNumeric: 'tabular-nums' }}>{fmtValue(model.kind, model.team.values[now])}</b></div>
          {[...model.members.filter(m => m.key === picked), ...model.members.filter(m => m.key !== picked)].map(m => (
            <button key={m.key} type="button" className="ex-row" aria-pressed={m.key === picked} data-member-row={m.key} onClick={() => onPick(m.key)}>
              <Name m={m} you /><span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtValue(model.kind, m.values[now])}</span>
            </button>
          ))}
          <div className="ex-mono" style={{ paddingTop: 6 }}>This {data.by}'s value. Tap a row to pick that member.</div>
        </div>
      ) : <div className="ex-mono" data-members-foot>The picked member is the bold line with points; the others are thin and grey; the team is dashed. Each line ends in its member's dot and name.</div>}
    </>
  );
}
