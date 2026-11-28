import { canRelease } from './access.mjs';
import { importLegacy } from './migrate.mjs';
import { normalizeEmail, validEmail } from './accounts.mjs';
import { upsertUser } from './users.mjs';
import { DETAIL_COLUMNS, OVERDUE_COLUMNS, QUALITY_COLUMNS, SUMMARY_COLUMNS, buildOverdue, buildQuality, buildReport, detailRows, overdueRows, qualityRows, summaryRows, toCsv } from './report.mjs';
import { makeId, parseUserList, validateCompany, validateDeadlines, validateLesson, validateModule, validateQuestion, validateTrack, validateUser } from './validate.mjs';

const MAX_BODY = 65536;
const json = (data, status = 200) => Response.json(data, { status, headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } });
const deny = (error, status = 400) => json({ error }, status);

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

const rows = async (db, name) => (await db.collection(name).get()).docs.map(doc => ({ id: doc.id, ...doc.data() }));
const stamp = ctx => ({ updated_at: new Date().toISOString(), updated_by: ctx.user.id });

const routes = new Map();
const route = (method, path, handler) => routes.set(`${method} ${path}`, handler);

route('GET', '/api/admin/overview', async ctx => {
  const [companies, tracks, modules, users, migrated, meta] = await Promise.all([
    rows(ctx.db, 'companies'), rows(ctx.db, 'tracks'), rows(ctx.db, 'modules'), rows(ctx.db, 'accounts'), ctx.store.isMigrated(), rows(ctx.db, 'lesson_meta')
  ]);
  const durations = Object.fromEntries(meta.map(item => [item.id, item.duration]));
  return json({ migrated, companies, tracks, modules, users, durations, legacy_questions: ctx.legacyQuestionCounts ?? {} });
});

route('POST', '/api/admin/empresas', async (ctx, body) => {
  const parsed = validateCompany(body);
  if (!parsed.ok) return deny(parsed.error);
  const companies = await rows(ctx.db, 'companies');
  if (body.id !== undefined) {
    const current = companies.find(company => company.id === body.id);
    if (!current) return deny('Empresa não encontrada.', 404);
    if (parsed.value.type === 'externa') {
      const tracks = await rows(ctx.db, 'tracks');
      const internal = (current.track_ids ?? []).some(id => tracks.find(track => track.id === id)?.classification === 'interna');
      if (internal) return deny('Remova primeiro as trilhas internas liberadas a esta empresa.');
    }
    await ctx.db.collection('companies').doc(body.id).set({ ...parsed.value, ...stamp(ctx) }, { merge: true });
    ctx.store.invalidate();
    return json({ id: body.id, ...current, ...parsed.value });
  }
  const id = makeId(parsed.value.name, new Set(companies.map(company => company.id)));
  const data = { ...parsed.value, track_ids: [], created_at: new Date().toISOString(), ...stamp(ctx) };
  await ctx.db.collection('companies').doc(id).set(data);
  ctx.store.invalidate();
  return json({ id, ...data });
});

