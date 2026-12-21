import { laDateString } from './laDate.js';
import { scrubAddresses, stripLinks } from './scrubText.js';
import { normName } from './normName.js';
import { normalizeLinkedinUrl } from '../lib/linkedinUrl.js';

// FIX linkedin-log-v1 L1 - a pasted LinkedIn thread, read by its SHAPE (no model, no network). LinkedIn's copy format,
// as plain text or with the page's list bullets and links kept ("* Tuesday", "[View Jack's profile](https://…)"):
//   <the other side's name, degree and headline - before the first day header, never read>
//   <day header: Today | Yesterday | Tuesday | Dec 12 | Dec 12, 2025>   (a later message of the same day has none)
//   <name> sent the following message(s) at <h:mm AM|PM>
//   View <name>'s profile            (a profile link sits here when the paste keeps links)
//   <name>  <h:mm AM|PM>
//   <reaction bullets: a bare "*", or "* " and an emoji>
//   <the message, one or more lines>
// parseThread(text, { usName, now }) -> { ok: true, turns: [{ who: 'us' | 'them', name, when, text }], them, profile }
//   | { ok: false, reason } (the Modal then offers the fields by hand). when = the day header + the time, LA, as UTC.
const HEAD = /^(.{2,80}?) sent the following messages? at (\d{1,2}):(\d{2})\s?([AP])\.?M\.?$/i;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_DAY = /^([a-z]{3})[a-z]*\.? (\d{1,2})(?:, (\d{4}))?$/i;
const TIME_ONLY = /^\d{1,2}:\d{2}\s?[AP]\.?M\.?$/i;
// What follows the name on its own line: pronouns or a degree in brackets, then the time.
const NAME_TAIL = /^\s*(?:\([^)]{1,30}\))?\s*(?:·\s*\w{1,4})?\s*\d{1,2}:\d{2}\s?[AP]\.?M\.?$/i;
const MD_LINK = /\[([^\]]*)\]\(([^)\s]+)\)/;
const PROFILE_URL = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)?linkedin\.com\/in\/[A-Za-z0-9_%.~-]+/i;
export const UNPARSABLE = "That doesn't read as a copied LinkedIn thread — fill in the fields instead.";
export const WHO_UNCLEAR = "Can't tell which side is ours in that thread — fill in the fields instead.";

const shift = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekdayOf = day => new Date(`${day}T12:00:00Z`).getUTCDay();

// A day header -> 'YYYY-MM-DD' (LA), or null when the line is not one. A weekday is the latest such day before today;
// a month and day with no year is the latest one not after today.
export function dayOf(line, today) {
  const s = String(line).trim().toLowerCase();
  if (s === 'today') return today;
  if (s === 'yesterday') return shift(today, -1);
  const wd = WEEKDAYS.indexOf(s);
  if (wd >= 0) return shift(today, -(((weekdayOf(today) - wd + 7) % 7) || 7));
  const m = MONTH_DAY.exec(s), month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (month < 0) return null;
  const pad = n => String(n).padStart(2, '0'), at = y => `${y}-${pad(month + 1)}-${pad(m[2])}`;
  if (Number(m[2]) < 1 || Number(m[2]) > 31) return null;
  if (m[3]) return at(m[3]);
  const year = Number(today.slice(0, 4));
  return at(year) <= today ? at(year) : at(year - 1);
}

// An LA wall-clock moment -> its UTC ISO string (the offset is read from Intl, so it is right on both sides of DST).
export function laMoment(day, hour = 12, minute = 0) {
  const [y, mo, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, d, hour, minute);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess)).map(p => [p.type, Number(p.value)]));
  const shown = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return new Date(guess + (guess - shown)).toISOString();
}

// A thread name against the member's own: the same name, or (a one-word display name) the same first name.
// What follows a comma is credentials ("…, SPHR, SHRM-SCP"), not the name.
const words = s => String(s || '').split(',')[0].toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^\p{L}\p{N}'-]+/u).filter(Boolean);
export const sameName = (a, b) => {
  if (normName(a) && normName(a) === normName(b)) return true;
  const x = words(a), y = words(b);
  return !!x.length && !!y.length && x[0] === y[0] && (x.length === 1 || y.length === 1 || x[x.length - 1] === y[y.length - 1]);
};

