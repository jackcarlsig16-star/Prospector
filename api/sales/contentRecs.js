import { familyGroups, VERDICT_WORD } from './campaignMath.js';
import { segmentOf, KIND_WORD } from './companyContext.js';

// owners-and-verticals-v1 V6 - "Content for me": rules over stored rows, each with its reason. No model, nothing
// stored, nothing dismissed. Two rules (rulings 1700, option b):
//   C1  a vertical the member LEADS that has a live or draft campaign and no active proof point, angle or objection
//       filed to that vertical in the company context
//   C2  a campaign the member owns whose verdict is Stop or rewrite - one row per family (the newest such version);
//       its brief = the vertical as Prospector counts it + the family's best version's shape + the stored objections
//       a draft for that vertical is handed (the vertical's, its kind's, All)
export const CONTENT_RULES = ['C1', 'C2'];
export const CONTENT_RULE_WORD = { C1: 'A vertical with a campaign and no context of its own', C2: 'A campaign to stop or rewrite' };
export const CONTENT_KINDS = ['proof_point', 'angle', 'objection'];
const n = v => Number(v || 0).toLocaleString('en-US');
const plural = (count, one, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;
const shapeWords = c => [c.shape?.steps ? plural(c.shape.steps, 'step') : null, c.shape?.days_between_steps != null ? `${plural(c.shape.days_between_steps, 'day')} between steps` : null, c.angle ? `angle: ${c.angle}` : null].filter(Boolean).join(' · ') || 'no shape read yet';
const measure = c => (c.metrics ? `${plural(c.metrics.replies.n, 'reply', 'replies')} from ${plural(c.metrics.people, 'person', 'people')} ${c.metrics.partial ? 'on held rows' : 'emailed'}` : 'no send yet');
const factLine = f => (f ? `${f.word} as Prospector counts it: ${plural(f.companies, 'company', 'companies')} · ${n(f.approached)} approached · ${n(f.untouched)} not yet approached` : null);

// leads: [{ key, label }] the verticals the member leads · campaigns / drafts: the workspace's (the list's rows) ·
// mine: the member's campaigns · context: sales_company_context rows · facts: verticalFacts · kinds: vertical key -> kind.
export function contentRecommendations({ leads = [], campaigns = [], drafts = [], mine = [], context = [], facts = [], kinds = {} } = {}) {
  const active = context.filter(r => r.status === 'active'), filed = (segment, kind) => active.filter(r => segmentOf(r.segment) === segment && r.kind === kind);
  const fact = key => facts.find(f => f.vertical === key) || null, rows = [];
  for (const v of leads) {
    const live = campaigns.filter(c => c.vertical === v.key && c.status === 'live'), draft = drafts.filter(d => d.vertical === v.key);
    const own = CONTENT_KINDS.map(k => filed(v.key, k).length);
    if (!(live.length + draft.length) || own.some(Boolean)) continue;
    const shared = [kinds[v.key], 'all'].filter(Boolean), sharedCount = k => active.filter(r => shared.includes(segmentOf(r.segment)) && r.kind === k).length;
    const why = `${v.label} has ${[live.length ? plural(live.length, 'live campaign') : null, draft.length ? plural(draft.length, 'draft') : null].filter(Boolean).join(' and ')}, and no proof point, angle or objection is filed to ${v.label}.`;
    rows.push({ rule: 'C1', rule_word: CONTENT_RULE_WORD.C1, key: `C1:${v.key}`, vertical: v.key, vertical_word: v.label, segment: v.key, suggestion: `Write the ${v.label} context (0 proof points stored)`, why,
      sources: { campaigns: [...live, ...draft].map(c => c.name), context: Object.fromEntries(CONTENT_KINDS.map((k, i) => [k, own[i]])) },
      brief: [`Context brief - the ${v.label} context`, '', `Why (rule C1: ${CONTENT_RULE_WORD.C1}): ${why}`,
        `Campaigns that would read it: ${[...live.map(c => `“${c.name}” (live)`), ...draft.map(c => `“${c.name}” (draft)`)].join(' · ')}`,
        factLine(fact(v.key)),
        `What a ${v.label} draft is handed today, from the rows filed wider: ${CONTENT_KINDS.map(k => `${plural(sharedCount(k), KIND_WORD[k])}`).join(' · ')}`,
        '', `Ask: propose the proof points, one angle and the objections we hear that are true of us for ${v.label} - one fact per line, 400 characters at most, no names of people. A member accepts each row before any draft reads it. Every number above is counted, not estimated.`].filter(x => x != null).join('\n') });
  }
  const byId = new Map([...campaigns, ...drafts].map(c => [c.id, c])), families = familyGroups(campaigns, drafts);
  const stopped = mine.filter(c => c.verdict === 'stop_or_rewrite').sort((a, b) => (b.version || 0) - (a.version || 0) || a.name.localeCompare(b.name)), seen = new Set();
  for (const c of stopped) {
    const group = c.family || c.id;
    if (seen.has(group)) continue;
    seen.add(group);
    const f = c.family ? families.find(x => x.family === c.family) : null, best = (f?.best && byId.get(f.best.id)) || c;
    const segments = [c.vertical, kinds[c.vertical] || c.kind, 'all'].filter(Boolean), objections = active.filter(r => r.kind === 'objection' && segments.includes(segmentOf(r.segment)));
    const why = `“${c.name}” reads ${VERDICT_WORD.stop_or_rewrite}: ${measure(c)}.`;
    rows.push({ rule: 'C2', rule_word: CONTENT_RULE_WORD.C2, key: `C2:${group}`, vertical: c.vertical || null, vertical_word: c.vertical_word || null, segment: c.vertical || 'all', campaign_id: c.id, suggestion: `Rewrite brief: ${c.family || c.name}`, why,
      sources: { campaign: c.name, best: best.name, objections: objections.length },
      brief: [`Rewrite brief - ${c.family || c.name}`, '', `Why (rule C2: ${CONTENT_RULE_WORD.C2}): ${why}`,
        factLine(fact(c.vertical)),
        '', `${best.id === c.id ? 'Its shape today' : 'The family’s best version to start from'} - “${best.name}”: ${shapeWords(best)} · ${measure(best)}`,
        '', objections.length ? 'Objections we have stored for this audience:' : 'Objections stored for this audience: none.', ...objections.map(o => `- ${o.text}`),
        '', 'Ask: rewrite the sequence (steps, timing, one angle) so it answers what is above. Every number above is counted, not estimated.'].filter(x => x != null).join('\n') });
  }
  return rows;
}
