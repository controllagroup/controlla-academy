import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';

const lesson = id => ({ id, title: id, type: 'video', active: true, order: 0 });

test('perguntas próprias ficam em access.questions e nunca dentro do catálogo enviado ao navegador', async () => {
  const db = createFakeDb({
    meta: { migration: { done_at: 'x' } },
    tracks: { t1: { title: 'T1', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't1', title: 'M1', active: true, order: 0, lessons: [lesson('a1')],
      questions: [{ id: 'q1', question: 'Pergunta de teste?', options: ['A', 'B'], answer: 1 }] } },
    companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t1'] } }
  });
  const result = await loadAccess(db, createCatalogStore(db), { id: 'u', companyIds: ['alfa'] }, []);
  assert.equal(result.questions.get('m1').length, 1);
  assert.equal(result.catalog[0].questions, undefined);
  assert.equal(JSON.stringify(result.catalog).includes('answer'), false);
});
