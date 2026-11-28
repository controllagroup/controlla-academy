import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';
import { validateDeadlines } from '../server/validate.mjs';
import { visibleContent } from '../server/access.mjs';
import { buildOverdue, OVERDUE_COLUMNS, overdueRows } from '../server/report.mjs';
import { dueInfo } from '../src/feedback.js';

test('validateDeadlines: só datas reais AAAA-MM-DD de trilhas liberadas; vazio remove', () => {
  const ok = validateDeadlines({ sap: '2026-12-15', outra: '2026-12-20', vazia: '' }, ['sap', 'vazia']);
  assert.deepEqual(ok.value, { sap: '2026-12-15' });
  for (const bad of ['15/12/2026', '2026-13-01', '2026-02-30', 'amanhã', 20261215]) assert.equal(validateDeadlines({ sap: bad }, ['sap']).ok, false, String(bad));
  assert.equal(validateDeadlines(undefined, ['sap']).value, undefined);
  assert.equal(validateDeadlines([], ['sap']).ok, false);
});

test('visibleContent: o prazo do módulo é o mais próximo entre as empresas que liberam a trilha', () => {
  const tracks = [{ id: 't', active: true, classification: 'mista' }];
  const modules = [{ id: 'm', track_id: 't', lessons: [] }];
  const companies = [
    { id: 'a', name: 'A', active: true, track_ids: ['t'], deadlines: { t: '2026-12-31' } },
    { id: 'b', name: 'B', active: true, track_ids: ['t'], deadlines: { t: '2026-12-10' } },
    { id: 'c', name: 'C', active: true, track_ids: ['t'] }
  ];
  assert.equal(visibleContent(companies, tracks, modules).get('m').due, '2026-12-10');
  assert.equal(visibleContent([companies[2]], tracks, modules).get('m').due, null);
});

test('catálogo do aluno traz due_date do módulo', async () => {
  const db = createFakeDb({
    meta: { migration: { done_at: 'x' } },
    tracks: { t: { title: 'T', classification: 'mista', active: true } },
    modules: { m: { track_id: 't', title: 'M', active: true, lessons: [{ id: 'l', title: 'L', type: 'video', active: true }] } },
    companies: { a: { name: 'A', type: 'externa', active: true, track_ids: ['t'], deadlines: { t: '2026-12-15' } } }
  });
  const access = await loadAccess(db, createCatalogStore(db), { id: 'u', companyIds: ['a'] }, []);
  assert.equal(access.catalog[0].due_date, '2026-12-15');
});

async function admin() {
  const db = createFakeDb({
    accounts: { adm: { role: 'admin', name: 'Admin', company_ids: [] } },
    companies: { a: { name: 'Alfa', type: 'externa', active: true, track_ids: [] } },
    tracks: { t: { title: 'T', classification: 'mista', active: true }, u: { title: 'U', classification: 'mista', active: true } },
    modules: { m: { track_id: 't', title: 'M', active: true, lessons: [{ id: 'l1', title: 'L1', type: 'video', active: true }] } }
  });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'adm', manager: true }, legacyCatalog: [], validOrigin: () => true };
  const call = async (method, path, body) => {
    const r = await handleAdmin(new Request('https://x.test' + path, { method, headers: { origin: 'https://x.test', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }), new URL('https://x.test' + path), ctx);
    return { status: r.status, body: await r.json() };
  };
  return { db, call };
}

test('liberações: grava prazos só das trilhas liberadas; data inválida é 400; sem o campo mantém os prazos', async () => {
  const { db, call } = await admin();
  const saved = await call('POST', '/api/admin/liberacoes', { company_id: 'a', track_ids: ['t'], deadlines: { t: '2026-12-15', u: '2026-12-20' } });
  assert.equal(saved.status, 200);
  assert.deepEqual(db.dump()['companies/a'].deadlines, { t: '2026-12-15' });
  assert.equal((await call('POST', '/api/admin/liberacoes', { company_id: 'a', track_ids: ['t'], deadlines: { t: 'xx' } })).status, 400);
  await call('POST', '/api/admin/liberacoes', { company_id: 'a', track_ids: ['t'] });
  assert.deepEqual(db.dump()['companies/a'].deadlines, { t: '2026-12-15' });
  await call('POST', '/api/admin/liberacoes', { company_id: 'a', track_ids: [], deadlines: {} });
  assert.deepEqual(db.dump()['companies/a'].deadlines, {});
});