export function parseThread(text, { usName = '', now = new Date() } = {}) {
  const today = laDateString(now);
  const turns = [];
  let day = null, cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const bare = raw.replace(/\u00a0/g, ' ').trim();
    if (/^[*•-]\s*[^\p{L}\p{N}]{0,8}$/u.test(bare)) continue;
    const linked = MD_LINK.exec(bare);
    const line = bare.replace(/^[*•]\s+/, '').replace(new RegExp(MD_LINK.source, 'g'), '$1').trim();
    if (!line) { if (cur?.lines.length) cur.lines.push(''); continue; }
    const head = HEAD.exec(line);
    if (head) {
      const hour = (Number(head[2]) % 12) + (head[4].toUpperCase() === 'P' ? 12 : 0);
      cur = { name: head[1].trim(), day, hour, minute: Number(head[3]), lines: [], profile: null };
      turns.push(cur);
      continue;
    }
    const d = dayOf(line, today);
    if (d) { day = d; cur = null; continue; }
    if (!cur) continue;
    const link = PROFILE_URL.exec(linked ? linked[2] : line);
    const noise = /^view .{1,80}profile/i.test(line) || words(line).join(' ') === words(cur.name).join(' ') || TIME_ONLY.test(line)
      || (line.toLowerCase().startsWith(cur.name.toLowerCase()) && NAME_TAIL.test(line.slice(cur.name.length)));
    if (noise || (link && !linked && !cur.lines.length && line.replace(PROFILE_URL, '').trim().length < 3)) { if (link && !cur.profile) cur.profile = normalizeLinkedinUrl(link[0]); continue; }
    cur.lines.push(line);
  }
  const said = turns.map(t => ({ ...t, text: t.lines.join('\n').trim() })).filter(t => t.text);
  if (!said.length || said.some(t => !t.day)) return { ok: false, reason: UNPARSABLE };
  const names = [...new Map(said.map(t => [normName(t.name), t.name])).values()];
  const ours = names.filter(n => sameName(n, usName)), theirs = names.filter(n => !sameName(n, usName));
  if (theirs.length > 1 || ours.length > 1 || (!ours.length && names.length > 1)) return { ok: false, reason: WHO_UNCLEAR };
  const out = said.map(t => ({ who: sameName(t.name, usName) ? 'us' : 'them', name: t.name, when: laMoment(t.day, t.hour, t.minute), text: t.text }));
  return { ok: true, turns: out, them: theirs[0] || null, profile: said.find(t => !sameName(t.name, usName) && t.profile)?.profile || null };
}

// The fields by hand: [{ who, date: 'YYYY-MM-DD', note }] -> the same turns, each at noon LA on its date.
export function manualTurns(rows, { now = new Date() } = {}) {
  const today = laDateString(now);
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length || list.length > 20) return { ok: false, reason: 'Add at least one message' };
  const out = [];
  for (const r of list) {
    if (!['us', 'them'].includes(r?.who)) return { ok: false, reason: 'Say who sent each message' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') || Number.isNaN(Date.parse(`${r.date}T12:00:00Z`)) || r.date > today) return { ok: false, reason: 'Each message needs a date, today or earlier' };
    if (r.who === 'them' && !String(r.note || '').trim()) return { ok: false, reason: 'A reply needs a note' };
    out.push({ who: r.who, name: null, when: laMoment(r.date), text: String(r.note || '').trim() });
  }
  return { ok: true, turns: out, them: null, profile: null };
}

export const REPLY_CLASSES = ['positive', 'neutral', 'not_interested'];
export const REPLY_CLASS_WORD = { positive: 'Positive', neutral: 'Neutral', not_interested: 'Not interested' };
const NOT_INTERESTED = /\b(no,? thanks?|no thank you|not (right )?now|not interested|not at this time|not a (good )?fit|unsubscribe|remove me|stop (messaging|contacting)|we('ll| will) pass|going to pass)\b/i;
const POSITIVE = /\b(interested|schedule|dates?|availability|available|calendar|happy to|love to|let'?s (talk|chat|connect|meet)|set up (a )?(call|time|meeting)|sounds (good|great))\b/i;
// The class a reply starts with, by its words; a member can change it on the card.
export const classOf = text => (NOT_INTERESTED.test(text) ? 'not_interested' : POSITIVE.test(text) ? 'positive' : 'neutral');
const TIME_ASK = /\b(send|share|what|which|some|a few|any)\b.{0,40}\b(dates?|times?|availability)\b|\bwhen (are|would|can|could|works?|is)\b|\bavailab(le|ility)\b|\bcalendar\b|\bschedule\b/i;
export const asksForTime = text => TIME_ASK.test(text);

// The note a reply row keeps: the turn's words with links dropped, an address or a phone number replaced by
// "[removed]", any "@" left taken out (the column's CHECK refuses one), one line, at most 500 characters.
export const NOTE_MAX = 500;
export const noteOf = text => scrubAddresses(stripLinks(String(text || ''))).replace(/\[(?:email|number) removed\]/g, '[removed]').replace(/@/g, '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);

// The next working day after an LA date (Saturday and Sunday skipped).
export function nextBusinessDay(day) {
  let d = shift(day, 1);
  while ([0, 6].includes(weekdayOf(d))) d = shift(d, 1);
  return d;
}