route('POST', '/api/admin/liberacoes', async (ctx, body) => {
  const companyRef = ctx.db.collection('companies').doc(String(body.company_id ?? ''));
  const company = await companyRef.get();
  if (!company.exists) return deny('Empresa não encontrada.', 404);
  const ids = [...new Set(Array.isArray(body.track_ids) ? body.track_ids.map(String) : [])];
  const tracks = new Map((await rows(ctx.db, 'tracks')).map(track => [track.id, track]));
  for (const id of ids) {
    const track = tracks.get(id);
    if (!track) return deny('Trilha não encontrada.', 404);
    if (!canRelease(track.classification, company.data().type)) {
      return deny(`A trilha "${track.title}" é interna e não pode ser liberada a uma empresa externa.`);
    }
  }
  // Esconder módulos e aulas dentro das trilhas liberadas (a empresa só vê o que não foi escondido).
  const list = value => [...new Set(Array.isArray(value) ? value.map(String) : [])];
  const hiddenModules = list(body.hidden_modules), hiddenLessons = list(body.hidden_lessons);
  const modules = (await rows(ctx.db, 'modules')).filter(module => ids.includes(module.track_id));
  const moduleIds = new Set(modules.map(module => module.id));
  const lessonIds = new Set(modules.flatMap(module => (module.lessons ?? []).map(lesson => lesson.id)));
  if (hiddenModules.some(id => !moduleIds.has(id)) || hiddenLessons.some(id => !lessonIds.has(id))) {
    return deny('Módulo ou aula inexistente nas trilhas liberadas.');
  }
  // Prazos: sem o campo, mantém os atuais (só das trilhas ainda liberadas).
  const sentDeadlines = validateDeadlines(body.deadlines, ids);
  if (!sentDeadlines.ok) return deny(sentDeadlines.error);
  const deadlines = sentDeadlines.value ?? Object.fromEntries(Object.entries(company.data().deadlines ?? {}).filter(([trackId]) => ids.includes(trackId)));
  await companyRef.set({ track_ids: ids, hidden_modules: hiddenModules, hidden_lessons: hiddenLessons, deadlines, ...stamp(ctx) }, { merge: true });
  ctx.store.invalidate();
  return json({ company_id: company.id, track_ids: ids, hidden_modules: hiddenModules, hidden_lessons: hiddenLessons, deadlines });
});

route('POST', '/api/admin/usuarios', async (ctx, body) => {
  const parsed = validateUser(body);
  if (!parsed.ok) return deny(parsed.error);
  const known = new Set((await rows(ctx.db, 'companies')).map(company => company.id));
  if (parsed.value.company_ids.some(id => !known.has(id))) return deny('Empresa inexistente.');
  try {
    const result = await upsertUser({ auth: ctx.auth, db: ctx.db }, body, ctx.user.id, { merge: body.merge === true });
    // Usuário novo recebe o e-mail para definir a senha; se o envio falhar, o cadastro vale e dá para reenviar.
    let invited = false;
    if (result.created && ctx.sendInvite) {
      try { await ctx.sendInvite(parsed.value.email); invited = true; }
      catch (error) { console.error('Convite não enviado:', error.message); }
    }
    return json({ ...result, invited });
  } catch (error) {
    // Mensagens próprias (validação, último administrador) seguem para a tela; erros do Firebase não vazam.
    if (error.code) {
      console.error('Falha do Firebase ao salvar usuário:', error.code);
      return deny('Não foi possível salvar o usuário no Firebase. Tente novamente.', 502);
    }
    return deny(error.message);
  }
});

