import { visibleContent } from './access.mjs';

const pct = (part, whole) => (whole ? Math.round(100 * part / whole) : 0);
const round1 = value => Math.round(value * 10) / 10;
const groupBy = (rows, key) => {
  const map = new Map();
  for (const row of rows) map.set(row[key], [...(map.get(row[key]) ?? []), row]);
  return map;
};

// Monta os relatórios do painel a partir de dados já lidos (função pura).
// Retorna { users, details, byCompany, byTrack }.
export function buildReport({
  learners = [], accounts = [], progress = [], watch = [], assessments = [], companies = [], tracks = [], modules = [],
  durations = {}, companyId = '', trackId = '', ratings = [], quizzes = []
}) {
  const companyById = new Map(companies.map(company => [company.id, company]));
  const trackById = new Map(tracks.map(track => [track.id, track]));
  const learnerById = new Map(learners.map(learner => [learner.id, learner]));
  const progressBy = groupBy(progress, 'user_id'), watchBy = groupBy(watch, 'user_id');
  const certificatesBy = groupBy(assessments.filter(item => item.certificate_id), 'user_id');
  const ratingsBy = groupBy(ratings, 'user_id'), quizBy = groupBy(quizzes, 'user_id');

  const users = [], details = [];
  const trackStats = new Map(); // trackId -> { access:Set, started:Set, completed:Set, wall }
  const stat = id => { if (!trackStats.has(id)) trackStats.set(id, { access: new Set(), started: new Set(), completed: new Set(), wall: 0 }); return trackStats.get(id); };

  for (const account of accounts) {
    if (companyId && !(account.company_ids ?? []).includes(companyId)) continue;
    const userCompanies = (account.company_ids ?? []).map(id => companyById.get(id)).filter(Boolean);
    const visible = visibleContent(userCompanies, tracks, modules);
    const lessons = [];
    for (const module of modules) {
      const content = visible.get(module.id);
      if (!content || (trackId && module.track_id !== trackId)) continue;
      for (const lesson of module.lessons ?? []) {
        if (lesson.active === false || !content.lessonVisible(lesson.id)) continue;
        lessons.push({
          id: lesson.id, title: lesson.title, type: lesson.type, duration: lesson.duration ?? durations[lesson.id] ?? 0,
          moduleId: module.id, moduleTitle: module.title, trackId: module.track_id, trackTitle: trackById.get(module.track_id)?.title ?? ''
        });
      }
    }
    const known = new Map(lessons.map(lesson => [lesson.id, lesson]));
    const done = new Map((progressBy.get(account.id) ?? []).filter(row => known.has(row.lesson_id)).map(row => [row.lesson_id, row]));
    const seen = new Map((watchBy.get(account.id) ?? []).filter(row => known.has(row.lesson_id)).map(row => [row.lesson_id, row]));
    const rated = new Map((ratingsBy.get(account.id) ?? []).filter(row => known.has(row.lesson_id)).map(row => [row.lesson_id, row]));
    const quizzed = new Map((quizBy.get(account.id) ?? []).filter(row => known.has(row.lesson_id)).map(row => [row.lesson_id, row]));

    let wall = 0, content = 0, covered = 0, totalSeconds = 0, completedCount = 0, maxRate = 0;
    for (const lesson of lessons) {
      const row = seen.get(lesson.id), duration = lesson.duration || row?.duration || 0;
      if (lesson.type === 'video' && duration) { totalSeconds += duration; covered += Math.min(duration, row?.unique_seconds ?? 0); }
      if (row) { wall += row.wall_seconds ?? 0; content += row.content_seconds ?? 0; maxRate = Math.max(maxRate, row.max_rate ?? 0); }
      if (done.get(lesson.id)?.completed_at) completedCount++;
    }
    const learner = learnerById.get(account.id);
    users.push({
      id: account.id, name: account.name ?? learner?.name ?? '', email: account.email ?? learner?.email ?? '', active: account.active !== false,
      role: account.role, companies: userCompanies.map(company => company.name).join(', '), companyIds: account.company_ids ?? [],
      firstAccess: learner?.first_access ?? null, lastAccess: learner?.last_access ?? null,
      lessonsTotal: lessons.length, lessonsAccessed: new Set([...done.keys(), ...seen.keys()]).size, lessonsCompleted: completedCount,
      completedPercent: pct(completedCount, lessons.length),
      wallSeconds: Math.round(wall), contentSeconds: Math.round(content), averageRate: wall ? Math.round(content / wall * 100) / 100 : 1, maxRate,
      coveredSeconds: Math.round(covered), totalSeconds, coveredPercent: pct(covered, totalSeconds),
      certificates: (certificatesBy.get(account.id) ?? []).length,
      quizzesTaken: quizzed.size,
      quizFirstAverage: quizzed.size ? Math.round([...quizzed.values()].reduce((sum, row) => sum + (row.first_percent ?? 0), 0) / quizzed.size) : null,
      ratingsGiven: rated.size
    });

    for (const lesson of lessons) {
      const row = seen.get(lesson.id), entry = done.get(lesson.id), rating = rated.get(lesson.id), quiz = quizzed.get(lesson.id);
      if (!row && !entry && !rating && !quiz) continue;
      const duration = lesson.duration || row?.duration || 0;
      details.push({
        userId: account.id, user: account.name ?? '', email: account.email ?? '', companies: userCompanies.map(company => company.name).join(', '),
        track: lesson.trackTitle, module: lesson.moduleTitle, lesson: lesson.title, type: lesson.type === 'video' ? 'Vídeo' : 'Material',
        status: entry?.completed_at ? 'Concluída' : 'Em andamento', openedAt: entry?.opened_at ?? null, completedAt: entry?.completed_at ?? null,
        watchedPercent: duration && row ? Math.min(100, pct(row.unique_seconds ?? 0, duration)) : null,
        wallSeconds: Math.round(row?.wall_seconds ?? 0), contentSeconds: Math.round(row?.content_seconds ?? 0),
        averageRate: row?.wall_seconds ? Math.round((row.content_seconds ?? 0) / row.wall_seconds * 100) / 100 : null, maxRate: row?.max_rate ?? null,
        stars: rating?.stars ?? null, quizFirstPercent: quiz?.first_percent ?? null, quizBestPercent: quiz?.best_percent ?? null, quizAttempts: quiz?.attempts ?? null
      });
    }

    if (account.active !== false) {
      for (const [id, items] of groupBy(lessons, 'trackId')) {
        const info = stat(id);
        info.access.add(account.id);
        if (items.some(lesson => done.has(lesson.id) || seen.has(lesson.id))) info.started.add(account.id);
        if (items.length && items.every(lesson => done.get(lesson.id)?.completed_at)) info.completed.add(account.id);
        info.wall += items.reduce((sum, lesson) => sum + (seen.get(lesson.id)?.wall_seconds ?? 0), 0);
      }
    }
  }

  const activeUsers = users.filter(user => user.active);
  const byCompany = companies.filter(company => !companyId || company.id === companyId).map(company => {
    const members = activeUsers.filter(user => user.companyIds.includes(company.id));
    const withTotal = members.filter(user => user.lessonsTotal > 0);
    return {
      id: company.id, name: company.name, type: company.type, users: members.length,
      withActivity: members.filter(user => user.lessonsAccessed > 0).length,
      averageCompletedPercent: withTotal.length ? Math.round(withTotal.reduce((sum, user) => sum + user.completedPercent, 0) / withTotal.length) : 0,
      wallSeconds: members.reduce((sum, user) => sum + user.wallSeconds, 0),
      certificates: members.reduce((sum, user) => sum + user.certificates, 0)
    };
  });
  const byTrack = tracks.filter(track => !trackId || track.id === trackId).map(track => {
    const info = trackStats.get(track.id);
    return {
      id: track.id, title: track.title, classification: track.classification,
      withAccess: info?.access.size ?? 0, started: info?.started.size ?? 0, completed: info?.completed.size ?? 0, wallSeconds: Math.round(info?.wall ?? 0)
    };
  });
  return { users, details, byCompany, byTrack };
}

