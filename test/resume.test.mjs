import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb, seed, user, call } from './helpers/worker-harness.mjs';
import { resumeAt, pickResume } from '../src/watch-core.js';

test('resumeAt: volta ao ponto salvo, mas não nos primeiros 10 s nem nos últimos 15 s do vídeo', () => {
  assert.equal(resumeAt({ last_position: 125.7, duration: 600 }), 125);
  assert.equal(resumeAt({ last_position: 5, duration: 600 }), 0);
  assert.equal(resumeAt({ last_position: 590, duration: 600 }), 0);
  assert.equal(resumeAt({ last_position: 590 }, 1200), 590);
  assert.equal(resumeAt(null), 0);
  assert.equal(resumeAt({ last_position: 'x', duration: 600 }), 0);
  assert.equal(resumeAt({ last_position: -4, duration: 600 }), 0);
});

test('pickResume: a aula aberta mais recentemente que não foi concluída; senão a primeira pendente', () => {
  const lessons = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const progress = new Map([
    ['a', { opened_at: '2026-11-01', completed_at: '2026-11-01' }],
    ['c', { opened_at: '2026-11-03' }],
    ['b', { opened_at: '2026-11-02' }]
  ]);
  assert.equal(pickResume(lessons, progress).id, 'c');
  assert.equal(pickResume(lessons, new Map()).id, 'a');
  progress.set('c', { opened_at: '2026-11-03', completed_at: 'x' });
  assert.equal(pickResume(lessons, progress).id, 'b');
  for (const lesson of lessons) progress.set(lesson.id, { opened_at: 'x', completed_at: 'y' });
  assert.equal(pickResume(lessons, progress), null);
});

test('/api/home devolve a última posição de cada vídeo', async () => {
  const db = createFakeDb(seed());
  await db.collection('learners').doc('u1').collection('watch').doc('s0-r3').set({ wall_seconds: 60, content_seconds: 60, unique_seconds: 60, duration: 300, last_position: 125 });
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  assert.equal(body.watch.find(row => row.lesson_id === 's0-r3').last_position, 125);
});
