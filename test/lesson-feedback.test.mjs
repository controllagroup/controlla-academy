import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';
import { handleFeedback } from '../server/feedback.mjs';
import { validateRating } from '../server/validate.mjs';

const BASE = 'https://x.test';
const q = (n, answer = 0) => ({ id: 'q' + n, question: 'Pergunta ' + n + ' do vídeo?', options: ['certa', 'errada', 'outra'], answer });

function makeDb(extra = {}) {
  return createFakeDb({
    meta: { migration: { done_at: 'x' } },
    tracks: { t: { title: 'T', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't', title: 'M1', active: true, order: 0, lessons: [
      { id: 'l1', title: 'Aula 1', type: 'video', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', active: true, order: 0, questions: [q(1), q(2), q(3), q(4, 2), q(5)] },
      { id: 'l2', title: 'Aula 2', type: 'video', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', active: true, order: 1 }
    ] } },
    companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t'] } },
    ...extra
  });
}

async function make({ db = makeDb(), limited = false, companyIds = ['alfa'] } = {}) {
  const user = { id: 'u1', companyIds };
  const access = await loadAccess(db, createCatalogStore(db), user, []);
  const call = async (method, path, body, headers = {}) => {
    const response = await handleFeedback(
      new Request(BASE + path, { method, headers: { origin: BASE, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }),
      new URL(BASE + path), { db, user, access, validOrigin: (r, u) => r.headers.get('origin') === u.origin, rateLimit: async () => !limited, now: () => Date.parse('2026-11-28T12:00:00Z') });
    return { status: response.status, body: await response.json() };
  };
  return { db, access, call };
}
const complete = db => db.collection('learners').doc('u1').collection('progress').doc('l1').set({ opened_at: 'a', completed_at: 'b' });

test('validateRating: estrelas inteiras de 1 a 5 e comentário opcional até 300 caracteres', () => {
  assert.deepEqual(validateRating({ stars: 5, comment: '  Muito bom!  ' }).value, { stars: 5, comment: 'Muito bom!' });
  assert.equal(validateRating({ stars: 3 }).value.comment, '');
  for (const stars of [0, 6, 2.5, '4', null, undefined, NaN]) assert.equal(validateRating({ stars }).ok, false, String(stars));
  assert.equal(validateRating({ stars: 4, comment: 'x'.repeat(301) }).ok, false);
});

test('catálogo: perguntas do vídeo nunca vão ao navegador; só a quantidade', async () => {
  const { access } = await make();
  const lesson = access.catalog[0].lessons.find(item => item.id === 'l1');
  assert.equal(lesson.questions, undefined);
  assert.equal(lesson.quiz_count, 5);
  assert.equal(access.catalog[0].lessons.find(item => item.id === 'l2').quiz_count, undefined);
  assert.equal(JSON.stringify(access.catalog).includes('"answer"'), false);
  assert.equal(access.lessonQuestions.get('l1').length, 5);
});

// ---- nota por estrelas ----
test('nota: grava, atualiza (mantendo a data de criação) e devolve o que foi salvo', async () => {
  const { call, db } = await make();
  const first = await call('POST', '/api/nota', { lesson_id: 'l1', stars: 4, comment: 'Bom' });
  assert.equal(first.status, 200);
  assert.deepEqual([first.body.stars, first.body.comment], [4, 'Bom']);
  const created = db.dump()['learners/u1/ratings/l1'].created_at;
  const second = await call('POST', '/api/nota', { lesson_id: 'l1', stars: 2, comment: '' });
  assert.equal(second.status, 200);
  const saved = db.dump()['learners/u1/ratings/l1'];
  assert.deepEqual([saved.stars, saved.comment, saved.created_at], [2, '', created]);
});

test('nota: aula que a pessoa não vê é 404; estrelas inválidas 400; Origin 403; tipo 415; limite 429', async () => {
  const { call } = await make();
  assert.equal((await call('POST', '/api/nota', { lesson_id: 'outra', stars: 5 })).status, 404);
  assert.equal((await call('POST', '/api/nota', { lesson_id: 'l1', stars: 9 })).status, 400);
  assert.equal((await call('POST', '/api/nota', { lesson_id: 'l1', stars: 5 }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call('POST', '/api/nota', { lesson_id: 'l1', stars: 5 }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await (await make({ limited: true })).call('POST', '/api/nota', { lesson_id: 'l1', stars: 5 })).status, 429);
  const nobody = await make({ companyIds: [] });
  assert.equal((await nobody.call('POST', '/api/nota', { lesson_id: 'l1', stars: 5 })).status, 404);
});

// ---- quiz do vídeo ----
test('quiz: só libera depois de concluir o vídeo e nunca devolve as respostas', async () => {
  const { call, db } = await make();
  const blocked = await call('GET', '/api/quiz-video/l1');
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.ready, false);
  assert.deepEqual(blocked.body.questions, []);
  assert.equal((await call('POST', '/api/quiz-video/l1', { answers: [0, 0, 0, 0, 0] })).status, 403);
  await complete(db);
  const open = await call('GET', '/api/quiz-video/l1');
  assert.equal(open.body.ready, true);
  assert.equal(open.body.questions.length, 5);
  assert.equal(JSON.stringify(open.body).includes('"answer"'), false);
});

test('quiz: corrige no servidor, marca quais acertou (sem revelar a certa) e guarda 1ª tentativa, melhor e última', async () => {
  const { call, db } = await make();
  await complete(db);
  const one = await call('POST', '/api/quiz-video/l1', { answers: [0, 0, 0, 0, 0] }); // q4 certa é a 2 -> erra 1
  assert.equal(one.status, 200);
  assert.deepEqual([one.body.score, one.body.total, one.body.percent], [4, 5, 80]);
  assert.deepEqual(one.body.correct, [true, true, true, false, true]);
  assert.equal(JSON.stringify(one.body).includes('"answer"'), false);
  const two = await call('POST', '/api/quiz-video/l1', { answers: [1, 1, 1, 1, 1] }); // erra 4... acerta só q4? q4 certa=2 -> 1 errada; todas erradas
  assert.equal(two.body.percent, 0);
  const three = await call('POST', '/api/quiz-video/l1', { answers: [0, 0, 0, 2, 0] });
  assert.equal(three.body.percent, 100);
  const saved = db.dump()['learners/u1/lessonquiz/l1'];
  assert.deepEqual([saved.attempts, saved.first_percent, saved.best_percent, saved.last_percent, saved.total], [3, 80, 100, 100, 5]);
});

test('quiz: quantidade errada de respostas, vídeo sem quiz e limite de tentativas', async () => {
  const { call, db } = await make();
  await complete(db);
  assert.equal((await call('POST', '/api/quiz-video/l1', { answers: [0, 0] })).status, 400);
  assert.equal((await call('POST', '/api/quiz-video/l1', { answers: [9, 0, 0, 0, 0] })).status, 400);
  assert.equal((await call('GET', '/api/quiz-video/l2')).status, 404);
  const limited = await make({ db: makeDb(), limited: true });
  await complete(limited.db);
  assert.equal((await limited.call('POST', '/api/quiz-video/l1', { answers: [0, 0, 0, 2, 0] })).status, 429);
});
