import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-db.mjs';
import { createCatalogStore, loadAccess } from '../server/catalog.mjs';
import { validateReport, applyReport, handleWatch, COMPLETE_RATIO } from '../server/watch.mjs';

const BASE = 'https://x.test';
const now = Date.parse('2026-11-28T12:00:00Z');

const report = (over = {}) => ({ lesson_id: 'l1', wall: 10, rates: { 1: 10 }, ranges: [[0, 10]], duration: 100, position: 10, ...over });

test('validateReport aceita um relato plausível e calcula o conteúdo avançado', () => {
  const r = validateReport(report(), { nowMs: now, lastReportMs: now - 15000 });
  assert.equal(r.ok, true);
  assert.equal(r.value.content, 10);
});

test('validateReport: tempo real não pode passar do relógio desde o último envio', () => {
  assert.equal(validateReport(report({ wall: 60, rates: { 1: 60 }, ranges: [[0, 60]] }), { nowMs: now, lastReportMs: now - 15000 }).ok, false);
  assert.equal(validateReport(report({ wall: 60, rates: { 1: 60 }, ranges: [[0, 60]] }), { nowMs: now, lastReportMs: now - 100000 }).ok, true);
  assert.equal(validateReport(report({ wall: 90, rates: { 1: 90 }, ranges: [[0, 90]], duration: 200 }), { nowMs: now, lastReportMs: null }).ok, false);
});

test('validateReport: velocidade fora da lista, soma de tempos acima do real e valores inválidos', () => {
  const ctx = { nowMs: now, lastReportMs: now - 30000 };
  assert.equal(validateReport(report({ rates: { 7: 10 } }), ctx).ok, false);
  assert.equal(validateReport(report({ rates: { 1: 30 } }), ctx).ok, false);
  assert.equal(validateReport(report({ wall: -1, rates: { 1: 0 } }), ctx).ok, false);
  assert.equal(validateReport(report({ wall: 'x' }), ctx).ok, false);
  assert.equal(validateReport(report({ duration: 0 }), ctx).ok, false);
  assert.equal(validateReport(report({ duration: 999999 }), ctx).ok, false);
});

test('validateReport: trechos precisam caber no vídeo e no conteúdo realmente avançado', () => {
  const ctx = { nowMs: now, lastReportMs: now - 30000 };
  assert.equal(validateReport(report({ ranges: [[0, 90]] }), ctx).ok, false);
  assert.equal(validateReport(report({ ranges: [[95, 130]], position: 100 }), ctx).ok, false);
  assert.equal(validateReport(report({ ranges: [[-5, 5]] }), ctx).ok, false);
  assert.equal(validateReport(report({ ranges: [[5, 5]] }), ctx).ok, false);
  const many = Array.from({ length: 25 }, (_, i) => [i * 2, i * 2 + 1]);
  assert.equal(validateReport(report({ ranges: many, wall: 30, rates: { 1: 30 }, duration: 200 }), ctx).ok, false);
});

test('validateReport: a 2x o conteúdo avançado é o dobro do tempo real', () => {
  const r = validateReport(report({ wall: 10, rates: { 2: 10 }, ranges: [[0, 20]] }), { nowMs: now, lastReportMs: now - 15000 });
  assert.equal(r.ok, true);
  assert.equal(r.value.content, 20);
});

test('applyReport acumula tempo, velocidade e une os trechos (rever não conta de novo)', () => {
  const first = applyReport(null, validateReport(report(), { nowMs: now, lastReportMs: null }).value, { duration: 100, nowMs: now });
  assert.equal(first.wall_seconds, 10);
  assert.equal(first.content_seconds, 10);
  assert.equal(first.unique_seconds, 10);
  assert.equal(first.max_rate, 1);
  const again = applyReport(first, validateReport(report({ wall: 8, rates: { 2: 8 }, ranges: [[0, 16]] }), { nowMs: now + 15000, lastReportMs: now }).value, { duration: 100, nowMs: now + 15000 });
  assert.equal(again.wall_seconds, 18);
  assert.equal(again.content_seconds, 26);
  assert.equal(again.unique_seconds, 16);
  assert.equal(again.max_rate, 2);
  assert.deepEqual(again.rates, { 1: 10, 2: 8 });
});