// Qualidade de cada vídeo: nota média (estrelas), distribuição, comentários e acerto médio nos quizzes.
// Só entram vídeos com ao menos uma nota ou um quiz respondido; os de menor nota vêm primeiro.
export function buildQuality({ modules = [], tracks = [], accounts = [], ratings = [], quizzes = [], companyId = '', trackId = '' }) {
  const trackTitle = new Map(tracks.map(track => [track.id, track.title]));
  const people = new Map(accounts.filter(account => !companyId || (account.company_ids ?? []).includes(companyId)).map(account => [account.id, account]));
  const info = new Map();
  for (const module of modules) {
    if (module.active === false || (trackId && module.track_id !== trackId)) continue;
    for (const lesson of module.lessons ?? []) {
      if (lesson.active !== false) info.set(lesson.id, { lessonId: lesson.id, lesson: lesson.title, moduleId: module.id, module: module.title, track: trackTitle.get(module.track_id) ?? '' });
    }
  }
  const rows = new Map();
  const row = id => { if (!rows.has(id)) rows.set(id, { ...info.get(id), ratings: 0, stars: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, comments: [], quizTakers: 0, first: 0, best: 0 }); return rows.get(id); };
  for (const item of ratings) {
    if (!info.has(item.lesson_id) || !people.has(item.user_id) || !(item.stars >= 1 && item.stars <= 5)) continue;
    const target = row(item.lesson_id);
    target.ratings++; target.stars += item.stars; target.distribution[item.stars]++;
    if (item.comment) target.comments.push({ user: people.get(item.user_id).name ?? '', stars: item.stars, comment: item.comment, at: item.updated_at ?? '' });
  }
  for (const item of quizzes) {
    if (!info.has(item.lesson_id) || !people.has(item.user_id)) continue;
    const target = row(item.lesson_id);
    target.quizTakers++; target.first += item.first_percent ?? 0; target.best += item.best_percent ?? 0;
  }
  return [...rows.values()].map(target => ({
    lessonId: target.lessonId, lesson: target.lesson, moduleId: target.moduleId, module: target.module, track: target.track,
    ratings: target.ratings, average: target.ratings ? round1(target.stars / target.ratings) : null, distribution: target.distribution,
    quizTakers: target.quizTakers, quizFirstAverage: target.quizTakers ? Math.round(target.first / target.quizTakers) : null,
    quizBestAverage: target.quizTakers ? Math.round(target.best / target.quizTakers) : null,
    comments: target.comments.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5)
  })).sort((a, b) => (a.average ?? 99) - (b.average ?? 99) || b.ratings - a.ratings);
}