// Cadastro em lote: cola/carrega uma lista "nome;e-mail" e a pessoa entra como usuário comum nas empresas escolhidas.
// E-mail que já existe só ganha as empresas (papel e situação ficam como estão). Perfil de administrador nunca é dado em lote.
const MAX_BULK = 100;
route('POST', '/api/admin/usuarios/lote', async (ctx, body) => {
  const ids = Array.isArray(body.company_ids) ? [...new Set(body.company_ids.map(String))] : [];
  if (!ids.length || ids.length > 50) return deny('Escolha ao menos uma empresa.');
  const known = new Set((await rows(ctx.db, 'companies')).map(company => company.id));
  if (ids.some(id => !known.has(id))) return deny('Empresa inexistente.');
  if (typeof body.text !== 'string' || !body.text.trim()) return deny('Cole a lista de pessoas (nome e e-mail, uma por linha).');
  const { rows: people, errors } = parseUserList(body.text);
  if (people.length + errors.length > MAX_BULK) return deny(`Envie no máximo ${MAX_BULK} pessoas por vez.`);
  if (ctx.rateLimit && !(await ctx.rateLimit('bulk:' + ctx.user.id, 20, 60 * 60 * 1000))) return deny('Muitos cadastros em lote. Aguarde um pouco.', 429);
  const dryRun = body.dry_run === true;

  const results = errors.map(item => ({ line: item.line, name: '', email: item.raw, status: 'erro', error: item.error }));
  const handle = async person => {
    const base = { line: person.line, name: person.name, email: person.email };
    try {
      if (dryRun) {
        let exists = true;
        try { await ctx.auth.getUserByEmail(person.email); } catch (error) { if (error.code !== 'auth/user-not-found') throw error; exists = false; }
        return { ...base, status: exists ? 'existente' : 'novo' };
      }
      const result = await upsertUser({ auth: ctx.auth, db: ctx.db }, { email: person.email, name: person.name, role: 'usuario', company_ids: ids, active: true }, ctx.user.id, { merge: true });
      let invited = false;
      if (result.created && ctx.sendInvite) {
        try { await ctx.sendInvite(person.email); invited = true; } catch (error) { console.error('Convite não enviado:', error.message); }
      }
      return { ...base, status: result.created ? 'criado' : 'atualizado', invited };
    } catch (error) {
      if (error.code) console.error('Falha do Firebase no cadastro em lote:', error.code);
      return { ...base, status: 'erro', error: error.code ? 'Não foi possível salvar no Firebase. Tente novamente.' : error.message };
    }
  };
  for (let start = 0; start < people.length; start += 10) results.push(...await Promise.all(people.slice(start, start + 10).map(handle)));
  results.sort((x, y) => x.line - y.line);
  const count = (...statuses) => results.filter(row => statuses.includes(row.status)).length;
  return json({ dry_run: dryRun, results, summary: { created: count('criado', 'novo'), updated: count('atualizado', 'existente'), errors: count('erro') } });
});

// Reemissão: o nome nos certificados é o da emissão; após corrigir o nome do perfil, o administrador o atualiza aqui.
route('POST', '/api/admin/certificados/atualizar-nome', async (ctx, body) => {
  const account = await ctx.db.collection('accounts').doc(String(body.user_id ?? '')).get();
  if (!account.exists) return deny('Usuário não encontrado.', 404);
  const name = account.data().name;
  if (!name) return deny('Este usuário não tem nome cadastrado.');
  let updated = 0;
  for (const doc of (await ctx.db.collection('learners').doc(account.id).collection('assessments').get()).docs) {
    const id = doc.data().certificate_id;
    if (!id) continue;
    await doc.ref.set({ certificate_name: name }, { merge: true });
    await ctx.db.collection('certificates').doc(id).set({ name, user_id: account.id, module_id: doc.id }, { merge: true });
    updated++;
  }
  return json({ updated });
});

route('POST', '/api/admin/convites', async (ctx, body) => {
  const email = normalizeEmail(body.email);
  if (!validEmail(email)) return deny('Informe um e-mail válido.');
  if (!(await rows(ctx.db, 'accounts')).some(account => account.email === email)) return deny('Usuário não encontrado.', 404);
  if (ctx.rateLimit && !(await ctx.rateLimit('invite:' + email, 3, 30 * 60 * 1000))) return deny('Muitos envios para este e-mail. Aguarde alguns minutos.', 429);
  try { await ctx.sendInvite(email); }
  catch (error) {
    console.error('Convite não enviado:', error.message);
    return deny('Não foi possível enviar o e-mail agora. Tente novamente.', 502);
  }
  return json({ ok: true });
});

route('POST', '/api/admin/migrar', async (ctx, body) => {
  const dryRun = Boolean(body.simular);
  const result = await importLegacy({ db: ctx.db, legacyCatalog: ctx.legacyCatalog, now: new Date().toISOString(), dryRun });
  if (!dryRun) ctx.store.invalidate();
  return json(result);
});

