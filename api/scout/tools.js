import { cleanText, hasPii, stripLinks } from '../sales/scrubText.js';

// scout-v4 S1 - how a tool runs. The modules register their tools (registry.js); this file names no workspace and no
// read. For the plan call: the tools in scope, by name, as { name, description, input_schema } - the only prose the
// planner model sees about the data. For a planned call: the arguments are checked against the tool's own schema
// (an unknown key or a value outside its enum is dropped, a number is held inside its bounds), the tool runs in every
// workspace in scope that has it, and what comes back is trimmed HERE - the model never sees a raw body: at most
// TOOL_LINES items, each one line of LINE_MAX chars with links stripped (F8), a line that holds an address or a phone
// shape dropped and counted. F2: every READ a tool makes is held to READ_TIMEOUT_MS (readWithin - a module wraps its
// reads in it), and a whole tool to TOOL_TIMEOUT_MS (three reads' worth); a read or a tool past its time, or one that
// throws, returns needs_more, never a 500.
export const TOOL_LINES = 40, LINE_MAX = 700, READ_TIMEOUT_MS = 6000, TOOL_TIMEOUT_MS = 3 * READ_TIMEOUT_MS;
export const toolDeps = { readMs: READ_TIMEOUT_MS, timeoutMs: TOOL_TIMEOUT_MS };
export function readWithin(promise, what = 'read') {
  let timer;
  promise.catch(() => {});
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(`${what} timed out`), { timedOut: true })), toolDeps.readMs); })]).finally(() => clearTimeout(timer));
}
const UUID_G = /\/?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// A read line names the read and its counts - never a record id (scout-v3.1 C6).
export const publicRead = read => String(read || '').replace(UUID_G, '').replace(/ {2,}/g, ' ').trim();

// The text search over a module's own entities, as a tool. A module that registers entities and no tool of this name
// gets it from core, so every workspace has at least one read to plan; a module may register its own description and
// entity list over the same run.
export async function searchRecords(supabase, ctx, a) {
  const words = a.q.toLowerCase().split(/\s+/).filter(Boolean), want = a.entity || null;
  const tables = (ctx.entities || []).filter(e => (want ? e.entity === want : !e.gate || e.gate({ words, q: a.q })));
  const hits = await Promise.all(tables.map(async e => ({ e, rows: await e.search(supabase, { businessId: ctx.businessId, q: a.q, words, limit: want ? 25 : 8, today: ctx.today }) })));
  const found = hits.filter(h => h.rows.length);
  return { read: `search "${cleanText(a.q, 60)}" · ${found.map(h => `${h.e.entity} ${h.rows.length}`).join(' · ') || 'no hit'}`, items: found.flatMap(h => h.rows.map(r => ({ entity: h.e.entity, ...r }))) };
}
export const SEARCH_TOOL = { name: 'search_records', title: 'Search', description: "Text search by name or words across this workspace's records.", input_schema: { type: 'object', properties: { q: { type: 'string', description: 'The words to find.' } }, required: ['q'], additionalProperties: false }, run: searchRecords };

// per = [{ b: business, m: module }] -> Map(name -> { name, title, example, pill, rule, description, input_schema, runners: [{ b, m, tool }] })
export function toolsInScope(per) {
  const out = new Map();
  for (const { b, m } of per) for (const tool of m.tools?.length ? m.tools : m.entities?.length ? [SEARCH_TOOL] : []) {
    if (!out.has(tool.name)) out.set(tool.name, { name: tool.name, title: tool.title || null, example: tool.example || null, pill: tool.pill || null, rule: tool.rule || null, description: tool.description, input_schema: tool.input_schema, runners: [] });
    out.get(tool.name).runners.push({ b, m, tool });
  }
  return out;
}
export const toolDefs = tools => [...tools.values()].map(({ name, description, input_schema }) => ({ name, description, input_schema }));

// -> { args } | { error }. Never throws on what a model sent.
export function cleanArgs(schema, input) {
  const args = {}, src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  for (const [key, p] of Object.entries(schema?.properties || {})) {
    const v = src[key];
    if (v == null || v === '') continue;
    if (p.type === 'string') { const s = String(v).trim().slice(0, 160); if (s && (!p.enum || p.enum.includes(s))) args[key] = s; }
    else if (p.type === 'integer') { const n = Math.round(Number(v)); if (Number.isFinite(n)) args[key] = Math.min(p.maximum ?? n, Math.max(p.minimum ?? n, n)); }
    else if (p.type === 'boolean') { if (v === true || v === 'true') args[key] = true; else if (v === false || v === 'false') args[key] = false; }
  }
  const lacking = (schema?.required || []).find(k => args[k] == null);
  return lacking ? { error: `${lacking} is required` } : { args };
}

