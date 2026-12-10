import React, { createContext, useContext, forwardRef } from 'react';
import { KIT2, KIT2_RAINBOW } from './tokens';

// facade-v1 P10 - Kit v2 primitives. Each is one of the board's treatments (specs/design/kit-v2/KitV2.dc.html):
//   FadedLine    the start of a section: solid for a third, then gone            (treatment 1)
//   OutlinedBox  a set that belongs together: 10 px corners, no fill             (treatment 3; hairlines inside)
//   FilledCard   the one thing that should pop: 16 px corners, a tinted wash     (treatment 4; one or two a screen)
//   K2Button     shape "soft" (everyday) or "round" (the one primary: inverted)  K2Seg  soft, segmented
//   K2Pill       round: a state                                                  K2Tag  square: a label or a datum
// The designer's board picks the treatment per block; nothing here chooses for a page.
const MONO = "'Geist Mono', ui-monospace, monospace", SANS = "'Geist', ui-sans-serif, system-ui, sans-serif";
export const KIT2_CSS = `
.k2-fade{height:1px;border:0;margin:0;background:linear-gradient(90deg,${KIT2.line} 0%,${KIT2.line} 35%,rgba(120,130,144,0) 100%)}
.k2-sec{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding-bottom:12px}
.k2-sec h2{margin:0;font:600 19px ${SANS};letter-spacing:-.01em;color:${KIT2.text}}
.k2-eb{font:500 11px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted}}
.k2-mono{font:400 12.5px ${MONO};color:${KIT2.muted}}
.k2-box{border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;overflow:hidden;color:${KIT2.text}}
.k2-box > .k2-cell{border-right:1px solid ${KIT2.hairline}}
.k2-box > .k2-cell:last-child{border-right:0}
.k2-pop{border-radius:${KIT2.radius.card}px;padding:22px 24px;position:relative;overflow:hidden;color:${KIT2.text}}
.k2-pop--teal{background:linear-gradient(135deg,rgba(35,176,159,.20),rgba(35,176,159,.05) 60%,rgba(143,168,255,.08))}
.k2-pop--scout{background:linear-gradient(135deg,rgba(255,138,61,.20),rgba(255,138,61,.04) 70%)}
.k2-pop--gap{background:rgba(242,181,68,.07)}
.k2-pop > *{position:relative}
.k2-dots{position:absolute;pointer-events:none;background-image:radial-gradient(rgba(143,168,255,.22) 1px,transparent 1.2px);background-size:14px 14px;-webkit-mask-image:linear-gradient(90deg,transparent 0%,#000 55%,#000 100%);mask-image:linear-gradient(90deg,transparent 0%,#000 55%,#000 100%)}
.k2-btn{height:${KIT2.control.height}px;padding:0 14px;border-radius:${KIT2.radius.soft}px;border:1px solid ${KIT2.line};background:transparent;color:${KIT2.text};font:500 13.5px ${SANS};display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;box-sizing:border-box;cursor:pointer;flex:none}
.k2-btn:hover:not(:disabled){border-color:${KIT2.muted}}
.k2-btn:disabled{cursor:not-allowed;border-style:dashed;color:${KIT2.muted}}
.k2-btn--round{background:${KIT2.text};border-color:${KIT2.text};color:${KIT2.ground};border-radius:${KIT2.radius.round}px;padding:0 18px}
.k2-btn--round:hover:not(:disabled){background:#fff;border-color:#fff}
.k2-btn--round:disabled{background:transparent;color:${KIT2.muted}}
.k2-btn:focus-visible,.k2-seg button:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.k2-seg{display:inline-flex;border:1px solid ${KIT2.line};border-radius:${KIT2.radius.soft}px;padding:3px;gap:2px}
.k2-seg button{all:unset;box-sizing:border-box;cursor:pointer;height:${KIT2.control.seg}px;padding:0 12px;display:inline-flex;align-items:center;font:400 13.5px ${SANS};color:${KIT2.muted};border-radius:${KIT2.radius.softInner}px;white-space:nowrap}
.k2-seg button[aria-pressed=true]{background:${KIT2.raise};color:${KIT2.text};font-weight:500}
.k2-tag{display:inline-flex;align-items:center;gap:6px;height:${KIT2.control.tag}px;padding:0 8px;border-radius:${KIT2.radius.square}px;border:1px solid ${KIT2.line};font:500 11px ${MONO};letter-spacing:.06em;text-transform:uppercase;color:${KIT2.body};white-space:nowrap}
.k2-pill{display:inline-flex;align-items:center;gap:6px;height:${KIT2.control.tag}px;padding:0 10px;border-radius:${KIT2.radius.round}px;border:1px solid currentColor;font:600 12px ${SANS};white-space:nowrap}
.k2-ai{position:relative;border-color:transparent !important}
.k2-ai::before{content:"";position:absolute;inset:-1px;border-radius:inherit;padding:1px;background:${KIT2_RAINBOW};-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
.k2-ai:disabled::before{opacity:.45}
.k2-btn--good{border-color:rgba(61,214,140,.7);color:${KIT2.good}}
.k2-btn--good:hover:not(:disabled){border-color:${KIT2.good}}
.k2-fade--ai{height:2px;background:${KIT2_RAINBOW};opacity:.85;-webkit-mask-image:linear-gradient(90deg,#000 55%,transparent);mask-image:linear-gradient(90deg,#000 55%,transparent)}
.k2-paid{display:inline-block;flex:none;width:6px;height:6px;border-radius:999px;background:${KIT2.scout};margin-left:2px}
.k2-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.k2-live{display:inline-block;flex:none;width:10px;height:10px;border-radius:999px;background:#39FF14;box-shadow:0 0 10px #39FF14}
@media (max-width:899px){.k2-btn{min-height:40px}.k2-seg button{min-height:36px}}
`;
if (typeof document !== 'undefined' && !document.getElementById('ui-kit2-css')) {
  const el = document.createElement('style');
  el.id = 'ui-kit2-css';
  el.textContent = KIT2_CSS;
  document.head.appendChild(el);
}

