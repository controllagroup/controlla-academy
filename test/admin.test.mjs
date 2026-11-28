import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';

const BASE = 'https://x.test';
const legacy = [{ id: 'm-a', title: 'Módulo A', track: 'SAP Business One', lessons: [{ id: 'l1', title: 'A', description: '', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video' }] }];

function make(extra = {}, user = { id: 'u1', manager: true }) {
  const db = createFakeDb({
    accounts: { u1: { email: 'a@x.com', name: 'Admin', role: 'admin', active: true } },
    companies: {
      ext: { name: 'Externa', type: 'externa', active: true, track_ids: [] },
      int: { name: 'Interna', type: 'interna', active: true, track_ids: [] }
    },
    tracks: {
      tint: { title: 'Só interna', classification: 'interna', active: true, order: 0 },
      tmix: { title: 'Mista', classification: 'mista', active: true, order: 1 }
    },
    ...extra
  });
  const auth = createFakeAuth([{ uid: 'u1', email: 'a@x.com' }]);
  const store = createCatalogStore(db);
  const ctx = { db, auth, store, user, legacyCatalog: legacy, validOrigin: (r, u) => r.headers.get('origin') === u.origin };
  const call = async (method, path, body, headers = {}) => {
    const response = await handleAdmin(new Request(BASE + path, {
      method, headers: { origin: BASE, 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), new URL(BASE + path), ctx);
    return { status: response.status, body: await response.json() };
  };
  return { db, auth, store, call };
}

test('não administrador recebe 403 em todas as rotas', async () => {
  const { call } = make({}, { id: 'u2', manager: false });
  for (const [m, p] of [['GET', '/api/admin/overview'], ['POST', '/api/admin/empresas'], ['POST', '/api/admin/liberacoes'], ['POST', '/api/admin/usuarios'], ['POST', '/api/admin/migrar']]) {
    assert.equal((await call(m, p, m === 'POST' ? {} : undefined)).status, 403, p);
  }
});

test('POST com Origin diferente é recusado', async () => {
  const { call } = make();
  const r = await call('POST', '/api/admin/empresas', { name: 'X', type: 'externa' }, { origin: 'https://evil.test' });
  assert.equal(r.status, 403);
});

test('rota desconhecida devolve 404', async () => {
  assert.equal((await make().call('GET', '/api/admin/nada')).status, 404);
});

test('cria empresa com id gerado e persiste', async () => {
  const { call, db } = make();
  const r = await call('POST', '/api/admin/empresas', { name: 'Cliente Alfa', type: 'externa' });
  assert.equal(r.status, 200);
  assert.match(r.body.id, /^cliente-alfa-[a-z0-9]{4}$/);
  assert.deepEqual(db.dump()[`companies/${r.body.id}`].track_ids, []);
  assert.equal(db.dump()[`companies/${r.body.id}`].updated_by, 'u1');
});

test('tipo de empresa inválido é 400', async () => {
  assert.equal((await make().call('POST', '/api/admin/empresas', { name: 'X', type: 'outra' })).status, 400);
});

test('não vira empresa externa se tem trilha interna liberada', async () => {
  const { call } = make({ companies: { int: { name: 'Interna', type: 'interna', active: true, track_ids: ['tint'] } } });
  const r = await call('POST', '/api/admin/empresas', { id: 'int', name: 'Interna', type: 'externa' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /trilhas internas/);
});

test('liberar trilha interna a empresa externa é 400 com mensagem', async () => {
  const r = await make().call('POST', '/api/admin/liberacoes', { company_id: 'ext', track_ids: ['tint'] });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /"Só interna" é interna e não pode ser liberada a uma empresa externa/);
});

test('liberar trilha mista a empresa externa grava track_ids', async () => {
  const { call, db } = make();
  const r = await call('POST', '/api/admin/liberacoes', { company_id: 'ext', track_ids: ['tmix', 'tmix'] });
  assert.equal(r.status, 200);
  assert.deepEqual(db.dump()['companies/ext'].track_ids, ['tmix']);
});

test('liberação de empresa ou trilha inexistente é 404', async () => {
  const { call } = make();
  assert.equal((await call('POST', '/api/admin/liberacoes', { company_id: 'zzz', track_ids: [] })).status, 404);
  assert.equal((await call('POST', '/api/admin/liberacoes', { company_id: 'ext', track_ids: ['zzz'] })).status, 404);
});

test('overview mostra migrated false e depois true após migrar', async () => {
  const { call } = make();
  const before = await call('GET', '/api/admin/overview');
  assert.equal(before.body.migrated, false);
  assert.equal(before.body.companies.length, 2);
  await call('POST', '/api/admin/migrar', {});
  assert.equal((await call('GET', '/api/admin/overview')).body.migrated, true);
});

test('migrar com simular não grava', async () => {
  const { call, db } = make();
  const r = await call('POST', '/api/admin/migrar', { simular: true });
  assert.equal(r.status, 200);
  assert.equal(db.dump()['meta/migration'], undefined);
});

test('criar usuário com empresa inexistente é 400', async () => {
  const r = await make().call('POST', '/api/admin/usuarios', { email: 'n@x.com', name: 'N', role: 'usuario', company_ids: ['zzz'] });
  assert.equal(r.status, 400);
});

test('cria usuário vinculado a empresas existentes', async () => {
  const { call, db } = make();
  const r = await call('POST', '/api/admin/usuarios', { email: 'n@x.com', name: 'N', role: 'usuario', company_ids: ['ext', 'int'] });
  assert.equal(r.status, 200);
  assert.deepEqual(db.dump()[`accounts/${r.body.uid}`].company_ids, ['ext', 'int']);
});

test('administrador rebaixando a si mesmo é 400', async () => {
  const r = await make().call('POST', '/api/admin/usuarios', { email: 'a@x.com', name: 'Admin', role: 'usuario', company_ids: [] });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /próprio acesso/);
});

test('corpo acima de 16 KB é 400', async () => {
  const r = await make().call('POST', '/api/admin/empresas', { name: 'x'.repeat(20000), type: 'externa' });
  assert.equal(r.status, 400);
});