test('applyReport limita a cobertura à duração e guarda a posição', () => {
  const doc = applyReport(null, { wall: 10, rates: { 1: 10 }, ranges: [[95, 105]], duration: 100, position: 99, content: 10 }, { duration: 100, nowMs: now });
  assert.equal(doc.unique_seconds, 5);
  assert.equal(doc.last_position, 99);
});

// ---- rota ----
const lesson = (id, over = {}) => ({ id, title: id, url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video', active: true, order: 0, ...over });

async function setup({ lessonOver = {}, meta, limited = false } = {}) {
  const db = createFakeDb({
    meta: { migration: { done_at: 'x' } },
    tracks: { t: { title: 'T', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't', title: 'M1', active: true, order: 0, lessons: [lesson('l1', lessonOver), lesson('mat', { type: 'material', video: '' })] } },
    companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t'] } },
    ...(meta ? { lesson_meta: { l1: meta } } : {})
  });
  const user = { id: 'u1', companyIds: ['alfa'] };
  const access = await loadAccess(db, createCatalogStore(db), user, []);
  const call = async (body, headers = {}, nowMs = now) => {
    const request = new Request(BASE + '/api/watch', { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const response = await handleWatch(request, new URL(BASE + '/api/watch'), { db, user, access, validOrigin: (r, u) => r.headers.get('origin') === u.origin, rateLimit: async () => !limited, now: () => nowMs });
    return { status: response.status, body: await response.json() };
  };
  return { db, call };
}

test('rota: relato válido grava o tempo e devolve o percentual', async () => {
  const { call, db } = await setup();
  const r = await call(report({ wall: 20, rates: { 1: 20 }, ranges: [[0, 20]] }));
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.unique_seconds, r.body.duration, r.body.percent, r.body.completed], [20, 100, 20, false]);
  assert.equal(db.dump()['learners/u1/watch/l1'].wall_seconds, 20);
  assert.equal(db.dump()['lesson_meta/l1'].duration, undefined, 'duração só é confirmada por duas pessoas');
  assert.equal(db.dump()['lesson_meta/l1'].candidates.length, 1);
});

test('rota: ao chegar a 90% do vídeo a aula é concluída automaticamente', async () => {
  const { call, db } = await setup({ meta: { duration: 100 } });
  const r = await call(report({ wall: 40, rates: { 1: 40 }, ranges: [[0, 40]], position: 40 }), {}, now);
  assert.equal(r.body.completed, false);
  const done = await call(report({ wall: 55, rates: { 1: 55 }, ranges: [[40, 95]], position: 95 }), {}, now + 60000);
  assert.equal(done.body.completed, true);
  assert.ok(COMPLETE_RATIO <= 0.9);
  assert.ok(db.dump()['learners/u1/progress/l1'].completed_at);
});

test('rota: duração informada pelo administrador vale mais que a do relato', async () => {
  const { call } = await setup({ lessonOver: { duration: 200 } });
  const r = await call(report({ wall: 20, rates: { 1: 20 }, ranges: [[0, 20]] }));
  assert.equal(r.body.duration, 200);
  assert.equal(r.body.percent, 10);
});

test('rota: duração já conhecida não muda por relato divergente', async () => {
  const { call } = await setup({ meta: { duration: 100 } });
  const r = await call(report({ duration: 10, wall: 5, rates: { 1: 5 }, ranges: [[0, 5]], position: 5 }));
  assert.equal(r.status, 200);
  assert.equal(r.body.duration, 100);
});

test('rota: aula que o usuário não vê, material e relato implausível são recusados', async () => {
  const { call } = await setup();
  assert.equal((await call(report({ lesson_id: 'outra' }))).status, 404);
  assert.equal((await call(report({ lesson_id: 'mat' }))).status, 404);
  assert.equal((await call(report({ wall: 500, rates: { 1: 500 }, ranges: [[0, 90]] }))).status, 400);
});

test('rota: limite de envios, Origin e Content-Type', async () => {
  assert.equal((await (await setup({ limited: true })).call(report())).status, 429);
  const { call } = await setup();
  assert.equal((await call(report(), { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call(report(), { 'content-type': 'text/plain' })).status, 415);
});

// ---- correções da revisão: cobertura sem tempo e duração falsa ----
test('relato com trechos mas sem conteúdo avançado é recusado (não dá para marcar cobertura sem assistir)', () => {
  const ctx = { nowMs: now, lastReportMs: now - 30000 };
  const twenty = Array.from({ length: 20 }, (_, i) => [i * 3, i * 3 + 1]);
  assert.equal(validateReport(report({ wall: 0.001, rates: {}, ranges: twenty, duration: 3600 }), ctx).ok, false);
  assert.equal(validateReport(report({ wall: 0.001, rates: { 1: 0.001 }, ranges: twenty, duration: 3600 }), ctx).ok, false);
  assert.equal(validateReport(report({ wall: 10, rates: { 1: 10 }, ranges: [[0, 13]] }), ctx).ok, false, 'folga máxima de 2 s');
  assert.equal(validateReport(report({ wall: 10, rates: { 1: 10 }, ranges: [[0, 12]] }), ctx).ok, true);
});

test('além de 400 trechos, a cobertura nunca cresce preenchendo as lacunas', () => {
  const intervals = Array.from({ length: 400 }, (_, i) => [i * 10, i * 10 + 1]);
  const existing = { intervals, unique_seconds: 400, wall_seconds: 1, content_seconds: 1, rates: {} };
  const next = applyReport(existing, { wall: 2, rates: { 1: 2 }, ranges: [[5000, 5002]], duration: 36000, position: 5002, content: 2 }, { duration: 36000, nowMs: now });
  assert.ok(next.intervals.length <= 400);
  assert.ok(next.unique_seconds <= 402, `cobertura ${next.unique_seconds} maior que a soma dos trechos reais`);
});

// ---- duração só vale depois de confirmada por duas pessoas (ou informada pelo administrador) ----
async function twoUsers() {
  const db = createFakeDb({
    meta: { migration: { done_at: 'x' } },
    tracks: { t: { title: 'T', classification: 'mista', active: true, order: 0 } },
    modules: { m1: { track_id: 't', title: 'M1', active: true, order: 0, lessons: [lesson('l1')] } },
    companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['t'] } }
  });
  const callAs = async (uid, body, nowMs = now) => {
    const user = { id: uid, companyIds: ['alfa'] };
    const access = await loadAccess(db, createCatalogStore(db), user, []);
    const request = new Request(BASE + '/api/watch', { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const response = await handleWatch(request, new URL(BASE + '/api/watch'), { db, user, access, validOrigin: () => true, rateLimit: async () => true, now: () => nowMs });
    return { status: response.status, body: await response.json() };
  };
  return { db, callAs };
}

test('uma pessoa sozinha não consegue definir a duração nem concluir a aula com duração falsa', async () => {
  const { db, callAs } = await twoUsers();
  const r = await callAs('u1', report({ duration: 1, wall: 1, rates: { 1: 1 }, ranges: [[0, 1]], position: 1 }));
  assert.equal(r.status, 200);
  assert.equal(r.body.completed, false);
  assert.equal(db.dump()['lesson_meta/l1'].duration, undefined);
  const again = await callAs('u1', report({ duration: 1, wall: 1, rates: { 1: 1 }, ranges: [[0, 1]], position: 1 }), now + 5000);
  assert.equal(again.body.completed, false);
  assert.equal(db.dump()['lesson_meta/l1'].duration, undefined, 'a mesma pessoa não confirma a própria duração');
});

test('duas pessoas diferentes com a mesma duração (±3 s) confirmam; depois disso vale para todos', async () => {
  const { db, callAs } = await twoUsers();
  await callAs('u1', report({ duration: 100, wall: 10, rates: { 1: 10 }, ranges: [[0, 10]] }));
  await callAs('u2', report({ duration: 101, wall: 10, rates: { 1: 10 }, ranges: [[0, 10]] }));
  assert.ok([100, 101].includes(db.dump()['lesson_meta/l1'].duration));
  const liar = await callAs('u3', report({ duration: 1, wall: 1, rates: { 1: 1 }, ranges: [[0, 1]], position: 1 }));
  assert.equal(liar.body.completed, false);
  assert.ok(liar.body.duration >= 100, 'a duração confirmada prevalece sobre o relato isolado');
});

test('durações divergentes de pessoas diferentes ficam como candidatas, sem confirmar', async () => {
  const { db, callAs } = await twoUsers();
  await callAs('u1', report({ duration: 100, wall: 10, rates: { 1: 10 }, ranges: [[0, 10]] }));
  await callAs('u2', report({ duration: 500, wall: 10, rates: { 1: 10 }, ranges: [[0, 10]] }));
  assert.equal(db.dump()['lesson_meta/l1'].duration, undefined);
  assert.equal(db.dump()['lesson_meta/l1'].candidates.length, 2);
});
