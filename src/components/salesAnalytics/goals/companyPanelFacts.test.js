import { factsFor, pageViewsFact, signalText, touchesText, forwardStages, editControls, showsNotNow, filterPeople, bandText, sourceLabel, sourceText, typeFact, readinessOf, researchNumbers } from './companyPanelFacts';
import { historyText, sourceBody } from './LeadSource';

// company-panel-v2 L2 / L5 - the facts row and the Edit row per row type (the matrix), pure.
const base = { name: 'X', stage: 'replied', owner: 'Jack', owner_team: 'homelover', channel: 'import', priority: 1, next_step: 'Send deck', next_step_due: '2026-10-22', last_touch_at: '2026-10-17T10:00:00Z' };

test('facade-v1 A9 / A22: a partner reads Owner · Team · Category · Employees (Reach for a reach category) · Source · Touches · Next step; an employer Owner · Team · Priority · Employees · Type · Source · Touches · Page views - no Stage, no Next step fact; Touches = count · last day · kind · who; the due date is Next step\'s sub line', () => {
  const facts = factsFor({ ...base, type: 'partner' }, { touches: { count: 33, last: { at: '2026-10-17T10:00:00Z', kind: 'email', by: 'Cyrus Test' }, last_signal: { at: '2026-10-18T10:00:00Z', kind: 'open' } }, next_step: 'Send deck', next_step_due: '2026-10-22' });
  expect(facts.map(f => f[0])).toEqual(['Owner', 'Team', 'Category', 'Employees', 'Source', 'Touches', 'Next step']);
  expect(facts.map(f => f[1])).toEqual(['Jack', 'HomeLover', 'Uncategorized', '—', 'Import', '33 · last Oct 17 · Email · Cyrus', 'Send deck']);
  expect(facts.find(f => f[0] === 'Next step')[3]).toBe('due Oct 22');
  expect(facts.find(f => f[0] === 'Touches')[3]).toBe('they opened Oct 18');
  expect(facts.filter(f => !['Employees', 'Category'].includes(f[0])).every(f => f[2] === false)).toBe(true);
  expect(factsFor({ ...base, type: 'partner', category: '2. PEOs' }, { reach_employees: 40000, reach_clients: 12 }).map(f => f[0])).toEqual(['Owner', 'Team', 'Category', 'Reach', 'Source', 'Touches', 'Next step']);
  const employer = factsFor({ ...base, type: 'employer', stage: 'contacted', owner: null, owner_team: null, priority: null, next_step: null, next_step_due: null, last_touch_at: null }, { touches: { count: 1, last: { at: '2026-10-19T10:00:00Z', kind: 'todo', by: null }, last_signal: null } });
  expect(employer.map(f => f[0])).toEqual(['Owner', 'Team', 'Priority', 'Employees', 'Type', 'Source', 'Touches', 'Page views']);
  expect(employer.map(f => f[1])).toEqual(['Unassigned', '—', '—', '—', '—', 'Import', '1 · last Oct 19 · To-do done', '0 this week']);
  expect(employer.map(f => f[2])).toEqual([true, true, true, true, true, false, false, true]);
  // the score and the page-view figures the window read beside the record; Vertical is the ninth fact (rulings 2115 Q3)
  const scored = factsFor({ ...base, type: 'employer', priority: 1 }, { vertical: { value: 'hospitality', word: 'Hospitality', typed: 'hospitality', derived: null } }, undefined, { score: 78, web: { this_week: 6, active_weeks: 5, weeks_total: 8 } });
  expect(scored.find(f => f[0] === 'Priority').slice(1)).toEqual(['P1 · 78', false, 'by score']);
  expect(scored.find(f => f[0] === 'Page views').slice(1)).toEqual(['6 this week', false, 'active 5 of 8 weeks']);
  expect(scored[scored.length - 1]).toEqual(['Vertical', 'Hospitality', false, 'typed']);
  expect(pageViewsFact({ this_week: 1, active_weeks: 1, weeks_total: 1 })).toEqual(['Page views', '1 this week', false, 'active 1 of 1 week']);
  expect(signalText({ kind: 'visited', text: 'Visited · 3 in 7 days · /employers' })).toBe('3 page views in 7 days · /employers');
  expect(signalText({ kind: 'replied', text: 'Ana replied' })).toBe('Ana replied');
  expect(typeFact({ type: 'employer', org_type: 'membership' }, null)).toEqual(['Type', 'Membership org', false]);
  expect(typeFact({ type: 'partner', category: '3. Brokers' }, null)).toEqual(['Type', 'Brokers', false]);
  expect(typeFact({ type: 'target' }, { kind: 'partner' })).toEqual(['Type', 'Partner', false]);
});

