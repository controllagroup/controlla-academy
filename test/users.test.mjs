import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { upsertUser } from '../server/users.mjs';

function setup() {
  const db = createFakeDb({ accounts: { u1: { email: 'a@x.com', name: 'Admin', role: 'admin', active: true } } });
  const auth = createFakeAuth([{ uid: 'u1', email: 'a@x.com' }]);
  return { db, auth, deps: { db, auth } };
}
const input = (over = {}) => ({ email: 'novo@x.com', name: 'Novo', role: 'usuario', company_ids: ['alfa'], active: true, ...over });

test('cria usuário novo no Auth e em accounts', async () => {
  const { db, auth, deps } = setup();
  const r = await upsertUser(deps, input(), 'u1');
  assert.equal(r.created, true);
  assert.equal(auth.users.get(r.uid).displayName, 'Novo');
  const account = db.dump()[`accounts/${r.uid}`];
  assert.deepEqual(account.company_ids, ['alfa']);
  assert.equal(account.role, 'usuario');
  assert.equal(account.updated_by, 'u1');
});

test('mesmo e-mail duas vezes atualiza sem duplicar', async () => {
  const { db, auth, deps } = setup();
  const first = await upsertUser(deps, input(), 'u1');
  const second = await upsertUser(deps, input({ company_ids: ['alfa', 'beta'] }), 'u1');
  assert.equal(second.created, false);
  assert.equal(second.uid, first.uid);
  assert.equal(auth.users.size, 2);
  assert.deepEqual(db.dump()[`accounts/${first.uid}`].company_ids, ['alfa', 'beta']);
});

test('desativar desabilita no Auth e revoga sessões', async () => {
  const { auth, deps } = setup();
  const { uid } = await upsertUser(deps, input(), 'u1');
  await upsertUser(deps, input({ active: false }), 'u1');
  assert.equal(auth.users.get(uid).disabled, true);
  assert.deepEqual(auth.revoked, [uid]);
});

test('não rebaixa nem desativa o único administrador', async () => {
  const { deps } = setup();
  await assert.rejects(() => upsertUser(deps, { email: 'a@x.com', name: 'Admin', role: 'usuario', company_ids: [] }, 'outro'),
    /último administrador/);
  await assert.rejects(() => upsertUser(deps, { email: 'a@x.com', name: 'Admin', role: 'admin', active: false, company_ids: [] }, 'outro'),
    /último administrador/);
});

test('administrador não pode remover o próprio acesso, mesmo com outro admin', async () => {
  const { db, deps } = setup();
  await db.collection('accounts').doc('u2').set({ email: 'b@x.com', role: 'admin', active: true });
  await assert.rejects(() => upsertUser(deps, { email: 'a@x.com', name: 'Admin', role: 'usuario', company_ids: [] }, 'u1'),
    /próprio acesso/);
});

test('com dois administradores, rebaixar outro é permitido', async () => {
  const { db, auth, deps } = setup();
  await db.collection('accounts').doc('u2').set({ email: 'b@x.com', role: 'admin', active: true });
  auth.users.set('u2', { uid: 'u2', email: 'b@x.com' });
  await upsertUser(deps, { email: 'b@x.com', name: 'B', role: 'usuario', company_ids: [] }, 'u1');
  assert.equal(db.dump()['accounts/u2'].role, 'usuario');
});

test('e-mail inválido lança erro de validação', async () => {
  const { deps } = setup();
  await assert.rejects(() => upsertUser(deps, input({ email: 'x' }), 'u1'), /e-mail válido/);
});

test('merge: e-mail existente soma empresas e preserva papel, nome e situação', async () => {
  const { db, auth, deps } = setup();
  const first = await upsertUser(deps, input({ role: 'admin', company_ids: ['alfa'], name: 'Original' }), 'u1');
  const again = await upsertUser(deps, input({ role: 'usuario', company_ids: ['beta'], name: 'Outro', active: true }), 'u1', { merge: true });
  assert.equal(again.uid, first.uid);
  assert.equal(again.created, false);
  const account = db.dump()[`accounts/${first.uid}`];
  assert.deepEqual(account.company_ids, ['alfa', 'beta']);
  assert.equal(account.role, 'admin');
  assert.equal(account.name, 'Original');
  assert.equal(auth.users.get(first.uid).disabled, false);
});

test('merge não reativa quem foi desativado', async () => {
  const { db, auth, deps } = setup();
  const { uid } = await upsertUser(deps, input(), 'u1');
  await upsertUser(deps, input({ active: false }), 'u1');
  await upsertUser(deps, input({ company_ids: ['beta'] }), 'u1', { merge: true });
  assert.equal(db.dump()[`accounts/${uid}`].active, false);
  assert.equal(auth.users.get(uid).disabled, true);
});

test('merge com e-mail novo cria normalmente', async () => {
  const { db, deps } = setup();
  const r = await upsertUser(deps, input({ email: 'zz@x.com' }), 'u1', { merge: true });
  assert.equal(r.created, true);
  assert.deepEqual(db.dump()[`accounts/${r.uid}`].company_ids, ['alfa']);
});

test('rebaixar admin: a verificação do último administrador roda dentro de uma transação', async () => {
  const { db, auth, deps } = setup();
  await db.collection('accounts').doc('u2').set({ email: 'b@x.com', role: 'admin', active: true });
  auth.users.set('u2', { uid: 'u2', email: 'b@x.com' });
  let transactions = 0;
  const original = db.runTransaction.bind(db);
  db.runTransaction = async fn => { transactions++; return original(fn); };
  await upsertUser(deps, { email: 'b@x.com', name: 'B', role: 'usuario', company_ids: [] }, 'u1');
  assert.ok(transactions >= 1, 'sem transação');
  assert.equal(db.dump()['accounts/u2'].role, 'usuario');
});
