import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb, seed, user, call } from './helpers/worker-harness.mjs';

test('/api/home traz as notas e os resultados de quiz da própria pessoa, a quantidade de perguntas e nenhuma resposta', async () => {
  const data = seed();
  data.modules['b1-2'].lessons[0].questions = [
    { id: 'q1', question: 'Pergunta?', options: ['a', 'b'], answer: 1 }, { id: 'q2', question: 'Outra?', options: ['a', 'b'], answer: 0 }
  ];
  const db = createFakeDb(data);
  await db.collection('learners').doc('u1').collection('ratings').doc('s0-r3').set({ stars: 4, comment: 'Bom', created_at: 'x', updated_at: 'y' });
  await db.collection('learners').doc('u1').collection('lessonquiz').doc('s0-r3').set({ attempts: 2, first_percent: 50, best_percent: 100, last_percent: 100, total: 2 });
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  assert.deepEqual(body.ratings, { 's0-r3': { stars: 4, comment: 'Bom' } });
  assert.deepEqual(body.lesson_quiz, { 's0-r3': { attempts: 2, first_percent: 50, best_percent: 100, last_percent: 100 } });
  const lesson = body.catalog.find(m => m.id === 'b1-2').lessons.find(l => l.id === 's0-r3');
  assert.equal(lesson.quiz_count, 2);
  assert.equal(lesson.questions, undefined);
  assert.equal(JSON.stringify(body).includes('"answer"'), false);
});

test('/api/home sem notas nem quizzes devolve objetos vazios', async () => {
  const body = await (await call(createFakeDb(seed()), user, 'GET', '/api/home')).json();
  assert.deepEqual([body.ratings, body.lesson_quiz], [{}, {}]);
});
