import { validateRating } from './validate.mjs';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
const deny = (error, status = 400) => json({ error }, status);

async function readBody(request) {
  const text = await request.text();
  if (text.length > 4096) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

// Nota por estrelas e quiz de cada vídeo.
//   POST /api/nota                 { lesson_id, stars (1-5), comment? }
//   GET  /api/quiz-video/{aula}    perguntas (sem respostas) e situação da pessoa
//   POST /api/quiz-video/{aula}    { answers: [índice, ...] }
// ctx = { db, user, access, validOrigin, rateLimit, now? }
export async function handleFeedback(request, url, ctx) {
  const post = request.method === 'POST';
  if (post) {
    if (!ctx.validOrigin(request, url)) return deny('Origem inválida.', 403);
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return deny('Formato de solicitação inválido.', 415);
  }
  const learner = ctx.db.collection('learners').doc(ctx.user.id);
  const nowIso = new Date(ctx.now ? ctx.now() : Date.now()).toISOString();
  const lessonIdOf = id => (ctx.access.lessonIds.has(id) ? id : null);

  if (url.pathname === '/api/nota' && post) {
    const body = await readBody(request);
    if (!body) return deny('Conteúdo inválido.');
    const lessonId = lessonIdOf(String(body.lesson_id ?? ''));
    if (!lessonId) return deny('Conteúdo indisponível.', 404);
    const parsed = validateRating(body);
    if (!parsed.ok) return deny(parsed.error);
    if (!(await ctx.rateLimit('rate:' + ctx.user.id, 60, 60 * 60 * 1000))) return deny('Muitas avaliações. Aguarde um pouco.', 429);
    const ref = learner.collection('ratings').doc(lessonId);
    await ctx.db.runTransaction(async transaction => {
      const current = await transaction.get(ref);
      transaction.set(ref, { ...parsed.value, created_at: current.data()?.created_at ?? nowIso, updated_at: nowIso });
    });
    return json({ lesson_id: lessonId, ...parsed.value });
  }

  const match = /^\/api\/quiz-video\/([a-z0-9-]+)$/.exec(url.pathname);
  if (!match) return deny('Página indisponível.', 404);
  const lessonId = lessonIdOf(match[1]);
  const questions = lessonId ? ctx.access.lessonQuestions?.get(lessonId) : null;
  if (!lessonId || !questions?.length) return deny(lessonId ? 'Este vídeo não tem quiz.' : 'Conteúdo indisponível.', 404);
  const quizRef = learner.collection('lessonquiz').doc(lessonId);
  const stats = data => ({ attempts: data?.attempts ?? 0, first_percent: data?.first_percent ?? null, best_percent: data?.best_percent ?? null, last_percent: data?.last_percent ?? null });
  // O quiz abre depois de concluir o vídeo (assistido ou marcado como concluído).
  const ready = Boolean((await learner.collection('progress').doc(lessonId).get()).data()?.completed_at);

  if (!post) {
    return json({ lesson_id: lessonId, total: questions.length, ready, stats: stats((await quizRef.get()).data()),
      questions: ready ? questions.map(({ question, options }) => ({ question, options })) : [] });
  }
  if (!ready) return deny('Conclua o vídeo antes de responder ao quiz.', 403);
  const body = await readBody(request);
  const answers = body?.answers;
  if (!Array.isArray(answers) || answers.length !== questions.length ||
      answers.some((value, index) => !Number.isInteger(value) || value < 0 || value >= questions[index].options.length)) {
    return deny('Responda a todas as perguntas.');
  }
  if (!(await ctx.rateLimit(`lessonquiz:${ctx.user.id}:${lessonId}`, 10, 60 * 60 * 1000))) return deny('Muitas tentativas. Aguarde um pouco.', 429);

  const correct = questions.map((item, index) => answers[index] === item.answer);
  const score = correct.filter(Boolean).length, total = questions.length, percent = Math.round(100 * score / total);
  let saved;
  await ctx.db.runTransaction(async transaction => {
    const previous = (await transaction.get(quizRef)).data();
    saved = {
      attempts: (previous?.attempts ?? 0) + 1, total,
      first_score: previous?.first_score ?? score, first_percent: previous?.first_percent ?? percent,
      best_percent: Math.max(previous?.best_percent ?? 0, percent), last_percent: percent, last_score: score,
      first_at: previous?.first_at ?? nowIso, updated_at: nowIso
    };
    transaction.set(quizRef, saved);
  });
  return json({ lesson_id: lessonId, score, total, percent, correct, stats: stats(saved) });
}
