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

// Q7: an answer stays in the panel when it is a brief of one record or one sentence / number with no rows - the ask
// route came back with 0 sections, or 1 section holding at most 1 row. A list, a confirm card, a draft or a follow-up
// opens the Scout window (app-shell-v2 W1) on the day's thread.
export function staysInPanel(answer) {
  if (!answer || answer.offer || answer.plan || answer.draft || answer.resolved) return false;
  const sections = answer.sections || [];
  if (sections.length === 0) return true;
  return sections.length === 1 && (sections[0].rows || []).length <= 1;
}
