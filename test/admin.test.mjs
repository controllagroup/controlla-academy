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

// ---- Tarefa 7: trilhas, módulos e aulas ----
const lessonInput = (over = {}) => ({ title: 'Aula nova', description: '', url: 'https://youtu.be/UrP9RoujCHY', type: 'video', ...over });
const withModule = () => make({ modules: { mod1: { track_id: 'tmix', title: 'Módulo', active: true, order: 0, lessons: [] } } });

test('cria trilha mista com id gerado', async () => {
  const r = await make().call('POST', '/api/admin/trilhas', { title: 'Nova Trilha', description: 'd', classification: 'mista' });
  assert.equal(r.status, 200);
  assert.match(r.body.id, /^nova-trilha-[a-z0-9]{4}$/);
  assert.equal(r.body.classification, 'mista');
});

test('reclassificar para interna trilha liberada a empresa externa é 400', async () => {
  const { call } = make({ companies: { ext: { name: 'Externa', type: 'externa', active: true, track_ids: ['tmix'] } } });
  const r = await call('POST', '/api/admin/trilhas', { id: 'tmix', title: 'Mista', classification: 'interna' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /empresas externas/);
});

test('trilha inexistente ao editar é 404', async () => {
  assert.equal((await make().call('POST', '/api/admin/trilhas', { id: 'zzz', title: 'T', classification: 'mista' })).status, 404);
});

test('módulo em trilha inexistente é 404; em trilha válida nasce sem aulas', async () => {
  const { call, db } = make();
  assert.equal((await call('POST', '/api/admin/modulos', { track_id: 'zzz', title: 'M' })).status, 404);
  const r = await call('POST', '/api/admin/modulos', { track_id: 'tmix', title: 'Módulo X' });
  assert.equal(r.status, 200);
  assert.deepEqual(db.dump()[`modules/${r.body.id}`].lessons, []);
});

test('adiciona aula válida com id gerado e ela aparece no overview', async () => {
  const { call } = withModule();
  const r = await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput() });
  assert.equal(r.status, 200);
  assert.match(r.body.id, /^aula-nova-[a-z0-9]{4}$/);
  const overview = await call('GET', '/api/admin/overview');
  assert.deepEqual(overview.body.modules.find(m => m.id === 'mod1').lessons.map(l => l.id), [r.body.id]);
});

test('atualizar aula mantém o id; id inexistente é 404', async () => {
  const { call, db } = withModule();
  const created = (await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput() })).body;
  const updated = await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput({ id: created.id, title: 'Outro título' }) });
  assert.equal(updated.status, 200);
  const lessons = db.dump()['modules/mod1'].lessons;
  assert.equal(lessons.length, 1);
  assert.deepEqual([lessons[0].id, lessons[0].title], [created.id, 'Outro título']);
  assert.equal((await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput({ id: 'nao-existe' }) })).status, 404);
});

test('aula com http ou host fora da lista é 400', async () => {
  const { call } = withModule();
  assert.equal((await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput({ url: 'http://youtu.be/UrP9RoujCHY' }) })).status, 400);
  assert.equal((await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput({ url: 'https://evil.com/UrP9RoujCHY' }) })).status, 400);
});

test('desativar aula a mantém no módulo', async () => {
  const { call, db } = withModule();
  const { body } = await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput() });
  await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput({ id: body.id, active: false }) });
  const lessons = db.dump()['modules/mod1'].lessons;
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0].active, false);
});

test('duas adições seguidas geram ids distintos', async () => {
  const { call } = withModule();
  const a = (await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput() })).body.id;
  const b = (await call('POST', '/api/admin/aulas', { module_id: 'mod1', lesson: lessonInput() })).body.id;
  assert.notEqual(a, b);
});

test('aula em módulo inexistente é 404', async () => {
  assert.equal((await make().call('POST', '/api/admin/aulas', { module_id: 'zzz', lesson: lessonInput() })).status, 404);
});

test('POST usuarios com merge:true soma empresas sem trocar o papel', async () => {
  const { call, db } = make();
  const first = await call('POST', '/api/admin/usuarios', { email: 'm@x.com', name: 'M', role: 'admin', company_ids: ['ext'] });
  const again = await call('POST', '/api/admin/usuarios', { email: 'm@x.com', name: 'M', role: 'usuario', company_ids: ['int'], merge: true });
  assert.equal(again.status, 200);
  const account = db.dump()[`accounts/${first.body.uid}`];
  assert.deepEqual(account.company_ids, ['ext', 'int']);
  assert.equal(account.role, 'admin');
});

test('erro do Firebase ao cadastrar usuário não vaza a mensagem interna', async () => {
  const { call, auth } = make();
  auth.createUser = async () => { throw Object.assign(new Error('The email address is already in use by another account. (project 12345)'), { code: 'auth/email-already-exists' }); };
  const r = await call('POST', '/api/admin/usuarios', { email: 'novo@x.com', name: 'Novo', role: 'usuario', company_ids: ['ext'] });
  assert.equal(r.status, 502);
  assert.equal(JSON.stringify(r.body).includes('project 12345'), false);
  assert.match(r.body.error, /Firebase/);
});

test('POST de administração exige Content-Type application/json (415)', async () => {
  const { call } = make();
  const r = await call('POST', '/api/admin/empresas', { name: 'X', type: 'externa' }, { 'content-type': 'text/plain' });
  assert.equal(r.status, 415);
  const form = await call('POST', '/api/admin/empresas', { name: 'X', type: 'externa' }, { 'content-type': 'application/x-www-form-urlencoded' });
  assert.equal(form.status, 415);
});

// ---- liberação por módulo e aula ----
const withContent = () => make({
  modules: { mod1: { track_id: 'tmix', title: 'M1', active: true, order: 0, lessons: [{ id: 'a1', title: 'A1', active: true }, { id: 'a2', title: 'A2', active: true }] } }
});

test('liberação grava módulos e aulas escondidos', async () => {
  const { call, db } = withContent();
  const r = await call('POST', '/api/admin/liberacoes', { company_id: 'ext', track_ids: ['tmix'], hidden_modules: [], hidden_lessons: ['a2'] });
  assert.equal(r.status, 200);
  assert.deepEqual(db.dump()['companies/ext'].hidden_lessons, ['a2']);
  assert.deepEqual(db.dump()['companies/ext'].hidden_modules, []);
});

test('liberação recusa módulo ou aula que não existe nas trilhas liberadas', async () => {
  const { call } = withContent();
  assert.equal((await call('POST', '/api/admin/liberacoes', { company_id: 'ext', track_ids: ['tmix'], hidden_modules: ['zzz'] })).status, 400);
  assert.equal((await call('POST', '/api/admin/liberacoes', { company_id: 'ext', track_ids: ['tmix'], hidden_lessons: ['zzz'] })).status, 400);
  assert.equal((await call('POST', '/api/admin/liberacoes', { company_id: 'ext', track_ids: [], hidden_modules: ['mod1'] })).status, 400);
});
