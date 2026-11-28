import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb, seed, user, call } from './helpers/worker-harness.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { dispatch } from '../server/dispatch.mjs';

test('/api/home traz o histórico de módulos que deixaram de estar visíveis', async () => {
  const db = createFakeDb(seed());
  await db.collection('learners').doc('u1').collection('progress').doc('s0-r12').set({ opened_at: '2026-11-01T10:00:00.000Z', completed_at: '2026-11-02T10:00:00.000Z' });
  await db.collection('learners').doc('u1').collection('assessments').doc('b1-3').set({ best_score: 3, best_total: 5 });
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  assert.equal(body.history.length, 1);
  assert.deepEqual(
    [body.history[0].module_id, body.history[0].title, body.history[0].lessons_total, body.history[0].lessons_completed, body.history[0].best_score, body.history[0].best_total],
    ['b1-3', 'Módulo oculto', 1, 1, 3, 5]);
  assert.equal(body.history.some(item => item.module_id === 'b1-2'), false, 'módulo visível não entra no histórico');
});

test('sem atividade em módulos ocultos o histórico fica vazio', async () => {
  const body = await (await call(createFakeDb(seed()), user, 'GET', '/api/home')).json();
  assert.deepEqual(body.history, []);
});

test('/api/team (substituída por /api/admin/painel) não existe mais', async () => {
  const admin = { id: 'u9', email: 'adm@x.com', name: 'Admin', manager: true, companyIds: [] };
  assert.equal((await call(createFakeDb(seed()), admin, 'GET', '/api/team')).status, 404);
});

test('arquivos estáticos são servidos sem ler o Firestore', async () => {
  const db = createFakeDb(seed());
  let appCalls = 0;
  const ctx = {
    app: { fetch: async () => { appCalls++; return new Response('app'); } }, db, auth: createFakeAuth(), store: createCatalogStore(db),
    user: { id: 'u1', companyIds: ['alfa'], manager: false }, legacyCatalog: [], validOrigin: () => true, session: { rateLimit: async () => true }
  };
  for (const path of ['/', '/style.css', '/app.js', '/admin.js', '/watch.js', '/watch-core.js', '/feedback.js', '/controlla-logo.png']) {
    await dispatch(new Request('https://x.test' + path), ctx);
  }
  assert.equal(appCalls, 8);
  assert.equal(db.reads, 0);
  await dispatch(new Request('https://x.test/api/home'), ctx);
  assert.ok(db.reads > 0, 'rotas de dados continuam lendo o banco');
});

test('CSP do app permite imagens embutidas (ícones do visual) sem abrir script nem outros hosts', async () => {
  const db = createFakeDb(seed());
  const page = await call(db, user, 'GET', '/');
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /img-src 'self' data:/);
  assert.match(csp, /script-src 'self' https:\/\/www\.youtube\.com/);
  assert.match(csp, /default-src 'none'/);
  assert.equal(/script-src[^;]*data:/.test(csp), false);
});
