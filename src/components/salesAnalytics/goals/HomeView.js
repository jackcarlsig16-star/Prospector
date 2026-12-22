import { useState, useEffect, useCallback } from 'react';
import { SA } from '../theme';
import { ROLE } from '../../../ui/tokens';
import { FadedLine } from '../../../ui/kit2';
import { goalsApi } from './goalsApi';
import { fetchInsights } from '../salesApi';
import { RULE_IDS, actionFor } from '../InsightsPanel';
import { HOME_TILES, PulseGrid, md, agoOf } from './PulseTiles';
import PlanPulse from './plan/PlanPulse';
import TargetsStrip from './TargetsStrip';
import MondayPanel from './MondayPanel';
import { EMAIL_SITE_TILE, emailSiteMetric } from './funnelModel';
import { cardStyle, labelStyle, numStyle, ErrorNote, Chip, fmt } from './goalsUi';
import ExplorerView from './ExplorerView';
import HomeCards from './HomeCards';
import TopVisiting from './TopVisiting';
import MemoryLine from './MemoryLine';

// dashboard-v3 Stage 2 - Dashboard › Home (specs/design/dashboard-v3/Dash.dc.html; the app's sidebar leaves the tiles
// ~150 px, so the sparkline gets its own line under the delta instead of sitting beside it): the title line, PULSE (seven tiles
// over GET goals/pulse - every digit is the route's, the delta and its direction too; this file only formats), INSIGHTS
// (the top three of GET /insights by severity, one action each) and the Explorer (ExplorerView over GET goals/explorer,
// Stage 3: Sent · Human opens % · Visiting companies · Replies %, 8 weeks + this week, Who › Team) and the three small cards
// (HomeCards over GET goals/dashboard, Stage 5). Period and Who live in the frame row (GoalsTab); the Explorer's Save
// view is the only write here (Members).
// dashboard-rev-v1 D4 / D7: the order is 2027 targets · This week vs target · Visiting companies · Insights ·
// Diagnostics · Explorer · the three lists; the pulse tiles sit under "Diagnostics", collapsed until a member opens it.
export const PERIODS = [['this_week', 'This week'], ['last_week', 'Last week'], ['4_weeks', '4 weeks'], ['month', 'Month'], ['90_days', '90 days']];
export const DEFAULT_PERIOD = 'this_week';
export { HOME_TILES as TILES };
const SEVERITY = { bad: { color: SA.bad, word: 'Problem' }, warn: { color: SA.warn, word: 'Watch' }, info: { color: SA.good, word: 'Good news' } };
// category-scorecard-v1 D13: the one line under the dials. A channel's colour is the worst of its cells with a target.
export const goalsLine = s => (s.with_target ? `Goals: ${s.green} of ${s.with_target} channels green` : 'Goals: no channel has a target yet');
export const topInsights = (insights, n = 3) => (insights || []).slice(0, n);

