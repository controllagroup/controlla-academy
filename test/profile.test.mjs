import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { handleProfile } from '../server/profile.mjs';

const BASE = 'https://x.test';
function make({ limited = false } = {}) {
  const db = createFakeDb({ accounts: { u1: { email: 'a@x.com', name: 'Maria', role: 'usuario' } }, learners: { u1: { id: 'u1', name: 'Maria' } } });
  const auth = createFakeAuth([{ uid: 'u1', email: 'a@x.com', displayName: 'Maria' }]);
  const passwords = new Map([['a@x.com', 'antiga123']]);
  const ctx = {
    db, auth, user: { id: 'u1', email: 'a@x.com', name: 'Maria' },
    validOrigin: (r, u) => r.headers.get('origin') === u.origin,
    signIn: async (email, password) => (passwords.get(email) === password ? `token:${password}` : null),
    createSession: async idToken => `session(${idToken})`,
    sessionCookie: token => `__Host-academy-session=${token}; Path=/; Secure; HttpOnly`,
    rateLimit: async () => !limited
  };
  // atualizar a senha no Auth falso também muda o que signIn aceita
  const update = auth.updateUser.bind(auth);
  auth.updateUser = async (uid, props) => { if (props.password) passwords.set('a@x.com', props.password); return update(uid, props); };
  const call = async (path, body, headers = {}, method = 'POST') => {
    const response = await handleProfile(new Request(BASE + path, { method, headers: { origin: BASE, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), new URL(BASE + path), ctx);
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  return { db, auth, call, passwords };
}

test('perfil: atualiza o nome em accounts, learners e no Auth', async () => {
  const { call, db, auth } = make();
  const r = await call('/api/perfil', { name: '  Maria  de Souza ' });
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Maria de Souza');
  assert.equal(db.dump()['accounts/u1'].name, 'Maria de Souza');
  assert.equal(db.dump()['learners/u1'].name, 'Maria de Souza');
  assert.equal(auth.users.get('u1').displayName, 'Maria de Souza');
});

test('perfil: nome vazio ou longo demais é 400 e não grava', async () => {
  const { call, db } = make();
  assert.equal((await call('/api/perfil', { name: ' ' })).status, 400);
  assert.equal((await call('/api/perfil', { name: 'x'.repeat(300) })).status, 400);
  assert.equal(db.dump()['accounts/u1'].name, 'Maria');
});

test('Origin diferente e método GET são recusados', async () => {
  const { call } = make();
  assert.equal((await call('/api/perfil', { name: 'Ana Lima' }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call('/api/perfil', undefined, {}, 'GET')).status, 404);
});

test('senha: troca com sucesso, revoga sessões antigas e devolve novo cookie', async () => {
  const { call, auth, passwords } = make();
  const r = await call('/api/senha', { current_password: 'antiga123', new_password: 'nova-senha-99' });
  assert.equal(r.status, 200);
  assert.equal(passwords.get('a@x.com'), 'nova-senha-99');
  assert.deepEqual(auth.revoked, ['u1']);
  assert.match(r.headers.get('set-cookie'), /^__Host-academy-session=session\(token:nova-senha-99\)/);
});

test('senha: senha atual errada é 400 e nada muda', async () => {
  const { call, auth, passwords } = make();
  const r = await call('/api/senha', { current_password: 'errada!!', new_password: 'nova-senha-99' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Senha atual incorreta/);
  assert.equal(passwords.get('a@x.com'), 'antiga123');
  assert.deepEqual(auth.revoked, []);
});

test('senha: nova curta ou igual à atual é 400 sem consultar o Firebase', async () => {
  const { call } = make();
  assert.equal((await call('/api/senha', { current_password: 'antiga123', new_password: 'curta' })).status, 400);
  assert.equal((await call('/api/senha', { current_password: 'antiga123', new_password: 'antiga123' })).status, 400);
});

test('senha: limite de tentativas devolve 429', async () => {
  const { call, passwords } = make({ limited: true });
  const r = await call('/api/senha', { current_password: 'antiga123', new_password: 'nova-senha-99' });
  assert.equal(r.status, 429);
  assert.equal(passwords.get('a@x.com'), 'antiga123');
});

test('perfil e senha exigem Content-Type application/json (415)', async () => {
  const { call } = make();
  assert.equal((await call('/api/perfil', { name: 'Ana Lima' }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('/api/senha', { current_password: 'antiga123', new_password: 'nova-senha-99' }, { 'content-type': 'text/plain' })).status, 415);
});
