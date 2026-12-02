// company-context-v1 Stage 0 - READ-ONLY. Declared: 7 GETs / HEADs, under 50 rows, under 100 KB, under 20 s; cap 60 s.
// 0 writes, 0 Claude, 0 Apollo (the lib's guard refuses anything but a GET / HEAD to Supabase). Prints lengths, keys
// and dates only - never a prompt's text, a voice profile's content or an address.
import { svc, HL, cap, footer } from './homelover-data-model-v1-lib.mjs';
cap(60);
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const first = n => String(n || '').trim().split(/\s+/)[0] || '(no name)';

const s = must(await svc.from('sales_settings').select('compose_prompt, compose_rules').eq('business_id', HL).maybeSingle()) || {};
const rules = s.compose_rules && typeof s.compose_rules === 'object' ? s.compose_rules : null;
console.log(`(a) compose_prompt: ${typeof s.compose_prompt === 'string' && s.compose_prompt.trim() ? `OVERRIDDEN (${s.compose_prompt.length} ch)` : 'not set - DEFAULT_COMPOSE_PROMPT'}`);
console.log(`(a) compose_rules: ${rules ? `keys ${JSON.stringify(Object.keys(rules))} · proof_points ${Array.isArray(rules.proof_points) ? rules.proof_points.length : 'absent'} · banned_claims ${Array.isArray(rules.banned_claims) ? rules.banned_claims.length : 'absent (defaults)'} · daily_cap ${rules.daily_cap ?? 'absent (30)'}` : 'NULL - all defaults, proof_points 0'}`);

const drafts = await svc.from('business_anthropic_usage').select('id', { count: 'exact', head: true }).eq('business_id', HL).eq('call_type', 'intent_compose');
console.log(`(a) intent_compose calls ever on this workspace: ${drafts.count}`);

const members = must(await svc.from('business_members').select('user_id, role').eq('business_id', HL));
const profiles = must(await svc.from('profiles').select('id, display_name, email').in('id', members.map(m => m.user_id)));
const voices = must(await svc.from('voice_profiles').select('user_email, learned_at, email_count, teach_count, updated_at, profile'));
const byEmail = new Map(voices.map(v => [String(v.user_email).toLowerCase(), v]));
console.log(`(b) voice_profiles rows in the table: ${voices.length} · workspace members: ${members.length}`);
let matched = 0;
for (const m of members) {
  const p = profiles.find(x => x.id === m.user_id);
  const v = p?.email ? byEmail.get(p.email.toLowerCase()) : null;
  if (v) matched += 1;
  console.log(`    ${first(p?.display_name)} (${m.role}): ${v ? `profile ${JSON.stringify(v.profile).length} ch · keys ${JSON.stringify(Object.keys(v.profile || {}))} · learned ${String(v.learned_at).slice(0, 10)} · ${v.email_count} emails · ${v.teach_count} teach · source ${v.profile?.source || 'not recorded'} · updated ${String(v.updated_at).slice(0, 10)}` : 'no voice profile'}`);
}
console.log(`(b) rows belonging to no member of this workspace: ${voices.length - matched}`);

const t = await svc.from('sales_company_context').select('id').limit(1);
console.log(`(g) sales_company_context today: ${t.error ? `absent (${t.error.code || t.status})` : `EXISTS`}`);
footer();
