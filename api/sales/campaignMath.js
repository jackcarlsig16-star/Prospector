import { laMonday, addDays } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { accountFunnel, funnelRollup, sequenceRows } from './accountFunnel.js';
import { funnelContext, funnelWindow, companyJoin, FUNNEL_SINCE } from './funnelMath.js';
import { verticalForSequenceName } from './cohort.js';
import { VERTICALS, VERTICAL_WORD } from '../../src/constants/verticals.js';
import { knownAudienceWords } from '../../src/constants/funnelWords.js';

// campaign-tracking-v1 Stage 1 - a campaign is an Apollo sequence seen in the data. Everything here is pure over rows
// the routes load. K2: a campaign's vertical is the majority vertical of its companies, else what its name says, else
// none (a gap); its kind the same way. K3: its numbers are the Funnel's own functions over the sequence's rows - the
// account funnel (accountFunnel with { sequence }), the email funnel's window (funnelWindow) and the per-step counts
// (sequenceSteps.js) - never a formula of its own. K5: the rules that rank what to run next, each with its counts and
// its base. No model anywhere; no address anywhere (an owner is a member id).
// The numbers the rules read when a workspace has typed none (Settings > Funnel model; REVISABLE).
export const DEFAULT_THRESHOLDS = { live_days: 14, min_people: 50, quiet_days: 60, audience_pct: 50 };
export const THRESHOLD_COLUMN = { live_days: 'campaign_live_days', min_people: 'campaign_min_people', quiet_days: 'campaign_quiet_days', audience_pct: 'campaign_audience_pct' };
export const THRESHOLD_RANGE = { live_days: [1, 180], min_people: [1, 100000], quiet_days: [1, 730], audience_pct: [0, 100] };
// Rulings 5 and K2: a kind leads at four companies in five, a vertical at half - both of the companies that say one.
export const KIND_SHARE = 0.8, VERTICAL_SHARE = 0.5;
export const STATUSES = ['live', 'paused', 'done'];
export const CAMPAIGN_KINDS = ['employer', 'partner', 'mixed'];
export const PARTIAL_NOTE = `Partial history before ${new Date(`${FUNNEL_SINCE}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}: only emails that were opened, clicked or replied are held per person; delivered is the daily count.`;

// Stage 1 ruling 3: a campaign with partial history holds only the people who answered, so a rate over them would be
// inflated - it prints these words where a base would stand, and its base reads "n answered of ? delivered".
export const RATE_PARTIAL = 'rate not comparable · partial history';

const n = v => Number(v || 0).toLocaleString('en-US');
const part = (num, base) => ({ n: num, of: base });
const tally = (list, key) => { const t = new Map(); for (const x of list) { const k = key(x); if (k) t.set(k, (t.get(k) || 0) + 1); } return [...t].sort((a, b) => b[1] - a[1]); };
const plural = (count, one, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;
const monthWord = day => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

// K2. companies: the campaign's companies as accountFunnel returns them (kind, vertical). -> the derived vertical, how it
// was reached (majority | name | null) and the count that says so; the derived kind.
export function deriveCampaign({ name, companies = [] }) {
  const v = tally(companies, c => c.vertical), top = v[0] || null;
  const majority = !!top && !(v[1] && v[1][1] === top[1]) && top[1] >= companies.length * VERTICAL_SHARE;
  const named = majority ? null : verticalForSequenceName(name);
  const k = tally(companies.filter(c => c.kind === 'employer' || c.kind === 'partner'), c => c.kind), said = k.reduce((s, x) => s + x[1], 0);
  return {
    vertical: majority ? top[0] : named, vertical_via: majority ? 'majority' : named ? 'name' : null,
    vertical_why: majority ? `${n(top[1])} of ${plural(companies.length, 'company', 'companies')}` : named ? 'its name' : !top ? 'no company of it has a vertical' : `${VERTICAL_WORD[top[0]]} is ${n(top[1])} of ${n(companies.length)} companies, under half`,
    kind: !said ? null : k[0][1] >= said * KIND_SHARE ? k[0][0] : 'mixed',
    counts: { companies: companies.length, by_vertical: Object.fromEntries(v), by_kind: Object.fromEntries(k) },
  };
}

// What the stored sends say about one sequence. daily: its sales_email_daily_counts rows; owners: Map mailbox -> member
// id. -> first and last send day, the member behind the mailbox that sent most, and whether a workspace mailbox sent it.
export function sendFacts({ daily = [], delivered = [], messages = [], owners = new Map() }) {
  const sends = new Map(), days = [];
  for (const r of daily) { const sent = (r.delivered || 0) + (r.hard_bounced || 0) + (r.spam_blocked || 0); if (!sent) continue; days.push(r.day); sends.set(r.mailbox, (sends.get(r.mailbox) || 0) + sent); }
  for (const d of delivered) { days.push(d.delivered_day); if (!daily.length) sends.set(d.mailbox, (sends.get(d.mailbox) || 0) + 1); }
  for (const m of messages) if (m.delivered_at) days.push(laDateString(new Date(m.delivered_at)));
  days.sort();
  const boxes = [...sends].sort((a, b) => b[1] - a[1]).map(([box]) => box), mine = boxes.filter(b => owners.has(b));
  return { started_on: days[0] || null, last_sent_on: days[days.length - 1] || null, owner_user_id: mine.length ? owners.get(mine[0]) : null, own: mine.length > 0, senders: new Set(mine.map(b => owners.get(b))).size, sender_user_ids: [...new Set(mine.map(b => owners.get(b)))], unmapped_mailboxes: boxes.length - mine.length };
}

// Ruling 4: live = a send inside the window; paused = no send while Apollo still says active; done = Apollo says
// inactive or archived (or no longer lists it). apollo: the sequence's row in the stored snapshot, or null.
export const statusOf = ({ last_sent_on, apollo = null, today, liveDays }) => (last_sent_on && last_sent_on >= addDays(today, -liveDays) ? 'live' : apollo?.active && !apollo.archived ? 'paused' : 'done');

// K3. rows: the account funnel's row set (loadAccountFunnelRows); steps: this sequence's entry of buildSequenceSteps
// (lifetime, from the daily counts); daily: its daily-count rows. Every number is one of those three reads.
export function campaignMetrics({ rows, sequence, steps = null, daily = [], today }) {
  const companies = accountFunnel(rows, { sequence });
  const R = funnelRollup(companies), mine = sequenceRows(rows, sequence);
  const held = new Set(mine.delivered.map(d => d.apollo_message_id));
  // The email window reads delivered rows; a message kept only because it was opened, clicked or replied stands in for
  // its own delivery (the account funnel's rule), so one function reads the whole sequence.
  const sent = [...mine.delivered, ...mine.messages.filter(m => m.delivered_at && !held.has(m.apollo_message_id)).map(m => ({ apollo_message_id: m.apollo_message_id, contact_id: m.contact_id, account_id: null, mailbox: null, delivered_at: m.delivered_at, delivered_day: laDateString(new Date(m.delivered_at)), sequence_id: sequence, step: m.step }))];
  const ids = new Set(sent.map(d => d.apollo_message_id));
  const ctx = funnelContext({ ...mine, delivered: sent, events: (rows.events || []).filter(e => ids.has(e.apollo_message_id)), people: [], visits: [], runs: [], calEvents: [] });
  const W = funnelWindow(ctx, sent.map(d => d.delivered_day).sort()[0] || today, today);
  const step = key => R.steps.find(s => s.key === key).n;
  // The furthest step each company was sent, for "visited and got no second step".
  const { companyOf, keyOf } = companyJoin(rows), reached = new Map();
  for (const d of sent) { const c = companyOf(d); if (!c) continue; const key = keyOf(c); reached.set(key, Math.max(reached.get(key) || 0, d.step || 0)); }
  const furthest = c => Math.max(0, ...c.aliases.map(a => reached.get(a) || 0));
  const gaps = [];
  const byContact = new Map();
  for (const d of sent) { if (!byContact.has(d.contact_id)) byContact.set(d.contact_id, []); byContact.get(d.contact_id).push(d); }
  for (const list of byContact.values()) { list.sort((a, b) => (a.step || 0) - (b.step || 0)); for (let i = 1; i < list.length; i++) if (list[i].step === list[i - 1].step + 1) gaps.push(Math.round((Date.parse(`${list[i].delivered_day}T00:00:00Z`) - Date.parse(`${list[i - 1].delivered_day}T00:00:00Z`)) / 864e5)); }
  gaps.sort((a, b) => a - b);
  const weeks = new Map();
  for (const r of daily) { const w = laMonday(r.day); if (!weeks.has(w)) weeks.set(w, { week_start: w, delivered: 0, replied: 0 }); weeks.get(w).delivered += r.delivered || 0; weeks.get(w).replied += r.replied || 0; }
  const started = sent.map(d => d.delivered_day).concat(daily.filter(r => r.delivered).map(r => r.day)).sort()[0] || null;
  return {
    companies,
    metrics: {
      accounts: R.approached, people: W.people_emailed, audience: R.audience, partner_reach: R.partner_reach,
      delivered: steps ? steps.delivered : W.delivered, messages_held: W.delivered,
      human_opens: part(W.human_opens, W.delivered), human_clicks: part(W.human_clicks, W.delivered),
      replies: part(W.replies, W.people_emailed), replies_excluded: W.replies_excluded, replies_by_class: W.replies_by_class,
      visited: part(step('visited'), R.approached), returned: part(step('returned'), R.approached), identified: part(step('identified'), R.approached),
      replied_companies: part(step('replied'), R.approached), meetings: part(step('meeting'), R.approached), clients: part(step('client'), R.approached), verbal_yes: R.verbal_yes,
      visited_one_step: companies.filter(c => c.visited_after_touch && furthest(c) <= 1).length,
      partial: !!started && started < FUNNEL_SINCE,
    },
    weekly: [...weeks.values()].sort((a, b) => a.week_start.localeCompare(b.week_start)),
    this_week: { week_start: laMonday(today), delivered: weeks.get(laMonday(today))?.delivered || 0, replies: funnelWindow(ctx, laMonday(today), today).replies },
    shape: { steps: steps?.steps?.length ? Math.max(...steps.steps.map(s => s.step)) : Math.max(0, ...sent.map(d => d.step || 0)) || null, days_between_steps: gaps.length ? gaps[Math.floor((gaps.length - 1) / 2)] : null, step_gaps_read: gaps.length },
  };
}

// How one campaign's numbers are said, everywhere they are said (the list, the drawer, Scout, the emails). A whole
// campaign's rate stands beside its base; a partial one prints RATE_PARTIAL instead (ruling 3). The audience is the
// employers' employees and the partners' reach as two numbers, one when the campaign holds one kind (ruling 5).
const RATE_UNIT = { human_opens: 'delivered', human_clicks: 'delivered', replies: 'people', visited: 'companies', returned: 'companies', meetings: 'companies' };
export function campaignWords(m) {
  const one = key => ({ n: m[key].n, base: m.partial ? null : `of ${n(m[key].of)} ${RATE_UNIT[key]}`, note: m.partial ? RATE_PARTIAL : null });
  return { ...Object.fromEntries(Object.keys(RATE_UNIT).map(key => [key, one(key)])), partial_base: m.partial ? `${n(m.people)} answered of ? delivered` : null, audience: knownAudienceWords(m) };
}
export const rateText = w => (w.note ? `${n(w.n)} · ${w.note}` : `${n(w.n)} ${w.base}`);

// Which campaigns move a plan line - the to-dos' rule (Q6): the ones a member linked to it, then by rule a campaign
// nobody linked anywhere that is live, on a funnel-measured line, in the line's vertical when the line has one.
export const servesLine = (c, line) => (c.goal_id === line.id ? 'linked' : !c.goal_id && c.status === 'live' && line.measure?.kind === 'funnel' && (!line.vertical || c.vertical === line.vertical) ? 'rule' : null);

// The seven verticals as the rules read them. records: Map 'type:id' -> { kind, vertical } (classifyRecords);
// sizes: Map 'type:id' -> employees (an employer, a target) or reach (a partner) | null; companies: the whole account
// funnel. -> per vertical: known companies, the employers' employees and the partners' reach in the Funnel's shape
// ({ sum, companies, known, unknown } each, never added), how many have been approached, how many have not.
export function verticalFacts({ records, sizes = new Map(), companies = [] }) {
  const approachedKeys = new Set(companies.flatMap(c => c.aliases || [c.key]));
  const sized = keys => ({ sum: keys.reduce((s, key) => s + (sizes.get(key) || 0), 0), companies: keys.length, known: keys.filter(key => sizes.get(key)).length, unknown: keys.filter(key => !sizes.get(key)).length });
  return VERTICALS.map(vertical => {
    const known = [...records].filter(([, r]) => r.vertical === vertical).map(([key]) => key);
    return { vertical, word: VERTICAL_WORD[vertical], companies: known.length, audience: sized(known.filter(key => !key.startsWith('partner:'))), partner_reach: sized(known.filter(key => key.startsWith('partner:'))),
      approached: companies.filter(c => c.vertical === vertical).length, untouched: known.filter(key => !approachedKeys.has(key)).length };
  });
}

// K5 - the rules, in rank order; each row says which rule fired and the numbers that fired it. campaigns: { id, name,
// vertical, status, last_sent_on, goal_id, metrics, shape }; verticals: verticalFacts; lines: the plan's measured
// company-level rows (id, name, vertical, parent_id, status, to_date, target, expected, measure); t: the thresholds.
export const RULE_WORD = { R1: 'A vertical with audience and no live campaign', R2: 'A plan line behind pace with no live campaign', R3: 'The best campaign shape so far', R4: 'An approached vertical gone quiet', R5: 'Visitors who got no second step' };
export const MAX_RECOMMENDATIONS = 5;
export function recommendations({ campaigns = [], verticals = [], lines = [], thresholds: t = DEFAULT_THRESHOLDS, today }) {
  const out = [];
  const live = campaigns.filter(c => c.status === 'live');
  const lastIn = v => campaigns.filter(c => c.vertical === v && c.last_sent_on).map(c => c.last_sent_on).sort().pop() || null;
  const serves = v => { const l = lines.find(x => x.vertical === v) || lines.find(x => !x.vertical && !x.parent_id) || null; return l ? { id: l.id, name: l.name } : null; };
  const add = row => out.push({ rule_word: RULE_WORD[row.rule], serves: row.vertical ? serves(row.vertical) : null, vertical_word: row.vertical ? VERTICAL_WORD[row.vertical] : null, ...row });

  // Ruling 5: employees and reach are never added, so each is read against its own cut across the seven verticals.
  const SIDES = [['partner_reach', 'reach'], ['audience', 'employees']];
  const cutOf = key => { const sized = verticals.map(v => v[key].sum).sort((a, b) => a - b); return sized.length ? sized[Math.max(0, Math.ceil((t.audience_pct / 100) * sized.length) - 1)] : 0; };
  const cuts = Object.fromEntries(SIDES.map(([key]) => [key, cutOf(key)]));
  const meets = v => SIDES.filter(([key]) => v[key].sum > 0 && v[key].sum >= cuts[key]);
  const larger = v => Math.max(v.audience.sum, v.partner_reach.sum);
  const r1 = verticals.filter(v => meets(v).length && !live.some(c => c.vertical === v.vertical)).sort((a, b) => larger(b) - larger(a));
  for (const v of r1) {
    const last = lastIn(v.vertical);
    add({ rule: 'R1', vertical: v.vertical, suggestion: `A campaign for ${v.word}`,
      why: `Because ${v.word} has ${plural(v.companies, 'known company', 'known companies')} - ${knownAudienceWords(v)} - ${meets(v).map(([key, word]) => `${word} at or above the ${n(t.audience_pct)}th percentile of the seven verticals (${n(cuts[key])})`).join(' and ')} - and ${last ? `no campaign there has sent since ${monthWord(last)}` : 'no campaign has been filed to it'}. Live means a send in the last ${plural(t.live_days, 'day')}.`,
      numbers: { companies: v.companies, employees: v.audience.sum, employees_unknown: v.audience.unknown, reach: v.partner_reach.sum, reach_unknown: v.partner_reach.unknown, cuts: { employees: cuts.audience, reach: cuts.partner_reach }, last_sent_on: last } });
  }
  const serving = l => live.filter(c => servesLine(c, l));
  for (const l of lines.filter(x => x.status === 'behind' && !serving(x).length)) {
    out.push({ rule: 'R2', rule_word: RULE_WORD.R2, vertical: l.vertical || null, vertical_word: l.vertical ? VERTICAL_WORD[l.vertical] : null, serves: { id: l.id, name: l.name }, suggestion: `A campaign for “${l.name}”`,
      why: `Because “${l.name}” is behind pace - ${n(l.to_date)} of ${n(l.target)} to date where pace says ${n(Math.round(l.expected || 0))} - and ${live.length ? `none of the ${plural(live.length, 'live campaign')} counts toward it` : 'no campaign is live'}.`,
      numbers: { to_date: l.to_date, target: l.target, expected: l.expected, live: live.length } });
  }
  // A rate needs a whole base: a campaign with partial history holds only the people who opened, clicked or replied.
  const whole = campaigns.filter(c => !c.metrics.partial), based = whole.filter(c => c.metrics.people >= t.min_people);
  const left = campaigns.length - whole.length, leftOut = left ? ` ${plural(left, 'campaign')} with partial history ${left === 1 ? 'is' : 'are'} left out: the people held for ${left === 1 ? 'it' : 'them'} are the ones who answered.` : '';
  const rate = (c, key, base) => (c.metrics[base] ? c.metrics[key].n / c.metrics[base] : 0);
  const byReply = [...based].sort((a, b) => rate(b, 'replies', 'people') - rate(a, 'replies', 'people'))[0];
  const useReply = !!byReply && byReply.metrics.replies.n > 0;
  const best = useReply ? byReply : [...based].sort((a, b) => rate(b, 'visited', 'accounts') - rate(a, 'visited', 'accounts'))[0];
  if (campaigns.length && !based.length) {
    const most = Math.max(0, ...whole.map(c => c.metrics.people));
    add({ rule: 'R3', vertical: null, too_few: true, suggestion: 'No campaign shape to repeat yet', why: `Too few to rely on: the largest campaign with its whole history reached ${plural(most, 'person', 'people')}, and a rate is read from ${n(t.min_people)} people or more.${leftOut}`, numbers: { largest: most, min_people: t.min_people, partial_left_out: left } });
  } else if (based.length && !useReply && !best.metrics.visited.n) {
    add({ rule: 'R3', vertical: null, no_signal: true, suggestion: 'No campaign shape to repeat yet', why: `Because none of the ${plural(based.length, 'campaign')} that reached ${n(t.min_people)} people or more drew a counted reply or a visit after it.${leftOut}`, numbers: { based: based.length, min_people: t.min_people, partial_left_out: left } });
  } else if (based.length) {
    const where = [...verticals].sort((a, b) => b.untouched - a.untouched)[0];
    const shape = [best.shape?.steps ? plural(best.shape.steps, 'step') : null, best.shape?.days_between_steps != null ? `${plural(best.shape.days_between_steps, 'day')} between steps` : null].filter(Boolean).join(', ');
    add({ rule: 'R3', vertical: where?.untouched ? where.vertical : null, suggestion: where?.untouched ? `Repeat the shape of “${best.name}” in ${where.word}` : `Repeat the shape of “${best.name}”`,
      why: `Because ${useReply ? `${n(best.metrics.replies.n)} of ${n(best.metrics.people)} people replied` : `${n(best.metrics.visited.n)} of ${plural(best.metrics.accounts, 'company', 'companies')} visited after it and none of the campaigns drew a reply`} - the best of ${plural(based.length, 'campaign')} that reached ${n(t.min_people)} people or more${shape ? ` (${shape})` : ''}${where?.untouched ? `; ${where.word} has the most known companies not yet approached, ${n(where.untouched)}` : ''}.${leftOut}`,
      numbers: { campaign_id: best.id, by: useReply ? 'reply' : 'visited', replies: best.metrics.replies.n, people: best.metrics.people, visited: best.metrics.visited.n, accounts: best.metrics.accounts, based: based.length, untouched: where?.untouched || 0, partial_left_out: left } });
  }
  const quietFrom = addDays(today, -t.quiet_days);
  for (const v of verticals.filter(x => x.approached > 0 && !r1.includes(x) && !(lastIn(x.vertical) >= quietFrom))) {
    const last = lastIn(v.vertical);
    add({ rule: 'R4', vertical: v.vertical, suggestion: `Go back to ${v.word}`,
      why: `Because ${plural(v.approached, 'company', 'companies')} in ${v.word} ${v.approached === 1 ? 'has' : 'have'} been approached and ${last ? `its last campaign sent on ${last}, more than ${plural(t.quiet_days, 'day')} ago` : `no campaign is filed to it (quiet is ${plural(t.quiet_days, 'day')} without a send)`}.`,
      numbers: { approached: v.approached, last_sent_on: last, quiet_days: t.quiet_days } });
  }
  for (const c of campaigns.filter(x => x.status !== 'live' && x.metrics.visited_one_step > 0).sort((a, b) => b.metrics.visited_one_step - a.metrics.visited_one_step)) {
    add({ rule: 'R5', vertical: c.vertical || null, suggestion: `A follow-up campaign to ${plural(c.metrics.visited_one_step, 'company', 'companies')} from “${c.name}”`,
      why: `Because ${n(c.metrics.visited_one_step)} of the ${plural(c.metrics.visited.n, 'company', 'companies')} that visited after “${c.name}” were sent one step only, and that campaign is ${c.status}.`,
      numbers: { campaign_id: c.id, companies: c.metrics.visited_one_step, visited: c.metrics.visited.n } });
  }
  return out.slice(0, MAX_RECOMMENDATIONS).map((r, i) => ({ rank: i + 1, ...r }));
}

// K6 "Draft a brief for Claude": the recommendation as text a member copies - the reason, the plan line, what is known
// of the vertical and the shape that did best. Assembled from the rows above; nothing is written by a model.
export function briefText(rec, { verticals = [], campaigns = [] } = {}) {
  const v = verticals.find(x => x.vertical === rec.vertical) || null;
  const best = campaigns.find(c => c.id === rec.numbers?.campaign_id) || null;
  return [
    `Campaign brief - ${rec.suggestion}`, '',
    `Why (rule ${rec.rule}: ${rec.rule_word}): ${rec.why}`,
    rec.serves ? `Plan line it would serve: ${rec.serves.name}` : 'Plan line it would serve: none named',
    ...(v ? ['', `${v.word} as Prospector knows it: ${plural(v.companies, 'company', 'companies')} · ${knownAudienceWords(v)} · ${n(v.approached)} approached · ${n(v.untouched)} not yet approached`] : []),
    ...(best ? ['', `The shape to start from - “${best.name}”: ${[best.shape?.steps ? plural(best.shape.steps, 'step') : null, best.shape?.days_between_steps != null ? `${plural(best.shape.days_between_steps, 'day')} between steps` : null, best.angle ? `angle: ${best.angle}` : null].filter(Boolean).join(' · ') || 'no shape read yet'} · ${n(best.metrics.people)} people · ${n(best.metrics.replies.n)} replies · ${n(best.metrics.visited.n)} of ${n(best.metrics.accounts)} companies visited after`] : []),
    '', 'Ask: draft the sequence (steps, timing, one angle) for this audience. Every number above is counted, not estimated.',
  ].join('\n');
}
