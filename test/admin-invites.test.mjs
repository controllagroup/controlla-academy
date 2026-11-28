import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';

const BASE = 'https://x.test';

function make({ user = { id: 'adm', manager: true }, sendInvite, limited = false } = {}) {
  const db = createFakeDb({
    accounts: { adm: { email: 'adm@x.com', name: 'Admin', role: 'admin', active: true }, u1: { email: 'ana@x.com', name: 'Ana', role: 'usuario', active: true } },
    companies: { a: { name: 'Alfa', type: 'externa', active: true, track_ids: [] } }
  });
  const sent = [];
  const ctx = {
    db, auth: createFakeAuth([{ uid: 'adm', email: 'adm@x.com' }, { uid: 'u1', email: 'ana@x.com' }]), store: createCatalogStore(db), user, legacyCatalog: [],
    validOrigin: (r, u) => r.headers.get('origin') === u.origin,
    sendInvite: sendInvite ?? (async email => { sent.push(email); }), rateLimit: async () => !limited
  };
  const call = async (path, body) => {
    const response = await handleAdmin(new Request(BASE + path, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify(body) }), new URL(BASE + path), ctx);
    return { status: response.status, body: await response.json() };
  };
  return { call, sent, ctx };
}
const newUser = (over = {}) => ({ email: 'Novo@X.com', name: 'Novo', role: 'usuario', company_ids: ['a'], ...over });

test('cadastro de usuário novo envia o convite uma vez', async () => {
  const { call, sent } = make();
  const r = await call('/api/admin/usuarios', newUser());
  assert.equal(r.status, 200);
  assert.equal(r.body.created, true);
  assert.equal(r.body.invited, true);
  assert.deepEqual(sent, ['novo@x.com']);
});

test('cadastrar de novo um e-mail existente (merge) não reenvia convite', async () => {
  const { call, sent } = make();
  await call('/api/admin/usuarios', newUser({ merge: true }));
  await call('/api/admin/usuarios', newUser({ merge: true, company_ids: [] }));
  assert.equal(sent.length, 1);
});

test('falha no envio não impede o cadastro e é informada', async () => {
  const { call, ctx } = make({ sendInvite: async () => { throw new Error('FIREBASE_PASSWORD_RESET_REQUEST_FAILED'); } });
  const r = await call('/api/admin/usuarios', newUser());
  assert.equal(r.status, 200);
  assert.equal(r.body.created, true);
  assert.equal(r.body.invited, false);
  assert.ok((await ctx.db.collection('accounts').get()).docs.some(doc => doc.data().email === 'novo@x.com'));
});

test('reenviar convite: usuário cadastrado recebe; desconhecido é 404; limite é 429', async () => {
  const ok = make();
  const r = await ok.call('/api/admin/convites', { email: ' ANA@x.com ' });
  assert.equal(r.status, 200);
  assert.deepEqual(ok.sent, ['ana@x.com']);
  assert.equal((await ok.call('/api/admin/convites', { email: 'ninguem@x.com' })).status, 404);
  assert.equal((await make({ limited: true }).call('/api/admin/convites', { email: 'ana@x.com' })).status, 429);
});

test('reenviar convite: falha do Firebase é 502 sem vazar detalhe; não administrador é 403', async () => {
  const broken = make({ sendInvite: async () => { throw new Error('detalhe interno'); } });
  const r = await broken.call('/api/admin/convites', { email: 'ana@x.com' });
  assert.equal(r.status, 502);
  assert.equal(JSON.stringify(r.body).includes('detalhe interno'), false);
  assert.equal((await make({ user: { id: 'u1', manager: false } }).call('/api/admin/convites', { email: 'ana@x.com' })).status, 403);
});
