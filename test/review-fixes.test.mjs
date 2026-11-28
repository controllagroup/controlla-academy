import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb, seed, user, call, readyForQuiz } from './helpers/worker-harness.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';
import { importLegacy } from '../server/migrate.mjs';
import { handleVerify } from '../server/verify.mjs';

const five = n => Array.from({ length: n }, (_, i) => ({ id: 'q' + i, question: 'Pergunta própria ' + i + '?', options: ['certa', 'errada'], answer: 0 }));

// ---- #3 certificação não pode ficar mais fácil ----
test('perguntas próprias só substituem o banco antigo a partir de 5; abaixo disso vale o banco antigo', async () => {
  const data = seed();
  data.modules['b1-2'].questions = five(4);
  const db = createFakeDb(data);
  await readyForQuiz(db);
  const four = await (await call(db, user, 'GET', '/api/avaliacoes/b1-2')).json();
  assert.equal(four.questions.length, 5);
  assert.equal(four.questions.some(q => q.question.startsWith('Pergunta própria')), false);
  const data5 = seed();
  data5.modules['b1-2'].questions = five(5);
  const db5 = createFakeDb(data5);
  await readyForQuiz(db5);
  const own = await (await call(db5, user, 'GET', '/api/avaliacoes/b1-2')).json();
  assert.equal(own.questions[0].question.startsWith('Pergunta própria'), true);
});

test('sem vídeo visível não há avaliação (lista vazia não pode contar como "tudo concluído")', async () => {
  const data = seed();
  data.companies.alfa.hidden_lessons = ['s0-r3', 's0-r4', 's0-r7'];
  const db = createFakeDb(data);
  const home = await (await call(db, user, 'GET', '/api/home')).json();
  assert.equal(home.catalog.find(m => m.id === 'b1-2').has_assessment, false);
  const info = await (await call(db, user, 'GET', '/api/avaliacoes/b1-2')).json();
  assert.equal(info.ready, false);
  assert.deepEqual(info.questions, []);
  const post = await call(db, user, 'POST', '/api/avaliacoes/b1-2', { answers: [0, 0, 0, 0, 0] });
  assert.equal(post.status, 403);
});

test('trilha que exige assistir com duração desconhecida não aceita conclusão, mesmo com relato de duração falsa', async () => {
  const data = seed();
  data.tracks.sap.require_watch = true;
  const db = createFakeDb(data);
  await db.collection('learners').doc('u1').collection('watch').doc('s0-r3').set({ unique_seconds: 1, duration: 1 });
  const r = await call(db, user, 'POST', '/api/progress', { id: 's0-r3', action: 'complete' });
  assert.equal(r.status, 409);
});

// ---- #4 nome congelado na emissão ----
test('certificado e cadastro público guardam o nome da emissão; mudar o perfil depois não altera', async () => {
  const data = seed();
  data.modules['b1-2'].questions = five(5);
  const db = createFakeDb(data);
  await readyForQuiz(db);
  await call(db, user, 'POST', '/api/avaliacoes/b1-2', { answers: [0, 0, 0, 0, 0] });
  const record = db.dump()['learners/u1/assessments/b1-2'];
  assert.equal(db.dump()['certificates/' + record.certificate_id].name, 'Maria Souza');
  const html = await (await call(db, { ...user, name: 'Outra Pessoa' }, 'GET', '/api/certificados/b1-2')).text();
  assert.ok(html.includes('Maria Souza'));
  assert.equal(html.includes('Outra Pessoa'), false);
});

const ID = '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const verify = async (db) => handleVerify(new Request('https://x.test/verificar/' + ID), new URL('https://x.test/verificar/' + ID), { db, rateLimit: async () => true });

test('página pública mostra o nome da emissão, não o nome atual do perfil', async () => {
  const db = createFakeDb({
    certificates: { [ID]: { user_id: 'u1', module_id: 'm1', name: 'Maria <i>Souza</i>', score: 5, total: 5, issued_at: '2026-11-28T15:00:00.000Z', module_title: 'M', track_title: 'T' } },
    accounts: { u1: { name: 'Nome Trocado Depois' } }
  });
  const html = await (await verify(db)).text();
  assert.ok(html.includes('Maria &lt;i&gt;Souza&lt;/i&gt;'));
  assert.equal(html.includes('Nome Trocado Depois'), false);
});

test('sem nome no cadastro (registro antigo), a página usa o nome da conta', async () => {
  const db = createFakeDb({ certificates: { [ID]: { user_id: 'u1', module_id: 'm1', score: 5, total: 5, issued_at: '2026-11-28T15:00:00.000Z', module_title: 'M' } }, accounts: { u1: { name: 'Nome da Conta' } } });
  assert.ok((await (await verify(db)).text()).includes('Nome da Conta'));
});

function adminCtx(db, manager = true) {
  return { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'adm', manager }, legacyCatalog: [], validOrigin: () => true };
}
const post = (ctx, path, body) => handleAdmin(new Request('https://x.test' + path, { method: 'POST', headers: { origin: 'https://x.test', 'content-type': 'application/json' }, body: JSON.stringify(body) }), new URL('https://x.test' + path), ctx);

