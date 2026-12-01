// campaign-tracking-v1 Stage 0 - read-only on the real sales workspace, straight from the tables (no server, no browser).
//   node scripts/verify/campaign-tracking-v1-stage0.mjs
// DECLARED before it runs: 0 writes · 0 Claude · 0 Apollo. Reads, once each: row counts of 6 tables (head queries);
// then sales_email_delivered, sales_email_messages, sales_email_daily_counts (ids, mailbox, sequence, step, day - no
// body, no name), sales_sequenced_accounts, sales_sequence_tags, sales_mailbox_owners, the newest ONE
// sales_raw_snapshots row of entity 'sequences', business_members (first names), and the account funnel's own row set
// (loadAccountFunnelRows - the read the Funnel and the Plan already make) for the kind + vertical join.
// HARD CAP: aborts before the big reads if delivered + messages + daily counts pass 120,000 rows. ~1 min, cap 150 s.
// Prints sequence ids, sequence names, counts and mailbox DOMAINS only - never an address, never a person.
import { createRequire } from 'module';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(ROOT + '/package.json');
require('dotenv').config({ path: ROOT + '/.env' });
const { createClient } = require('@supabase/supabase-js');
const { selectAllPages } = await import('../../api/lib/selectAllPages.js');
const { loadAccountFunnelRows } = await import('../../api/sales/accountFunnelRoutes.js');
const { companyJoin } = await import('../../api/sales/funnelMath.js');
const { classifyRecords } = await import('../../api/sales/planMath.js');
const { cohortForSequenceName } = await import('../../api/sales/cohort.js');
const { VERTICAL_WORD } = await import('../../src/constants/verticals.js');

const timer = setTimeout(() => { console.log('ABORT: 150 s cap'); process.exit(1); }, 150000);
const svc = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const T0 = Date.now(), at = () => `[${Math.round((Date.now() - T0) / 1000)}s]`;
const B = (await svc.from('businesses').select('id, name, features').order('created_at')).data.find(b => b.features?.goals_sales).id;
const count = async t => (await svc.from(t).select('*', { count: 'exact', head: true }).eq('business_id', B)).count;
const TABLES = ['sales_email_delivered', 'sales_email_messages', 'sales_email_daily_counts', 'sales_sequenced_accounts', 'sales_sequence_tags', 'sales_mailbox_owners'];
const counts = Object.fromEntries(await Promise.all(TABLES.map(async t => [t, await count(t)])));
console.log(`${at()} rows: ${TABLES.map(t => `${t} ${counts[t]}`).join(' · ')}`);
if (counts.sales_email_delivered + counts.sales_email_messages + counts.sales_email_daily_counts > 120000) { console.log('ABORT: over the declared 120,000-row cap'); process.exit(1); }
const all = (t, cols, order) => selectAllPages(() => svc.from(t).select(cols).eq('business_id', B).order(order));
const [delivered, messages, daily, sequenced, tags, owners, members, snap, rows] = await Promise.all([
  all('sales_email_delivered', 'apollo_message_id, contact_id, account_id, mailbox, delivered_day, sequence_id, step', 'apollo_message_id'),
  all('sales_email_messages', 'apollo_message_id, contact_id, sequence_id, step, sender, delivered_at, replied, reply_class, num_opens, num_clicks', 'apollo_message_id'),
  all('sales_email_daily_counts', 'day, mailbox, sequence_id, step, delivered, opened, clicked, replied', 'day'),
  all('sales_sequenced_accounts', 'account_id, sequence_id, mailbox_email, first_sequenced_at, employees', 'account_id'),
  all('sales_sequence_tags', 'sequence_id, is_partner, audience, sender_email', 'sequence_id'),
  svc.from('sales_mailbox_owners').select('mailbox_email, user_id').eq('business_id', B).then(r => r.data || []),
  svc.from('business_members').select('user_id, name, role').eq('business_id', B).then(r => r.data || []),
  svc.from('sales_raw_snapshots').select('captured_at, payload').eq('business_id', B).eq('entity', 'sequences').order('captured_at', { ascending: false }).limit(1).then(r => r.data?.[0] || null),
  loadAccountFunnelRows(svc, B),
]);
console.log(`${at()} read: delivered ${delivered.length} · messages ${messages.length} · daily counts ${daily.length} · sequenced accounts ${sequenced.length} · tags ${tags.length} · mailbox owners ${owners.length}`);