// ---- CSV (padrão pt-BR para planilhas: separador ";", vírgula decimal, BOM UTF-8) ----
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'number') return String(value).replace('.', ',');
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // evita execução de fórmulas ao abrir na planilha
  return /[;"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function toCsv(columns, rows) {
  const lines = [columns.map(column => csvCell(column.label)).join(';'), ...rows.map(row => columns.map(column => csvCell(row[column.key])).join(';'))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}

const dateTime = value => (value ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(value)) : '');
const minutes = seconds => round1((seconds ?? 0) / 60);

export const SUMMARY_COLUMNS = [
  { key: 'name', label: 'Usuário' }, { key: 'email', label: 'E-mail' }, { key: 'companies', label: 'Empresas' }, { key: 'status', label: 'Situação' },
  { key: 'firstAccess', label: 'Primeiro acesso' }, { key: 'lastAccess', label: 'Último acesso' },
  { key: 'lessonsTotal', label: 'Aulas liberadas' }, { key: 'lessonsAccessed', label: 'Aulas acessadas' }, { key: 'lessonsCompleted', label: 'Aulas concluídas' },
  { key: 'completedPercent', label: '% concluído' }, { key: 'wallMinutes', label: 'Tempo assistido (min)' }, { key: 'coveredMinutes', label: 'Vídeo coberto (min)' },
  { key: 'totalMinutes', label: 'Total de vídeo (min)' }, { key: 'coveredPercent', label: '% do vídeo coberto' }, { key: 'averageRate', label: 'Velocidade média (x)' },
  { key: 'maxRate', label: 'Velocidade máxima (x)' }, { key: 'certificates', label: 'Certificados' },
  { key: 'quizzesTaken', label: 'Quizzes de vídeo respondidos' }, { key: 'quizFirstAverage', label: '% acerto médio nos quizzes (1ª tentativa)' }, { key: 'ratingsGiven', label: 'Notas dadas' }
];
export const DETAIL_COLUMNS = [
  { key: 'user', label: 'Usuário' }, { key: 'email', label: 'E-mail' }, { key: 'companies', label: 'Empresas' }, { key: 'track', label: 'Trilha' },
  { key: 'module', label: 'Módulo' }, { key: 'lesson', label: 'Aula' }, { key: 'type', label: 'Tipo' }, { key: 'status', label: 'Situação' },
  { key: 'openedAt', label: 'Aberta em' }, { key: 'completedAt', label: 'Concluída em' }, { key: 'watchedPercent', label: '% do vídeo assistido' },
  { key: 'wallMinutes', label: 'Tempo assistido (min)' }, { key: 'contentMinutes', label: 'Conteúdo assistido (min)' },
  { key: 'averageRate', label: 'Velocidade média (x)' }, { key: 'maxRate', label: 'Velocidade máxima (x)' },
  { key: 'stars', label: 'Nota (estrelas)' }, { key: 'quizFirstPercent', label: 'Quiz: % acerto 1ª tentativa' }, { key: 'quizBestPercent', label: 'Quiz: melhor %' }, { key: 'quizAttempts', label: 'Quiz: tentativas' }
];
export const QUALITY_COLUMNS = [
  { key: 'module', label: 'Treinamento' }, { key: 'track', label: 'Trilha' }, { key: 'lesson', label: 'Aula' }, { key: 'ratings', label: 'Avaliações' }, { key: 'average', label: 'Nota média' },
  { key: 'd5', label: '5 estrelas' }, { key: 'd4', label: '4 estrelas' }, { key: 'd3', label: '3 estrelas' }, { key: 'd2', label: '2 estrelas' }, { key: 'd1', label: '1 estrela' },
  { key: 'quizTakers', label: 'Quiz: pessoas que responderam' }, { key: 'quizFirstAverage', label: 'Quiz: acerto médio 1ª tentativa (%)' }, { key: 'quizBestAverage', label: 'Quiz: acerto médio melhor (%)' },
  { key: 'commentsText', label: 'Comentários recentes' }
];
export const qualityRows = rows => rows.map(row => ({
  ...row, d1: row.distribution[1], d2: row.distribution[2], d3: row.distribution[3], d4: row.distribution[4], d5: row.distribution[5],
  commentsText: row.comments.map(item => `${item.user} (${item.stars}★): ${item.comment}`).join(' | ')
}));

