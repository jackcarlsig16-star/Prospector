import { SA } from '../../theme';
import { FUNNEL_COLORS } from '../../palette';
import { labelStyle, numStyle } from '../goalsUi';
import { audienceWords } from '../../../../constants/funnelWords';
import { num, share, plural } from './funnelText';

// audience-funnel-v1 D38-D46 - the one flow picture, hand-drawn SVG paths (no dependency). Approached -> Visited after
// -> Came back are truly nested, so they are ribbons, and a ribbon's thickness is PEOPLE (the employees at those
// companies), never companies. Each node says both numbers. What did not go further is grey and carries a company
// count only. The employers of unknown size are a hatched block under the first node - not in the sum, not to scale,
// and no ribbon leaves it. Partner reach is a second flow under a dashed rule, teal, on its own scale. Identified,
// Replied, Meeting and Client are not sub-steps, so they are tiles beside the flow (AlsoHappened), not ribbons.
// A node opens the companies behind it (onOpen); hovering a node or a ribbon gives its two numbers.
const W = 1080, X = [24, 400, 776], NODE = 12, H = 120, GAP = 26, MIN = 3, DROP = 58;
const ribbon = (x0, y0, x1, y1, h0, h1) => { const m = (x0 + x1) / 2; return `M${x0},${y0} C${m},${y0} ${m},${y1} ${x1},${y1} L${x1},${y1 + h1} C${m},${y1 + h1} ${m},${y0 + h0} ${x0},${y0 + h0} Z`; };
const scale = (v, max) => (max > 0 && v > 0 ? Math.max(MIN, Math.round(H * v / max)) : 0);
const text = { fill: 'var(--sa-text)', fontSize: 13 };
const soft = { fill: 'var(--sa-soft)', fontSize: 12 };
const faint = { fill: 'var(--sa-muted)', fontSize: 12 };

function Lane({ y, color, heights, labels, rest, onOpen, keys, hatch }) {
  const [h0, h1, h2] = heights;
  return (
    <g>
      {h1 > 0 && <path d={ribbon(X[0] + NODE, y, X[1], y, h1, h1)} fill={color} opacity="0.45"><title>{labels[1].title}</title></path>}
      {h2 > 0 && <path d={ribbon(X[1] + NODE, y, X[2], y, h2, h2)} fill={color} opacity="0.45"><title>{labels[2].title}</title></path>}
      {[[h0, h1], [h1, h2]].map(([a, b], i) => rest[i] && (
        <g key={i} data-flow-rest={i}>
          <path d={ribbon(X[i] + NODE, y + b, X[i + 1], y + b + DROP, Math.max(MIN, a - b), Math.max(MIN, a - b))} fill={FUNNEL_COLORS.rest} opacity="0.3" />
          <rect x={X[i + 1]} y={y + b + DROP} width={NODE} height={Math.max(MIN, a - b)} rx="2" fill={FUNNEL_COLORS.rest} />
          <text x={X[i + 1] + NODE + 10} y={y + b + DROP + 14} style={{ ...text, fontSize: 15, fontWeight: 600 }}>{rest[i].n}</text>
          <text x={X[i + 1] + NODE + 10} y={y + b + DROP + 31} style={faint}>{rest[i].words}</text>
        </g>
      ))}
      {[h0, h1, h2].map((h, i) => (
        <g key={keys[i]} data-flow-node={keys[i]} role={onOpen && labels[i].open ? 'button' : undefined} tabIndex={onOpen && labels[i].open ? 0 : undefined} aria-label={labels[i].title}
          style={{ cursor: onOpen && labels[i].open ? 'pointer' : 'default' }} onClick={() => onOpen && labels[i].open && onOpen(labels[i].open)}
          onKeyDown={e => { if (onOpen && labels[i].open && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(labels[i].open); } }}>
          <title>{labels[i].title}</title>
          <rect x={X[i]} y={y} width={NODE} height={Math.max(h, MIN)} rx="2" fill={color} />
          <text x={X[i] + NODE + 10} y={y + 14} style={{ ...text, fontSize: 15, fontWeight: 600 }}>{labels[i].big}</text>
          <text x={X[i] + NODE + 10} y={y + 32} style={soft}>{labels[i].line}</text>
          {labels[i].gap && <text x={X[i] + NODE + 10} y={y + 48} style={{ fill: 'var(--sa-warn)', fontSize: 12 }}>{labels[i].gap}</text>}
        </g>
      ))}
      {hatch}
    </g>
  );
}

