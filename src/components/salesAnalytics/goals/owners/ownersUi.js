import { KIT2 } from '../../../../ui/tokens';
import { Eyebrow, DotGrid } from '../../../../ui/kit2';

// owners-and-verticals-v1 Stage 2 - what Settings › Verticals, Settings › Owners and the hub share (boards
// specs/design/owners-verticals/*.dc.html): K2 hairline rows, the K7 chip, the page head (K11 with the page's one dot
// grid behind the title only), the member dot. K24: a member's colour is a ROUND dot and nothing else on these pages;
// no section colour is used here. Amber (KIT2.gap) = a gap a click on this page fixes.
const MONO = "'Geist Mono', ui-monospace, monospace", SANS = "'Geist', ui-sans-serif, system-ui, sans-serif";
export const OV_CSS = `
.ov-page{position:relative;min-width:0;color:${KIT2.text};font:400 14px ${SANS}}
.ov-h1{margin:8px 0 6px;font:600 40px ${SANS};letter-spacing:-.03em;line-height:1.05}
.ov-sub{color:${KIT2.muted};font-size:14px;margin:0 0 20px;max-width:820px;line-height:1.45}
.ov-mono{font:400 12px ${MONO};color:${KIT2.muted};font-variant-numeric:tabular-nums}
.ov-sec{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding-bottom:8px;margin-top:22px}
.ov-sec h2{margin:0;font:600 15px ${SANS};color:${KIT2.text}}
.ov-tr{display:grid;align-items:center;min-height:42px;border-top:1px solid ${KIT2.hairline};font-size:13.5px;gap:0 14px;min-width:0}
.ov-tr > *{min-width:0}
.ov-th{font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted};min-height:30px;border-top:0}
.ov-link{all:unset;cursor:pointer;color:${KIT2.link};font-weight:500;font-size:13px;white-space:nowrap}
.ov-link:focus-visible,.ov-chip:focus-visible,.ov-grip:focus-visible,.ov-stage:focus-visible,.ov-row56:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.ov-link[disabled]{color:${KIT2.muted};cursor:default}
.ov-quiet{all:unset;cursor:pointer;color:${KIT2.muted};font-size:12.5px;white-space:nowrap}
.ov-gap{color:${KIT2.gap}}
.ov-clip{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ov-dot{display:inline-block;flex:none;width:8px;height:8px;border-radius:999px}
.ov-who{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.ov-grip{all:unset;cursor:grab;color:#6B7480;font:400 12px ${MONO};letter-spacing:-2px;padding:6px 4px 6px 0}
.ov-chip{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:7px;height:30px;padding:0 10px 0 7px;border-radius:8px;border:1px solid ${KIT2.line};background:${KIT2.track};font:500 13px ${SANS};color:${KIT2.text};white-space:nowrap;max-width:100%}
button.ov-chip{cursor:pointer}
.ov-chip[draggable=true]{cursor:grab}
.ov-chip .g{color:#6B7480;font-size:11px;letter-spacing:-2px}
.ov-chip--sup{border-style:dashed;color:${KIT2.body}}
.ov-chip--ghost{opacity:.35;border-style:dotted}
.ov-chip--plain{padding:0 10px}
.ov-chiptag{display:inline-flex;align-items:center;height:16px;padding:0 5px;border:1px solid ${KIT2.line};font:500 9.5px ${MONO};letter-spacing:.06em;text-transform:uppercase;color:${KIT2.body}}
.ov-cols{display:flex;min-width:0}
.ov-col{flex:1;min-width:0;padding:0 16px;border-left:1px solid ${KIT2.hairline}}
.ov-col:first-child{border-left:0;padding-left:0;flex:.9}
.ov-colhead{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;padding:10px 0 8px;border-bottom:1px solid ${KIT2.hairline}}
.ov-colhead .ov-mono{white-space:nowrap}
.ov-colhead b{font-size:15px;font-weight:600}
.ov-colbody{display:flex;flex-direction:column;gap:7px;align-items:flex-start;padding:10px 0 14px;min-height:60px}
.ov-drop{box-sizing:border-box;width:100%;border:1px dashed ${KIT2.accent};border-radius:8px;height:30px;display:flex;align-items:center;padding:0 10px;color:${KIT2.link};font-size:12.5px;background:rgba(143,168,255,.07)}
.ov-mi{all:unset;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:32px;padding:0 10px;border-radius:6px;font-size:13.5px;color:${KIT2.text};white-space:nowrap;cursor:pointer}
.ov-mi:hover,.ov-mi:focus-visible{background:${KIT2.raise}}
.ov-mi[disabled]{color:${KIT2.muted};cursor:default;background:none}
.ov-mi small{color:${KIT2.muted};font-size:12px}
.ov-in{box-sizing:border-box;width:100%;border:1px solid ${KIT2.line};border-radius:8px;background:${KIT2.ground};color:${KIT2.text};padding:8px 12px;font:14px ${SANS};min-height:38px}
.ov-in:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:1px}
.ov-fld{display:flex;flex-direction:column;gap:6px;min-width:0}
.ov-fld > .k2-seg{align-self:flex-start}
.ov-tokens{display:flex;flex-wrap:wrap;gap:6px;align-items:center;border:1px solid ${KIT2.line};border-radius:8px;background:${KIT2.ground};padding:6px 8px;min-height:38px}
.ov-tokens input{all:unset;flex:1 1 90px;min-width:90px;font:13px ${SANS};color:${KIT2.text};min-height:24px}
.ov-token{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 4px 0 8px;border:1px solid ${KIT2.line};border-radius:6px;font-size:12.5px;color:${KIT2.body};max-width:100%}
.ov-token button{all:unset;cursor:pointer;color:${KIT2.muted};width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;border-radius:4px}
.ov-token button:focus-visible{outline:2px solid ${KIT2.accent}}
.ov-k4{border-radius:16px;background:linear-gradient(135deg,#1E242C,#171C22);border:1px solid ${KIT2.hairline};display:flex;align-items:center;padding:18px 0 18px 22px}
.ov-stat{padding:0 22px;border-left:1px solid ${KIT2.hairline};min-width:0}
.ov-stat b{display:block;font:600 26px ${SANS};letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.ov-stat small{font-size:14px;color:${KIT2.muted};font-weight:400}
.ov-two{display:grid;grid-template-columns:1.15fr 1fr;gap:0 40px}
.ov-half{display:grid;grid-template-columns:1fr 1fr;gap:0 40px}
.ov-stages{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));border-top:1px solid ${KIT2.hairline}}
.ov-stage{all:unset;cursor:pointer;box-sizing:border-box;padding:10px 0 12px 10px;border-left:1px solid ${KIT2.hairline};color:${KIT2.text};min-width:0}
.ov-stage:first-child{border-left:0;padding-left:0}
.ov-stage b{display:block;font-size:18px;margin-top:2px;font-variant-numeric:tabular-nums}
.ov-stage .k2-eb{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:6px}
.ov-row56{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;min-height:56px;width:100%;border-top:1px solid ${KIT2.hairline};cursor:pointer}
.ov-sublist{list-style:none;margin:0;padding:0 0 8px 0}
.ov-sublist li{display:flex;gap:10px;justify-content:space-between;align-items:baseline;padding:6px 0 6px 14px;border-top:1px solid ${KIT2.hairline};font-size:13px;color:${KIT2.body}}
@media (max-width:899px){
  .ov-h1{font-size:30px}
  .ov-two,.ov-half{grid-template-columns:minmax(0,1fr)}
  .ov-k4{display:block;padding:14px 16px}
  .ov-stats{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;margin-top:14px}
  .ov-stat{padding:0;border-left:0}
  .ov-stat b{font-size:22px}
  .ov-cols{display:block}
  .ov-col,.ov-col:first-child{border-left:0;padding:0}
  .ov-link,.ov-quiet{min-height:44px;display:inline-flex;align-items:center}
  .ov-chip{min-height:44px}
  .ov-mi{min-height:44px}
  .ov-stages{grid-template-columns:repeat(4,minmax(0,1fr))}
  .ov-stage:nth-child(5){border-left:0;padding-left:0}
}
`;
if (typeof document !== 'undefined' && !document.getElementById('ov-owners-css')) {
  const el = document.createElement('style');
  el.id = 'ov-owners-css';
  el.textContent = OV_CSS;
  document.head.appendChild(el);
}

export const MemberDot = ({ color, name }) => <span className="ov-who"><i className="ov-dot" style={{ background: color }} aria-hidden="true" data-k2-shape="round" data-member-dot />{name}</span>;

// The page head: the crumb in the workspace's ink, the title, one line of what the page is. The dot grid sits behind
// the title area only (K18), never behind a row.
export function PageHead({ crumb, title, sub, compact = false, children = null }) {
  return (
    <header style={{ position: 'relative' }}>
      {!compact && <DotGrid style={{ top: -18, right: 0, width: 260, height: 110 }} />}
      <div style={{ position: 'relative' }}>
        <Eyebrow color="var(--sh-ink, #EE6FA8)">{crumb}</Eyebrow>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}><h1 className="ov-h1" style={{ flex: 1, minWidth: 0 }}>{title}</h1>{children}</div>
        {sub && <p className="ov-sub">{sub}</p>}
      </div>
    </header>
  );
}

export const Section = ({ id, title, scope, children }) => <div className="ov-sec"><h2 id={id}>{title}</h2>{scope != null && <span className="ov-mono">{scope}</span>}{children}</div>;
export const num = v => Number(v || 0).toLocaleString('en-US');
