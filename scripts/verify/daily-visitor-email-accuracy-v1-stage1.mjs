// FIX daily-visitor-email-accuracy-v1 Stage 1 - READ-ONLY live check (0 writes, 0 Claude, 0 Apollo, nothing sent).
// Scope: HomeLover only. Builds today's daily visitor email from the stored rows exactly as the 07:00 job does (the
// pull, the recompute and the send are left out) and checks it. Reads: web_visits (~1,800 rows, twice), the score and
// qualification rows, the trend, the ranked book. Estimated 20 s, hard cap 120 s (exit 1).
// Prints company names, counts and the email's text - never a person's name, an address or a phone.
// Usage: node scripts/verify/daily-visitor-email-accuracy-v1-stage1.mjs [--date=2026-12-09] [--text]
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { loadVisitorMetrics } = await import('../../api/sales/visitorMetrics.js');
const { loadVisitorData, loadRankedBook, loadCumulative, buildVisitorEmail, dayWindowFor, qualifies, rankVisitors, TOP_N } = await import('../../api/sales/teamEmails/visitorEmail.js');
const { loadSettings, loadMembers } = await import('../../api/sales/teamEmails/send.js');
const { visitorsTrend } = await import('../../api/sales/visitTrend.js');
const { laClock } = await import('../../api/sales/teamEmails/scheduler.js');
const { pageViewsSinceStart, figuresLine, ALWAYS_ON_TAG } = await import('../../src/utils/visitorMetrics.js');

