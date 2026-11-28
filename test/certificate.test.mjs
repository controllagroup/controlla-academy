import test from 'node:test';
import assert from 'node:assert/strict';
import { certificateHtml } from '../server/certificate.mjs';

const data = (over = {}) => ({
  name: 'Maria Souza', moduleTitle: 'Funcionalidades básicas do SAP B1', trackTitle: 'SAP Business One',
  score: 4, issuedAt: '2026-11-28T15:00:00.000Z', certificateId: 'abc-123', ...over
});

test('traz identidade, logo, fundo e dados do certificado', () => {
  const html = certificateHtml(data());
  for (const part of ['<!doctype html>', '/controlla-logo.png', '<svg', '@page', 'Certificado de Conclusão', 'Controlla Group',
    'Maria Souza', 'Funcionalidades básicas do SAP B1', 'SAP Business One', 'abc-123', '4 de 5 acertos', 'Aproveitamento de 80%']) {
    assert.ok(html.includes(part), part);
  }
});

test('data por extenso no fuso de São Paulo', () => {
  assert.ok(certificateHtml(data()).includes('28 de novembro de 2026'));
});

test('texto dinâmico é escapado e nunca há script', () => {
  const html = certificateHtml(data({ name: '<script>alert(1)</script> & "Zé"', moduleTitle: "<img src=x onerror=alert(1)>" }));
  assert.equal(html.includes('<script'), false);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&amp;'));
  assert.equal(html.includes('<img src=x'), false);
});

test('aproveitamento de 100% com 5 acertos', () => {
  const html = certificateHtml(data({ score: 5 }));
  assert.ok(html.includes('Aproveitamento de 100%'));
  assert.ok(html.includes('5 de 5 acertos'));
});

test('certificado se ajusta a telas pequenas (escala em tela, tamanho real na impressão)', () => {
  const html = certificateHtml(data());
  assert.ok(html.includes('@media screen and (max-width:'), 'sem regra de escala para telas pequenas');
  assert.ok(html.includes('--s:'), 'sem variável de escala');
  assert.ok(html.includes('class="fit"'), 'sem contêiner de ajuste');
  assert.ok(html.includes('@media print'));
});
