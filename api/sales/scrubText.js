// Phone numbers never leave the model's reply into a saved row. A
// YYYY-MM-DD date also matches the phone shape, and task text / reasons
// must keep the dates they cite.
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const ISO_DATE = /^\s*\d{4}-\d{2}-\d{2}\s*$/;
// A range of years ("2020 - 2024") matches the phone shape too and is neither: two 4-digit numbers, both 19xx / 20xx,
// joined by a hyphen. (An en dash or "to" between them never matched the shape.) Nothing else is let through.
const YEAR_RANGE = /^\s*(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}\s*$/;
const notPhone = m => ISO_DATE.test(m) || YEAR_RANGE.test(m);

export const scrubPhones = s => s.replace(PHONE, m => (notPhone(m) ? m : '[number removed]'));
// Anything that still looks like an address or a phone (a YYYY-MM-DD date and a range of years are neither). "@" is checked on the whole
// text; the phone shape line by line - a date ending one line and "(11/10)" opening the next is not a number.
export const hasPii = s => /@/.test(s) || String(s).split('\n').some(line => (line.match(PHONE) || []).some(m => !notPhone(m)));

// FIX claude-pack-dossier P1: a Copy-for-Claude pack may carry stored linkedin.com/in/ profile links (a slug's digits
// read as a phone shape) - they are the one thing the check looks past.
export const LINKEDIN_IN = /https:\/\/www\.linkedin\.com\/in\/[A-Za-z0-9_%.~-]+/g;
export const packHasPii = s => hasPii(String(s).replace(LINKEDIN_IN, ''));

// Saved model text: no email addresses, no phone numbers, one line, capped.
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
export const cleanText = (v, max) => (typeof v === 'string' ? scrubPhones(v.replace(EMAIL, '[email removed]'))
  .replace(/\s+/g, ' ').trim().slice(0, max) : '');
// Pasted text before a model sees it: addresses and phones replaced, line breaks kept. A bare "@" stays
// (Apollo writes "VP HR @Acme"), so this is not hasPii.
export const scrubAddresses = s => scrubPhones(String(s).replace(EMAIL, '[email removed]'));
export const hasAddress = s => new RegExp(EMAIL.source, 'i').test(String(s));

// scout-v4 F8: a web link is never context for Scout (a pasted call note carries its recording's share link).
export const stripLinks = s => String(s).replace(/\bhttps?:\/\/[^\s)>\]]+/gi, '').replace(/ {2,}/g, ' ');