const base = {
  tracks: [{ id: 't', title: 'Trilha T', active: true, classification: 'mista' }],
  modules: [{ id: 'm', track_id: 't', title: 'M', active: true, lessons: [{ id: 'l1', type: 'video', active: true }, { id: 'l2', type: 'material', active: true }] }],
  companies: [{ id: 'a', name: 'Alfa', type: 'externa', active: true, track_ids: ['t'], deadlines: { t: '2026-12-10' } }],
  accounts: [
    { id: 'u1', name: 'Ana', email: 'ana@x.com', role: 'usuario', active: true, company_ids: ['a'] },
    { id: 'u2', name: 'Bia', email: 'bia@x.com', role: 'usuario', active: true, company_ids: ['a'] },
    { id: 'u3', name: 'Caio', email: 'caio@x.com', role: 'usuario', active: true, company_ids: ['a'] },
    { id: 'u4', name: 'Inativo', email: 'i@x.com', role: 'usuario', active: false, company_ids: ['a'] },
    { id: 'u5', name: 'Sem prazo', email: 's@x.com', role: 'usuario', active: true, company_ids: [] }
  ],
  progress: [
    { user_id: 'u1', lesson_id: 'l1', completed_at: 'x' }, { user_id: 'u1', lesson_id: 'l2', completed_at: 'x' },
    { user_id: 'u2', lesson_id: 'l1', completed_at: 'x' }
  ]
};

test('buildOverdue: atrasados primeiro (mais dias, depois nome), depois em dia, depois concluídos; inativos e sem prazo ficam fora', () => {
  const late = buildOverdue({ ...base, today: '2026-12-15' });
  assert.deepEqual(late.map(row => [row.user, row.status]), [['Bia', 'atrasado'], ['Caio', 'atrasado'], ['Ana', 'concluido']]);
  assert.equal(late[0].daysLate, 5);
  assert.deepEqual([late[0].done, late[0].total, late[0].percent], [1, 2, 50]);
  const early = buildOverdue({ ...base, today: '2026-12-01' });
  assert.deepEqual(early.map(row => row.status), ['em-dia', 'em-dia', 'concluido']);
  assert.equal(early[0].daysLeft, 9);
  assert.equal(buildOverdue({ ...base, today: '2026-12-10' })[0].status, 'em-dia'); // vence no próprio dia
});

test('overdueRows/OVERDUE_COLUMNS: exportação legível', () => {
  const rows = overdueRows(buildOverdue({ ...base, today: '2026-12-15' }));
  assert.equal(rows[0].statusText, 'Atrasado há 5 dias');
  assert.equal(rows[0].dueText, '10/12/2026');
  assert.ok(OVERDUE_COLUMNS.some(column => column.key === 'statusText'));
});

test('dueInfo: texto e tipo do prazo para o aluno', () => {
  assert.deepEqual(dueInfo('2026-12-15', '2026-12-01', false), { kind: 'ok', text: 'Prazo: 15/12/2026 (faltam 14 dias)' });
  assert.equal(dueInfo('2026-12-15', '2026-12-13', false).kind, 'soon');
  assert.equal(dueInfo('2026-12-15', '2026-12-15', false).text, 'Prazo: hoje (15/12/2026)');
  assert.deepEqual(dueInfo('2026-12-15', '2026-12-18', false), { kind: 'late', text: 'Atrasado há 3 dias (prazo era 15/12/2026)' });
  assert.deepEqual(dueInfo('2026-12-15', '2026-12-18', true), { kind: 'done', text: '' });
  assert.equal(dueInfo(null, '2026-12-18', false), null);
});
