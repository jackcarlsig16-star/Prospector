// company-context-v1 Stage 1 - READ-ONLY on the live workspace. Declared: about 32 GETs / HEADs (measured), under 60 rows, under
// 200 KB, under 30 s; cap 90 s. 0 writes, 0 Claude, 0 Apollo (the lib's guard refuses anything but a GET / HEAD to
// Supabase; composeEmail and the import are NOT called - only what they read). Prints counts, segments and the
// voice footer line - never a voice profile's content, a row's text or an address.
import { svc, HL, cap, footer } from './homelover-data-model-v1-lib.mjs';
const { composeContext } = await import('../../api/sales/companyContext.js');
const { contextBoard } = await import('../../api/sales/companyContextRoutes.js');
const { mergeRules } = await import('../../api/sales/composeLint.js');
const { loadMembers } = await import('../../api/sales/teamEmails/send.js');
cap(90);
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`); };
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };

const board = await contextBoard(svc, HL, { canEdit: true });
ok('GET company-context reads the live table', board.status === 200, `rows ${board.body.rows.length} · active ${board.body.counts.active} · proposed ${board.body.counts.proposed} · import ${board.body.import.used} of ${board.body.import.max} today · ${board.body.segments.length} segments · ${board.body.kinds.length} kinds`);
ok('the import cap is the settings row\'s', board.body.import.max === must(await svc.from('sales_settings').select('context_import_cap').eq('business_id', HL).maybeSingle()).context_import_cap);

const members = await loadMembers(svc, HL);
const withVertical = must(await svc.from('sales_opportunities').select('id, vertical').eq('business_id', HL).not('vertical', 'is', null).limit(1))[0];
const partner = must(await svc.from('sales_goals').select('id').eq('business_id', HL).eq('goal_type', 'partnership').limit(1))[0];
const rules = mergeRules(null);
for (const m of members) {
  const c = await composeContext(svc, { businessId: HL, userId: m.userId, userName: m.firstName, type: 'employer', id: withVertical.id, rules });
  console.log(`    ${m.firstName} (${m.role}): ${c.voice.line} · profile block ${c.context.profile ? `${c.context.profile.split(/\s+/).length} words` : 'none'}`);
  ok(`${m.firstName}: the footer says whose voice`, c.voice.source === (c.context.profile ? 'profile' : 'company') && (c.context.profile ? c.context.profile.split(/\s+/).length <= 60 && !/@/.test(c.context.profile) : c.voice.line === `no voice profile for ${m.firstName} — company voice`));
}
const e = await composeContext(svc, { businessId: HL, type: 'employer', id: withVertical.id, rules });
ok('an employer with a stored vertical reads vertical + kind + all', e.record.kind === 'employer' && e.record.vertical === withVertical.vertical, `${e.record.vertical} · ${e.record.kind} · C lines ${e.context.lines.length}`);
const p = await composeContext(svc, { businessId: HL, type: 'partner', id: partner.id, rules });
ok('a partner reads its kind', p.record.kind === 'partner', `vertical ${p.record.vertical || 'none'} · C lines ${p.context.lines.length}`);
const none = await composeContext(svc, { businessId: HL, rules });
ok('no record reads all only', none.record.kind === null && none.record.vertical === null);
ok('with no rows on file the rules are the workspace\'s own', e.rules.proof_points.length === board.body.rows.filter(r => r.status === 'active' && r.kind === 'proof_point').length);
console.log(`\n${pass}/${pass + fail} passed`);
footer();
console.log('restored: yes (nothing written)');
process.exit(fail ? 1 : 0);
