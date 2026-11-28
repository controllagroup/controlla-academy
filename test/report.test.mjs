import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, toCsv, csvCell } from '../server/report.mjs';

const lesson = (id, over = {}) => ({ id, title: 'Aula ' + id, type: 'video', active: true, order: 0, ...over });
const base = () => ({
  tracks: [{ id: 't1', title: 'Trilha 1', classification: 'mista', active: true, order: 0 }],
  modules: [{ id: 'm1', track_id: 't1', title: 'Módulo 1', active: true, order: 0, lessons: [lesson('l1', { duration: 100 }), lesson('l2')] }],
  durations: { l2: 200 },
  companies: [
    { id: 'a', name: 'Alfa', type: 'externa', active: true, track_ids: ['t1'] },
    { id: 'b', name: 'Beta', type: 'externa', active: true, track_ids: ['t1'], hidden_lessons: ['l2'] }
  ],
  accounts: [
    { id: 'u1', name: 'Ana', email: 'ana@x.com', role: 'usuario', active: true, company_ids: ['a'] },
    { id: 'u2', name: 'Bia', email: 'bia@x.com', role: 'usuario', active: true, company_ids: ['b'] },
    { id: 'u3', name: 'Caio', email: 'caio@x.com', role: 'usuario', active: true, company_ids: ['a', 'b'] },
    { id: 'u4', name: 'Duda', email: 'duda@x.com', role: 'usuario', active: false, company_ids: ['a'] }
  ],
  learners: [{ id: 'u1', first_access: '2026-11-01T10:00:00.000Z', last_access: '2026-11-20T10:00:00.000Z' }],
  progress: [{ user_id: 'u1', lesson_id: 'l1', opened_at: '2026-11-01T10:00:00.000Z', completed_at: '2026-11-02T10:00:00.000Z' }],
  watch: [{ user_id: 'u1', lesson_id: 'l1', wall_seconds: 50, content_seconds: 100, unique_seconds: 100, duration: 100, max_rate: 2 }],
  assessments: [{ user_id: 'u1', module_id: 'm1', certificate_id: 'c-1', certified_score: 5, certified_total: 5 }]
});

test('resumo por usuário: progresso, tempo assistido, velocidade, cobertura e certificados', () => {
  const { users } = buildReport(base());
  const ana = users.find(u => u.id === 'u1');
  assert.deepEqual([ana.lessonsTotal, ana.lessonsAccessed, ana.lessonsCompleted, ana.completedPercent], [2, 1, 1, 50]);
  assert.deepEqual([ana.wallSeconds, ana.contentSeconds, ana.averageRate], [50, 100, 2]);
  assert.deepEqual([ana.coveredSeconds, ana.totalSeconds, ana.coveredPercent], [100, 300, 33]);
  assert.equal(ana.certificates, 1);
  assert.equal(ana.companies, 'Alfa');
  assert.equal(ana.firstAccess, '2026-11-01T10:00:00.000Z');
});

test('aula escondida pela empresa não conta no total do usuário daquela empresa', () => {
  const { users } = buildReport(base());
  assert.equal(users.find(u => u.id === 'u2').lessonsTotal, 1);
  assert.equal(users.find(u => u.id === 'u3').lessonsTotal, 2);
});

test('filtro por empresa mantém só os usuários dela', () => {
  const { users } = buildReport({ ...base(), companyId: 'b' });
  assert.deepEqual(users.map(u => u.id).sort(), ['u2', 'u3']);
});

test('filtro por trilha restringe as aulas contadas', () => {
  const data = base();
  data.tracks.push({ id: 't2', title: 'Trilha 2', classification: 'mista', active: true, order: 1 });
  data.modules.push({ id: 'm2', track_id: 't2', title: 'Módulo 2', active: true, order: 1, lessons: [lesson('l3')] });
  data.companies[0].track_ids = ['t1', 't2'];
  assert.equal(buildReport(data).users.find(u => u.id === 'u1').lessonsTotal, 3);
  assert.equal(buildReport({ ...data, trackId: 't2' }).users.find(u => u.id === 'u1').lessonsTotal, 1);
});

test('detalhe: uma linha por aula com atividade, com status e percentual assistido', () => {
  const { details } = buildReport(base());
  assert.equal(details.length, 1);
  assert.deepEqual([details[0].user, details[0].lesson, details[0].status, details[0].watchedPercent, details[0].maxRate], ['Ana', 'Aula l1', 'Concluída', 100, 2]);
});

test('por empresa: usuários ativos, com atividade, certificados e tempo', () => {
  const { byCompany } = buildReport(base());
  const alfa = byCompany.find(c => c.id === 'a');
  assert.deepEqual([alfa.users, alfa.withActivity, alfa.certificates, alfa.wallSeconds], [2, 1, 1, 50]);
  assert.equal(byCompany.find(c => c.id === 'b').withActivity, 0);
});

test('por trilha: com acesso, iniciaram e concluíram', () => {
  const { byTrack } = buildReport(base());
  const t1 = byTrack.find(t => t.id === 't1');
  assert.deepEqual([t1.withAccess, t1.started, t1.completed], [3, 1, 0]);
  const data = base();
  data.progress.push({ user_id: 'u2', lesson_id: 'l1', completed_at: '2026-11-03T10:00:00.000Z' });
  assert.equal(buildReport(data).byTrack.find(t => t.id === 't1').completed, 1); // Bia só vê l1
});

test('csvCell: aspas, ponto e vírgula, quebra de linha e proteção contra fórmulas', () => {
  assert.equal(csvCell('simples'), 'simples');
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('diz "oi"'), '"diz ""oi"""');
  assert.equal(csvCell('linha1\nlinha2'), '"linha1\nlinha2"');
  assert.equal(csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-2'), "'-2");
  assert.equal(csvCell('@cmd'), "'@cmd");
  assert.equal(csvCell(12.5), '12,5');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
});

test('toCsv: BOM, separador ; e colunas na ordem', () => {
  const csv = toCsv([{ key: 'a', label: 'Nome' }, { key: 'b', label: 'Valor' }], [{ a: 'Ana', b: 3 }, { a: 'x;y', b: 1.5 }]);
  assert.equal(csv, '﻿Nome;Valor\r\nAna;3\r\n"x;y";1,5\r\n');
});
