import { MODELS, estimateCostUsd, inputTokens } from '../../src/config/models.js';
import { cleanText } from '../sales/scrubText.js';
import { toolDefs, runTool } from './tools.js';

// scout-v4 S2 (ruling Q9) - THE PLAN CALL. One round on MODELS.FAST: the question, the hints and the tools in scope go
// in, 1-3 tool calls come out (tool_choice any); the server runs them in parallel and the answer call reads their rows.
// A SECOND round runs only when a tool came back with needs_more naming the tool to call next (find_company ->
// company_brief); never a third. The fixed prefix - the tools and the system prompt with the glossary - is sent with
// prompt caching on (the date and the hints ride in the user message, after the breakpoint). The planner model sees
// reads only: a tool name that is not in the map is dropped, so no verb can be planned.
export const PLAN_CALL_TYPE = 'scout_plan';
export const PLAN_MAX_TOKENS = 300, PLAN_TOOLS_MAX = 3, PLAN_ROUNDS_MAX = 2, PLAN_TIMEOUT_MS = 30000;
export const PLAN_SYSTEM = [
  'You plan the reads for Scout, the assistant inside Prospector, a sales workspace. You never answer the question: you call the tools whose rows will answer it. Another step writes the answer from those rows.',
  `Call 1 to ${PLAN_TOOLS_MAX} tools in ONE turn, in parallel. Fewer is better: every tool's rows share one small context, so a second tool halves the first one's room.`,
  'Pick the most specific tool. When the question is exactly a composed tool\'s join (visitors we never emailed, pinned companies gone quiet, partners of a category we have not touched, best performing campaign or angle), call that tool and not the general one.',
  'A company named in the question -> company_brief with that name. "The X deal" is the record X. Two companies to compare -> company_brief twice. A person named -> person. A name you are unsure of -> search_records.',
  'owner: "me" ONLY when the question says "I", "my" or "mine"; a member\'s first name -> owner with that name; "our", "we", "us", "the team" or no owner word -> leave owner out (the whole team is read).',
  'Today, this week, next week, a weekday, "what should I do", a plan for someone -> agenda, with from and to as dates (a week is Monday to Sunday).',
  'People, prospects, contacts, leads and "who" as a person -> people. Companies, accounts and targets -> top_targets, scores or visitors. A list of tasks or to-dos -> open_todos (agenda is for a plan over days).',
  'Who to email or reach out to -> people (by heat); add top_targets when the question is about companies or targets. Writing to someone at a company (a follow-up, an email to a person there) -> company_brief and people with that company.',
  'A KIND of partner or company (benefits brokers, PEOs, marketplaces, carriers, consultants) is a partner category: not touched / have not reached -> partners_by_category_untouched; otherwise scores with partner_category. Never search_records for a kind of company.',
  'What was said, agreed or decided on a call -> call_notes (calls_log has titles and status only). A person or a company named with the call ("what did Sam and I agree") goes in term.',
  'search_records is the last resort: only for words no other tool can filter by.',
  'A count in the question ("5", "top 3") goes in limit. Use a filter argument instead of asking for a long list.',
  'When a part of the question has no tool (a city, a location, anything not on file), still call the nearest tool for the rest: the answer says what is not on file.',
  'Only these tools exist and they only read. Never invent a tool or an argument.',
].join('\n');

