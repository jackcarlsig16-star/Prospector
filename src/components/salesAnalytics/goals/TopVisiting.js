import { useState, useCallback } from 'react';
import { KIT2 } from '../../../ui/tokens';
import { SectionHead, K2Button } from '../../../ui/kit2';
import { toast } from '../../../ui/overlay/Toast';
import useMediaQuery from '../../../utils/useMediaQuery';
import { pageViews, identifiedWord, mdWord } from '../../../utils/visitorMetrics';
import { companyWindowUrl } from '../salesNav';
import { OPEN_PIPELINE_RECORD } from './goalsApi';
import { ErrorNote } from './goalsUi';
import TierChip from './topTargets/TierChip';
import TrackPill from './TrackPill';
import VisitorMetricsNote from './VisitorMetricsNote';
import AddFlows from './AddFlows';
import PeopleCompanyPanel from '../PeopleCompanyPanel';

// home-top-visiting-v1 (H27-H37) + dashboard-rev-v1 D3 - Home › Overview's "Visiting companies this week · n": a
// table with no card (K16), every visiting company of the running week whatever the Period switch says - the first 15
// rows, then "Show all n" (one click; no paging, no scroll box). data = the Monday read's top_visiting
// (api/sales/topVisiting.js); this file only formats. A row with a record opens its company window over this list
// (FIX scout-bar-v1: the list is scanned, so the window opens in place; "Open full ▸" inside goes to Pipeline ›
// Companies); a company with no record is not a link and offers Add target with its name filled in. Amber is spent
// once: "untouched".
const MONO = "'Geist Mono', ui-monospace, monospace";
const COLS = 'minmax(0,1.5fr) 110px 200px 130px 200px 100px 20px';
const CSS = `
.tv-row{display:grid;grid-template-columns:${COLS};gap:0 14px;align-items:center;min-height:46px;padding:6px 0;box-sizing:border-box;border-top:1px solid ${KIT2.hairline};font:400 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.text};text-decoration:none}
.tv-row > *{min-width:0}
.tv-head{font:500 10.5px ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${KIT2.muted};min-height:30px;padding:0;border-top:0;border-bottom:1px solid ${KIT2.line}}
.tv-head + .tv-list > :first-child > .tv-row,.tv-head + .tv-list > :first-child > .tv-card{border-top:0}
a.tv-row:hover,a.tv-card:hover{background:${KIT2.track}}
a.tv-row:focus-visible,a.tv-card:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:-2px}
.tv-card{display:block;padding:10px 0;border-top:1px solid ${KIT2.hairline};font:400 13.5px 'Geist',ui-sans-serif,system-ui,sans-serif;color:${KIT2.text};text-decoration:none}
.tv-mono{font:400 12px ${MONO};color:${KIT2.muted};font-variant-numeric:tabular-nums}
.tv-clip{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-list{list-style:none;margin:0;padding:0}
.tv-foot{margin:0;padding:10px 0 0;border-top:1px solid ${KIT2.hairline};line-height:1.5}
.tv-add{all:unset;cursor:pointer;color:${KIT2.link};font-weight:500;white-space:nowrap;min-height:24px;display:inline-flex;align-items:center}
.tv-add:focus-visible{outline:2px solid ${KIT2.accent};outline-offset:2px}
@media (max-width:899px){.tv-add{min-height:40px}}
`;
if (typeof document !== 'undefined' && !document.getElementById('top-visiting-css')) {
  const el = document.createElement('style');
  el.id = 'top-visiting-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
export const touchesWord = n => `${Number(n).toLocaleString('en-US')} ${Number(n) === 1 ? 'touch' : 'touches'}`;
export const activeOf = r => `active ${r.active_weeks} of ${r.weeks_total} weeks`;
export const VISITING_SHOWN = 15;
export const footLine = (d, shown) => `${shown < d.rows.length ? `${shown} of ${Number(d.n).toLocaleString('en-US')} shown. ` : ''}Tier A, B, C, then not qualified; within a tier by page views.`;
const openRecord = record => window.dispatchEvent(new CustomEvent(OPEN_PIPELINE_RECORD, { detail: { key: `${record.type}-${record.id}` } }));
const plainClick = e => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button);

function Owner({ row, lookup, canEdit, onAdd }) {
  if (!row.record) {
    return (
      <span data-tv-owner="none" style={{ whiteSpace: 'nowrap' }}>
        <span style={{ color: KIT2.muted }}>Not in Prospector</span>
        {canEdit && <> <span aria-hidden="true" style={{ color: KIT2.muted }}>·</span> <button type="button" className="tv-add" aria-label={`Add ${row.name} as a target`} onClick={() => onAdd(row)}>Add ▸</button></>}
      </span>
    );
  }
  const who = lookup(row.owner_user_id);
  return (
    <span data-tv-owner={row.owner_user_id || 'unassigned'} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', color: row.owner_user_id ? undefined : KIT2.muted }}>
      <i aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: who.color, display: 'inline-block', flex: 'none' }} />
      <span className="k2-sr">owner </span>{who.first}
    </span>
  );
}
function Touches({ row }) {
  if (row.touches > 0) return <span className="tv-mono" data-tv-touches={row.touches}>{touchesWord(row.touches)}</span>;
  if (!row.record) return <span className="tv-mono" data-tv-touches="0"><span aria-hidden="true">—</span><span className="k2-sr">no touches</span></span>;
  return <span className="tv-mono" data-tv-touches="0" style={{ color: KIT2.gap }}>untouched</span>;
}

