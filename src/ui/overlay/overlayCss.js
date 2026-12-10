import { KIT2 } from '../tokens';

// facade-v1 P2 - the one stylesheet of the overlay primitives (Kit v2 shapes, dark only). One z-tier each, above every
// page surface: fixture < popover < modal < toast. HEADER_H is the shell's 56 px header the fixture sits under.
export const OVERLAY_Z = { fixture: 4002, popover: 4020, modal: 4040, toast: 4060 };
export const HEADER_H = 56;
const SANS = "'Geist', ui-sans-serif, system-ui, sans-serif";
const CSS = `
.ov-fixture{position:fixed;top:${HEADER_H}px;right:0;bottom:0;z-index:${OVERLAY_Z.fixture};max-width:100vw;background:${KIT2.ground};border-left:1px solid ${KIT2.line};color:${KIT2.text};font:14px ${SANS};display:flex;flex-direction:column;box-shadow:-18px 0 40px rgba(0,0,0,.45)}
.ov-fixture--sheet{top:0;left:0;width:auto !important;border-left:0;box-shadow:none}
.ov-fixture[hidden]{display:none}
.ov-head{flex:none;display:flex;align-items:center;gap:10px;min-height:52px;padding:0 16px}
.ov-head h2{margin:0;font:600 17px ${SANS};letter-spacing:-.01em;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ov-body{flex:1;min-height:0;overflow-y:auto;padding:14px 16px 20px}
.ov-x{all:unset;box-sizing:border-box;cursor:pointer;min-width:32px;height:32px;padding:0 8px;border-radius:${KIT2.radius.soft}px;display:inline-flex;align-items:center;justify-content:center;gap:6px;color:${KIT2.muted};font:500 13.5px ${SANS}}
.ov-x:hover{color:${KIT2.text}}
.ov-x:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:-2px}
.ov-scrim{position:fixed;inset:0;background:rgba(0,0,0,.55)}
.ov-modal{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);max-width:calc(100vw - 32px);max-height:calc(100dvh - 48px);background:${KIT2.track};border:1px solid ${KIT2.line};border-radius:${KIT2.radius.card}px;color:${KIT2.text};font:14px ${SANS};display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(0,0,0,.6);overflow:hidden}
.ov-modal:focus{outline:none}
.ov-modal--sheet{top:0;left:0;right:0;bottom:0;transform:none;width:auto !important;max-width:none;max-height:none;border:0;border-radius:0}
.ov-foot{flex:none;display:flex;justify-content:flex-end;gap:10px;padding:12px 16px;flex-wrap:wrap}
.ov-guard{flex:none;display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 16px;background:rgba(242,181,68,.07);color:${KIT2.body};font-size:14px}
.ov-guard b{color:${KIT2.text};font-weight:600}
.ov-pop{position:fixed;background:${KIT2.track};border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;color:${KIT2.text};font:14px ${SANS};box-shadow:0 18px 44px rgba(0,0,0,.55);padding:6px;max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow-y:auto;box-sizing:border-box}
.ov-pop--sheet{left:0 !important;right:0 !important;top:auto !important;bottom:0;width:auto !important;max-width:none;max-height:86dvh;border-radius:${KIT2.radius.card}px ${KIT2.radius.card}px 0 0;border-width:1px 0 0;padding:10px 16px 20px}
.ov-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:${OVERLAY_Z.toast};display:flex;align-items:center;gap:12px;max-width:calc(100vw - 24px);padding:10px 12px 10px 16px;background:${KIT2.raise};border:1px solid ${KIT2.line};border-radius:${KIT2.radius.box}px;color:${KIT2.text};font:14px ${SANS};box-shadow:0 14px 36px rgba(0,0,0,.5)}
.ov-toast--bad{border-color:#FF6B6B}
.ov-toast--phone{bottom:76px}
.ov-modal--bare{background:transparent;border:0;box-shadow:none}
.ov-modal--bare .ov-body{padding:0;overflow:visible}
.ov-modal--bare .ov-confirm{background:color-mix(in srgb,var(--ui-accent,${KIT2.accent}) 6%,${KIT2.track});box-shadow:0 18px 44px rgba(0,0,0,.55)}
.ov-confirm{border:1px solid var(--ui-accent,${KIT2.accent});border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;background:color-mix(in srgb,var(--ui-accent,${KIT2.accent}) 6%,transparent);min-width:0;font-family:${SANS}}
.ov-confirm__title{font-size:13px;color:var(--ui-text,${KIT2.text})}
.ov-confirm ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.ov-confirm li{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 12px;padding:5px 0;border-top:1px solid color-mix(in srgb,var(--ui-border,${KIT2.line}) 25%,transparent);font-size:12.5px;color:var(--ui-text,${KIT2.text});min-width:0}
.ov-confirm li small{color:var(--ui-muted,${KIT2.muted})}
.ov-confirm li.is-skipped{color:var(--ui-muted,${KIT2.muted})}
.ov-confirm__note{flex-basis:100%;font-size:11px}
.ov-confirm__foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.ov-cbtn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border-radius:8px;border:1px solid color-mix(in srgb,var(--ui-border,${KIT2.line}) 45%,transparent);background:var(--ui-surface2,${KIT2.raise});color:var(--ui-text,${KIT2.text});font:500 13px ${SANS};cursor:pointer;white-space:nowrap}
.ov-cbtn:disabled{opacity:.5;cursor:default}
.ov-cbtn:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.ov-cbtn--accent{background:var(--ui-accent,${KIT2.accent});border-color:var(--ui-accent,${KIT2.accent});color:#12161B;font-weight:600}
.ov-cbtn kbd{font:inherit;font-size:10px;margin-left:4px;color:inherit;border:1px solid currentColor;border-radius:4px;padding:0 4px}
.ov-link{all:unset;cursor:pointer;color:${KIT2.link};font-weight:500;text-decoration:underline;text-underline-offset:3px}
.ov-link:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
@media print{.ov-fixture,.ov-modal,.ov-pop,.ov-toast,.ov-scrim{display:none !important}}
`;
if (typeof document !== 'undefined' && !document.getElementById('ui-overlay-css')) {
  const el = document.createElement('style');
  el.id = 'ui-overlay-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
export const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export const modalOpen = () => typeof document !== 'undefined' && !!document.querySelector('[data-ui-modal]');
