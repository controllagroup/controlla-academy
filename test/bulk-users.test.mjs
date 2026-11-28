import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';
import { parseUserList } from '../server/validate.mjs';

test('parseUserList: cabeçalho, separadores (; , tab), ordem invertida, aspas, BOM e linhas em branco', () => {
  const text = '﻿Nome;E-mail\r\n"Ana Souza";ana@x.com\n\nbia@x.com,Bia Lima\nCaio Dias\tcaio@x.com\n';
  const { rows, errors } = parseUserList(text);
  assert.deepEqual(rows.map(row => [row.name, row.email, row.line]), [['Ana Souza', 'ana@x.com', 2], ['Bia Lima', 'bia@x.com', 4], ['Caio Dias', 'caio@x.com', 5]]);
  assert.deepEqual(errors, []);
});

test('parseUserList: e-mail em maiúsculas é normalizado; linha sem e-mail ou sem nome e duplicados viram erro com o número da linha', () => {
  const { rows, errors } = parseUserList('Ana;ANA@X.com\nsó um nome\nsem@nome.com\nOutra;ana@x.com\nBruno;ruim@\n');
  assert.deepEqual(rows.map(row => row.email), ['ana@x.com']);
  assert.deepEqual(errors.map(error => error.line), [2, 3, 4, 5]);
  assert.match(errors[2].error, /repetido/i);
});

async function make({ manager = true, accounts = {}, authUsers = [] } = {}) {
  const db = createFakeDb({
    accounts: { adm: { role: 'admin', name: 'Admin', company_ids: [] }, ...accounts },
    companies: { a: { name: 'Alfa', type: 'externa', active: true, track_ids: [] }, b: { name: 'Beta', type: 'externa', active: true, track_ids: [] } }
  });
  const auth = createFakeAuth(authUsers);
  const invites = [];
  const ctx = { db, auth, store: createCatalogStore(db), user: { id: 'adm', manager }, legacyCatalog: [], validOrigin: () => true, rateLimit: async () => true, sendInvite: async email => { invites.push(email); } };
  const call = async body => {
    const r = await handleAdmin(new Request('https://x.test/api/admin/usuarios/lote', { method: 'POST', headers: { origin: 'https://x.test', 'content-type': 'application/json' }, body: JSON.stringify(body) }), new URL('https://x.test/api/admin/usuarios/lote'), ctx);
    return { status: r.status, body: await r.json() };
  };
  return { db, auth, invites, call };
}

test('lote: simulação mostra o que aconteceria sem criar nada nem enviar convite', async () => {
  const { auth, invites, call } = await make({ authUsers: [{ uid: 'old', email: 'velho@x.com' }] });
  const result = await call({ company_ids: ['a'], text: 'Ana;ana@x.com\nVelho;velho@x.com\nRuim;ruim@', dry_run: true });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.results.map(row => row.status), ['novo', 'existente', 'erro']);
  assert.deepEqual(result.body.summary, { created: 1, updated: 1, errors: 1 });
  assert.equal(auth.users.size, 1);
  assert.deepEqual(invites, []);
});

test('lote: cria como usuário comum nas empresas escolhidas e convida só os novos', async () => {
  const { db, invites, call } = await make();
  const result = await call({ company_ids: ['a', 'b'], text: 'nome;email;perfil\nAna;ana@x.com;admin\nBia;bia@x.com' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.results.map(row => row.status), ['criado', 'criado']);
  const accounts = Object.entries(db.dump()).filter(([key]) => key.startsWith('accounts/uid-')).map(([, value]) => value);
  assert.equal(accounts.length, 2);
  for (const account of accounts) { assert.equal(account.role, 'usuario'); assert.deepEqual(account.company_ids, ['a', 'b']); }
  assert.deepEqual(invites.sort(), ['ana@x.com', 'bia@x.com']);
});

test('lote: e-mail que já existe só ganha a empresa (papel e situação continuam) e não recebe convite', async () => {
  const { db, invites, call } = await make({
    authUsers: [{ uid: 'boss', email: 'chefe@x.com' }],
    accounts: { boss: { email: 'chefe@x.com', name: 'Chefe', role: 'admin', active: true, company_ids: ['b'] } }
  });
  const result = await call({ company_ids: ['a'], text: 'Chefe Novo Nome;chefe@x.com' });
  assert.equal(result.body.results[0].status, 'atualizado');
  const saved = db.dump()['accounts/boss'];
  assert.deepEqual([saved.role, saved.name, saved.company_ids.sort()], ['admin', 'Chefe', ['a', 'b']]);
  assert.deepEqual(invites, []);
});

test('lote: linhas ruins aparecem com erro e as boas seguem; empresa inexistente, vazio e excesso são 400', async () => {
  const { call } = await make();
  const mixed = await call({ company_ids: ['a'], text: 'Ana;ana@x.com\nsem email' });
  assert.deepEqual(mixed.body.results.map(row => row.status), ['criado', 'erro']);
  assert.equal(mixed.body.results[1].line, 2);
  assert.equal((await call({ company_ids: ['zzz'], text: 'Ana;ana@x.com' })).status, 400);
  assert.equal((await call({ company_ids: [], text: 'Ana;ana@x.com' })).status, 400);
  assert.equal((await call({ company_ids: ['a'], text: '' })).status, 400);
  const many = Array.from({ length: 101 }, (_, index) => `Pessoa ${index};p${index}@x.com`).join('\n');
  assert.equal((await call({ company_ids: ['a'], text: many })).status, 400);
});

test('lote: só administrador', async () => {
  assert.equal((await (await make({ manager: false })).call({ company_ids: ['a'], text: 'Ana;ana@x.com' })).status, 403);
});
