import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleVerify } from '../server/verify.mjs';
import { dispatch } from '../server/dispatch.mjs';

const ID = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const BASE = 'https://x.test';

const seed = () => ({
  certificates: { [ID]: { user_id: 'u1', name: 'Maria <b>Souza</b>', module_id: 'm1', score: 4, total: 5, issued_at: '2026-11-28T15:00:00.000Z', module_title: 'Módulo antigo', track_title: 'Trilha antiga' } },
  accounts: { u1: { email: 'segredo@x.com', name: 'Nome Atual Diferente', role: 'usuario' } },
  modules: { m1: { track_id: 't1', title: 'Módulo atual', active: true, lessons: [] } },
  tracks: { t1: { title: 'Trilha atual', classification: 'mista', active: true } }
});
const run = (db, path = '/verificar/' + ID, { method = 'GET', limited = false } = {}) =>
  handleVerify(new Request(BASE + path, { method, headers: { 'x-forwarded-for': '1.2.3.4' } }), new URL(BASE + path), { db, rateLimit: async () => !limited });

test('certificado existente: página pública com nome atual, módulo, trilha e aproveitamento, sem e-mail', async () => {
  const r = await run(createFakeDb(seed()));
  assert.equal(r.status, 200);
  const html = await r.text();
  for (const part of ['Certificado válido', 'Módulo atual', 'Trilha atual', '80%', '4 de 5', ID, '28 de novembro de 2026']) assert.ok(html.includes(part), part);
  assert.ok(html.includes('Maria &lt;b&gt;Souza&lt;/b&gt;'));
  assert.equal(html.includes('<b>Souza'), false);
  assert.equal(html.includes('segredo@x.com'), false);
});

test('cabeçalhos seguros e página sem script', async () => {
  const r = await run(createFakeDb(seed()));
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('referrer-policy'), /no-referrer/);
  assert.equal((await r.text()).includes('<script'), false);
});

test('identificador desconhecido ou em formato inválido: 404 sem consultar o banco', async () => {
  const db = createFakeDb(seed());
  const unknown = await run(db, '/verificar/00000000-0000-4000-8000-000000000000');
  assert.equal(unknown.status, 404);
  assert.ok((await unknown.text()).includes('não encontrado'));
  const reads = db.reads;
  assert.equal((await run(db, '/verificar/../../etc/passwd')).status, 404);
  assert.equal((await run(db, '/verificar/abc')).status, 404);
  assert.equal(db.reads, reads);
});

test('só GET e com limite por IP (429)', async () => {
  const db = createFakeDb(seed());
  assert.equal((await run(db, undefined, { method: 'POST' })).status, 405);
  assert.equal((await run(db, undefined, { limited: true })).status, 429);
});

test('dispatch serve a verificação sem exigir login', async () => {
  const db = createFakeDb(seed());
  let appCalls = 0;
  const ctx = {
    app: { fetch: async () => { appCalls++; return new Response('app'); } }, db, auth: createFakeAuth(), store: createCatalogStore(db),
    user: null, legacyCatalog: [], validOrigin: () => true, session: { rateLimit: async () => true }
  };
  const r = await dispatch(new Request(BASE + '/verificar/' + ID, { headers: { 'x-forwarded-for': '9.9.9.9' } }), ctx);
  assert.equal(r.status, 200);
  assert.equal(appCalls, 0);
});
