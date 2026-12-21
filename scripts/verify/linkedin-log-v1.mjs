// linkedin-log-v1 - live on localhost as Jack over the real sales workspace: ONE real thread (inbox/linkedin-thread.txt,
// gitignored) filed on its person, undone, filed again and KEPT. Names and titles only are printed, never the words.
//   caffeinate -i node scripts/verify/linkedin-log-v1.mjs [--cap <seconds>]
// DECLARED before it runs:
//   scope: 2 page loads (1440, 390), about 90 data requests · est. 90 s · cap 300 s (--cap)
//   PAID: 0 Claude · 0 Apollo · sends 0
//   writes (KEPT, declared by the go): file -> Undo -> file again = 12 sales_person_events rows (4 touches, their 4 undo
//   rows, 4 touches), 2 sales_linkedin_replies rows, 2 to-dos (the first dropped by the Undo) with their events, and the
//   person's profile link if the person had none. Nothing else may move.
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { readOnlyBrowser } from './lib/readOnlyBrowser.mjs';
import { axeViolations } from './lib/axe.mjs';
import { overflow, overflowLine } from './lib/overflow.mjs';
import { watch } from './lib/watch.mjs';
import { loadWeekInputs, weekMeasures } from '../../api/sales/weeklyTargets.js';
import { mondayOf, addDays } from '../../src/utils/weeklyTargets.js';
import { laDateString } from '../../api/sales/laDate.js';

const SPEC = 'linkedin-log-v1', STAGE = 'linkedin-log-v1';
const DECLARED_REQUESTS = 90;
const KEPT = {
  sales_person_events: 'the touches of the kept paste, and the undone touches + undo rows of the declared Undo',
  sales_linkedin_replies: 'the replies of the kept paste',
  sales_week_goals: 'the "Reply with dates" to-do of the kept paste, and the one the declared Undo dropped',
  sales_todo_events: 'the events of those two to-dos',
};
const WATCHED = [...Object.keys(KEPT), 'sales_people', 'sales_prospect_state', 'partner_contacts', 'sales_partner_events', 'sales_opportunities', 'sales_targets'];
const ALLOW_POST = [/\/goals\/people\/[^/]+\/linkedin(\/plan)?$/, /\/goals\/linkedin\/(match|batches\/[^/]+\/undo)$/];
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : fallback; };
const CAP_S = arg('--cap', 300);