test('administrador atualiza o nome nos certificados de uma pessoa (reemissão após correção de nome)', async () => {
  const db = createFakeDb({ accounts: { adm: { role: 'admin' }, u1: { name: 'Nome Correto' } }, certificates: { [ID]: { user_id: 'u1', module_id: 'm1', name: 'Nome Errado', score: 5, total: 5, issued_at: 'x' } } });
  await db.collection('learners').doc('u1').collection('assessments').doc('m1').set({ certificate_id: ID, certificate_name: 'Nome Errado', certified_score: 5 });
  const r = await post(adminCtx(db), '/api/admin/certificados/atualizar-nome', { user_id: 'u1' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).updated, 1);
  assert.equal(db.dump()['learners/u1/assessments/m1'].certificate_name, 'Nome Correto');
  assert.equal(db.dump()['certificates/' + ID].name, 'Nome Correto');
  assert.equal((await post(adminCtx(db), '/api/admin/certificados/atualizar-nome', { user_id: 'zzz' })).status, 404);
  assert.equal((await post(adminCtx(db, false), '/api/admin/certificados/atualizar-nome', { user_id: 'u1' })).status, 403);
});

// ---- #5 certificados antigos entram no cadastro público ----
const legacy = [{ id: 'm-a', title: 'Módulo A', track: 'SAP Business One', lessons: [] }];
const run = (db, over = {}) => importLegacy({ db, legacyCatalog: legacy, now: '2026-11-28T00:00:00.000Z', dryRun: false, ...over });

test('a importação preenche o cadastro público dos certificados já emitidos, sem tocar nos existentes', async () => {
  const db = createFakeDb({ accounts: { u1: { name: 'Maria' } }, certificates: { 'ja-existe': { user_id: 'u9', name: 'Original' } } });
  await db.collection('learners').doc('u1').collection('assessments').doc('m-a').set({ certificate_id: 'id-antigo', certificate_name: 'Maria Antiga', certified_score: 4, certified_total: 5, certified_at: '2026-10-01T10:00:00.000Z' });
  await db.collection('learners').doc('u9').collection('assessments').doc('m-a').set({ certificate_id: 'ja-existe', certificate_name: 'Outro', certified_score: 5 });
  await db.collection('learners').doc('u1').collection('assessments').doc('m-b').set({ best_score: 2 });
  const r = await run(db);
  assert.equal(r.certificates, 1);
  const entry = db.dump()['certificates/id-antigo'];
  assert.deepEqual([entry.user_id, entry.module_id, entry.name, entry.score, entry.total, entry.module_title, entry.track_title], ['u1', 'm-a', 'Maria Antiga', 4, 5, 'Módulo A', 'SAP Business One']);
  assert.equal(db.dump()['certificates/ja-existe'].name, 'Original');
});

test('simulação conta os certificados mas não grava', async () => {
  const db = createFakeDb({});
  await db.collection('learners').doc('u1').collection('assessments').doc('m-a').set({ certificate_id: 'id-antigo', certificate_name: 'M', certified_score: 5 });
  const r = await run(db, { dryRun: true });
  assert.equal(r.certificates, 1);
  assert.equal(db.dump()['certificates/id-antigo'], undefined);
});

// ---- #6 mover módulos não pode esconder conteúdo ----
test('ao mover módulos para a trilha nova, ela é liberada às empresas que tinham a trilha antiga e herda a classificação', async () => {
  const twoOrigins = [...legacy, { id: 'x-1', title: 'Crystal', track: 'Especializações', lessons: [] }];
  const db = createFakeDb({
    companies: {
      controlla: { name: 'Controlla', type: 'interna', active: true, track_ids: ['sap-business-one'], updated_by: 'u9' },
      cliente: { name: 'Cliente', type: 'externa', active: true, track_ids: ['sap-business-one'], updated_by: 'u9' },
      outra: { name: 'Outra', type: 'externa', active: true, track_ids: [] }
    },
    tracks: { 'sap-business-one': { title: 'SAP Business One', classification: 'mista', active: true, order: 0, updated_by: 'migracao' } },
    modules: { 'x-1': { track_id: 'sap-business-one', title: 'Crystal', active: true, order: 1, lessons: [], updated_by: 'migracao' } },
    meta: { migration: { done_at: 'antes' } }
  });
  const r = await importLegacy({ db, legacyCatalog: twoOrigins, now: '2026-11-28T00:00:00.000Z', dryRun: false });
  assert.equal(r.moved, 1);
  const dump = db.dump();
  assert.equal(dump['modules/x-1'].track_id, 'especializacoes');
  assert.equal(dump['tracks/especializacoes'].classification, 'mista');
  assert.ok(dump['companies/controlla'].track_ids.includes('especializacoes'));
  assert.ok(dump['companies/cliente'].track_ids.includes('especializacoes'));
  assert.deepEqual(dump['companies/outra'].track_ids, []);
});
