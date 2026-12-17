import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SA } from '../theme';
import { PRIORITY_COLORS } from '../palette';
import { BAND_WORD } from '../../../constants/fitLevels';
import useMediaQuery from '../../../utils/useMediaQuery';
import VisitPullBar from '../tasks/VisitPullBar';
import { linkBtn } from '../tasks/TaskRow';
import { goalsApi } from './goalsApi';
import { filedText } from '../../../utils/filedText';
import VisitorTrendChart, { summaryLine } from './VisitorTrendChart';
import EmailFunnel from './EmailFunnel';
import { cardStyle, labelStyle, h2Style, h3Style, subStyle, numStyle, inputStyle, Chip, Btn, ErrorNote } from './goalsUi';
import VisitorMetricsNote from './VisitorMetricsNote';
import VisitorTracks from './VisitorTracks';
import { IDENTIFIED_HEAD, PAGE_VIEWS_7D_HEAD, PAGE_VIEWS_APOLLO_HEAD, pageViews } from '../../../utils/visitorMetrics';

// signals-v1 Stage 5 (D12) - the daily visitor report from Prospector's own
// pulls (last 7 LA days), "Export for Brad" (.xlsx, P1-P3, Upside first) and
// the skip list. sales-ia-v2: opened from Pipeline > Companies > Website
// visitors; a visitor's priority is read-only on that table (Deprioritize is in
// the company window), so this report has no row buttons. Members and Viewers both
// read and export; only Members edit the skip list.
// Company data only - no emails, phones or people's names reach this view.
const PRIORITY_COLOR = PRIORITY_COLORS; // FIX priority-colors-v1: the same four hues as every other priority display
const md = d => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—');
const matchText = m => (m ? `${m.label}${m.upside ? ` · ${m.owner_team === 'both' ? 'joint' : 'Upside-owned'}` : ''}${m.record_id ? ` · ${m.record_id}` : ''}` : '—');
const cell = { padding: '10px 12px', borderTop: `1px solid ${SA.track}`, verticalAlign: 'top', fontSize: 13, color: SA.text };
// visitor-to-record-v1 V5: one row per company; the people a visit identified sit on the row (expand for names + titles,
// HR / benefits titles flagged), Created / Upside chips, "filed by Prospector" for a person-only company.
const COLUMNS = ['Priority', 'Company', IDENTIFIED_HEAD, 'Match', PAGE_VIEWS_7D_HEAD, PAGE_VIEWS_APOLLO_HEAD, 'First / last visit', 'Top pages', 'In sequence', 'Next action'];
const FILTERS = { prio: 'all', people: false, created: false, unmatched: false };
export const applyFilters = (rows, f) => rows.filter(r => (f.prio === 'all' || r.priority === f.prio) && (!f.people || r.people?.length) && (!f.created || r.created) && (!f.unmatched || (!r.match && !r.created)));

