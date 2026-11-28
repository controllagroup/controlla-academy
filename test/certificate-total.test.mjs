import test from 'node:test';
import assert from 'node:assert/strict';
import { certificateHtml } from '../server/certificate.mjs';

const base = { name: 'Maria', moduleTitle: 'Módulo', trackTitle: 'Trilha', issuedAt: '2026-11-28T15:00:00.000Z', certificateId: 'abc-123' };

test('certificado com total diferente de 5', () => {
  const html = certificateHtml({ ...base, score: 2, total: 3 });
  assert.ok(html.includes('Aproveitamento de 67%'));
  assert.ok(html.includes('2 de 3 acertos'));
});

test('sem total, assume 5 perguntas (certificados antigos)', () => {
  const html = certificateHtml({ ...base, score: 4 });
  assert.ok(html.includes('Aproveitamento de 80%'));
  assert.ok(html.includes('4 de 5 acertos'));
});

test('endereço de verificação aparece quando informado, escapado', () => {
  const html = certificateHtml({ ...base, score: 5, verifyUrl: 'https://x.test/verificar/abc-123?a=<b>' });
  assert.ok(html.includes('https://x.test/verificar/abc-123?a=&lt;b&gt;'));
  assert.equal(html.includes('<b>'), false);
});
