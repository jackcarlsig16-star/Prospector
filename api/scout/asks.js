import { cleanText, hasPii } from '../sales/scrubText.js';

// scout-v4 S5 - every ask Scout planned is kept: who asked, in which workspace, the question, the plan (tools +
// arguments), the tools that ran, the rows read, the tokens and cost of the plan and answer calls together, and the
// answer as shown. The guard the context lines pass runs here first: the question and the answer are cleaned of
// addresses and phones, and a text that still holds one is not stored at all. The row is the ask's own log - a failed
// insert never fails the ask. Retention (ruling i): on each stored ask, that workspace's asks older than its
// scout_asks_retention_days are deleted (the page-events pattern; an ask across every workspace has no settings row
// and keeps the default).
export const ASKS_TABLE = 'sales_scout_asks';
export const RETENTION_DAYS_DEFAULT = 90;
const WITHHELD = '[not stored: it held an address or a phone number]';
// A YYYY-MM-DD date followed by a count ("by 2026-12-17 (59)") reads as a phone shape (F1); a date is never a number.
export const textHasPii = s => hasPii(String(s || '').replace(/(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])/g, ' date '));
const safe = (text, max) => { const t = cleanText(String(text || ''), max); return textHasPii(t) ? WITHHELD : t; };
// the answer is stored as shown (line breaks kept): one that holds an address or a phone is not stored at all
const safeAnswer = text => { const t = String(text || '').slice(0, 8000); return textHasPii(t) ? WITHHELD : t; };

export async function storeAsk(supabase, { businessId = null, userId, question, plan, toolsRun, rowsIn, tokensIn, tokensOut, tokensCached, costUsd, answer, modelPlan, modelAnswer, now = Date.now() }) {
  try {
    const planJson = plan && !textHasPii(JSON.stringify(plan)) ? plan : null;
    const { data, error } = await supabase.from(ASKS_TABLE).insert({ business_id: businessId, user_id: userId, asked_at: new Date(now).toISOString(), question: safe(question, 500) || WITHHELD, plan_json: planJson, tools_run: toolsRun || [], rows_in: rowsIn ?? null, tokens_in: tokensIn ?? null, tokens_out: tokensOut ?? null, tokens_cached: tokensCached ?? null, cost_usd: costUsd == null ? null : Number(costUsd.toFixed(6)), answer_md: answer == null ? null : safeAnswer(answer), model_plan: modelPlan || null, model_answer: modelAnswer || null }).select('id');
    if (error) throw new Error(error.message);
    await sweepAsks(supabase, { businessId, now });
    return data?.[0]?.id || null;
  } catch (e) { console.warn('[scout/asks] not stored:', e.message); return null; }
}

export async function sweepAsks(supabase, { businessId = null, now = Date.now() }) {
  const kept = businessId ? (await supabase.from('sales_settings').select('scout_asks_retention_days').eq('business_id', businessId).maybeSingle()).data?.scout_asks_retention_days : null;
  const days = Number.isInteger(kept) && kept >= 1 ? kept : RETENTION_DAYS_DEFAULT;
  const old = supabase.from(ASKS_TABLE).delete().lt('asked_at', new Date(now - days * 86400000).toISOString());
  const { error } = await (businessId ? old.eq('business_id', businessId) : old.is('business_id', null)).select('id');
  if (error) throw new Error(error.message);
  return days;
}
