import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';

const BASE = 'https://x.test';
function make() {
  const db = createFakeDb({
    accounts: { u1: { email: 'a@x.com', name: 'Admin', role: 'admin', active: true } },
    tracks: { t: { title: 'T', classification: 'mista', active: true, order: 0 } },
    modules: { mod1: { track_id: 't', title: 'M1', active: true, order: 0, lessons: [] } }
  });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'u1', manager: true }, legacyCatalog: [], validOrigin: (r, u) => r.headers.get('origin') === u.origin };
  const call = async (path, body) => {
    const response = await handleAdmin(new Request(BASE + path, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify(body) }), new URL(BASE + path), ctx);
    return { status: response.status, body: await response.json() };
  };
  return { db, call };
}
const q = (over = {}) => ({ question: 'Qual recurso controla o acesso?', correct: 'Autorizações', wrong: ['Alertas', 'Moedas'], ...over });

test('perguntas: cria com id, alternativas embaralhadas e resposta correta indicada', async () => {
  const { call, db } = make();
  const r = await call('/api/admin/perguntas', { module_id: 'mod1', question: q() });
  assert.equal(r.status, 200);
  assert.match(r.body.id, /^[a-z0-9-]+$/);
  const saved = db.dump()['modules/mod1'].questions;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].options[saved[0].answer], 'Autorizações');
  assert.equal(saved[0].options.length, 3);
});

test('perguntas: atualiza pela id, recusa inválidas e módulo inexistente, limita a 30', async () => {
  const { call, db } = make();
  const first = (await call('/api/admin/perguntas', { module_id: 'mod1', question: q() })).body;
  const upd = await call('/api/admin/perguntas', { module_id: 'mod1', question: { ...q({ question: 'Texto novo da pergunta?' }), id: first.id } });
  assert.equal(upd.status, 200);
  assert.equal(db.dump()['modules/mod1'].questions.length, 1);
  assert.equal(db.dump()['modules/mod1'].questions[0].question, 'Texto novo da pergunta?');
  assert.equal((await call('/api/admin/perguntas', { module_id: 'mod1', question: { ...q(), id: 'nao-existe' } })).status, 404);
  assert.equal((await call('/api/admin/perguntas', { module_id: 'zzz', question: q() })).status, 404);
  assert.equal((await call('/api/admin/perguntas', { module_id: 'mod1', question: q({ wrong: ['Autorizações'] }) })).status, 400);
  for (let i = 0; i < 29; i++) assert.equal((await call('/api/admin/perguntas', { module_id: 'mod1', question: q({ question: 'Pergunta número ' + i + '?' }) })).status, 200);
  assert.equal((await call('/api/admin/perguntas', { module_id: 'mod1', question: q({ question: 'Pergunta excedente?' }) })).status, 400);
});

test('perguntas: remover pela id', async () => {
  const { call, db } = make();
  const first = (await call('/api/admin/perguntas', { module_id: 'mod1', question: q() })).body;
  assert.equal((await call('/api/admin/perguntas/remover', { module_id: 'mod1', id: first.id })).status, 200);
  assert.equal(db.dump()['modules/mod1'].questions.length, 0);
  assert.equal((await call('/api/admin/perguntas/remover', { module_id: 'mod1', id: first.id })).status, 404);
});

test('overview informa as perguntas do banco antigo por módulo', async () => {
  const db = createFakeDb({ accounts: { u1: { role: 'admin' } } });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'u1', manager: true }, legacyCatalog: [], legacyQuestionCounts: { 'b1-2': 5 }, validOrigin: () => true };
  const r = await handleAdmin(new Request(BASE + '/api/admin/overview'), new URL(BASE + '/api/admin/overview'), ctx);
  assert.deepEqual((await r.json()).legacy_questions, { 'b1-2': 5 });
});