test('target: Owner (a person, company-workflow-v1), Team, Type (kind), Source, Touches, Page views - no Stage; Apollo-only keeps In sequence · Apollo (no journey); visitor: Priority · Source Website · Last page view', () => {
  expect(factsFor({ type: 'target', stage: 'researching', owner_team: 'upside', channel: 'scout', kind: 'employer' }, null).map(f => [f[0], f[1]])).toEqual([['Owner', 'Unassigned'], ['Team', 'Upside'], ['Type', 'Employer'], ['Source', 'Scout signal'], ['Touches', '—'], ['Page views', '0 this week']]);
  expect(factsFor({ type: 'apollo', stage: 'sequenced' }, null).map(f => [f[0], f[1]])).toEqual([['Stage', 'In sequence'], ['Source', 'Apollo'], ['Touches', '—']]);
  const v = factsFor({ type: 'visitor', priority: 2, visited: { last_visit: '2026-10-20' } }, null);
  expect(v.map(f => [f[0], f[1]])).toEqual([['Priority', 'P2 · Warm'], ['Source', 'Website'], ['Last page view', 'Oct 20']]);
  expect(factsFor({ type: 'visitor', priority: null, not_a_fit: true, visited: null }, null)[0][1]).toBe('Not a fit');
  expect(sourceLabel({ type: 'partner', channel: 'unknown' })).toBe('—');
});

test('touchesText: ours only - count · last day · kind · first name; their last signal is the sub line; a bare stamp or "—" before the read; "None yet" (muted) only from a read', () => {
  expect(touchesText({ count: 2, last: { at: '2026-10-17T10:00:00Z', kind: 'call', by: 'Jack Carlson' }, last_signal: null }, null)).toEqual({ text: '2 · last Oct 17 · Call · Jack', empty: false, sub: null });
  expect(touchesText({ count: 0, last: null, last_signal: { at: '2026-10-20T10:00:00Z', kind: 'visit' } }, '2026-10-16T10:00:00Z')).toEqual({ text: 'None yet', empty: true, sub: 'they viewed pages Oct 20' });
  expect(touchesText(undefined, '2026-10-16T10:00:00Z')).toEqual({ text: 'Touched Oct 16', empty: false, sub: null });
  expect(touchesText(null, null)).toEqual({ text: '—', empty: true, sub: null });
  expect(touchesText({ count: 0, last: null, last_signal: null }, null)).toEqual({ text: 'None yet', empty: true, sub: null });
});

test('Edit row: the Stage select lists now + forward only; the matrix picks the controls; Not now hides on visitor / Apollo-only rows', () => {
  const partner = { type: 'partner', stage: 'replied' };
  const ids = forwardStages(partner).map(s => s.id);
  expect(ids[0]).toBe('replied');
  expect(ids).not.toContain('first_email_sent');
  expect(ids).toContain('meeting_set');
  expect(forwardStages({ type: 'employer', stage: 'contacted' }).map(s => s.id)).not.toContain('target');
  expect(forwardStages({ type: 'target', stage: 'researching' }).map(s => s.id)).toEqual(['researching']);
  // company-window-v4 F1: + employees (a reach partner: reach), an employer's type.
  expect(editControls({ type: 'partner' })).toEqual(['stage', 'owner', 'team', 'source', 'employees']);
  expect(editControls({ type: 'partner', category: '3. PEOs' })).toEqual(['stage', 'owner', 'team', 'source', 'employees', 'reach']);
  // FIX headcount-auto-v1 REV2 H7: employers and targets gain "Set domain"; a partner's domains live in Partner domains.
  expect(editControls({ type: 'employer' })).toEqual(['stage', 'owner', 'team', 'source', 'domain', 'employees', 'type']);
  expect(editControls({ type: 'target' })).toEqual(['stage', 'owner', 'team', 'source', 'domain', 'employees']);
  expect(editControls({ type: 'visitor' })).toEqual([]);
  expect(editControls({ type: 'apollo' })).toEqual([]);
  expect([showsNotNow({ type: 'partner' }), showsNotNow({ type: 'employer' }), showsNotNow({ type: 'target' }), showsNotNow({ type: 'visitor' }), showsNotNow({ type: 'apollo' })]).toEqual([true, true, true, false, false]);
});

test('People filter matches name or title; the band text is strongest first then the rest', () => {
  const people = [{ name: 'Pat Lee', title: 'VP' }, { name: 'Dana Q', title: 'CHRO' }];
  expect(filterPeople(people, ' chro ').map(p => p.name)).toEqual(['Dana Q']);
  expect(filterPeople(people, '').length).toBe(2);
  const click = { text: 'Pat clicked Step 1' }, visit = { text: '3 site visits this week' };
  expect(bandText({ strongest: click, items: [click, visit] })).toBe('Pat clicked Step 1 · 3 site visits this week');
  expect(bandText({ strongest: null, items: [] })).toBe('');
});

