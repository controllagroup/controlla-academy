import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCompany, validateTrack, validateModule, validateLesson, validateUser, makeId } from '../server/validate.mjs';

const lesson = (over = {}) => ({ title: 'Aula', description: '', url: 'https://youtu.be/UrP9RoujCHY', type: 'video', ...over });

test('validateLesson aceita youtu.be e deriva o id do vídeo', () => {
  const r = validateLesson(lesson());
  assert.equal(r.ok, true);
  assert.equal(r.value.video, 'UrP9RoujCHY');
  assert.equal(r.value.active, true);
});

test('validateLesson aceita youtube.com/watch?v=', () => {
  const r = validateLesson(lesson({ url: 'https://www.youtube.com/watch?v=UrP9RoujCHY' }));
  assert.equal(r.ok, true);
  assert.equal(r.value.video, 'UrP9RoujCHY');
});

test('validateLesson recusa link inseguro ou fora da lista', () => {
  for (const url of [
    'http://youtu.be/abcdefghijk',
    'https://evil.com/abcdefghijk',
    'https://youtu.be:8080/abcdefghijk',
    'https://user:pw@youtu.be/abcdefghijk',
    'https://youtu.be/curto',
    'nao-e-url'
  ]) assert.equal(validateLesson(lesson({ url })).ok, false, url);
});

test('validateLesson: material só no Drive e sem vídeo', () => {
  const ok = validateLesson(lesson({ type: 'material', url: 'https://drive.google.com/file/d/abc/view' }));
  assert.equal(ok.ok, true);
  assert.equal(ok.value.video, '');
  assert.equal(validateLesson(lesson({ type: 'material', url: 'https://youtu.be/UrP9RoujCHY' })).ok, false);
});

test('validateLesson recusa título vazio e tipo desconhecido', () => {
  assert.equal(validateLesson(lesson({ title: '  ' })).ok, false);
  assert.equal(validateLesson(lesson({ type: 'pdf' })).ok, false);
});

test('validateUser normaliza e-mail, papel e empresas', () => {
  const r = validateUser({ email: ' Ana@X.com ', name: ' Ana ', role: 'gestor', company_ids: ['a', 'a', 'b'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { email: 'ana@x.com', name: 'Ana', role: 'admin', company_ids: ['a', 'b'], active: true });
});

test('validateUser recusa e-mail inválido e nome vazio', () => {
  assert.equal(validateUser({ email: 'x', name: 'Ana' }).ok, false);
  assert.equal(validateUser({ email: 'a@b.co', name: '' }).ok, false);
});

test('validateCompany: tipo e nome', () => {
  assert.equal(validateCompany({ name: 'Alfa', type: 'outra' }).ok, false);
  assert.equal(validateCompany({ name: '', type: 'interna' }).ok, false);
  assert.deepEqual(validateCompany({ name: ' Alfa ', type: 'externa' }).value, { name: 'Alfa', type: 'externa', active: true });
});

test('validateTrack e validateModule', () => {
  assert.equal(validateTrack({ title: 'T', classification: 'x' }).ok, false);
  assert.deepEqual(validateTrack({ title: 'T', classification: 'mista' }).value,
    { title: 'T', description: '', classification: 'mista', active: true, order: 0, require_watch: false });
  assert.equal(validateModule({ track_id: 'Inválido!', title: 'M' }).ok, false);
  assert.equal(validateModule({ track_id: 'sap', title: 'M' }).ok, true);
});

test('makeId gera slug sem acentos e evita colisão', () => {
  assert.match(makeId('Módulo Básico!', new Set()), /^modulo-basico-[a-z0-9]{4}$/);
  const taken = new Set();
  for (let i = 0; i < 50; i++) { const id = makeId('x', taken); assert.equal(taken.has(id), false); taken.add(id); }
});

import { validateProfile, validatePassword } from '../server/validate.mjs';

test('validateProfile: aparar, juntar espaços e limitar o nome', () => {
  assert.deepEqual(validateProfile({ name: '  Maria   de  Souza ' }), { ok: true, value: { name: 'Maria de Souza' } });
  assert.equal(validateProfile({ name: ' ' }).ok, false);
  assert.equal(validateProfile({ name: 'A' }).ok, false);
  assert.equal(validateProfile({ name: 'x'.repeat(201) }).ok, false);
  assert.equal(validateProfile({}).ok, false);
});

test('validatePassword: mínimo de 8, diferente da atual, limite de tamanho', () => {
  assert.equal(validatePassword('antiga123', 'nova12345').ok, true);
  assert.equal(validatePassword('antiga123', 'curta1').ok, false);
  assert.equal(validatePassword('igual12345', 'igual12345').ok, false);
  assert.equal(validatePassword('', 'nova12345').ok, false);
  assert.equal(validatePassword('antiga123', 'x'.repeat(129)).ok, false);
});
