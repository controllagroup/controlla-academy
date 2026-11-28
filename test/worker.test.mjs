import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';
import { certificateHtml } from '../server/certificate.mjs';

execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: new URL('..', import.meta.url) });
const { default: app, legacyCatalog } = await import('../dist/server/index.js');

const lesson = (id) => ({ id, title: id, description: '', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video', active: true, order: 0 });
const seed = () => ({
  meta: { migration: { done_at: 'x' } },
  tracks: { sap: { title: 'SAP', classification: 'mista', active: true, order: 0 }, oculta: { title: 'Oculta', classification: 'mista', active: true, order: 1 } },
  modules: {
    'b1-2': { track_id: 'sap', title: 'Funcionalidades', active: true, order: 0, lessons: [lesson('s0-r3'), lesson('s0-r4'), lesson('s0-r7')] },
    'b1-3': { track_id: 'oculta', title: 'Módulo oculto', active: true, order: 0, lessons: [lesson('s0-r12')] }
  },
  companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['sap'] } },
  accounts: { u1: { email: 'u1@x.com', name: 'Maria', role: 'usuario', company_ids: ['alfa'] }, u9: { email: 'adm@x.com', name: 'Admin', role: 'admin', company_ids: [] } },
  learners: { u1: { id: 'u1', email: 'u1@x.com', name: 'Maria', last_access: '2026-01-01' } }
});
const user = { id: 'u1', email: 'u1@x.com', name: 'Maria Souza', manager: false, companyIds: ['alfa'] };
const admin = { id: 'u9', email: 'adm@x.com', name: 'Admin', manager: true, companyIds: [] };

async function call(db, who, method, path, body, extraEnv = {}) {
  const access = await loadAccess(db, createCatalogStore(db), who, legacyCatalog);
  const request = new Request('https://x.test' + path, {
    method, headers: { origin: 'https://x.test', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return app.fetch(request, { firestore: db, access, certificateHtml, rateLimit: async () => true, ...extraEnv }, who);
}
async function withCertificate() {
  const db = createFakeDb(seed());
  await db.collection('learners').doc('u1').collection('assessments').doc('b1-3').set({
    certificate_id: 'cert-1', certified_score: 5, certified_at: '2026-11-28T15:00:00.000Z', certificate_name: 'Maria Souza'
  });
  return db;
}

test('/api/home devolve só o catálogo visível, empresas e certificados (inclusive de módulo oculto)', async () => {
  const db = await withCertificate();
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  assert.deepEqual(body.catalog.map(m => m.id), ['b1-2']);
  assert.deepEqual(body.companies.map(c => c.name), ['Alfa']);
  assert.deepEqual(body.certificates.map(c => [c.module_id, c.title]), [['b1-3', 'Módulo oculto']]);
  assert.equal(body.manager, false);
  assert.equal(body.migrated, true);
});

test('/api/home de usuário sem empresas: catálogo vazio, sem erro', async () => {
  const db = createFakeDb(seed());
  const response = await call(db, { ...user, companyIds: [] }, 'GET', '/api/home');
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).catalog, []);
});

test('banco não migrado: todos veem o catálogo atual', async () => {
  const data = seed(); delete data.meta;
  const body = await (await call(createFakeDb(data), { ...user, companyIds: [] }, 'GET', '/api/home')).json();
  assert.equal(body.catalog.length, legacyCatalog.length);
  assert.equal(body.migrated, false);
});

test('progresso: aula visível funciona; aula de outra trilha é 404; ação inválida é 400', async () => {
  const db = createFakeDb(seed());
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'complete' })).status, 200);
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r12', action: 'open' })).status, 404);
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'xx' })).status, 400);
});

test('avaliação de módulo não visível é 404', async () => {
  assert.equal((await call(createFakeDb(seed()), user, 'GET', '/api/avaliacoes/b1-3')).status, 404);
});

test('certificado emitido continua acessível mesmo com a trilha oculta; sem registro é 404', async () => {
  const db = await withCertificate();
  const ok = await call(db, user, 'GET', '/api/certificados/b1-3');
  assert.equal(ok.status, 200);
  const html = await ok.text();
  assert.ok(html.includes('Maria Souza') && html.includes('Módulo oculto') && html.includes('Aproveitamento de 100%'));
  assert.equal((await call(db, user, 'GET', '/api/certificados/b1-2')).status, 404);
});

test('/api/team: usuário comum 403; administrador vê todos com empresas e catálogo completo', async () => {
  const db = createFakeDb(seed());
  assert.equal((await call(db, user, 'GET', '/api/team')).status, 403);
  const body = await (await call(db, admin, 'GET', '/api/team')).json();
  assert.deepEqual(body.learners[0].company_ids, ['alfa']);
  assert.deepEqual(body.companies, [{ id: 'alfa', name: 'Alfa' }]);
  assert.deepEqual(body.catalog.map(m => m.id), ['b1-2', 'b1-3']);
});

test('/admin.js só é entregue a administradores', async () => {
  const db = createFakeDb(seed());
  assert.equal((await call(db, user, 'GET', '/admin.js')).status, 403);
  const ok = await call(db, admin, 'GET', '/admin.js');
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("content-type"), /javascript/);
});

test('certificado mostra o nome ATUAL do perfil, não o nome de quando foi emitido', async () => {
  const db = await withCertificate();
  const html = await (await call(db, { ...user, name: 'Maria Silva Souza' }, 'GET', '/api/certificados/b1-3')).text();
  assert.ok(html.includes('Maria Silva Souza'));
  assert.equal(html.includes('>Maria Souza<'), false);
});

test('respostas da API e das páginas trazem cabeçalhos de segurança', async () => {
  const db = createFakeDb(seed());
  for (const path of ['/api/home', '/', '/app.js']) {
    const r = await call(db, user, 'GET', path);
    assert.match(r.headers.get('strict-transport-security'), /max-age=\d{7,}/, path);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', path);
    assert.match(r.headers.get('permissions-policy'), /camera=\(\)/, path);
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin', path);
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin', path);
  }
  const page = await call(db, user, 'GET', '/');
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
});

async function readyForQuiz(db) {
  for (const id of ['s0-r3', 's0-r4', 's0-r7']) await call(db, user, 'POST', '/api/progress', { id, action: 'complete' });
}

test('avaliação: tentativas limitadas por usuário e módulo (429) para impedir chute em massa', async () => {
  const db = createFakeDb(seed());
  await readyForQuiz(db);
  const calls = [];
  const limited = async (key, limit, windowMs) => { calls.push([key, limit, windowMs]); return false; };
  const r = await call(db, user, 'POST', '/api/avaliacoes/b1-2', { answers: [0, 0, 0, 0, 0] }, { rateLimit: limited });
  assert.equal(r.status, 429);
  assert.deepEqual(calls, [['quiz:u1:b1-2', 6, 3600000]]);
});

test('avaliação: dentro do limite a resposta é corrigida normalmente', async () => {
  const db = createFakeDb(seed());
  await readyForQuiz(db);
  const r = await call(db, user, 'POST', '/api/avaliacoes/b1-2', { answers: [0, 0, 0, 0, 0] });
  assert.equal(r.status, 200);
  assert.equal(typeof (await r.json()).score, 'number');
});
