import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { dispatch } from '../server/dispatch.mjs';

const legacy = [{ id: 'old', title: 'Antigo', track: 'SAP', lessons: [{ id: 'l', title: 'x', type: 'video' }] }];
function setup(user, seedData = {}) {
  const db = createFakeDb(seedData);
  const seen = [];
  const app = { fetch: async (request, env, who) => { seen.push({ env, who }); return new Response('app'); } };
  const ctx = { app, db, auth: createFakeAuth(), store: createCatalogStore(db), user, legacyCatalog: legacy, validOrigin: () => true };
  const run = path => dispatch(new Request('https://x.test' + path), ctx);
  return { seen, run };
}

test('sem usuário: encaminha ao app com user null', async () => {
  const { seen, run } = setup(null);
  assert.equal(await (await run('/api/home')).text(), 'app');
  assert.equal(seen[0].who, null);
});

test('rota de administração com usuário comum: 403 sem chamar o app', async () => {
  const { seen, run } = setup({ id: 'u', manager: false, companyIds: [] });
  assert.equal((await run('/api/admin/overview')).status, 403);
  assert.equal(seen.length, 0);
});

test('usuário comum: env tem access e certificateHtml', async () => {
  const { seen, run } = setup({ id: 'u', manager: false, companyIds: [] });
  await run('/api/home');
  assert.equal(typeof seen[0].env.certificateHtml, 'function');
  assert.ok(seen[0].env.access.catalog);
  assert.ok(seen[0].env.firestore);
});

test('banco não migrado: access.legacy é true', async () => {
  const { seen, run } = setup({ id: 'u', manager: false, companyIds: [] });
  await run('/api/home');
  assert.equal(seen[0].env.access.legacy, true);
});

test('usuário sem empresas em banco migrado: catálogo vazio, sem lançar', async () => {
  const { seen, run } = setup({ id: 'u', manager: false, companyIds: [] }, { meta: { migration: { done_at: 'x' } } });
  await run('/api/home');
  assert.deepEqual(seen[0].env.access.catalog, []);
});