function PeopleCell({ r, narrow }) {
  const people = r.people || [];
  if (!people.length) return <span style={{ color: SA.soft }}>—</span>;
  return (
    <details data-people-cell style={{ fontSize: 13 }}>
      <summary style={{ cursor: 'pointer', color: SA.text, ...numStyle }}>{people.length} {people.length === 1 ? 'person' : 'people'}{people.some(p => p.buyer) ? ` · ${people.filter(p => p.buyer).length} HR / benefits` : ''}</summary>
      <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {people.map((p, i) => (
          <li key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, color: SA.text }}>{p.name}</span>
            {p.title && <span style={{ color: SA.muted }}>{p.title}</span>}
            {p.buyer && <Chip color={SA.good} style={{ height: 20, fontSize: 11 }}>HR / benefits</Chip>}
            {p.partial && <Chip style={{ height: 20, fontSize: 11 }} title="Apollo hides the last name until a reveal">reveal to see full name</Chip>}
            {p.identified && !narrow && <span style={{ color: SA.soft, fontSize: 11 }}>identified visitor</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
const RowChips = ({ r }) => (
  <>
    {r.created && <Chip color={SA.good} title="Created by Prospector from this visit">Created</Chip>}
    {r.filed_by_prospector && <Chip title="Apollo listed the people, not the company; Prospector filed them under this record">filed by Prospector</Chip>}
  </>
);

const PriorityChip = ({ p }) => (p ? <Chip color={PRIORITY_COLOR[p]} title={BAND_WORD[p]} style={{ height: 22, fontWeight: 600 }}>{p}</Chip> : <Chip title="No company-level visit in this window" style={{ height: 22 }}>—</Chip>);

function Stat({ label, value, color }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 96 }}>
      <span style={labelStyle}>{label}</span>
      <span style={{ ...numStyle, fontSize: 28, fontWeight: 600, color: color || SA.text }}>{value}</span>
    </div>
  );
}

const setNote = r => (r.override ? `Set by hand${r.skipped ? ' · on the skip list' : ''}` : r.skipped ? 'On the skip list' : null);
const RowNote = ({ r }) => (setNote(r) ? <span style={{ ...subStyle, fontSize: 12 }}>{setNote(r)}</span> : null);

function SkipList({ businessId, canEdit, onChanged }) {
  const [rows, setRows] = useState(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => goalsApi.visitSkip(businessId).then(d => setRows(d.skip)).catch(e => setNote(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);
  const act = async fn => {
    setNote('');
    try { await fn(); await load(); onChanged(); } catch (e) { setNote(e.message); }
  };
  return (
    <section aria-label="Skip list" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h3 style={h3Style}>Skip list</h3>
      <span style={{ ...subStyle, fontSize: 13 }}>Companies here count as noise (P4): HomeLover's own vendors and anything marked Not a fit. Shows in this report at once; the next pull scores them P4 too.</span>
      {canEdit && (
        <form style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} onSubmit={e => { e.preventDefault(); if (name.trim()) act(async () => { await goalsApi.addVisitSkip(businessId, { name: name.trim(), reason: 'Added by hand' }); setName(''); }); }}>
          <input aria-label="Company to skip" placeholder="Company name" value={name} maxLength={160} onChange={e => setName(e.target.value)} style={{ ...inputStyle, flex: '1 1 200px', minWidth: 0 }} />
          <Btn type="submit" disabled={!name.trim()}>Add</Btn>
        </form>
      )}
      {note && <ErrorNote message={note} />}
      {rows && !rows.length && <span style={subStyle}>Nothing on the skip list yet.</span>}
      {rows && rows.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map(s => (
            <li key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
              <span style={{ color: SA.text, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{s.company_key}</span>
              <span style={{ color: SA.muted }}>{s.reason || ''}</span>
              {canEdit && <button type="button" style={{ ...linkBtn, fontSize: 12 }} aria-label={`Remove ${s.company_key} from the skip list`} onClick={() => act(() => goalsApi.removeVisitSkip(businessId, s.id))}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// FIX visitor-email-period-v1 P4 / P5 - "Export visitors" for fundraising validation (owner / admin): Window × CSV · PDF.
// CSV = the route's file; PDF = the same rows rendered into the page's print area (SalesAnalyticsTab PRINT_STYLES) and
// window.print - no new dependency. Company data only: no people's names, no addresses; headcount "unknown" never blank.
const EXPORT_WINDOWS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'Since the first pull']];
const EXPORT_COLUMNS = ['Company', 'Industry code (NAICS/SIC)', 'Headcount', 'First seen', 'Last seen', 'Days visited', 'Page views (Apollo, rolling 7 d at last seen)', 'Pages (top 3, last pull)', IDENTIFIED_HEAD, 'Band', 'In Prospector'];
const exportCells = r => [r.company, r.industry, r.headcount, r.first_seen || '—', r.last_seen || '—', r.days_visited, r.visits_7d, r.pages.join(', ') || '—', r.people, r.band, r.in_prospector];
function ExportVisitors({ businessId, onNotice, trendLine }) {
  const [win, setWin] = useState('30');
  const [busy, setBusy] = useState('');
  const [print, setPrint] = useState(null);
  useEffect(() => {
    if (!print) return undefined;
    const t = setTimeout(() => window.print(), 80);
    return () => clearTimeout(t);
  }, [print]);
  const csv = async () => {
    setBusy('csv'); onNotice('');
    try {
      const res = await fetch(goalsApi.visitorsExportUrl(businessId, { window: win }));
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Export failed (${res.status})`);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'website-visitors.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { onNotice(e.message); } finally { setBusy(''); }
  };
  const pdf = async () => {
    setBusy('pdf'); onNotice('');
    try { setPrint(await goalsApi.visitorsExport(businessId, win)); } catch (e) { onNotice(e.message); } finally { setBusy(''); }
  };
  const th = { textAlign: 'left', padding: '4px 6px', borderBottom: '1px solid #999', fontWeight: 600, verticalAlign: 'bottom' };
  const td = { padding: '4px 6px', borderBottom: '1px solid #ddd', verticalAlign: 'top' };
  return (
    <>
      <section aria-label="Export visitors" className="no-print" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h3 style={h3Style}>Export visitors</h3>
        <span style={{ ...subStyle, fontSize: 13 }}>For fundraising validation: one row per company Apollo saw on the site, company data only - no people, no addresses. Headcount reads "unknown" until research or a typed number fills it. PDF prints this page's table; pick "Save as PDF" in the print dialog.</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select aria-label="Window" value={win} onChange={e => setWin(e.target.value)} style={{ ...inputStyle, height: 32, width: 'auto', fontSize: 13 }}>
            {EXPORT_WINDOWS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <Btn primary disabled={!!busy} onClick={csv}>{busy === 'csv' ? 'Exporting…' : 'CSV'}</Btn>
          <Btn disabled={!!busy} onClick={pdf}>{busy === 'pdf' ? 'Preparing…' : 'PDF'}</Btn>
          {print && <span role="status" style={{ ...subStyle, fontSize: 12 }}>{print.companies} {print.companies === 1 ? 'company' : 'companies'} · {print.summary} · the print dialog opens; Print again reopens it</span>}
          {print && <button type="button" style={linkBtn} onClick={() => window.print()}>Print again</button>}
        </div>
      </section>
      {print && createPortal(
        // Portaled to <body>: the Web visitors side panel sits inside a no-print block, which would hide the print area with it.
        <div id="sales-analytics-print-area" className="print-only" style={{ background: '#fff', color: '#111', fontFamily: 'system-ui, sans-serif', fontSize: 11 }}>
          <div style={{ fontWeight: 600, fontSize: 13, margin: '0 0 4px' }}>{print.title}</div>
          {trendLine && <div data-print-trend style={{ margin: '0 0 4px', color: '#111' }}>{trendLine}</div>}
          <div style={{ margin: '0 0 8px', color: '#444' }}>{print.summary} · company data only, no people · visits are Apollo's rolling 7-day count at the last pull</div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{EXPORT_COLUMNS.map(h => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>{print.rows.map((r, i) => <tr key={i} className="print-avoid-break">{exportCells(r).map((v, j) => <td key={j} style={td}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>,
        document.body,
      )}
    </>
  );
}

export default function VisitorReport({ businessId, canEdit, isAdmin = false, onPickWindow = null }) {
  const narrow = useMediaQuery('(max-width: 899px)');
  const [report, setReport] = useState(null);
  const [trend, setTrend] = useState(null); // visitor-trend-v1 T6: the PDF's 30-day summary line reads the same trend the chart drew
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showNoise, setShowNoise] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [filters, setFilters] = useState(FILTERS);
  const [uploading, setUploading] = useState(false);
  const toggle = k => setFilters(f => ({ ...f, [k]: !f[k] }));
  const uploadCsv = async file => {
    if (!file) return;
    setUploading(true); setNotice('');
    try {
      const r = await goalsApi.uploadVisitedPeople(businessId, await file.text());
      const c = r.counts, already = c.already_in;
      setNotice(`From the export: ${filedText(c)} · ${c.created} compan${c.created === 1 ? 'y' : 'ies'} created, ${c.matched} matched${already ? `, ${already} already on file` : ''}${r.skipped ? `, ${r.skipped} row${r.skipped === 1 ? '' : 's'} skipped` : ''}`);
      await load();
    } catch (e) { setNotice(e.message); } finally { setUploading(false); }
  };
  const load = useCallback(() => goalsApi.visitReport(businessId).then(d => { setReport(d); setError(''); }).catch(e => setError(e.message)), [businessId]);
  useEffect(() => { load(); }, [load]);

  const exportSheet = async () => {
    setExporting(true); setNotice('');
    try {
      const res = await fetch(goalsApi.visitExportUrl(businessId));
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Export failed (${res.status})`);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'website-visitors.xlsx';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { setNotice(e.message); } finally { setExporting(false); }
  };

  if (error) return <ErrorNote message={error} />;
  if (!report) return <span style={subStyle}>Loading website visitors…</span>;
  const c = report.counts;
  const hot = report.rows.filter(r => r.priority === 'P1');
  const rows = applyFilters(report.rows.filter(r => showNoise || r.priority !== 'P4'), filters);

  return (
    <div data-visitor-report style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <section aria-label="Website visitors summary" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <h2 style={h2Style}>Website visitors</h2>
            <span style={{ ...subStyle, fontSize: 13 }}>Companies Apollo saw on homelover.ai / homelover.com, {md(report.since)} – {md(report.today)}. Prospector drafts; Jack sends.</span>
            <VisitPullBar businessId={businessId} canEdit={canEdit} onPulled={load} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} className="no-print">
            {canEdit && (
              <label className="ui-btn ui-btn--secondary" style={{ cursor: uploading ? 'wait' : 'pointer' }} title="Apollo › Website visitors › People › Export (CSV). Each person is filed under their company; email and phone columns are never read.">
                {uploading ? 'Filing…' : 'Upload Visited People CSV'}
                <input type="file" accept=".csv,text/csv" aria-label="Upload Visited People CSV" disabled={uploading} style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; uploadCsv(f); }} />
              </label>
            )}
            <Btn onClick={() => setSkipOpen(o => !o)} aria-expanded={skipOpen}>Skip list</Btn>
            {isAdmin && <Btn onClick={() => setExportOpen(o => !o)} aria-expanded={exportOpen}>Export visitors</Btn>}
            <Btn primary disabled={exporting || !report.rows.length} onClick={exportSheet}>{exporting ? 'Exporting…' : 'Export for Brad (.xlsx)'}</Btn>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <Stat label="Companies (7 d)" value={c.companies} />
          {['P1', 'P2', 'P3', 'P4'].map(p => <Stat key={p} label={`${p} · ${BAND_WORD[p]}`} value={c[p]} color={PRIORITY_COLOR[p]} />)}
          <Stat label="On Brad's list" value={c.on_brads_list} />
          <Stat label={IDENTIFIED_HEAD} value={c.people_identified ?? 0} />
          <Stat label="Created" value={c.created ?? 0} />
        </div>
        <VisitorMetricsNote businessId={businessId} />
        <div role="group" aria-label="Filters" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} className="no-print">
          <select aria-label="Priority filter" value={filters.prio} onChange={e => setFilters(f => ({ ...f, prio: e.target.value }))} style={{ ...inputStyle, height: 32, width: 'auto', fontSize: 13 }}>
            <option value="all">All priorities</option>{['P1', 'P2', 'P3'].map(p => <option key={p} value={p}>{p} · {BAND_WORD[p]}</option>)}
          </select>
          {[['people', 'Has people'], ['created', 'Created'], ['unmatched', 'Unmatched']].map(([k, label]) => (
            <Btn key={k} aria-pressed={filters[k]} onClick={() => toggle(k)} style={filters[k] ? { borderColor: SA.accent, color: SA.text } : undefined}>{label}</Btn>
          ))}
          {(filters.prio !== 'all' || filters.people || filters.created || filters.unmatched) && <button type="button" style={linkBtn} onClick={() => setFilters(FILTERS)}>Clear</button>}
        </div>
        <span style={{ ...subStyle, fontSize: 12 }}>Export: P1–P3, Upside-owned and joint records first. "Unique visitors (Apollo)" is Apollo's own count; its time window isn't stated.</span>
        {notice && <span role="status" style={{ fontSize: 13, color: SA.soft }}>{notice}</span>}
      </section>

      <EmailFunnel businessId={businessId} />
      <VisitorTrendChart businessId={businessId} onPickWindow={onPickWindow} onLoaded={setTrend} />

      {skipOpen && <SkipList businessId={businessId} canEdit={canEdit} onChanged={load} />}
      {exportOpen && isAdmin && <ExportVisitors businessId={businessId} onNotice={setNotice} trendLine={trend ? summaryLine(trend) : null} />}

      <VisitorTracks businessId={businessId} canEdit={canEdit} narrow={narrow} />

      <section aria-label="Hot" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h3 style={h3Style}>Hot ({hot.length})</h3>
        {!hot.length && <span style={subStyle}>No P1 visitors in the last 7 days.</span>}
        {hot.map(r => (
          <div key={r.company_key} style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap', padding: '8px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
            <span style={{ fontWeight: 600, color: SA.text }}>{r.company_name}</span>
            <span style={{ color: SA.muted }}>{r.type} · {r.size}{r.match ? ` · ${matchText(r.match)}` : ''}</span>
            <span style={{ color: SA.soft, flex: '1 1 240px' }}>{r.priority_rule}</span>
            <span style={{ color: SA.text }}>{r.next_action}</span>
          </div>
        ))}
      </section>

      <section aria-label="Visitors, last 7 days" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 12, padding: narrow ? 16 : 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <h3 style={h3Style}>Last 7 days</h3>
          {c.P4 > 0 && <button type="button" style={linkBtn} onClick={() => setShowNoise(s => !s)}>{showNoise ? 'Hide P4 noise' : `Show P4 noise (${c.P4})`}</button>}
        </div>
        {!rows.length && <span style={subStyle}>{report.rows.length ? 'No companies match these filters.' : 'No website visitors pulled in the last 7 days.'}</span>}
        {rows.length > 0 && (narrow ? (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {rows.map(r => (
              <li key={r.company_key} data-visit-row={r.priority} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '12px 0', borderTop: `1px solid ${SA.track}`, fontSize: 13 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <PriorityChip p={r.priority} />
                  <span style={{ fontWeight: 600, color: SA.text, overflowWrap: 'anywhere' }}>{r.company_name}</span>
                  <RowChips r={r} />
                </div>
                <span style={{ color: SA.muted }}>{r.type} · {r.size} · {matchText(r.match)}</span>
                <PeopleCell r={r} narrow />
                <span style={{ color: SA.soft, ...numStyle }}>{pageViews(r.visits_7d)} (7 d) · {pageViews(r.page_views_total)} (Apollo) · {md(r.first_visit)} – {md(r.last_visit)}</span>
                {r.top_pages.length > 0 && <span style={{ color: SA.muted, overflowWrap: 'anywhere' }}>{r.top_pages.join(', ')}</span>}
                {r.sources.length > 0 && <span style={{ color: SA.muted }}>In sequence: {r.sources.join('; ')}</span>}
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ color: SA.text }}>{r.next_action}</span>
                  <RowNote r={r} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>{COLUMNS.map(h => <th key={h} scope="col" style={{ ...labelStyle, textAlign: 'left', padding: '8px 12px', whiteSpace: h.length > 14 ? 'normal' : 'nowrap' }}>{h}</th>)}<th scope="col"><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>Notes</span></th></tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.company_key} data-visit-row={r.priority}>
                    <td style={cell}><PriorityChip p={r.priority} /></td>
                    <td style={cell}><div style={{ fontWeight: 600, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>{r.company_name}<RowChips r={r} /></div><div style={{ color: SA.muted, fontSize: 12 }}>{r.type} · {r.size}{r.domain ? ` · ${r.domain}` : ''}</div></td>
                    <td style={cell}><PeopleCell r={r} /></td>
                    <td style={cell}>{matchText(r.match)}</td>
                    <td style={{ ...cell, ...numStyle }}>{r.visits_7d}</td>
                    <td style={{ ...cell, ...numStyle }}>{r.page_views_total}</td>
                    <td style={{ ...cell, whiteSpace: 'nowrap' }}>{md(r.first_visit)} – {md(r.last_visit)}</td>
                    <td style={{ ...cell, color: SA.soft, maxWidth: 220, overflowWrap: 'anywhere' }}>{r.top_pages.join(', ') || '—'}</td>
                    <td style={{ ...cell, color: SA.soft, maxWidth: 200 }}>{r.sources.join('; ') || '—'}</td>
                    <td style={cell}><div>{r.next_action}</div>{r.priority !== 'P4' && <div style={{ color: SA.muted, fontSize: 12 }}>{r.priority_rule}</div>}</td>
                    <td style={{ ...cell, whiteSpace: 'nowrap' }}><RowNote r={r} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  );
}
