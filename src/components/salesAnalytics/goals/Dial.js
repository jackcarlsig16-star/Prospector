import { useRef, useState } from 'react';
import { KIT2 } from '../../../ui/tokens';
import Popover from '../../../ui/overlay/Popover';
import { gaugeNumber, COLOUR_WORD, NO_TARGET } from '../../../utils/weeklyTargets';

// dashboard-rev-v1 D1 - the half-ring dial of Home › Overview's 2027 targets, drawn here (no chart dependency): the
// ring is the track, the fill = actual ÷ target in the gauge's colour (capped at the ring), a tick at the green share,
// the number inside, "of n" and the colour's WORD under it (K21: a colour never stands alone), one label line.
// Every other fact sits behind the info mark, in the built Popover (a bottom sheet on a phone).
const MONO = "'Geist Mono', ui-monospace, monospace";
export const GAUGE_INK = { green: KIT2.good, amber: KIT2.gap, red: KIT2.bad, grey: KIT2.muted, none: KIT2.muted };
export const NO_TARGET_WORD = 'no target';
export const BASIS_WORD = 'basis differs';
const CSS = `
.dl{padding:14px 10px 12px;min-width:0;box-sizing:border-box;text-align:center;color:${KIT2.text}}
.dl-ring{position:relative;width:100%;max-width:150px;margin:0 auto}
.dl-ring svg{display:block;width:100%;height:auto;overflow:visible}
.dl-n{position:absolute;left:0;right:0;bottom:0;font:600 26px 'Geist',ui-sans-serif,system-ui,sans-serif;letter-spacing:-.03em;line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap}
.dl-n--long{font-size:20px}
.dl-of{font:400 12.5px ${MONO};color:${KIT2.muted};margin-top:8px;line-height:1.4;overflow-wrap:anywhere}
.dl-of + .dl-of{margin-top:2px}
.dl-l{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:4px 6px;font:600 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif;margin-top:8px}
.dl-info{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:999px;border:1px solid ${KIT2.line};color:${KIT2.muted};font:600 11px 'Geist',sans-serif;flex:none}
.dl-info:hover{color:${KIT2.text}}
.dl-info:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.dl-facts{list-style:none;margin:0;padding:6px 8px;display:flex;flex-direction:column;gap:6px;font:400 13px 'Geist',ui-sans-serif,system-ui,sans-serif;line-height:1.45;color:${KIT2.body};text-align:left}
.dl-facts li:first-child{color:${KIT2.text};font-weight:600}
@media (max-width:899px){.dl-info{width:28px;height:28px}.dl-n{font-size:22px}.dl-n--long{font-size:17px}}
`;
if (typeof document !== 'undefined' && !document.getElementById('dial-css')) {
  const el = document.createElement('style');
  el.id = 'dial-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
const share = (n, of) => Math.max(0, Math.min(100, ((Number(n) || 0) / Number(of)) * 100));

// What a gauge draws: { state, number, fill 0-100, ink, tick (the green share, or null), of, word }.
export function dialOf(g, s) {
  const number = g.actual == null ? '—' : gaugeNumber(g.actual);
  if (g.actual == null && g.text && g.text !== NO_TARGET) return { state: 'no-list', number, fill: 0, ink: null, tick: null, of: g.text, word: null };
  if (g.basis_unmatched) return { state: 'basis', number, fill: share(g.actual, g.target), ink: KIT2.muted, tick: null, of: `of ${gaugeNumber(g.target)}`, word: BASIS_WORD };
  if (g.target == null) {
    return g.actual != null && g.cap > 0
      ? { state: 'capacity', number, fill: share(g.actual, g.cap), ink: KIT2.accent, tick: null, of: `of ${gaugeNumber(g.cap)} capacity`, word: null }
      : { state: 'none', number, fill: 0, ink: null, tick: null, of: NO_TARGET_WORD, word: null };
  }
  const colour = g.colour in COLOUR_WORD && g.colour !== 'none' ? g.colour : 'grey';
  return { state: colour, number, fill: colour === 'grey' ? 0 : share(g.actual, g.target), ink: GAUGE_INK[colour], tick: Math.min(100, s.green_pct), of: `of ${gaugeNumber(g.target)}`, word: COLOUR_WORD[colour] };
}

// A ring is drawn only for something to measure: a target over 0 (or a capacity) and a read. 'none', 'no-list' and
// grey ("not started") are a line of words instead - twelve empty rings read as one broken instrument.
export const draws = (state, g) => state === 'capacity' || (['green', 'amber', 'red', 'basis'].includes(state) && Number(g.target) > 0 && g.actual != null);

export function DialInfo({ label, lines, compact = false }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={ref} type="button" className="dl-info" aria-label={label} aria-expanded={open} onClick={() => setOpen(o => !o)} data-dial-info>i</button>
      {open && (
        <Popover anchorRef={ref} label={label} align="end" width={320} compact={compact} onClose={() => setOpen(false)} data-dial-facts>
          <ul className="dl-facts">{lines.filter(Boolean).map((line, i) => <li key={i}>{line}</li>)}</ul>
        </Popover>
      )}
    </>
  );
}

const CX = 60, CY = 58, R = 50, ARC = `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`;
const tickAt = pct => { const a = Math.PI * (1 - pct / 100), x = Math.cos(a), y = Math.sin(a); return { x1: CX + (R - 7) * x, y1: CY - (R - 7) * y, x2: CX + (R + 7) * x, y2: CY - (R + 7) * y }; };

export default function Dial({ g, settings, label, facts, under = null, compact = false }) {
  const d = dialOf(g, settings);
  return (
    <div className="dl" role="listitem" data-gauge={g.key} data-colour={g.colour} data-dial={d.state}>
      <div className="dl-ring" role="img" aria-label={[`${g.label}: ${d.number}`, d.of, d.word].filter(Boolean).join(', ')} data-dial-ring data-fill={Math.round(d.fill)} data-tick={d.tick ?? 'none'}>
        <svg viewBox="0 0 120 64" aria-hidden="true" focusable="false">
          <path d={ARC} fill="none" stroke={KIT2.trackEdge} strokeWidth="8" />
          {d.fill > 0 && <path d={ARC} fill="none" stroke={d.ink} strokeWidth="8" pathLength="100" strokeDasharray={`${d.fill} 100`} />}
          {d.tick != null && <line {...tickAt(d.tick)} stroke={KIT2.text} strokeWidth="1.5" />}
        </svg>
        <span className={d.number.length > 7 ? 'dl-n dl-n--long' : 'dl-n'} data-gauge-actual>{d.number}</span>
      </div>
      <div className="dl-of" data-gauge-target>{d.of}{d.word && <> · <span style={{ color: GAUGE_INK[d.state] || KIT2.muted }} data-gauge-word>{d.word}</span></>}</div>
      {under && <div className="dl-of" data-gauge-under>{under}</div>}
      <div className="dl-l"><span>{label}</span><DialInfo label={`About ${g.label}`} lines={facts} compact={compact} /></div>
    </div>
  );
}
