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
  const session = { signIn: async () => 'tok', createSession: async () => 's', sessionCookie: t => 'c=' + t, rateLimit: async () => true };
  const ctx = { app, db, auth: createFakeAuth([{ uid: 'u', email: 'u@x.com' }]), store: createCatalogStore(db), user, legacyCatalog: legacy, validOrigin: () => true, session };
  const run = (path, init) => dispatch(new Request('https://x.test' + path, init), ctx);
  return { seen, run, db };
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
  assert.equal(typeof seen[0].env.rateLimit, 'function');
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

test('/api/perfil vai para o perfil, não para o app', async () => {
  const { seen, run, db } = setup({ id: 'u', email: 'u@x.com', name: 'Antigo', manager: false, companyIds: [] });
  const r = await run('/api/perfil', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Nome Novo' }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).name, 'Nome Novo');
  assert.equal(seen.length, 0);
  assert.equal(db.dump()['accounts/u'].name, 'Nome Novo');
});

test('/api/senha sem sessão não chega ao perfil', async () => {
  const { seen, run } = setup(null);
  await run('/api/senha', { method: 'POST', body: '{}' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].who, null);
});

test('falha inesperada em rota de administração vira JSON 500 sem vazar detalhes', async () => {
  const { run, db } = setup({ id: 'u', manager: true, companyIds: [] });
  db.collection = () => { throw new Error('segredo-interno-do-banco'); };
  const r = await run('/api/admin/overview');
  assert.equal(r.status, 500);
  assert.match(r.headers.get('content-type'), /application\/json/);
  const text = await r.text();
  assert.equal(text.includes('segredo-interno'), false);
  assert.match(JSON.parse(text).error, /Não foi possível/);
});

test('falha inesperada no perfil também vira JSON 500', async () => {
  const { run, db } = setup({ id: 'u', email: 'u@x.com', name: 'N', manager: false, companyIds: [] });
  db.collection = () => { throw new Error('boom'); };
  const r = await run('/api/perfil', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Novo Nome' }) });
  assert.equal(r.status, 500);
  assert.match(r.headers.get('content-type'), /application\/json/);
});