const domain = e => (String(e || '').includes('@') ? String(e).split('@')[1].toLowerCase() : e ? '(not an address)' : '(none)');
const safe = s => String(s ?? '').replace(/\S+@\S+/g, '[address]');
const day = iso => (iso ? String(iso).slice(0, 10) : null);

// ── (b) names: the newest sequences snapshot ──────────────────────────────────────────────────────────────────────────
const snapRows = Array.isArray(snap?.payload) ? snap.payload : snap?.payload?.records || [];
const nameOf = new Map(snapRows.map(r => [String(r.id), r]));
console.log(`\n(b) NAMES · the newest sales_raw_snapshots row of entity 'sequences': captured ${snap?.captured_at || 'NONE'} · ${snapRows.length} sequences · keys of one: ${snapRows[0] ? Object.keys(snapRows[0]).join(', ') : '—'}`);
const snapN = await svc.from('sales_raw_snapshots').select('captured_at', { count: 'exact' }).eq('business_id', B).eq('entity', 'sequences').order('captured_at').limit(1);
console.log(`    snapshots of entity 'sequences' kept: ${snapN.count} · oldest ${snapN.data?.[0]?.captured_at || '—'}`);

// ── (a) the sequences in the data ─────────────────────────────────────────────────────────────────────────────────────
const S = new Map();
const seq = id => { const k = id || ''; if (!S.has(k)) S.set(k, { id: k, in: new Set(), days: [], accounts: new Set(), people: new Set(), mailboxes: new Set(), steps: new Set(), delivered: 0, firstSeq: 0, companies: new Map() }); return S.get(k); };
for (const d of delivered) { const s = seq(d.sequence_id); s.in.add('delivered'); s.days.push(d.delivered_day); if (d.account_id) s.accounts.add(d.account_id); s.people.add(d.contact_id); s.mailboxes.add(d.mailbox); s.steps.add(d.step); s.delivered += 1; }
for (const m of messages) { const s = seq(m.sequence_id); s.in.add('messages'); if (m.delivered_at) s.days.push(day(m.delivered_at)); s.people.add(m.contact_id); if (m.sender) s.mailboxes.add(String(m.sender).toLowerCase()); if (m.step != null) s.steps.add(m.step); }
for (const c of daily) { const s = seq(c.sequence_id); s.in.add('daily_counts'); if (c.delivered) s.days.push(c.day); s.mailboxes.add(c.mailbox); }
for (const a of sequenced) { const s = seq(a.sequence_id); s.in.add('sequenced_accounts'); s.firstSeq += 1; if (a.mailbox_email) s.mailboxes.add(a.mailbox_email); }
const real = [...S.values()].filter(s => s.id), none = S.get('');
console.log(`\n(a) SEQUENCES IN THE DATA · ${real.length} distinct sequence ids (delivered ${real.filter(s => s.in.has('delivered')).length} · messages ${real.filter(s => s.in.has('messages')).length} · daily counts ${real.filter(s => s.in.has('daily_counts')).length} · sequenced_accounts ${real.filter(s => s.in.has('sequenced_accounts')).length})`);
console.log(`    rows with NO sequence id: ${none ? `delivered ${none.delivered} · people ${none.people.size} · in ${[...none.in].join(', ')}` : 'none'}`);
console.log(`    in all four ${real.filter(s => s.in.size === 4).length} · only in sequenced_accounts ${real.filter(s => s.in.size === 1 && s.in.has('sequenced_accounts')).length} · only in messages ${real.filter(s => s.in.size === 1 && s.in.has('messages')).length} · only in daily counts ${real.filter(s => s.in.size === 1 && s.in.has('daily_counts')).length}`);
console.log(`    named by the snapshot ${real.filter(s => nameOf.has(s.id)).length} of ${real.length} · snapshot sequences with no row here ${snapRows.filter(r => !S.has(String(r.id))).length} (the Apollo org is shared)`);