// The fixed, cacheable half of the request: the system prompt + the house glossary, with the breakpoint on it (the
// tools render before the system prompt, so one breakpoint caches both).
export const planSystem = glossary => [{ type: 'text', text: `${PLAN_SYSTEM}${glossary.length ? `\n\nHouse vocabulary:\n${glossary.map(l => `- ${l}`).join('\n')}` : ''}`, cache_control: { type: 'ephemeral' } }];

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function hintLines(hints, { today, asker = null, follow = null }) {
  return [
    `Today is ${DOW[new Date(`${today}T12:00:00Z`).getUTCDay()]} ${today} (Pacific).`,
    hints.mine && asker ? `The question says "I" or "my": that is ${asker} (owner "me").` : hints.mine ? 'The question says "I" or "my".' : null,
    hints.company.length ? `Companies named: ${hints.company.map(n => `${n}${hints.known[n]?.type === 'visitor' ? ' (seen on the site, no record)' : hints.known[n]?.type === 'typed' ? ' (as typed, not in the name index)' : ''}`).join('; ')}.` : null,
    hints.member ? `Member named: ${hints.member.name}.` : null,
    hints.since ? `Time phrase "${hints.since_kind}": ${hints.since}${hints.until && hints.until !== hints.since ? ` to ${hints.until}` : ''}.` : null,
    follow ? `This is a follow-up on the last answer, about: ${follow.rows.slice(0, 10).map(r => `${r.title} (${r.entity}${r.company?.name ? `, ${r.company.name}` : ''})`).join('; ')}.` : null,
  ].filter(Boolean);
}
export function planMessage({ q, thread = [], hints, today, asker, follow }) {
  const turns = thread.slice(-6).map(t => `${t.role === 'user' ? 'Asked' : 'Answered'}: ${cleanText(t.content, t.role === 'user' ? 200 : 400)}`);
  return [...hintLines(hints, { today, asker, follow }), ...(turns.length ? ['', 'Earlier in this conversation:', ...turns] : []), '', `Question: ${q}`].join('\n');
}

const usageOf = (model, u) => ({ model, input_tokens: u ? inputTokens(u) : 0, cached_tokens: u?.cache_read_input_tokens || 0, cache_write_tokens: u?.cache_creation_input_tokens || 0, output_tokens: u?.output_tokens || 0, cost_usd: u ? estimateCostUsd(model, u) : 0 });
const key = c => `${c.name}:${JSON.stringify(c.input || {})}`;
const resultLine = r => `${r.read} · ${r.items.length} row${r.items.length === 1 ? '' : 's'}${r.needs_more ? ` · needs more: ${r.needs_more.reason}${r.needs_more.next ? ` - call ${r.needs_more.next} next` : ''}` : ''}`;

// -> { results: [runTool's], plan: [{ round, tool, args }], tools_run: [names], usage: [per plan call], rounds }
export async function planAndRun(supabase, { callAnthropic, tools, system, message, base, many = false, businessId = null, userId = null }) {
  const defs = toolDefs(tools), messages = [{ role: 'user', content: message }];
  const results = [], plan = [], usage = [], ran = new Set();
  let rounds = 0;
  while (rounds < PLAN_ROUNDS_MAX) {
    rounds += 1;
    const data = await callAnthropic({ system, messages, tools: defs, tool_choice: { type: 'any' }, max_tokens: PLAN_MAX_TOKENS, thinking: false, model: MODELS.FAST, supabase, businessId, userId, callType: PLAN_CALL_TYPE, timeoutMs: PLAN_TIMEOUT_MS });
    usage.push(usageOf(MODELS.FAST, data.usage));
    const asked = (data.content || []).filter(c => c.type === 'tool_use');
    const calls = [];
    for (const c of asked) if (calls.length < PLAN_TOOLS_MAX && tools.has(c.name) && !ran.has(key(c))) { ran.add(key(c)); calls.push(c); }
    const round = await Promise.all(calls.map(c => runTool(supabase, tools.get(c.name), c.input, base, { many })));
    round.forEach(r => { results.push(r); plan.push({ round: rounds, tool: r.name, args: r.args }); });
    if (rounds >= PLAN_ROUNDS_MAX || !round.some(r => r.needs_more?.next && tools.has(r.needs_more.next))) break;
    const said = new Map(calls.map((c, i) => [c.id, resultLine(round[i])]));
    messages.push({ role: 'assistant', content: asked }, { role: 'user', content: asked.map(c => ({ type: 'tool_result', tool_use_id: c.id, content: said.get(c.id) || 'not run' })) });
  }
  return { results, plan, tools_run: results.map(r => r.name), usage, rounds };
}
