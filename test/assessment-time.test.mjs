import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb, seed, user, call, readyForQuiz } from './helpers/worker-harness.mjs';

const authored = [1, 2, 3, 4, 5].map(n => ({ id: 'q' + n, question: 'Pergunta ' + n + '?', options: ['certa', 'errada'], answer: 0 }));
const right = [0, 0, 0, 0, 0];

async function timedDb(minutes = 10) {
  const data = seed();
  data.modules['b1-2'].questions = authored;
  data.modules['b1-2'].assessment_minutes = minutes;
  const db = createFakeDb(data);
  await readyForQuiz(db);
  return db;
}
const path = '/api/avaliacoes/b1-2';

test('avaliação com tempo: catálogo informa o limite e o GET não entrega as perguntas', async () => {
  const db = await timedDb();
  const home = await (await call(db, user, 'GET', '/api/home')).json();
  assert.equal(home.catalog.find(m => m.id === 'b1-2').assessment_minutes, 10);
  const info = await (await call(db, user, 'GET', path)).json();
  assert.equal(info.time_limit_minutes, 10);
  assert.deepEqual(info.questions, []);
});

test('avaliação com tempo: responder sem iniciar é 409; /iniciar entrega perguntas e segundos', async () => {
  const db = await timedDb();
  assert.equal((await call(db, user, 'POST', path, { answers: right })).status, 409);
  const start = await call(db, user, 'POST', path + '/iniciar', {});
  const body = await start.json();
  assert.equal(start.status, 200);
  assert.equal(body.questions.length, 5);
  assert.equal(body.seconds, 600);
  assert.equal(JSON.stringify(body).includes('answer"'), false);
});

test('avaliação com tempo: dentro do prazo aprova; atrasada é recusada e não conta tentativa', async () => {
  const db = await timedDb();
  await call(db, user, 'POST', path + '/iniciar', {});
  const pass = await (await call(db, user, 'POST', path, { answers: [0, 0, null, 0, 0] })).json();
  assert.deepEqual([pass.score, pass.passed], [4, true]);

  const late = await timedDb();
  await call(late, user, 'POST', path + '/iniciar', {});
  await late.collection('learners').doc('u1').collection('assessments').doc('b1-2').set({ attempt_started_ms: Date.now() - 700 * 1000 }, { merge: true });
  const refused = await call(late, user, 'POST', path, { answers: right });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).expired, true);
  assert.equal(late.dump()['learners/u1/assessments/b1-2'].certificate_id ?? null, null);
});

test('avaliação com tempo: tentativa reprovada exige novo início', async () => {
  const db = await timedDb();
  await call(db, user, 'POST', path + '/iniciar', {});
  assert.equal((await (await call(db, user, 'POST', path, { answers: [1, 1, 1, 1, 1] })).json()).passed, false);
  assert.equal((await call(db, user, 'POST', path, { answers: right })).status, 409);
});

test('avaliação sem tempo: continua igual (sem null)', async () => {
  const db = await timedDb(0);
  assert.equal((await (await call(db, user, 'GET', path)).json()).questions.length, 5);
  assert.equal((await call(db, user, 'POST', path, { answers: [0, 0, null, 0, 0] })).status, 400);
});

test('avaliação com tempo: não inicia antes de concluir os vídeos', async () => {
  const data = seed();
  data.modules['b1-2'].questions = authored;
  data.modules['b1-2'].assessment_minutes = 10;
  const db = createFakeDb(data);
  assert.equal((await call(db, user, 'POST', path + '/iniciar', {})).status, 403);
});
