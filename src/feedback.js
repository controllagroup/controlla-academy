// Construtores de HTML (puros, sem DOM) da nota por estrelas e do quiz de cada vídeo.
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

export const STAR_LABELS = ['Ruim', 'Fraco', 'Regular', 'Bom', 'Excelente'];

// Cinco estrelas (as até a nota ficam marcadas) e comentário opcional.
export function ratingHtml({ stars = 0, comment = '' } = {}) {
  const buttons = [1, 2, 3, 4, 5].map(value =>
    `<button type="button" class="star${value <= stars ? ' on' : ''}" data-stars="${value}" aria-pressed="${value <= stars}" aria-label="${value} ${value === 1 ? 'estrela' : 'estrelas'}: ${STAR_LABELS[value - 1]}">★</button>`).join('');
  return `<section class="feedback" aria-labelledby="rating-title"><h3 id="rating-title">O que você achou deste vídeo?</h3>` +
    `<div class="stars" role="group" aria-label="Nota de 1 a 5 estrelas">${buttons}</div>` +
    `<p class="sub" id="rating-hint">${stars ? `Sua nota: ${stars} de 5 (${STAR_LABELS[stars - 1]}). Você pode mudar quando quiser.` : 'Toque em uma estrela de 1 a 5.'}</p>` +
    `<label class="rating-comment">Comentário (opcional)<textarea id="rating-comment" maxlength="300" rows="2" placeholder="O que foi bom ou o que podemos melhorar?">${esc(comment)}</textarea></label>` +
    `<div class="actions"><button type="button" class="btn quiet" id="send-rating">${stars ? 'Atualizar nota' : 'Enviar nota'}</button></div></section>`;
}

const history = stats => (stats?.attempts
  ? `<p class="sub">Seu acerto: primeira tentativa <strong>${stats.first_percent}%</strong> · melhor <strong>${stats.best_percent}%</strong> · última <strong>${stats.last_percent}%</strong> · ${stats.attempts} ${stats.attempts === 1 ? 'tentativa' : 'tentativas'}.</p>`
  : '');

// Relógio do cronômetro: m:ss (ou h:mm:ss).
export function clockText(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export const timerHtml = seconds => (seconds > 0
  ? `<p class="quiz-timer" id="quiz-timer" role="timer" aria-live="off">Tempo restante: <strong>${clockText(seconds)}</strong></p>` : '');
export const minutesLabel = minutes => `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;

// Bloco do quiz: só aparece depois de concluir o vídeo (antes disso não existe na tela).
export function quizBlockHtml({ count, completed, stats, minutes = 0 }) {
  if (!count || !completed) return '';
  const label = `${count} ${count === 1 ? 'pergunta' : 'perguntas'}`;
  const timed = minutes > 0;
  return `<section class="feedback" aria-labelledby="quiz-title"><h3 id="quiz-title">Quiz do vídeo</h3>` +
    `<p class="sub">Teste o que você aprendeu (${label}). Você pode refazer; guardamos a primeira tentativa e a melhor.` +
    `${timed ? ` Você terá <strong>${minutesLabel(minutes)}</strong> para responder depois de começar.` : ''}</p>${history(stats)}` +
    `<div class="actions"><button type="button" class="btn" id="open-quiz">${timed ? 'Começar o quiz' : stats?.attempts ? 'Refazer o quiz' : 'Responder ao quiz'}</button></div>` +
    '<div id="quiz-area"></div></section>';
}

// Formulário: uma pergunta por bloco, alternativas em rádio.
export function quizFormHtml(questions, seconds = 0) {
  return '<form id="video-quiz" class="quiz-form">' + timerHtml(seconds) + questions.map((item, index) =>
    `<fieldset class="panel"><legend>${index + 1}. ${esc(item.question)}</legend>` +
    item.options.map((option, value) => `<label><input type="radio" name="q${index}" value="${value}" required> ${esc(option)}</label>`).join('') + '</fieldset>').join('') +
    '<div class="actions"><button class="btn">Enviar respostas</button></div></form>';
}

// Resultado: percentual e quais perguntas acertou (a alternativa certa não é revelada).
export function quizResultHtml({ score, total, percent, correct, stats }) {
  return `<div class="quiz-result" role="status"><p><strong>Você acertou ${score} de ${total} (${percent}%).</strong></p>` +
    `<ul class="marks">${correct.map((hit, index) => `<li class="${hit ? 'ok' : 'no'}">${index + 1}. ${hit ? 'Acertou' : 'Errou'}</li>`).join('')}</ul>` +
    history(stats) + '<div class="actions"><button type="button" class="btn quiet" id="retry-quiz">Tentar de novo</button></div></div>';
}

// Texto do prazo para o aluno. due/today = 'AAAA-MM-DD'; done = trilha/módulo concluído (não mostra prazo).
export function dueInfo(due, today, done) {
  if (!due) return null;
  if (done) return { kind: 'done', text: '' };
  const day = iso => Math.round(Date.UTC(...iso.split('-').map((part, index) => (index === 1 ? Number(part) - 1 : Number(part)))) / 86400000);
  const left = day(due) - day(today), date = due.split('-').reverse().join('/');
  if (left < 0) return { kind: 'late', text: `Atrasado há ${-left} ${left === -1 ? 'dia' : 'dias'} (prazo era ${date})` };
  if (left === 0) return { kind: 'soon', text: `Prazo: hoje (${date})` };
  return { kind: left <= 7 ? 'soon' : 'ok', text: `Prazo: ${date} (faltam ${left} ${left === 1 ? 'dia' : 'dias'})` };
}
