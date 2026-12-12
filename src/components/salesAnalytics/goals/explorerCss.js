import { KIT2 } from '../../../ui/tokens';

// explorer-card-rev-v1 (Board 6) - the Explorer's own shapes: K8 measure tags (square), member chips (round, K6 dot),
// the menu rows of its two Popovers, the K16 table (mono head over a rule, hairline rows), the phone's member rows.
const MONO = "'Geist Mono', ui-monospace, monospace", SANS = "'Geist', ui-sans-serif, system-ui, sans-serif";
export const EX = { faint: '#6B7480', dim: '#8A93A0', grid: 'rgba(120,130,144,.16)', shade: 'rgba(120,130,144,.08)', chip: '#1E242C' };
const CSS = `
.ex-ctl{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0}
.ex-gl{font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted};white-space:nowrap}
.ex-mono{font:400 12px ${MONO};color:${KIT2.muted};line-height:1.5}
.ex-ly{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 9px;border:1px solid ${KIT2.line};border-radius:2px;font:500 11px ${MONO};letter-spacing:.04em;text-transform:uppercase;color:${KIT2.muted};white-space:nowrap}
.ex-ly[aria-pressed=true]{color:${KIT2.text};border-color:${KIT2.muted}}
.ex-mc{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:7px;height:30px;padding:0 11px;border-radius:999px;border:1px solid ${KIT2.line};font:400 13px ${SANS};color:${KIT2.body};white-space:nowrap;flex:none}
.ex-mc[aria-pressed=true]{border-color:${KIT2.text};color:${KIT2.text};background:${EX.chip}}
.ex-dot{display:inline-block;flex:none;width:8px;height:8px;border-radius:999px}
.ex-name{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.ex-mi{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:32px;padding:0 10px;border-radius:6px;font:400 13.5px ${SANS};color:${KIT2.text};white-space:nowrap}
.ex-mi:hover,.ex-mi[aria-pressed=true],.ex-mi[aria-selected=true]{background:${KIT2.raise}}
.ex-mi[aria-disabled=true]{color:${EX.dim};cursor:default;background:none}
.ex-mi__s{color:${KIT2.muted};font-size:12px}
.ex-mh{display:block;padding:8px 10px 4px}
.ex-mb{padding:2px 10px 8px}
.ex-hr{height:1px;background:${KIT2.hairline};margin:4px 0}
.ex-ly:focus-visible,.ex-mc:focus-visible,.ex-mi:focus-visible,.ex-row:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.ex-t{width:100%;border-collapse:collapse;font:400 13.5px ${SANS};color:${KIT2.text}}
.ex-t th{font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted};text-align:left;height:38px;padding:0 14px 0 0;border-bottom:1px solid ${KIT2.line};white-space:nowrap}
.ex-t td{height:38px;padding:0 14px 0 0;border-top:1px solid ${KIT2.hairline};font-variant-numeric:tabular-nums;white-space:nowrap}
.ex-t tbody tr:first-child td{border-top:0}
.ex-panels{display:grid;gap:10px 0;min-width:0}
.ex-panel{min-width:0;padding:0 14px;border-left:1px solid ${KIT2.hairline};box-sizing:border-box}
.ex-row{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:1fr auto;align-items:center;gap:0 12px;width:100%;min-height:44px;border-top:1px solid ${KIT2.hairline};font:400 13.5px ${SANS};color:${KIT2.muted}}
.ex-row[aria-pressed=true]{color:${KIT2.text};font-weight:600}
.ex-row--team{cursor:default}
@media (max-width:760px){.ex-ly{height:36px}.ex-mc{height:40px}.ex-mi{min-height:44px}.ex-who{flex:1;min-width:0}.ex-who .k2-seg{display:flex}.ex-who .k2-seg button{flex:1;justify-content:center}}
`;
if (typeof document !== 'undefined' && !document.getElementById('explorer-css')) {
  const el = document.createElement('style');
  el.id = 'explorer-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
