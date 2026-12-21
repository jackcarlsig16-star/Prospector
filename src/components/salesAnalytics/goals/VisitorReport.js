import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SA } from '../theme';
import useMediaQuery from '../../../utils/useMediaQuery';
import VisitPullBar from '../tasks/VisitPullBar';
import { linkBtn } from '../tasks/TaskRow';
import { goalsApi } from './goalsApi';
import { filedText } from '../../../utils/filedText';
import VisitorTrendChart, { summaryLine } from './VisitorTrendChart';
import EmailFunnel from './EmailFunnel';
import { cardStyle, h2Style, h3Style, subStyle, inputStyle, Btn, ErrorNote } from './goalsUi';
import VisitorMetricsNote from './VisitorMetricsNote';
import VisitorTracks from './VisitorTracks';
import { IDENTIFIED_HEAD } from '../../../utils/visitorMetrics';

// Pipeline › Web visitors: the page's header (the pull bar, the skip list, the owner's export), the companies by track,
// the email funnel and the 30-day chart. "Export for Brad" (.xlsx) and the Visited People CSV sit at the head of the
// tracks. Members and Viewers both read and export; only Members upload or edit the skip list.
// Company data only - no emails or phones reach this view.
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
      <span style={{ ...subStyle, fontSize: 13 }}>Companies here count as noise: HomeLover's own vendors and anything marked Not a fit. Shows in this report at once; the next pull counts them as noise too.</span>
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
  const [trend, setTrend] = useState(null); // visitor-trend-v1 T6: the PDF's 30-day summary line reads the same trend the chart drew
  const [notice, setNotice] = useState('');
  const [skipOpen, setSkipOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [tracksRead, setTracksRead] = useState(0);
  const rereadTracks = () => setTracksRead(n => n + 1);
  const uploadCsv = async file => {
    if (!file) return;
    setUploading(true); setNotice('');
    try {
      const r = await goalsApi.uploadVisitedPeople(businessId, await file.text());
      const c = r.counts, already = c.already_in;
      setNotice(`From the export: ${filedText(c)} · ${c.created} compan${c.created === 1 ? 'y' : 'ies'} created, ${c.matched} matched${already ? `, ${already} already on file` : ''}${r.skipped ? `, ${r.skipped} row${r.skipped === 1 ? '' : 's'} skipped` : ''}`);
      rereadTracks();
    } catch (e) { setNotice(e.message); } finally { setUploading(false); }
  };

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

  const trackActions = (
    <>
      {canEdit && (
        <label className="ui-btn ui-btn--secondary" style={{ cursor: uploading ? 'wait' : 'pointer' }} title="Apollo › Website visitors › People › Export (CSV). Each person is filed under their company; email and phone columns are never read.">
          {uploading ? 'Filing…' : 'Upload Visited People CSV'}
          <input type="file" accept=".csv,text/csv" aria-label="Upload Visited People CSV" disabled={uploading} style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; uploadCsv(f); }} />
        </label>
      )}
      <Btn primary disabled={exporting} onClick={exportSheet} title="P1–P3 of the last 7 days, Upside-owned and joint records first">{exporting ? 'Exporting…' : 'Export for Brad (.xlsx)'}</Btn>
    </>
  );

  return (
    <div data-visitor-report style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div data-visitor-head="head" style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <h2 style={h2Style}>Website visitors</h2>
            <span style={{ ...subStyle, fontSize: 13 }}>Companies Apollo saw on homelover.ai / homelover.com. Prospector drafts; Jack sends.</span>
            <VisitPullBar businessId={businessId} canEdit={canEdit} onPulled={rereadTracks} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} className="no-print">
            <Btn onClick={() => setSkipOpen(o => !o)} aria-expanded={skipOpen}>Skip list</Btn>
            {isAdmin && <Btn onClick={() => setExportOpen(o => !o)} aria-expanded={exportOpen}>Export visitors</Btn>}
          </div>
        </div>
        <VisitorMetricsNote businessId={businessId} />
        {notice && <span role="status" style={{ fontSize: 13, color: SA.soft }}>{notice}</span>}
      </div>

      <VisitorTracks key={tracksRead} businessId={businessId} canEdit={canEdit} narrow={narrow} actions={trackActions} />

      <EmailFunnel businessId={businessId} />
      <VisitorTrendChart businessId={businessId} onPickWindow={onPickWindow} onLoaded={setTrend} />

      {skipOpen && <SkipList businessId={businessId} canEdit={canEdit} onChanged={rereadTracks} />}
      {exportOpen && isAdmin && <ExportVisitors businessId={businessId} onNotice={setNotice} trendLine={trend ? summaryLine(trend) : null} />}
    </div>
  );
}
