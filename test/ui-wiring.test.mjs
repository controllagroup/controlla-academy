import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Guarda contra regressão: telas reescritas por inteiro já fizeram sumir recursos ligados ao servidor.
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const admin = readFileSync(new URL('../src/admin.js', import.meta.url), 'utf8');

test('app.js mantém o cronômetro, o início da avaliação e a avaliação só após concluir os vídeos', () => {
  for (const part of ['runQuizTimer', 'stopQuizTimer', 'start-assessment', "'/iniciar'", 'allVideosDone(group)', 'time_limit_minutes', 'resumeAt(', 'pickResume(', 'dueBadge(', 'overdueSection()', "exportLink('prazos')"]) {
    assert.ok(app.includes(part), part);
  }
});

test('admin.js mantém os campos de tempo de resposta enviados ao servidor', () => {
  for (const part of ["quiz_minutes: text('quiz_minutes')", "assessment_minutes: text('assessment_minutes')", 'name="quiz_minutes"', 'name="assessment_minutes"', 'deadline_', 'deadlines }', 'admin/usuarios/lote', 'bulk-file']) {
    assert.ok(admin.includes(part), part);
  }
});

test('sem onclick/onchange dentro do HTML: a política de segurança (CSP) bloqueia scripts inline', () => {
  for (const [name, source] of [['app.js', app], ['admin.js', admin]]) assert.equal(/\son(click|change|input|submit)=/.test(source), false, name);
});
