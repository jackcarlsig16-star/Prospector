// audience-funnel-v1 - words the Funnel tab (browser) and the funnel email (server) must say the same way.
const num = n => Math.round(Number(n)).toLocaleString('en-US');

// An audience sum beside the companies it leaves out. a = { sum, companies, known, unknown }
export const audienceSum = (a, unit = 'employees') => (a.companies ? `${num(a.sum)}${unit ? ` ${unit}` : ''}${a.unknown ? ` · ${num(a.unknown)} unknown` : ''}` : '—');
// A STEP's audience: when the size is known for fewer than half the step's companies the sum would mislead, so the
// line says how many it is known for instead (design ruling 3: one rule, in code).
export const audienceWords = (a, unit = 'employees') => (a.companies && a.known * 2 < a.companies ? `audience known for ${num(a.known)} of ${num(a.companies)}` : audienceSum(a, unit));

// A row that can hold employers and partners (a constituency): each kind's number on its own, labelled, never added.
// row = { audience, partner_reach }
export const groupAudienceWords = row => [row.audience.companies ? audienceSum(row.audience, 'employees') : null, row.partner_reach.companies ? audienceSum(row.partner_reach, 'reach') : null].filter(Boolean).join(' + ') || '—';

// company-plan ruling 2: a client is a signed client. The ones not signed yet stand beside the Client count as one
// labelled number, never added to it - the same words on the tab, the flow tile, the email and the plan.
export const verbalYesWords = n => (n ? `+ ${num(n)} verbal yes` : '');
