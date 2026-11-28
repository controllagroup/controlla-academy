import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';
import { validateModule } from '../server/validate.mjs';

const BASE = 'https://x.test';
function make() {
  const db = createFakeDb({
    meta: { migration: { done_at: 'x' } },
    accounts: { adm: { email: 'a@x.com', role: 'admin', active: true } },
    tracks: { t1: { title: 'Trilha 1', classification: 'mista', active: true, order: 0 }, t2: { title: 'Trilha 2', classification: 'mista', active: true, order: 1 } },
    companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t1', 't2'] } }
  });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'adm', manager: true }, legacyCatalog: [], validOrigin: () => true };
  const call = async (body) => {
    const response = await handleAdmin(new Request(BASE + '/api/admin/modulos', { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify(body) }), new URL(BASE + '/api/admin/modulos'), ctx);
    return { status: response.status, body: await response.json() };
  };
  return { db, ctx, call };
}

test('validateModule aceita treinamento sem trilha (track_id vazio) e continua recusando id inválido ou ausente', () => {
  assert.equal(validateModule({ track_id: '', title: 'Treinamento' }).ok, true);
  assert.equal(validateModule({ track_id: '', title: 'Treinamento' }).value.track_id, '');
  assert.equal(validateModule({ track_id: 'Inválido!', title: 'T' }).ok, false);
  assert.equal(validateModule({ title: 'T' }).ok, false);
});

test('cadastrar treinamento sem trilha e vincular depois (e trocar de trilha)', async () => {
  const { call, db } = make();
  const created = await call({ track_id: '', title: 'Treinamento solto', order: 0, active: true });
  assert.equal(created.status, 200);
  assert.equal(db.dump()[`modules/${created.body.id}`].track_id, '');
  const linked = await call({ id: created.body.id, track_id: 't1', title: 'Treinamento solto', order: 0, active: true });
  assert.equal(linked.status, 200);
  assert.equal(db.dump()[`modules/${created.body.id}`].track_id, 't1');
  const moved = await call({ id: created.body.id, track_id: 't2', title: 'Treinamento solto', order: 0, active: true });
  assert.equal(moved.status, 200);
  assert.equal(db.dump()[`modules/${created.body.id}`].track_id, 't2');
});

test('vincular a uma trilha que não existe é 404', async () => {
  const { call } = make();
  assert.equal((await call({ track_id: 'nao-existe', title: 'X' })).status, 404);
});

test('treinamento sem trilha não aparece para ninguém; depois de vinculado aparece nas empresas que têm a trilha', async () => {
  const { call, db, ctx } = make();
  const created = (await call({ track_id: '', title: 'Em preparação' })).body;
  const user = { id: 'u1', companyIds: ['alfa'] };
  const before = await loadAccess(db, createCatalogStore(db), user, []);
  assert.equal(before.catalog.some(m => m.id === created.id), false);
  await call({ id: created.id, track_id: 't2', title: 'Em preparação' });
  ctx.store.invalidate();
  const after = await loadAccess(db, createCatalogStore(db), user, []);
  assert.equal(after.catalog.find(m => m.id === created.id).track, 'Trilha 2');
});
