import { firstMeetings, newQualified } from './weeklyTargets.js';
import { tierMoves, businessDaysBetween } from './visitorTracks.js';
import { compareStages, SIDE_LANES } from './pipelineStages.js';
import { laDateString } from './laDate.js';
import { normName } from './normName.js';
import { itemTrack } from '../../src/utils/visitorTracks.js';
import { mondayOf } from '../../src/utils/weeklyTargets.js';

// goals-loop-v1 D5 - the levers: the delta turned into the companies to act on. Each is a rule over rows Prospector
// already holds, a count and a list; nothing here is stored and nothing is a default - a lever whose days setting is
// not typed has no list and says so.
//   new_ab_this_week        companies that became tier A or B this week (weekMeasures' qualified_employers rule) and
//                           have had no touch of ours since
//   qualified_not_emailed   tier A and B companies with no touch of ours since they became it, more than lever_days ago
//   replies_no_meeting      companies that replied more than lever_reply_days ago and have no meeting
//   meetings_no_deal        employers and targets whose first meeting was more than lever_deal_days ago, still before
//                           the proposal stage (a partner has no such stage and is left out)
// Days are business days. failed_sends is absent: the sync stores no per-send failure (Stage 0 ruling 10).
// The bottleneck picks the lever: the first gauge below amber, reading G1 to G6, by GAUGE_LEVER; when that names none
// and Replies is below amber against its target, qualified_not_emailed.
export const LEVERS = [
  { key: 'new_ab_this_week', word: 'New A and B this week', setting: null, says: 'Became tier A or B this week, not yet contacted.' },
  { key: 'qualified_not_emailed', word: 'Qualified, not emailed', setting: 'lever_days', says: 'Tier A or B with no touch of ours since.' },
  { key: 'replies_no_meeting', word: 'Replied, no meeting', setting: 'lever_reply_days', says: 'A reply with no meeting after it.' },
  { key: 'meetings_no_deal', word: 'Met, no proposal', setting: 'lever_deal_days', says: 'A first meeting with no proposal after it.' },
];
export const LEVER_KEYS = LEVERS.map(l => l.key);
export const LEVER_WORD = Object.fromEntries(LEVERS.map(l => [l.key, l.word]));
export const GAUGE_LEVER = { G1: 'replies_no_meeting', G3: 'new_ab_this_week', G6: 'meetings_no_deal' };
export const NOT_SET = 'not set';
const QUALIFIED = ['A', 'B'];
const la = iso => (iso ? laDateString(new Date(iso)) : null);
const md = d => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const daysWord = n => `${n} business day${n === 1 ? '' : 's'}`;

// rows = the card's last-week rows ({ measure, colour }); bottleneck = bottleneckOf's answer.
export function leverFor({ bottleneck = null, rows = [] }) {
  if (bottleneck && GAUGE_LEVER[bottleneck.key]) return GAUGE_LEVER[bottleneck.key];
  return rows.find(r => r.measure === 'replies')?.colour === 'red' ? 'qualified_not_emailed' : null;
}

// Pure. inputs = loadWeekInputs'; goal = { key: value } as typed. -> { lever key: { key, word, says, setting, days,
// unset, count, rows: [{ key, type, id, name, reason }] } }, rows in the order they should be worked (longest wait first).
export function buildLevers({ inputs, goal = {}, today }) {
  const { companies = [], qualItems = [] } = inputs;
  const byKey = new Map();
  for (const c of companies) { for (const a of c.aliases || [c.key]) byKey.set(a, c); if (c.name) byKey.set(normName(c.name), c); }
  const companyOf = i => byKey.get(i.key) || byKey.get(normName(i.name || '')) || null;
  const line = (c, name, key, reason, waited) => ({ key: c?.key || key, type: c?.id ? c.type : null, id: c?.id || null, name: c?.name || name, reason, waited });
  const untouchedSince = (c, day) => !c?.last_touch || c.last_touch < day;
  const out = {};
  const put = (lever, rows) => {
    const days = lever.setting ? goal[lever.setting] ?? null : 0, unset = lever.setting != null && days == null;
    const list = unset ? [] : rows(days).sort((a, b) => b.waited - a.waited || a.name.localeCompare(b.name)).map(({ waited, ...r }) => r);
    out[lever.key] = { key: lever.key, word: lever.word, says: lever.says, setting: lever.setting, days: unset ? null : days, unset, count: unset ? null : list.length, rows: list };
  };
  const now = inputs.tierRuns ? tierMoves(inputs.tierRuns, { fromDay: today }).now : new Map();
  const items = new Map(qualItems.map(i => [i.key, i]));

  put(LEVERS[0], () => (newQualified(inputs, mondayOf(today)) || []).map(f => {
    const c = companyOf(items.get(f.key) || { key: f.key, name: f.name }), day = la(f.at);
    return c?.client || !untouchedSince(c, day) ? null : line(c, f.name, f.key, `became tier ${f.track} ${md(day)} · not yet contacted`, businessDaysBetween(day, today));
  }).filter(Boolean));

  put(LEVERS[1], days => qualItems.filter(i => QUALIFIED.includes(itemTrack(i))).map(i => {
    const since = QUALIFIED.includes(now.get(i.key)?.track) ? now.get(i.key).since : i.computed_at, day = la(since);
    if (!day) return null;
    const c = companyOf(i), waited = businessDaysBetween(day, today);
    return waited <= days || c?.client || !untouchedSince(c, day) ? null : line(c, i.name || 'Unnamed company', i.key, `tier ${itemTrack(i)} since ${md(day)} · no touch in ${daysWord(waited)}`, waited);
  }).filter(Boolean));

  put(LEVERS[2], days => companies.filter(c => c.replied && c.evidence?.replied?.day && !c.meeting && !c.client).map(c => {
    const day = c.evidence.replied.day, waited = businessDaysBetween(day, today);
    return waited <= days ? null : line(c, c.name, c.key, `replied ${md(day)} · no meeting in ${daysWord(waited)}`, waited);
  }).filter(Boolean));

  put(LEVERS[3], days => firstMeetings(inputs, null, () => true).firsts.map(f => {
    const c = f.company, waited = businessDaysBetween(f.day, today);
    const moving = c.type !== 'partner' && !c.client && !c.verbal_yes && !SIDE_LANES.includes(c.stage) && compareStages('proposal_pilot', c.stage || 'target') === 'back';
    return !moving || waited <= days ? null : line(c, c.name, c.key, `first meeting ${md(f.day)} · no proposal in ${daysWord(waited)}`, waited);
  }).filter(Boolean));
  return out;
}
