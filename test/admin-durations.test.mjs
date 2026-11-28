import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';

test('overview informa as durações descobertas pelo player (lesson_meta)', async () => {
  const db = createFakeDb({ accounts: { u1: { role: 'admin' } }, lesson_meta: { l1: { duration: 120 }, l2: { duration: 45 } } });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'u1', manager: true }, legacyCatalog: [], validOrigin: () => true };
  const r = await handleAdmin(new Request('https://x.test/api/admin/overview'), new URL('https://x.test/api/admin/overview'), ctx);
  assert.deepEqual((await r.json()).durations, { l1: 120, l2: 45 });
});