function Row({ row, stacked, lookup, canEdit, onAdd, onOpen }) {
  const [views, ...unit] = pageViews(row.page_views).split(' ');
  const qual = row.tier ? { tier: row.tier, why: row.why } : null;
  const inner = stacked ? (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><b style={{ flex: 1, minWidth: 0, fontWeight: 600, overflowWrap: 'anywhere' }}>{row.name}</b><TierChip qual={qual} /><TrackPill flag={row.flag} /></div>
      <div className="tv-mono" style={{ marginTop: 4, lineHeight: 1.5 }}>{pageViews(row.page_views)} · {activeOf(row)} · {identifiedWord(row.identified)}</div>
      <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}><Owner row={row} lookup={lookup} canEdit={canEdit} onAdd={onAdd} /><span className="tv-mono" aria-hidden="true">·</span><Touches row={row} /></div>
    </>
  ) : (
    <>
      <span><b style={{ fontWeight: 600 }}>{row.name}</b>{row.why && <span className="tv-mono tv-clip" style={{ display: 'block' }}>{row.why}</span>}</span>
      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><TierChip qual={qual} /><TrackPill flag={row.flag} /></span>
      <span><b style={{ fontVariantNumeric: 'tabular-nums' }}>{views}</b> <span style={{ color: KIT2.muted }}>{unit.join(' ')}</span><span className="tv-mono" style={{ display: 'block', whiteSpace: 'nowrap' }}>{activeOf(row)}</span></span>
      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{row.identified > 0 ? <><span className="k2-sr">identified people </span>{Number(row.identified).toLocaleString('en-US')}</> : <span style={{ color: KIT2.muted }}>none identified</span>}</span>
      <span><Owner row={row} lookup={lookup} canEdit={canEdit} onAdd={onAdd} /></span>
      <Touches row={row} />
      <span aria-hidden="true" style={{ color: KIT2.muted }}>{row.record ? '▸' : ''}</span>
    </>
  );
  const cls = stacked ? 'tv-card' : 'tv-row';
  return (
    <li data-tv-row={row.company_key} data-tv-tier={row.tier} data-tv-record={row.record ? `${row.record.type}-${row.record.id}` : 'none'}>
      {row.record
        ? <a className={cls} href={companyWindowUrl(row.record)} onClick={e => { if (plainClick(e)) { e.preventDefault(); onOpen(row); } }}>{inner}</a>
        : <div className={cls}>{inner}</div>}
    </li>
  );
}

export default function TopVisiting({ businessId, data, error, lookup, canEdit, members = [], meId = null, onOpenMap }) {
  const stacked = useMediaQuery('(max-width: 1099px)');
  const [adding, setAdding] = useState(null);
  const [all, setAll] = useState(false);
  const [win, setWin] = useState(null); // { company, link } - the row whose window is open
  const openWin = useCallback(row => setWin({ company: row.name, link: row.record }), []);
  const closeWin = useCallback(() => setWin(null), []);
  const winToast = useCallback(t => toast(t.text), []);
  const ready = data && !data.error;
  const rows = ready ? (all ? data.rows : data.rows.slice(0, VISITING_SHOWN)) : [];
  const n = ready ? Number(data.n).toLocaleString('en-US') : null;
  const scope = ready
    ? <>ignores Period{data.n > 0 && <> · <button type="button" className="ui-link" data-tv-map onClick={onOpenMap}>All {Number(data.n).toLocaleString('en-US')} on the Map ▸</button></>}</>
    : data || error ? null : 'Loading…';
  return (
    <section data-top-visiting={ready ? data.week_start : 'loading'} data-tv-n={ready ? data.n : undefined} aria-label="Visiting companies this week" style={{ minWidth: 0 }}>
      <SectionHead title={ready ? `Visiting companies this week · ${n}` : 'Visiting companies this week'} scope={scope} />
      {data?.error && <ErrorNote message={data.error} />}
      {ready && data.rows.length > 0 && (
        <>
          {!stacked && (
            <div className="tv-row tv-head" aria-hidden="true">
              <span>Visiting company · why</span><span>Tier</span><span>This week</span><span>Identified people</span><span>In Prospector · owner</span><span>Touches</span><span />
            </div>
          )}
          <ul className="tv-list" aria-label="This week's visiting companies">
            {rows.map(r => <Row key={r.company_key} row={r} stacked={stacked} lookup={lookup} canEdit={canEdit} onAdd={setAdding} onOpen={openWin} />)}
          </ul>
          {!all && data.rows.length > VISITING_SHOWN && (
            <div style={{ padding: '10px 0', borderTop: `1px solid ${KIT2.hairline}` }}><K2Button data-tv-all onClick={() => setAll(true)}>Show all {n}</K2Button></div>
          )}
          <p className="tv-mono tv-foot" data-tv-foot>{footLine(data, rows.length)}</p>
          <VisitorMetricsNote businessId={businessId} style={{ marginTop: 6 }} />
        </>
      )}
      {ready && !data.rows.length && (
        <p className="tv-row" data-tv-empty style={{ gridTemplateColumns: '1fr', margin: 0, borderTop: 0, color: KIT2.muted }}>
          No visiting company yet this week. The list fills as page views arrive; {data.last_pull ? `last pull ${mdWord(data.last_pull)}` : 'no pull yet'}.
        </p>
      )}
      {canEdit && (
        <AddFlows businessId={businessId} adding={adding ? 'target' : null} prefill={adding ? { name: adding.name } : null} onClose={() => setAdding(null)}
          onAdded={(record, { text = null } = {}) => { setAdding(null); if (text) toast(text); if (record?.id) openRecord(record); }} />
      )}
      {win && <PeopleCompanyPanel businessId={businessId} person={win} canEdit={canEdit} members={members} meId={meId} onToast={winToast} onClose={closeWin} onOpenFull={() => { setWin(null); openRecord(win.link); }} />}
    </section>
  );
}
