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

  const match = /^\/api\/quiz-video\/([a-z0-9-]+)(\/iniciar)?$/.exec(url.pathname);
  if (!match) return deny('Página indisponível.', 404);
  const lessonId = lessonIdOf(match[1]);
  const questions = lessonId ? ctx.access.lessonQuestions?.get(lessonId) : null;
  if (!lessonId || !questions?.length) return deny(lessonId ? 'Este vídeo não tem quiz.' : 'Conteúdo indisponível.', 404);
  const starting = Boolean(match[2]);
  if (starting && !post) return deny('Página indisponível.', 404);
  const limitMinutes = Number(ctx.access.lessonMinutes?.get(lessonId) ?? 0);
  const limitSeconds = limitMinutes * 60;
  const quizRef = learner.collection('lessonquiz').doc(lessonId);
  const stats = data => ({ attempts: data?.attempts ?? 0, first_percent: data?.first_percent ?? null, best_percent: data?.best_percent ?? null, last_percent: data?.last_percent ?? null });
  // O quiz abre depois de concluir o vídeo (assistido ou marcado como concluído).
  const ready = Boolean((await learner.collection('progress').doc(lessonId).get()).data()?.completed_at);

  const publicQuestions = () => questions.map(({ question, options }) => ({ question, options }));
  if (!post) {
    // Quiz com tempo: as perguntas só saem em /iniciar, quando o relógio começa.
    return json({ lesson_id: lessonId, total: questions.length, ready, time_limit_minutes: limitMinutes, stats: stats((await quizRef.get()).data()),
      questions: ready && !limitSeconds ? publicQuestions() : [] });
  }
  if (!ready) return deny(starting ? 'Conclua o vídeo antes de iniciar o quiz.' : 'Conclua o vídeo antes de responder ao quiz.', 403);

  if (starting) {
    if (!(await ctx.rateLimit(`lessonquiz-start:${ctx.user.id}:${lessonId}`, 20, 60 * 60 * 1000))) return deny('Muitas tentativas. Aguarde um pouco.', 429);
    const startedAt = ctx.now ? ctx.now() : Date.now();
    if (limitSeconds) await ctx.db.runTransaction(async transaction => {
      const previous = (await transaction.get(quizRef)).data() ?? {};
      transaction.set(quizRef, { ...previous, attempt_started_ms: startedAt, attempt_limit_seconds: limitSeconds });
    });
    return json({ lesson_id: lessonId, seconds: limitSeconds, expires_at: limitSeconds ? startedAt + limitSeconds * 1000 : null, questions: publicQuestions() });
  }

  const body = await readBody(request);
  const answers = body?.answers;
  const blankOk = limitSeconds > 0; // com tempo, pergunta em branco conta como erro (o tempo pode acabar antes)
  if (!Array.isArray(answers) || answers.length !== questions.length ||
      answers.some((value, index) => !(blankOk && value === null) && (!Number.isInteger(value) || value < 0 || value >= questions[index].options.length))) {
    return deny('Responda a todas as perguntas.');
  }
  if (!(await ctx.rateLimit(`lessonquiz:${ctx.user.id}:${lessonId}`, 10, 60 * 60 * 1000))) return deny('Muitas tentativas. Aguarde um pouco.', 429);

  const correct = questions.map((item, index) => answers[index] === item.answer);
  const score = correct.filter(Boolean).length, total = questions.length, percent = Math.round(100 * score / total);
  let saved, refusal = null;
  await ctx.db.runTransaction(async transaction => {
    const previous = (await transaction.get(quizRef)).data();
    if (limitSeconds) {
      const started = previous?.attempt_started_ms;
      const nowMs = ctx.now ? ctx.now() : Date.now();
      if (!started) { refusal = deny('Clique em "Começar" para iniciar o quiz com tempo.', 409); return; }
      if (nowMs - started > (previous.attempt_limit_seconds ?? limitSeconds) * 1000 + 15000) {
        transaction.set(quizRef, Object.fromEntries(Object.entries(previous).filter(([key]) => !key.startsWith('attempt_'))));
        refusal = json({ error: 'O tempo para responder acabou. Comece de novo.', expired: true }, 409);
        return;
      }
    }
    saved = {
      attempts: (previous?.attempts ?? 0) + 1, total,
      first_score: previous?.first_score ?? score, first_percent: previous?.first_percent ?? percent,
      best_percent: Math.max(previous?.best_percent ?? 0, percent), last_percent: percent, last_score: score,
      first_at: previous?.first_at ?? nowIso, updated_at: nowIso
    };
    transaction.set(quizRef, saved);
  });
  if (refusal) return refusal;
  return json({ lesson_id: lessonId, score, total, percent, correct, stats: stats(saved) });
}