route('POST', '/api/admin/trilhas', async (ctx, body) => {
  const parsed = validateTrack(body);
  if (!parsed.ok) return deny(parsed.error);
  const tracks = await rows(ctx.db, 'tracks');
  if (body.id !== undefined) {
    const current = tracks.find(track => track.id === body.id);
    if (!current) return deny('Trilha não encontrada.', 404);
    if (parsed.value.classification === 'interna') {
      const companies = await rows(ctx.db, 'companies');
      const exposed = companies.some(company => company.type === 'externa' && (company.track_ids ?? []).includes(body.id));
      if (exposed) return deny('Remova primeiro a liberação desta trilha para empresas externas.');
    }
    await ctx.db.collection('tracks').doc(body.id).set({ ...parsed.value, ...stamp(ctx) }, { merge: true });
    ctx.store.invalidate();
    return json({ ...current, ...parsed.value, id: body.id });
  }
  const id = makeId(parsed.value.title, new Set(tracks.map(track => track.id)));
  const data = { ...parsed.value, created_at: new Date().toISOString(), ...stamp(ctx) };
  await ctx.db.collection('tracks').doc(id).set(data);
  ctx.store.invalidate();
  return json({ id, ...data });
});

route('POST', '/api/admin/modulos', async (ctx, body) => {
  const parsed = validateModule(body);
  if (!parsed.ok) return deny(parsed.error);
  if (parsed.value.track_id && !(await ctx.db.collection('tracks').doc(parsed.value.track_id).get()).exists) return deny('Trilha não encontrada.', 404);
  const modules = await rows(ctx.db, 'modules');
  if (body.id !== undefined) {
    const current = modules.find(module => module.id === body.id);
    if (!current) return deny('Módulo não encontrado.', 404);
    await ctx.db.collection('modules').doc(body.id).set({ ...parsed.value, ...stamp(ctx) }, { merge: true });
    ctx.store.invalidate();
    return json({ ...current, ...parsed.value, id: body.id });
  }
  const id = makeId(parsed.value.title, new Set(modules.map(module => module.id)));
  const data = { ...parsed.value, lessons: [], created_at: new Date().toISOString(), ...stamp(ctx) };
  await ctx.db.collection('modules').doc(id).set(data);
  ctx.store.invalidate();
  return json({ id, ...data });
});

// Aulas ficam dentro do documento do módulo; nunca são removidas, só desativadas.
route('POST', '/api/admin/aulas', async (ctx, body) => {
  const parsed = validateLesson(body.lesson);
  if (!parsed.ok) return deny(parsed.error);
  const ref = ctx.db.collection('modules').doc(String(body.module_id ?? ''));
  const taken = new Set((await rows(ctx.db, 'modules')).flatMap(module => (module.lessons ?? []).map(lesson => lesson.id)));
  let outcome;
  await ctx.db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) { outcome = deny('Módulo não encontrado.', 404); return; }
    const lessons = [...(snapshot.data().lessons ?? [])];
    const id = body.lesson.id;
    if (id !== undefined) {
      const index = lessons.findIndex(lesson => lesson.id === id);
      if (index < 0) { outcome = deny('Aula não encontrada.', 404); return; }
      lessons[index] = { ...lessons[index], ...parsed.value, id };
      if (parsed.value.duration === undefined && 'duration' in body.lesson) delete lessons[index].duration; // campo limpo na tela
      outcome = json(lessons[index]);
    } else {
      const lesson = { id: makeId(parsed.value.title, taken), ...parsed.value, order: parsed.value.order || lessons.length };
      lessons.push(lesson);
      outcome = json(lesson);
    }
    transaction.set(ref, { lessons, ...stamp(ctx) }, { merge: true });
  });
  if (outcome.status === 200) ctx.store.invalidate();
  return outcome;
});

// ---- Painel e relatórios ----
// Data de hoje no fuso de Brasília (AAAA-MM-DD), para comparar com os prazos.
const brasiliaToday = ctx => new Date((ctx.now ? ctx.now() : Date.now()) - 3 * 3600 * 1000).toISOString().slice(0, 10);

