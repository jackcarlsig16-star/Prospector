import { cleanText, hasPii } from '../sales/scrubText.js';
import { laDateString } from '../sales/laDate.js';
import { addDays, laMonday } from '../sales/goalsShared.js';
import { scopedBusinesses } from './registry.js';
import { toolsInScope } from './tools.js';

// scout-v4 S2 / S4 - what an ask is built from. prepare(): the workspaces in scope, their modules' glossary, name index
// and tools. parseAsk(): the HINTS the plan call gets beside the question - the companies it names (the name index),
// a member's first name, a time phrase, "my"; it decides no read (the keyword gate is retired: the planner model picks
// the tools). buildPack(): the planned tools' lines as one context pack, one line per row "[rN] fields", grouped under
// a SECTION line per tool, at most PACK_MAX chars shared evenly across the tools that returned rows. The openers map
// (D2) rides on every item. Core: names no workspace.
export const PACK_MAX = 12000; // REVISABLE (spec D1; kept by scout-v4 ruling 3)
const STOP = new Set(['show', 'me', 'my', 'mine', 'i', 'the', 'a', 'an', 'of', 'for', 'to', 'in', 'on', 'at', 'and', 'or', 'with', 'about', 'from', 'what', 'which', 'who', 'where', 'when', 'how', 'is', 'are', 'do', 'does', 'did', 'list', 'give', 'find', 'tell', 'all', 'any', 'please', 'scout', 'by', 'top', 'this', 'last', 'past', 'next', 'week', 'month', 'day', 'days', 'today', 'yesterday', 'tomorrow', 'they', 'them', 'their', 'our', 'we', 'have', 'has', 'had', 'be', 'been', 'it', 'its', 'that', 'these', 'those', 'us', 'not', 'never', 'no',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'plan', 'agenda', 'goal', 'goals', 'company', 'companies', 'people', 'person', 'email', 'emails', 'emailed', 'site', 'website', 'call', 'calls', 'deal', 'visited', 'visiting', 'hot', 'warm', 'cold', 'cool', 'best', 'most', 'went', 'quiet', 'owns', 'owner', 'write', 'compare', 'summarize']);

const NAME_LEAD = /\b(?:tell me about|what do we know about|notes on|intel on|brief (?:on|for)|whats up with|who owns|whose (?:is|are)|owners? of)\b|\bowner\s*\??\s*$/;

// The modules' vocabulary a tool argument may carry: source words (a rep's first name -> its source) and the members.
export function mergeVocab(parts) {
  const out = { sources: {}, members: [] };
  for (const v of parts.filter(Boolean)) {
    Object.assign(out.sources, v.sources || {});
    for (const m of v.members || []) if (m?.name && !out.members.some(x => x.id === m.id)) out.members.push({ id: m.id, name: m.name });
  }
  return out;
}

export function sinceOf(text, today) {
  const n = /\b(?:last|past)\s+(\d{1,3})\s+days?\b/.exec(text);
  if (n) return { since: addDays(today, -(Number(n[1]) - 1)), until: today, kind: `last ${n[1]} days` };
  const mon = laMonday(today);
  if (/\byesterday\b/.test(text)) return { since: addDays(today, -1), until: addDays(today, -1), kind: 'yesterday' };
  if (/\btomorrow\b/.test(text)) return { since: addDays(today, 1), until: addDays(today, 1), kind: 'tomorrow' };
  if (/\btoday\b|\bthis (?:morning|afternoon|evening)\b|\btonight\b/.test(text)) return { since: today, until: today, kind: 'today' };
  if (/\bnext week\b/.test(text)) return { since: addDays(mon, 7), until: addDays(mon, 13), kind: 'next week' };
  if (/\bthis week\b/.test(text)) return { since: mon, until: addDays(mon, 6), kind: 'this week' };
  if (/\blast week\b/.test(text)) return { since: addDays(mon, -7), until: addDays(mon, -1), kind: 'last week' };
  if (/\bthis month\b/.test(text)) return { since: `${today.slice(0, 7)}-01`, until: today, kind: 'this month' };
  if (/\blast month\b/.test(text)) { const first = `${today.slice(0, 7)}-01`; const prev = addDays(first, -1); return { since: `${prev.slice(0, 7)}-01`, until: prev, kind: 'last month' }; }
  const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], named = new RegExp(`\\b(${DOW.join('|')})\\b`).exec(text);
  // a weekday is the next one - today when today is that day ("a Monday plan" asked on a Monday is today's)
  if (named) { const d = addDays(today, (DOW.indexOf(named[1]) - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7); return { since: d, until: d, kind: named[1] }; }
  return null;
}

