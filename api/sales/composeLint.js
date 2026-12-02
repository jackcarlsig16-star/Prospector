import { hasPii } from './scrubText.js';

// intent-score-v1 S7 - the HARD rules on a Write email draft, enforced in code on the model's draft AND on any pasted
// draft (POST goals/compose/lint). Pure: inputs are the draft, the Brief's lines (refs), the workspace rules row
// (sales_settings.compose_rules, defaults below) and the sender's first name. Every number in the draft must appear
// in a Brief line or in the proof points; every claim the model made must trace to a Brief ref.
export const DEFAULT_COMPOSE_RULES = {
  max_words: 150,
  ask_minutes: 15,
  proof_points: [],
  banned_claims: ['guarantee', 'guaranteed', 'best in class', 'best-in-class', 'industry leading', 'industry-leading', '#1', 'no risk', 'risk free', 'risk-free', 'free money', 'revolutionary', 'game changer', 'game-changer'],
};
// FIX claude-pack-dossier P3: a Brief research line carries this mark - background about them, never a number to cite.
export const RESEARCH_MARK = '(research — context, not a claim)';
const VISITS_LINE = /^visits \(page loads\) in 7 d: ([\d,]+)/, VISITORS_LINE = /^distinct visitors in 7 d: ([\d,]+)/;
const PEOPLE_WORDS = 'employees|people|staff|team members|colleagues'; // REVISABLE (P3)
const NUMBER = /\d[\d,]*(?:\.\d+)?%?/g;
const PRICING = /\$\s?\d|\b(?:per|a|each)\s+(?:month|user|employee|seat|year|head)\b|\bpricing\b|\bprice\b|\bdiscount\b/i;
const DASH = /[—–]/;
const words = s => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const norm = s => String(s || '').toLowerCase();
// Times of day and [placeholders] like [Tue 10am] are not facts; everything else with a digit must trace.
const NOT_FACTS = /\[[^\]]*\]|\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/gi;
export const refsOf = v => (Array.isArray(v) ? v : String(v || '').split(/[,\s;/&]+/)).map(x => String(x).trim().toUpperCase()).filter(x => /^[BC]\d+$/.test(x));
// follow-up F-1: a ref lives in the claims list, never in the draft. BODY_REF = a bracketed ref or list of refs
// ("(C3)", "(C1, C6)", "[B2]"), which the renderer strips; REF_TOKEN = a bare one, a ref only when it names a line.
const REF_ID = '[BC]\\d{1,3}';
export const BODY_REF = new RegExp(`[ \\t]*[(\\[]\\s*(?:[Rr]efs?:?\\s*)?${REF_ID}(?:\\s*[,;&/]\\s*${REF_ID})*\\s*[)\\]]`, 'g');
const REF_TOKEN = new RegExp(`(?<![\\w-])${REF_ID}(?![\\w-])`, 'g');
export const stripRefs = s => String(s || '').replace(BODY_REF, '');
// follow-up F-4: the minutes an ask row names ("a 20-minute call", "20 minutes") - null when it names none.
export const askMinutesOf = text => { const m = /(\d{1,3})[-\s]?min(?:ute)?s?\b/i.exec(String(text || '')); return m ? Number(m[1]) : null; };
// follow-up F-3: what a row tells the writer to say - 'Say "roughly 40x" in prose', 'say "free" or "zero cost"',
// "Always say X". -> one list of alternatives per note. A quoted phrase after "say" always counts; an unquoted one
// only after "Always say" (REVISABLE: "to say honestly whether" is prose, not a note). "Never say" is the banned list's.
const phrase = s => norm(s).replace(/\s+/g, ' ').trim().replace(/[.,!?;:]+$/, '');
export function usageNotes(text) {
  const t = String(text || ''), out = [];
  for (const m of t.matchAll(/\b(always\s+)?say\s+(?:only\s+|that\s+)?/gi)) {
    if (/\b(?:never|not|don[’']?t|cannot|can[’']?t)\s+$/i.test(t.slice(0, m.index))) continue;
    let rest = t.slice(m.index + m[0].length);
    const alts = [];
    for (let q; (q = /^(?:\s*,?\s*(?:or\s+)?)?["“]([^"”]+)["”]/.exec(rest));) { alts.push(phrase(q[1])); rest = rest.slice(q[0].length); }
    if (!alts.length && m[1]) alts.push(phrase(rest.split(/[.;([]|,\s|\s-\s|\bnot\b|\brather than\b|\binstead of\b/)[0]));
    if (alts.filter(Boolean).length) out.push(alts.filter(Boolean));
  }
  return out;
}
const numbersIn = s => (String(s || '').replace(NOT_FACTS, ' ').match(NUMBER) || []).map(n => n.replace(/,/g, ''));

export function mergeRules(row) {
  const r = row && typeof row === 'object' ? row : {};
  return {
    max_words: Number.isInteger(r.max_words) && r.max_words > 0 ? r.max_words : DEFAULT_COMPOSE_RULES.max_words,
    ask_minutes: Number.isInteger(r.ask_minutes) && r.ask_minutes > 0 ? r.ask_minutes : DEFAULT_COMPOSE_RULES.ask_minutes,
    proof_points: Array.isArray(r.proof_points) ? r.proof_points.map(String) : DEFAULT_COMPOSE_RULES.proof_points,
    banned_claims: Array.isArray(r.banned_claims) ? r.banned_claims.map(String) : DEFAULT_COMPOSE_RULES.banned_claims,
  };
}

// refs: [{ ref, text }] (the Brief lines); own: [{ ref, text }] (company-context-v1: our own lines, C1.. - a claim may
// cite one, but a number is only ours to cite from a proof point, which rides in rules.proof_points); claims:
// [{ claim, brief_ref }] from the model (optional for a pasted draft).
export function lintDraft({ subject, body, claims = [], refs = [], own = [], rules = DEFAULT_COMPOSE_RULES, signOff = null }) {
  const issues = [];
  const add = (rule, detail) => issues.push({ rule, detail });
  const text = `${subject || ''}\n${body || ''}`;
  if (!String(subject || '').trim()) add('subject_missing', 'The draft has no subject line');
  if (!String(body || '').trim()) add('body_missing', 'The draft has no body');
  const refIds = new Set([...refs, ...own].map(r => r.ref));
  const inBody = [...new Set([...(text.match(BODY_REF) || []).flatMap(m => m.match(/[BC]\d{1,3}/g)), ...(text.match(REF_TOKEN) || []).filter(r => refIds.has(r))])];
  if (inBody.length) add('ref_in_body', `${inBody.join(', ')} ${inBody.length === 1 ? 'is' : 'are'} written in the draft - a ref belongs in the claims list, never in the email`);
  const facts = stripRefs(body).replace(REF_TOKEN, r => (refIds.has(r) ? ' ' : r));
  const said = norm(text).replace(/\s+/g, ' ');
  const citedOwn = new Set((Array.isArray(claims) ? claims : []).flatMap(c => refsOf(c?.brief_ref)));
  for (const line of own.filter(l => citedOwn.has(l.ref))) for (const alts of usageNotes(line.text)) if (!alts.some(a => said.includes(a))) add('usage_note_missed', `${line.ref} says to say "${alts.join('" or "')}" - the draft does not`);
  // A claim may cite several lines ("B13, B14" or ["B13", "B14"]); every one it cites must be a Brief line.
  for (const c of Array.isArray(claims) ? claims : []) {
    const cited = refsOf(c?.brief_ref);
    const missing = cited.filter(r => !refIds.has(r));
    if (!c || !cited.length || missing.length) add('claim_unmatched', `"${String(c?.claim || '').slice(0, 120)}" does not trace to a Brief line${missing.length ? ` (${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in the Brief${missing.some(r => r[0] === 'C') ? ' or our own lines' : ''})` : ''}`);
  }
  const known = new Set([...refs.flatMap(r => numbersIn(r.text)), ...rules.proof_points.flatMap(numbersIn), ...numbersIn(rules.ask), ...(rules.ask_minutes ? [String(rules.ask_minutes)] : [])]);
  for (const n of new Set(numbersIn(facts))) if (!known.has(n) && !known.has(n.replace(/%$/, ''))) add('number_unverified', `${n} is not in the Brief or the proof points`);
  // P3: a visits count is page loads, never people; a number only a research line holds is not ours to claim.
  const numsOf = test => new Set(refs.filter(r => test(String(r.text || ''))).flatMap(r => numbersIn(r.text)));
  const countOf = line => new Set(refs.map(r => line.exec(String(r.text || ''))?.[1]).filter(Boolean).map(n => n.replace(/,/g, '')));
  const visitors = countOf(VISITORS_LINE);
  for (const n of countOf(VISITS_LINE)) {
    if (visitors.has(n)) continue;
    const shown = n.replace(/\B(?=(\d{3})+(?!\d))/g, ',?');
    if (new RegExp(`(?<![\\d,.])${shown}\\s+(?!(?:visits?|page|times|sessions?)\\b)(?:[\\w'-]+\\s+){0,2}(?:${PEOPLE_WORDS})\\b`, 'i').test(String(body || ''))) add('visits_as_people', `${n} is a count of visits (page loads), not people - say "${n} visits"`);
  }
  const elsewhere = new Set([...refs.filter(r => !String(r.text || '').includes(RESEARCH_MARK)).flatMap(r => numbersIn(r.text)), ...rules.proof_points.flatMap(numbersIn), ...numbersIn(rules.ask), ...(rules.ask_minutes ? [String(rules.ask_minutes)] : [])]);
  for (const n of numsOf(t => t.includes(RESEARCH_MARK))) if (new Set(numbersIn(facts)).has(n) && !elsewhere.has(n)) add('research_number', `${n} comes from a research line - context about them, not a claim to make`);
  for (const b of rules.banned_claims) if (b && norm(text).includes(norm(b))) add('banned_claim', `"${b}" is on the banned list`);
  if (PRICING.test(text)) add('pricing', 'No pricing in a first email');
  if (DASH.test(text)) add('dash', 'Use hyphens, not em or en dashes');
  if (signOff) {
    const last = String(body || '').trim().split('\n').map(l => l.trim()).filter(Boolean).pop() || '';
    if (norm(last).replace(/[,.!]/g, '') !== norm(signOff)) add('sign_off', `Sign off with your first name alone on the last line ("${signOff}")`);
  }
  const n = words(body);
  if (n > rules.max_words) add('length', `${n} words - the cap is ${rules.max_words}`);
  if (hasPii(text)) add('address', 'An email address or phone number is in the draft');
  return { ok: issues.length === 0, issues, words: n };
}