async function reportData(ctx, url) {
  const group = async name => (await ctx.db.collectionGroup(name).get()).docs.map(doc => ({ user_id: doc.ref.parent.parent.id, lesson_id: doc.id, module_id: doc.id, ...doc.data() }));
  const [learners, accounts, companies, tracks, modules, meta, progress, watch, assessments, ratings, quizzes] = await Promise.all([
    rows(ctx.db, 'learners'), rows(ctx.db, 'accounts'), rows(ctx.db, 'companies'), rows(ctx.db, 'tracks'), rows(ctx.db, 'modules'), rows(ctx.db, 'lesson_meta'),
    group('progress'), group('watch'), group('assessments'), group('ratings'), group('lessonquiz')
  ]);
  const durations = Object.fromEntries(meta.map(item => [item.id, item.duration]));
  const filters = { companyId: url.searchParams.get('empresa') ?? '', trackId: url.searchParams.get('trilha') ?? '' };
  return {
    companies, tracks, ...buildReport({ learners, accounts, progress, watch, assessments, companies, tracks, modules, durations, ratings, quizzes, ...filters }),
    quality: buildQuality({ modules, tracks, accounts, ratings, quizzes, ...filters }),
    overdue: buildOverdue({ accounts, companies, tracks, modules, progress, today: brasiliaToday(ctx), ...filters })
  };
}

route('GET', '/api/admin/painel', async (ctx, body, url) => {
  const data = await reportData(ctx, url);
  return json({
    users: data.users, byCompany: data.byCompany, byTrack: data.byTrack, quality: data.quality, overdue: data.overdue, details: data.details.slice(0, 5000),
    companies: data.companies.map(({ id, name }) => ({ id, name })), tracks: data.tracks.map(({ id, title }) => ({ id, title }))
  });
});

// Leve de propósito: a tela de edição chama a cada abertura, então não lê progresso, tempo assistido nem avaliações.
route('GET', '/api/admin/qualidade', async (ctx, body, url) => {
  const group = async name => (await ctx.db.collectionGroup(name).get()).docs.map(doc => ({ user_id: doc.ref.parent.parent.id, lesson_id: doc.id, ...doc.data() }));
  const [accounts, tracks, modules, ratings, quizzes] = await Promise.all([
    rows(ctx.db, 'accounts'), rows(ctx.db, 'tracks'), rows(ctx.db, 'modules'), group('ratings'), group('lessonquiz')
  ]);
  return json({ quality: buildQuality({ modules, tracks, accounts, ratings, quizzes, companyId: url.searchParams.get('empresa') ?? '', trackId: url.searchParams.get('trilha') ?? '' }) });
});

route('GET', '/api/admin/relatorio', async (ctx, body, url) => {
  const kind = url.searchParams.get('tipo');
  if (!['resumo', 'detalhe', 'qualidade', 'prazos'].includes(kind)) return deny('Tipo de relatório inválido.');
  const data = await reportData(ctx, url);
  const csv = kind === 'resumo' ? toCsv(SUMMARY_COLUMNS, summaryRows(data.users))
    : kind === 'qualidade' ? toCsv(QUALITY_COLUMNS, qualityRows(data.quality))
    : kind === 'prazos' ? toCsv(OVERDUE_COLUMNS, overdueRows(data.overdue)) : toCsv(DETAIL_COLUMNS, detailRows(data.details));
  return new Response(csv, { status: 200, headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `attachment; filename="controlla-academy-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`
  } });
});

// Perguntas da avaliação ficam dentro do documento do módulo (máx. 30).
route('POST', '/api/admin/perguntas', async (ctx, body) => {
  const parsed = validateQuestion(body.question);
  if (!parsed.ok) return deny(parsed.error);
  const ref = ctx.db.collection('modules').doc(String(body.module_id ?? ''));
  let outcome;
  await ctx.db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) { outcome = deny('Módulo não encontrado.', 404); return; }
    const questions = [...(snapshot.data().questions ?? [])];
    const id = body.question?.id;
    if (id !== undefined) {
      const index = questions.findIndex(item => item.id === id);
      if (index < 0) { outcome = deny('Pergunta não encontrada.', 404); return; }
      questions[index] = { id, ...parsed.value };
      outcome = json({ id });
    } else {
      if (questions.length >= 30) { outcome = deny('Cada módulo aceita até 30 perguntas.'); return; }
      const created = makeId(parsed.value.question, new Set(questions.map(item => item.id)));
      questions.push({ id: created, ...parsed.value });
      outcome = json({ id: created });
    }
    transaction.set(ref, { questions, ...stamp(ctx) }, { merge: true });
  });
  if (outcome.status === 200) ctx.store.invalidate();
  return outcome;
});

