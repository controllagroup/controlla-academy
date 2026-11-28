import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb, seed, user, call, readyForQuiz } from './helpers/worker-harness.mjs';

const authored = [
  { id: 'q1', question: 'Pergunta 1?', options: ['certa', 'errada'], answer: 0 },
  { id: 'q2', question: 'Pergunta 2?', options: ['errada', 'certa'], answer: 1 },
  { id: 'q3', question: 'Pergunta 3?', options: ['certa', 'errada', 'outra'], answer: 0 }
];

async function authoredDb() {
  const data = seed();
  data.modules['b1-2'].questions = authored;
  const db = createFakeDb(data);
  await readyForQuiz(db);
  return db;
}

test('avaliação própria: perguntas sem a resposta, total e nota (aprova com 80%)', async () => {
  const db = await authoredDb();
  const info = await (await call(db, user, 'GET', '/api/avaliacoes/b1-2')).json();
  assert.equal(info.questions.length, 3);
  assert.equal(JSON.stringify(info).includes('answer'), false);
  const fail = await (await call(db, user, 'POST', '/api/avaliacoes/b1-2', { answers: [0, 1, 1] })).json();
  assert.deepEqual([fail.score, fail.total, fail.passed], [2, 3, false]);
  const pass = await (await call(db, user, 'POST', '/api/avaliacoes/b1-2', { answers: [0, 1, 0] })).json();
  assert.deepEqual([pass.score, pass.total, pass.passed], [3, 3, true]);
  assert.equal(db.dump()['learners/u1/assessments/b1-2'].certified_total, 3);
});

test('avaliação própria: quantidade errada de respostas é 400', async () => {
  const db = await authoredDb();
  assert.equal((await call(db, user, 'POST', '/api/avaliacoes/b1-2', { answers: [0, 1] })).status, 400);
});

test('/api/home informa has_assessment e question_count sem vazar respostas', async () => {
  const db = await authoredDb();
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  const mod = body.catalog.find(m => m.id === 'b1-2');
  assert.deepEqual([mod.has_assessment, mod.question_count], [true, 3]);
  assert.equal(JSON.stringify(body).includes('"answer"'), false);
});

test('módulo com o banco antigo: has_assessment e 5 perguntas', async () => {
  const db = createFakeDb(seed());
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  const legacy = body.catalog.find(m => m.id === 'b1-2');
  assert.deepEqual([legacy.has_assessment, legacy.question_count], [true, 5]);
});

test('módulo sem perguntas próprias nem banco antigo: sem avaliação', async () => {
  const data = seed();
  data.modules.novo = { track_id: 'sap', title: 'Novo', active: true, order: 5, lessons: [] };
  const db = createFakeDb(data);
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  const novo = body.catalog.find(m => m.id === 'novo');
  assert.deepEqual([novo.has_assessment, novo.question_count], [false, 0]);
  const info = await (await call(db, user, 'GET', '/api/avaliacoes/novo')).json();
  assert.equal(info.unavailable, true);
});