test('lead-source-v1: the Source fact is the lead source (kind · partner · rep · office) with the channel small beside it', () => {
  const row = { type: 'employer', stage: 'contacted', channel: 'import' };
  const src = { source_kind: 'partner_referral', partner_name: 'Upside', source_person: 'Brad Cillian', source_office: 'Chicago', route_in: 'Brad admin' };
  expect(factsFor(row, null, src).find(f => f[0] === 'Source')).toEqual(['Source', 'Partner referral · Upside · Brad Cillian · Chicago', false, 'via Import']);
  expect(sourceText({ source_kind: 'homelover_outreach', route_in: 'HomeLover existing outreach' }).text).toBe('HomeLover outreach · route in: HomeLover existing outreach');
  expect(factsFor(row, null, { source_kind: null }).find(f => f[0] === 'Source')).toEqual(['Source', 'Not set', true, 'via Import']);
  expect(factsFor({ type: 'target', stage: 'researching', channel: 'unknown' }, null, { source_kind: 'campaign', campaign_name: 'Seif Q4', source_person: 'Seif' }).find(f => f[0] === 'Source')).toEqual(['Source', 'Campaign · Seif Q4 · Seif', false, null]);
  expect(historyText({ from_source: null, to_source: { source_kind: 'partner_referral', partner_name: 'Upside', source_person: 'Brad Cillian' } })).toBe('Not set → Partner referral · Upside · Brad Cillian');
  expect(sourceBody({ source_kind: 'event', label: 'Event', set_at: 'x' })).toEqual({ source_kind: 'event', source_partner_id: null, source_person: null, source_office: null, source_campaign_id: null, route_in: null, source_note: null });
});

test('company-workflow-v1: Employees with its source tag; Reach (covers · clients) only for PEO / HR / platform partners', () => {
  const { sizeFacts, showsReach } = require('./companyPanelFacts');
  expect(sizeFacts({ type: 'employer' }, { employees: 1200, employees_source: 'research' })).toEqual([['Employees', '1,200', false, 'from research']]);
  expect(sizeFacts({ type: 'partner', category: '3. PEOs' }, { category: '3. PEOs', employees: 300, employees_source: 'manual', reach_employees: 45000, reach_clients: 410, reach_employees_source: 'research' }))
    .toEqual([['Employees', '300', false, 'typed'], ['Reach', 'covers 45,000 · 410 clients', false, 'from research']]);
  expect(showsReach({ type: 'partner' }, { category: '4. Mid-Market Benefits Brokers' })).toBe(false);
  expect(sizeFacts({ type: 'visitor' }, {})).toEqual([]);
});

test('company-window-v4 F2: readinessOf lands an open step on its fact with the "Needed before <next step>" title; research numbers come from the latest done run', () => {
  const step = (id, label, status, extra = {}) => ({ id, label, status, ...extra });
  const target = { steps: [step('research', 'Research', 'done'), step('site', 'Confirm site', 'skip'), step('size', 'Size & type', 'next', { reach: false }), step('owner', 'Owner', 'todo'), step('add', 'Add to pipeline', 'todo'), step('touch', 'First touch', 'skip')] };
  expect(readinessOf(target)).toEqual({ Employees: { title: 'Needed before Add to pipeline · Research fills it', word: 'unknown' }, Owner: { title: 'Needed before Add to pipeline', word: 'unassigned' } });
  const partner = { steps: [step('research', 'Research', 'todo'), step('site', 'Confirm site', 'skip'), step('size', 'Size & type', 'next', { reach: true }), step('owner', 'Owner', 'done'), step('add', 'Add to pipeline', 'skip'), step('touch', 'First touch', 'todo')] };
  expect(readinessOf(partner)).toEqual({ Employees: { title: 'Needed before First touch · Research fills it', word: 'unknown' }, Reach: { title: 'Needed before First touch · Research fills it', word: 'unknown' } });
  expect(readinessOf({ steps: [step('owner', 'Owner', 'done'), step('size', 'Size & type', 'running')] })).toEqual({});
  expect(readinessOf(null)).toEqual({});
  expect(researchNumbers({ research: { runs: [{ status: 'running' }, { status: 'done', result: { employees_count: 22, reach_clients: 4 } }] } })).toEqual({ employees: 22, reach_employees: null, reach_clients: 4 });
  expect(researchNumbers(null)).toEqual({ employees: null, reach_employees: null, reach_clients: null });
});
