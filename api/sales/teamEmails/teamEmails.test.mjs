import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fakeSupabase } from '../testing/fakeSupabase.mjs';
import { MICROSOFT_SCOPES, missingScopes, grantedScopes, refreshBody, canSendTeamEmail, NeedsMicrosoft } from '../../lib/microsoftGrants.js';
import * as sendModule from './send.js';
import { sendTeamEmail, loadMembers, RECONNECT_NOTE, MAX_RECIPIENTS } from './send.js';
import { laClock, dueSlots, tick, WEEKDAYS } from './scheduler.js';
import { dayWindowFor, windowDays, laInstant, buildVisitorEmail as buildMail, loadVisitorData as loadData, NO_VIEWS_ADDED, loadRankedBook, loadCumulative, TOP_N, BAND_WORD, HIGH_INTENT_WORDS, FOOTER_WORDS, SETTINGS_URL, thresholdWords, trendStrip, TREND_URL } from './visitorEmail.js';
import { DEFAULT_WEIGHTS } from '../intentScore.js';
import { loadVisitorMetrics } from '../visitorMetrics.js';
import { footnote, DEFAULTS as METRIC_DEFAULTS, ALWAYS_ON_TAG } from '../../../src/utils/visitorMetrics.js';
import { missedSlots, MISSED_REASON, schedulerState } from './scheduler.js';
import { EMAIL_CATCHUP_MIN, VISITOR_EMAIL_JOB } from './jobs.js';
import { sendNow } from './settings.js';
import { visitorEmailLine } from '../attentionRoutes.js';
import { esc } from './format.js';
import { dueAlerts, sendClientAlert, buildClientAlert, lookalikeTag, WAIT_MIN } from './clientAlert.js';
import { cronPull, visitorEmailJob, clientAlertsJob, hlJobs, schedulerLine, weekendDaysFor, pullRunsThisMonth } from './jobs.js';
import { scopeDue, EVERY_DAY } from './scheduler.js';
import { buildTrend } from '../visitTrend.js';
import { teamEmailState, updateTeamEmails, addRecipient, editRecipient, removeRecipient, undoChange, sendTest, EXPIRED_NOTE, UNDO_MS } from './settings.js';
import { TRIGGERS } from '../visitPull.js';

const B = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const U = { owner: '00000000-0000-4000-8000-0000000000a1', owner2: '00000000-0000-4000-8000-0000000000a2', m1: '00000000-0000-4000-8000-0000000000a3', m2: '00000000-0000-4000-8000-0000000000a4', out: '00000000-0000-4000-8000-0000000000a9' };
// Reserved test domains only. example.test = the company (the sender's mailbox domain); other.test = outside it.
const MAIL = { owner: 'owner@example.test', m1: 'casey@example.test', m2: 'robin@example.test', out: 'outsider@other.test', team1: 'team-one@example.test', team2: 'team-two@example.test' };
const READS = ['Calendars.Read', 'Mail.Read', 'openid', 'User.Read'];
const NOW = Date.parse('2026-11-04T15:00:00Z'); // Wed Nov 4, 07:00 PST

function seed(extra = {}) {
  return {
    business_members: [
      { business_id: B, user_id: U.owner, role: 'owner', email: MAIL.owner, created_at: '2026-01-01' },
      // The owner's second sign-in on the same address: one email, not two.
      { business_id: B, user_id: U.owner2, role: 'member', email: MAIL.owner, created_at: '2026-01-02' },
      { business_id: B, user_id: U.m1, role: 'member', email: MAIL.m1, created_at: '2026-01-03' },
      { business_id: B, user_id: U.m2, role: 'member', email: MAIL.m2, created_at: '2026-01-04' },
      { business_id: OTHER, user_id: U.out, role: 'owner', email: MAIL.out, created_at: '2026-01-01' },
    ],
    profiles: [
      { id: U.owner, email: MAIL.owner, display_name: 'Alex Owner' }, { id: U.owner2, email: MAIL.owner.toUpperCase(), display_name: 'Alex Owner' },
      { id: U.m1, email: MAIL.m1, display_name: 'Casey Member' }, { id: U.m2, email: MAIL.m2, display_name: 'Robin Member' }, { id: U.out, email: MAIL.out, display_name: 'Out Sider' },
    ],
    sales_team_email_settings: [{ business_id: B, sender_user_id: null, visitor_on: true, client_on: true, client_alert_since: '2026-11-01T00:00:00Z' }],
    // The list (REV2 T2): two team addresses, one member, one outside the domain (never sent to).
    sales_team_email_recipients: [
      { id: 'r1', business_id: B, address: MAIL.team1, visitor_email: true, client_alert: true, added_at: '2026-11-04T01:00:00Z', archived_at: null },
      { id: 'r2', business_id: B, address: MAIL.team2, visitor_email: true, client_alert: false, added_at: '2026-11-04T01:01:00Z', archived_at: null },
      { id: 'r3', business_id: B, address: MAIL.m1, visitor_email: false, client_alert: true, added_at: '2026-11-04T01:02:00Z', archived_at: null },
      { id: 'r4', business_id: B, address: MAIL.out, visitor_email: true, client_alert: true, added_at: '2026-11-04T01:03:00Z', archived_at: null },
      { id: 'r5', business_id: B, address: 'gone@example.test', visitor_email: true, client_alert: true, added_at: '2026-11-04T01:04:00Z', archived_at: '2026-11-04T02:00:00Z' },
      { id: 'r6', business_id: OTHER, address: 'theirs@example.test', visitor_email: true, client_alert: true, added_at: '2026-11-04T01:05:00Z', archived_at: null },
    ],
    sales_team_email_changes: [], sales_team_email_sends: [], sales_job_slots: [], sales_client_events: [], sales_targets: [], sales_opportunities: [],
    web_visits: [], sales_people: [], sales_company_scores: [], sales_goals: [], visit_pull_runs: [],
    ...extra,
  };
}
const sb = (extra, opts = {}) => fakeSupabase(seed(extra), { unique: { sales_job_slots: r => `${r.job}|${r.scope}|${r.slot}` }, ...opts });

// Graph stub: records every call; never touches the network.
const SENDS = { scopes: [...READS, 'Mail.Send'], error: null, account_email: MAIL.owner, connected_at: '2026-11-03T00:00:00Z' };
function graph({ grant = SENDS, token = () => 'tok', status = 202 } = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      getGrant: async () => grant,
      accessTokenFor: async id => token(id),
      fetch: async (url, init) => { calls.push({ url, init, mime: Buffer.from(init.body, 'base64').toString('utf8') }); return { status, ok: status < 300, json: async () => ({ error: { code: 'ErrorX' } }) }; },
    },
  };
}
const toOf = mime => mime.split('\r\n').find(l => l.startsWith('To: ')).slice(4).split(', ');
const msg = { kind: 'visitor', subject: 'Website visitors — test', html: '<p>hi</p>', text: 'hi' };

test('scopes: reads + Mail.Send asked for; a grant without Mail.Send still connects (only reads are required)', () => {
  assert.deepEqual(MICROSOFT_SCOPES, ['openid', 'offline_access', 'User.Read', 'Mail.Read', 'Calendars.Read', 'Mail.Send']);
  assert.ok(!MICROSOFT_SCOPES.some(s => /write|readwrite/i.test(s)));
  assert.deepEqual(missingScopes(grantedScopes('User.Read Mail.Read Calendars.Read openid')), []);
  assert.deepEqual(grantedScopes('https://graph.microsoft.com/Mail.Send Mail.Read'), ['Mail.Send', 'Mail.Read']);
});

test('T-b: a grant without Mail.Send refreshes with exactly its stored scopes (+ offline_access), never Mail.Send', () => {
  const body = refreshBody({ scopes: READS }, 'rt');
  assert.deepEqual(body.get('scope').split(' ').sort(), ['offline_access', ...READS].sort());
  assert.ok(!/mail\.send/i.test(body.get('scope')));
  assert.equal(body.get('grant_type'), 'refresh_token');
  assert.ok(/Mail\.Send/.test(refreshBody({ scopes: [...READS, 'Mail.Send'] }, 'rt').get('scope')));
  assert.equal(canSendTeamEmail({ scopes: READS }), false);
  assert.equal(canSendTeamEmail({ scopes: [...READS, 'Mail.Send'], error: 'expired' }), false);
});

test('T-b: team emails show "Sending needs the owner\'s Mail.Send grant" for a grant without Mail.Send; non-owners see counts, no address', async () => {
  const s = sb();
  const r = await teamEmailState(s, B, U.m1, { grantOf: async id => (id === U.owner ? { ...SENDS, scopes: READS } : null) });
  assert.equal(r.status, 200);
  assert.equal(r.body.ready, false);
  assert.equal(r.body.banner, RECONNECT_NOTE);
  assert.equal(RECONNECT_NOTE, 'Sending needs the owner\'s Mail.Send grant');
  assert.deepEqual(r.body.counts, { visitor: { count: 2, dropped: 1, capped: 0 }, client: { count: 2, dropped: 1, capped: 0 }, weekly: { count: 2, dropped: 1, capped: 0 }, funnel: { count: 2, dropped: 1, capped: 0 }, plan: { count: 2, dropped: 1, capped: 0 }, monday: { count: 2, dropped: 1, capped: 0 } });
  assert.equal(r.body.recipients, undefined);
  assert.ok(!JSON.stringify(r.body).includes('@'));
});

const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)]));
const API = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const SOURCES = walk(API).filter(f => /\.(m?js)$/.test(f) && !/\.test\.m?js$/.test(f) && !f.includes(`${path.sep}testing${path.sep}`));

// Rulings Nov 4 (1): this workspace's own copy of the no-send rule, so it survives a repo split. Every source file in
// api/, src/ and server.js, tests included; the needles are split so this file doesn't match itself.
const ROOT = path.resolve(API, '..');
const SEND_NEEDLES = ['send' + 'Mail', '/messages' + '/send', '/drafts' + '/send', 'messages' + '.send(', 'drafts' + '.send(', 'node' + 'mailer', 'create' + 'Transport', 'smtp' + '://', 'smtps' + '://', 'SMTP' + 'Client'];
const ONLY_SENDER = path.join('api', 'sales', 'teamEmails', 'send.js');
test('no Graph / Gmail / SMTP send call anywhere in api/, src/ or server.js outside send.js', () => {
  const all = [...walk(API), ...walk(path.join(ROOT, 'src')), path.join(ROOT, 'server.js')].filter(f => /\.(m?js|cjs|jsx|ts|tsx)$/.test(f));
  assert.ok(all.length > 200, `files walked: ${all.length}`);
  const hits = [];
  for (const f of all.filter(x => path.relative(ROOT, x) !== ONLY_SENDER)) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => { for (const n of SEND_NEEDLES) if (line.includes(n)) hits.push(`${path.relative(ROOT, f)}:${i + 1} ${n}`); });
  }
  assert.deepEqual(hits, []);
  assert.match(fs.readFileSync(path.join(ROOT, ONLY_SENDER), 'utf8'), /\/me\/send/);
});

test('send.js exports no function that takes a recipient', () => {
  const RECIPIENT = /\b(to|cc|bcc|recipients?|address(es)?|emails?|addr)\b/i;
  const fns = Object.entries(sendModule).filter(([, v]) => typeof v === 'function');
  assert.ok(fns.some(([k]) => k === 'sendTeamEmail'));
  for (const [name, fn] of fns) {
    const params = fn.toString().match(/^[^(]*\(([^)]*(?:\{[^}]*\}[^)]*)*)\)/)?.[1] ?? '';
    assert.ok(!RECIPIENT.test(params), `${name}(${params})`);
  }
  assert.equal(sendModule.mime, undefined);
  assert.equal(sendModule.assertMembers, undefined);
});

test('the only Graph write in api/ is the send endpoint, only sendTeamEmail calls it, and nothing can hand it an address', async () => {
  const graphWriters = SOURCES.filter(f => { const t = fs.readFileSync(f, 'utf8'); return /(graph\.microsoft\.com|GRAPH_URL\(\))/.test(t) && /method:\s*'(POST|PATCH|PUT|DELETE)'/.test(t) && !/oauth2\/v2\.0|authority\(\)/.test(t.replace(/[\s\S]*?(?=method)/, '')); });
  const graphSenders = SOURCES.filter(f => fs.readFileSync(f, 'utf8').includes('send' + 'Mail'));
  assert.deepEqual(graphSenders.map(f => path.relative(API, f)), ['sales/teamEmails/send.js']);
  assert.ok(graphWriters.every(f => f.endsWith(`sales${path.sep}teamEmails${path.sep}send.js`) || /callback\.js$/.test(f)), graphWriters.join(', '));
  const callers = SOURCES.filter(f => /sendTeamEmail\(/.test(fs.readFileSync(f, 'utf8')) && !f.endsWith(`teamEmails${path.sep}send.js`));
  assert.deepEqual(callers.map(f => path.relative(API, f)).sort(), ['sales/teamEmails/clientAlert.js', 'sales/teamEmails/jobs.js', 'sales/teamEmails/settings.js']);
  for (const f of callers) assert.ok(!/sendTeamEmail\([^)]*\b(to|cc|bcc|recipients?|address(es)?|email)\s*:/.test(fs.readFileSync(f, 'utf8')), f);
  const g = graph();
  for (const k of ['to', 'cc', 'bcc', 'recipients', 'email']) await assert.rejects(sendTeamEmail(sb(), B, { ...msg, [k]: [MAIL.out] }, g.deps), /takes no/);
  assert.equal(g.calls.length, 0);
});

test('REV2 T1: recipients come from the list - per-email checkboxes, archived and other-workspace rows ignored, outside-domain dropped and counted', async () => {
  const s = sb(), g = graph();
  const v = await sendTeamEmail(s, B, msg, g.deps);
  assert.deepEqual([v.status, v.recipients], ['sent', 2]);
  assert.deepEqual(toOf(g.calls[0].mime).sort(), [MAIL.team1, MAIL.team2].sort());
  const c = await sendTeamEmail(s, B, { ...msg, kind: 'client' }, g.deps);
  assert.equal(c.recipients, 2);
  assert.deepEqual(toOf(g.calls[1].mime).sort(), [MAIL.m1, MAIL.team1].sort());
  for (const call of g.calls) assert.ok(!call.mime.includes('other.test') && !call.mime.includes('gone@') && !call.mime.includes('theirs@'));
  assert.match(s.db.sales_team_email_sends[0].error, /dropped: outside domain \(1\)/);
  assert.match(g.calls[0].mime, /multipart\/alternative[\s\S]*text\/plain[\s\S]*text\/html/);
  assert.ok(g.calls[0].url.endsWith('/me/send' + 'Mail'));
});

test('REV2 T1: an empty list -> no send + a "no recipients" row; > 25 capped at 25; duplicates by case send once', async () => {
  const empty = sb({ sales_team_email_recipients: [] }), g = graph();
  const r = await sendTeamEmail(empty, B, msg, g.deps);
  assert.deepEqual([r.status, r.recipients, g.calls.length], ['skipped', 0, 0]);
  assert.match(empty.db.sales_team_email_sends[0].error, /no recipients/);
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, business_id: B, address: `t${i}@example.test`, visitor_email: true, client_alert: true, added_at: `2026-11-04T01:${String(i).padStart(2, '0')}:00Z`, archived_at: null }));
  many.push({ id: 'dup', business_id: B, address: 'T0@Example.test', visitor_email: true, client_alert: true, added_at: '2026-11-04T02:00:00Z', archived_at: null });
  const big = sb({ sales_team_email_recipients: many });
  const b = await sendTeamEmail(big, B, msg, g.deps);
  assert.equal(b.recipients, MAX_RECIPIENTS);
  assert.equal(new Set(toOf(g.calls[0].mime)).size, 25);
  assert.match(big.db.sales_team_email_sends[0].error, /capped: 5 over 25/);
});