const T0 = Date.now();
setTimeout(() => { console.log('CAP: 120 s - aborted'); process.exit(1); }, 120000).unref();
let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${label}`); };
const arg = k => process.argv.find(x => x.startsWith(`--${k}=`))?.slice(k.length + 3) || null;
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const HL = (await svc.from('businesses').select('id').ilike('name', '%homelover%')).data[0].id;
const date = arg('date') || laClock(Date.now()).date;
const now = Date.parse(`${date}T15:00:00Z`);
const settings = await loadSettings(svc, HL);
const window = dayWindowFor(date, { weekendOn: !!settings?.weekend_on });
const members = await loadMembers(svc, HL);
const metrics = await loadVisitorMetrics(svc, HL);
const [companies, overall, cumulative, trend] = await Promise.all([
  loadVisitorData(svc, HL, { window, members, metrics }), loadRankedBook(svc, HL, { now, members }), loadCumulative(svc, HL), visitorsTrend(svc, HL, { now }).then(r => r.body),
]);
const mail = buildVisitorEmail(companies, { date, window, overall, cumulative, trend, businessId: HL, metrics: { footnote: metrics.footnote(), settings: metrics.settings } });
console.log(`email for ${date} (window ${window.first}..${window.last}) · tracking start ${metrics.start} · identified people last added ${metrics.last_added}`);
console.log(`subject: ${mail.subject}`);

// The header count, before -> after (R13).
const counted = companies.filter(c => !c.not_counted), left = companies.filter(c => c.not_counted);
console.log(`\nHEADER COUNT before -> after: ${companies.length} companies with a row -> ${counted.length} visiting companies · not counted ${left.length}${left.length ? `: ${left.map(c => `${c.company} (${c.not_counted})`).join(' · ')}` : ''}`);
ok(mail.visited === counted.length && mail.not_counted === left.length, `the email's header counts ${mail.visited} visiting companies and its footer ${mail.not_counted} not counted`);
ok(left.length === 0 || /companies? not counted \(/.test(mail.text), 'the "not counted" line prints once when a company is left out');

// "Worth a look", before -> after (rulings 1700 choice 9). Before = the old gate on the same rows: a person filed for
// the visit row, 2+ pages, the stored all-time total >= 2, or Warm or hotter - over every company with a row.
const rows = await selectAllPages(() => svc.from('web_visits').select('id, company_key, pulled_on, seen_to, unique_visitors_7d').eq('business_id', HL).in('id', companies.map(c => c.visit_id)).order('id'));
const total = new Map(rows.map(r => [r.id, pageViewsSinceStart(r)]));
const ppl = companies.length ? await selectAllPages(() => svc.from('sales_people').select('id, visit_id').eq('business_id', HL).in('visit_id', companies.map(c => c.visit_id)).is('archived_at', null).order('id')) : [];
const filed = new Map(); for (const p of ppl) filed.set(p.visit_id, (filed.get(p.visit_id) || 0) + 1);
const oldGate = c => (filed.get(c.visit_id) || 0) >= 1 || c.pages >= 2 || (total.get(c.visit_id) || 0) >= 2 || c.band === 'P1' || c.band === 'P2';
const before = rankVisitors(companies.filter(oldGate)).map(c => c.company), after = rankVisitors(counted.filter(qualifies)).map(c => c.company);
console.log(`\nWORTH A LOOK before -> after: ${before.length} -> ${after.length}`);
console.log(`  before (${before.length}): ${before.join(' · ') || '-'}`);
console.log(`  after  (${after.length}): ${after.join(' · ') || '-'}`);
console.log(`  dropped (${before.filter(n => !after.includes(n)).length}): ${before.filter(n => !after.includes(n)).join(' · ') || '-'}`);
console.log(`  added   (${after.filter(n => !before.includes(n)).length}): ${after.filter(n => !before.includes(n)).join(' · ') || '-'}`);
ok(mail.qualified === after.length, `the email's "worth a look" count is ${mail.qualified}`);

// The four named rows against the stored Apollo fields of the newest pull (seven_day_count -> visits_7d; Σ weekly).
console.log('\nFOUR ROWS (shown · Apollo seven_day_count as stored · Σ weekly as stored)');
for (const name of ['Hilton', 'Flowserve', 'Cloudflare', 'MetLife']) {
  const c = companies.find(x => new RegExp(`^${name}\\b`, 'i').test(x.company) && !/grand vacations|colombia/i.test(x.company));
  if (!c) { console.log(`  ${name}: no row in this window`); continue; }
  const r = (await svc.from('web_visits').select('visits_7d, weekly, pulled_on').eq('id', c.visit_id).maybeSingle()).data;
  const sum = (r.weekly || []).reduce((n, w) => n + (Number(w.count) || 0), 0);
  console.log(`  ${c.company}: ${figuresLine(c.figures, metrics.settings)}${c.figures.always_on ? ` · ${ALWAYS_ON_TAG}` : ''}${c.not_counted ? ` · NOT COUNTED (${c.not_counted})` : ''} | stored ${r.visits_7d} · ${sum} (pull ${r.pulled_on})`);
  ok(c.figures.this_week === r.visits_7d && c.figures.since_start === sum, `${name}: ${c.figures.this_week} this week = ${r.visits_7d}, ${c.figures.since_start} since start = Σ weekly ${sum}`);
  const inText = mail.text.includes(`${c.company} [`);
  console.log(`    in the email: ${inText ? 'printed in a list' : c.not_counted ? 'left out of the lists (not a visiting company)' : 'not in the top lists today'}`);
  if (c.not_counted) ok(!inText, `${name}: a company that is not counted is not listed`);
}
const flow = companies.find(x => /^flowserve/i.test(x.company));
if (flow) ok(flow.figures.always_on && mail.text.includes(`${ALWAYS_ON_TAG}`), 'Flowserve carries the always-on tag, worded "always-on · no decision maker identified"');

// The grep (R4): the word "people" only as "identified people" and in the footnote; no count is called a visit.
const note = metrics.footnote();
const plainHtml = mail.html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
for (const [label, part] of [['text', mail.text], ['html', plainHtml]]) {
  const rest = part.split(note).join(' ');
  ok(part.split(note).length === 2, `${label}: the footnote prints once`);
  const strays = [...rest.replace(/identified people/gi, ' ').matchAll(/.{0,40}\bpeople\b.{0,20}/gi)].map(m => m[0].trim());
  ok(strays.length === 0, `${label}: "people" only as "identified people" and in the footnote${strays.length ? ` - strays: ${strays.slice(0, 5).join(' | ')}` : ''}`);
  const counts = [...rest.matchAll(/.{0,30}\b\d[\d,]*\s+visits?\b.{0,10}|\bvisits?\s*[:·]\s*\d.{0,10}/gi)].map(m => m[0].trim());
  ok(counts.length === 0, `${label}: no number is called a visit${counts.length ? ` - ${counts.slice(0, 5).join(' | ')}` : ''}`);
  ok(!/unique visitors?|distinct visitors?|last 7 days/i.test(rest), `${label}: no "unique visitors" and no "last 7 days" after a figure`);
}
ok(note.includes(`Tracking started ${new Date(`${metrics.start}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}.`) && metrics.start >= '2026-10-16', `the footnote's tracking start is computed: ${metrics.start}`);
ok(/Identified people are the ones on our Apollo visitor list \(last added [A-Z][a-z]{2} \d+\); Apollo may know more\./.test(note), 'the footnote names the identified-people source with its last-added date');
ok(!/[^\s@<>()"',;=&#]+@[^\s@<>()"',;=&#]+\.[a-z]{2,}/i.test(mail.text + mail.html.replace(/href="[^"]*"/g, '')), 'no address in the email');
if (process.argv.includes('--text')) console.log(`\n----- TEXT PART -----\n${mail.text}\n----- END -----`);
console.log(`\n${pass} passed · ${fail} failed · top list size ${TOP_N} · ${((Date.now() - T0) / 1000).toFixed(1)} s · writes 0 · Claude 0 · Apollo 0 · sent 0`);
console.log('restored: yes (nothing was written)');
process.exit(fail ? 1 : 0);
