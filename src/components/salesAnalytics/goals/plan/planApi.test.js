import { goalsApi, NOT_CONFIRMED } from '../goalsApi';

// company-plan-v1 follow-up F-1: a plan write is done only when the route's own reply says so.
const answer = (status, body, json = true) => { global.fetch = jest.fn().mockResolvedValue({ ok: status < 400, status, json: json ? async () => body : async () => { throw new Error('not json'); } }); };
afterEach(() => { delete global.fetch; });

test('a 2xx that is not the route’s reply is a failure, never "saved"; the route’s reply and its refusal pass through', async () => {
  answer(200, null, false);
  await expect(goalsApi.createPlanGoal('b1', { year: 2027, name: 'x' })).rejects.toThrow(NOT_CONFIRMED);
  for (const [call, body] of [[() => goalsApi.updatePlanGoal('b1', 'g1', {}), {}], [() => goalsApi.splitPlanGoal('b1', 'g1', { mode: 'even' }), { level: 'quarter' }], [() => goalsApi.archivePlanGoal('b1', 'g1'), { id: 'g1' }], [() => goalsApi.restorePlanGoal('b1', 'g1'), {}],
    [() => goalsApi.confirmPlanGoal('b1', 'g1', ''), {}], [() => goalsApi.donePlanGoal('b1', 'g1', true), {}], [() => goalsApi.savePlanSettings('b1', { tolerance_pct: 5 }), {}]]) { answer(200, body); await expect(call()).rejects.toThrow(NOT_CONFIRMED); }
  answer(201, { goal: { id: 'g1' }, attached_under: null, attached_lines: [] });
  await expect(goalsApi.createPlanGoal('b1', { year: 2027, name: 'x' })).resolves.toEqual({ goal: { id: 'g1' }, attached_under: null, attached_lines: [] });
  expect(global.fetch).toHaveBeenCalledWith('/api/sales/b1/goals/plan', expect.objectContaining({ method: 'POST', body: JSON.stringify({ year: 2027, name: 'x' }) }));
  answer(200, { goal: { id: 'g1' }, unchanged: true });
  await expect(goalsApi.updatePlanGoal('b1', 'g1', {})).resolves.toEqual({ goal: { id: 'g1' }, unchanged: true });
  answer(200, { id: 'g1', archived: true, lines: 3, event: { id: 'e1' } });
  await expect(goalsApi.archivePlanGoal('b1', 'g1')).resolves.toMatchObject({ lines: 3 });
  answer(400, { error: 'name is required' });
  await expect(goalsApi.createPlanGoal('b1', {})).rejects.toThrow('name is required');
});
