import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';

async function make(manager = true) {
  const db = createFakeDb({
    accounts: { adm: { role: 'admin', name: 'Admin', company_ids: [] }, u1: { name: 'Ana', role: 'usuario', company_ids: ['a'] } },
    companies: { a: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t'] } },
    tracks: { t: { title: 'T', classification: 'mista', active: true } },
    modules: { m1: { track_id: 't', title: 'M1', active: true, lessons: [{ id: 'l1', title: 'Aula 1', type: 'video', active: true }] } }
  });
  await db.collection('learners').doc('u1').collection('ratings').doc('l1').set({ stars: 4, comment: 'Bom', updated_at: '2026-11-01T00:00:00.000Z' });
  await db.collection('learners').doc('u1').collection('lessonquiz').doc('l1').set({ first_percent: 40, best_percent: 80, attempts: 2 });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'adm', manager }, legacyCatalog: [], validOrigin: () => true };
  return path => handleAdmin(new Request('https://x.test' + path), new URL('https://x.test' + path), ctx);
}

test('GET /api/admin/qualidade devolve a qualidade por vídeo (nota média, quiz e comentários)', async () => {
  const r = await (await make())('/api/admin/qualidade');
  const body = await r.json();
  assert.equal(r.status, 200);
  assert.deepEqual([body.quality[0].lessonId, body.quality[0].average, body.quality[0].quizFirstAverage, body.quality[0].comments[0].comment], ['l1', 4, 40, 'Bom']);
});

test('qualidade: só administrador', async () => {
  assert.equal((await (await make(false))('/api/admin/qualidade')).status, 403);
});
