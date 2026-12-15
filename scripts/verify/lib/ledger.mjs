// The paid-call ledger: a key is asked ONCE, ever. A re-run skips it; a call past the cap is never made.
// The key is written to the file BEFORE the call, so an ask that fails or dies mid-flight is not re-sent either.
//   const ledger = openLedger('.screenshots/<spec>/ledger.json', { cap: 4 });
//   const r = await ledger.ask('pill: who visited', () => clickAndWait());   -> { asked: true, value } | { skipped: true } | { capped: true }
//   console.log(ledger.line(await ledger.spent(svc, { userId, callTypes: ['scout_ask'] })));
//     -> "paid: 4/4 · $0.0893 · ledger skips 0"
import fs from 'fs';
import path from 'path';

export function openLedger(file, { cap }) {
  if (!Number.isInteger(cap) || cap < 0) throw new Error('openLedger: cap is the HARD cap on paid calls (an integer)');
  const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { started_at: new Date().toISOString(), asked: [] };
  let skips = 0;
  const keep = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(state, null, 1)); };
  return {
    cap,
    startedAt: state.started_at,
    get asked() { return state.asked.length; },
    get skips() { return skips; },
    has: key => state.asked.includes(key),
    async ask(key, call) {
      if (state.asked.includes(key)) { skips++; return { skipped: true }; }
      if (state.asked.length >= cap) return { capped: true };
      state.asked.push(key); keep();
      return { asked: true, value: await call() };
    },
    // The usage rows this ledger's asks wrote (business_anthropic_usage since the ledger began): the real count and $.
    async spent(svc, { userId, callTypes }) {
      const { data, error } = await svc.from('business_anthropic_usage').select('call_type, cost_usd').eq('user_id', userId).in('call_type', callTypes).gte('created_at', state.started_at);
      if (error) throw new Error(error.message);
      return { calls: data.length, usd: data.reduce((n, r) => n + Number(r.cost_usd || 0), 0) };
    },
    line: (spent = null) => `paid: ${state.asked.length}/${cap} · ${spent ? `$${spent.usd.toFixed(4)}` : '$0'} · ledger skips ${skips}`,
  };
}
