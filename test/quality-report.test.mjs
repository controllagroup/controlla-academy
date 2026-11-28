import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';
import { buildQuality, buildReport } from '../server/report.mjs';

const lesson = (id, over = {}) => ({ id, title: 'Aula ' + id, type: 'video', active: true, order: 0, ...over });
const base = () => ({
  tracks: [{ id: 't1', title: 'Trilha 1', classification: 'mista', active: true, order: 0 }],
  modules: [{ id: 'm1', track_id: 't1', title: 'Módulo 1', active: true, order: 0, lessons: [lesson('l1'), lesson('l2'), lesson('l3')] }],
  companies: [{ id: 'a', name: 'Alfa', type: 'externa', active: true, track_ids: ['t1'] }, { id: 'b', name: 'Beta', type: 'externa', active: true, track_ids: ['t1'] }],
  accounts: [
    { id: 'u1', name: 'Ana', email: 'ana@x.com', role: 'usuario', active: true, company_ids: ['a'] },
    { id: 'u2', name: 'Bia', email: 'bia@x.com', role: 'usuario', active: true, company_ids: ['b'] },
    { id: 'u3', name: 'Caio', email: 'caio@x.com', role: 'usuario', active: true, company_ids: ['a'] }
  ],
  ratings: [
    { user_id: 'u1', lesson_id: 'l1', stars: 5, comment: 'Excelente', updated_at: '2026-11-03T10:00:00.000Z' },
    { user_id: 'u2', lesson_id: 'l1', stars: 4, comment: '', updated_at: '2026-11-02T10:00:00.000Z' },
    { user_id: 'u3', lesson_id: 'l1', stars: 3, comment: 'Poderia ser mais curto', updated_at: '2026-11-04T10:00:00.000Z' },
    { user_id: 'u1', lesson_id: 'l2', stars: 1, comment: 'Áudio ruim', updated_at: '2026-11-05T10:00:00.000Z' }
  ],
  quizzes: [
    { user_id: 'u1', lesson_id: 'l1', first_percent: 20, best_percent: 100, attempts: 3 },
    { user_id: 'u2', lesson_id: 'l1', first_percent: 100, best_percent: 100, attempts: 1 },
    { user_id: 'u3', lesson_id: 'l2', first_percent: 30, best_percent: 30, attempts: 1 }
  ]
});

test('qualidade por vídeo: média das estrelas, distribuição, respondentes e acerto médio', () => {
  const rows = buildQuality(base());
  const l1 = rows.find(row => row.lessonId === 'l1');
  assert.deepEqual([l1.ratings, l1.average], [3, 4]);
  assert.deepEqual(l1.distribution, { 1: 0, 2: 0, 3: 1, 4: 1, 5: 1 });
  assert.deepEqual([l1.quizTakers, l1.quizFirstAverage, l1.quizBestAverage], [2, 60, 100]);
  assert.equal(l1.lesson, 'Aula l1');
  assert.equal(l1.module, 'Módulo 1');
  assert.equal(l1.track, 'Trilha 1');
});

test('qualidade: vídeos sem nota e sem quiz ficam de fora; os piores aparecem primeiro', () => {
  const rows = buildQuality(base());
  assert.deepEqual(rows.map(row => row.lessonId), ['l2', 'l1']);
  assert.equal(rows.some(row => row.lessonId === 'l3'), false);
});

test('qualidade: comentários mais recentes primeiro, sem os vazios, com o nome de quem escreveu', () => {
  const l1 = buildQuality(base()).find(row => row.lessonId === 'l1');
  assert.deepEqual(l1.comments.map(item => [item.user, item.stars, item.comment]), [['Caio', 3, 'Poderia ser mais curto'], ['Ana', 5, 'Excelente']]);
});

test('qualidade: filtro por empresa considera só as pessoas dela', () => {
  const rows = buildQuality({ ...base(), companyId: 'b' });
  assert.deepEqual(rows.map(row => row.lessonId), ['l1']);
  assert.deepEqual([rows[0].ratings, rows[0].average, rows[0].quizTakers, rows[0].quizFirstAverage], [1, 4, 1, 100]);
});

test('resumo por usuário e detalhe trazem quiz (1ª tentativa, melhor, tentativas) e nota dada', () => {
  const { users, details } = buildReport(base());
  const ana = users.find(u => u.id === 'u1');
  assert.deepEqual([ana.quizzesTaken, ana.quizFirstAverage, ana.ratingsGiven], [1, 20, 2]);
  const row = details.find(item => item.userId === 'u1' && item.lesson === 'Aula l1');
  assert.deepEqual([row.stars, row.quizFirstPercent, row.quizBestPercent, row.quizAttempts], [5, 20, 100, 3]);
  assert.equal(users.find(u => u.id === 'u2').quizFirstAverage, 100);
});

// ---- rotas ----
const BASE = 'https://x.test';
async function makeAdmin(manager = true) {
  const b = base();
  const db = createFakeDb({
    accounts: Object.fromEntries([{ id: 'adm', name: 'Admin', role: 'admin', company_ids: [], active: true }, ...b.accounts].map(a => [a.id, { email: a.email, name: a.name, role: a.role, company_ids: a.company_ids, active: a.active }])),
    companies: Object.fromEntries(b.companies.map(c => [c.id, c])), tracks: Object.fromEntries(b.tracks.map(t => [t.id, t])),
    modules: Object.fromEntries(b.modules.map(m => [m.id, m]))
  });
  for (const r of b.ratings) await db.collection('learners').doc(r.user_id).collection('ratings').doc(r.lesson_id).set(r);
  for (const r of b.quizzes) await db.collection('learners').doc(r.user_id).collection('lessonquiz').doc(r.lesson_id).set(r);
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user: { id: 'adm', manager }, legacyCatalog: [], validOrigin: () => true };
  return path => handleAdmin(new Request(BASE + path), new URL(BASE + path), ctx);
}

test('painel inclui a qualidade dos vídeos', async () => {
  const get = await makeAdmin();
  const body = await (await get('/api/admin/painel')).json();
  assert.deepEqual(body.quality.map(row => row.lessonId), ['l2', 'l1']);
  const filtered = await (await get('/api/admin/painel?empresa=b')).json();
  assert.deepEqual(filtered.quality.map(row => row.lessonId), ['l1']);
});

test('CSV de qualidade: cabeçalhos, médias e comentários (com proteção contra fórmulas)', async () => {
  const get = await makeAdmin();
  const r = await get('/api/admin/relatorio?tipo=qualidade');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /controlla-academy-qualidade-\d{4}-\d{2}-\d{2}\.csv/);
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(await r.arrayBuffer()));
  assert.ok(text.startsWith('﻿Treinamento;Trilha;Aula;Avaliações;Nota média'));
  assert.ok(text.includes('Módulo 1;Trilha 1;Aula l1;3;4'));
  assert.ok(text.includes('Poderia ser mais curto'));
});

test('CSV de detalhe e de resumo trazem as colunas de quiz e nota', async () => {
  const get = await makeAdmin();
  const detail = new TextDecoder().decode(new Uint8Array(await (await get('/api/admin/relatorio?tipo=detalhe')).arrayBuffer()));
  assert.ok(detail.includes('Nota (estrelas)') && detail.includes('Quiz: % acerto 1ª tentativa'));
  const summary = new TextDecoder().decode(new Uint8Array(await (await get('/api/admin/relatorio?tipo=resumo')).arrayBuffer()));
  assert.ok(summary.includes('% acerto médio nos quizzes (1ª tentativa)'));
  assert.equal((await (await makeAdmin(false))('/api/admin/relatorio?tipo=qualidade')).status, 403);
});
