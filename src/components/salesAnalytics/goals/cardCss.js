import { KIT2 } from '../../../ui/tokens';

// facade-v1 Board 3 (specs/design/facade-v1/account-card) - the account card's one stylesheet. K20: no box inside the
// window - the facts strip, the Journey band, the Not-set line and the Activity rows are hairlines (K2); Activity,
// Fit, Intel and Network start under a faded line (K1). [data-cw="phone"] = the 390 sheet (A30): actions scroll
// sideways at 44 px, facts in two columns, Activity rows 52 px.
const MONO = "'Geist Mono', ui-monospace, monospace", SANS = "'Geist', ui-sans-serif, system-ui, sans-serif";
const CSS = `
.cw{color:${KIT2.text};font:14px ${SANS};min-width:0}
.cw-head{display:flex;align-items:center;gap:10px;padding:16px 22px 12px;flex-wrap:wrap}
.cw-head h2{margin:0;font:600 24px ${SANS};letter-spacing:-.02em;min-width:0;overflow-wrap:anywhere}
.cw-flag{font-size:11.5px;color:${KIT2.muted};white-space:nowrap}
.cw-x{all:unset;box-sizing:border-box;cursor:pointer;width:32px;height:32px;border-radius:${KIT2.radius.soft}px;border:1px solid ${KIT2.line};display:inline-flex;align-items:center;justify-content:center;color:${KIT2.muted};flex:none}
.cw-x:hover{color:${KIT2.text}}
.cw-x:focus-visible,.cw-lnk:focus-visible,.cw-f button:focus-visible,.cw-jn button:focus-visible,.cw-mi:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.cw-lnk{all:unset;cursor:pointer;color:${KIT2.link};font-weight:500;font-size:13px;white-space:nowrap}
.cw-lnk small{color:${KIT2.muted};font-size:inherit;font-weight:400}
.cw-act{display:flex;align-items:center;gap:8px;padding:0 22px 14px;flex-wrap:wrap}
.cw-act .k2-btn{height:30px;padding:0 12px;font-size:13px;gap:6px}
.cw-div{width:1px;height:20px;background:${KIT2.line};margin:0 4px;flex:none}
.cw-kbd{font:500 10.5px ${MONO};border:1px solid ${KIT2.line};border-radius:5px;padding:0 4px;color:${KIT2.muted}}
.cw-read{margin:0;padding:0 22px 14px;font-size:12.5px;color:${KIT2.muted}}
.cw-facts{display:grid;border-top:1px solid ${KIT2.hairline};border-bottom:1px solid ${KIT2.hairline}}
.cw-f{padding:10px 14px;border-right:1px solid ${KIT2.hairline};min-width:0;position:relative}
.cw-f:first-child{padding-left:22px}.cw-f:last-child{border-right:0}
.cw-f button{all:unset;box-sizing:border-box;cursor:pointer;display:block;width:100%;min-width:0;border-radius:6px}
.cw-eb{font:500 10px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted}}
.cw-v{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:500;margin-top:3px;min-width:0}
.cw-v > span:first-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.cw-v i{font-style:normal;color:${KIT2.muted};font-size:11px;flex:none}
.cw-v[data-need]{color:${KIT2.gap}}
.cw-s{font-size:11.5px;color:${KIT2.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:17px}
.cw-dot{width:8px;height:8px;border-radius:999px;display:inline-block;flex:none}
.cw-jhead{display:flex;align-items:center;gap:10px;padding:10px 22px 0;flex-wrap:wrap}
.cw-mono{font:400 12px ${MONO};color:${KIT2.muted}}
.cw-jr{display:flex;align-items:flex-start;list-style:none;margin:0;padding:14px 22px 12px;overflow-x:auto}
.cw-jn{flex:1 0 68px;position:relative;text-align:center;font-size:12px;color:${KIT2.muted}}
.cw-jn::before{content:"";position:absolute;left:-50%;right:50%;top:7px;height:2px;background:${KIT2.line}}
.cw-jn:first-child::before{display:none}
.cw-jn > *{all:unset;box-sizing:border-box;display:block;width:100%;position:relative}
.cw-jn button{cursor:pointer}
.cw-jn i{position:relative;display:inline-block;box-sizing:border-box;width:16px;height:16px;border-radius:999px;border:2px solid rgba(120,130,144,.6);background:${KIT2.track}}
.cw-jn[data-state=done] i{background:${KIT2.good};border-color:${KIT2.good}}
.cw-jn[data-state=done]::before,.cw-jn[data-state=now]::before{background:${KIT2.good}}
.cw-jn[data-state=now] i{border-color:${KIT2.text};background:${KIT2.text};box-shadow:0 0 0 4px rgba(233,236,240,.15)}
.cw-jn[data-state=now] b{color:${KIT2.text}}
.cw-jn[data-next] i{border-color:${KIT2.link};border-style:dashed}
.cw-jn[data-next] small{color:${KIT2.link}}
.cw-jn b{display:block;font-weight:500;margin-top:4px;white-space:nowrap}
.cw-jn small{display:block;font-size:11px;min-height:15px;white-space:nowrap}
.cw-notset{display:flex;gap:8px;align-items:center;padding:10px 22px;border-top:1px solid ${KIT2.hairline};font-size:13.5px;flex-wrap:wrap}
.cw-notset b{color:${KIT2.gap};font-weight:600}
.cw-notset > span{color:#6B7480}
.cw-band{margin:0 22px 14px;border-radius:${KIT2.radius.card}px;padding:12px 16px;background:linear-gradient(135deg,rgba(61,214,140,.16),rgba(61,214,140,.04) 70%)}
.cw-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 36px;padding:18px 22px 20px;border-top:1px solid ${KIT2.hairline}}
.cw-col{display:flex;flex-direction:column;min-width:0}
.cw-wide{padding:0 22px 20px;display:flex;flex-direction:column;gap:18px;min-width:0}
.cw-sec{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding-bottom:8px}
.cw-sec h3{margin:0;font:600 15px ${SANS}}
.cw-secbody{padding:12px 0 16px;display:flex;flex-direction:column;gap:8px;min-width:0}
.cw-dr{border-bottom:1px solid ${KIT2.hairline};min-width:0}
.cw-drrow{display:flex;align-items:center;gap:10px;min-height:40px;min-width:0}
.cw-drrow > button:first-child{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:40px}
.cw-drrow > button:first-child:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:-2px}
.cw-drrow b{font-weight:600;white-space:nowrap}
.cw-bar{display:block;width:3px;height:16px;flex:none;margin-right:-1px}
.cw-drrow .cw-p{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:${KIT2.muted};font-size:13px}
.cw-drbody{padding:4px 0 14px;min-width:0}
.cw-kv{display:grid;grid-template-columns:96px 1fr;gap:6px 14px;font-size:13.5px}
.cw-kv > :nth-child(odd){color:${KIT2.muted}}
.cw-pop{display:flex;flex-direction:column;gap:2px}
.cw-mi{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:32px;padding:0 10px;border-radius:6px;font-size:13.5px;color:${KIT2.text};white-space:nowrap}
.cw-mi:hover,.cw-mi[aria-selected=true],.cw-mi[aria-checked=true],.cw-mi[aria-current=true]{background:${KIT2.raise}}
.cw-mi:disabled{cursor:default;color:${KIT2.muted}}
.cw-mi span{color:${KIT2.muted};font-size:12px;overflow:hidden;text-overflow:ellipsis}
.cw-mi[data-danger]{color:${KIT2.bad}}
.cw-hr{height:1px;background:${KIT2.hairline};margin:4px 0;border:0}
.cw-form{display:flex;flex-direction:column;gap:14px}
.cw-fld{display:flex;flex-direction:column;gap:6px;min-width:0}
.cw-in{box-sizing:border-box;width:100%;border:1px solid ${KIT2.line};border-radius:${KIT2.radius.soft}px;background:${KIT2.ground};color:${KIT2.text};padding:8px 12px;font:14px ${SANS};min-height:38px;color-scheme:dark}
.cw-in:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:1px}
textarea.cw-in{resize:vertical;min-height:84px}
.cw-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.cw-err{color:${KIT2.bad};font-size:13px}
.cw-line{display:flex;gap:8px;align-items:center}
.cw[data-cw=phone] .cw-head{padding:12px 16px 8px}
.cw[data-cw=phone] .cw-head h2{font-size:22px;flex:1}
.cw[data-cw=phone] .cw-x{width:44px;height:44px}
.cw[data-cw=phone] .cw-flag{width:100%;white-space:normal}
.cw[data-cw=phone] .cw-act{flex-wrap:nowrap;overflow-x:auto;padding:0 0 12px 16px}
.cw[data-cw=phone] .cw-act .k2-btn{height:44px}
.cw[data-cw=phone] .cw-kbd,.cw[data-cw=phone] .cw-div{display:none}
.cw[data-cw=phone] .cw-facts{grid-template-columns:1fr 1fr !important;gap:0 16px;padding:0 16px;border:0}
.cw[data-cw=phone] .cw-f{border-right:0;border-top:1px solid ${KIT2.hairline};padding:10px 0}
.cw[data-cw=phone] .cw-jhead,.cw[data-cw=phone] .cw-notset{padding-left:16px;padding-right:16px}
.cw[data-cw=phone] .cw-jphone{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 16px 0;font-size:14px}
.cw[data-cw=phone] .cw-jphone .k2-btn{height:44px;border-style:dashed;border-color:${KIT2.link}}
.cw[data-cw=phone] .cw-body{grid-template-columns:minmax(0,1fr);padding:12px 16px 20px}
.cw[data-cw=phone] .cw-wide{padding:0 16px 20px}
.cw[data-cw=phone] .cw-drrow,.cw[data-cw=phone] .cw-drrow > button:first-child{min-height:52px}
.cw[data-cw=phone] .cw-drrow > button:first-child{flex-wrap:wrap;gap:0 8px;align-content:center}
.cw[data-cw=phone] .cw-drrow .cw-p{flex-basis:100%}
.cw[data-cw=phone] .cw-lnk{min-height:44px;display:inline-flex;align-items:center}
.cw[data-cw=phone] .cw-grid3{grid-template-columns:minmax(0,1fr)}
@media (max-width:760px){.cw-grid3{grid-template-columns:minmax(0,1fr)}}
`;
if (typeof document !== 'undefined' && !document.getElementById('cw-css')) {
  const el = document.createElement('style');
  el.id = 'cw-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
export const CW_CSS = CSS;
