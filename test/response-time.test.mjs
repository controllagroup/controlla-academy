import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';
import { handleFeedback } from '../server/feedback.mjs';
import { validateLesson, validateModule } from '../server/validate.mjs';

const BASE = 'https://x.test';
const q = n => ({ id: 'q' + n, question: 'Pergunta ' + n + ' do vídeo?', options: ['certa', 'errada', 'outra'], answer: 0 });
const lessonInput = extra => ({ title: 'Aula', type: 'video', url: 'https://youtu.be/UrP9RoujCHY', ...extra });

test('validateLesson: quiz_minutes opcional, inteiro de 1 a 180; vazio ou 0 = sem limite', () => {
  assert.equal(validateLesson(lessonInput({ quiz_minutes: '5' })).value.quiz_minutes, 5);
  assert.equal(validateLesson(lessonInput({ quiz_minutes: '' })).value.quiz_minutes, 0);
  assert.equal(validateLesson(lessonInput({ quiz_minutes: 0 })).value.quiz_minutes, 0);
  assert.equal('quiz_minutes' in validateLesson(lessonInput()).value, false);
  for (const bad of [-1, 181, 2.5, 'abc']) assert.equal(validateLesson(lessonInput({ quiz_minutes: bad })).ok, false, String(bad));
});

test('validateModule: assessment_minutes opcional, inteiro de 1 a 180; vazio ou 0 = sem limite', () => {
  const base = { title: 'Módulo', track_id: '' };
  assert.equal(validateModule({ ...base, assessment_minutes: '30' }).value.assessment_minutes, 30);
  assert.equal(validateModule({ ...base, assessment_minutes: '' }).value.assessment_minutes, 0);
  assert.equal('assessment_minutes' in validateModule(base).value, false);
  for (const bad of [-5, 181, 1.5, 'x']) assert.equal(validateModule({ ...base, assessment_minutes: bad }).ok, false, String(bad));
});

async function make(minutes) {
  const db = createFakeDb({
    meta: { migration: { done_at: 'x' } },
    tracks: { t: { title: 'T', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't', title: 'M1', active: true, order: 0, lessons: [
      { id: 'l1', title: 'Aula 1', type: 'video', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', active: true, order: 0, quiz_minutes: minutes, questions: [q(1), q(2)] }
    ] } },
    companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t'] } }
  });
  await db.collection('learners').doc('u1').collection('progress').doc('l1').set({ opened_at: 'a', completed_at: 'b' });
  const user = { id: 'u1', companyIds: ['alfa'] };
  const access = await loadAccess(db, createCatalogStore(db), user, []);
  let clock = Date.parse('2026-11-28T12:00:00Z');
  const call = async (method, path, body) => {
    const response = await handleFeedback(
      new Request(BASE + path, { method, headers: { origin: BASE, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
      new URL(BASE + path), { db, user, access, validOrigin: (r, u) => r.headers.get('origin') === u.origin, rateLimit: async () => true, now: () => clock });
    return { status: response.status, body: await response.json() };
  };
  return { db, call, access, advance: seconds => { clock += seconds * 1000; } };
}

test('quiz com tempo: o catálogo informa o limite e o GET não entrega as perguntas', async () => {
  const { call, access } = await make(5);
  assert.equal(access.catalog[0].lessons[0].quiz_minutes, 5);
  const info = await call('GET', '/api/quiz-video/l1');
  assert.equal(info.body.time_limit_minutes, 5);
  assert.deepEqual(info.body.questions, []);
});

test('quiz com tempo: /iniciar entrega perguntas e prazo; responder sem iniciar é recusado', async () => {
  const { call } = await make(5);
  assert.equal((await call('POST', '/api/quiz-video/l1', { answers: [0, 0] })).status, 409);
  const start = await call('POST', '/api/quiz-video/l1/iniciar', {});
  assert.equal(start.status, 200);
  assert.equal(start.body.questions.length, 2);
  assert.equal(start.body.seconds, 300);
  assert.equal(JSON.stringify(start.body).includes('"answer"'), false);
});

test('quiz com tempo: dentro do prazo vale; depois do prazo (com tolerância de 15 s) é recusado', async () => {
  const ok = await make(5);
  await ok.call('POST', '/api/quiz-video/l1/iniciar', {});
  ok.advance(310);
  assert.equal((await ok.call('POST', '/api/quiz-video/l1', { answers: [0, 0] })).status, 200);

  const late = await make(5);
  await late.call('POST', '/api/quiz-video/l1/iniciar', {});
  late.advance(316);
  const refused = await late.call('POST', '/api/quiz-video/l1', { answers: [0, 0] });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.expired, true);
  assert.equal(late.db.dump()['learners/u1/lessonquiz/l1']?.attempts ?? 0, 0);
});

test('quiz com tempo: respostas em branco contam como erro e cada tentativa exige novo início', async () => {
  const { call, db } = await make(5);
  await call('POST', '/api/quiz-video/l1/iniciar', {});
  const result = await call('POST', '/api/quiz-video/l1', { answers: [0, null] });
  assert.equal(result.status, 200);
  assert.deepEqual([result.body.score, result.body.percent], [1, 50]);
  assert.equal((await call('POST', '/api/quiz-video/l1', { answers: [0, 0] })).status, 409);
  assert.equal(db.dump()['learners/u1/lessonquiz/l1'].attempt_started_ms, undefined);
});

test('quiz sem tempo: continua como antes (sem /iniciar; null não é aceito)', async () => {
  const { call } = await make(0);
  const info = await call('GET', '/api/quiz-video/l1');
  assert.equal(info.body.questions.length, 2);
  assert.equal((await call('POST', '/api/quiz-video/l1', { answers: [0, null] })).status, 400);
  assert.equal((await call('POST', '/api/quiz-video/l1', { answers: [0, 0] })).status, 200);
});

test('quiz com tempo: só inicia depois de concluir o vídeo', async () => {
  const { call, db } = await make(5);
  await db.collection('learners').doc('u1').collection('progress').doc('l1').set({ opened_at: 'a' });
  assert.equal((await call('POST', '/api/quiz-video/l1/iniciar', {})).status, 403);
});
