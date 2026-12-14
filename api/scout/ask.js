import { MODELS, estimateCostUsd, inputTokens } from '../../src/config/models.js';
import { hasPii, cleanText } from '../sales/scrubText.js';
import { laDateString } from '../sales/laDate.js';
import { laStartOfDayMs } from '../sales/goalsShared.js';
import { scoutDeps, getScoutSupabase } from './registry.js';
import { prepare, parseAsk, buildPack } from './retrieve.js';
import { planAndRun, planSystem, planMessage } from './plan.js';
import { tryChips } from './tools.js';
import { storeAsk, textHasPii } from './asks.js';
import { cancelPlans } from './actions.js';
import { resolveFollowUp, resolvedLine } from './followUp.js';

// scout-v4 Stage 1 - POST /api/scout/ask { q, scope, thread?, rows?, focus? } -> { answer_md, summary, sections, items,
// usage, read_line, context_stats }. Two model calls: the PLAN call (plan.js, MODELS.FAST) picks 1-3 of the modules'
// tools and the server runs them; the ANSWER call (MODELS.STANDARD, max_tokens MAX_TOKENS, thinking off, callType
// 'scout_ask' -> the usage row with the plan beside the cost) writes from their rows under a SERVER system prompt. The
// model cites records as [rN] labels; the server resolves them to items (unknown labels dropped) and appends the
// "Read:" line itself. The answer is checked for an address or a phone shape: one that trips is withheld. DAILY_CAP
// asks per user per LA day -> 429. Every planned ask is stored (asks.js).
export const DAILY_CAP = 40; // REVISABLE (spec D4)
export const MAX_TOKENS = 1200;
export const LIST_MAX = 15; // records named in the prose; the rest ride in the table (Jack, Stage 3)
export const CALL_TYPE = 'scout_ask';
export const Q_MAX = 500, THREAD_MAX = 6, TURN_MAX = 2000, ACTIONS_MAX = 5;
export const ROWS_MAX = 200, CANDIDATES_MAX = 8;
export const SYSTEM = [
  'You are Scout, the assistant inside Prospector, a sales workspace. You answer questions about the user\'s own records.',
  // FIX scout-generative G2: generative, grounded - the facts are the context's, the thinking is Scout's.
  'Every FACT (a record, a number, a date, a name) comes only from the CONTEXT lines in the user message and is cited; your reasoning, grouping, ordering and recommendations are yours: say them plainly, as judgement, not as fact. Each context line is one record: a label like [r1] followed by its fields.',
  // scout-v4 S2: the context is what the planned reads returned, one SECTION per read.
  'The context is grouped under SECTION lines, one per read. A SECTION line is not a record and has no label; the filters it names are already applied to its rows, so every row under it passed them.',
  // G3: judgement is marked
  'A recommendation line starts with "I\'d" or "Suggestion:" so the reader can tell it from a read fact. Never state a number or a date that is not written in a context line.',
  'When the user says "show me" or asks for a list, reply with a short list, one line per record, each named and cited with its label. Cite a record whenever you rely on it.',
  `List at most ${LIST_MAX} records in the prose; when more match, end with one line "+ n more (in the table): " followed by the remaining labels only, like "+ 3 more (in the table): [r16] [r17] [r18]".`,
  'Sort as asked (date, score, heat) and say which sort you used. Otherwise keep the context\'s order.',
  'Never invent a record, a number, a date or a contact detail. Email addresses and phone numbers are never in the context; never guess one.',
  // scout-v4 Q6: never a shrug, never a guess.
  'When the context does not hold a part of what was asked (a line says something is not on file, or a read could not be made), say that in ONE line, then answer from the rows that are there. Never answer by proxy: one field never stands in for another (a stage is not "emailed", being absent from a list is not "quiet"). Never direct the user to a screen, page, view, chip or filter.',
  // scout-v4 S3 / F1: the read line is the server's.
  'Do not list or summarise what was read: the server prints that line under your answer.',
  // G1: the agenda's synthesis
  'When a context line starts with "AGENDA", answer with a synthesis: a short ordered plan by day for the days that line names (like "Monday: ..."), or by theme when nothing is dated; then one line on the goals; then the three things you would push first and why, each citing its rows. If that line says there is no calendar read, say once that meetings are not included. Take a weekday only from a line that writes it. Do not list every row: the rows are shown under the answer in their sections.',
  'Plain prose or bullets. No headings. No em dashes or en dashes: use a comma or a colon instead.',
  // scout-v3 S3: the rows are shown as a table under the answer, so the prose never restates them.
  'Name each record once. Never write "---". Do not add a "Records" list: the cited records are shown as rows.',
  // scout-v4 F4: a label is a citation, never a word.
  'Write a record\'s name in your own sentence and put its label right after the first mention, like "Hilton [r3] is at contacted". The reader never sees a label: never use one in place of a name, and cite each record once.',
  // app-shell-v2 W3: a cited to-do or call is shown as a row with its whole text.
  'A cited to-do or call is shown to the user as a row with its full text. In the prose refer to it in a few words and cite it; add only what its text does not already say (its due date, its owner, its steps).',
  // scout-v4 F6
  'A line that says "finished to-do, done" is finished work: never an open to-do and never a next step.',
  // scout-v4 F9 (R12)
  'A count of page views is called page views, never visits: it does not count individuals.',
  // fathom-notes-v1 F-10: call notes no member has accepted yet are marked in the context.
  'A context line marked "unreviewed" comes from call notes nobody has accepted yet: write "(unreviewed)" next to anything you take from it. An unreviewed note is still read in full.',
].join('\n');
const TOKEN = /\[(r\d+)\]/g;
export const askDeps = { callAnthropic: null, now: () => Date.now() };