const h = await readOnlyBrowser({ port: 3990, capMs: CAP_S * 1000, allowPost: ALLOW_POST });
const B = h.workspace.id, T0 = Date.now();
const THREAD = fs.readFileSync(path.join(h.ROOT, 'inbox', 'linkedin-thread.txt'), 'utf8');
const OUT = path.join(h.ROOT, '.screenshots', SPEC), REPORT = path.join(h.ROOT, 'audits', `${STAGE}-live.txt`);
fs.mkdirSync(OUT, { recursive: true });
const lines = [], results = [], pngs = [], n2 = {};
let requests = 0, violations = 0;
const say = line => { console.log(line); lines.push(line); };
const check = async (name, fn) => {
  try { const detail = await fn(); results.push(true); say(`[${Math.round((Date.now() - T0) / 1000)}s] PASS ${name}${detail ? ` - ${detail}` : ''}`); }
  catch (e) { results.push(false); say(`[${Math.round((Date.now() - T0) / 1000)}s] FAIL ${name} - ${e.message.split('\n')[0]}`); }
};
const isData = u => (u.host.startsWith('localhost') && /^\/(api|proxy)\//.test(u.pathname)) || u.host === h.SUPA_HOST;
const api = (page, method, p, body) => page.evaluate(async ([m, url, b]) => { const r = await fetch(url, { method: m, headers: b ? { 'Content-Type': 'application/json' } : undefined, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, [method, `/api/sales/${B}/goals${p}`, body || null]);
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const thisWeek = mondayOf(laDateString(new Date())), lastWeek = addDays(thisWeek, -7);
const replies = async () => { const inputs = await loadWeekInputs(h.svc, B); return [lastWeek, thisWeek].map(w => weekMeasures(inputs, w).replies); };
const word = r => r.map((m, i) => `${i ? 'this week' : 'last week'} ${m.value} (Apollo ${m.detail.apollo} + LinkedIn ${m.detail.linkedin})`).join(' · ');

say(`${STAGE} · declared: 2 page loads, about ${DECLARED_REQUESTS} data requests · cap ${CAP_S} s · paid 0 · Apollo 0 · kept writes: ${Object.keys(KEPT).join(', ')}`);
let tables = null;
try {
  tables = await watch(h.svc, WATCHED);
  const ctx = await h.context(1440);
  ctx.on('request', req => { if (isData(new URL(req.url())) && ++requests === DECLARED_REQUESTS * 3) say(`WARNING: ${requests} data requests = 3x the declared ${DECLARED_REQUESTS}`); });
  const page = await ctx.newPage();
  await page.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=people`);
  await page.locator('[data-people-table] [data-row]').first().waitFor({ timeout: 60000 });

  let person = null, before = null, batch = null, hadProfile = null;
  const rowsOf = async key => ({
    touches: must(await h.svc.from('sales_person_events').select('id, at, after, undone_at, batch_id').eq('business_id', B).eq('person_key', key).eq('kind', 'touch')),
    replies: must(await h.svc.from('sales_linkedin_replies').select('id, replied_at, class, note, batch_id').eq('business_id', B).eq('person_key', key)),
    todos: must(await h.svc.from('sales_week_goals').select('id, text, status, due_date, owner_user_id, origin').eq('business_id', B).eq('person_key', key).eq('origin', 'reply')),
  });

  await check('the thread names one person in People (the Scout bar match route)', async () => {
    const r = await api(page, 'POST', '/linkedin/match', { text: THREAD });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ok, true, r.body.reason);
    assert.equal(r.body.people.length, 1, `${r.body.people.length} people named ${r.body.thread_name}`);
    person = r.body.people[0];
    return `${person.name} at ${person.company || 'no company record'} (${person.key.split(':')[0]})`;
  });
  if (!person) throw new Error('no person to file on - the rest is not run');
  const [prefix, id] = [person.key.slice(0, person.key.indexOf(':')), person.key.slice(person.key.indexOf(':') + 1)];
  const PT = { prospect: ['sales_prospect_state', 'contact_id'], person: ['sales_people', 'id'], contact: ['partner_contacts', 'id'] }[prefix];
  const profileNow = async () => !!must(await h.svc.from(PT[0]).select('linkedin_url').eq('business_id', B).eq(PT[1], id).maybeSingle())?.linkedin_url;

  await check('before: nothing of this thread is filed; the Replies figure is read from the DB', async () => {
    const r = await rowsOf(person.key);
    assert.equal(r.touches.filter(t => !t.undone_at).length, 0, 'live touches already there');
    assert.equal(r.replies.length, 0, 'replies already there');
    hadProfile = await profileNow();
    before = await replies();
    return `${word(before)} · profile link on file: ${hadProfile ? 'yes' : 'no'}`;
  });

  await check('the plan (nothing written): the confirm line, 4 turns dated from the thread, both replies positive, one to-do', async () => {
    const r = await api(page, 'POST', `/people/${encodeURIComponent(person.key)}/linkedin/plan`, { text: THREAD });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body;
    assert.deepEqual(p.counts, { touches: 4, replies: 2, skipped: 0 });
    assert.deepEqual(p.turns.map(t => t.direction), ['out', 'in', 'out', 'in']);
    assert.deepEqual(p.turns.filter(t => t.class).map(t => t.class), ['positive', 'positive']);
    assert.ok(p.todo && /^Reply with dates — /.test(p.todo.text));
    assert.equal(p.name_differs, false);
    assert.equal((await rowsOf(person.key)).touches.length, 0);
    return `"${p.title}" · days ${p.turns.map(t => t.day).join(', ')} · to-do due ${p.todo.due}`;
  });

  await check('the card: Log LinkedIn opens the Modal (fields first, the paste box under them); the paste reviews to the one confirm card', async () => {
    const name = page.locator('[data-people-table] [data-person-name]', { hasText: person.name }).first();
    if (!(await name.count())) { const cold = page.getByRole('button', { name: /^Cold/ }); if (await cold.count()) await cold.first().click(); }
    await name.waitFor({ timeout: 15000 });
    await name.locator('xpath=ancestor::tr').locator('td').nth(2).click();
    await page.locator('[data-person-detail] [data-person-linkedin]').click();
    const modal = page.locator('[data-linkedin-modal="paste"]');
    await modal.waitFor({ timeout: 10000 });
    assert.ok(await modal.evaluate(el => el.querySelector('[role="group"]').compareDocumentPosition(el.querySelector('textarea')) & 4), 'the paste box is not under the fields');
    const v = await axeViolations(page, '[data-linkedin-modal]'); violations += v.length; assert.equal(v.length, 0, v.join(' | '));
    await page.screenshot({ path: path.join(OUT, `${STAGE}-modal-1440.png`) }); pngs.push(path.join('.screenshots', SPEC, `${STAGE}-modal-1440.png`));
    await modal.locator('textarea').fill(THREAD);
    await modal.locator('[data-modal-save]').click();
    await page.locator('[data-linkedin-confirm]').waitFor({ timeout: 15000 });
    return (await page.locator('[data-linkedin-confirm] .ov-confirm__title').textContent()).trim();
  });

  await check('File on the card: 4 touches dated from the thread, 2 replies (positive, notes clean), 1 to-do for Jack; the Toast offers Undo', async () => {
    const [res] = await Promise.all([page.waitForResponse(r => /\/linkedin$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST'), page.locator('[data-linkedin-confirm] .ov-cbtn--accent').click()]);
    const body = await res.json();
    assert.equal(res.status(), 200, JSON.stringify(body));
    batch = body.batch_id;
    const r = await rowsOf(person.key);
    assert.equal(r.touches.filter(t => t.batch_id === batch).length, 4);
    assert.deepEqual(r.touches.map(t => t.after.direction).sort(), ['in', 'in', 'out', 'out']);
    assert.ok(r.touches.every(t => !/@|http|linkedin\.com/.test(JSON.stringify(t.after)) && Object.keys(t.after).every(k => ['channel', 'direction', 'record', 'recorded_at', 'profile_set'].includes(k))));
    assert.equal(r.replies.length, 2);
    assert.ok(r.replies.every(x => x.class === 'positive' && x.note && x.note.length <= 500 && !/@|http/.test(x.note)));
    const open = r.todos.filter(t => t.status === 'open');
    assert.equal(open.length, 1); assert.equal(open[0].owner_user_id, h.owner.userId);
    await page.locator('[data-ui-toast] .ov-link').waitFor({ timeout: 8000 });
    return `days ${r.touches.map(t => laDateString(new Date(t.at))).sort().join(', ')} · profile link written: ${!hadProfile && await profileNow() ? 'yes' : 'no'} · Replies ${word(await replies())}`;
  });

  await check('Undo in the Toast: the replies are gone, the touches are stamped undone, the to-do is dropped, the link is as before, Replies as before', async () => {
    await Promise.all([page.waitForResponse(r => /\/undo$/.test(new URL(r.url()).pathname)), page.locator('[data-ui-toast] .ov-link').click()]);
    await page.waitForTimeout(800);
    const r = await rowsOf(person.key);
    assert.equal(r.replies.length, 0);
    assert.equal(r.touches.filter(t => !t.undone_at).length, 0);
    assert.equal(r.todos.filter(t => t.status === 'open').length, 0);
    assert.equal(await profileNow(), hadProfile);
    const now = await replies();
    assert.deepEqual(now.map(m => m.value), before.map(m => m.value));
    return word(now);
  });

  await check('the same paste again, KEPT (declared): filed once more; a third paste files nothing; Replies +1 in each of the two weeks', async () => {
    const r = await api(page, 'POST', `/people/${encodeURIComponent(person.key)}/linkedin`, { text: THREAD });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.counts.touches, r.body.counts.replies, r.body.counts.todo], [4, 2, true]);
    const again = await api(page, 'POST', `/people/${encodeURIComponent(person.key)}/linkedin`, { text: THREAD });
    assert.equal(again.status, 409, JSON.stringify(again.body));
    const after = await replies();
    assert.deepEqual(after.map((m, i) => m.value - before[i].value), [1, 1]);
    const rows = await rowsOf(person.key);
    assert.equal(rows.touches.filter(t => !t.undone_at).length, 4); assert.equal(rows.replies.length, 2);
    return `${r.body.text.replace(person.name, person.name)} · Replies before ${word(before)} → after ${word(after)}`;
  });

  await check('the card after: the LinkedIn replies with their class pills', async () => {
    await page.reload(); await page.locator('[data-people-table] [data-row]').first().waitFor({ timeout: 60000 });
    const name = page.locator('[data-people-table] [data-person-name]', { hasText: person.name }).first();
    if (!(await name.count())) { const cold = page.getByRole('button', { name: /^Cold/ }); if (await cold.count()) await cold.first().click(); }
    await name.locator('xpath=ancestor::tr').locator('td').nth(2).click();
    await page.locator('[data-linkedin-replies] [data-reply-class]').first().waitFor({ timeout: 15000 });
    assert.equal(await page.locator('[data-linkedin-replies] [data-reply-class="positive"]').count(), 2);
    n2[1440] = (await overflow(page))[1440]; assert.ok(n2[1440] <= 0, `${n2[1440]} px`);
    await page.screenshot({ path: path.join(OUT, `${STAGE}-card-1440.png`), fullPage: true }); pngs.push(path.join('.screenshots', SPEC, `${STAGE}-card-1440.png`));
  });
  await ctx.close();

  const phone = await h.context(390);
  const p2 = await phone.newPage();
  await p2.goto(`${h.BASE}/?business=${B}&tab=pipeline&view=people`);
  await p2.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await check('390: People has no sideways scroll', async () => { n2[390] = (await overflow(p2))[390]; assert.ok(n2[390] <= 0, `${n2[390]} px`); });
  await phone.close();
} catch (e) { results.push(false); say(`FAIL run - ${e.message}`); }

const moved = tables ? await tables.done({ kept: KEPT }) : { tables: 'watched tables: not counted', line: 'restored: NO - the run stopped before the first count', restored: false };
say(`${results.filter(Boolean).length} of ${results.length} checks passed · ${requests} data requests (declared ${DECLARED_REQUESTS}) · ${Math.round((Date.now() - T0) / 1000)} s · the browser refused ${h.blocked.length} writes`);
say(`axe ${violations} · ${overflowLine(n2)}`);
say('paid: 0/0 · $0 · Apollo 0');
say(moved.tables);
say(moved.line);
say(`PNGs: ${pngs.join(' · ') || 'none'} · report: audits/${STAGE}-live.txt`);
fs.writeFileSync(REPORT, `${lines.join('\n')}\n`);
await h.close();
process.exit(results.every(Boolean) && moved.restored ? 0 : 1);
