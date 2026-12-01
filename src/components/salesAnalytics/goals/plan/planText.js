import { SA } from '../../theme';

// company-plan-v1 Stage 2 - the words and small sums the Plan tab prints. Every number here arrives from GET goals/plan
// already read on the server; nothing is computed for the plan in the browser but a bar's width.
export const num = v => (v == null ? '—' : Math.round(Number(v)).toLocaleString('en-US'));
// A rate measure's own value is a share (the Scorecard's deliverability); pace and status never print one.
export const value = (v, unit) => (v == null ? '—' : unit === 'rate' ? `${(100 * v).toFixed(1)}%` : unit === 'yes_no' ? '—' : num(v));
const day = d => new Date(`${d}T12:00:00Z`);
const fmt = (d, o) => day(d).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
export const md = d => fmt(d, { month: 'short', day: 'numeric' });
export const longDay = d => fmt(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
export const weekdayWord = d => fmt(d, { weekday: 'short' });
// P4: 2027 · Jan–Mar · Jan · Feb 8–14
export function periodWord(row) {
  if (row.level === 'company') return row.period_start.slice(5) === '01-01' && row.period_end.slice(5) === '12-31' ? String(row.year) : `${md(row.period_start)} – ${md(row.period_end)}`;
  if (row.level === 'quarter') return `${fmt(row.period_start, { month: 'short' })}–${fmt(row.period_end, { month: 'short' })}`;
  if (row.level === 'month') return fmt(row.period_start, { month: 'short' });
  const same = row.period_start.slice(5, 7) === row.period_end.slice(5, 7);
  return `${md(row.period_start)}–${same ? Number(row.period_end.slice(8)) : md(row.period_end)}`;
}
export const periodLong = row => `${row.level === 'quarter' ? `${row.name} ${row.year}` : row.level === 'company' ? row.year : row.name} · ${md(row.period_start)} to ${md(row.period_end)}`;

// P10: status is a word with a glyph, never colour alone.
export const STATUS_COLOR = { ahead: SA.good, on_pace: SA.soft, behind: SA.warn, done: SA.good, not_started: SA.faint, no_pace: SA.faint, no_target: SA.warn };
// P8: one scale per row - the track is the goal (or the to-date when it has passed the goal).
export function bullet(row) {
  if (row.target == null || !row.measure || row.measure.unit === 'yes_no') return null;
  const scale = Math.max(Number(row.target), Number(row.to_date) || 0) || 1;
  const share = v => Math.max(0, Math.min(100, Math.round((100 * v) / scale)));
  return { fill: share(Number(row.to_date) || 0), mark: row.expected == null ? null : share(row.expected) };
}

// The tree: which rows are on screen. open = Set of row ids. P5: with nothing remembered, the first company goal shows
// its quarters (and its band), the current quarter its months, the current month its weeks; the other goals stay shut.
export const defaultOpen = rows => { const first = rows.find(r => !r.parent_id); return new Set(rows.filter(r => r.id === first?.id || (r.current && (r.level === 'quarter' || r.level === 'month'))).map(r => r.id)); };
export function visibleRows(rows, open) {
  const byId = new Map(rows.map(r => [r.id, r]));
  const shown = r => { for (let p = r.parent_id; p; p = byId.get(p)?.parent_id) if (!open.has(p)) return false; return true; };
  return rows.filter(shown);
}
export const hasChildren = rows => { const set = new Set(rows.map(r => r.parent_id).filter(Boolean)); return id => set.has(id); };
// P31: 2027 › Q1 › February › Week of Feb 8
export function pathOf(rows, row) {
  const byId = new Map(rows.map(r => [r.id, r]));
  const out = [];
  for (let r = row; r; r = byId.get(r.parent_id)) out.unshift(r);
  return out;
}

export const PLAN_CSV = [
  { label: 'Goal', value: r => r.name }, { label: 'Level', value: r => r.level }, { label: 'Under', value: r => r.under || '' }, { label: 'Measured by', value: r => r.measure?.tag || '' },
  { label: 'Vertical', value: r => r.vertical_word || '' }, { label: 'Owner', value: r => r.owner?.name || '' }, { label: 'Period start', value: r => r.period_start }, { label: 'Period end', value: r => r.period_end },
  { label: 'To date', value: r => r.to_date ?? '' }, { label: 'Goal value', value: r => r.target ?? '' }, { label: 'On pace for', value: r => r.on_pace_for ?? '' }, { label: 'Status', value: r => r.status_word || '' },
  { label: 'Gaps', value: r => (r.gaps || []).map(g => GAP_WORD[g]).join(' · ') },
];
export const GAP_WORD = { no_target: 'No target yet', no_owner: 'No owner' };
export const csvRows = rows => { const byId = new Map(rows.map(r => [r.id, r])); return rows.map(r => ({ ...r, under: byId.get(r.parent_id)?.name || '' })); };

// C4: where a "How Prospector moves this" chip goes - [tab, view]. Scout lives in the app shell, so its chip is a label.
export const FEATURE_NAV = { today_verbs: ['actions', null], visitor_auto_add: ['pipeline', 'companies'], fathom_intake: ['dashboard', 'calls'], friday_email: ['settings', 'team-emails'], weekly_funnel_email: ['settings', 'team-emails'] };