test('REV2 T1: "Send a test to me only" goes to the sending mailbox, never the list; addresses never reach a row or a log', async () => {
  const s = sb(), g = graph();
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  try {
    const t1 = await sendTeamEmail(s, B, { ...msg, test: true }, g.deps);
    assert.equal(t1.recipients, 1);
    assert.deepEqual(toOf(g.calls[0].mime), [MAIL.owner]);
    await sendTeamEmail(s, B, msg, g.deps);
  } finally { console.log = orig; }
  assert.ok(!JSON.stringify(s.db.sales_team_email_sends).includes('@'));
  assert.ok(!lines.join('\n').includes('@'), lines.join('\n'));
});

test('rulings (3): a blocked sender -> no send, at most 1 needs_reconnect row per LA day per sender, the banner until a reconnect', async () => {
  const expired = graph({ token: () => { throw new NeedsMicrosoft('Microsoft access expired or was revoked - reconnect'); } });
  const s = sb();
  const at = t => ({ ...expired.deps, now: () => t });
  assert.equal((await sendTeamEmail(s, B, msg, at(NOW))).status, 'needs_reconnect');
  const noSend = graph({ grant: { scopes: READS, error: null } });
  const again = await sendTeamEmail(s, B, { ...msg, kind: 'client' }, { ...noSend.deps, now: () => NOW + 3600e3 });
  assert.equal(again.status, 'needs_reconnect');
  assert.equal(expired.calls.length + noSend.calls.length, 0);
  assert.equal(s.db.sales_team_email_sends.length, 1); // same LA day, same sender: the first row stands
  assert.equal(again.send_id, s.db.sales_team_email_sends[0].id);
  await sendTeamEmail(s, B, msg, at(NOW + 17 * 3600e3)); // Thu 00:00 LA: a new day, a new row
  assert.equal(s.db.sales_team_email_sends.length, 2);
  s.db.sales_team_email_settings[0].sender_user_id = U.m1; // another sender has their own daily row
  await sendTeamEmail(s, B, msg, at(NOW + 17 * 3600e3));
  assert.deepEqual(s.db.sales_team_email_sends.map(x => [x.status, x.recipients, x.sender_user_id]), [['needs_reconnect', 0, U.owner], ['needs_reconnect', 0, U.owner], ['needs_reconnect', 0, U.m1]]);
  s.db.sales_team_email_settings[0].sender_user_id = null;
  const before = new Date(NOW - 864e5).toISOString(), after = new Date(NOW + 20 * 3600e3).toISOString();
  const st = await teamEmailState(s, B, U.owner, { grantOf: async () => ({ scopes: [...READS, 'Mail.Send'], error: null, connected_at: before }) });
  assert.equal(st.body.banner, EXPIRED_NOTE);
  assert.equal((await teamEmailState(s, B, U.owner, { grantOf: async () => ({ scopes: READS, error: null, connected_at: before }) })).body.banner, RECONNECT_NOTE);
  assert.equal((await teamEmailState(s, B, U.owner, { grantOf: async () => ({ scopes: [...READS, 'Mail.Send'], error: null, connected_at: after }) })).body.banner, null);
});

test('rulings (3): a client alert that hit a blocked sender is held - no retry each minute - and goes out once the grant changes', async () => {
  const s = sb(clientSeed(5, 12));
  let grant = { ...SENDS, scopes: READS, connected_at: '2026-10-01T00:00:00Z' };
  const calls = [];
  const deps = { getGrant: async () => grant, accessTokenFor: async () => 'tok', fetch: async (url, init) => { calls.push(url); return { status: 202, ok: true, json: async () => ({}) }; } };
  for (let m = 0; m < 5; m++) await clientAlertsJob(s, B, { now: NOW + m * 60e3, deps: { ...deps, now: () => NOW + m * 60e3 } });
  assert.equal(calls.length, 0);
  assert.equal(s.db.sales_team_email_sends.length, 1);
  assert.equal(s.db.sales_job_slots[0].detail.status, 'needs_reconnect');
  grant = { ...SENDS, connected_at: '2026-11-04T15:02:00Z' }; // Jack reconnects
  const out = await clientAlertsJob(s, B, { now: NOW + 6 * 60e3, deps: { ...deps, now: () => NOW + 6 * 60e3 } });
  assert.deepEqual(out.map(o => o.status), ['sent']);
  await clientAlertsJob(s, B, { now: NOW + 7 * 60e3, deps: { ...deps, now: () => NOW + 7 * 60e3 } });
  assert.equal(calls.length, 1);
  assert.equal(s.db.sales_client_events.filter(e => e.kind === 'alert_sent').length, 1);
});

test('DST: 07:00 LA is due at 07:00 LA on both sides of Nov 1 2026 and Mar 14 2027, never an hour off', () => {
  const job = [{ name: 'team-visitor-email', at: '07:00', days: WEEKDAYS }];
  for (const [iso, due] of [
    ['2026-10-30T14:00:00Z', true], ['2026-10-30T13:59:00Z', false], // Fri, PDT
    ['2026-11-02T15:00:00Z', true], ['2026-11-02T14:00:00Z', false], // Mon, PST: 14:00Z is 06:00
    ['2027-03-12T15:00:00Z', true], ['2027-03-12T14:00:00Z', false], // Fri, PST
    ['2027-03-15T14:00:00Z', true], ['2027-03-15T13:00:00Z', false], // Mon, PDT: 13:00Z is 06:00
    ['2026-11-07T15:00:00Z', false], // Saturday
  ]) assert.equal(dueSlots(job, Date.parse(iso)).length === 1, due, iso);
  assert.equal(laClock(Date.parse('2026-11-02T15:00:00Z')).hm, '07:00');
  assert.equal(laInstant('2026-11-02', '07:00'), Date.parse('2026-11-02T15:00:00Z'));
  assert.equal(laInstant('2027-03-15', '07:00'), Date.parse('2027-03-15T14:00:00Z'));
});

test('one run per slot across two instances and a restart; catch-up inside 2 h only', async () => {
  const s = sb();
  let runs = 0;
  const jobs = [{ name: 'team-visitor-email', at: '07:00', days: WEEKDAYS, run: async () => { runs++; return { ok: true }; } }];
  const scopes = async () => [B];
  const quiet = () => {};
  await Promise.all([tick(s, { jobs, scopes, now: NOW, log: quiet }), tick(s, { jobs, scopes, now: NOW, log: quiet })]);
  await tick(s, { jobs, scopes, now: NOW + 60e3, log: quiet }); // the next minute
  await tick(s, { jobs, scopes, now: NOW + 30 * 60e3, log: quiet }); // a restart half an hour later
  assert.equal(runs, 1);
  assert.equal(s.db.sales_job_slots[0].status, 'ok');
  const late = sb();
  await tick(late, { jobs, scopes, now: NOW + 90 * 60e3, log: quiet }); // was asleep at 07:00: caught up at 08:30
  assert.equal(runs, 2);
  const tooLate = sb();
  await tick(tooLate, { jobs, scopes, now: NOW + 121 * 60e3, log: quiet });
  assert.equal(runs, 2);
});

test('the Apollo sync rides the scheduler daily at 06:00 LA (weekends too); the visitor pull + email are on the clock every day but each workspace\'s weekend switch decides Sat / Sun (visitor-trend-v1 T4)', () => {
  const list = hlJobs({ runApolloSync: async () => ({}), pull: async () => ({}), deps: {} });
  const by = Object.fromEntries(list.map(j => [j.name, j]));
  assert.equal(by['apollo-sync'].at, '06:00');
  assert.equal(by['apollo-sync'].days.length, 7);
  assert.deepEqual([by['visitor-pull'].at, by['team-visitor-email'].at], ['06:30', '07:00']);
  assert.deepEqual([by['visitor-pull'].days, by['visitor-pull'].days_for, by['team-visitor-email'].days_for], [EVERY_DAY, weekendDaysFor, weekendDaysFor]);
  assert.ok(!by['apollo-sync'].days_for && !by['client-alerts'].days_for);
  assert.match(schedulerLine(list), /visitor-pull 06:30 Mon-Fri \(\+ Sat-Sun by the weekend switch\), team-visitor-email 07:00 Mon-Fri \(\+ Sat-Sun by the weekend switch\)/);
  assert.ok(dueSlots(list, Date.parse('2026-11-07T14:00:00Z')).some(d => d.job.name === 'apollo-sync')); // Sat 06:00 PST
  assert.ok(TRIGGERS.includes('cron'));
});

// FIX visitor-email-period-v1 P1: the window is the previous LA CALENDAR day, stated verbatim; Monday covers Fri + Sat +
test('FIX visitor-first-seen choice 3: the email counts a company by the one visiting test over its own window - listed again with no page views added is not counted, and says so', async () => {
  const mk = (id, n, seen_from, seen_to, count) => ({ id: `00000000-0000-4000-8000-00000000e0${id}`, business_id: B, company_key: `v${n}`, company_name: `Vis ${n}`, visits_7d: 1, unique_visitors_7d: count, weekly: [{ week_start: '2026-10-16', count: 1 }], top_paths: [], intent_score: 50, priority: 'P3', matched_type: null, matched_id: null, pulled_on: seen_to, seen_from, seen_to });
  const s = sb({ web_visits: [mk('01', 1, '2026-10-20', '2026-10-21', 3), mk('02', 1, '2026-11-03', '2026-11-04', 3), mk('03', 2, '2026-10-20', '2026-10-21', 3), mk('04', 2, '2026-11-03', '2026-11-04', 5), mk('05', 3, '2026-11-03', '2026-11-04', 1)] });
  const rows = await loadVisitorData(s, B, { window: dayWindowFor('2026-11-04'), members: await loadMembers(s, B) });
  assert.deepEqual(rows.map(r => [r.company, r.not_counted]).sort(), [['Vis 1', NO_VIEWS_ADDED], ['Vis 2', null], ['Vis 3', null]], 'the same total as its last pull adds nothing; a step up and a first pull both count');
  const mail = buildVisitorEmail(rows, { date: '2026-11-04' });
  assert.equal(mail.visited, 2);
  assert.match(mail.text, /\n1 company not counted \(1 no page views added\)\n/);
});

// Sun as labelled days. A row belongs to the window when its pull window began inside the days and ended by the send day.
test('P1: Tuesday covers Monday 12:00 AM – 11:59 PM PT; Monday after the fall-back weekend covers Fri Oct 30 – Sun Nov 1 (pure dates: neither DST change moves it); the loader keeps the rows whose pull window began inside the days, tags each with its day(s), and NEW = never listed by an earlier pull', async () => {
  assert.deepEqual(dayWindowFor('2026-11-10'), { date: '2026-11-10', days: ['2026-11-09'], first: '2026-11-09', last: '2026-11-09' });
  assert.equal(windowDays(dayWindowFor('2026-11-06')), 'Thu Nov 5');
  const mon = dayWindowFor('2026-11-02'); // Mon Nov 2 2026, the day after the clocks went back
  assert.deepEqual(mon.days, ['2026-10-30', '2026-10-31', '2026-11-01']);
  assert.equal(windowDays(mon), 'Fri Oct 30 – Sun Nov 1');
  assert.equal(windowDays(dayWindowFor('2027-03-15')), 'Fri Mar 12 – Sun Mar 14'); // the spring-forward weekend
  const mk = (id, n, seen_from, seen_to, pulled_on = seen_to) => ({ id: `00000000-0000-4000-8000-00000000d0${id}`, business_id: B, company_key: `k${n}`, company_name: `Co ${n}`, visits_7d: 1, unique_visitors_7d: 2, weekly: [{ week_start: '2026-10-16', count: 1 }, { week_start: '2026-10-23', count: 1 }], top_paths: [], intent_score: 50, priority: 'P3', matched_type: null, matched_id: null, pulled_on, seen_from, seen_to, created_at: `${pulled_on}T14:30:00Z`, updated_at: `${pulled_on}T14:30:00Z` });
  const s = sb({ sales_visit_qualifications: [1, 3].map(n => ({ business_id: B, company_key: `k${n}`, company_name: `Co ${n}`, qual_tier: 'B', qual_points: 2, qual_parts: {}, qual_reason: null, qual_always_on: false, archived_at: null })), web_visits: [
    { ...mk('01', 1, '2026-10-30', '2026-11-02'), unique_visitors_7d: 3 }, // Monday's 06:30 pull (Fri -> Mon): in, tagged Fri–Sun; its total stepped up since Oct 21
    mk('02', 2, '2026-10-29', '2026-10-30'), // Friday's own pull (Thu -> Fri): out - Friday's email carried it
    mk('03', 3, '2026-10-31', '2026-10-31'), // a Saturday page-load pull: in, tagged Sat
    mk('04', 4, '2026-11-02', '2026-11-03'), // Tuesday's pull: out (after the send day)
    mk('05', 1, '2026-10-20', '2026-10-21'), // Co 1 was listed by an earlier pull: RETURNING
  ] });
  const members = await loadMembers(s, B);
  const rows = await loadVisitorData(s, B, { window: mon, members });
  assert.deepEqual(rows.map(r => [r.company, r.days, r.is_new]).sort(), [['Co 1', 'Fri–Sun', false], ['Co 3', 'Sat', true]]);
  const tue = await loadVisitorData(s, B, { window: dayWindowFor('2026-11-03'), members });
  assert.deepEqual(tue.map(r => [r.company, r.days, r.is_new]), [['Co 4', null, true]], 'a weekday row carries no day tag');
  const mail = buildVisitorEmail(rows, { date: '2026-11-02', window: mon, cumulative: await loadCumulative(s, B) });
  assert.match(mail.text, /^HOMELOVER · WEBSITE VISITORS · FRI–SUN\nFri Oct 30 – Sun Nov 1 — 2 companies visited, 1 for the first time\nCompanies Apollo matched to page views on homelover\.com, Friday through Sunday, midnight to midnight PT\. Sent Mon 7:00 AM\./, 'v2 E1 / E2: the Monday eyebrow and the dated headline');
  assert.match(mail.html, /HomeLover · Website visitors · Fri–Sun<\/div>/);
  assert.match(mail.html, /NEW<\/span> <span style="font-size:11px;color:#6B7480">· Sat<\/span>/, 'the day tag beside the tag pill');
  assert.match(mail.text, /NEW FRI–SUN\n1 company we had never seen on the site before\.[^\n]*\n1\. Co 3 \[NEW · Sat\]/);
  assert.match(mail.text, /1\. Co 1 \[RETURNING · Fri–Sun\]/);
  assert.match(mail.text, /2\. Co 3 \[NEW · Sat\]/);
  assert.match(mail.text, /4 companies identified since Oct 21\./, 'distinct companies over every pull, the start = the earliest pull day in the data');
  assert.deepEqual(await loadCumulative(sb({ web_visits: [] }), B), { companies: 0, since: null });
});

// FIX daily-visitor-email-accuracy-v1: a fixture company carries its figures the way loadVisitorData builds them
// (views = page views this week, weeks = active weeks of 8, identified = identified people); the builder gets the
// footnote and settings loadVisitorMetrics would hand it.
const NOTE = footnote({ start: '2026-10-16', lastAdded: '2026-11-13' });
const METRICS = { footnote: NOTE, settings: METRIC_DEFAULTS };
const fig = ({ views = 2, weeks = 2, identified = 0, always_on = false } = {}) => ({ this_week: views, since_start: views * 4, start: '2026-10-16', active_weeks: weeks, weeks_total: 8, identified, always_on });
const buildVisitorEmail = (rows, opts) => buildMail(rows, { metrics: METRICS, ...opts });
const loadVisitorData = async (s, b, o) => loadData(s, b, { ...o, metrics: await loadVisitorMetrics(s, b) });
// qualification-score-v2 Stage 3: the lists read the stored tier. A fixture company stands on B where the retired rule
// (a band, an identified person, 2+ active weeks, 2+ pages) held and on C where it did not, so every count below is kept.
const tiered = c => ({ tier: c.figures.identified >= 1 || c.pages >= 2 || c.figures.active_weeks >= 2 || c.band === 'P1' || c.band === 'P2' ? 'B' : 'C', ...c });
const co = (i, o) => tiered(co0(i, o));
const co0 = (i, { views, weeks, identified, always_on, ...extra } = {}) => ({ company: `Company ${String(i).padStart(2, '0')}`, type: null, id: null, score: 100 - i, band: i < 3 ? 'P1' : 'P3', figures: fig({ views, weeks, identified, always_on }), not_counted: null, buyers: 0, pages: 1, paths: ['/'], titles: [], top_page: '/', stage: null, owner: 'Unassigned', is_new: i % 2 === 0, ...extra });