// One planned call -> { name, title, rule, args, read, items: [{ item, b }], total, needs_more, brief, owner, fill,
// missing, dropped_pii, cut, ms }. base = { auth, today, now, names, vocab, sharedFor(businessId) }.
export async function runTool(supabase, entry, input, base, { many = false, timeoutMs = toolDeps.timeoutMs } = {}) {
  const t0 = Date.now(), v = cleanArgs(entry.input_schema, input);
  const out = { name: entry.name, title: entry.title, rule: entry.rule, args: v.args || {}, read: entry.name, items: [], total: null, needs_more: null, brief: null, owner: null, fill: null, missing: null, dropped_pii: 0, cut: 0, ms: 0 };
  if (v.error) return { ...out, needs_more: { reason: v.error } };
  const work = (async () => { const parts = []; for (const { b, m, tool } of entry.runners) parts.push({ b, r: await tool.run(supabase, { ...base, businessId: b.id, business: b, entities: m.entities, shared: base.sharedFor(b.id) }, v.args) }); return parts; })();
  work.catch(() => {});
  let timer, parts;
  try { parts = await Promise.race([work, new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); })]); }
  catch (e) { console.error(`[scout/tool] ${entry.name}: ${e.message}`); return { ...out, ms: Date.now() - t0, needs_more: { reason: e.timedOut ? 'timed out' : 'could not be read' } }; }
  finally { clearTimeout(timer); }
  if (!parts) return { ...out, ms: Date.now() - t0, needs_more: { reason: 'timed out' } };
  const reads = [];
  for (const { b, r } of parts) {
    reads.push(many ? `${b.name}: ${r.read}` : r.read);
    for (const item of r.items || []) {
      const text = cleanText(stripLinks(String(item.text || [item.title, item.subtitle, item.date].filter(Boolean).join(' · '))), LINE_MAX);
      if (!text) continue;
      if (hasPii(text)) { out.dropped_pii += 1; continue; }
      if (out.items.length >= TOOL_LINES) { out.cut += 1; continue; }
      out.items.push({ item: { ...item, text }, b });
    }
    if (typeof r.total === 'number') out.total = (out.total || 0) + r.total;
    out.needs_more ||= r.needs_more || null;
    if (r.title) out.title = r.title;
    if (r.rule) out.rule = r.rule;
  }
  const one = parts.length === 1 ? parts[0].r : null;
  return { ...out, read: publicRead(reads.join(' + ')), brief: one?.brief || null, owner: one?.owner || null, fill: one?.fill || null, missing: one?.missing || null, ms: Date.now() - t0 };
}

// The Try chips (S3): the example phrasings of the tools the planner did NOT pick, nearest the question first (the
// words they share with the tool's example, title and description). Pure.
const SMALL = new Set(['the', 'and', 'for', 'our', 'what', 'who', 'which', 'with', 'that', 'this', 'are', 'have', 'you', 'show', 'give', 'tell', 'does', 'did', 'how', 'was', 'were', 'not', 'from', 'about']);
export function tryChips(q, tools, picked = [], n = 3) {
  const wordsOf = t => new Set((String(t || '').toLowerCase().replace(/['’]/g, '').match(/[a-z]{3,}/g) || []).filter(w => !SMALL.has(w)));
  const asked = wordsOf(q);
  return [...tools.values()].filter(t => t.example && !picked.includes(t.name))
    .map((t, at) => { const own = wordsOf(`${t.example} ${t.title || ''} ${t.description}`); return { example: t.example, at, hits: [...asked].filter(w => [...own].some(o => o === w || (w.length > 4 && o.startsWith(w.slice(0, 5))))).length }; })
    .filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits || a.at - b.at).slice(0, n).map(x => x.example);
}

// FIX scout-bar-v1 B5: the bar's empty-state pills = the asks of the tools in scope that declare one (tool.pill =
// { rank, text }), lowest rank first. A workspace without the tool has no pill for it. Pure.
export const emptyPills = (tools, n = 4) => [...tools.values()].filter(t => t.pill?.text).sort((a, b) => a.pill.rank - b.pill.rank).slice(0, n).map(t => t.pill.text);
