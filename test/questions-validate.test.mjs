import test from 'node:test';
import assert from 'node:assert/strict';
import { validateQuestion } from '../server/validate.mjs';

test('validateQuestion: monta alternativas embaralhadas e indica a correta', () => {
  const r = validateQuestion({ question: ' Qual é a capital? ', correct: 'Brasília', wrong: ['São Paulo', 'Rio', ''] });
  assert.equal(r.ok, true);
  assert.equal(r.value.question, 'Qual é a capital?');
  assert.equal(r.value.options.length, 3);
  assert.deepEqual([...r.value.options].sort(), ['Brasília', 'Rio', 'São Paulo']);
  assert.equal(r.value.options[r.value.answer], 'Brasília');
});

test('validateQuestion: exige pergunta, correta, 1 a 4 incorretas, sem repetição e tamanhos', () => {
  assert.equal(validateQuestion({ question: 'curt', correct: 'a', wrong: ['b'] }).ok, false);
  assert.equal(validateQuestion({ question: 'Pergunta válida?', correct: '', wrong: ['b'] }).ok, false);
  assert.equal(validateQuestion({ question: 'Pergunta válida?', correct: 'a', wrong: [] }).ok, false);
  assert.equal(validateQuestion({ question: 'Pergunta válida?', correct: 'a', wrong: ['a'] }).ok, false);
  assert.equal(validateQuestion({ question: 'Pergunta válida?', correct: 'a', wrong: ['b', 'c', 'd', 'e', 'f'] }).ok, false);
  assert.equal(validateQuestion({ question: 'x'.repeat(301), correct: 'a', wrong: ['b'] }).ok, false);
  assert.equal(validateQuestion({ question: 'Pergunta válida?', correct: 'x'.repeat(151), wrong: ['b'] }).ok, false);
});