// Prepara as linhas para exportação (datas e tempos legíveis).
export const summaryRows = users => users.map(user => ({
  ...user, status: user.active ? 'Ativo' : 'Inativo', firstAccess: dateTime(user.firstAccess), lastAccess: dateTime(user.lastAccess),
  wallMinutes: minutes(user.wallSeconds), coveredMinutes: minutes(user.coveredSeconds), totalMinutes: minutes(user.totalSeconds)
}));
export const detailRows = details => details.map(row => ({
  ...row, openedAt: dateTime(row.openedAt), completedAt: dateTime(row.completedAt), wallMinutes: minutes(row.wallSeconds), contentMinutes: minutes(row.contentSeconds)
}));

// ---- Prazos e atrasos ----
const dayNumber = iso => Math.round(Date.UTC(...iso.split('-').map((part, index) => (index === 1 ? Number(part) - 1 : Number(part)))) / 86400000);
const brDate = iso => (iso ? iso.split('-').reverse().join('/') : '');

// Quem está em dia, atrasado ou concluiu cada trilha que tem prazo. today = 'AAAA-MM-DD' (Brasília).
// Só pessoas ativas entram; o prazo de cada pessoa é o mais próximo entre as empresas que liberam a trilha.
export function buildOverdue({ accounts = [], companies = [], tracks = [], modules = [], progress = [], today, companyId = '', trackId = '' }) {
  const trackById = new Map(tracks.map(track => [track.id, track]));
  const done = groupBy(progress.filter(row => row.completed_at), 'user_id');
  const result = [];
  for (const account of accounts) {
    if (account.active === false || (companyId && !(account.company_ids ?? []).includes(companyId))) continue;
    const userCompanies = (account.company_ids ?? []).map(id => companies.find(company => company.id === id)).filter(Boolean);
    const visible = visibleContent(userCompanies, tracks, modules);
    const doneIds = new Set((done.get(account.id) ?? []).map(row => row.lesson_id));
    const perTrack = new Map();
    for (const module of modules) {
      const content = visible.get(module.id);
      if (!content?.due || (trackId && module.track_id !== trackId)) continue;
      const entry = perTrack.get(module.track_id) ?? { due: content.due, total: 0, done: 0 };
      if (content.due < entry.due) entry.due = content.due;
      for (const lesson of module.lessons ?? []) {
        if (lesson.active === false || !content.lessonVisible(lesson.id)) continue;
        entry.total++;
        if (doneIds.has(lesson.id)) entry.done++;
      }
      perTrack.set(module.track_id, entry);
    }
    for (const [id, entry] of perTrack) {
      if (!entry.total) continue;
      const days = dayNumber(today) - dayNumber(entry.due);
      const status = entry.done >= entry.total ? 'concluido' : days > 0 ? 'atrasado' : 'em-dia';
      result.push({
        userId: account.id, user: account.name ?? '', email: account.email ?? '', companies: userCompanies.map(company => company.name).join(', '),
        trackId: id, track: trackById.get(id)?.title ?? '', due: entry.due, status,
        daysLate: status === 'atrasado' ? days : 0, daysLeft: status === 'em-dia' ? -days : 0,
        done: entry.done, total: entry.total, percent: pct(entry.done, entry.total)
      });
    }
  }
  const rank = { atrasado: 0, 'em-dia': 1, concluido: 2 };
  return result.sort((a, b) => rank[a.status] - rank[b.status] || b.daysLate - a.daysLate || a.due.localeCompare(b.due) || a.user.localeCompare(b.user, 'pt-BR'));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const OVERDUE_COLUMNS = [
  { key: 'user', label: 'Usuário' }, { key: 'email', label: 'E-mail' }, { key: 'companies', label: 'Empresas' }, { key: 'track', label: 'Trilha' },
  { key: 'dueText', label: 'Prazo' }, { key: 'statusText', label: 'Situação' }, { key: 'done', label: 'Aulas concluídas' }, { key: 'total', label: 'Aulas da trilha' }, { key: 'percent', label: '% concluído' }
];
export const overdueRows = rows => rows.map(row => ({
  ...row, dueText: brDate(row.due),
  statusText: row.status === 'atrasado' ? `Atrasado há ${plural(row.daysLate, 'dia', 'dias')}` : row.status === 'concluido' ? 'Concluído' : row.daysLeft === 0 ? 'Vence hoje' : `Em dia (faltam ${plural(row.daysLeft, 'dia', 'dias')})`
}));