test('v2 E1-E4: eyebrow · dated headline · subhead with the send day; four stat tiles as two rows of 50 % cells; the intent line with outlined band pills and the in-Prospector split; nothing padded', () => {
  const cumulative = { companies: 283, since: '2026-10-20' };
  const big = buildVisitorEmail(Array.from({ length: 14 }, (_, i) => co(i)), { date: '2026-11-04', cumulative });
  assert.equal(big.subject, 'Website visitors · Tue Nov 3 — 7 new, 14 worth a look');
  assert.deepEqual([big.rows, big.new_rows, big.qualified, big.visited, big.new, big.returning, big.cumulative], [TOP_N, 7, 14, 14, 7, 7, 283]);
  assert.match(big.text, /^HOMELOVER · WEBSITE VISITORS · YESTERDAY\nTue Nov 3 — 14 companies visited, 7 for the first time\nCompanies Apollo matched to page views on homelover\.com, midnight to midnight PT\. Sent Wed 7:00 AM\. Open the Map → https:\/\/[^\n]+\n\n14 visited · 7 new · 7 returning · 14 worth a look\nIntent of yesterday's 14: Hot 3 · Warm 0 · Cool 11 · Cold 0 · already in Prospector: 0 employers · 0 targets · 0 partners · 14 not yet\n/);
  const h = big.html;
  assert.match(h, /HomeLover · Website visitors · yesterday<\/div>\n<div[^>]*>Tue Nov 3 — 14 companies visited, 7 for the first time<\/div>/);
  assert.equal((h.match(/<td width="50%"/g) || []).length, 4, 'four tiles as 50 % cells');
  assert.equal((h.match(/<tr><td width="50%"/g) || []).length, 2, 'in two rows');
  assert.match(h, />14<\/div><div[^>]*>visited<\/div><div[^>]*>companies on the site yesterday</);
  assert.match(h, /color:#FF9F57">7<\/div><div[^>]*>new<\/div><div[^>]*>never seen before</);
  assert.match(h, /color:#4FD1C5">7<\/div><div[^>]*>returning<\/div><div[^>]*>seen before, came back</);
  assert.match(h, />14<\/div><div[^>]*>worth a look<\/div><div[^>]*>tier A \(sales-ready\) or B \(employee-led interest\)</);
  for (const [b, w] of Object.entries(BAND_WORD)) assert.match(h, new RegExp(`border:1px solid #[0-9A-F]{6};color:#[0-9A-F]{6};[^"]*">${w} \\d+</span>`), `${b} outlined pill`);
  assert.ok(h.indexOf('>Hot 3<') < h.indexOf('>Warm 0<') && h.indexOf('>Warm 0<') < h.indexOf('>Cool 11<') && h.indexOf('>Cool 11<') < h.indexOf('>Cold 0<'));
  assert.match(h, /already in Prospector: 0 employers · 0 targets · 0 partners &nbsp;·&nbsp; 14 not yet/);
  assert.ok(!/<img|pixel|<style|<script/i.test(h));
  // rulings 1610 #6: tier C reads "C · Watch" here as everywhere; that exact string is the only "watch" the email may print.
  const ALLOWED_LINES = ['C · Watch'];
  const banned = text => /act today|today|tonight|tomorrow|watch|noise/i.test(ALLOWED_LINES.reduce((t, line) => t.replace(new RegExp(`${line}\\b`, 'g'), ''), text.replace(/Website visitors/g, '')));
  assert.ok(!banned(big.text), 'no time words ("this week" is the page-view window, rulings 1530 R12)');
  const onC = buildVisitorEmail([co(0, { track: 'C' }), co(1, { track: 'B' })], { date: '2026-11-04' });
  assert.match(onC.text, / · C · Watch\b/);
  assert.match(onC.html, />C · Watch</);
  assert.ok(!/Tier C\b/.test(onC.text + onC.html) && !banned(onC.text));
  assert.ok(banned('Watch Company 00') && banned('C · Watching'), 'the ban holds outside the exact string');
  const small = buildVisitorEmail(Array.from({ length: 10 }, (_, i) => co(i)), { date: '2026-11-04' });
  assert.deepEqual([small.rows, small.new_rows], [10, 5]);
  assert.match(small.text, /WORTH A LOOK YESTERDAY\nAll 10 in tier A or B, ranked by intent\./);
  assert.ok(!/more in tier A or B|Showing \d+ of/.test(small.text));
  const none = buildVisitorEmail([], { date: '2026-11-04' });
  assert.equal(none.subject, 'Website visitors · Tue Nov 3 — 0 new, 0 worth a look');
  assert.match(none.text, /Tue Nov 3 — 0 companies visited, 0 for the first time\n[^\n]+\n\n0 visited · 0 new · 0 returning · 0 worth a look\nNo identified visitors yesterday — most traffic stays anonymous\.\n\nNEW YESTERDAY\nNo new companies yesterday\.\n\nWORTH A LOOK YESTERDAY\nNo company in tier A or B yesterday \(tier A \(sales-ready\) or B \(employee-led interest\)\)\.\n/, 'the three sections always render');
  assert.match(none.html, /No identified visitors yesterday — most traffic stays anonymous\./);
  assert.ok(!/table-layout:fixed/.test(none.html), 'no data table on an empty day');
  assert.match(none.text, /\n—\nSent by Prospector to the HomeLover team · manage recipients · Sales › Settings › Team emails$/);
});

test('v2 E9 row format: line 1 = company link + NEW / RETURNING tag + the outlined intent pill; line 2 = the visitorMetrics figures line · pages (/ reads "/ (home)") · titles; In Prospector "Kind · Stage · ● owner" or "Not in Prospector · Add →"; the always-on tag beside the intent', () => {
  const one = buildVisitorEmail([co(0, { views: 1, weeks: 3, identified: 1, always_on: true, titles: ['VP People'], paths: ['/pricing', '/'], pages: 3, type: 'employer', id: 'e1', stage: 'proposal_pilot', owner: 'Casey', owner_color: '#C97626', touches: { count: 3, at: '2026-11-03T18:00:00Z', by: 'Casey', what: 'email' } })], { date: '2026-11-04' });
  assert.equal(one.subject, 'Website visitors · Tue Nov 3 — 1 new, 1 worth a look');
  assert.match(one.text, /1 visited · 1 new · 0 returning · 1 worth a look\nIntent of yesterday's 1: Hot 1 · Warm 0 · Cool 0 · Cold 0 · already in Prospector: 1 employer · 0 targets · 0 partners · 0 not yet/);
  assert.match(one.text, /1\. Company 00 \[NEW\] — Hot 100 · always-on · no decision maker identified · Employer · Proposal pilot · Casey · Touches 3 · last Nov 3 email · Casey\n   Page views: 1 this week · 4 since Oct 16 · active 3 of 8 weeks · identified people: 1 · pages: \/pricing, \/ \(home\) \+1 · titles: VP People\n   https:\/\/[^\n]+open=employer-e1/);
  assert.match(one.html, /open=employer-e1"[^>]*>Company 00<\/a><span style="[^"]*background:#FF9F57;color:#0B0D10;[^"]*">NEW<\/span><\/div><div[^>]*>Page views: 1 this week · 4 since Oct 16 · active 3 of 8 weeks · identified people: 1 · pages: \/pricing, \/ \(home\) \+1 · titles: VP People<\/div>/);
  assert.match(one.html, /border:1px solid #FF9F57;color:#FF9F57;[^"]*">Hot 100<\/span><div[^>]*>always-on · no decision maker identified<\/div>/);
  assert.equal(ALWAYS_ON_TAG, 'always-on · no decision maker identified');
  assert.match(one.html, /Employer · Proposal pilot · <span style="white-space:nowrap"><span style="[^"]*background:#C97626;[^"]*"><\/span>Casey<\/span>/);
  assert.match(one.html, />3 · last Nov 3 email · Casey<\/td>/);
  const two = buildVisitorEmail([co(1, { is_new: false, type: 'target', id: 't1', stage: 'researching', owner: 'Unassigned', owner_color: null }), co(2, { weeks: 0 })], { date: '2026-11-04' });
  assert.match(two.html, /background:#4FD1C5;color:#0B0D10;[^"]*">RETURNING<\/span>/);
  assert.match(two.html, /Target · Researching · <span style="white-space:nowrap"><span style="[^"]*background:#94A3B8;[^"]*"><\/span>Unassigned<\/span>/, 'a record without an owner: the grey dot');
  assert.match(two.html, /<span style="color:#A8B2C0">Not in Prospector<\/span> · <a href="[^"]*channel=website_visit"[^>]*>Add →<\/a>/);
  assert.match(two.html, /<span style="color:#6B7480">None yet<\/span>/);
  // FIX touch-truth T3: with the visitor's key, Add opens that one company; T2: an emailed company with no record still shows its touches.
  const keyed = buildVisitorEmail([co(3, { company_key: 'acme & sons', touches: { count: 2, at: '2026-11-02T18:00:00Z', by: null, what: 'email' } })], { date: '2026-11-04' });
  assert.match(keyed.html, /Not in Prospector<\/span> · <a href="[^"]*channel=website_visit&amp;visitors=acme%20%26%20sons"[^>]*>Add →<\/a>/);
  assert.match(keyed.text, / · Add → https:[^\n ]+visitors=acme%20%26%20sons · Touches 2 · last Nov 2 email\n/);
  assert.ok(!/None yet/.test(keyed.text), 'never "None yet" for an emailed company');
  // FIX url-params-on-business: built for a workspace, a row's link names it, so it opens there.
  const inB = buildVisitorEmail([co(3, { company_key: 'acme' }), co(4, { type: 'employer', id: 'e1' })], { date: '2026-11-04', businessId: B });
  assert.ok(inB.html.includes(`visitors=acme&amp;business=${B}"`) && inB.html.includes(`open=employer-e1&amp;business=${B}"`) && inB.text.includes(`visitors=acme&business=${B}`));
  assert.match(two.text, /2\. Company 02 \[NEW\] — Hot 98 · Not in Prospector · Add → https:[^\n]+channel=website_visit · Touches None yet\n   Page views: 2 this week · 8 since Oct 16 · active 0 of 8 weeks · identified people: 0 · pages: \/ \(home\)\n/);
  assert.ok(!/always-on/.test(two.text + two.html), 'no tag without the stored flag');
  for (const m of [one, two]) for (const part of [m.text, m.html.replace(/<[^>]+>/g, ' ')]) assert.ok(!/\bpeople\b/i.test(part.replace(NOTE, '').replace(/identified people|VP People/gi, '')), 'the word people only as "identified people" and in the footnote');
});

test('v2 E8 / V3: "How to read this" - the glossary, the band thresholds read from the ranked book (the scores route\'s weights, never constants here), the anonymous line with the cumulative count, the footer with the recipients link; html and text', () => {
  const overall = { rows: [], total: 0, prev_day: null, thresholds: { P1: 70, P2: 45, P3: 20 } };
  const m = buildVisitorEmail([co(0)], { date: '2026-11-04', overall, cumulative: { companies: 283, since: '2026-10-20' } });
  const read = [
    'HOW TO READ THIS', 'NEW / RETURNING — whether we had seen the company on the site before yesterday.',
    'Page view — one page loaded on our site.',
    'Visiting company — a US employer Apollo matched to at least one page view. Partners, companies outside the US and our own or contractor traffic are left out.',
    'Active week — a week (Apollo’s, starting Friday) in which a company had at least one page view.',
    'Identified person — someone Apollo can name; the only Apollo number that counts individuals.',
    'Tier — the title decides it: A sales-ready (a buyer seen, or an influencer with 2+ active weeks) · B employee-led interest · C the rest that pass the gate · Review = an Always-on company with no buyer or influencer seen. Worth a look = A or B.',
    'Always-on — a page view in every week since tracking began and no decision maker identified yet: the next task is to find the buyer.',
    'Pages — the paths Apollo reported on this pull.',
    'Intent — the Map\'s score, 0–100: Hot ≥ 70 · Warm 45–69 · Cool 20–44 · Cold < 20.',
    'In Prospector — the record type and stage, or "Not in Prospector" with an Add link.',
    'Most visitors stay anonymous; Apollo names a company only when it can match the traffic. 283 companies identified since Oct 20.',
    '', NOTE, '', '—', 'Sent by Prospector to the HomeLover team · manage recipients · Sales › Settings › Team emails',
  ].join('\n');
  assert.ok(m.text.endsWith(read), 'the five-term glossary (Visit is defined, never printed), then the footnote once, then the footer');
  assert.equal(NOTE, 'Page views, not people. Apollo matches visits to a company by its network and can’t count individuals unless it identifies them. Tracking started Oct 16. Identified people are the ones on our Apollo visitor list (last added Nov 13); Apollo may know more.');
  assert.equal(m.text.split(NOTE).length, 2, 'the footnote prints once');
  assert.match(m.html, /How to read this<\/div>\n<div[^>]*><b style="color:#C9D0D9">NEW \/ RETURNING<\/b> — whether we had seen the company on the site before yesterday\.<br><b[^>]*>Page view<\/b> — one page loaded on our site\.<br>/);
  assert.ok(m.html.includes(`${esc(NOTE)}</div>`) && m.html.split(esc(NOTE)).length === 2, 'the footnote once in the html');
  assert.ok(!/Visits · people|rolling 7-day counts/.test(m.text + m.html));
  assert.ok(m.html.includes(`Sent by Prospector to the HomeLover team · <a href="${esc(SETTINGS_URL)}" style="color:#AFC0FF;text-decoration:none">manage recipients</a> · Sales › Settings › Team emails`), 'the recipients link');
  assert.equal(thresholdWords(DEFAULT_WEIGHTS.thresholds), 'Hot ≥ 60 · Warm 40–59 · Cool 15–39 · Cold < 15');
  const plain = buildVisitorEmail([co(0)], { date: '2026-11-04' });
  assert.match(plain.text, /Intent — the Map's score, 0–100: Hot ≥ 60 · Warm 40–59 · Cool 15–39 · Cold < 15\./, 'no book = the scores route\'s defaults');
  assert.match(plain.text, /match the traffic\.\n\nPage views, not people\./, 'no cumulative = no count sentence');
  assert.equal(HIGH_INTENT_WORDS, 'tier A (sales-ready) or B (employee-led interest)');
  assert.equal(FOOTER_WORDS, 'Sent by Prospector to the HomeLover team · manage recipients · Sales › Settings › Team emails');
});

test('FIX touch-truth T2: Touches = "<n> · last <Mon d> <what> · <who>", "None yet" faint for a record without one and for a company not in Prospector; every A row has the four cells', () => {
  const at = '2026-11-03T18:00:00Z';
  const rows = [
    co(0, { type: 'partner', id: 'g1', touches: { count: 4, at, by: 'Casey', what: 'email' } }),
    co(1, { type: 'partner', id: 'g2', touches: { count: 4, at, by: 'Casey', what: 'call' } }),
    co(2, { type: 'partner', id: 'g3', touches: { count: 1, at, by: null, what: 'meeting' } }),
    co(3, { type: 'partner', id: 'g4', touches: { count: 4, at, by: 'Casey', what: 'note' } }),
    co(4, { type: 'employer', id: 'e1', touches: { count: 0, at: null, by: null, what: null } }),
    co(5),
  ];
  const m = buildVisitorEmail(rows, { date: '2026-11-04' });
  for (const t of ['4 · last Nov 3 email · Casey', '4 · last Nov 3 call · Casey', '1 · last Nov 3 meeting', '4 · last Nov 3 note · Casey']) {
    assert.ok(m.text.includes(` · Touches ${t}\n`), t);
    assert.ok(m.html.includes(`>${t}</td>`), `html ${t}`);
  }
  assert.equal((m.text.match(/ · Touches None yet\n/g) || []).length, 3, 'the new employer without a touch in A0 and A, the returning unmatched company in A');
  assert.equal((m.html.match(/<span style="color:#6B7480">None yet<\/span>/g) || []).length, 3);
  assert.ok(m.text.includes("Touches count our emails (Apollo), LinkedIn messages pasted in, calls, notes and to-dos; a stage or status move is not a touch; opens and visits are theirs.") && m.html.includes('opens and visits are theirs.'), 'the one line under the tables');
  const body = m.html.split('<tr>').filter(r => r.includes('<td width="40%"'));
  assert.equal(body.length, 3 + 6, '3 new rows in A0 + 6 qualified rows in A');
  for (const r of body) assert.equal((r.match(/<td width="\d+%"/g) || []).length, 4, 'four cells a row');
});

test('visitor-email-clarity V3 loader: touches come from the one reader (partner touch event, employer to-do kind only, never its text)', async () => {
  const mk = (n, type, id) => ({ id: `00000000-0000-4000-8000-00000000c00${n}`, business_id: B, company_key: `k${n}`, company_name: `Co ${n}`, visits_7d: 4, unique_visitors_7d: 1, top_paths: [], intent_score: 60 - n, priority: 'P2', matched_type: type, matched_id: id, pulled_on: '2026-11-04', seen_from: '2026-11-03', seen_to: '2026-11-04', created_at: '2026-11-04T14:00:00Z', updated_at: '2026-11-04T14:00:00Z' });
  const G = '00000000-0000-4000-8000-00000000e001', O = '00000000-0000-4000-8000-00000000e002', O2 = '00000000-0000-4000-8000-00000000e003';
  const s = sb({
    web_visits: [mk(1, 'partner', G), mk(2, 'employer', O), mk(3, 'employer', O2), mk(4, null, null)],
    sales_goals: [{ id: G, business_id: B, name: 'Co 1', pipeline_status: 'contacted', owner_user_id: U.m1, last_touch_at: '2026-11-03T17:00:00Z' }],
    sales_partner_events: [{ id: 'ev1', business_id: B, goal_id: G, event: 'touch', touch_type: 'call', at: '2026-11-03T17:00:00Z', by_user: U.m1 }],
    sales_opportunities: [{ id: O, business_id: B, organization: 'Co 2', stage: 'contacted', owner_user_id: U.m1, client_status: null }, { id: O2, business_id: B, organization: 'Co 3', stage: 'contacted', owner_user_id: null, client_status: null }],
    sales_week_goals: [{ id: 'w1', business_id: B, kind: 'todo', link_type: 'employer', link_id: O, status: 'done', completed_at: '2026-11-02T20:00:00Z', text: 'Call Jordan Visitorperson back', owner_user_id: U.m1 }],
  });
  const members = await loadMembers(s, B);
  const rows = await loadVisitorData(s, B, { window: dayWindowFor('2026-11-04'), members });
  const by = Object.fromEntries(rows.map(r => [r.company, r.touches]));
  assert.deepEqual(by['Co 1'], { count: 1, at: '2026-11-03T17:00:00Z', by: 'Casey', what: 'call' });
  assert.deepEqual(by['Co 2'], { count: 1, at: '2026-11-02T20:00:00Z', by: 'Casey', what: 'to-do' });
  assert.equal(by['Co 3'].count, 0);
  assert.equal(by['Co 4'].count, 0, 'no record and never emailed');
  const mail = buildVisitorEmail(rows, { date: '2026-11-04' });
  assert.ok(mail.text.includes(' · Touches 1 · last Nov 3 call · Casey\n') && mail.text.includes(' · Touches 1 · last Nov 2 to-do · Casey\n') && mail.text.includes(' · Touches None yet\n'));
  assert.ok(!/Jordan|Visitorperson|@|\d{3}-\d{3}-\d{4}/.test(mail.html + mail.text), 'no names, emails or phones');
});

test('the visitor email body carries titles only - no person names, emails or phones', async () => {
  const visit = { id: '00000000-0000-4000-8000-00000000c001', business_id: B, company_key: 'acme', company_name: 'Acme Health', visits_7d: 5, unique_visitors_7d: 2, top_paths: [{ path: '/pricing', visits: 3 }], intent_score: 71, priority: 'P1', matched_type: 'employer', matched_id: '00000000-0000-4000-8000-00000000d001', pulled_on: '2026-11-04', seen_from: '2026-11-03', seen_to: '2026-11-04', created_at: '2026-11-04T14:00:00Z', updated_at: '2026-11-04T14:00:00Z' };
  const s = sb({
    web_visits: [visit],
    sales_people: [{ id: 'p1', business_id: B, visit_id: visit.id, name: 'Jordan Visitorperson', title: 'VP People', archived_at: null }, { id: 'p2', business_id: B, visit_id: visit.id, name: 'Sam Otherperson', title: 'Benefits Lead 312-555-0199', archived_at: null }],
    sales_opportunities: [{ id: visit.matched_id, business_id: B, organization: 'Acme Health', stage: 'contacted', owner_user_id: U.m1, client_status: null }],
    sales_company_scores: [{ business_id: B, company_type: 'employer', company_id: visit.matched_id, score: 74, band: 'P1', duplicate_of: null, components: { meta: { name: 'Acme Health' } }, qual_tier: 'B', qual_points: 4, qual_parts: { company_key: 'acme', people: { count: 2 }, repeat: { weeks: 1 } }, qual_reason: null, qual_always_on: false }],
  });
  const members = await loadMembers(s, B);
  const rows = await loadVisitorData(s, B, { window: dayWindowFor('2026-11-04'), members });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].owner, 'Casey');
  assert.equal(rows[0].score, 74);
  const mail = buildVisitorEmail(rows, { date: '2026-11-04' });
  const body = mail.html + mail.text;
  assert.match(body, /Acme Health/);
  assert.match(body, /VP People/);
  assert.match(body, /\/pricing/);
  assert.ok(!/Jordan|Visitorperson|Otherperson|Sam /.test(body));
  assert.ok(!/@/.test(body));
  assert.ok(rows[0].is_new);
});

test('a stuck or failed pull never blocks the email: it sends with the stored data and says so', async () => {
  const s = sb({ visit_pull_runs: [{ business_id: B, status: 'ok', updated_at: '2026-11-03T14:31:00Z' }] });
  const g = graph();
  const r = await visitorEmailJob(s, B, { now: NOW, pull: async () => ({ status: 502, body: { error: 'Visitor pull failed: x' } }), deps: g.deps });
  assert.equal(r.status, 'sent');
  assert.match(Buffer.from(g.calls[0].mime.split('\r\n\r\n')[2].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8'), /Visitor pull failed at .* — numbers are from Tue, Nov 3/);
  const stuck = await cronPull(s, B, { pull: () => new Promise(() => {}), now: NOW, timeoutMs: 20 });
  assert.equal(stuck.ok, false);
  assert.match(stuck.error, /timed out/);
  let seen;
  await cronPull(s, B, { pull: async (_s, a) => { seen = a; return { status: 200, body: { ran: false, reason: 'Visitors already pulled today' } }; }, now: NOW });
  assert.equal(seen.trigger, 'cron');
  assert.equal(seen.userId, U.owner);
  assert.equal(seen.deadline, NOW + 5 * 60e3);
  // sync-memory-v1 D1: the pull's slot detail keeps the process memory after the pull and after the people history step.
  const both = await cronPull(s, B, { pull: async () => ({ status: 200, body: { ran: true } }), people: async () => ({ status: 200, body: { ran: true } }), now: NOW });
  assert.deepEqual(both.memory.steps.map(m => m.step), ['start', 'pull', 'people_history', 'end']);
});

const OPP = '00000000-0000-4000-8000-00000000e001';
const clientSeed = (minsAgo, lookalikes = 0) => ({
  sales_opportunities: [{ id: OPP, business_id: B, organization: 'Northwind Care', client_status: 'verbal_yes', eligible_now: 1200, eligible_added: 300, eligible_added_note: 'acquisition', expected_signing_date: '2026-12-01', expected_launch: '2027-01-15', source_kind: 'inbound', source_partner_id: null, owner_user_id: U.m1, champion: 'Dana Champion, VP HR', notes: 'HQ: Austin, TX', next_action: 'Send agreement', next_action_date: '2026-11-06', archived_at: null }],
  sales_client_events: [{ id: 'ev1', business_id: B, opportunity_id: OPP, kind: 'made_client', to_status: 'verbal_yes', at: new Date(NOW - minsAgo * 60e3).toISOString() }],
  sales_targets: Array.from({ length: lookalikes }, (_, i) => ({ id: `00000000-0000-4000-8000-0000000f00${String(i).padStart(2, '0')}`, business_id: B, name: `Lookalike ${i}`, employees: 900 + i, apollo_firmographics: { industry: 'Hospital & Health Care' }, evidence: `${lookalikeTag('Northwind Care')} (via connector) · similar size`, owner_team: i === 0 ? 'upside' : null, source_kind: 'lookalike', source_note: lookalikeTag('Northwind Care'), created_at: new Date(NOW - 60e3).toISOString() })),
});

test('the alert waits out the Undo window, waits for lookalikes up to 30 min, then sends without', async () => {
  const settings = seed().sales_team_email_settings[0];
  assert.equal((await dueAlerts(sb(clientSeed(1, 12)), B, settings, NOW)).length, 0); // inside the 2-min Undo
  assert.equal((await dueAlerts(sb(clientSeed(5)), B, settings, NOW)).length, 0); // waiting for lookalikes
  const withL = await dueAlerts(sb(clientSeed(5, 12)), B, settings, NOW);
  assert.equal(withL.length, 1);
  assert.equal(withL[0].lookalikes.length, 12);
  assert.equal((await dueAlerts(sb(clientSeed(WAIT_MIN + 1)), B, settings, NOW)).length, 1);
  assert.equal((await dueAlerts(sb(clientSeed(5, 12)), B, { ...settings, client_alert_since: new Date(NOW).toISOString() }, NOW)).length, 0); // made before setup
});

test('alert once per company: a second tick, an edit or a second instance never resends; Activity marks it sent', async () => {
  const s = sb(clientSeed(5, 12)), g = graph();
  const settings = s.db.sales_team_email_settings[0];
  const [due] = await dueAlerts(s, B, settings, NOW);
  const [a, b] = await Promise.all([sendClientAlert(s, B, due, g.deps), sendClientAlert(s, B, due, g.deps)]);
  assert.deepEqual([a?.status, b], ['sent', null]);
  s.db.sales_client_events.push({ id: 'ev2', business_id: B, opportunity_id: OPP, kind: 'status', from_status: 'verbal_yes', to_status: 'signed', at: new Date(NOW - 3 * 60e3).toISOString() });
  assert.equal((await dueAlerts(s, B, settings, NOW + 60e3)).length, 0);
  assert.equal(g.calls.length, 1);
  const mark = s.db.sales_client_events.find(e => e.kind === 'alert_sent');
  assert.equal(mark.meta.recipients, 2);
  assert.equal(mark.via, 'scheduler');
});

test('the alert body: the client\'s facts, the contact\'s title only, 10 lookalikes at the bottom with the Upside flag', () => {
  const row = clientSeed(5).sales_opportunities[0];
  const lk = clientSeed(5, 12).sales_targets;
  const m = buildClientAlert(row, { lookalikes: lk, partnerName: 'Harbor Benefits', network: { clients: 3, lives: 4500 }, ownerName: 'Casey' });
  assert.equal(m.subject, 'New client: Northwind Care — Verbal yes');
  assert.equal(m.lookalikes, 10);
  assert.match(m.text, /Primary contact: VP HR/);
  assert.ok(!/Dana|Champion/.test(m.text + m.html));
  assert.match(m.text, /Eligible lives: 1,200 eligible now · \+300 being added \(acquisition\)/);
  assert.match(m.text, /HQ: Austin, TX/);
  assert.match(m.text, /Referred by Harbor Benefits — Harbor Benefits's network: 3 clients · 4,500 lives/);
  assert.ok(m.text.indexOf('10 lookalikes') > m.text.indexOf('Next step'));
  assert.match(m.text, /1\. Lookalike 0 · 900 employees · Hospital & Health Care · similar size · Upside-owned/);
  assert.ok(!/Lookalike 10|Lookalike 11/.test(m.text));
  assert.ok(!/@/.test(m.text + m.html));
  assert.match(buildClientAlert(row, {}).text, /No lookalikes yet — run \/apollo-deals/);
});

test('REV2 T2: only the owner edits (sender, on / off, the list); members read counts only', async () => {
  const s = sb();
  const can = async id => (id === U.m1 ? { ...SENDS, account_email: MAIL.m1 } : id === U.owner ? SENDS : { ...SENDS, scopes: READS });
  const asMember = { businessId: B, userId: U.m1, isOwner: false, grantOf: can };
  assert.equal((await updateTeamEmails(s, { ...asMember, body: { visitor_on: false } })).status, 403);
  assert.equal((await addRecipient(s, { ...asMember, body: { address: 'new@example.test' } })).status, 403);
  assert.equal((await removeRecipient(s, { ...asMember, id: '00000000-0000-4000-8000-000000000001' })).status, 403);
  assert.equal((await sendTest(s, { ...asMember, body: { kind: 'visitor' } })).status, 403);
  const own = { businessId: B, userId: U.owner, isOwner: true, grantOf: can };
  assert.equal((await updateTeamEmails(s, { ...own, body: { sender_user_id: U.out } })).status, 400);
  assert.equal((await updateTeamEmails(s, { ...own, body: { sender_user_id: U.m2 } })).status, 409);
  assert.equal((await updateTeamEmails(s, { ...own, body: { sender_user_id: U.m1 } })).body.sender.first_name, 'Casey');
  assert.equal((await updateTeamEmails(s, { ...own, body: { to: 'x' } })).status, 400);
  const st = await teamEmailState(s, B, U.owner, { isOwner: true, grantOf: can });
  assert.equal(st.body.recipients.length, 4);
  assert.equal(st.body.recipients.find(r => r.id === 'r4').allowed, false);
  // Members at the domain who aren't on the list yet: one-click suggestions (the owner's two sign-ins -> one).
  assert.deepEqual(st.body.suggestions.map(x => x.first_name).sort(), ['Alex', 'Robin']);
});

test('REV2 T2: add / edit / remove validate the domain, the 25 cap and duplicates; every change is a counts-only Activity row with a 10 s Undo', async () => {
  const s = sb();
  const own = { businessId: B, userId: U.owner, isOwner: true, grantOf: async () => SENDS };
  assert.match((await addRecipient(s, { ...own, body: { address: 'someone@other.test' } })).body.error, /Only addresses at @example\.test/);
  assert.match((await addRecipient(s, { ...own, body: { address: 'not-an-email' } })).body.error, /Enter an email address/);
  assert.match((await addRecipient(s, { ...own, body: { address: MAIL.team1.toUpperCase() } })).body.error, /Already on the list/);
  const added = await addRecipient(s, { ...own, body: { member_user_id: U.m2, client_alert: false } });
  assert.equal(added.status, 200);
  assert.equal(added.body.count, 5);
  const row = s.db.sales_team_email_recipients.find(r => r.id === added.body.id);
  assert.deepEqual([row.address, row.visitor_email, row.client_alert], [MAIL.m2, true, false]);
  const flags = await editRecipient(s, { ...own, id: added.body.id, body: { client_alert: true } });
  assert.equal(row.client_alert, true);
  assert.equal((await undoChange(s, { ...own, id: flags.body.change_id })).status, 200);
  assert.equal(row.client_alert, false);
  const moved = await editRecipient(s, { ...own, id: added.body.id, body: { address: 'robin.m@example.test' } });
  assert.notEqual(moved.body.id, added.body.id);
  assert.ok(row.archived_at);
  await undoChange(s, { ...own, id: moved.body.change_id });
  assert.equal(row.archived_at, null);
  const gone = await removeRecipient(s, { ...own, id: added.body.id });
  assert.equal(gone.body.count, 4);
  assert.ok(s.db.sales_team_email_recipients.find(r => r.id === added.body.id).archived_at, 'archived, never deleted');
  assert.equal((await undoChange(s, { ...own, id: gone.body.change_id, now: Date.now() + UNDO_MS })).status, 409);
  assert.equal((await undoChange(s, { ...own, id: gone.body.change_id })).body.count, 5);
  assert.equal((await undoChange(s, { ...own, id: gone.body.change_id })).status, 409);
  assert.ok(!JSON.stringify(s.db.sales_team_email_changes).includes('@'));
  assert.deepEqual(s.db.sales_team_email_changes.map(c => c.action), ['add', 'edit', 'undo', 'edit', 'undo', 'remove', 'undo']);
  const full = sb({ sales_team_email_recipients: Array.from({ length: 25 }, (_, i) => ({ id: `f${i}`, business_id: B, address: `f${i}@example.test`, visitor_email: true, client_alert: true, added_at: '2026-11-04T01:00:00Z', archived_at: null })) });
  assert.match((await addRecipient(full, { ...own, body: { address: 'one-more@example.test' } })).body.error, /at most 25/);
});

test('rulings (2): one startup line, and the only node-cron schedule left in server.js is the SFDC compliance sync', () => {
  const list = hlJobs({ runApolloSync: async () => ({}), pull: async () => ({}), deps: {} });
  assert.equal(schedulerLine(list), 'apollo-sync 06:00 daily, visitor-pull 06:30 Mon-Fri (+ Sat-Sun by the weekend switch), team-visitor-email 07:00 Mon-Fri (+ Sat-Sun by the weekend switch), team-weekly-email 07:00 Fri (by its switch), funnel-snapshot 06:45 1st of the month, team-funnel-email 07:15 1st of the month (by its switch), team-plan-email 07:20 1st of the month (by its switch), weekly-actuals 06:30 Mon, team-monday-email 07:10 Mon (by its switch), client-alerts each minute (America/Los_Angeles)');
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.deepEqual(server.match(/cron\.schedule\(\s*'[^']*'/g), ["cron.schedule('0 */6 * * *'"]);
  assert.equal((server.match(/HomeLover scheduler on: /g) || []).length, 1);
  assert.equal((server.match(/startScheduler\(/g) || []).length, 1);
  assert.match(server, /if \(!hlSchedulerStarted && process\.env\.RENDER === 'true'\)/);
});

test('rulings (4): on a cron day (no page load) the 06:30 job pulls visitors AND visitor people; 07:00 carries them', async () => {
  const s = sb();
  const visit = { id: '00000000-0000-4000-8000-00000000c101', business_id: B, company_key: 'globex', company_name: 'Globex Benefits', visits_7d: 3, unique_visitors_7d: 2, top_paths: [{ path: '/employers', visits: 2 }], intent_score: 60, priority: 'P2', matched_type: null, matched_id: null, pulled_on: '2026-11-04', seen_from: '2026-11-03', seen_to: '2026-11-04', created_at: '2026-11-04T14:30:00Z', updated_at: '2026-11-04T14:30:00Z' };
  const seen = { pull: [], people: [] };
  const pull = async (sb_, a) => { seen.pull.push(a.trigger); sb_.db.web_visits.push(visit); sb_.db.visit_pull_runs.push({ business_id: B, status: 'ok', kind: 'daily', updated_at: visit.updated_at }); return { status: 200, body: { ran: true, run: { calls: 3 }, credits: 1 } }; };
  const people = async (sb_, a) => {
    if (seen.people.length) return { status: 200, body: { ran: false, reason: 'Visitor people already pulled today' } };
    seen.people.push(a.userId);
    sb_.db.sales_people.push({ id: 'pp1', business_id: B, visit_id: visit.id, name: 'Lee Personname', title: 'Head of Total Rewards', archived_at: null });
    (sb_.db.sales_visit_qualifications ||= []).push({ business_id: B, company_key: 'globex', company_name: 'Globex Benefits', qual_tier: 'C', qual_points: 2, qual_parts: { people: { count: 1 }, repeat: { weeks: 1 } }, qual_reason: null, qual_always_on: false, archived_at: null });
    return { status: 200, body: { ran: true, calls: 3, credits: 0, counts: { added: 1 } } };
  };
  const g = graph();
  const jobs = hlJobs({ runApolloSync: async () => ({}), pull, people, deps: g.deps }).filter(j => j.at && j.name !== 'apollo-sync');
  const scopes = async () => [B], log = () => {};
  const at630 = Date.parse('2026-11-04T14:30:00Z'), at700 = NOW;
  await tick(s, { jobs, scopes, now: at630, log });
  const pullSlot = s.db.sales_job_slots.find(x => x.job === 'visitor-pull');
  assert.equal(pullSlot.status, 'ok');
  assert.deepEqual(pullSlot.detail.people, { ran: true, calls: 3, credits: 0, added: 1 });
  assert.deepEqual(seen.people, [U.owner]);
  assert.equal(s.db.sales_people.length, 1);
  await tick(s, { jobs, scopes, now: at700, log });
  const emailSlot = s.db.sales_job_slots.find(x => x.job === 'team-visitor-email');
  assert.equal(emailSlot.detail.status, 'sent');
  assert.equal(emailSlot.detail.people_credits, 0);
  assert.equal(seen.people.length, 1); // 07:00 asked again; the once-a-day guard answered "already pulled"
  assert.deepEqual(seen.pull, ['cron', 'cron']);
  const body = Buffer.from(g.calls[0].mime.split('\r\n\r\n')[2].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(body, /Globex Benefits/);
  assert.match(body, /Page views: 3 this week · 0 since Oct 16 · active 0 of 3 weeks · identified people: 1 · pages: \/employers · titles: Head of Total Rewards/);
  assert.ok(!/Lee|Personname/.test(body));
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /people: people\.runPeopleHistoryPull/);
});

// ---- FIX visitor-email-top10-v1 ---------------------------------------------------------------------------------------
const bookRow = (i, extra = {}) => ({ rank: i + 1, company: `Ranked ${String(i).padStart(2, '0')}`, type: 'employer', id: `00000000-0000-4000-8000-0000000ab0${String(i).padStart(2, '0')}`, score: 90 - i, band: i < 2 ? 'P1' : 'P2', stage: 'contacted', owner: 'Casey', owner_color: '#C97626', trend: ['up', 'down', 'flat', 'new'][i % 4], prev_score: i % 4 === 3 ? null : 90 - i + (i % 4 === 0 ? -5 : i % 4 === 1 ? 5 : 0), touches: i % 2 ? { count: 0, at: null, by: null, what: null } : { count: 2, at: '2026-11-03T17:00:00Z', by: 'Casey', what: 'call' }, ...extra });

test('v2 E5-E7: three lists in order - New yesterday (A0) · Worth a look yesterday (A) · Top 10 right now, whole book (B) - in html and text; a company in all three appears in all three; trend ▲ ▼ — with the hues; the subject per E10', () => {
  const overall = { rows: Array.from({ length: 10 }, (_, i) => bookRow(i)), total: 435, prev_day: '2026-11-03', thresholds: DEFAULT_WEIGHTS.thresholds };
  const both = co(0, { company: 'Ranked 03', type: 'employer', id: overall.rows[3].id, stage: 'contacted', owner: 'Casey', owner_color: '#C97626', is_new: true });
  const m = buildVisitorEmail([both, co(1), co(2)], { date: '2026-11-04', overall });
  assert.equal(m.subject, 'Website visitors · Tue Nov 3 — 2 new, 3 worth a look, top: Ranked 00');
  assert.deepEqual([m.new_rows, m.rows, m.overall], [2, 3, 10]);
  const heads = [...m.html.matchAll(/<th [^>]*>([^<]+)<\/th>/g)].map(x => x[1]);
  assert.deepEqual(heads, ['Company · why', 'Intent', 'In Prospector · owner', 'Touches', 'Company · why', 'Intent', 'In Prospector · owner', 'Touches', 'Company', 'Intent', 'Trend', 'In Prospector · owner', 'Touches']);
  const h = m.html;
  assert.ok(h.indexOf('>New yesterday<span') < h.indexOf('>Worth a look yesterday<span') && h.indexOf('>Worth a look yesterday<span') < h.indexOf('>Top 10 right now — whole book</div>'), 'A0, A, B in order');
  assert.match(h, /New yesterday<span style="[^"]*background:#FF9F57;[^"]*">NEW<\/span>/);
  assert.match(h, /Worth a look yesterday<span style="[^"]*background:#4FD1C5;[^"]*">RETURNING<\/span>/);
  assert.match(h, /2 companies we had never seen on the site before\. 1 already in Prospector — Add puts the rest on the Map as targets\./);
  assert.match(h, /All 3 in tier A or B, ranked by intent\. Worth a look = tier A \(sales-ready\) or B \(employee-led interest\)\./);
  assert.match(h, /All 435 ranked companies in the Map&#39;s order, not just yesterday&#39;s visitors\. ▲ ▼ = score change since the last email\./);
  assert.equal((h.match(/Ranked 03/g) || []).length, 3, 'in all three lists');
  assert.match(h, /color:#3DD68C">▲ 85→90</); assert.match(h, /color:#FF7878">▼ 94→89</); assert.match(h, /color:#6B7480">—</); assert.match(h, /color:#6B7480">new</);
  assert.match(h, /all 3 on the Map →<\/a>/);
  const t = m.text;
  assert.ok(t.indexOf('NEW YESTERDAY') < t.indexOf('WORTH A LOOK YESTERDAY') && t.indexOf('WORTH A LOOK YESTERDAY') < t.indexOf('TOP 10 RIGHT NOW — WHOLE BOOK'));
  assert.match(t, /1\. Ranked 00 — Hot 90 · ▲ 85→90 · Employer · Contacted · Casey · /);
  assert.match(t, /2\. Ranked 01 — Hot 89 · ▼ 94→89 · /);
  assert.match(t, /3\. Ranked 02 — Warm 88 · — · /);
  assert.match(t, /4\. Ranked 03 — Warm 87 · new · /);
  assert.match(t, / · Touches 2 · last Nov 3 call · Casey\n/);
  assert.equal((t.match(/^\d+\. /gm) || []).length, 2 + 3 + 10, '2 in A0 + 3 in A + 10 in B');
  assert.ok(!/@|\d{3}-\d{3}-\d{4}/.test(m.html + m.text), 'no address, no phone');
  // A quiet day keeps all three sections: the two one-liners, then B.
  const quiet = buildVisitorEmail([], { date: '2026-11-04', overall });
  assert.match(quiet.text, /No identified visitors yesterday[\s\S]*NEW YESTERDAY\nNo new companies yesterday\.\n\nWORTH A LOOK YESTERDAY\nNo company in tier A or B yesterday[\s\S]*TOP 10 RIGHT NOW — WHOLE BOOK[\s\S]*1\. Ranked 00 — Hot 90/);
  assert.equal(quiet.subject, 'Website visitors · Tue Nov 3 — 0 new, 0 worth a look, top: Ranked 00');
  assert.equal((quiet.html.match(/table-layout:fixed/g) || []).length, 1, 'only B has a table');
});

test('V1 loader: the ranked book = the Map order with live / duplicates / closed / Deprioritized out, top 10, trend vs the last snapshot, last touch from the panel source', async () => {
  const id = n => `00000000-0000-4000-8000-0000000ac0${String(n).padStart(2, '0')}`;
  const G = id(99);
  const sc = (n, score, extra = {}, meta = {}) => ({ business_id: B, company_type: 'employer', company_id: id(n), score, band: score >= 60 ? 'P1' : 'P2', closed: false, flagged_out: false, duplicate_of: null, components: { meta: { name: `Co ${n}`, owner_user_id: U.m1, stage: 'contacted', ...meta } }, ...extra });
  const s = sb({
    sales_company_scores: [
      ...Array.from({ length: 12 }, (_, n) => sc(n, 80 - n)),
      sc(20, 99, { flagged_out: true }), sc(21, 98, { duplicate_of: id(0) }), sc(22, 97, { closed: true }), sc(23, 96, {}, { fit: { level: 'deprioritized' } }),
      { business_id: B, company_type: 'partner', company_id: G, score: 85, band: 'P1', closed: false, flagged_out: false, duplicate_of: null, components: { meta: { name: 'Partner Co', owner_user_id: U.m2, last_touch_at: '2026-11-03T17:00:00Z' } } },
      { business_id: OTHER, company_type: 'employer', company_id: id(50), score: 100, band: 'P1', closed: false, flagged_out: false, duplicate_of: null, components: { meta: { name: 'Theirs' } } },
    ],
    sales_company_score_days: [
      { business_id: B, company_type: 'partner', company_id: G, day: '2026-11-03', score: 80, band: 'P1' },
      { business_id: B, company_type: 'employer', company_id: id(0), day: '2026-11-03', score: 82, band: 'P1' },
      { business_id: B, company_type: 'employer', company_id: id(1), day: '2026-11-03', score: 79, band: 'P1' },
      { business_id: B, company_type: 'employer', company_id: id(0), day: '2026-11-01', score: 10, band: 'P4' },
    ],
    sales_goals: [{ id: G, business_id: B, name: 'Partner Co', pipeline_status: 'contacted', owner_user_id: U.m2, last_touch_at: '2026-11-03T17:00:00Z' }],
    sales_partner_events: [{ id: 'ev1', business_id: B, goal_id: G, event: 'touch', touch_type: 'email', at: '2026-11-03T17:00:00Z', by_user: U.m2 }],
  });
  const book = await loadRankedBook(s, B, { now: NOW, members: await loadMembers(s, B) });
  assert.equal(book.total, 13, '12 employers + the partner; live, duplicate, closed, deprioritized and the other workspace out');
  assert.equal(book.prev_day, '2026-11-03');
  assert.deepEqual(book.rows.map(r => r.company).slice(0, 3), ['Partner Co', 'Co 0', 'Co 1']);
  assert.equal(book.rows.length, 10);
  assert.deepEqual(book.rows.map(r => [r.rank, r.trend, r.prev_score]).slice(0, 4), [[1, 'up', 80], [2, 'down', 82], [3, 'flat', 79], [4, 'new', null]]);
  assert.deepEqual(book.rows[0].touches, { count: 1, at: '2026-11-03T17:00:00Z', by: 'Robin', what: 'email' });
  assert.deepEqual([book.rows[0].owner, book.rows[1].owner], ['Robin', 'Casey']);
  assert.ok(!book.rows.some(r => ['Theirs', 'Co 20', 'Co 21', 'Co 22', 'Co 23'].includes(r.company)));
});

test('V3a: the email catches up until 12:00 LA, not after; past the window one tick writes one missed row, the next tick none', async () => {
  const quiet = () => {};
  let runs = 0;
  const jobs = [{ name: VISITOR_EMAIL_JOB, at: '07:00', days: WEEKDAYS, catchup_min: EMAIL_CATCHUP_MIN, run: async () => { runs += 1; return { status: 'sent' }; } }];
  const scopes = async () => [B];
  const at = hm => laInstant('2026-11-04', hm);
  const late = sb();
  await tick(late, { jobs, scopes, now: at('11:59'), log: quiet });
  assert.equal(runs, 1, 'a tick at 11:59 still sends');
  assert.equal(missedSlots(jobs, at('11:59')).length, 0);
  const tooLate = sb();
  await tick(tooLate, { jobs, scopes, now: at('12:00'), log: quiet });
  assert.equal(runs, 1, 'a tick at 12:00 does not send');
  assert.deepEqual(tooLate.db.sales_job_slots.map(r => [r.job, r.scope, r.slot, r.status, r.detail]), [[VISITOR_EMAIL_JOB, B, '2026-11-04 07:00', 'error', { missed: true, reason: MISSED_REASON }]]);
  await tick(tooLate, { jobs, scopes, now: at('12:01'), log: quiet });
  await tick(tooLate, { jobs, scopes, now: at('18:00'), log: quiet });
  assert.equal(tooLate.db.sales_job_slots.length, 1, 'one missed row per slot');
  assert.equal(runs, 1);
  assert.equal(missedSlots(jobs, laInstant('2026-11-07', '13:00')).length, 0, 'Saturday has no slot to miss');
  assert.equal(schedulerState.last_tick_at, new Date(at('18:00')).toISOString(), 'V3c: the state records the last tick');
});

test('V3b: Needs attention line - sent today = ok with the count; a missed or failed row = failed with the reason + Send now; no row after noon = missed; due words before', () => {
  const settings = { visitor_on: true };
  const at = hm => laInstant('2026-11-04', hm);
  const sentRow = { slot: '2026-11-04 07:00', status: 'ok', detail: { status: 'sent', recipients: 4 }, claimed_at: '2026-11-04T15:00:01Z', finished_at: '2026-11-04T15:00:06Z' };
  assert.deepEqual([visitorEmailLine(null, [], at('08:00')).status, visitorEmailLine(null, [], at('08:00')).line], ['ok', 'Not set up']);
  assert.deepEqual([visitorEmailLine({ visitor_on: false }, [], at('08:00')).status, visitorEmailLine({ visitor_on: false }, [], at('08:00')).line], ['ok', 'Off in Settings › Team emails']);
  const ok = visitorEmailLine(settings, [sentRow], at('08:00'));
  assert.deepEqual([ok.status, ok.line, ok.last_at], ['ok', 'Sent Wed to 4 recipients', '2026-11-04T15:00:06Z']);
  const missed = visitorEmailLine(settings, [{ slot: '2026-11-04 07:00', status: 'error', detail: { missed: true, reason: MISSED_REASON }, claimed_at: '2026-11-04T20:00:00Z', finished_at: '2026-11-04T20:00:00Z' }], at('13:00'));
  assert.deepEqual([missed.status, missed.error, missed.send_now], ['failed', `Visitor email: missed Wed — ${MISSED_REASON}`, true]);
  const blocked = visitorEmailLine(settings, [{ slot: '2026-11-04 07:00', status: 'ok', detail: { status: 'needs_reconnect', recipients: 0 }, claimed_at: '2026-11-04T15:00:01Z', finished_at: '2026-11-04T15:00:08Z' }], at('08:00'));
  assert.deepEqual([blocked.status, blocked.error, blocked.send_now], ['failed', 'Visitor email: needs_reconnect Wed', true]);
  const gone = visitorEmailLine(settings, [{ ...sentRow, slot: '2026-11-03 07:00' }], at('13:00'));
  assert.deepEqual([gone.status, gone.error, gone.last_at], ['failed', 'Visitor email: missed Wed — no scheduler slot by 12:00', '2026-11-04T15:00:06Z']);
  assert.deepEqual([visitorEmailLine(settings, [], at('06:00')).line, visitorEmailLine(settings, [], at('09:00')).line, visitorEmailLine(settings, [], laInstant('2026-11-07', '13:00')).line], ['Due at 7:00 AM', 'Due — the scheduler catches up until noon', 'Next on a weekday at 7:00 AM']);
  assert.ok(!JSON.stringify([ok, missed, blocked, gone]).includes('@'));
});

test('V3b: Send now - owner / admin only; runs the job from stored data and writes the day\'s slot; refused once today\'s email went out', async () => {
  const s = sb();
  const calls = [];
  const job = async (_s, bid, o) => { calls.push([bid, o.pull]); return { status: 'sent', recipients: 2, rows: 3, overall: 10 }; };
  assert.equal((await sendNow(s, { businessId: B, isAdmin: false, now: NOW, job })).status, 403);
  const r = await sendNow(s, { businessId: B, isAdmin: true, now: NOW, job });
  assert.deepEqual([r.status, r.body], [200, { status: 'sent', recipients: 2, rows: 3, overall: 10, again: false }]);
  assert.deepEqual(calls, [[B, null]], 'the same job, no pull');
  const row = s.db.sales_job_slots[0];
  assert.deepEqual([row.job, row.scope, row.slot, row.status, row.detail], [VISITOR_EMAIL_JOB, B, '2026-11-04 07:00', 'ok', { status: 'sent', recipients: 2, rows: 3, overall: 10, via: 'send_now', manual: { by: null, name: null, at: '2026-11-04T15:00:00.000Z', status: 'sent', recipients: 2, again: false } }]);
  const again = await sendNow(s, { businessId: B, isAdmin: true, now: NOW, job });
  assert.deepEqual([again.status, again.body.error, calls.length], [409, "Today's visitor email already went out to 2 recipients", 1]);
  // A blocked sender: the slot says so and Send now stays offered (the line reads failed), no second copy of anything.
  const s2 = sb();
  const b = await sendNow(s2, { businessId: B, isAdmin: true, now: NOW, job: async () => ({ status: 'needs_reconnect', recipients: 0, error: RECONNECT_NOTE }) });
  assert.deepEqual([b.status, b.body.status, s2.db.sales_job_slots[0].status, s2.db.sales_job_slots[0].detail.error], [200, 'needs_reconnect', 'error', RECONNECT_NOTE]);
  assert.equal(visitorEmailLine({ visitor_on: true }, s2.db.sales_job_slots, NOW + 3600e3).status, 'failed');
});

test('V2 / V1 job: "Send a test to me only" and the 07:00 job both carry list B; the test send goes to the mailbox alone', async () => {
  const id = n => `00000000-0000-4000-8000-0000000ad0${String(n).padStart(2, '0')}`;
  const s = sb({ sales_company_scores: Array.from({ length: 3 }, (_, n) => ({ business_id: B, company_type: 'employer', company_id: id(n), score: 70 - n, band: 'P1', closed: false, flagged_out: false, duplicate_of: null, components: { meta: { name: `Book ${n}` } } })) });
  const g = graph();
  const r = await visitorEmailJob(s, B, { now: NOW, pull: null, deps: g.deps, test: true });
  assert.deepEqual([r.status, r.recipients, r.rows, r.overall], ['sent', 1, 0, 3]);
  const mime = g.calls[0].mime;
  assert.deepEqual(toOf(mime), [MAIL.owner]);
  const text = Buffer.from(mime.split('\r\n\r\n')[2].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(text, /TOP 10 RIGHT NOW — WHOLE BOOK[\s\S]*1\. Book 0 — Hot 70 · new/);
  const subject = Buffer.from(mime.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1], 'base64').toString('utf8');
  assert.equal(subject, 'Website visitors · Tue Nov 3 — 0 new, 0 worth a look, top: Book 0');
});

// ---- follow-up addition: list A gates, rank, why, never padded; Send to team now (check / again / manual) -----------
import { highIntent, detailOf, rankVisitors } from './visitorEmail.js';

test('gates: worth a look is the stored tier, A or B - the email holds no rule of its own (qualification-score-v2 Stage 3); a band, a person, weeks or pages alone never decide it', () => {
  const bare = (over = {}, f = {}) => ({ figures: fig({ views: 1, weeks: 1, ...f }), pages: 1, band: 'P3', ...over });
  assert.deepEqual(['A', 'B', 'C', 'NQ', null].map(tier => highIntent(bare({ tier }))), [true, true, false, false, false]);
  assert.equal(highIntent(bare({ tier: 'C', band: 'P1', pages: 9 }, { identified: 3, weeks: 6 })), false, 'Hot, identified people, 6 active weeks and 9 pages on tier C: not worth a look');
  assert.equal(highIntent(bare({ tier: 'B', band: 'P4', pages: 0 }, { weeks: 0 })), true, 'Cold on tier B: worth a look');
});

test('v2 V1 rank: score desc, then page views this week, then pages, then the name; line 2 reads "Page views: 2 this week · 8 since Oct 16 · active 3 of 8 weeks · identified people: 2 · pages: /pricing, / (home) +2 · titles: VP HR, Analyst"', () => {
  const rows = [
    co(0, { company: 'Score only', score: 99, views: 1, pages: 1 }),
    co(1, { company: 'Pages', score: 10, views: 1, pages: 5 }),
    co(2, { company: 'Views', score: 10, views: 3, pages: 1 }),
    co(3, { company: 'Buyer', score: 5, buyers: 1, identified: 2, weeks: 3, pages: 4, paths: ['/pricing', '/'], titles: ['VP HR', 'Analyst'] }),
    co(4, { company: 'Also 10', score: 10, views: 3, pages: 1 }),
  ];
  assert.deepEqual(rankVisitors(rows).map(r => r.company), ['Score only', 'Also 10', 'Views', 'Pages', 'Buyer']);
  assert.equal(detailOf(rows[3]), 'Page views: 2 this week · 8 since Oct 16 · active 3 of 8 weeks · identified people: 2 · pages: /pricing, / (home) +2 · titles: VP HR, Analyst');
  assert.equal(detailOf(co(9, { weeks: 0, pages: 0, paths: [] })), 'Page views: 2 this week · 8 since Oct 16 · active 0 of 8 weeks · identified people: 0', 'identified people always prints, 0 included, with the footnote below');
});

test('v2 never padded: 4 qualify of 14 visited -> 4 rows in A under "All 4 qualified", "10 in other tiers · all 14 on the Map →"; A0 caps at 10 with "Showing 10 of 14"; 0 qualify says why; the subject counts', () => {
  const rows = Array.from({ length: 14 }, (_, i) => co(i, { weeks: 1, pages: 1, band: i < 4 ? 'P2' : 'P3', identified: 0 }));
  const m = buildVisitorEmail(rows, { date: '2026-11-04' });
  assert.deepEqual([m.rows, m.new_rows, m.qualified, m.visited, m.more, m.new, m.returning], [4, 7, 4, 14, 0, 7, 7]);
  assert.equal(m.subject, 'Website visitors · Tue Nov 3 — 7 new, 4 worth a look');
  assert.match(m.text, /WORTH A LOOK YESTERDAY\nAll 4 in tier A or B, ranked by intent\. Worth a look = tier A \(sales-ready\) or B \(employee-led interest\)\.\n1\. /);
  assert.match(m.text, /\n10 in other tiers · all 14 on the Map → https:/);
  assert.match(m.html, /<div[^>]*>10 in other tiers · <a href="[^"]*view=priorities"[^>]*>all 14 on the Map →<\/a><\/div>/);
  assert.equal((m.text.match(/^\d+\. /gm) || []).length, 7 + 4);
  const none = buildVisitorEmail(rows.map(r => ({ ...r, tier: 'C' })), { date: '2026-11-04' });
  assert.deepEqual([none.rows, none.qualified, none.visited], [0, 0, 14]);
  assert.match(none.text, /WORTH A LOOK YESTERDAY\nNo company in tier A or B yesterday \(tier A \(sales-ready\) or B \(employee-led interest\)\)\.\n14 in other tiers · all 14 on the Map →/);
  assert.match(none.html, /No company in tier A or B yesterday/);
  assert.equal((none.text.match(/^\d+\. /gm) || []).length, 7, 'A0 still lists the new');
  const many = buildVisitorEmail(Array.from({ length: 14 }, (_, i) => co(i, { is_new: true })), { date: '2026-11-04' });
  assert.deepEqual([many.new_rows, many.new], [10, 14]);
  assert.match(many.text, /14 companies we had never seen on the site before\. None are in Prospector yet — Add puts them on the Map as a target\.\n1\. [\s\S]*10\. [^\n]+\n[^\n]+\n[^\n]+\nShowing 10 of 14 · all 14 on the Map → https:/);
  assert.match(many.html, /Showing 10 of 14 · <a href="[^"]*view=priorities"[^>]*>all 14 on the Map →<\/a>/);
});

test('loader: pages = top_paths length, buyers from sales_settings.buyer_titles (buyer titles listed first), last touch read for qualified rows only', async () => {
  const visit = (n, extra) => ({ id: `00000000-0000-4000-8000-00000000f00${n}`, business_id: B, company_key: `k${n}`, company_name: `Co ${n}`, visits_7d: 2, unique_visitors_7d: 1, top_paths: [{ path: '/pricing' }, { path: '/about' }, { path: '/jobs' }], intent_score: 40, priority: 'P3', matched_type: null, matched_id: null, pulled_on: '2026-11-04', seen_from: '2026-11-03', seen_to: '2026-11-04', created_at: '2026-11-04T10:00:00Z', updated_at: '2026-11-04T10:00:00Z', ...extra });
  const s = sb({
    sales_settings: [{ business_id: B, buyer_titles: ['hr', 'benefits'] }],
    web_visits: [visit(1, { first_visit: '2026-10-20', last_visit: '2026-11-03', weekly: [{ week_start: '2026-10-16', count: 3 }, { week_start: '2026-10-23', count: 0 }, { week_start: '2026-10-30', count: 2 }] }), visit(2, { top_paths: [], unique_visitors_7d: 1 })],
    sales_visit_qualifications: [{ business_id: B, company_key: 'k1', company_name: 'Co 1', qual_tier: 'B', qual_points: 3, qual_parts: { people: { count: 2 }, repeat: { weeks: 2 } }, qual_reason: null, qual_always_on: true, archived_at: null }],
    sales_people: [{ id: 'p1', business_id: B, visit_id: '00000000-0000-4000-8000-00000000f001', name: 'Jordan Visitorperson', title: 'Analyst', archived_at: null }, { id: 'p2', business_id: B, visit_id: '00000000-0000-4000-8000-00000000f001', name: 'Sam Otherperson', title: 'VP HR', archived_at: null }],
  });
  const rows = await loadVisitorData(s, B, { window: dayWindowFor('2026-11-04'), members: await loadMembers(s, B) });
  const by = Object.fromEntries(rows.map(r => [r.company, r]));
  assert.deepEqual([by['Co 1'].pages, by['Co 1'].buyers, by['Co 1'].titles], [3, 1, ['VP HR', 'Analyst']]);
  assert.deepEqual(by['Co 1'].figures, { this_week: 2, since_start: 5, start: '2026-10-16', active_weeks: 2, weeks_total: 3, identified: 2, always_on: true }, 'the figures are visitorMetrics’ (identified people + always-on = the stored qualification)');
  assert.equal(by['Co 2'].figures.identified, 0);
  assert.deepEqual(by['Co 1'].paths, ['/pricing', '/about']);
  assert.equal(detailOf(by['Co 1']), 'Page views: 2 this week · 5 since Oct 16 · active 2 of 3 weeks · identified people: 2 · pages: /pricing, /about +1 · titles: VP HR, Analyst');
  assert.deepEqual([by['Co 2'].pages, by['Co 2'].figures.identified, highIntent(by['Co 2'])], [0, 0, false]);
  const mail = buildVisitorEmail(rows, { date: '2026-11-04' });
  assert.deepEqual([mail.rows, mail.qualified, mail.visited], [1, 1, 2]);
  assert.ok(!/Jordan|Visitorperson|Otherperson|Sam |@/.test(mail.html + mail.text));
});

test('Send to team now: check answers sent_today without sending; again = owner only, sends a second copy and keeps the scheduled fields; the attention line says "(manual, Alex)"', async () => {
  const s = sb({ sales_job_slots: [{ job: VISITOR_EMAIL_JOB, scope: B, slot: '2026-11-04 07:00', status: 'ok', detail: { status: 'sent', recipients: 4, rows: 10 }, claimed_at: '2026-11-04T15:00:01Z', finished_at: '2026-11-04T15:00:06Z' }] });
  const calls = [];
  const job = async () => { calls.push(1); return { status: 'sent', recipients: 4, rows: 10, overall: 10 }; };
  const chk = await sendNow(s, { businessId: B, userId: U.owner, isAdmin: true, isOwner: true, check: true, now: NOW + 3.5 * 3600e3, job });
  assert.deepEqual([chk.status, chk.body, calls.length], [200, { sent_today: true, sent_at: '2026-11-04T15:00:06Z', recipients: 4, manual: null }, 0]);
  const plain = await sendNow(s, { businessId: B, userId: U.owner, isAdmin: true, isOwner: true, now: NOW + 3.5 * 3600e3, job });
  assert.deepEqual([plain.status, plain.body.sent_at, calls.length], [409, '2026-11-04T15:00:06Z', 0]);
  assert.equal((await sendNow(s, { businessId: B, userId: U.m1, isAdmin: true, isOwner: false, again: true, now: NOW, job })).status, 403, 'an admin who is not the owner cannot send a second copy');
  const again = await sendNow(s, { businessId: B, userId: U.owner, isAdmin: true, isOwner: true, again: true, now: NOW + 3.5 * 3600e3, job });
  assert.deepEqual([again.status, again.body.status, again.body.again, calls.length], [200, 'sent', true, 1]);
  const row = s.db.sales_job_slots[0];
  assert.deepEqual([row.status, row.detail.status, row.detail.recipients, row.detail.rows], ['ok', 'sent', 4, 10], 'the scheduled fields stay');
  assert.deepEqual(row.detail.manual, { by: U.owner, name: 'Alex', at: '2026-11-04T18:30:00.000Z', status: 'sent', recipients: 4, again: true });
  const line = visitorEmailLine({ visitor_on: true }, s.db.sales_job_slots, NOW + 4 * 3600e3);
  assert.deepEqual([line.status, line.line, line.last_at], ['ok', 'Sent Wed 10:30 AM (manual, Alex) to 4 recipients', '2026-11-04T18:30:00.000Z']);
  const chk2 = await sendNow(s, { businessId: B, userId: U.owner, isAdmin: true, isOwner: true, check: true, now: NOW + 4 * 3600e3, job });
  assert.deepEqual([chk2.body.sent_at, chk2.body.manual.name], ['2026-11-04T18:30:00.000Z', 'Alex'], 'check reports the latest copy');
  // A missed day: the first manual send fills the slot (no second confirm needed) and the line reads manual too.
  const s2 = sb();
  const first = await sendNow(s2, { businessId: B, userId: U.owner, isAdmin: true, isOwner: true, now: NOW + 6 * 3600e3, job });
  assert.deepEqual([first.status, first.body.again, s2.db.sales_job_slots[0].status, s2.db.sales_job_slots[0].detail.manual.again], [200, false, 'ok', false]);
  assert.match(visitorEmailLine({ visitor_on: true }, s2.db.sales_job_slots, NOW + 7 * 3600e3).line, /^Sent Wed 1:00 PM \(manual, Alex\) to 4 recipients$/);
  assert.ok(!JSON.stringify([chk.body, again.body, line]).includes('@'));
});

// ---- FIX visitor-email-v2 ----------------------------------------------------------------------------------------------
test('v2: the Nov 5 fixture (25 visited, 9 new, 16 qualified, Hilton on top) reads the E10 subject word for word; the data tables carry % widths only, no <style> / <script> / <img>, no "@"', () => {
  const rows = Array.from({ length: 25 }, (_, i) => co(i, { is_new: i < 9, weeks: i < 16 ? 2 : 1, pages: 1, band: i < 2 ? 'P1' : i < 23 ? 'P3' : 'P4', score: i < 2 ? 70 - i : 30 - i, ...(i === 9 ? { company: 'Hilton', type: 'employer', id: 'e1', stage: 'contacted', owner: 'Cyrus', owner_color: '#C97626' } : {}) }));
  const overall = { rows: [{ ...bookRow(0), company: 'Hilton', score: 78, band: 'P1', trend: 'up', prev_score: 76 }, bookRow(1)], total: 401, prev_day: '2026-11-05', thresholds: DEFAULT_WEIGHTS.thresholds };
  const m = buildVisitorEmail(rows, { date: '2026-11-06', overall, cumulative: { companies: 283, since: '2026-10-20' } });
  assert.equal(m.subject, 'Website visitors · Thu Nov 5 — 9 new, 16 worth a look, top: Hilton');
  assert.match(m.text, /^HOMELOVER · WEBSITE VISITORS · YESTERDAY\nThu Nov 5 — 25 companies visited, 9 for the first time\n[^\n]*Sent Fri 7:00 AM\./);
  assert.match(m.text, /25 visited · 9 new · 16 returning · 16 worth a look\nIntent of yesterday's 25: Hot 2 · Warm 0 · Cool 21 · Cold 2 · already in Prospector: 1 employer · 0 targets · 0 partners · 24 not yet/);
  assert.match(m.text, /The 10 strongest of the 16 in tier A or B, ranked by intent\./);
  assert.match(m.text, /\nand 6 more in tier A or B · 9 in other tiers · all 25 on the Map → https:/);
  const tables = m.html.split('<table').slice(1).filter(t => t.includes('table-layout:fixed'));
  assert.equal(tables.length, 3, 'A0, A, B');
  for (const t of tables) {
    const widths = [...t.matchAll(/<t[dh] width="([^"]+)"/g)].map(x => x[1]);
    assert.ok(widths.length > 0 && widths.every(w => /^\d+%$/.test(w)), `every cell a % width: ${widths.slice(0, 5)}`);
    assert.ok([...t.split('</table>')[0].matchAll(/<t[dh] [^>]*>/g)].every(x => !/width:\s*\d+px|width="\d+"/.test(x[0])), 'no px width on a cell');
  }
  for (const t of tables.slice(0, 2)) { const pct = [...t.split('</tr>')[0].matchAll(/<th width="(\d+)%"/g)].map(x => Number(x[1])); assert.equal(pct.reduce((a, b) => a + b, 0), 100); assert.equal(pct.length, 4); }
  assert.ok(!/<img|<style|<script/i.test(m.html));
  assert.ok(!/@/.test(m.html + m.text));
  assert.ok(!m.html.includes('visits (Apollo, rolling 7 d)') && !m.html.includes('CUMULATIVE') && !m.html.includes('Windows: the list'), 'the old copy is gone');
});

test('v2 V3 loader: loadRankedBook carries the band thresholds from sales_settings.score_weights (the scores route\'s merge), the defaults without a row', async () => {
  const id = n => `00000000-0000-4000-8000-0000000ae0${String(n).padStart(2, '0')}`;
  const scores = [{ business_id: B, company_type: 'employer', company_id: id(1), score: 66, band: 'P1', closed: false, flagged_out: false, duplicate_of: null, components: { meta: { name: 'Co 1' } } }];
  const members = await loadMembers(sb(), B);
  const custom = await loadRankedBook(sb({ sales_company_scores: scores, sales_settings: [{ business_id: B, score_weights: { thresholds: { P1: 70, P2: 45, P3: 20 } } }] }), B, { now: NOW, members });
  assert.deepEqual(custom.thresholds, { P1: 70, P2: 45, P3: 20 });
  const plain = await loadRankedBook(sb({ sales_company_scores: scores }), B, { now: NOW, members });
  assert.deepEqual(plain.thresholds, DEFAULT_WEIGHTS.thresholds);
  const mail = buildVisitorEmail([], { date: '2026-11-04', overall: custom });
  assert.match(mail.text, /Hot ≥ 70 · Warm 45–69 · Cool 20–44 · Cold < 20/);
});

// ---- visitor-trend-v1 Stage 1 (T4 + R5).
test('T4: weekend_on OFF (default) - a Saturday tick runs neither the pull nor the email for the workspace and marks nothing missed; ON - both run; the switch itself fires nothing', async () => {
  let pulls = 0, mails = 0;
  const jobs = [
    { name: 'visitor-pull', at: '06:30', days: EVERY_DAY, days_for: weekendDaysFor, scope: 'team', run: async () => { pulls++; return { ok: true }; } },
    { name: 'team-visitor-email', at: '07:00', days: EVERY_DAY, days_for: weekendDaysFor, scope: 'team', catchup_min: 300, run: async () => { mails++; return { ok: true }; } },
  ];
  const sat = Date.parse('2026-11-14T15:05:00Z'); // Sat Nov 14, 07:05 PST: both slots inside their catch-up
  const s = sb();
  assert.deepEqual(await weekendDaysFor(s, B), WEEKDAYS);
  assert.equal(await scopeDue(jobs[0], s, B, sat), false);
  assert.deepEqual(await tick(s, { jobs, scopes: async () => [B], now: sat, log: () => {} }), []);
  assert.deepEqual([pulls, mails, s.db.sales_job_slots.length], [0, 0, 0], 'off: no run, no slot row, no missed row');
  const late = Date.parse('2026-11-14T23:30:00Z'); // 15:30 PST, both windows closed
  await tick(s, { jobs, scopes: async () => [B], now: late, log: () => {} });
  assert.equal(s.db.sales_job_slots.length, 0, 'off: a closed Saturday window is not "missed"');
  // The owner turns it on: a settings write only - no pull, no send.
  const r = await updateTeamEmails(s, { businessId: B, userId: U.owner, body: { weekend_on: true }, isOwner: true, grantOf: async () => SENDS });
  assert.deepEqual([r.status, r.body.weekend_on, pulls, mails], [200, true, 0, 0]);
  assert.deepEqual(await weekendDaysFor(s, B), EVERY_DAY);
  assert.equal(await scopeDue(jobs[0], s, B, sat), true);
  const ran = await tick(s, { jobs, scopes: async () => [B], now: sat, log: () => {} });
  assert.deepEqual([ran.map(x => `${x.job} ${x.status}`), pulls, mails], [['visitor-pull ok', 'team-visitor-email ok'], 1, 1]);
  // A weekday is unchanged either way; a member cannot flip the switch; a non-boolean is refused.
  assert.equal(await scopeDue(jobs[0], s, B, Date.parse('2026-11-16T15:05:00Z')), true);
  assert.equal((await updateTeamEmails(s, { businessId: B, userId: U.m1, body: { weekend_on: false }, isOwner: false })).status, 403);
  assert.equal((await updateTeamEmails(s, { businessId: B, userId: U.owner, body: { weekend_on: 'yes' }, isOwner: true })).status, 400);
});

test('T4 / R4: the state carries weekend_on and the measured pull runs this LA month (daily + backfill, ok only); the window a weekend send covers is yesterday only, so Monday covers Sunday', async () => {
  const s = sb({ visit_pull_runs: [
    { id: 'p1', business_id: B, la_date: '2026-11-02', kind: 'daily', status: 'ok', calls: 4, credits: 0 }, { id: 'p2', business_id: B, la_date: '2026-11-03', kind: 'daily', status: 'ok', calls: 10, credits: 0 },
    { id: 'p3', business_id: B, la_date: '2026-11-03', kind: 'people', status: 'ok', calls: 3, credits: 0 }, { id: 'p4', business_id: B, la_date: '2026-10-27', kind: 'backfill', status: 'ok', calls: 5, credits: 0 },
    { id: 'p5', business_id: B, la_date: '2026-11-04', kind: 'daily', status: 'error', calls: 1, credits: 0 },
  ] });
  assert.deepEqual(await pullRunsThisMonth(s, B, NOW), { month: '2026-11', runs: 2, credits: 0, calls_min: 4, calls_max: 10 });
  const st = await teamEmailState(s, B, U.owner, { isOwner: true, grantOf: async () => SENDS, now: NOW });
  assert.deepEqual([st.body.weekend_on, st.body.pull_runs_month], [false, { month: '2026-11', runs: 2, credits: 0, calls_min: 4, calls_max: 10 }]);
  assert.deepEqual(dayWindowFor('2026-11-09', { weekendOn: true }).days, ['2026-11-08'], 'Monday covers Sunday only');
  assert.deepEqual(dayWindowFor('2026-11-08', { weekendOn: true }).days, ['2026-11-07']);
  assert.deepEqual(dayWindowFor('2026-11-07', { weekendOn: true }).days, ['2026-11-06']);
  assert.deepEqual(dayWindowFor('2026-11-09').days, ['2026-11-06', '2026-11-07', '2026-11-08'], 'off: the Monday window is Fri-Sun as before');
});

test('R5 parity: on the Nov 5 fixture the trend route and the visitor email give the same NEW / RETURNING answer per company', async () => {
  const mk = (id, n, seen_from, seen_to, pulled_on = seen_to) => ({ id: `00000000-0000-4000-8000-00000000d1${id}`, business_id: B, company_key: `k${n}`, company_name: `Co ${n}`, visits_7d: 1, unique_visitors_7d: 2, top_paths: [], intent_score: 50, priority: 'P3', matched_type: null, matched_id: null, pulled_on, seen_from, seen_to });
  const rows = [
    mk('01', 1, '2026-11-05', '2026-11-06'), // Thu Nov 5, Co 1: listed Oct 20 -> RETURNING
    mk('02', 2, '2026-11-05', '2026-11-06'), // Co 2: never before -> NEW
    mk('03', 3, '2026-11-05', '2026-11-06'), // Co 3: seen in the Oct 27 backfill -> RETURNING
    mk('04', 1, '2026-10-20', '2026-10-21'),
    mk('05', 3, '2026-10-13', '2026-10-27', '2026-10-27'),
  ];
  const runs = [{ id: 'bf', business_id: B, la_date: '2026-10-27', kind: 'backfill', status: 'ok', window_start: '2026-10-13', window_end: '2026-10-27' }];
  const s = sb({ web_visits: rows, visit_pull_runs: runs });
  const mail = await loadVisitorData(s, B, { window: dayWindowFor('2026-11-06'), members: await loadMembers(s, B) });
  const trend = buildTrend({ rows, runs, today: '2026-11-10', days: 30 }).windows.find(w => w.label === 'Thu Nov 5');
  const fromMail = Object.fromEntries(mail.map(r => [r.company.replace('Co ', 'k'), r.is_new]));
  const fromTrend = Object.fromEntries(trend.company_keys.map(k => [k, trend.new_keys.includes(k)]));
  assert.deepEqual(fromMail, { k1: false, k2: true, k3: false });
  assert.deepEqual(fromTrend, fromMail, 'one rule, one answer');
  assert.deepEqual([trend.companies, trend.new, trend.returning], [3, 1, 2]);
});

// ---- visitor-trend-v1 Stage 2 (T3).
test('T3: the 7-window strip - the LAST 7 of the trend route\'s windows as one table row ("Thu 5" over "25 (9 new)" and a bar of % cells: NEW P1 / RETURNING P3 / the rest), every width a %, no px anywhere, the "30-day graph →" link to the report; the text part lists the same windows; no trend = no strip; the job hands the route\'s trend to the builder', async () => {
  const w = (d, companies, fresh, visits) => ({ start: `2026-10-${d}`, end: `2026-10-${d + 1}`, days: [`2026-10-${d}`], label: `Day ${d}`, merged: 1, companies, new: fresh, returning: companies - fresh, visits_7d: visits, company_keys: [], new_keys: [], record_keys: [] });
  const windows = [w(20, 4, 4, 9), w(21, 6, 2, 10), w(22, 20, 10, 40), w(23, 0, 0, 0), w(24, 36, 24, 83), w(25, 19, 7, 40), w(26, 32, 16, 71), w(27, 15, 4, 40), w(28, 39, 19, 79)];
  const strip = trendStrip({ windows });
  assert.equal(strip.windows, 7);
  assert.equal((strip.html.match(/<td width="14%"/g) || []).length, 7, 'seven cells of floor(100 / 7) %');
  assert.ok(!strip.html.includes('>Tue 20<') && !strip.html.includes('>Wed 21<') && strip.html.includes('>Thu 22<') && strip.html.includes('>Wed 28<'), 'the last seven');
  const widths = [...strip.html.matchAll(/width="([^"]+)"/g)].map(x => x[1]);
  assert.ok(widths.length > 20 && widths.every(x => /^\d+%$/.test(x)), `every width a %: ${widths.slice(0, 6)}`);
  assert.ok(!/width:\s*\d+px|width="\d+"/.test(strip.html));
  // Wed 28: 39 of max 39 -> NEW 19/39 = 49 %, RETURNING 20/39 = 51 %, nothing left; Day 23: 0 companies -> the empty bar only.
  assert.match(strip.html, /<td width="49%" style="height:8px;background:#FF9F57[^>]*>&nbsp;<\/td><td width="51%" style="height:8px;background:#4FD1C5/);
  assert.match(strip.html, /<td width="100%" style="height:8px;background:#1E242C/);
  assert.ok(strip.html.includes(`href="${esc(TREND_URL)}"`) && strip.html.includes('30-day graph →'));
  assert.ok(TREND_URL.endsWith('&channel=website_visit&visitors=1'));
  assert.ok(!/<img|<svg|<style|<script/i.test(strip.html));
  assert.match(strip.text, /^COMPANIES IDENTIFIED · LAST 7 PULL WINDOWS\nDay 22 · 20 companies \(10 new\) · 40 page views, this week\n/);
  assert.match(strip.text, /Day 28 · 39 companies \(19 new\) · 79 page views, this week\nCompanies identified per day · new \/ returning · 30-day graph → https:/);
  assert.ok(strip.html.includes('Companies identified per day · new / returning ·') && (strip.html.match(/30-day graph →/g) || []).length === 1, 'E1: the caption, the link once');
  assert.equal(trendStrip(null), null);
  assert.equal(trendStrip({ windows: [] }), null);
  const m = buildVisitorEmail([], { date: '2026-11-06', trend: { windows } });
  assert.equal(m.strip, 7);
  // FIX email-simplify-v1 E1: the strip is the first block of the body - under the subhead, above the stat tiles.
  assert.ok(m.html.indexOf('Open the Map →') < m.html.indexOf('Companies identified · last 7 pull windows') && m.html.indexOf('Companies identified · last 7 pull windows') < m.html.indexOf('companies on the site yesterday') && m.html.indexOf('companies on the site yesterday') < m.html.indexOf('New yesterday'), 'subhead, strip, tiles, lists');
  assert.ok(m.text.indexOf('COMPANIES IDENTIFIED') < m.text.indexOf('0 visited · 0 new'), 'text: the strip before the tile line');
  assert.match(m.text, /COMPANIES IDENTIFIED · LAST 7 PULL WINDOWS/);
  const none = buildVisitorEmail([], { date: '2026-11-06' });
  assert.equal(none.strip, 0);
  assert.ok(!none.html.includes('30-day graph') && !none.text.includes('30-day graph'));
  // The job: a stored pull window -> one bar in the strip of the test send.
  const s = sb({ web_visits: [{ id: '00000000-0000-4000-8000-00000000e001', business_id: B, company_key: 'k1', company_name: 'Co 1', visits_7d: 3, unique_visitors_7d: 1, top_paths: [], intent_score: 20, priority: 'P3', matched_type: null, matched_id: null, pulled_on: '2026-11-03', seen_from: '2026-11-02', seen_to: '2026-11-03' }] });
  const g = graph();
  const r = await visitorEmailJob(s, B, { now: NOW, pull: null, deps: g.deps, test: true });
  assert.deepEqual([r.status, r.strip], ['sent', 1]);
  const text = Buffer.from(g.calls[0].mime.split('\r\n\r\n')[2].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(text, /COMPANIES IDENTIFIED · LAST 1 PULL WINDOWS\nMon Nov 2 · 1 company \(1 new\) · 3 page views, this week/);
  assert.ok(!/@/.test(m.html + m.text));
});

test('email-funnel-v1 F4: the three tables from the funnel route body - steps with their share of delivered (cohort words), the two rates with their fractions, this week vs last week; % widths only, no px, no img / svg, no address; the text part; above the stat tiles in the builder; nothing when delivered rows do not reach Oct 26 (R5); the job hands the route body to the builder and the test send carries the tables', async () => {
  const { loadFunnel } = await import('../funnelRoutes.js');
  const { funnelTables } = await import('./visitorEmail.js');
  const NOW4 = Date.parse('2026-11-04T15:00:00Z'); // Wed Nov 4
  const del = (id, contact, day, at, account = null) => ({ business_id: B, apollo_message_id: id, contact_id: contact, account_id: account, mailbox: 'box@example.test', delivered_at: at, delivered_day: day, sequence_id: '', step: 1 });
  const seedFunnel = (ready = true) => ({
    sales_email_delivered: [...(ready ? [del('f0', 'c0', '2026-10-26', '2026-10-26T15:00:00Z')] : []), del('f1', 'c1', '2026-11-03', '2026-11-03T15:00:00Z', 'a1'), del('f2', 'c2', '2026-11-03', '2026-11-03T15:10:00Z', 'a2'), del('f3', 'c3', '2026-11-03', '2026-11-03T15:20:00Z', 'a3'), del('f4', 'c1', '2026-10-28', '2026-10-28T15:00:00Z', 'a1')],
    sales_sequenced_accounts: [{ business_id: B, account_id: 'a1', name: 'Co 1' }, { business_id: B, account_id: 'a2', name: 'Co 2' }, { business_id: B, account_id: 'a3', name: 'Co 3' }],
    web_visits: [{ id: '00000000-0000-4000-8000-00000000e011', business_id: B, company_key: 'co 1', company_name: 'Co 1', visits_7d: 3, unique_visitors_7d: 1, top_paths: [], intent_score: 20, priority: 'P3', matched_type: null, matched_id: null, pulled_on: '2026-11-04', seen_from: '2026-11-03', seen_to: '2026-11-04' }],
    sales_email_activity: [{ id: 'fe1', business_id: B, apollo_message_id: 'f1', event: 'open', occurred_at: '2026-11-03T18:00:00Z', user_agent: null, tracking_service: null }],
    sales_email_messages: [{ business_id: B, apollo_message_id: 'f2', delivered_at: '2026-11-03T15:10:00Z', replied: true, reply_class: 'willing_to_meet', replied_at: '2026-11-04T10:00:00Z', replied_seen_at: null }],
  });
  const body = (await loadFunnel(sb(seedFunnel()), B, { windows: ['7d', '30d', 'this_week', 'last_week'], custom: { from: '2026-11-03', to: '2026-11-03' }, now: NOW4 })).body;
  assert.equal(body.ready, true);
  assert.deepEqual([body.windows.window.delivered, body.windows.window.companies_visited, body.windows.window.human_opens, body.windows.window.replies], [3, 1, 1, 1]);
  const t = funnelTables(body, { when: 'yesterday' });
  assert.equal(t.tables, 3);
  assert.ok(t.html.includes('>Email funnel<') && t.html.includes('>Email → site<') && t.html.includes('>This week vs last week<'));
  assert.ok(t.html.includes('opens, clicks, replies and meetings are of emails sent that day/week, so far'), 'the cohort words');
  assert.ok(t.html.includes('>Yesterday<') && t.html.includes('>Last 7 d<') && t.html.includes('>Last 30 d<') && t.html.includes('>This week<') && t.html.includes('>Last week<'));
  assert.match(t.html, /<b style="color:#E9ECF0">3<\/b>/, 'delivered yesterday');
  assert.match(t.html, /1 <span style="color:#6B7480">· 33\.3 %<\/span>/, 'a step with its share');
  assert.match(t.html, /<b style="color:#E9ECF0">33\.3 %<\/b><\/span> <span style="color:#6B7480">· 1 of 3 companies<\/span>/, 'the company rate with its fraction');
  assert.match(t.html, /· 0 of 3 people<\/span>/);
  assert.ok(t.html.includes('The funnel starts Oct 26'));
  assert.ok(!t.html.includes('▲') && !t.html.includes('▼'), 'no arrow until 60 days');
  const widths = [...t.html.matchAll(/width="([^"]+)"/g)].map(x => x[1]);
  assert.ok(widths.length >= 12 && widths.every(w => /^\d+%$/.test(w)), `every width a % (${widths.slice(0, 5)})`);
  assert.ok(!/width:\s*\d+px|width="\d+"/.test(t.html) && !/<img|<svg|<style|<script/i.test(t.html) && !/@/.test(t.html + t.text));
  assert.match(t.text, /^EMAIL FUNNEL · YESTERDAY · LAST 7 D · LAST 30 D \(opens, clicks, replies, meetings of emails sent that day\/week, so far\)\ndelivered {11}3 {21}3 {21}5/);
  assert.match(t.text, /\nEMAIL → SITE\nCompany rate {8}33\.3 % \(1 of 3\) {7}33\.3 % \(1 of 3\) {7}33\.3 % \(1 of 3\)\nPerson rate/);
  assert.match(t.text, /\nTHIS WEEK VS LAST WEEK · this · last · change\ndelivered {11}3 {21}2 {21}\+1\n/);
  // FIX email-simplify-v1 E2: OFF by default - no table in the HTML or the text, whatever the route says.
  const off = buildVisitorEmail([], { date: '2026-11-04', funnel: body });
  assert.equal(off.funnel, 0);
  assert.ok(!off.html.includes('>Email funnel<') && !off.html.includes('>Email → site<') && !off.html.includes('This week vs last week') && !/EMAIL FUNNEL|EMAIL → SITE|THIS WEEK VS LAST WEEK/.test(off.text));
  const WINS = [{ start: '2026-11-03', end: '2026-11-04', days: ['2026-11-03'], label: 'Tue Nov 3', companies: 4, new: 2, returning: 2, visits_7d: 9 }];
  const m = buildVisitorEmail([], { date: '2026-11-04', funnel: body, funnelTablesOn: true, trend: { windows: WINS } });
  assert.equal(m.funnel, 3);
  assert.ok(m.html.indexOf('Companies identified · last 1 pull windows') < m.html.indexOf('>Email funnel<') && m.html.indexOf('>Email funnel<') < m.html.indexOf('companies on the site yesterday'), 'E3: under the strip, above the stat tiles');
  assert.ok(m.text.indexOf('COMPANIES IDENTIFIED') < m.text.indexOf('EMAIL FUNNEL') && m.text.indexOf('EMAIL FUNNEL') < m.text.indexOf('0 visited · 0 new'));
  assert.ok(!/@/.test(m.text) && !/@/.test(off.text));
  assert.equal(funnelTables(null), null);
  const notReady = (await loadFunnel(sb(seedFunnel(false)), B, { windows: ['7d', '30d', 'this_week', 'last_week'], custom: { from: '2026-11-03', to: '2026-11-03' }, now: NOW4 })).body;
  assert.equal(notReady.ready, false);
  assert.equal(funnelTables(notReady), null);
  assert.equal(buildVisitorEmail([], { date: '2026-11-04', funnel: notReady, funnelTablesOn: true }).funnel, 0);
  // The job: the route body reaches the builder; the test send's text part opens with the tables.
  const g = graph();
  const on = sb(seedFunnel());
  on.db.sales_team_email_settings[0].funnel_tables = true;
  const r = await visitorEmailJob(on, B, { now: NOW4, pull: null, deps: g.deps, test: true });
  assert.deepEqual([r.status, r.funnel], ['sent', 3]);
  const text = Buffer.from(g.calls[0].mime.split('\r\n\r\n')[2].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(text, /EMAIL FUNNEL · YESTERDAY · LAST 7 D · LAST 30 D/);
  assert.match(text, /Company rate {8}33\.3 % \(1 of 3\)/);
  const notReadyOn = sb(seedFunnel(false));
  notReadyOn.db.sales_team_email_settings[0].funnel_tables = true;
  const none = await visitorEmailJob(notReadyOn, B, { now: NOW4, pull: null, deps: graph().deps, test: true });
  assert.equal(none.funnel, 0);
  // The switch off (the default): the job never reads the funnel and the text part carries no table.
  const g2 = graph();
  const offJob = await visitorEmailJob(sb(seedFunnel()), B, { now: NOW4, pull: null, deps: g2.deps, test: true });
  assert.deepEqual([offJob.status, offJob.funnel], ['sent', 0]);
  assert.ok(!/EMAIL FUNNEL|EMAIL → SITE/.test(Buffer.from(g2.calls[0].mime.split('\r\n\r\n')[2].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8')));
});

test('FIX email-simplify-v1 E2: funnel_tables - off in the state by default, the owner alone flips it, a non-boolean is refused, the switch sends nothing; the test route reply carries strip, funnel and the subject, no address', async () => {
  // The test send runs on the real clock (sendTest passes no now), so the row is dated off today: a fixed November date
  // fell out of the strip's 30-day window on Dec 3 and the strip count went to 0.
  const day = n => new Date(Date.parse(`${laClock(Date.now()).date}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const s = sb({ web_visits: [{ id: '00000000-0000-4000-8000-00000000e021', business_id: B, company_key: 'k1', company_name: 'Co 1', visits_7d: 3, unique_visitors_7d: 1, top_paths: [], intent_score: 20, priority: 'P3', matched_type: null, matched_id: null, pulled_on: day(-1), seen_from: day(-2), seen_to: day(-1) }] });
  const g = graph();
  const own = { businessId: B, userId: U.owner, isOwner: true, grantOf: async () => SENDS };
  assert.equal((await teamEmailState(s, B, U.owner, { isOwner: true, grantOf: own.grantOf })).body.funnel_tables, false);
  assert.equal((await updateTeamEmails(s, { businessId: B, userId: U.m1, body: { funnel_tables: true }, isOwner: false })).status, 403);
  assert.equal((await updateTeamEmails(s, { ...own, body: { funnel_tables: 'yes' } })).status, 400);
  const r = await updateTeamEmails(s, { ...own, body: { funnel_tables: true } });
  assert.deepEqual([r.status, r.body.funnel_tables, g.calls.length, s.db.sales_team_email_sends.length], [200, true, 0, 0]);
  assert.equal((await updateTeamEmails(s, { ...own, body: { funnel_tables: false } })).body.funnel_tables, false);
  // Before the migration: the settings load without the column, the state has no switch, the PATCH says which file to run.
  const pending = { ...s, from: t => (t === 'sales_team_email_settings' ? { select: cols => (/funnel_tables/.test(cols) ? { eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703', message: 'column sales_team_email_settings.funnel_tables does not exist' } }) }) } : s.from(t).select(cols)) } : s.from(t)) };
  const { loadSettings } = await import('./send.js');
  assert.equal((await loadSettings(pending, B)).funnel_tables_pending, true);
  assert.ok(!('funnel_tables' in (await teamEmailState(pending, B, U.owner, { isOwner: true, grantOf: own.grantOf })).body));
  const p = await updateTeamEmails(pending, { ...own, body: { funnel_tables: true } });
  assert.deepEqual([p.status, p.body.migration_pending], [503, true]);
  const t = await sendTest(s, { businessId: B, body: { kind: 'visitor' }, isOwner: true, deps: { ...g.deps, now: () => NOW } });
  assert.deepEqual([t.status, t.body.status, t.body.strip, t.body.funnel, typeof t.body.subject], [200, 'sent', 1, 0, 'string']);
  assert.ok(!/@/.test(JSON.stringify(t.body)));
});

test('FIX touch-truth T4: auto_add_cap - the state carries the cap (25 until set), the owner alone sets a whole number 0-500 into sales_settings, nothing else changes and nothing is sent', async () => {
  const { teamEmailState, updateTeamEmails } = await import('./settings.js');
  const s = sb({ sales_settings: [] });
  const grantOf = async () => null;
  assert.equal((await teamEmailState(s, B, U.m1, { isOwner: true, grantOf })).body.auto_add_cap, 25);
  assert.equal((await updateTeamEmails(s, { businessId: B, userId: U.m2, body: { auto_add_cap: 5 }, isOwner: false, grantOf })).status, 403);
  for (const bad of [-1, 501, 2.5, '5', null]) assert.equal((await updateTeamEmails(s, { businessId: B, userId: U.m1, body: { auto_add_cap: bad }, isOwner: true, grantOf })).status, 400, String(bad));
  const sendsBefore = (s.db.sales_team_email_sends || []).length;
  const ok = await updateTeamEmails(s, { businessId: B, userId: U.m1, body: { auto_add_cap: 5 }, isOwner: true, grantOf });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.auto_add_cap, 5);
  assert.deepEqual(s.db.sales_settings.map(r => [r.business_id, r.auto_create_daily_cap]), [[B, 5]]);
  assert.equal((s.db.sales_team_email_sends || []).length, sendsBefore);
  assert.equal((await updateTeamEmails(s, { businessId: B, userId: U.m1, body: { auto_add_cap: 0 }, isOwner: true, grantOf })).body.auto_add_cap, 0);
});
