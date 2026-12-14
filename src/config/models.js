// Central model configuration for all Claude API calls in Prospector.
// To swap a model: change it here, rebuild. No other files need to change.

export const MODELS = {
  // High reasoning — used for complex analysis (DealTimeline, ActionItems deliverables)
  REASONING: 'claude-opus-4-8',

  // Standard — used for most panels (Pre-Call, Intel Q&A, Morning Brief, Comms)
  STANDARD: 'claude-sonnet-4-6',

  // Fast/cheap — used for high-frequency or simple tasks (NS copy, email gen, assay scoring)
  FAST: 'claude-haiku-4-5-20251001',
};

// USD per million tokens, Anthropic list price (checked 2026-10-07; cache rates 2026-12-14). Logged
// cost is an estimate from these; the Anthropic console is the real bill.
// A prompt-cache read is billed at 0.1x the input price and a 5-minute cache write at 1.25x.
const CACHE_READ = 0.1, CACHE_WRITE = 1.25;
const PRICES = {
  'claude-opus-4-8': { input: 5, output: 25 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-haiku-4-5-20251001': { input: 1, output: 5 },
};
export const cachedInputPrice = model => (PRICES[model] ? { read: PRICES[model].input * CACHE_READ, write: PRICES[model].input * CACHE_WRITE } : null);

// With caching on, usage.input_tokens is the uncached part only: the tokens read from and written to the cache ride in
// their own fields, at their own rates.
export const inputTokens = usage => (usage?.input_tokens || 0) + (usage?.cache_read_input_tokens || 0) + (usage?.cache_creation_input_tokens || 0);
export function estimateCostUsd(model, usage) {
  const p = PRICES[model];
  if (!p || !usage) return null;
  return ((usage.input_tokens || 0) * p.input + (usage.cache_read_input_tokens || 0) * p.input * CACHE_READ + (usage.cache_creation_input_tokens || 0) * p.input * CACHE_WRITE + (usage.output_tokens || 0) * p.output) / 1e6;
}
