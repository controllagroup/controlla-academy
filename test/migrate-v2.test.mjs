import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { importLegacy } from '../server/migrate.mjs';

const legacy = [
  { id: 'm-a', title: 'Módulo A', track: 'SAP Business One', lessons: [{ id: 'l1', title: 'Aula 1', description: '', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video' }] },
  { id: 'x-1', title: 'Crystal', track: 'Especializações', lessons: [] }
];
const run = (db, over = {}) => importLegacy({ db, legacyCatalog: legacy, now: '2026-11-28T00:00:00.000Z', dryRun: false, ...over });

test('cria uma trilha por origem do catálogo antigo e libera todas à Controlla', async () => {
  const db = createFakeDb();
  const r = await run(db);
  assert.equal(r.tracks, 2);
  const dump = db.dump();
  assert.equal(dump['tracks/sap-business-one'].title, 'SAP Business One');
  assert.equal(dump['tracks/especializacoes'].title, 'Especializações');
  assert.equal(dump['modules/m-a'].track_id, 'sap-business-one');
  assert.equal(dump['modules/x-1'].track_id, 'especializacoes');
  assert.deepEqual(dump['companies/controlla'].track_ids.sort(), ['especializacoes', 'sap-business-one']);
});

test('importação antiga (tudo em uma trilha) é corrigida; módulo editado pelo administrador não é movido', async () => {
  const db = createFakeDb({
    companies: { controlla: { name: 'Controlla', type: 'interna', active: true, track_ids: ['sap-business-one'], updated_by: 'migracao' } },
    tracks: { 'sap-business-one': { title: 'SAP Business One', classification: 'interna', active: true, order: 0 } },
    modules: {
      'm-a': { track_id: 'sap-business-one', title: 'Módulo A', active: true, order: 0, lessons: [], updated_by: 'migracao' },
      'x-1': { track_id: 'sap-business-one', title: 'Crystal editado', active: true, order: 1, lessons: [], updated_by: 'u9' }
    },
    meta: { migration: { done_at: 'antes' } }
  });
  await run(db);
  assert.equal(db.dump()['modules/x-1'].track_id, 'sap-business-one', 'editado pelo admin não pode ser movido');
  const db2 = createFakeDb({
    companies: { controlla: { name: 'Controlla', type: 'interna', active: true, track_ids: ['sap-business-one'], updated_by: 'migracao' } },
    tracks: { 'sap-business-one': { title: 'SAP Business One', classification: 'interna', active: true, order: 0 } },
    modules: { 'x-1': { track_id: 'sap-business-one', title: 'Crystal', active: true, order: 1, lessons: [], updated_by: 'migracao' } }
  });
  const r = await run(db2);
  assert.equal(r.moved, 1);
  assert.equal(db2.dump()['modules/x-1'].track_id, 'especializacoes');
  assert.ok(db2.dump()['companies/controlla'].track_ids.includes('especializacoes'));
});

test('escritas vão em lotes de até 400 quando o banco oferece batch', async () => {
  const accounts = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`u${i}`, { email: `u${i}@x.com`, role: 'usuario' }]));
  const db = createFakeDb({ accounts });
  const r = await run(db);
  assert.equal(r.accounts, 1000);
  assert.ok(db.commits >= 3, `commits: ${db.commits}`);
  assert.ok(db.maxBatch <= 400, `maior lote: ${db.maxBatch}`);
  assert.deepEqual(db.dump()['accounts/u999'].company_ids, ['controlla']);
  assert.ok(db.dump()['meta/migration']);
});