export async function asksToday(supabase, userId, now = Date.now()) {
  const since = new Date(laStartOfDayMs(laDateString(new Date(now)))).toISOString();
  const { count, error } = await supabase.from('business_anthropic_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('call_type', CALL_TYPE).gte('created_at', since);
  if (error) throw new Error(error.message);
  return count || 0;
}

// The model's text -> { answer_md, items }. scout-v4 F4: a label is a citation - it picks which records are shown as
// rows and leaves the prose, where the model wrote the name (or its own few words for a to-do or a call). The record's
// title is printed in a label's place only where the label is standing in for it - the title is nowhere in the answer,
// and either the label OPENS a line, list item or clause ("- [r4]: due Friday", "Monday: [r3] is due", "[r1], [r2]
// and [r3]"), or the record has a NAME (a company, a person - not a to-do's or a call's whole text) and the words just
// before the label do not already name it. A sentence-like title after any words is a citation and just goes: printing
// it there is what garbled the prose ("the six undated to-dos <six titles>"). What a dropped label leaves behind
// ("()", a doubled comma) goes with it. Unknown labels are dropped. The "+ n more (in the table):
// [r16] …" line keeps its words; its labels join the items (the table) but not the prose.
const MORE = /^(\s*\+\s*\d+\s+more\s*\(in the table\))\s*:?\s*(.*)$/im;
const CITED = '\u0001', OPENS = new RegExp(`(?:^|[.:;!?])(?:\\s|[-*•>]|\\d+[.)]|\\*\\*|__|${CITED}|[,&]|\\band\\b|\\bor\\b)*$`, 'i');
const NAME_WORD = /[a-z0-9]{3,}/g, PLAIN = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'has', 'have', 'are', 'was', 'their']);
const hasName = it => !it.row?.text && !String(it.title).includes(' · ') && String(it.title).trim().split(/\s+/).length <= 6;
export function resolveRefs(text, items) {
  const used = new Map();
  const more = MORE.exec(text);
  const body = more ? text.replace(MORE, '$1') : text;
  const plain = body.replace(TOKEN, '').toLowerCase();
  const answer = body.replace(TOKEN, (m, label, at) => {
    const it = items.get(label);
    if (!it) return '';
    if (!used.has(label)) used.set(label, it);
    // a quiet row (the agenda's window line, a goal line, a read's head line) is a fact to cite, not a name to say
    if (it.quiet) return '';
    const title = String(it.title || '');
    if (!title || plain.includes(title.toLowerCase())) return '';
    const before = body.slice(body.lastIndexOf('\n', at - 1) + 1, at);
    if (OPENS.test(before.replace(TOKEN, CITED))) return title;
    if (!hasName(it)) return '';
    const near = (before.replace(TOKEN, ' ').toLowerCase().match(NAME_WORD) || []).slice(-8), own = new Set(title.toLowerCase().match(NAME_WORD) || []);
    return near.some(w => own.has(w) && !PLAIN.has(w)) ? '' : title;
  }).replace(/\([ \t]*\)/g, '').replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').replace(/ +([,.;:)])/g, '$1').replace(/\( +/g, '(').replace(/,(?:[ \t]*,)+/g, ',').replace(/,([.;:])/g, '$1');
  const once = onceEach(answer, [...used.values()].map(it => it.title));
  return { answer_md: onceText(once, [...used.values()].filter(it => it.row?.text)).trim(), items: withMore(more, items, used) };
}
// app-shell-v2 W3 post-pass: a record whose title IS its text (a to-do) was cited and then said again in other words
// ("<the to-do> Ask Brad for 15 minutes, due Oct 8") - the clauses after the title that only repeat the record's own
// words go; what the title does not say (due, owner, steps) stays.
const WORDS = /[a-z0-9']+/g, CLAUSE = /(?=[,;:.]\s|\s[-·]\s)/, FACT = /^\W*(due|overdue|no date|mine|unassigned|another owner|open|\d+\s*\/\s*\d+)\b/i;
export function onceText(text, records) {
  let out = text;
  for (const rec of records) {
    const own = new Set(String(rec.row.text).toLowerCase().match(WORDS) || []);
    if (!rec.title || own.size < 3) continue;
    out = out.split('\n').map(line => {
      const at = line.indexOf(rec.title);
      if (at < 0) return line;
      const wrap = /^(\*\*|__)?/.exec(line.slice(at + rec.title.length))[0];
      const cut = at + rec.title.length + wrap.length;
      const clauses = line.slice(cut).split(CLAUSE);
      const echo = c => { const w = c.toLowerCase().match(WORDS) || []; return w.length > 0 && !FACT.test(c) && w.filter(x => own.has(x)).length >= Math.ceil(w.length * 0.8); };
      let i = 0;
      while (i < clauses.length && echo(clauses[i])) i += 1;
      return i ? `${line.slice(0, cut)}${clauses.slice(i).join('')}` : line;
    }).join('\n');
  }
  return out;
}
const withMore = (more, items, used) => { for (const [, label] of (more?.[2] || '').matchAll(TOKEN)) { const it = items.get(label); if (it && !used.has(label)) used.set(label, it); } return [...used.values()]; };
// C6 post-pass: the model wrote the name and then cited it ("Dana Mayer [r1]" -> "Dana Mayer Dana Mayer") - the name
// stays once, with whatever wrapped the first one (bold, a list dash).
export function onceEach(text, titles) {
  let out = text;
  for (const t of [...new Set(titles)].filter(x => x && x.length > 2).sort((a, b) => b.length - a.length)) {
    const e = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(\\*\\*|__)?${e}(\\*\\*|__)?[ \\t]*[:,(\\-–·]?[ \\t]*\\(?${e}\\)?`, 'g'), (m, a = '', b = '') => `${a}${t}${b}`);
  }
  return out;
}

// app-shell-v2 W3 (scout-v3 S3, enforced): a list of records whose title IS their text (to-dos) is shown as its rows,
// so the summary keeps what the model said about the list and drops the lines that only say a row again (and the
// "+ n more" line - the rows carry the count). answer_md keeps them: it is the thread's memory, not the screen.
export function withoutRowLines(text, rows) {
  const titles = rows.filter(r => r.row?.text).map(r => r.title);
  if (titles.length < 2) return text;
  const said = line => { const l = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^(\*\*|__)/, ''); return titles.some(t => l.startsWith(t)); };
  const out = text.split('\n').filter(line => !said(line) && !/^\s*\+\s*\d+\s+more\s*\(in the table\)/i.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return out || 'Listed below.';
}

// The model's text + the context's parts (one per planned tool) -> { summary, sections: [{ title, count, total, rule,
// read, rows, line, brief }] } and the flat answer_md / items the thread keeps. A tool whose rows come grouped (the
// agenda) shows every group as its own section, cited or not (G1). Any other tool is one section holding the records
// the answer cited from it, in the order cited (a record two tools read sits in the first); a tool the answer cited
// nothing from has no section. F7: a section's title is its tool's own.
export function sectioned(text, ctx) {
  const r = resolveRefs(text, ctx.items);
  const labelOf = new Map([...ctx.items.entries()].map(([label, it]) => [it, label]));
  const meta = p => ({ title: p.title, count: p.count, rule: p.rule, read: p.read, brief: p.brief, ...(p.fill ? { fill: p.fill } : {}) });
  const taken = new Set(), sections = [];
  for (const p of ctx.parts) {
    if (p.groups) {
      for (const g of p.groups) { const rows = g.labels.map(l => ctx.items.get(l)).filter(Boolean); rows.forEach(it => taken.add(it)); sections.push({ ...meta(p), title: g.title, brief: null, count: Math.min(rows.length, LIST_MAX), total: rows.length, rows: rows.slice(0, LIST_MAX), line: null }); }
      continue;
    }
    const rows = r.items.filter(it => !it.quiet && !taken.has(it) && p.labels.includes(labelOf.get(it)));
    rows.forEach(it => taken.add(it));
    if (rows.length || p.brief) sections.push({ ...meta(p), count: rows.length, total: Math.max(p.count, rows.length), rows, line: null });
  }
  const shown = [...new Map(sections.flatMap(x => x.rows).map(it => [`${it.entity}:${it.id}`, it])).values()];
  const list = sections.length === 1 && !ctx.parts.some(p => p.groups);
  return { answer_md: r.answer_md, summary: list ? withoutRowLines(r.answer_md, sections[0].rows) : r.answer_md, items: shown, sections };
}

// FIX scout-generative G3 - the never-invent guard, in code: every number in the shown answer must be written in a
// context line (or in the question). A date's parts count ("Nov 30" needs a 30 in the context, 2026-11-30 has one);
// leading zeros and thousands commas are ignored. A small bare count (0-12, no %, no $, not a date's day) is the
// model's own counting of the rows it cites and passes. -> the numbers that trace to nothing ([] = clean).
const NUM = /\$?\d(?:[\d,]*\d)?(?:\.\d+)?\s?%?/g, MONTH_BEFORE = /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+$/i;
const plainNum = n => n.replace(/[$,%\s]/g, '').replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
export function unsourcedNumbers(answer, sources) {
  const known = new Set(sources.flatMap(s => String(s || '').match(NUM) || []).map(plainNum));
  const out = [];
  for (const m of String(answer || '').matchAll(NUM)) {
    const raw = m[0].trim(), n = plainNum(raw);
    if (!n || known.has(n)) continue;
    const small = /^\d+$/.test(n) && Number(n) <= 12 && !/[$%]/.test(raw) && !MONTH_BEFORE.test(answer.slice(Math.max(0, m.index - 12), m.index));
    if (!small && !out.includes(raw)) out.push(raw);
  }
  return out;
}

export function validateAsk(body = {}) {
  const q = typeof body.q === 'string' ? body.q.trim() : '';
  if (q.length < 2) return { error: 'q is required' };
  if (q.length > Q_MAX) return { error: `q is too long (max ${Q_MAX} characters)` };
  const thread = Array.isArray(body.thread) ? body.thread.slice(-THREAD_MAX) : [];
  if (!thread.every(t => t && ['user', 'assistant'].includes(t.role) && typeof t.content === 'string' && (t.actions === undefined || (Array.isArray(t.actions) && t.actions.every(a => typeof a === 'string'))))) return { error: 'thread must be [{ role: user|assistant, content, actions? }]' };
  const scope = body.scope === 'all' ? 'all' : typeof body.scope === 'string' && body.scope ? body.scope : null;
  // D11: an action is a sub-line of the answer it acted on ("→ assigned 3 to Ana · undone"), never its own turn.
  const withActions = t => [cleanText(t.content, TURN_MAX), ...(t.actions || []).slice(-ACTIONS_MAX).map(a => `→ ${cleanText(a, 200)}`)].join('\n');
  // scout-v3.1 C1: the rows of the answer on screen (every section, in display order), so a follow-up can point at them.
  const rowsOf = list => (Array.isArray(list) ? list : []).slice(0, ROWS_MAX).filter(r => r && typeof r.entity === 'string' && r.id != null).map(r => ({ key: `${r.entity}:${r.id}`, entity: r.entity, id: String(r.id), title: cleanText(String(r.title || ''), 160), company: r.company && typeof r.company === 'object' && r.company.name ? { type: r.company.type || null, id: r.company.id || null, name: cleanText(String(r.company.name), 160) } : null }));
  const rows = rowsOf(body.rows);
  // C8: the record(s) the conversation is narrowed to - what a pronoun means while the focus chip is up
  const focus = rowsOf(body.focus).slice(0, 10);
  return { q, thread: thread.map(t => ({ role: t.role, content: withActions(t) })), scope, rows, focus };
}

// C1: what the follow-up points at. -> null (not a follow-up) | { cant } | { rows, line, company? }.
export function followUpOf(q, rows, focus = []) {
  let r = resolveFollowUp(q, rows, { ask: true });
  // a pronoun means the focused record(s) while there is a focus; ordinals and names still read the rows on screen
  if (focus.length && (r.pronoun || r.how === 'none')) { const f = resolveFollowUp(q, focus, { ask: true }); if (f.pronoun && f.rows.length) r = f; }
  if (r.how === 'none') return null;
  if (!rows.length) return ['ordinal', 'one'].includes(r.how) ? { cant: 'Ask for a list first, then point at a row, like "the second one".' } : null;
  if (r.ambiguous) return { cant: 'Which one? Say it like "the second one" or use a name.', candidates: r.candidates.slice(0, CANDIDATES_MAX).map(c => ({ key: c.key, entity: c.entity, id: c.id, title: r.company ? c.company.name : c.title, ...(c.company?.name && !r.company ? { sub: c.company.name } : {}) })) };
  if (!r.rows.length) return r.how === 'ordinal' ? { cant: `The last answer has ${rows.length} row${rows.length === 1 ? '' : 's'}; that one is not among them.` } : null;
  return { rows: r.rows, line: resolvedLine(r), phrase: r.phrase, ...(r.company ? { company: true } : {}) };
}

// FIX scout-company-lookup S3 - a "who owns <x>" ask on one record: the server's own first sentence (never the
// model's) and, when nobody owns it, the offer of the assign verb's card on that row. `restated` matches a model
// answer that opens by saying the same thing again (seen live), so the owner is said once.
// -> null | { line, item, restated, offer }
const OWNER_ASK = /\bwho owns\b|\bwhose (?:is|are)\b|\bowners? of\b|(?<!\bno )\bowner\s*\??\s*$/;
export function ownerLead(q, ctx) {
  if (!OWNER_ASK.test(String(q || '').toLowerCase().replace(/['’]/g, ''))) return null;
  const briefs = ctx.parts.filter(p => p.brief && p.owner), p = briefs.length === 1 ? briefs[0] : null, o = p?.owner || null;
  const item = o ? [...ctx.items.values()].find(i => i.entity === p.brief.entity && String(i.id) === String(p.brief.id)) : null;
  if (!item) return null;
  const line = o.name ? `${o.title} is owned by ${o.name}${o.assigned ? ` · assigned ${o.assigned}` : ''}.` : `${o.title} has no owner — assign it?`;
  return hasPii(line) ? null : { line, item, restated: new RegExp(`^\\s*(?:\\*\\*)?${o.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\*\\*)? (?:is (?:currently )?(?:owned by|unassigned)|has no (?:assigned )?owner)[^.\\n]*\\.\\s*`, 'i'), offer: o.name ? null : { verb: 'assign', key: `${item.entity}:${item.id}`, label: 'Assign' } };
}

// S3 / F1: what was read, said by the server under the answer - the tools' titles and row counts, never a date or an id.
export const readLine = parts => (parts.length ? `Read: ${parts.map(p => `${p.title || p.name} (${p.labels.length ? `${p.labels.length} row${p.labels.length === 1 ? '' : 's'}` : p.needs_more ? p.needs_more.reason : 'no rows'})`).join(' · ')}` : 'Read: nothing');
const sumUsage = list => list.reduce((t, u) => ({ input_tokens: t.input_tokens + u.input_tokens, cached_tokens: t.cached_tokens + u.cached_tokens, output_tokens: t.output_tokens + u.output_tokens, cost_usd: t.cost_usd + (u.cost_usd || 0) }), { input_tokens: 0, cached_tokens: 0, output_tokens: 0, cost_usd: 0 });

export async function ask(supabase, registry, { auth, body, now = askDeps.now() }) {
  const v = validateAsk(body);
  if (v.error) return { status: 400, body: { error: v.error } };
  const scope = v.scope || auth.roles.keys().next().value || 'all';
  if (scope !== 'all' && !auth.isPlatformOwner && !auth.roles.has(scope)) return { status: 403, body: { error: 'You are not in that workspace' } };
  const n = await asksToday(supabase, auth.user.id, now);
  if (n >= DAILY_CAP) return { status: 429, body: { error: `Scout has answered ${DAILY_CAP} questions for you today. It opens again tomorrow.`, cap: DAILY_CAP, used: n } };
  cancelPlans(auth.user.id); // S1: a new ask cancels an open confirm card
  const follow = followUpOf(v.q, v.rows, v.focus);
  const plainBody = (text, extra = {}) => ({ answer_md: text, summary: text, sections: [], items: [], usage: null, withheld: false, scope, cap: { used: n, max: DAILY_CAP }, ...extra });
  // nothing to point at (or more than one candidate): said plainly, no model call, no ask counted
  if (follow?.cant) return { status: 200, body: plainBody(follow.cant, { cant: { reason: follow.cant, ...(follow.candidates ? { candidates: follow.candidates } : {}) } }) };
  let pre;
  try { pre = await prepare(supabase, registry, { auth, scope, now }); }
  catch (e) { if (e.status) return { status: e.status, body: { error: e.message } }; throw e; }
  if (!pre.tools.size) return { status: 200, body: plainBody('Scout has nothing it can read in this workspace yet.') };
  if (!askDeps.callAnthropic) askDeps.callAnthropic = (await import('../businesses/shared.js')).callAnthropic;
  const hints = parseAsk(v.q, pre.vocab, { today: pre.today, names: pre.names });
  const shared = new Map(), businessId = scope === 'all' ? null : scope, userId = auth.user.id;
  const base = { auth, today: pre.today, now, names: pre.names, vocab: pre.vocab, sharedFor: id => shared.get(id) || shared.set(id, {}).get(id) };
  const planned = await planAndRun(supabase, { callAnthropic: askDeps.callAnthropic, tools: pre.tools, system: planSystem(pre.glossary), message: planMessage({ q: v.q, thread: v.thread, hints, today: pre.today, asker: String(auth.user.name || '').trim().split(/\s+/)[0] || null, follow }), base, many: pre.many, businessId, userId });
  const ctx = buildPack(planned.results, registry, { many: pre.many });
  const stats = { ...ctx.stats, plan: planned.plan, rounds: planned.rounds, tool_ms: planned.results.map(r => r.ms), workspaces: [...new Set(pre.per.map(p => p.b.name))] };
  const hintsOut = { mine: hints.mine, member: hints.member?.name || null, since: hints.since, until: hints.until, since_kind: hints.since_kind, sort: null, company: hints.company };
  const planUsage = sumUsage(planned.usage);
  const keep = (answer, usage, modelAnswer = null) => storeAsk(supabase, { businessId, userId, question: v.q, plan: planned.plan, toolsRun: planned.tools_run, rowsIn: ctx.lines.filter(l => l.startsWith('[')).length, tokensIn: usage.input_tokens, tokensOut: usage.output_tokens, tokensCached: usage.cached_tokens, costUsd: usage.cost_usd, answer, modelPlan: MODELS.FAST, modelAnswer, now });
  // FIX scout-company-lookup S4: the one name asked for is on no record -> said plainly, with the visits or a near
  // name; no answer call and no ask counted (the plan call is the only cost).
  const miss = ctx.parts.length === 1 ? ctx.parts[0].missing : null;
  if (miss) {
    const lead = OWNER_ASK.test(v.q.toLowerCase()) ? 'who owns' : 'tell me about';
    const cant = { ...miss, ...(miss.candidates ? { candidates: miss.candidates.map(c => ({ ...c, ask: `${lead} "${c.title}"` })) } : {}) };
    const ask_id = await keep(miss.reason, planUsage);
    return { status: 200, body: plainBody(miss.reason, { cant, usage: { ...planUsage, plan: planUsage, plan_calls: planned.usage.length }, context_stats: stats, ask: hintsOut, ask_id }) };
  }
  const lead = ownerLead(v.q, ctx);
  const system = `${SYSTEM}\n\nToday is ${laDateString(new Date(now))} (Pacific).${pre.glossary.length ? `\n\nHouse vocabulary:\n${pre.glossary.map(l => `- ${l}`).join('\n')}` : ''}`;
  const user = `${v.q}${follow ? `\n\nThis is a follow-up on the last answer: ${follow.line}. Answer about ${follow.rows.length === 1 ? 'that record' : 'those records'} only.` : ''}${lead ? `\n\nThe answer already opens with the owner ("${lead.line}"); do not restate who owns it.` : ''}\n\nCONTEXT (${ctx.lines.length} lines${ctx.stats.truncated ? `, ${ctx.stats.truncated} more cut by the size cap` : ''}):\n${ctx.pack || '(nothing was read)'}`;
  const messages = [...v.thread.filter((t, i) => !(i === 0 && t.role === 'assistant')), { role: 'user', content: user }];
  const data = await askDeps.callAnthropic({ system, messages, max_tokens: MAX_TOKENS, thinking: false, model: MODELS.STANDARD, supabase, businessId, userId, callType: CALL_TYPE, timeoutMs: 60000, usageExtra: { plan_json: planned.plan, tools_run: planned.tools_run } });
  const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').replace(/[—–]/g, '-');
  // Checked after the [rN] labels leave the prose (the shown text).
  let { answer_md, items, summary, sections } = sectioned(text, ctx);
  const withheld = textHasPii(answer_md) || hasPii(JSON.stringify(sections.map(x => [x.line, x.rows.map(r => [r.title, r.subtitle])])));
  if (withheld) { answer_md = 'Answer withheld: it contained an address or phone number.'; summary = answer_md; items = []; sections = []; }
  // C1: the summary says what the follow-up was read as ("the second one → Meagan Earl, Cloudflare").
  else if (follow) { summary = `${follow.line}. ${summary}`; answer_md = `${follow.line}. ${answer_md}`; }
  // S3: the owner is the first sentence; the record rides as a row even when the model cited nothing, so the assign
  // card has a row to act on.
  if (lead && !withheld) {
    summary = `${lead.line} ${summary.replace(lead.restated, '')}`.trim(); answer_md = `${lead.line} ${answer_md.replace(lead.restated, '')}`.trim();
    if (!items.some(i => i.entity === lead.item.entity && String(i.id) === String(lead.item.id))) {
      items = [lead.item, ...items];
      const sec = sections.find(x => x.brief && x.brief.entity === lead.item.entity && String(x.brief.id) === String(lead.item.id)) || sections[0];
      if (sec) { sec.rows = [lead.item, ...sec.rows]; sec.count = sec.rows.length; sec.total = Math.max(sec.total, sec.count); }
    }
  }
  // G3: a number the context never held is named under the answer (the answer stays - the reader sees which to doubt).
  // F3: the glossary is in the prompt, so its numbers are sourced.
  const unverified = withheld ? [] : unsourcedNumbers(answer_md, [...ctx.lines.map(l => l.replace(/^\[r\d+\] /, '')), ...pre.glossary, ...[...ctx.items.values()].map(i => i.title), v.q, laDateString(new Date(now)), lead?.line, follow?.line]);
  if (unverified.length) { const note = `Check: ${unverified.join(', ')} ${unverified.length === 1 ? 'is' : 'are'} not in what Scout read.`; summary = `${summary}\n\n${note}`; answer_md = `${answer_md}\n\n${note}`; }
  // S3: a weak answer (under 25 words, or a planned read that returned nothing) offers the nearest reads not planned
  const weak = !withheld && (answer_md.split(/\s+/).filter(Boolean).length < 25 || ctx.parts.some(p => !p.labels.length));
  const chips = weak ? tryChips(v.q, pre.tools, planned.tools_run) : [];
  const read_line = readLine(ctx.parts);
  if (!withheld) { summary = `${summary}\n\n${read_line}`; answer_md = `${answer_md}\n\n${read_line}`; }
  const answerUsage = { input_tokens: data.usage ? inputTokens(data.usage) : 0, cached_tokens: data.usage?.cache_read_input_tokens || 0, output_tokens: data.usage?.output_tokens || 0, cost_usd: data.usage ? estimateCostUsd(MODELS.STANDARD, data.usage) : 0 };
  const total = sumUsage([planUsage, answerUsage]);
  const ask_id = await keep(answer_md, total, MODELS.STANDARD);
  console.log(`[scout/ask] tools=${stats.tools} rounds=${planned.rounds} lines=${ctx.lines.length} tokens=${total.input_tokens}/${total.output_tokens} cached=${total.cached_tokens} user=${String(userId).slice(0, 8)}`);
  return { status: 200, body: { answer_md, summary, sections, items, read_line, usage: { ...total, plan: planUsage, plan_calls: planned.usage.length, answer: answerUsage }, withheld, ...(lead?.offer && !withheld ? { offer: lead.offer } : {}), ...(unverified.length ? { unverified } : {}), ...(chips.length ? { try: chips } : {}), ...(follow && !withheld ? { resolved: { phrase: follow.phrase, line: follow.line, rows: follow.rows.map(r => ({ entity: r.entity, id: r.id, title: r.title })) } } : {}), ask: hintsOut, ask_id, context_stats: stats, scope, cap: { used: n + 1, max: DAILY_CAP } } };
}

export async function askRoute(req, res) {
  try {
    const r = await ask(await getScoutSupabase(), scoutDeps.registry(), { auth: req.auth, body: req.body || {} });
    res.status(r.status).json(r.body);
  } catch (e) { res.status(500).json({ error: e.message }); }
}
