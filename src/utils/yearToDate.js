import { gaugeColour, gaugePct, basisUnmatched, NO_LIST, NO_TARGET } from './weeklyTargets.js';
import { phaseOf } from './goalViews.js';

// dashboard-rev-v1 D2 - Home › Overview's "2027 to date" row, pure (api/sales/mondayReport.js builds it into the Monday
// read; nothing here reads a table). Six gauges in the weekly gauges' own shape, so one dial draws both rows.
//   a summed measure  the PLAN weeks whose row carries a target for it, up to the running week (a ramp week shows its
//                     targets and stays out of the year: goals-loop-v1 L10): the file's targets summed
//                     against the stored actuals of the closed weeks (as written) plus the running week's live count.
//                     A closed week with no stored row adds nothing and is counted in `missing`.
//   a to-date column  the file's own figure for the running week (never summed), against the count to date
//   year_end, quarter the file's last quarter row and the running (else the next) quarter's last row - every figure
//                     and every date is the file's; no constant here.
//   plan              the first week whose row says phase plan, and the ramp weeks before it: what the row says in
//                     words while the running week is not a plan week yet.
const day = v => String(v || '').slice(0, 10);
const QUARTER = /^Q([1-4]) (\d{4})$/;
export const quarterEnd = q => { const m = QUARTER.exec(q || ''); return m ? new Date(Date.UTC(Number(m[2]), Number(m[1]) * 3, 0)).toISOString().slice(0, 10) : null; };

function summed(rows, stored, liveOf, current, targetKey, measure) {
  let target = null, actual = 0, weeks = 0, missing = 0, from = null;
  for (const r of rows) {
    const w = day(r.week_start);
    if (w > current || r[targetKey] == null || (r.phase || (r.label === 'Ramp' ? 'ramp' : null)) === 'ramp') continue;
    target = (target || 0) + Number(r[targetKey]); weeks += 1; from ||= w;
    if (w === current) actual += Number(liveOf(measure)) || 0;
    else if (stored.has(`${w}|${measure}`)) actual += Number(stored.get(`${w}|${measure}`)) || 0;
    else missing += 1;
  }
  return { actual: weeks ? actual : null, target, weeks, missing, from };
}

// targets / actuals = every stored row of the workspace; thisWeek = weekBody() of the running week.
export function yearToDate({ targets = [], actuals = [], thisWeek, current, settings }) {
  const rows = [...targets].sort((a, b) => day(a.week_start).localeCompare(day(b.week_start)));
  const stored = new Map(actuals.map(a => [`${day(a.week_start)}|${a.measure}`, a.value]));
  const liveOf = m => thisWeek.measures.find(x => x.measure === m)?.value ?? null;
  const row = rows.find(r => day(r.week_start) === current) || null;
  const gaugeOf = key => thisWeek.gauges.find(g => g.key === key) || {};
  const g = (key, label, short, actual, target, extra = {}) => {
    const t = target == null ? null : Number(target);
    if (t > 0 && basisUnmatched(extra.measure, settings)) return { key, label, short, actual, target: t, pct: null, colour: 'none', text: null, basis_unmatched: true, ...extra };
    return { key, label, short, actual, target: t, pct: gaugePct(actual, t), colour: gaugeColour(actual, t, settings), text: t == null ? NO_TARGET : null, ...extra };
  };
  const sum = (targetKey, measure) => summed(rows, stored, liveOf, current, targetKey, measure);
  const lives = summed(rows, stored, liveOf, current, 'lives_to_date', 'lives_signed');
  const meetings = sum('first_meetings', 'first_meetings'), intent = sum('high_intent_lives', 'high_intent_lives'), emails = sum('emails_delivered', 'emails_delivered');
  const said = s => ({ basis: 'sum', weeks: s.weeks, missing: s.missing, from: s.from });
  const f500 = gaugeOf('G4'), partners = gaugeOf('G5');
  const closing = rows.filter(r => QUARTER.test(r.quarter || ''));
  const last = closing[closing.length - 1] || null;
  const running = closing.find(r => day(r.week_start) >= current)?.quarter || null;
  const quarterRow = running ? closing.filter(r => r.quarter === running).pop() : null;
  const end = r => (r ? { quarter: r.quarter, ends: quarterEnd(r.quarter), lives_to_date: r.lives_to_date == null ? null : Number(r.lives_to_date) } : null);
  const starts = day(rows.find(r => phaseOf(r) === 'plan')?.week_start) || null;
  return {
    week_start: current, year_end: end(last), quarter: end(quarterRow),
    plan: { starts, ramp_weeks: starts ? rows.filter(r => phaseOf(r) === 'ramp' && day(r.week_start) < starts).length : 0 },
    gauges: [
      g('Y1', 'Covered lives under contract', 'Covered lives', lives.actual, row?.lives_to_date ?? null, { measure: 'lives_signed', ...said(lives) }),
      g('Y2', 'First meetings to date', 'First meetings', meetings.actual, meetings.target, { measure: 'first_meetings', ...said(meetings) }),
      g('Y3', 'Fortune 500 reached to date', 'Fortune 500 reached', f500.to_date ?? null, row?.fortune500_to_date ?? null, { measure: 'fortune500_reached', basis: 'to_date', ...(f500.actual == null && f500.text === NO_LIST ? { text: NO_LIST, colour: 'none' } : {}) }),
      g('Y4', 'Strategic partners signed', 'Strategic partners', partners.actual ?? null, row?.strategic_partners_to_date ?? null, { basis: 'to_date' }),
      g('Y5', 'High-intent lives to date', 'High-intent lives', intent.actual, intent.target, { measure: 'high_intent_lives', ...said(intent) }),
      g('Y6', 'Emails delivered to date', 'Emails delivered', emails.actual, emails.target, { measure: 'emails_delivered', ...said(emails) }),
    ],
  };
}