// Perguntas de cada vídeo (quiz) ficam dentro da aula, no documento do treinamento (máx. 10 por vídeo).
async function changeLessonQuestions(ctx, body, change) {
  const ref = ctx.db.collection('modules').doc(String(body.module_id ?? ''));
  let outcome;
  await ctx.db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) { outcome = deny('Treinamento não encontrado.', 404); return; }
    const lessons = [...(snapshot.data().lessons ?? [])];
    const index = lessons.findIndex(lesson => lesson.id === body.lesson_id);
    if (index < 0) { outcome = deny('Aula não encontrada.', 404); return; }
    const result = change([...(lessons[index].questions ?? [])]);
    if (result.error) { outcome = result.error; return; }
    lessons[index] = { ...lessons[index], questions: result.questions };
    transaction.set(ref, { lessons, ...stamp(ctx) }, { merge: true });
    outcome = json(result.body);
  });
  if (outcome.status === 200) ctx.store.invalidate();
  return outcome;
}

route('POST', '/api/admin/perguntas-video', async (ctx, body) => {
  const parsed = validateQuestion(body.question);
  if (!parsed.ok) return deny(parsed.error);
  return changeLessonQuestions(ctx, body, questions => {
    const id = body.question?.id;
    if (id !== undefined) {
      const index = questions.findIndex(item => item.id === id);
      if (index < 0) return { error: deny('Pergunta não encontrada.', 404) };
      questions[index] = { id, ...parsed.value };
      return { questions, body: { id } };
    }
    if (questions.length >= 10) return { error: deny('Cada vídeo aceita até 10 perguntas.') };
    const created = makeId(parsed.value.question, new Set(questions.map(item => item.id)));
    questions.push({ id: created, ...parsed.value });
    return { questions, body: { id: created } };
  });
});

route('POST', '/api/admin/perguntas-video/remover', async (ctx, body) => changeLessonQuestions(ctx, body, questions => {
  if (!questions.some(item => item.id === body.id)) return { error: deny('Pergunta não encontrada.', 404) };
  return { questions: questions.filter(item => item.id !== body.id), body: { id: body.id } };
}));

route('POST', '/api/admin/perguntas/remover', async (ctx, body) => {
  const ref = ctx.db.collection('modules').doc(String(body.module_id ?? ''));
  let outcome;
  await ctx.db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) { outcome = deny('Módulo não encontrado.', 404); return; }
    const questions = snapshot.data().questions ?? [];
    if (!questions.some(item => item.id === body.id)) { outcome = deny('Pergunta não encontrada.', 404); return; }
    transaction.set(ref, { questions: questions.filter(item => item.id !== body.id), ...stamp(ctx) }, { merge: true });
    outcome = json({ id: body.id });
  });
  if (outcome.status === 200) ctx.store.invalidate();
  return outcome;
});

// ctx = { db, auth, store, user, legacyCatalog, validOrigin }
export async function handleAdmin(request, url, ctx) {
  if (!ctx.user?.manager) return deny('Disponível para administradores.', 403);
  const handler = routes.get(`${request.method} ${url.pathname}`);
  if (!handler) return deny('Página indisponível.', 404);
  let body = {};
  if (request.method !== 'GET') {
    if (!ctx.validOrigin(request, url)) return deny('Origem inválida.', 403);
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return deny('Formato de solicitação inválido.', 415);
    body = await readBody(request);
    if (!body) return deny('Conteúdo inválido ou acima do limite.');
  }
  return handler(ctx, body, url);
}

