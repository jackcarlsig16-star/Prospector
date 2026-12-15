import { normName } from '../lib/normName.js';

// app-shell-v2 Q6 / Q7 - the two rules of the header's one field, pure (the browser and the server tests read this file).
// Q6 (FIX scout-bar-v1 B2 / B3): what the field holds is a QUESTION - Enter asks Scout, with no Ask Scout row and no
// "no match" line - when it runs to three or more words, starts with a question word, or ends with "?". One or two
// other words are a search (a name).
export const QUESTION_WORDS = ['who', 'what', 'which', 'how', 'when', 'why', 'where', 'should', 'find', 'show', 'list', 'compare', 'summarize', 'tell', 'give', 'are', 'is', 'do', 'does', 'can'];
const firstWord = text => (text.split(/\s+/)[0] || '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z']/g, '');

export function isQuestion(input) {
  const text = String(input || '').trim();
  if (!text) return false;
  if (text.endsWith('?')) return true;
  const first = firstWord(text);
  if (QUESTION_WORDS.includes(first) || first === "what's" || first === 'whats') return true;
  return text.split(/\s+/).length >= 3;
}

// FIX scout-bar-v1 choice 1: what is typed is a NAME when it is a found company's name (as normName reads both) or
// opens exactly one found company's name. Enter then opens that record whatever the word count, and the question rule
// above applies only when no name matches. rows = the found company rows ({ title }).
export function nameMatch(input, rows = []) {
  const key = normName(input);
  if (!key) return null;
  const named = rows.map(row => ({ row, key: normName(row.title) })).filter(x => x.key);
  const exact = named.find(x => x.key === key);
  if (exact) return exact.row;
  const opens = named.filter(x => x.key.startsWith(key));
  return opens.length === 1 ? opens[0].row : null;
}

// Q7: an answer stays in the panel when it is a brief of one record or one sentence / number with no rows - the ask
// route came back with 0 sections, or 1 section holding at most 1 row. A list, a confirm card, a draft or a follow-up
// opens the Scout window (app-shell-v2 W1) on the day's thread.
export function staysInPanel(answer) {
  if (!answer || answer.offer || answer.plan || answer.draft || answer.resolved) return false;
  const sections = answer.sections || [];
  if (sections.length === 0) return true;
  return sections.length === 1 && (sections[0].rows || []).length <= 1;
}