// ── (c) the vertical majority, through the funnel's own join and the one code table ───────────────────────────────────
const { companyOf, keyOf } = companyJoin(rows);
const records = classifyRecords({ opportunities: rows.opportunities, targets: rows.targets, partners: rows.partners });
const land = (s, d) => { const c = companyOf(d); if (!c) { s.companies.set(`none:${d.account_id || d.contact_id}`, { kind: 'other', vertical: null, joined: false }); return; } const key = keyOf(c), rec = records.get(key); s.companies.set(key, { kind: rec?.kind || 'other', vertical: rec?.vertical || null, joined: !!rec }); };
const deliveredIds = new Set(delivered.map(d => d.apollo_message_id));
for (const d of delivered) if (d.sequence_id) land(seq(d.sequence_id), d);
for (const m of messages) if (m.sequence_id && m.delivered_at && !deliveredIds.has(m.apollo_message_id)) land(seq(m.sequence_id), { account_id: null, contact_id: m.contact_id });
const tally = (list, f) => { const t = new Map(); for (const x of list) { const k = f(x); if (k) t.set(k, (t.get(k) || 0) + 1); } return [...t].sort((a, b) => b[1] - a[1]); };
const NAME_VERTICAL = { Hospitality: 'hospitality' };
const ownerName = new Map(members.map(m => [m.user_id, String(m.name || 'A member').split(' ')[0]])), ownerOf = new Map(owners.map(o => [o.mailbox_email, o.user_id]));
const out = { majority: 0, tie: 0, below: 0, none: 0, nameAdds: 0, unclassified: 0, mapped: 0, unmapped: 0, mixed: 0, noMailbox: 0 };
const lines = [];
for (const s of real.sort((a, b) => b.delivered - a.delivered || b.people.size - a.people.size)) {
  const cos = [...s.companies.values()], v = tally(cos, c => c.vertical), k = tally(cos, c => c.kind);
  const top = v[0], tie = v.length > 1 && v[1][1] === top[1];
  const how = !top ? 'none' : tie ? 'tie' : top[1] * 2 >= cos.length ? 'majority' : 'below';
  out[how] += 1;
  const snapRow = nameOf.get(s.id), name = snapRow?.name || null, cohort = name ? cohortForSequenceName(name) : null;
  const byName = how !== 'majority' && cohort && NAME_VERTICAL[cohort] ? NAME_VERTICAL[cohort] : null;
  if (byName) out.nameAdds += 1;
  const vertical = how === 'majority' ? top[0] : byName;
  if (!vertical) out.unclassified += 1;
  const boxes = [...s.mailboxes].filter(Boolean), mine = boxes.filter(b => ownerOf.has(b));
  const who = [...new Set(mine.map(b => ownerName.get(ownerOf.get(b)) || 'a member'))];
  const own = !boxes.length ? 'noMailbox' : mine.length === boxes.length ? 'mapped' : mine.length ? 'mixed' : 'unmapped';
  out[own] += 1;
  const days = s.days.filter(Boolean).sort();
  lines.push(`    ${s.id} · "${safe(name) || 'NO NAME STORED'}"${snapRow ? ` (${snapRow.active ? 'active' : 'inactive'}${snapRow.archived ? ', archived' : ''}, ${snapRow.num_steps ?? '?'} steps)` : ''} · in ${[...s.in].map(x => x[0]).join('')} · ${days[0] || '—'} → ${days.at(-1) || '—'} · delivered rows ${s.delivered} · accounts ${s.accounts.size} · people ${s.people.size} · steps seen ${[...s.steps].sort((a, b) => a - b).join(',') || '—'} · first-sequenced accounts ${s.firstSeq}`
    + `\n        companies ${cos.length} (joined to a record ${cos.filter(c => c.joined).length}) · kind ${k.map(([x, n]) => `${x} ${n}`).join(' / ') || '—'} · vertical ${v.map(([x, n]) => `${VERTICAL_WORD[x]} ${n}`).join(' / ') || 'none classified'} → ${how}${how === 'majority' ? ` = ${VERTICAL_WORD[top[0]]}` : ''} · name keyword "${cohort ?? '—'}"${byName ? ` ADDS ${VERTICAL_WORD[byName]}` : ''} → ${vertical ? VERTICAL_WORD[vertical] : 'UNCLASSIFIED'}`
    + `\n        mailboxes ${boxes.length} · domains ${[...new Set(boxes.map(domain))].join(', ') || '—'} · owner ${own === 'mapped' ? `mapped (${who.join(', ')})` : own === 'mixed' ? `MIXED: ${mine.length} of ${boxes.length} mapped (${who.join(', ')})` : own === 'unmapped' ? 'UNMAPPED' : 'no mailbox seen'}`);
}
console.log(`\n(a)+(c)+(d) PER SEQUENCE (delivered rows first; in = d delivered · m messages · d daily counts · s sequenced_accounts)\n${lines.join('\n')}`);
console.log(`\n(c) VERTICAL TODAY over ${real.length} sequences: majority (≥ 50 % of its companies in one vertical) ${out.majority} · tie ${out.tie} · a vertical seen but under 50 % ${out.below} · no company classified ${out.none}`);
console.log(`    cohortForSequenceName adds a vertical to ${out.nameAdds} of the ${real.length - out.majority} without a majority (its words today: Retail, Hospitality, SaaS, Car Rental, Fitness, Wireless - only Hospitality is one of the seven) → unclassified after both rules: ${out.unclassified}`);
const cohorts = tally(real, s => (nameOf.get(s.id)?.name ? cohortForSequenceName(nameOf.get(s.id).name) : 'no name'));
console.log(`    the keyword map over the stored names: ${cohorts.map(([x, n]) => `${x} ${n}`).join(' · ')}`);
const WORDS = [['peo_platforms', /\bpeos?\b|justworks|rippling|payroll/i], ['brokers_consultants', /broker|consultant/i], ['real_estate', /realtor|real estate|propert|multifamily|apartment/i], ['wealth_banks_credit_unions', /credit union|\bbank|wealth/i], ['government', /government|public sector|\bcity\b|county|municipal/i], ['membership', /\bunion\b|membership|association/i], ['hospitality', /hospitality|hotel|motel/i]];
console.log(`    the spec's extra words over the stored names (REVISABLE list; read-only trial): ${WORDS.map(([vv, re]) => `${VERTICAL_WORD[vv]} ${real.filter(s => re.test(nameOf.get(s.id)?.name || '')).length}`).join(' · ')} · none of them ${real.filter(s => nameOf.get(s.id)?.name && !WORDS.some(([, re]) => re.test(nameOf.get(s.id).name))).length}`);
console.log(`\n(d) OWNER via sales_mailbox_owners (${owners.length} mailboxes mapped, domains ${[...new Set(owners.map(o => domain(o.mailbox_email)))].join(', ')}): every mailbox mapped ${out.mapped} · some mapped ${out.mixed} · UNMAPPED ${out.unmapped} · no mailbox seen ${out.noMailbox}`);
console.log(`    sales_sequence_tags: ${tags.length} rows · is_partner ${tags.filter(t => t.is_partner).length} · audience ${tally(tags, t => t.audience || 'null').map(([x, n]) => `${x} ${n}`).join(' / ')} · with a sender ${tags.filter(t => t.sender_email).length} · tags whose sequence has rows here ${tags.filter(t => S.has(t.sequence_id)).length}`);
console.log(`    sales_email_messages.sender is ${tally(messages, m => (m.sender == null ? 'null' : String(m.sender).includes('@') ? 'an address' : 'not an address')).map(([x, n]) => `${x} ${n}`).join(' · ')}`);
console.log(`    sales_sequenced_accounts: ${sequenced.length} rows · distinct accounts ${new Set(sequenced.map(a => a.account_id)).size} (ONE row per account - its first sequence only) · with employees ${sequenced.filter(a => a.employees != null).length} · no sequence id ${sequenced.filter(a => !a.sequence_id).length}`);
const multi = new Map(); for (const d of delivered) if (d.account_id && d.sequence_id) { if (!multi.has(d.account_id)) multi.set(d.account_id, new Set()); multi.get(d.account_id).add(d.sequence_id); }
console.log(`    accounts in delivered ${multi.size} · in 2+ sequences ${[...multi.values()].filter(x => x.size > 1).length} · delivered rows with no account id ${delivered.filter(d => !d.account_id).length} of ${delivered.length}`);
console.log(`\n${at()} writes 0 · Claude 0 · Apollo 0\nrestored: yes (read-only)`);
clearTimeout(timer);
process.exit(0);