export default function FunnelFlow({ R, estimate, onOpen }) {
  const step = key => R.steps.find(s => s.key === key);
  const v = step('visited'), b = step('returned'), A = R.audience, P = R.partner_reach, N = R.approached;
  const unknown = a => (a.unknown ? `${num(a.unknown)} unknown` : null);
  const eh = [scale(A.sum, A.sum), scale(v.audience.sum, A.sum), scale(b.audience.sum, A.sum)];
  const ph = [scale(P.sum, P.sum), scale(v.partner_reach.sum, P.sum), scale(b.partner_reach.sum, P.sum)];
  const employer = [
    { big: `${plural(N, 'company', 'companies')}`, line: `${num(A.sum)} employees · known for ${num(A.known)}`, title: `Approached: ${num(N)} companies · ${num(A.sum)} employees`, open: null },
    { big: `${num(v.n)} of ${num(N)}`, line: `${num(v.audience.sum)} employees`, gap: unknown(v.audience), title: `${v.label}: ${num(v.n)} of ${num(N)} companies · ${num(v.audience.sum)} employees`, open: 'visited' },
    { big: `${num(R.returned_of_visited.n)} of the ${num(R.returned_of_visited.d)}`, line: `${num(b.audience.sum)} employees`, gap: unknown(b.audience), title: `${b.label}: ${num(b.n)} companies · ${num(b.audience.sum)} employees`, open: 'returned' },
  ];
  const partner = [
    { big: num(P.sum), line: `${plural(P.companies, 'partner')}, known for ${num(P.known)}`, title: `Partner reach: ${num(P.companies)} partners · ${num(P.sum)} people`, open: null },
    { big: num(v.partner_reach.sum), line: `${num(v.partner_reach.companies)} of ${plural(P.companies, 'partner')} visited after`, title: `Partners that visited after: ${num(v.partner_reach.companies)} · reach ${num(v.partner_reach.sum)}`, open: null },
    { big: num(b.partner_reach.sum), line: `${num(b.partner_reach.companies)} came back`, title: `Partners that came back: ${num(b.partner_reach.companies)} · reach ${num(b.partner_reach.sum)}`, open: null },
  ];
  const y1 = 44, hatchY = y1 + H + DROP + GAP, y2 = hatchY + 78, total = y2 + H + 30;
  const ranged = estimate && !estimate.unavailable;
  return (
    <div data-funnel-flow style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: SA.soft }}>
        {[['Employer audience (employees)', FUNNEL_COLORS.employer], ['Partner reach', FUNNEL_COLORS.partner], ['Did not go further', FUNNEL_COLORS.rest]].map(([label, color]) => (
          <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: color }} />{label}</span>
        ))}
        <span style={{ color: SA.muted }}>Ribbon thickness = people. Each flow has its own scale.</span>
      </div>
      <svg viewBox={`0 0 ${W} ${total}`} width="100%" role="group" aria-label="Who we approached, and who came to the site" style={{ display: 'block', maxWidth: W, fontFamily: 'inherit' }}>
        <defs>
          <pattern id="funnel-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="var(--sa-warn)" strokeWidth="1.5" opacity="0.6" /></pattern>
        </defs>
        {['Approached', 'Visited after we reached out', 'Came back · 2+ weeks'].map((t, i) => <text key={t} x={X[i]} y={18} style={{ ...labelStyle, fill: 'var(--sa-muted)', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{t}</text>)}
        <Lane y={y1} color={FUNNEL_COLORS.employer} heights={eh} labels={employer} keys={['approached', 'visited', 'returned']} onOpen={onOpen}
          rest={[N - v.n > 0 ? { n: num(N - v.n), words: 'not on the site yet' } : null, v.n - b.n > 0 ? { n: num(v.n - b.n), words: 'visited in one week only' } : null, null]}
          hatch={A.unknown > 0 && (
            <g data-flow-unknown>
              <rect x={X[0]} y={hatchY} width="150" height="26" rx="3" fill="url(#funnel-hatch)" stroke="var(--sa-warn)" strokeDasharray="4 3" />
              <text x={X[0] + 160} y={hatchY + 11} style={{ fill: 'var(--sa-warn)', fontSize: 12, fontWeight: 600 }}>{plural(A.unknown, 'company', 'companies')}, size not known</text>
              <text x={X[0] + 160} y={hatchY + 26} style={faint}>{ranged ? `${estimate.label}: ${num(estimate.low)} to ${num(estimate.high)} with them · never added to the ${num(A.sum)}` : `not in the ${num(A.sum)} · not to scale`}</text>
            </g>
          )} />
        <line x1="0" x2={W} y1={y2 - 30} y2={y2 - 30} stroke="var(--sa-border)" strokeDasharray="5 4" />
        <text x={X[0]} y={y2 - 12} style={{ ...labelStyle, fill: 'var(--sa-muted)', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Partner reach (channel) · a separate flow · never added to the audience above</text>
        <Lane y={y2} color={FUNNEL_COLORS.partner} heights={ph} labels={partner} keys={['p-approached', 'p-visited', 'p-returned']} rest={[null, null, null]} />
      </svg>
    </div>
  );
}

// D42 + A1 / A8 / A12: the four outcomes counted on the same companies. Each tile is a button that opens its list.
// company-plan ruling 2: the Client tile counts signed clients; the ones not signed yet are the labelled line beside it.
export function AlsoHappened({ R, outside = [], verbalWords = '', includeOutside = false, open, onOpen }) {
  const N = R.approached;
  const tiles = ['identified', 'replied', 'meeting', 'client'].map(k => R.steps.find(s => s.key === k));
  return (
    <div data-funnel-also style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <span style={{ fontSize: 13, color: SA.muted }}><b style={{ color: SA.text, fontWeight: 600 }}>Also happened</b> · Counted on the same {num(N)}. Not sub-steps of the flow, so they are not drawn as ribbons.</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {tiles.map(s => {
          const client = s.key === 'client', extra = client && includeOutside ? outside.length : 0;
          const none = !(s.n + (client ? outside.length + (verbalWords ? 1 : 0) : 0));
          return (
            <button key={s.key} type="button" data-also={s.key} aria-expanded={open === s.key} disabled={none} onClick={() => onOpen(open === s.key ? null : s.key)}
              style={{ flex: '1 1 190px', minWidth: 0, textAlign: 'left', background: SA.inset, border: `1px solid ${open === s.key ? SA.accent : SA.border}`, borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 2, color: SA.text, cursor: none ? 'default' : 'pointer', font: 'inherit' }}>
              <span style={{ fontSize: 12, color: SA.muted }}>{s.label}</span>
              <span style={{ fontSize: 22, fontWeight: 600, ...numStyle }}>{num(s.n + extra)} <span style={{ fontSize: 13, fontWeight: 400, color: SA.muted }}>of {num(N)} · {share(s.of_approached)}</span></span>
              <span style={{ fontSize: 12, color: SA.soft, minHeight: 16 }}>{[s.audience.companies ? audienceWords(s.audience) : null, s.partner_reach.companies ? `partner reach ${num(s.partner_reach.sum)}` : null, s.checked ? `${num(s.checked)} checked` : null].filter(Boolean).join(' · ')}</span>
              {client && verbalWords && <span data-also-verbal style={{ fontSize: 12, color: SA.soft }}>{verbalWords}</span>}
              {client && outside.length > 0 && <span data-also-outside style={{ fontSize: 12, color: outside.some(c => !c.employees) ? SA.bad : SA.soft }}>{includeOutside ? `includes ${plural(outside.length, 'signed client')} won outside outreach` : `+ ${plural(outside.length, 'signed client')} outside this funnel`}</span>}
              {!none && <span style={{ fontSize: 12, color: SA.link }}>{open === s.key ? 'Hide the list' : client && !s.n ? 'See the clients ▸' : `See the ${num(s.n)} ▸`}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