function Insights({ data, error, syncedAgo, onOpenEmail }) {
  const all = data?.insights || [];
  const top = topInsights(all);
  const compact = typeof window !== 'undefined' && window.innerWidth < 900;
  return (
    <section aria-labelledby="h-insights" data-insights={top.length} style={{ ...cardStyle, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <h2 id="h-insights" style={{ margin: 0, fontSize: 15, fontWeight: 600, color: SA.text }}>
          Insights <span style={{ ...labelStyle, marginLeft: 8, color: ROLE.generateAccent }}>✦ generated · {RULE_IDS.length} rules{syncedAgo ? ` · updated ${syncedAgo}` : ''}</span>
        </h2>
        {all.length > 0 && <button type="button" className="ui-link" onClick={onOpenEmail}>All {all.length} in Email →</button>}
      </div>
      {error && <ErrorNote message={error} />}
      {!error && data && !top.length && (
        <div data-insights-empty style={{ padding: '12px 14px', borderRadius: 10, background: SA.inset, border: `1px solid ${SA.border}` }}>
          <b style={{ fontSize: 13, fontWeight: 600, color: SA.text, display: 'block' }}>Nothing to flag</b>
          <span style={{ fontSize: 12.5, color: SA.soft }}>{RULE_IDS.length} rules ran on the synced data{data.not_enough_data?.length ? ` · ${data.not_enough_data.length} waiting for more data` : ''}</span>
        </div>
      )}
      {top.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : `repeat(${top.length}, minmax(0, 1fr))`, gap: 10 }}>
          {top.map(i => {
            const sev = SEVERITY[i.severity] || SEVERITY.info;
            const seq = (i.affected || []).find(a => a.type === 'sequence' && !a.label.startsWith('Best:'));
            return (
              <div key={`${i.id}:${i.scope_key}`} data-insight={i.id} data-severity={i.severity} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 12, alignItems: 'start', padding: '12px 14px', borderRadius: 10, background: SA.inset, border: `1px solid ${SA.border}`, minWidth: 0 }}>
                <span role="img" aria-label={sev.word} title={sev.word} style={{ width: 8, height: 8, borderRadius: 2, marginTop: 6, background: sev.color, display: 'block' }} />
                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <b style={{ fontSize: 13, fontWeight: 600, color: SA.text, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{i.title}{seq && <Chip style={{ height: 20, fontSize: 11 }}>{seq.label}</Chip>}</b>
                  <span style={{ fontSize: 12.5, color: SA.soft, lineHeight: 1.45 }}>{i.evidence}</span>
                  <span style={{ fontSize: 12, color: SA.muted, marginTop: 2 }}>Cause: {i.cause} · Rule {i.id}</span>
                </div>
                {actionFor(i, { onEmail: onOpenEmail })}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// localStorage prospector_home_diagnostics_<member id> = '1' while that member keeps Diagnostics open; absent = collapsed.
const diagnosticsKey = meId => `prospector_home_diagnostics_${meId || 'member'}`;
function Diagnostics({ meId, count, children }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(diagnosticsKey(meId)) === '1'; } catch { return false; } });
  const toggle = () => {
    try { if (open) localStorage.removeItem(diagnosticsKey(meId)); else localStorage.setItem(diagnosticsKey(meId), '1'); } catch { /* storage refused: the choice lasts the visit */ }
    setOpen(!open);
  };
  return (
    <section data-diagnostics={open ? 'open' : 'closed'} aria-label="Diagnostics" style={{ minWidth: 0 }}>
      <div className="k2-sec">
        <h2><button type="button" aria-expanded={open} aria-controls="home-diagnostics" onClick={toggle} style={{ background: 'none', border: 0, padding: 0, margin: 0, font: 'inherit', color: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}>Diagnostics · {count} reads <span aria-hidden="true">{open ? '▾' : '▸'}</span></button></h2>
      </div>
      <FadedLine />
      {open && <div id="home-diagnostics" style={{ marginTop: 14 }}>{children}</div>}
    </section>
  );
}

export default function HomeView({ businessId, period, owner, canEdit, lookup, members, meId, onOpenEmail, onOpenMap, onOpenActions, onOpenPlan, onOpenGoals, onOpenTargets }) {
  const [pulse, setPulse] = useState(null);
  const [error, setError] = useState('');
  const [emailSite, setEmailSite] = useState(null);
  const [insights, setInsights] = useState(null);
  const [insightsError, setInsightsError] = useState('');
  useEffect(() => {
    let live = true;
    setPulse(null); setError('');
    goalsApi.pulse(businessId, { period, owner }).then(d => { if (live) setPulse(d); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [businessId, period, owner]);
  // email-funnel-v1 F6: the one tile from the funnel route (a fixed 30 days, whatever the period switch says).
  useEffect(() => {
    let live = true;
    setEmailSite(null);
    goalsApi.funnel(businessId, { windows: '30d', days: 30 }).then(f => { if (live) setEmailSite(emailSiteMetric(f) || false); }).catch(() => { if (live) setEmailSite(false); });
    return () => { live = false; };
  }, [businessId]);
  // The 2027 targets (both rows of dials), the Monday panel and Visiting companies are one read.
  const [monday, setMonday] = useState(null);
  const [mondayError, setMondayError] = useState('');
  const loadMonday = useCallback(() => goalsApi.mondayReport(businessId).then(d => { setMonday(d); setMondayError(''); }).catch(e => setMondayError(e.message)), [businessId]);
  useEffect(() => { setMonday(null); setMondayError(''); loadMonday(); }, [loadMonday]);
  useEffect(() => {
    let live = true;
    fetchInsights(businessId).then(d => { if (live) setInsights(d); }).catch(e => { if (live) setInsightsError(e.message); });
    return () => { live = false; };
  }, [businessId]);

  const goalsNow = monday?.categories && !monday.categories.error ? monday.categories.now : null;
  const label = pulse?.label || PERIODS.find(([id]) => id === period)?.[1] || 'This week';
  const synced = agoOf(pulse?.synced_at);
  const meta = pulse ? [`${md(pulse.from)} – ${md(pulse.to)}`, synced ? `synced ${synced}` : 'not synced yet', pulse.apollo_calls != null ? `${fmt(pulse.apollo_calls)} Apollo calls` : null, `${fmt(pulse.credits.used)} of ${fmt(pulse.credits.cap)} credits`].filter(Boolean).join(' · ') : '';
  return (
    <div data-home={period} style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, letterSpacing: '-0.025em', color: SA.text }}>{label}</h1>
        <span data-home-meta style={{ color: SA.muted, ...numStyle }}>{meta || (error ? '' : 'Loading…')}</span>
      </div>
      {error && <ErrorNote message={error} />}
      <TargetsStrip monday={monday} error={mondayError} onType={onOpenTargets} />
      {goalsNow && <button type="button" className="ui-link" data-home-goals={`${goalsNow.green}/${goalsNow.with_target}`} onClick={onOpenGoals} style={{ alignSelf: 'flex-start' }}>{goalsLine(goalsNow)} ▸</button>}
      <MondayPanel monday={monday} error={mondayError} onOpenGoals={onOpenGoals} />
      <PlanPulse businessId={businessId} onOpenPlan={onOpenPlan} />
      <TopVisiting businessId={businessId} data={monday?.top_visiting} error={mondayError} lookup={lookup} canEdit={canEdit} members={members} meId={meId} onOpenMap={onOpenMap} />
      <Insights data={insights} error={insightsError} syncedAgo={synced} onOpenEmail={onOpenEmail} />
      <Diagnostics key={meId} meId={meId} count={HOME_TILES.length + (emailSite === false ? 0 : 1)}>
        {pulse && <PulseGrid tiles={emailSite ? [...HOME_TILES, EMAIL_SITE_TILE] : HOME_TILES} metrics={emailSite ? { ...pulse.metrics, email_site: emailSite } : pulse.metrics} period={period} />}
        <MemoryLine businessId={businessId} />
      </Diagnostics>
      <ExplorerView businessId={businessId} canEdit={canEdit} context="home" />
      <HomeCards businessId={businessId} owner={owner} lookup={lookup} onOpenMap={onOpenMap} onOpenActions={onOpenActions} />
    </div>
  );
}
