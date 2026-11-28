import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb, seed, user, call } from './helpers/worker-harness.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { dispatch } from '../server/dispatch.mjs';
import { validateLesson, validateTrack } from '../server/validate.mjs';

const withWatch = ({ requireWatch = true, watched } = {}) => {
  const data = seed();
  data.tracks.sap.require_watch = requireWatch;
  data.lesson_meta = { 's0-r3': { duration: 100 } };
  if (watched) data.learners['u1/watch'] = undefined;
  const db = createFakeDb(data);
  return db;
};

test('trilha que exige assistir: concluir sem assistir é 409; abrir e desmarcar continuam livres', async () => {
  const db = withWatch();
  const done = await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'complete' });
  assert.equal(done.status, 409);
  assert.match((await done.json()).error, /90%/);
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'open' })).status, 200);
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'undo' })).status, 200);
});

test('trilha que exige assistir: com 90% de cobertura a conclusão manual é aceita', async () => {
  const db = withWatch();
  await db.collection('learners').doc('u1').collection('watch').doc('s0-r3').set({ unique_seconds: 95, duration: 100, wall_seconds: 100, content_seconds: 100 });
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'complete' })).status, 200);
  await db.collection('learners').doc('u1').collection('watch').doc('s0-r4').set({ unique_seconds: 10, duration: 100 });
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r4', action: 'complete' })).status, 409);
});

test('sem a opção ligada (padrão) a conclusão manual continua livre', async () => {
  const db = withWatch({ requireWatch: false });
  assert.equal((await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'complete' })).status, 200);
});

test('/api/home traz duração conhecida, regra da trilha e o resumo de tempo do usuário (sem os trechos)', async () => {
  const db = withWatch();
  await db.collection('learners').doc('u1').collection('watch').doc('s0-r3').set({
    wall_seconds: 50, content_seconds: 100, unique_seconds: 80, duration: 100, max_rate: 2, intervals: [[0, 80]], rates: { 2: 50 }
  });
  const body = await (await call(db, user, 'GET', '/api/home')).json();
  const module = body.catalog.find(item => item.id === 'b1-2');
  assert.equal(module.require_watch, true);
  assert.equal(module.lessons.find(item => item.id === 's0-r3').duration, 100);
  assert.deepEqual(body.watch, [{ lesson_id: 's0-r3', wall_seconds: 50, content_seconds: 100, unique_seconds: 80, duration: 100, max_rate: 2, last_position: 0 }]);
});

test('validateLesson: duração opcional entre 1 e 21600 segundos', () => {
  const base = { title: 'A', url: 'https://youtu.be/UrP9RoujCHY', type: 'video' };
  assert.equal(validateLesson(base).value.duration, undefined);
  assert.equal(validateLesson({ ...base, duration: '' }).value.duration, undefined);
  assert.equal(validateLesson({ ...base, duration: '125' }).value.duration, 125);
  assert.equal(validateLesson({ ...base, duration: 0 }).ok, false);
  assert.equal(validateLesson({ ...base, duration: 99999 }).ok, false);
  assert.equal(validateLesson({ ...base, duration: 'abc' }).ok, false);
});

test('validateTrack: require_watch é booleano e começa desligado', () => {
  assert.equal(validateTrack({ title: 'T', classification: 'mista' }).value.require_watch, false);
  assert.equal(validateTrack({ title: 'T', classification: 'mista', require_watch: true }).value.require_watch, true);
});

test('dispatch encaminha /api/watch ao módulo de medição (não ao app)', async () => {
  const db = createFakeDb({
    meta: { migration: { done_at: 'x' } },
    tracks: { t: { title: 'T', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't', title: 'M', active: true, order: 0, lessons: [{ id: 'l1', title: 'L', type: 'video', video: 'UrP9RoujCHY', active: true, order: 0 }] } },
    companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t'] } }
  });
  let appCalls = 0;
  const ctx = {
    app: { fetch: async () => { appCalls++; return new Response('app'); } }, db, auth: createFakeAuth(), store: createCatalogStore(db),
    user: { id: 'u1', companyIds: ['alfa'], manager: false }, legacyCatalog: [], validOrigin: () => true,
    session: { rateLimit: async () => true }
  };
  const body = { lesson_id: 'l1', wall: 10, rates: { 1: 10 }, ranges: [[0, 10]], duration: 100, position: 10 };
  const r = await dispatch(new Request('https://x.test/api/watch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), ctx);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).unique_seconds, 10);
  assert.equal(appCalls, 0);
});
