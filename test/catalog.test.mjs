import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';

const lesson = (id, over = {}) => ({ id, title: id, description: '', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video', active: true, order: 0, ...over });
const legacy = [{ id: 'old', title: 'Antigo', track: 'SAP Business One', lessons: [{ id: 'l-old', title: 'x', type: 'video' }] }];

function seed(extra = {}) {
  return {
    meta: { migration: { done_at: 'x' } },
    tracks: {
      t1: { title: 'Trilha 1', classification: 'mista', active: true, order: 0 },
      t3: { title: 'Trilha Interna', classification: 'interna', active: false === true, order: 1 }
    },
    modules: {
      m1: { track_id: 't1', title: 'Módulo 1', active: true, order: 0, lessons: [lesson('a1', { order: 1 }), lesson('a2', { active: false }), lesson('a0', { order: 0 })] },
      m2: { track_id: 't1', title: 'Desativado', active: false, order: 1, lessons: [lesson('b1')] }
    },
    companies: {
      alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t1'] },
      beta: { name: 'Beta', type: 'externa', active: true, track_ids: ['t1'] },
      off: { name: 'Off', type: 'externa', active: false, track_ids: ['t1'] }
    },
    ...extra
  };
}
const access = (db, companyIds, opts) => loadAccess(db, createCatalogStore(db, opts), { id: 'u', companyIds }, legacy);

test('mesma trilha em duas empresas aparece uma vez com as duas empresas', async () => {
  const result = await access(createFakeDb(seed()), ['alfa', 'beta']);
  assert.equal(result.catalog.length, 1);
  assert.deepEqual(result.catalog[0].companies, ['Alfa', 'Beta']);
  assert.equal(result.catalog[0].track, 'Trilha 1');
  assert.equal(result.catalog[0].track_id, 't1');
});

test('usuário sem empresas recebe catálogo vazio, sem erro', async () => {
  const result = await access(createFakeDb(seed()), []);
  assert.deepEqual(result.catalog, []);
  assert.deepEqual(result.companies, []);
  assert.equal(result.legacy, false);
});

test('empresa inativa e empresa inexistente não liberam nada', async () => {
  const result = await access(createFakeDb(seed()), ['off', 'nao-existe']);
  assert.deepEqual(result.catalog, []);
  assert.deepEqual(result.companies, []);
});

test('aulas e módulos inativos ficam fora; aulas seguem a ordem', async () => {
  const result = await access(createFakeDb(seed()), ['alfa']);
  assert.deepEqual(result.catalog[0].lessons.map(l => l.id), ['a0', 'a1']);
  assert.equal(result.lessonIds.has('a2'), false);
  assert.equal(result.lessonIds.has('b1'), false);
  assert.equal(result.moduleById.has('m2'), false);
  assert.equal(result.moduleById.get('m1').id, 'm1');
});

test('trilha interna liberada a empresa externa não aparece', async () => {
  const data = seed();
  data.tracks.t3.active = true;
  data.modules.m3 = { track_id: 't3', title: 'Interno', active: true, order: 0, lessons: [lesson('i1')] };
  data.companies.alfa.track_ids = ['t1', 't3'];
  const result = await access(createFakeDb(data), ['alfa']);
  assert.deepEqual(result.catalog.map(m => m.id), ['m1']);
});

test('sem meta/migration: modo legado para todos', async () => {
  const data = seed(); delete data.meta;
  const result = await access(createFakeDb(data), []);
  assert.equal(result.legacy, true);
  assert.equal(result.catalog.length, 1);
  assert.equal(result.catalog[0].id, 'old');
  assert.equal(result.lessonIds.has('l-old'), true);
  assert.equal(result.allModules.get('old').track, 'SAP Business One');
});

test('allModules inclui módulos de trilhas e módulos desativados', async () => {
  const result = await access(createFakeDb(seed()), []);
  assert.equal(result.allModules.get('m2').title, 'Desativado');
  assert.equal(result.allModules.get('m1').track, 'Trilha 1');
});

test('cache de conteúdo: relê só depois do ttl ou de invalidate()', async () => {
  const db = createFakeDb(seed());
  let t = 1000;
  const store = createCatalogStore(db, { ttlMs: 60000, now: () => t });
  await store.load();
  const afterFirst = db.reads;
  await store.load();
  assert.equal(db.reads, afterFirst);
  t += 61000;
  await store.load();
  assert.ok(db.reads > afterFirst);
  const afterTtl = db.reads;
  store.invalidate();
  await store.load();
  assert.ok(db.reads > afterTtl);
});

test('empresas são lidas ao vivo mesmo com conteúdo em cache', async () => {
  const db = createFakeDb(seed());
  const store = createCatalogStore(db);
  const user = { id: 'u', companyIds: ['alfa'] };
  assert.equal((await loadAccess(db, store, user, legacy)).catalog.length, 1);
  await db.collection('companies').doc('alfa').update({ track_ids: [] });
  assert.equal((await loadAccess(db, store, user, legacy)).catalog.length, 0);
});

test('fullCatalog traz tudo (módulos e aulas inativos) para o painel do administrador', async () => {
  const result = await access(createFakeDb(seed()), []);
  assert.deepEqual(result.fullCatalog.map(m => m.id), ['m1', 'm2']);
  assert.deepEqual(result.fullCatalog[0].lessons.map(l => l.id), ['a2', 'a0', 'a1']);
  assert.equal(result.fullCatalog[0].track, 'Trilha 1');
});

test('fullCatalog no modo legado é o catálogo antigo', async () => {
  const data = seed(); delete data.meta;
  const result = await access(createFakeDb(data), []);
  assert.deepEqual(result.fullCatalog.map(m => m.id), ['old']);
});

test('empresa pode esconder módulo e aula dentro de uma trilha liberada', async () => {
  const data = seed();
  data.modules.m3 = { track_id: 't1', title: 'Módulo 3', active: true, order: 2, lessons: [lesson('c1'), lesson('c2')] };
  data.companies.alfa.hidden_modules = ['m3'];
  data.companies.alfa.hidden_lessons = ['a0'];
  const result = await access(createFakeDb(data), ['alfa']);
  assert.deepEqual(result.catalog.map(m => m.id), ['m1']);
  assert.deepEqual(result.catalog[0].lessons.map(l => l.id), ['a1']);
  assert.equal(result.lessonIds.has('a0'), false);
  assert.equal(result.moduleById.has('m3'), false);
});
