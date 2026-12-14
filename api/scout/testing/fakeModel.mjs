// A stand-in for callAnthropic in Scout's tests: the plan call (it carries `tools`) answers with tool_use blocks, the
// answer call with text. plan = one round's calls, or one list per round: [{ name, input }] | [[…], […]] | (args, round) => […];
// answer = a string | (args) => string. -> the fake, with .calls (every call's arguments), .plans and .answers.
export function fakeModel({ plan = [], answer = 'ok', usage = { input_tokens: 1000, output_tokens: 100 } } = {}) {
  const calls = [];
  const rounds = typeof plan === 'function' ? null : Array.isArray(plan[0]) ? plan : [plan];
  const fake = async args => {
    calls.push(args);
    if (args.supabase && args.callType) await args.supabase.from('business_anthropic_usage').insert({ business_id: args.businessId || null, call_type: args.callType, input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, model: args.model, user_id: args.userId || null, cost_usd: 0.001, ...(args.usageExtra || {}) });
    if (args.tools) {
      const round = calls.filter(c => c.tools).length - 1;
      const picked = rounds ? rounds[round] || [] : plan(args, round);
      return { content: picked.map((c, i) => ({ type: 'tool_use', id: `tu_${round}_${i}`, name: c.name, input: c.input || {} })), usage, stop_reason: 'tool_use' };
    }
    return { content: [{ type: 'text', text: typeof answer === 'function' ? answer(args) : answer }], usage, stop_reason: 'end_turn' };
  };
  Object.defineProperties(fake, { calls: { value: calls }, plans: { get: () => calls.filter(c => c.tools) }, answers: { get: () => calls.filter(c => !c.tools) } });
  return fake;
}
