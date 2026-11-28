import { visibleContent } from './access.mjs';

// Armazém de conteúdo (trilhas e módulos) com cache curto.
// Contas e empresas NÃO passam por aqui: são lidas ao vivo em loadAccess.
export function createCatalogStore(db, { ttlMs = 60000, now = Date.now } = {}) {
  let cache = null, loadedAt = 0;
  const rows = snapshot => snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  return {
    async load() {
      if (cache && now() - loadedAt < ttlMs) return cache;
      const [tracks, modules, meta] = await Promise.all([db.collection('tracks').get(), db.collection('modules').get(), db.collection('lesson_meta').get()]);
      cache = { tracks: rows(tracks), modules: rows(modules), meta: new Map(meta.docs.map(doc => [doc.id, doc.data().duration])) };
      loadedAt = now();
      return cache;
    },
    invalidate() { cache = null; },
    async isMigrated() { return (await db.collection('meta').doc('migration').get()).exists; }
  };
}

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

function legacyAccess(legacyCatalog) {
  const catalog = legacyCatalog.map(group => ({ ...group, track_id: 'legacy', companies: [] }));
  return {
    legacy: true, companies: [], catalog, fullCatalog: catalog, questions: new Map(), lessonQuestions: new Map(),
    lessonIds: new Set(catalog.flatMap(group => group.lessons.map(lesson => lesson.id))),
    moduleById: new Map(catalog.map(group => [group.id, group])),
    allModules: new Map(catalog.map(group => [group.id, { id: group.id, title: group.title, track: group.track, lesson_ids: group.lessons.map(lesson => lesson.id) }]))
  };
}

// Calcula o que o usuário enxerga. user = { id, companyIds }.
export async function loadAccess(db, store, user, legacyCatalog) {
  if (!(await store.isMigrated())) return legacyAccess(legacyCatalog);
  const [{ tracks, modules, meta }, companySnapshots] = await Promise.all([
    store.load(),
    Promise.all((user.companyIds ?? []).map(id => db.collection('companies').doc(id).get()))
  ]);
  const companies = companySnapshots.filter(s => s.exists).map(s => ({ id: s.id, ...s.data() }));
  const visible = visibleContent(companies, tracks, modules);
  // A duração vem do cadastro da aula ou do que o player já relatou (lesson_meta).
  // As perguntas do vídeo ficam só no servidor; o navegador recebe apenas a quantidade (quiz_count).
  const lessonQuestions = new Map(), lessonMinutes = new Map();
  const hideQuestions = ({ questions, ...lesson }) => (questions?.length ? { ...lesson, quiz_count: questions.length } : lesson);
  const withDuration = lesson => (lesson.duration ?? meta?.get(lesson.id) ? { ...lesson, duration: lesson.duration ?? meta.get(lesson.id) } : lesson);
  const trackById = new Map(tracks.map(track => [track.id, track]));
  const catalog = modules
    .filter(module => visible.has(module.id))
    .sort((a, b) => byOrder(trackById.get(a.track_id), trackById.get(b.track_id)) || byOrder(a, b))
    .map(module => ({
      id: module.id, title: module.title, assessment_minutes: module.assessment_minutes ?? 0,
      track: trackById.get(module.track_id).title, track_id: module.track_id,
      companies: visible.get(module.id).companies, due_date: visible.get(module.id).due,
      require_watch: Boolean(trackById.get(module.track_id).require_watch),
      lessons: [...(module.lessons ?? [])].filter(lesson => lesson.active !== false && visible.get(module.id).lessonVisible(lesson.id)).sort(byOrder)
        .map(lesson => { if (lesson.questions?.length) lessonQuestions.set(lesson.id, lesson.questions); if (lesson.quiz_minutes) lessonMinutes.set(lesson.id, lesson.quiz_minutes); return hideQuestions(withDuration(lesson)); })
    }));
  const fullCatalog = [...modules]
    .sort((a, b) => byOrder(trackById.get(a.track_id) ?? {}, trackById.get(b.track_id) ?? {}) || byOrder(a, b))
    .map(module => ({
      id: module.id, title: module.title, track: trackById.get(module.track_id)?.title ?? '', track_id: module.track_id,
      companies: [], lessons: [...(module.lessons ?? [])].sort(byOrder).map(lesson => hideQuestions(withDuration(lesson)))
    }));
  return {
    legacy: false, fullCatalog, lessonQuestions, lessonMinutes,
    questions: new Map(modules.filter(module => visible.has(module.id) && module.questions?.length).map(module => [module.id, module.questions])),
    companies: companies.filter(c => c.active).map(({ id, name, type }) => ({ id, name, type })),
    catalog,
    lessonIds: new Set(catalog.flatMap(module => module.lessons.map(lesson => lesson.id))),
    moduleById: new Map(catalog.map(module => [module.id, module])),
    allModules: new Map(modules.map(module => [module.id, {
      id: module.id, title: module.title, track: trackById.get(module.track_id)?.title ?? '',
      lesson_ids: (module.lessons ?? []).map(lesson => lesson.id)
    }]))
  };
}
