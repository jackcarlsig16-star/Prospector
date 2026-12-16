import { createHash } from 'node:crypto';

// qualification-score-v2 - config v2, the ONE place every list and number of the v2 score lives. A code default merged
// under sales_settings.qualification_rules.v2 (the row's top-level keys are v1's). Stage 1 reads window_days and the
// role classes; the fit gate, tracks and score_v2 land here with the scorer.
// Role-class lists are the reference file's, verbatim. Every entry is matched as a WHOLE WORD; a trailing * admits a
// suffix ("recruit*" = recruiter, recruiting; "benefit*" = benefits).
export const CONFIG_V2 = {
  version: 'v2',
  window_days: 90,
  role_classes: {
    not_intent: ['recruit*', 'talent acquisition', 'sourcer', 'sourcing', 'professor', 'faculty', 'lecturer', 'teacher', 'student', 'instructor'],
    partner_signal: ['loan officer', 'mortgage', 'realtor', 'real estate', 'principal broker', 'operating partner', 'portfolio talent', 'portfolio operations', 'value creation'],
    buyer_chief: ['chro', 'chief human', 'chief people', 'chief talent', 'chief culture', 'chief hr'],
    hr_words: ['human resource*', 'hr', 'people', 'culture', 'human capital', 'benefit*', 'total reward*', 'compensation', 'wellbeing', 'wellness'],
    senior_words: ['chief', 'vp', 'vice president', 'svp', 'head', 'director', 'manager', 'leader', 'lead', 'officer'],
    buyer_exclude: ['business partner', 'hrbp', 'hris', 'analytics', 'coordinator', 'assistant'],
    exec: ['ceo', 'chief executive', 'president', 'owner', 'founder', 'managing partner', 'coo', 'chief operating', 'cfo', 'chief financial', 'controller', 'treasur*', 'finance', 'financial planning', 'general manager', 'executive director'],
    exec_exclude: ['assistant', 'ea', 'coordinator', 'secretary'],
    // Read out of the title before the exec list is tried: "president" never matches inside "vice president".
    exec_not_inside: ['vice president'],
    influencer_exclude: ['assistant', 'coordinator', 'specialist', 'consultant', 'generalist'],
    other_words: ['chief of staff', 'strategy', 'corporate development', 'transformation', 'general counsel', 'compliance'],
    other_exclude: ['sales'],
  },
};
export const ROLE_CLASSES = ['NOT_INTENT', 'PARTNER_SIGNAL', 'BUYER_HR', 'EXEC', 'INFLUENCER_OTHER', 'EMPLOYEE'];
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

export function mergeConfigV2(rulesRow) {
  const row = isObj(rulesRow?.v2) ? rulesRow.v2 : null;
  if (!row) return CONFIG_V2;
  return { ...CONFIG_V2, ...row, version: CONFIG_V2.version, role_classes: { ...CONFIG_V2.role_classes, ...(isObj(row.role_classes) ? row.role_classes : {}) } };
}

const wordsRe = (words, flags = 'i') => {
  const parts = (Array.isArray(words) ? words : []).filter(w => typeof w === 'string' && w.trim()).map(w => {
    const open = w.trim().endsWith('*');
    return w.trim().replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+') + (open ? '\\w*' : '');
  });
  return parts.length ? new RegExp(`\\b(?:${parts.join('|')})\\b`, flags) : null;
};

// The stamp a history row carries: it moves when any role list does, and the next write re-computes the row's class.
export const roleClassStamp = (config = CONFIG_V2) => `${config.version}:${createHash('sha256').update(JSON.stringify(Object.entries(config.role_classes).sort(([a], [b]) => a.localeCompare(b)))).digest('hex').slice(0, 10)}`;

// -> title => one of ROLE_CLASSES, first match wins. partnerCompany = the person's company is a partner type.
export function roleClassifier(config = CONFIG_V2) {
  const c = config.role_classes;
  const re = Object.fromEntries(Object.keys(CONFIG_V2.role_classes).map(k => [k, wordsRe(c[k])]));
  const inside = wordsRe(c.exec_not_inside, 'ig');
  const has = (k, t) => !!re[k]?.test(t);
  return (title, { partnerCompany = false } = {}) => {
    const t = String(title || '');
    if (has('not_intent', t)) return 'NOT_INTENT';
    if (has('partner_signal', t) || partnerCompany) return 'PARTNER_SIGNAL';
    const hr = has('hr_words', t), senior = has('senior_words', t);
    if (has('buyer_chief', t) || (hr && senior && !has('buyer_exclude', t))) return 'BUYER_HR';
    if (has('exec', inside ? t.replace(inside, ' ') : t) && !has('exec_exclude', t)) return 'EXEC';
    if ((hr && !senior && !has('influencer_exclude', t)) || (has('other_words', t) && senior && !has('other_exclude', t))) return 'INFLUENCER_OTHER';
    return 'EMPLOYEE';
  };
}