// The page-level switch (rulings Q5): a page is v1 or v2 whole, never half. Kit v1 pieces that differ in v2 (Card)
// read it; everything outside a KitPage is 1.
const KitVersion = createContext(1);
export const useKitVersion = () => useContext(KitVersion);
export function KitPage({ version = 2, children, style }) {
  const v = version === 2 ? 2 : 1;
  return <KitVersion.Provider value={v}><div data-kit={v} style={style}>{children}</div></KitVersion.Provider>;
}

// ai: the 2 px rainbow line over AI-written content (K23).
export const FadedLine = ({ ai = false, style }) => <hr className={ai ? 'k2-fade k2-fade--ai' : 'k2-fade'} data-ai={ai || undefined} aria-hidden="true" style={style} />;
export function SectionHead({ title, scope, children }) {
  return <><div className="k2-sec"><h2>{title}</h2>{scope != null && <span className="k2-mono">{scope}</span>}{children}</div><FadedLine /></>;
}
export function OutlinedBox({ columns, label, style, children, ...rest }) {
  return <div className="k2-box" role={label ? 'group' : undefined} aria-label={label} style={{ ...(columns ? { display: 'grid', gridTemplateColumns: `repeat(${columns},minmax(0,1fr))` } : null), ...style }} data-k2="box" {...rest}>{children}</div>;
}
export const BoxCell = ({ style, children }) => <div className="k2-cell" style={{ padding: '16px 18px', minWidth: 0, ...style }}>{children}</div>;
const TONES = ['teal', 'scout', 'gap'];
export function FilledCard({ tone = 'teal', dots = false, label, style, children, ...rest }) {
  return (
    <div className={`k2-pop k2-pop--${TONES.includes(tone) ? tone : 'teal'}`} role={label ? 'group' : undefined} aria-label={label} style={style} data-k2="card" {...rest}>
      {dots && <DotGrid style={{ inset: 0, opacity: 0.5 }} />}
      {children}
    </div>
  );
}
// One per screen, never behind text or data (rulings Q4): the caller places it in an empty corner.
export const DotGrid = ({ style }) => <div className="k2-dots" aria-hidden="true" data-k2="dots" style={style} />;

// ai: the rainbow edge (K23, class k2-ai - a mask ring, so the fill stays whatever the surface is and a kit v1 button
// can wear it too). tone="good": the one green-edged action in a row.
export const K2Button = forwardRef(function K2Button({ shape = 'soft', ai = false, tone, type = 'button', className, children, ...rest }, ref) {
  return <button ref={ref} type={type} className={['k2-btn', shape === 'round' && 'k2-btn--round', ai && 'k2-ai', tone === 'good' && 'k2-btn--good', className].filter(Boolean).join(' ')} data-ai={ai || undefined} data-k2-shape={shape === 'round' ? 'round' : 'soft'} {...rest}>{children}</button>;
});
export function K2Seg({ label, items, value, onChange }) {
  return <div className="k2-seg" role="group" aria-label={label} data-k2-shape="soft">{items.map(([id, text]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}</div>;
}
export const K2Pill = ({ color = KIT2.muted, children, ...rest }) => <span className="k2-pill" style={{ color }} data-k2-shape="round" {...rest}>{children}</span>;
export const K2Tag = ({ color, children, ...rest }) => <span className="k2-tag" style={color ? { borderColor: color, color: KIT2.text } : undefined} data-k2-shape="square" {...rest}>{children}</span>;
// facade-v1 P6 / T3 - the "uses Claude" glyph: a 6 px Scout-orange dot after the label of every control that spends a
// Claude call, never a figure. Its words reach a screen reader only where the control has no aria-label of its own;
// a control with one adds PAID_WORDS to it.
export const PAID_WORDS = 'uses a Claude call';
export const PaidDot = () => <><i className="k2-paid" aria-hidden="true" title="Uses a Claude call" data-paid /><span className="k2-sr">({PAID_WORDS})</span></>;
// The neon dot: Scout is working (K21) - the only neon on a page.
export const LiveDot = () => <i className="k2-live" aria-hidden="true" data-live />;
export const Eyebrow =({ color, children, style }) => <span className="k2-eb" style={{ ...(color ? { color } : null), ...style }}>{children}</span>;
