// company-context-v1 - READ-ONLY: is one named record fit for a BEFORE / AFTER draft check?
//   node scripts/verify/company-context-v1-pick-target.mjs [name]   (default Solidcore)
// DECLARED: at most 2 list reads (the fitness employers and targets, names and ids only) and ONE Brief - the Brief of
// the named record alone (measured: about 85 requests; a Brief reads the record's visits, people, mail, events and
// research). HARD CAP 130 requests: the next request past it is refused and the run stops and says so. Under 200 rows,
// under 30 s (cap 60 s). 0 writes, 0 Claude, 0 Apollo. Prints names and counts - never an address or a Brief line.
import { svc, HL, cap, net, footer } from './homelover-data-model-v1-lib.mjs';
const REQUEST_CAP = 130;
const guarded = globalThis.fetch;
globalThis.fetch = (...a) => { if (net.requests >= REQUEST_CAP) { console.log(`STOP: request cap ${REQUEST_CAP} reached - declared about 87`); footer(); process.exit(1); } return guarded(...a); };
const { companyBrief } = await import('../../api/sales/companyBrief.js');
cap(60);
const NAME = process.argv[2] || 'Solidcore';
const lists = await Promise.all([['employer', 'sales_opportunities', 'organization'], ['target', 'sales_targets', 'name']].map(async ([type, table, col]) => {
  const r = await svc.from(table).select(`id, ${col}`).eq('business_id', HL).eq('vertical', 'fitness').limit(60);
  if (r.error) throw new Error(`${table}: ${r.error.message}`);
  return r.data.map(x => ({ type, id: x.id, name: x[col] }));
}));
const all = lists.flat();
console.log(`fitness records: ${all.length} (${all.map(x => `${x.name} [${x.type}]`).join(' · ')})`);
const hit = all.filter(x => String(x.name).toLowerCase() === NAME.toLowerCase());
if (hit.length !== 1) { console.log(`STOP: expected one fitness record named ${NAME}, found ${hit.length}`); footer(); process.exit(1); }
const b = await companyBrief(svc, { businessId: HL, type: hit[0].type, id: hit[0].id });
const researched = !/Not researched yet/.test(b.body.markdown);
console.log(`${b.body.company.name} · ${hit[0].type} ${hit[0].id} · Brief ${b.body.lines.length} lines · researched ${researched ? 'yes' : 'NO - a draft call on it returns no draft'} · Upside-owned ${b.body.upside_owned ? 'yes' : 'no'}`);
footer();
console.log(`requests ${net.requests} of the ${REQUEST_CAP} cap (declared about 87)`);
process.exit(researched ? 0 : 1);
