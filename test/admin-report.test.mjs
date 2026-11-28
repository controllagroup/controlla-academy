import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createFakeAuth } from './helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { handleAdmin } from '../server/admin.mjs';

const BASE = 'https://x.test';
const lesson = (id, over = {}) => ({ id, title: 'Aula ' + id, type: 'video', active: true, order: 0, ...over });

async function make(user = { id: 'adm', manager: true }) {
  const db = createFakeDb({
    accounts: {
      adm: { email: 'adm@x.com', name: 'Admin', role: 'admin', active: true, company_ids: [] },
      u1: { email: 'ana@x.com', name: 'Ana', role: 'usuario', active: true, company_ids: ['a'] },
      u2: { email: 'bia@x.com', name: '=cmd|calc', role: 'usuario', active: true, company_ids: ['b'] }
    },
    learners: { u1: { id: 'u1', first_access: '2026-11-01T10:00:00.000Z', last_access: '2026-11-20T10:00:00.000Z' } },
    companies: { a: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t1'] }, b: { name: 'Beta', type: 'externa', active: true, track_ids: ['t1'] } },
    tracks: { t1: { title: 'Trilha 1', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't1', title: 'Módulo 1', active: true, order: 0, lessons: [lesson('l1', { duration: 100 }), lesson('l2')] } },
    lesson_meta: { l2: { duration: 200 } }
  });
  await db.collection('learners').doc('u1').collection('progress').doc('l1').set({ opened_at: '2026-11-01T10:00:00.000Z', completed_at: '2026-11-02T10:00:00.000Z' });
  await db.collection('learners').doc('u1').collection('watch').doc('l1').set({ wall_seconds: 50, content_seconds: 100, unique_seconds: 100, duration: 100, max_rate: 2 });
  await db.collection('learners').doc('u1').collection('assessments').doc('m1').set({ certificate_id: 'c-1', certified_score: 5, certified_total: 5 });
  const ctx = { db, auth: createFakeAuth(), store: createCatalogStore(db), user, legacyCatalog: [], validOrigin: () => true };
  const get = async path => handleAdmin(new Request(BASE + path), new URL(BASE + path), ctx);
  return { get };
}

test('painel: usuários, por empresa e por trilha; filtro por empresa', async () => {
  const { get } = await make();
  const all = await (await get('/api/admin/painel')).json();
  assert.equal(all.users.find(u => u.id === 'u1').lessonsCompleted, 1);
  assert.deepEqual(all.byCompany.map(c => c.id).sort(), ['a', 'b']);
  assert.equal(all.byTrack[0].withAccess, 2);
  assert.deepEqual(all.companies.map(c => c.id).sort(), ['a', 'b']);
  assert.equal(all.details.length, 1);
  const only = await (await get('/api/admin/painel?empresa=b')).json();
  assert.deepEqual(only.users.filter(u => u.companyIds.includes('b')).map(u => u.id), ['u2']);
  assert.equal(only.users.some(u => u.id === 'u1'), false);
});

test('relatório CSV de resumo: cabeçalhos, BOM, nome do arquivo e proteção contra fórmula', async () => {
  const { get } = await make();
  const r = await get('/api/admin/relatorio?tipo=resumo');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/csv; charset=utf-8/);
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="controlla-academy-resumo-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const bytes = new Uint8Array(await r.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'o arquivo precisa começar com BOM UTF-8');
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  assert.ok(text.startsWith('﻿Usuário;E-mail;Empresas'));
  assert.ok(text.includes('Ana;ana@x.com;Alfa'));
  assert.ok(text.includes("'=cmd|calc"), 'nome que começa com = precisa ser neutralizado');
});

test('relatório CSV de detalhe traz as aulas com atividade', async () => {
  const { get } = await make();
  const text = await (await get('/api/admin/relatorio?tipo=detalhe&empresa=a')).text();
  assert.ok(text.includes('Aula l1'));
  assert.ok(text.includes('Concluída'));
  assert.equal(text.includes('bia@x.com'), false);
});

test('relatório: tipo inválido é 400 e não administrador é 403 (painel e relatório)', async () => {
  const { get } = await make();
  assert.equal((await get('/api/admin/relatorio?tipo=outro')).status, 400);
  const denied = await make({ id: 'u1', manager: false });
  assert.equal((await denied.get('/api/admin/painel')).status, 403);
  assert.equal((await denied.get('/api/admin/relatorio?tipo=resumo')).status, 403);
});
