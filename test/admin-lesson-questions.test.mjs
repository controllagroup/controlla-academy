import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';

const BASE = 'https://x.test';
function make(manager = true) {
  const db = createFakeDb({
    accounts: { adm: { role: 'admin' } },
    tracks: { t: { title: 'T', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't', title: 'M1', active: true, order: 0, lessons: [
      { id: 'l1', title: 'Aula 1', type: 'video', active: true, order: 0 }, { id: 'l2', title: 'Aula 2', type: 'video', active: true, order: 1 }] } }
  });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'adm', manager }, legacyCatalog: [], validOrigin: () => true };
  const call = async (path, body) => {
    const r = await handleAdmin(new Request(BASE + path, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify(body) }), new URL(BASE + path), ctx);
    return { status: r.status, body: await r.json() };
  };
  return { db, call };
}
const q = (over = {}) => ({ question: 'O que o vídeo explicou?', correct: 'O conceito', wrong: ['Nada', 'Outro assunto'], ...over });
const lessonOf = (db, id = 'l1') => db.dump()['modules/m1'].lessons.find(lesson => lesson.id === id);

test('perguntas do vídeo: cria com alternativas embaralhadas, só na aula indicada', async () => {
  const { call, db } = make();
  const r = await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: q() });
  assert.equal(r.status, 200);
  const saved = lessonOf(db).questions;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].options[saved[0].answer], 'O conceito');
  assert.equal(lessonOf(db, 'l2').questions, undefined);
});

test('perguntas do vídeo: atualiza e remove pela id; 404 para módulo, aula ou pergunta inexistente', async () => {
  const { call, db } = make();
  const { body } = await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: q() });
  assert.equal((await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: { ...q({ question: 'Texto novo da pergunta?' }), id: body.id } })).status, 200);
  assert.equal(lessonOf(db).questions[0].question, 'Texto novo da pergunta?');
  assert.equal((await call('/api/admin/perguntas-video', { module_id: 'zzz', lesson_id: 'l1', question: q() })).status, 404);
  assert.equal((await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'zzz', question: q() })).status, 404);
  assert.equal((await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: { ...q(), id: 'nao-existe' } })).status, 404);
  assert.equal((await call('/api/admin/perguntas-video/remover', { module_id: 'm1', lesson_id: 'l1', id: body.id })).status, 200);
  assert.equal(lessonOf(db).questions.length, 0);
  assert.equal((await call('/api/admin/perguntas-video/remover', { module_id: 'm1', lesson_id: 'l1', id: body.id })).status, 404);
});

test('perguntas do vídeo: inválidas são 400, limite de 10 por vídeo e não administrador é 403', async () => {
  const { call } = make();
  assert.equal((await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: q({ wrong: ['O conceito'] }) })).status, 400);
  for (let i = 0; i < 10; i++) assert.equal((await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: q({ question: 'Pergunta número ' + i + '?' }) })).status, 200);
  assert.equal((await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: q({ question: 'Pergunta excedente?' }) })).status, 400);
  assert.equal((await make(false).call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: q() })).status, 403);
});

test('editar a aula (título, link) não apaga as perguntas do vídeo', async () => {
  const { call, db } = make();
  await call('/api/admin/perguntas-video', { module_id: 'm1', lesson_id: 'l1', question: q() });
  const r = await call('/api/admin/aulas', { module_id: 'm1', lesson: { id: 'l1', title: 'Novo título', url: 'https://youtu.be/UrP9RoujCHY', type: 'video', description: '' } });
  assert.equal(r.status, 200);
  assert.equal(lessonOf(db).title, 'Novo título');
  assert.equal(lessonOf(db).questions.length, 1);
});
