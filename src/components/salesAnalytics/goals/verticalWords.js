import { VERTICALS, VERTICAL_WORD } from '../../../constants/verticals';

// A record's vertical fact carries the workspace's own verticals (options) since owners-and-verticals-v1. A fact from a
// server that predates it carries none - the default set stands in for the minutes a deploy takes.
export const verticalOptions = fact => fact?.options || VERTICALS.map(v => ({ value: v, label: VERTICAL_WORD[v] }));
export const verticalWord = (fact, key) => (key === fact?.derived && fact.derived_word) || verticalOptions(fact).find(o => o.value === key)?.label || VERTICAL_WORD[key] || key;
