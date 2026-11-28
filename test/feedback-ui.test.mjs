import test from 'node:test';
import assert from 'node:assert/strict';
import { ratingHtml, quizBlockHtml, quizFormHtml, quizResultHtml } from '../src/feedback.js';

test('estrelas: cinco botões; as até a nota ficam marcadas; comentário escapado', () => {
  const html = ratingHtml({ stars: 3, comment: 'Ótimo <b>vídeo</b> & "bom"' });
  assert.equal((html.match(/data-stars="/g) ?? []).length, 5);
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 3);
  assert.equal((html.match(/aria-pressed="false"/g) ?? []).length, 2);
  assert.ok(html.includes('Ótimo &lt;b&gt;vídeo&lt;/b&gt; &amp; &quot;bom&quot;'));
  assert.equal(html.includes('<b>vídeo'), false);
  assert.ok(html.includes('id="send-rating"'));
  assert.ok(html.includes('maxlength="300"'));
});

test('estrelas: sem nota, nenhuma marcada e mensagem de convite', () => {
  const html = ratingHtml();
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 0);
  assert.ok(html.includes('O que você achou deste vídeo?'));
});

test('bloco do quiz: bloqueado até concluir o vídeo; liberado mostra o botão e o histórico da pessoa', () => {
  const locked = quizBlockHtml({ count: 5, completed: false, stats: null });
  assert.ok(locked.includes('Conclua o vídeo'));
  assert.equal(locked.includes('id="open-quiz"'), false);
  const open = quizBlockHtml({ count: 5, completed: true, stats: { attempts: 3, first_percent: 20, best_percent: 100, last_percent: 80 } });
  assert.ok(open.includes('id="open-quiz"'));
  assert.ok(open.includes('5 perguntas'));
  for (const part of ['20%', '100%', '80%', '3']) assert.ok(open.includes(part), part);
  assert.equal(quizBlockHtml({ count: 0, completed: true, stats: null }), '');
});

test('formulário do quiz: uma pergunta por bloco, alternativas em rádio, tudo escapado', () => {
  const html = quizFormHtml([{ question: 'Qual é <i>certa</i>?', options: ['A & B', 'C'] }, { question: 'Outra?', options: ['x', 'y', 'z'] }]);
  assert.equal((html.match(/type="radio"/g) ?? []).length, 5);
  assert.equal((html.match(/<fieldset/g) ?? []).length, 2);
  assert.ok(html.includes('Qual é &lt;i&gt;certa&lt;/i&gt;?'));
  assert.ok(html.includes('A &amp; B'));
  assert.ok(html.includes('id="video-quiz"'));
  assert.ok(html.includes('name="q0"') && html.includes('name="q1"'));
});

test('resultado do quiz: percentual, quais acertou e o histórico, sem revelar a alternativa certa', () => {
  const html = quizResultHtml({ score: 3, total: 5, percent: 60, correct: [true, false, true, true, false], stats: { attempts: 2, first_percent: 40, best_percent: 60, last_percent: 60 } });
  assert.ok(html.includes('3 de 5'));
  assert.ok(html.includes('60%'));
  assert.equal((html.match(/class="ok"/g) ?? []).length, 3);
  assert.equal((html.match(/class="no"/g) ?? []).length, 2);
  assert.ok(html.includes('id="retry-quiz"'));
});
