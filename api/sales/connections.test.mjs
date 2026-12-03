// node --test api/sales/connections.test.mjs
// facade-v1 N9 - Settings › Connections › Accounts: each member by first name and one status per account, the caller
// first; never an address, a key or a webhook id. Made-up names; in-memory Supabase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { connectionAccounts } from './connectionsRoutes.js';

test('accounts: first names + status only, the caller first, other workspaces\' rows ignored', async () => {
  const B = randomUUID(), OTHER = randomUUID(), ANA = randomUUID(), BO = randomUUID(), CAL = randomUUID();
  const s = fakeSupabase({
    business_members: [
      { business_id: B, user_id: ANA, name: 'Ana Alder', created_at: '2026-01-01' },
      { business_id: B, user_id: BO, name: 'bo@birch.example', created_at: '2026-02-01' },
      { business_id: OTHER, user_id: CAL, name: 'Cal Cedar', created_at: '2026-01-01' },
    ],
    profiles: [],
    microsoft_grants: [{ user_id: ANA, account_email: 'ana@alder.example', error: null }, { user_id: BO, account_email: 'bo@birch.example', error: 'invalid_grant' }],
    sales_fathom_connections: [{ business_id: B, user_id: ANA, status: 'connected', fathom_webhook_id: 'wh_abcd' }, { business_id: OTHER, user_id: BO, status: 'connected' }],
  });
  const r = await connectionAccounts(s, { businessId: B, userId: BO });
  assert.deepEqual(r.members.map(m => [m.first, m.me, m.microsoft, m.fathom]), [['bo', true, 'failed', 'not_connected'], ['Ana', false, 'connected', 'connected']]);
  assert.ok(!/@|wh_abcd|invalid_grant/.test(JSON.stringify(r)), 'no address, webhook id or error text');
});
