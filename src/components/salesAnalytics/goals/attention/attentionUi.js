import { useRef, useState } from 'react';
import Popover from '../../../../ui/overlay/Popover';
import { K2Pill } from '../../../../ui/kit2';
import { KIT2 } from '../../../../ui/tokens';
import { STATUS_WORD } from './feedRuns';

// facade-v1 Board 1 - the small pieces Needs attention and Connections share: the round status pill (K6), the ⓘ that
// opens the server's note word for word in the built Popover (N3), and the stylesheet of the hairline rows.
const TONE = { ok: KIT2.good, stale: KIT2.gap, failed: KIT2.bad, running: KIT2.accent, not_connected: KIT2.muted };
export const FeedPill = ({ status, children }) => <K2Pill color={TONE[status] || KIT2.muted} data-feed-status={status}>{children || STATUS_WORD[status] || status}</K2Pill>;

export function InfoNote({ text, label = 'About this', compact = false }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <>
      <button ref={ref} type="button" className="na-info" aria-label={label} aria-expanded={open} onClick={() => setOpen(o => !o)} data-k2-shape="round">i</button>
      {open && (
        <Popover anchorRef={ref} label={label} align="end" width={300} compact={compact} onClose={() => setOpen(false)} data-info-note>
          <p style={{ margin: 0, padding: '6px 8px', fontSize: 13.5, lineHeight: 1.45, color: KIT2.body }}>{text}</p>
        </Popover>
      )}
    </>
  );
}

const MONO = "'Geist Mono', ui-monospace, monospace";
// The ⓘ's own rules, for a page that uses InfoNote without the hairline rows.
export const INFO_CSS = `
.na-info{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:999px;border:1px solid ${KIT2.line};color:${KIT2.muted};font:600 10.5px 'Geist',sans-serif;flex:none}
.na-info:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
@media (max-width:899px){.na-info{width:28px;height:28px}}
`;
export const NA_CSS = `${INFO_CSS}
.na{display:flex;flex-direction:column;gap:22px;color:${KIT2.text};font-family:'Geist',ui-sans-serif,system-ui,sans-serif}
.na-mono{font:400 12px ${MONO};color:${KIT2.muted};font-variant-numeric:tabular-nums}
.na-sec h3{margin:0;font:600 15px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.text}}
.na-sec .k2-sec{padding-bottom:8px}
.na-row{display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 0;font-size:14px}
.na-row + .na-row{border-top:1px solid ${KIT2.hairline}}
.na-row b{font-weight:600;color:${KIT2.text};font-variant-numeric:tabular-nums}
.na-rt{flex:1;min-width:0;color:${KIT2.body};line-height:1.35;overflow-wrap:anywhere}
.na-box .na-row{padding:8px 12px}
.na-box .na-foot{border-top:1px solid ${KIT2.hairline};padding:12px;display:flex;flex-direction:column;gap:8px}
.na-link{all:unset;cursor:pointer;color:${KIT2.link};font-weight:500;font-size:13px;white-space:nowrap}
.na-link:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
.na .k2-btn{height:30px;padding:0 12px;font-size:13px}
.na-done{color:${KIT2.good};font-size:13px}
.na-check{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:${KIT2.body}}
@media (max-width:899px){.na-row{min-height:44px}.na .k2-btn{min-height:44px}}
`;