// -> { q, company: [names, at most 3], known: { name: index entry }, member: { id, name } | null, mine, since, until,
//      since_kind }. A company is a quoted name, or a 1-3 word run the name index knows (whatever its case; the longest
// run wins; a run of stop words or one holding a member's first name is never looked up). A company the site has seen
// but that has no record is a hint only when the question asks about it (a "tell me about" / "who owns" phrase, or the
// bare name): a visitor called like an everyday word never hijacks another question.
export function parseAsk(q, vocab, { today, names = null }) {
  const raw = String(q || '').trim();
  const text = raw.toLowerCase().replace(/['’]/g, '');
  const words = text.replace(/[^\p{L}\p{N}\s&.-]/gu, ' ').split(/\s+/).map(w => w.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean);
  const firstOf = m => String(m.name).trim().split(/\s+/)[0].toLowerCase();
  const firsts = new Map((vocab.members || []).flatMap(m => [[firstOf(m), m], [`${firstOf(m)}s`, m]]));
  const member = words.map(w => firsts.get(w)).find(Boolean) || null;
  const known = {}, company = [];
  const take = e => { if (e && !company.includes(e.name)) { company.push(e.name); known[e.name] = e; } };
  for (const m of raw.matchAll(/"([^"]{2,80})"|“([^”]{2,80})”/g)) { const typed = m[1] || m[2]; take(names?.find(typed) || { name: typed, type: 'typed' }); }
  const looked = [], consumed = new Set();
  if (names) for (let i = 0; i < words.length; i++) for (let n = Math.min(3, words.length - i); n >= 1; n--) {
    const gram = words.slice(i, i + n);
    if (gram.some(w => firsts.has(w)) || gram.every(w => STOP.has(w) || /^\d+$/.test(w))) continue;
    const e = names.find(gram.join(' '));
    if (e) { looked.push(e); gram.forEach(w => consumed.add(w)); i += n - 1; break; }
  }
  const about = NAME_LEAD.test(text) || (looked.length > 0 && words.every(w => STOP.has(w) || consumed.has(w)));
  for (const e of looked) if (e.type !== 'visitor' || about) take(e);
  const time = sinceOf(text, today);
  return { q: raw, company: company.slice(0, 3), known, member: member ? { id: member.id, name: firstOf(member)[0].toUpperCase() + firstOf(member).slice(1) } : null, mine: /\b(my|mine|i|ive|im)\b/.test(text), since: time?.since || null, until: time?.until || null, since_kind: time?.kind || null };
}

// -> { businesses, many, today, glossary, vocab, names, per: [{ b, m }], tools: Map }
export async function prepare(supabase, registry, { auth, scope, now = Date.now() }) {
  const businesses = await scopedBusinesses(supabase, auth, scope);
  const today = laDateString(new Date(now));
  const many = businesses.length > 1;
  const glossary = [], vocabParts = [], per = [], indexes = [];
  for (const b of businesses) for (const m of registry.modulesFor(b)) {
    vocabParts.push(m.vocabulary);
    if (m.nameIndex) indexes.push(await m.nameIndex(supabase, { businessId: b.id, today, now }));
    const g = m.glossary ? await m.glossary(supabase, { businessId: b.id, business: b, auth, today, now }) : null;
    if (g) { vocabParts.push(g.vocabulary); glossary.push(...(g.lines || []).map(l => (many ? `${b.name}: ${l}` : l))); }
    per.push({ b, m });
  }
  const first = (list, f) => { for (const i of list) { const e = f(i); if (e) return e; } return null; };
  const names = indexes.length ? { find: t => first(indexes, i => { const e = i.find(t); return e && e.type !== 'visitor' ? e : null; }) || first(indexes, i => i.find(t)), near: t => indexes.flatMap(i => i.near(t)).slice(0, 3) } : null;
  return { businesses, many, today, glossary: [...new Set(glossary)], vocab: mergeVocab(vocabParts), names, per, tools: toolsInScope(per) };
}

const refOf = (entity, id) => `${entity}:${id}`;
// Each record is cited by a short label [r1]…[rN] (numbered in the order it enters the pack) - a uuid token costs the
// model ~25 output tokens a record; the label maps back to the record here, never in the prompt. A SECTION line opens
// each tool's rows with its title and the filters already applied (F7: the title is the tool's own); it is not a
// record. results = tools.js runTool's. -> { parts, pack, lines, items: Map(label -> item), stats }
export function buildPack(results, registry, { many = false } = {}) {
  const items = new Map(), labels = new Map(), lines = [], rowsByEntity = {}, parts = [];
  let chars = 0, truncated = 0;
  // room is kept for each tool's own lines: its SECTION line (inside its share) and the line that counts what was cut
  const CUT_LINE = 90, HEAD_MAX = 300, empty = results.filter(r => !r.items.length).length;
  const budget = Math.floor((PACK_MAX - empty * HEAD_MAX) / (results.length - empty || 1)) - CUT_LINE;
  const push = line => { lines.push(line); chars += line.length + 1; };
  for (const [pi, r] of results.entries()) {
    const start = chars, partLabels = [], groups = [], seen = new Set();
    const filters = Object.keys(r.args || {}).length ? ` · filters ${JSON.stringify(r.args)}` : '';
    push(`SECTION ${r.title || r.name}${hasPii(filters) ? '' : filters}${r.items.length ? '' : r.needs_more ? ` · could not be read: ${r.needs_more.reason}` : ' · no rows'}`.slice(0, HEAD_MAX - 1));
    let cut = r.cut || 0;
    for (const { item, b } of r.items) {
      const entity = item.entity, id = String(item.id), body = item.text;
      const label = labels.get(refOf(entity, id)) || `r${labels.size + 1}`;
      const line = `[${label}] ${body}${many ? ` · workspace ${b.name}` : ''}`;
      if (seen.has(`${refOf(entity, id)}|${body}`)) continue;
      seen.add(`${refOf(entity, id)}|${body}`);
      if (chars - start + line.length + 1 > budget) { truncated += 1; cut += 1; continue; }
      push(line);
      rowsByEntity[entity] = (rowsByEntity[entity] || 0) + 1;
      if (!partLabels.includes(label)) partLabels.push(label);
      // an item may name its group (the agenda's Due · Late · Pinned …) - the answer's sections
      if (item.group) { const g = groups.find(x => x.title === item.group) || groups[groups.push({ title: item.group, labels: [] }) - 1]; if (!g.labels.includes(label)) g.labels.push(label); }
      if (!labels.has(refOf(entity, id))) {
        labels.set(refOf(entity, id), label);
        const open = registry.openerFor(entity);
        // the row's words are checked, not its ids (a uuid reads as a phone shape)
        const row = item.row && !hasPii([item.row.name, item.row.title, item.row.text, item.row.company?.name].filter(Boolean).join(' · ')) ? item.row : null;
        // a row's company / link ref opens through its own entity's opener (the client never builds a route)
        if (row) for (const ref of [row.company, row.link]) if (ref?.entity && ref.id) { const o = registry.openerFor(ref.entity); ref.open = o ? o(String(ref.id), ref) : null; }
        items.set(label, { entity, id, title: cleanText(String(item.title || body), 160), workspace_id: b.id, workspace_name: b.name, open: open ? open(id, item) : null, why: body, subtitle: item.subtitle && !hasPii(String(item.subtitle)) ? cleanText(String(item.subtitle), 160) : null, date: item.date || null, score: typeof item.score === 'number' ? item.score : null, ...(row ? { row } : {}), ...(item.quiet ? { quiet: true } : {}) });
      }
    }
    if (cut) push(`(${cut} more row${cut === 1 ? '' : 's'} of this read did not fit and ${cut === 1 ? 'is' : 'are'} not shown)`);
    parts.push({ index: pi, name: r.name, title: r.title || null, rule: r.rule || null, read: r.read, args: r.args || {}, labels: partLabels, groups: groups.length ? groups : null, count: r.total ?? partLabels.length, fill: r.fill || null, brief: r.brief || null, owner: r.owner || null, needs_more: r.needs_more || null, missing: r.missing || null });
  }
  return { parts, pack: lines.join('\n'), lines, items, stats: { tools: results.map(r => r.name).join('+') || 'none', parts: parts.length, rows_by_entity: rowsByEntity, reads: results.map(r => r.read), dropped_pii: results.reduce((n, r) => n + r.dropped_pii, 0), truncated, chars, lines: lines.length } };
}
