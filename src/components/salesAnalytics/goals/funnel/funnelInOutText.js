// funnel-in-out-v1 F3 - the words and number shapes of Home › Funnel's in → out view, pure. The server sends counts,
// lives and ratios; every sentence the view prints about them is made here.
export const WINDOW_WORD = { '7w': '7 weeks', week: 'This week', pace: '2027 pace' };
export const WINDOW_ITEMS = [{ id: '7w', label: WINDOW_WORD['7w'] }, { id: 'week', label: WINDOW_WORD.week }, { id: 'pace', label: WINDOW_WORD.pace }];
const DASH = '—';
const trim = s => s.replace(/\.?0+$/, '');
export const num = n => (n == null ? DASH : Math.round(Number(n)).toLocaleString('en-US'));
export const shown = (v, format = n => trim(Number(n).toFixed(1)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')) => (v == null ? DASH : format(v));
export function lives(n) {
  if (n == null) return DASH;
  const v = Number(n);
  if (v >= 1e6) return `${trim((v / 1e6).toFixed(2))}M`;
  if (v >= 1e4) return `${Math.round(v / 1e3).toLocaleString('en-US')}K`;
  if (v >= 1e3) return `${trim((v / 1e3).toFixed(1))}K`;
  return Math.round(v).toLocaleString('en-US');
}
export function pct(rate) {
  if (rate == null) return DASH;
  const p = rate * 100;
  return `${p > 0 && p < 10 ? trim(p.toFixed(1)) : Math.round(p)} %`;
}
export const perWeek = n => (n == null ? DASH : n >= 10 || Number.isInteger(n) ? num(n) : trim(Number(n).toFixed(1)));
export const dayWord = d => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null);
export const span = (from, to) => (from === to ? dayWord(from) : `${dayWord(from)} – ${dayWord(to)}`);
export const cos = n => `${num(n)} ${n === 1 ? 'co' : 'cos'}`;

export const rateLine = r => (r.parts ? r.parts.map(p => `${pct(p.rate)} ${p.text}`).join(' · ') : r.rate == null ? `No figure in the plan file: ${r.text}` : `${pct(r.rate)} ${r.text}`);
export function actualLine(r, tags) {
  if (r.tag === tags.measured) return r.parts.map(p => `${(p.lives ? lives : num)(p.n)} of ${(p.lives ? lives : num)(p.d)}${p.plan == null ? '' : ` (plan file: ${pct(p.plan)})`}`).join(' · ');
  return `from the plan file · actual: ${r.actual ? `${num(r.actual.n)} of ${num(r.actual.d)} ${r.actual.text}` : r.actual_text}`;
}
export const stageValue = r => lives(r.lives);
export function rateIn(r, tags) {
  const x = r.rate_in;
  if (r.tag !== tags.measured) return x.rate == null ? 'no figure in the plan file' : `${pct(x.rate)} ${x.unit} · model`;
  return r.key === 'qualified' ? `${pct(x.rate)} of ${num(x.d)} ${x.unit}` : `${pct(x.rate)} ${x.unit}`;
}

export function cautionLines(d) {
  const c = d.cautions, out = [];
  if (c.direct.a_year != null && c.direct.goal) out.push(`At this window’s pace the model signs ${lives(c.direct.a_year)} lives a year, about ${pct(c.direct.share)} of the plan file’s ${lives(c.direct.goal)}${c.direct.strategic_plan ? `; the file puts ${lives(c.direct.strategic_plan)} on strategic deals` : ''}.`);
  if (c.concentration.share != null) out.push(`${pct(c.concentration.share)} of high-intent lives sit at ${cos(c.concentration.companies)} with ${lives(c.concentration.threshold)}+ staff${c.concentration.largest ? `; ${c.concentration.largest.name} alone is ${pct(c.concentration.largest.share)}` : ''}.`);
  out.push(`${c.average.weeks}-week average, counted the way the Home strip counts a week (repeat visitors included): qualified ${lives(c.average.qualified)} · high intent ${lives(c.average.high_intent)} lives a week.`);
  return out;
}
const target = (r, format = num) => (r.target == null ? 'no target in the plan file' : `target ${shown(r.target, format)}`);
export function inputNote(r) {
  if (r.key === 'high_intent_emailed') return `${pct(r.lives_share)} of their lives · visiting in ${r.window === 'week' ? 'this week' : 'the 7 weeks'}`;
  if (r.key === 'emails_delivered') return `${target(r)} a week${r.next_target ? `, ${num(r.next_target.value)} from ${dayWord(r.next_target.from)}` : ''}`;
  if (r.key === 'fortune500_reached') return `${target(r)} a week${r.to_date_target == null ? '' : ` · ${r.to_date == null ? '' : `${num(r.to_date)} of `}${num(r.to_date_target)} to date`}`;
  return `${target(r)} a week`;
}
export function outputNote(r) {
  if (r.key === 'new_qualified_lives') return `${cos(r.companies)}, new companies only, not repeats · ${target(r, lives)}`;
  if (r.key === 'new_high_intent_lives') return `${cos(r.companies)} · ${r.pace.weeks}-week pace: ${lives(r.pace.a_week)} a week · ${target(r, lives)}`;
  if (r.key === 'lives_signed') return target(r, lives);
  return r.key === 'replies' ? target(r) : `${target(r)} a week`;
}
