import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { importLegacy } from '../server/migrate.mjs';

const legacy = [
  { id: 'm-a', title: 'Módulo A', track: 'SAP Business One', lessons: [
    { id: 'l1', title: 'Aula 1', description: 'd', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video' },
    { id: 'l2', title: 'Material', description: '', url: 'https://drive.google.com/x', video: '', type: 'material' }] },
  { id: 'm-b', title: 'Módulo B', track: 'SAP Business One', lessons: [] }
];
const seed = () => ({ accounts: { u1: { email: 'a@x.com', role: 'gestor' }, u2: { email: 'b@x.com', role: 'colaborador' }, u3: { email: 'c@x.com', role: 'usuario', company_ids: ['x'] } } });
const run = (db, over = {}) => importLegacy({ db, legacyCatalog: legacy, now: '2026-11-28T00:00:00.000Z', dryRun: false, ...over });

test('cria empresa, trilha e módulos preservando ids e aulas', async () => {
  const db = createFakeDb(seed());
  const r = await run(db);
  assert.deepEqual(r, { company: 'created', track: 'created', tracks: 1, modules: 2, moved: 0, accounts: 2, certificates: 0 });
  const dump = db.dump();
  assert.deepEqual(dump['companies/controlla'].track_ids, ['sap-business-one']);
  assert.equal(dump['companies/controlla'].type, 'interna');
  assert.equal(dump['tracks/sap-business-one'].classification, 'interna');
  assert.equal(dump['modules/m-a'].track_id, 'sap-business-one');
  assert.deepEqual(dump['modules/m-a'].lessons.map(l => [l.id, l.active, l.order]), [['l1', true, 0], ['l2', true, 1]]);
  assert.equal(dump['modules/m-b'].order, 1);
  assert.ok(dump['meta/migration'].done_at);
});

test('vincula contas sem empresa à Controlla e não toca no papel nem em quem já tem empresa', async () => {
  const db = createFakeDb(seed());
  await run(db);
  const dump = db.dump();
  assert.deepEqual(dump['accounts/u1'].company_ids, ['controlla']);
  assert.equal(dump['accounts/u1'].role, 'gestor');
  assert.equal(dump['accounts/u2'].role, 'colaborador');
  assert.deepEqual(dump['accounts/u3'].company_ids, ['x']);
});

test('segunda execução não duplica nem sobrescreve edições', async () => {
  const db = createFakeDb(seed());
  await run(db);
  await db.collection('modules').doc('m-a').update({ title: 'Editado' });
  const r = await run(db);
  assert.deepEqual(r, { company: 'exists', track: 'exists', tracks: 0, modules: 0, moved: 0, accounts: 0, certificates: 0 });
  assert.equal(db.dump()['modules/m-a'].title, 'Editado');
});

test('dryRun conta mas não grava nada', async () => {
  const db = createFakeDb(seed());
  const before = db.dump();
  const r = await run(db, { dryRun: true });
  assert.deepEqual(r, { company: 'created', track: 'created', tracks: 1, modules: 2, moved: 0, accounts: 2, certificates: 0 });
  assert.deepEqual(db.dump(), before);
});

test('primeira importação também vincula contas com company_ids vazio (criadas antes da importação)', async () => {
  const db = createFakeDb({ accounts: { u1: { email: 'a@x.com', role: 'usuario', company_ids: [] } } });
  const r = await run(db);
  assert.equal(r.accounts, 1);
  assert.deepEqual(db.dump()['accounts/u1'].company_ids, ['controlla']);
});

test('depois da migração, company_ids vazio é escolha do administrador e não é refeito', async () => {
  const db = createFakeDb({ accounts: { u1: { email: 'a@x.com', role: 'usuario' } } });
  await run(db);
  await db.collection('accounts').doc('u1').update({ company_ids: [] });
  const r = await run(db);
  assert.equal(r.accounts, 0);
  assert.deepEqual(db.dump()['accounts/u1'].company_ids, []);
});
