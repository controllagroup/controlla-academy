import { formatDuration, watchSummary, resumeAt, pickResume } from '/watch-core.js';
import { ratingHtml, quizBlockHtml, quizFormHtml, quizResultHtml, clockText, timerHtml, minutesLabel, dueInfo, STAR_LABELS } from '/feedback.js';
const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const dialog = document.querySelector('#lesson');
const notice = document.querySelector('#notice');
const shapes = {
  home: '<path d="M3 10l9-7 9 7v10H3zM9 20v-6h6v6"/>',
  book: '<path d="M4 5h6a2 2 0 0 1 2 2v13a3 3 0 0 0-3-3H4zM20 5h-6a2 2 0 0 0-2 2v13a3 3 0 0 1 3-3h5z"/>',
  chart: '<path d="M4 4v16h16M8 15v-4m5 4V7m5 8V5"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-15a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2"/>',
  play: '<path d="m8 5 12 7-12 7z"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  file: '<path d="M6 3h8l4 4v14H6zM9 12h6m-6 4h6M14 3v5h4"/>'
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shapes[name] + '</svg>';
const tile = name => '<span class="tile">' + icon(name) + '</span>';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const status = row => row?.completed_at ? 'Concluído' : row ? 'Em andamento' : 'Não iniciado';
const statusClass = row => row?.completed_at ? 'done' : row ? 'doing' : 'todo';
const blank = message => '<p class="empty">' + esc(message) + '</p>';
const formatDate = value => value ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(value)) : '—';
const route = () => location.hash.slice(1) || 'inicio';
const menuToggle = document.querySelector('#menu-toggle');
const scrim = document.querySelector('#scrim');
const setMenu = open => {
  document.body.classList.toggle('menu-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
};
menuToggle.addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
scrim.addEventListener('click', () => setMenu(false));
nav.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false); });
addEventListener('keydown', event => { if (event.key === 'Escape') setMenu(false); });
matchMedia('(min-width:901px)').addEventListener('change', event => { if (event.matches) setMenu(false); });
let state, lessons, progress, team, currentLesson, busy = false, timer;
let quiz = null, result = null, quizRun = null, quizTimer = null;
// Cronômetro do quiz: atualiza o relógio a cada segundo e chama onZero quando o tempo acaba.
function stopQuizTimer() { clearInterval(quizTimer); quizTimer = null; }
function runQuizTimer(seconds, onZero) {
  stopQuizTimer();
  const deadline = Date.now() + seconds * 1000;
  const tick = () => {
    const left = Math.ceil((deadline - Date.now()) / 1000);
    const clock = document.querySelector('#quiz-timer strong');
    if (clock) { clock.textContent = clockText(left); clock.parentElement.classList.toggle('low', left <= 30); }
    if (left <= 0) { stopQuizTimer(); onZero(); }
  };
  quizTimer = setInterval(tick, 1000);
}
let adminBody = null, adminModule = null, watcher = null, watchByLesson = new Map(), playerSeq = 0, ratingMap = new Map(), quizMap = new Map(), draftStars = 0;
const adminPages = ['empresas', 'usuarios', 'trilhas', 'cadastro', 'liberacoes'];
async function adminHtml(page, query) {
  if (!adminModule) {
    adminModule = await import('/admin.js');
    adminModule.initAdmin({ main, api, esc, flash, refresh: async () => { await load(); await go(); }, reloadState: () => load() });
  }
  return adminModule.adminPage(page, query);
}
let filter = '', track = '', courseStatus = '', teamTrack = '', teamPerson = '', teamCompany = '';
async function api(path, body) {
  const response = await fetch('/api/' + path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a operação.');
  return data;
}
// kind 'error': fica mais tempo e em vermelho; as mensagens de sucesso somem em poucos segundos.
function flash(message, kind) {
  notice.textContent = message;
  notice.classList.toggle('error', kind === 'error');
  clearTimeout(timer);
  timer = setTimeout(() => { notice.textContent = ''; notice.classList.remove('error'); }, kind === 'error' ? 12000 : 5500);
}
function renderAccount() {
  const initials = state.user.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  document.querySelector('#account').innerHTML = '<span class="avatar">' + esc(initials) + '</span><span><strong>' + esc(state.user.name) + '</strong><small>' + (state.manager ? 'Administrador' : 'Usuário') + (state.companies.length ? ' · ' + esc(state.companies.map(company => company.name).join(', ')) : '') + '</small><form method="post" action="/logout"><button class="btn quiet">Sair</button></form></span>';
}
async function load() {
  state = await api('home');
  lessons = state.catalog.flatMap(group => group.lessons);
  progress = new Map(state.progress.map(row => [row.lesson_id, row]));
  watchByLesson = new Map(state.watch.map(row => [row.lesson_id, row]));
  ratingMap = new Map(Object.entries(state.ratings ?? {}));
  quizMap = new Map(Object.entries(state.lesson_quiz ?? {}));
  renderAccount();
}
// Hoje no fuso de Brasília (AAAA-MM-DD), para comparar com os prazos.
const todayBr = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const moduleDone = group => group.lessons.length > 0 && group.lessons.every(item => progress.get(item.id)?.completed_at);
const dueBadge = group => {
  const info = dueInfo(group.due_date, todayBr(), moduleDone(group));
  return info?.text ? '<span class="due due-' + info.kind + '">' + esc(info.text) + '</span>' : '';
};
const completed = items => items.filter(item => progress.get(item.id)?.completed_at).length;
function stat(label, value, symbol) {
  return '<div class="stat">' + tile(symbol) + '<div><strong>' + esc(value) + '</strong><small>' + esc(label) + '</small></div></div>';
}
function cardItem(group, query = '') {
  const total = group.lessons.length, done = completed(group.lessons);
  const pct = total ? Math.round(100 * done / total) : 0;
  const isDone = total > 0 && done === total;
  const isStarted = done > 0 && !isDone;
  const isCertified = state.certificates.some(c => c.module_id === group.id);
  const href = '#modulo/' + group.id + (query ? '?q=' + encodeURIComponent(query) : '');

  const statusChip = isDone
    ? (isCertified
        ? '<span class="pill done" style="font-weight:600;font-size:0.75rem;">Certificado conquistado</span>'
        : '<span class="pill done" style="font-weight:600;font-size:0.75rem;">✓ 100% Concluído</span>')
    : isStarted
      ? `<span class="pill doing" style="font-weight:600;font-size:0.75rem;">${pct}% em andamento</span>`
      : total === 0
        ? '<span class="pill todo" style="font-size:0.75rem;">Em breve</span>'
        : '<span class="pill todo" style="font-size:0.75rem;">Não iniciado</span>';

  const barColor = isDone ? 'var(--brand-mint, #2fd39a)' : isStarted ? 'var(--brand-royal, #04155d)' : '#e2e8f0';

  return `
    <a class="card course-card" href="${esc(href)}" style="display:flex;flex-direction:column;justify-content:space-between;min-height:190px;text-decoration:none;box-sizing:border-box;">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.75rem;">
          <span style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--brand-royal,#04155d);max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(group.track || 'Geral')}</span>
          ${statusChip}
        </div>
        <h3 style="margin:0 0 0.4rem 0;font-size:1.05rem;line-height:1.35;color:var(--brand-navy,#040b2d);font-weight:700;">${esc(group.title)}</h3>
        ${group.companies?.length ? `<span class="chips" style="margin-bottom:0.4rem;">${group.companies.map(name => '<em>' + esc(name) + '</em>').join('')}</span>` : ''}
        ${dueBadge(group)}
      </div>

      <div style="margin-top:1rem;padding-top:0.75rem;border-top:1px solid #f1f5f9;">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.8rem;margin-bottom:0.4rem;">
          <span style="color:var(--text-muted,#64748b);">${done} de ${total} aulas</span>
          <strong style="color:${isDone ? '#059669' : 'var(--brand-navy,#040b2d)'};">${pct}%</strong>
        </div>
        <div class="progress" style="height:6px;border-radius:99px;background:#f1f5f9;overflow:hidden;" role="progressbar" aria-label="Progresso do módulo" aria-valuenow="${done}" aria-valuemax="${total}">
          <span style="display:block;height:100%;background:${barColor};width:${pct}%;border-radius:99px;transition:width 0.3s ease;"></span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.4rem;margin-top:0.6rem;font-size:0.8rem;">
          ${group.has_assessment ? '<span style="font-size:0.72rem;color:var(--brand-royal,#04155d);font-weight:600;">Avaliação inclusa</span>' : '<span></span>'}
          <span style="color:var(--brand-royal,#04155d);font-weight:600;font-size:0.8rem;">${isDone ? 'Revisar aulas →' : isStarted ? 'Continuar aula →' : 'Começar curso →'}</span>
        </div>
      </div>
    </a>
  `;
}

function cards(groups, query = '') {
  if (!groups.length) return blank('Nenhum treinamento encontrado com os filtros selecionados.');
  const tracksInGroups = [...new Set(groups.map(g => g.track || 'Outros'))];

  if (tracksInGroups.length > 1 && !track) {
    return tracksInGroups.map(trackName => {
      const trackGroups = groups.filter(g => (g.track || 'Outros') === trackName);
      if (!trackGroups.length) return '';
      const totalLessons = trackGroups.reduce((sum, g) => sum + g.lessons.length, 0);
      const doneLessons = trackGroups.reduce((sum, g) => sum + completed(g.lessons), 0);
      const trackPct = totalLessons ? Math.round(100 * doneLessons / totalLessons) : 0;

      return `
        <div class="track-catalog-section" style="margin-bottom:2rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;padding:0.75rem 1rem;background:rgba(4,21,93,0.03);border-radius:10px;border-left:4px solid var(--brand-royal,#04155d);margin-bottom:1rem;">
            <div style="display:flex;align-items:center;gap:0.75rem;">
              <span class="tile" style="width:32px;height:32px;font-size:0.9rem;">${icon('book')}</span>
              <div>
                <h3 style="margin:0;font-size:1.1rem;color:var(--brand-navy,#040b2d);">${esc(trackName)}</h3>
                <small style="color:var(--text-muted,#64748b);">${trackGroups.length} ${trackGroups.length === 1 ? 'curso' : 'cursos'} · ${doneLessons} de ${totalLessons} aulas concluídas</small>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:0.6rem;">
              <div class="progress" style="width:90px;height:6px;" role="progressbar" aria-valuenow="${doneLessons}" aria-valuemax="${totalLessons}"><span style="width:${trackPct}%;"></span></div>
              <span style="font-weight:700;font-size:0.85rem;color:var(--brand-navy,#040b2d);">${trackPct}%</span>
            </div>
          </div>
          <div class="grid">${trackGroups.map(g => cardItem(g, query)).join('')}</div>
        </div>
      `;
    }).join('');
  }

  return `<div class="grid">${groups.map(g => cardItem(g, query)).join('')}</div>`;
}

function statusFiltersHtml(activeStatus) {
  const allGroups = state.catalog;
  const total = allGroups.length;
  const inProgress = allGroups.filter(g => { const d = completed(g.lessons); return d > 0 && d < g.lessons.length; }).length;
  const done = allGroups.filter(g => g.lessons.length > 0 && completed(g.lessons) === g.lessons.length).length;
  const todo = allGroups.filter(g => completed(g.lessons) === 0).length;

  const btn = (key, label, count) => `
    <button type="button" class="pill-filter ${activeStatus === key ? 'active' : ''}" data-course-status="${key}">
      ${label} <span>${count}</span>
    </button>
  `;

  return `
    <div class="course-status-filters">
      ${btn('', 'Todos os cursos', total)}
      ${btn('andamento', 'Em andamento', inProgress)}
      ${btn('nao_iniciado', 'Não iniciados', todo)}
      ${btn('concluido', 'Concluídos', done)}
    </div>
  `;
}

function rowWatch(item) {
  const row = watchByLesson.get(item.id), total = item.duration || row?.duration;
  if (!row || !total) return total ? ' · ' + formatDuration(total) : '';
  return ' · ' + Math.min(100, Math.round(100 * row.unique_seconds / total)) + '% assistido';
}
function rows(items) {
  return '<div class="rows">' + items.map(item => '<button class="row" data-lesson="' + esc(item.id) + '">' + tile(item.type === 'video' ? 'play' : 'file') + '<span><strong>' + esc(item.title) + '</strong><small>' + (item.type === 'video' ? 'Vídeo' + rowWatch(item) : 'Material de apoio') + '</small></span><span class="pill ' + statusClass(progress.get(item.id)) + '">' + status(progress.get(item.id)) + '</span></button>').join('') + '</div>';
}
function filtered() {
  const norm = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
  const q = norm(filter.trim());
  return state.catalog.filter(group => {
    const matchTrack = !track || track === group.track;
    const matchText = !q || norm(group.title).includes(q) || group.lessons.some(item => norm(item.title + ' ' + item.description).includes(q));
    if (!matchTrack || !matchText) return false;
    if (!courseStatus) return true;
    const total = group.lessons.length, done = completed(group.lessons);
    if (courseStatus === 'concluido') return total > 0 && done === total;
    if (courseStatus === 'andamento') return done > 0 && done < total;
    if (courseStatus === 'nao_iniciado') return done === 0;
    return true;
  });
}
function catalogSection() {
  if (!state.catalog.length) return '<section class="section"><h2>Módulos de treinamento</h2>' + blank('Você ainda não tem trilhas liberadas. Fale com a Controlla.') + '</section>';
  return `
    <section class="section">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-bottom:1rem;">
        <div>
          <h2 style="margin:0;">Módulos de treinamento</h2>
          <p class="sub" style="margin:0.25rem 0 0 0;">Cursos e conteúdos disponíveis nas suas trilhas de conhecimento.</p>
        </div>
      </div>
      <div id="course-status-filters">${statusFiltersHtml(courseStatus)}</div>
      <div class="toolbar" style="margin-bottom:1.5rem;">
        <input id="filter" class="search" type="search" aria-label="Buscar módulos e aulas" placeholder="Buscar por título ou conteúdo..." value="${esc(filter)}">
        <select id="track" aria-label="Filtrar por trilha">
          <option value="">Todas as trilhas</option>
          ${[...new Set(state.catalog.map(group => group.track))].map(value => '<option value="' + esc(value) + '" ' + (track === value ? 'selected' : '') + '>' + esc(value) + '</option>').join('')}
        </select>
      </div>
      <div id="cards">${cards(filtered(), filter.trim())}</div>
    </section>
  `;
}
function updateCards() {
  const grid = document.querySelector('#cards');
  if (!grid) return;
  const groups = filtered();
  grid.innerHTML = groups.length ? cards(groups, filter.trim()) : blank('Nenhum módulo encontrado com os filtros selecionados.');
  const filterWrap = document.querySelector('#course-status-filters');
  if (filterWrap) filterWrap.innerHTML = statusFiltersHtml(courseStatus);
}
function home() {
  const latest = [...progress.values()].filter(row => !row.completed_at).sort((a, b) => b.opened_at.localeCompare(a.opened_at))[0];
  const next = lessons.find(item => item.id === latest?.lesson_id) || lessons.find(item => !progress.get(item.id)?.completed_at);
  const activeModule = state.catalog.find(g => g.lessons.some(l => l.id === next?.id));

  const totalLessons = lessons.length;
  const doneLessons = completed(lessons);
  const globalPct = totalLessons ? Math.round(100 * doneLessons / totalLessons) : 0;

  // Cursos em andamento (que o aluno começou mas não terminou)
  const inProgressModules = state.catalog.filter(g => {
    const d = completed(g.lessons);
    return d > 0 && d < g.lessons.length;
  });

  // Trilhas liberadas para o aluno
  const tracksList = [...new Set(state.catalog.map(g => g.track).filter(Boolean))];

  const continueCard = next && activeModule ? `
    <div class="panel continue-card" style="background:#ffffff;border:1px solid rgba(255,255,255,0.4);border-left:5px solid var(--brand-mint,#2fd39a);box-shadow:0 12px 30px -8px rgba(0,0,0,0.25);padding:1.35rem 1.6rem;margin-top:1.25rem;border-radius:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;">
        <div>
          <span style="display:inline-block;font-size:0.75rem;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--brand-royal,#04155d);background:#e0e7ff;padding:0.2rem 0.6rem;border-radius:6px;margin-bottom:0.35rem;">Continue seu treinamento · ${esc(activeModule.title)}</span>
          <h2 style="margin:0.25rem 0 0.35rem 0;font-size:1.25rem;color:var(--brand-navy,#040b2d);font-weight:700;">${esc(next.title)}</h2>
          <small style="color:var(--text-muted,#64748b);font-size:0.85rem;">${activeModule.track ? `Trilha: ${esc(activeModule.track)} · ` : ''}${completed(activeModule.lessons)} de ${activeModule.lessons.length} aulas concluídas</small>
        </div>
        <div>
          <button class="btn" data-lesson="${esc(next.id)}" style="box-shadow:0 4px 14px rgba(4,21,93,0.3);">${icon('play')}Assistir agora</button>
        </div>
      </div>
    </div>
  ` : '';

  const heroSection = `
    <section class="hero">
      <div>
        <span class="eyebrow">Treinamento Corporativo</span>
        <h1>Controlla Academy</h1>
        <p>Aprenda no seu ritmo e acompanhe seu progresso nas trilhas liberadas para você.</p>
        ${!next && doneLessons === totalLessons && totalLessons > 0
          ? '<span class="pill done" style="font-size:0.95rem;padding:0.4rem 0.9rem;">Todos os treinamentos foram concluídos! Parabéns!</span>'
          : ''}
        ${continueCard}
      </div>
    </section>
  `;

  const statsSection = `
    <div class="stats">
      ${stat('Trilhas liberadas', tracksList.length, 'book')}
      ${stat('Treinamentos', state.catalog.length, 'file')}
      ${stat('Vídeos disponíveis', lessons.filter(item => item.type === 'video').length, 'play')}
      ${stat('Aulas concluídas', `${doneLessons} de ${totalLessons} (${globalPct}%)`, 'check')}
    </div>
  `;

  // Seção de cursos em andamento (se houver)
  const inProgressSection = inProgressModules.length ? `
    <section class="panel section" style="margin-bottom:2rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-bottom:1rem;">
        <div>
          <h2 style="margin:0;">Cursos em andamento</h2>
          <p class="sub" style="margin:0.25rem 0 0 0;">Treinamentos que você já iniciou e estão prontos para continuar.</p>
        </div>
        <span class="pill doing" style="font-weight:600;">${inProgressModules.length} em andamento</span>
      </div>
      <div class="grid">${inProgressModules.map(g => cardItem(g)).join('')}</div>
    </section>
  ` : '';

  // Visão geral das Trilhas na tela inicial
  const tracksOverviewSection = tracksList.length > 1 ? `
    <section class="panel section" style="margin-bottom:2rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-bottom:1rem;">
        <div>
          <h2 style="margin:0;">Suas trilhas de aprendizagem</h2>
          <p class="sub" style="margin:0.25rem 0 0 0;">Caminhos temáticos estruturados para a sua evolução.</p>
        </div>
        <a class="btn quiet" href="#catalogo">Ver todas as aulas →</a>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:1rem;">
        ${tracksList.map(tName => {
          const tModules = state.catalog.filter(g => g.track === tName);
          const tTotalLessons = tModules.reduce((s, g) => s + g.lessons.length, 0);
          const tDoneLessons = tModules.reduce((s, g) => s + completed(g.lessons), 0);
          const tPct = tTotalLessons ? Math.round(100 * tDoneLessons / tTotalLessons) : 0;
          return `
            <a href="#catalogo" data-track-card="${esc(tName)}" class="card" style="text-decoration:none;padding:1.35rem;border-radius:14px;display:flex;flex-direction:column;justify-content:space-between;min-height:140px;background:#ffffff;border:1px solid var(--line);box-shadow:var(--shadow-sm);">
              <div>
                <span class="pill" style="background:#e0f2fe;color:#0369a1;font-size:0.75rem;font-weight:600;margin-bottom:0.5rem;">Trilha</span>
                <h3 style="margin:0.4rem 0 0.25rem 0;font-size:1.15rem;color:var(--brand-navy,#040b2d);font-weight:700;">${esc(tName)}</h3>
                <small style="color:var(--text-muted,#64748b);">${tModules.length} ${tModules.length === 1 ? 'curso' : 'cursos'} · ${tTotalLessons} aulas</small>
              </div>
              <div style="margin-top:0.85rem;">
                <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.8rem;margin-bottom:0.35rem;">
                  <span style="color:var(--text-muted,#64748b);">${tDoneLessons}/${tTotalLessons} concluídas</span>
                  <strong style="color:var(--brand-navy,#040b2d);">${tPct}%</strong>
                </div>
                <div class="progress" style="height:6px;border-radius:99px;"><span style="width:${tPct}%;"></span></div>
              </div>
            </a>
          `;
        }).join('')}
      </div>
    </section>
  ` : '';

  // Banner compacto de atalho para o catálogo completo
  const catalogTeaser = `
    <section class="panel section" style="background:#ffffff;border:1px solid var(--line);box-shadow:var(--shadow-sm);padding:1.75rem 1.5rem;border-radius:14px;text-align:center;">
      <h2 style="margin:0 0 0.5rem 0;color:var(--brand-navy,#040b2d);">Catálogo completo de treinamentos</h2>
      <p class="sub" style="margin:0 0 1.25rem 0;max-width:600px;margin-left:auto;margin-right:auto;color:var(--text-muted,#64748b);">
        Acesse todos os ${state.catalog.length} módulos liberados, filtre por trilha e explore materiais complementares.
      </p>
      <div style="display:flex;justify-content:center;gap:0.75rem;flex-wrap:wrap;">
        <a class="btn" href="#catalogo">Abrir catálogo completo (${state.catalog.length} cursos)</a>
        <a class="btn quiet" href="#progresso">Ver meu progresso detalhado</a>
      </div>
    </section>
  `;

  const pendingDue = state.catalog.filter(group => group.due_date && !moduleDone(group))
    .map(group => ({ group, info: dueInfo(group.due_date, todayBr(), false) })).sort((a, b) => a.group.due_date.localeCompare(b.group.due_date));
  const lateCount = pendingDue.filter(item => item.info.kind === 'late').length;
  const dueBanner = pendingDue.length ? `<section class="panel section ${lateCount ? 'alert' : ''}"><h2>${lateCount ? `Você tem ${lateCount} ${lateCount === 1 ? 'treinamento atrasado' : 'treinamentos atrasados'}` : 'Prazos dos seus treinamentos'}</h2><div class="rows">${pendingDue.slice(0, 5).map(({ group, info }) => `<a class="row" href="#modulo/${esc(group.id)}"><span><strong>${esc(group.title)}</strong><small>${esc(info.text)}</small></span><span class="pill ${info.kind === 'late' ? 'off' : 'doing'}">${info.kind === 'late' ? 'Atrasado' : 'No prazo'}</span></a>`).join('')}</div></section>` : '';
  return heroSection + dueBanner + statsSection + inProgressSection + tracksOverviewSection + catalogTeaser;
}
function allVideosDone(group) {
  const videos = group.lessons.filter(item => item.type === 'video');
  return videos.length > 0 && videos.every(item => progress.get(item.id)?.completed_at);
}
function modulePage(id, query) {
  const group = state.catalog.find(item => item.id === id);
  if (!group) return blank('Módulo indisponível.');
  const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const matches = query && !normalize(group.title).includes(normalize(query)) ? group.lessons.filter(item => normalize(item.title + ' ' + item.description).includes(normalize(query))) : [];
  const total = group.lessons.length, done = completed(group.lessons), pct = total ? Math.round(100 * done / total) : 0;
  const next = group.lessons.find(item => !progress.get(item.id)?.completed_at);
  const isCertified = state.certificates.some(c => c.module_id === id);

  const heroCard = `
    <div class="panel module-hero" style="background:linear-gradient(135deg, rgba(4,11,45,0.03) 0%, rgba(4,21,93,0.06) 100%);border-left:4px solid var(--brand-mint,#2fd39a);padding:1.5rem;margin:1rem 0 1.5rem 0;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:1rem;">
        <div>
          <span class="eyebrow" style="color:var(--brand-royal,#04155d);font-weight:700;font-size:0.8rem;text-transform:uppercase;">Trilha: ${esc(group.track || 'Geral')}</span>
          <h1 class="page-title" style="margin:0.25rem 0 0.5rem 0;font-size:1.75rem;">${esc(group.title)}</h1>
          <p class="sub" style="margin:0 0 0.5rem 0;">${done} de ${total} conteúdos concluídos (${pct}%)</p>
          ${dueBadge(group)}
          <div class="progress" style="height:8px;max-width:320px;margin-bottom:1rem;" role="progressbar" aria-valuenow="${done}" aria-valuemax="${total}"><span style="width:${pct}%"></span></div>
        </div>
        <div>
          ${isCertified
      ? `<a class="btn" href="/api/certificados/${esc(id)}" target="_blank" rel="noopener">${icon('check')}Abrir certificado</a>`
      : next
        ? `<button class="btn" data-lesson="${esc(next.id)}">${icon('play')}${done ? 'Continuar treinamento' : 'Começar treinamento'}</button>`
        : group.has_assessment
          ? `<a class="btn" href="#avaliacao/${esc(group.id)}">${icon('check')}Fazer avaliação</a>`
          : '<span class="pill done">Módulo concluído</span>'
    }
        </div>
      </div>
      <div class="stats" style="margin-top:1.25rem;margin-bottom:0;">
        ${stat('Vídeos concluídos', `${group.lessons.filter(l => l.type === 'video' && progress.get(l.id)?.completed_at).length} de ${group.lessons.filter(l => l.type === 'video').length}`, 'play')}
        ${stat('Materiais de apoio', group.lessons.filter(l => l.type !== 'video').length, 'file')}
        ${stat('Aproveitamento', pct + '%', 'chart')}
      </div>
    </div>
  `;

  return '<a class="btn quiet" href="#catalogo">← Todos os módulos</a>' +
    heroCard +
    '<section class="section">' +
    (matches.length ? '<h2 class="section">Resultados da busca</h2>' + rows(matches) + '<h2 class="section">Todas as aulas do módulo</h2>' : '<h2 class="section">Aulas e conteúdos</h2>') +
    rows(group.lessons) +
    '</section>' +
    (group.has_assessment && (isCertified || allVideosDone(group))
      ? `<section class="panel section" style="margin-top:2rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;">
            <div>
              <h2 style="margin:0 0 0.5rem 0;">Avaliação de aproveitamento</h2>
              <p class="sub" style="margin:0;">Responda às ${group.question_count} perguntas. Com 80% de acertos você recebe seu certificado oficial.${group.assessment_minutes ? ` Você terá <strong>${minutesLabel(group.assessment_minutes)}</strong> para responder depois de começar.` : ''}</p>
            </div>
            <div>
              ${isCertified
        ? `<a class="btn" href="/api/certificados/${esc(id)}" target="_blank" rel="noopener">${icon('check')}Ver certificado</a>`
        : `<a class="btn" href="#avaliacao/${esc(group.id)}">Abrir avaliação</a>`
      }
            </div>
          </div>
        </section>`
      : '');
}
function quizPage(id) {
  const group = state.catalog.find(item => item.id === id);
  if (!group) return blank('Módulo indisponível.');
  const start = '<a class="btn quiet" href="#modulo/' + id + '">Voltar ao módulo</a><section class="section"><h1 class="page-title">Avaliação do módulo</h1><p class="sub">' + esc(group.title) + '</p>';
  if (!quiz) return start + '<p class="sub" role="status">Carregando avaliação…</p></section>';
  const score = result ? '<p class="assessment-result" role="status">' + (result.passed ? 'Aprovado' : 'Tente novamente') + ' · ' + result.score + ' de ' + result.total + ' acertos (' + Math.round(100 * result.score / result.total) + '%)</p>' : '';
  if (quiz.unavailable) return start + '<p class="sub">Este módulo ainda não tem avaliação.</p></section>';
  if (quiz.certified) return start + score + '<p class="sub">Seu certificado de aproveitamento está disponível.</p><div class="actions"><a class="btn" href="/api/certificados/' + id + '" target="_blank" rel="noopener">Abrir certificado</a></div></section>';
  if (!quiz.ready) return start + '<p class="sub">Marque todos os vídeos do módulo como concluídos para liberar a avaliação.</p></section>';
  const timed = (quiz.time_limit_minutes || 0) > 0;
  if (timed && !quizRun) return start + score + '<p class="sub">A avaliação tem <strong>' + minutesLabel(quiz.time_limit_minutes) + '</strong> para responder, contados a partir do clique em "Começar". Se o tempo acabar, as respostas marcadas até ali são enviadas.</p><div class="actions"><button class="btn" id="start-assessment" data-module="' + id + '">Começar a avaliação</button></div></section>';
  const questions = timed ? quizRun.questions : quiz.questions;
  return start + score + '<p class="sub">Selecione uma alternativa por pergunta. A aprovação exige pelo menos 80% de acertos.</p><form class="quiz-form" id="quiz-form" data-module="' + id + '">' + (timed ? timerHtml(quizRun.seconds) : '') + questions.map((item, index) => '<fieldset class="panel"><legend>' + esc((index + 1) + '. ' + item.question) + '</legend>' + item.options.map((option, value) => '<label><input type="radio" name="q' + index + '" value="' + value + '" required> ' + esc(option) + '</label>').join('') + '</fieldset>').join('') + '<button class="btn">Enviar respostas</button></form></section>';
}
function historySection() {
  if (!state.history?.length) return '';
  return '<section class="section"><h2>Histórico de conteúdos ocultados</h2><p class="sub">Você acessou estes módulos, mas eles não estão mais liberados. Seu progresso fica guardado.</p><div class="rows">' + state.history.map(item => '<div class="row">' + tile('book') + '<span><strong>' + esc(item.title) + '</strong><small>' + esc(item.track) + ' · ' + item.lessons_completed + ' de ' + item.lessons_total + ' aulas concluídas' + (item.best_score !== null ? ' · melhor nota ' + item.best_score + ' de ' + item.best_total : '') + '</small></span></div>').join('') + '</div></section>';
}
function watchStats() {
  const summary = watchSummary(lessons, state.watch);
  if (!summary.wall && !summary.totalSeconds) return '';
  return '<div class="stats">' + stat('Tempo assistido', formatDuration(summary.wall), 'play') + stat('Vídeo coberto', summary.coveredPercent + '% (' + formatDuration(summary.coveredSeconds) + ' de ' + formatDuration(summary.totalSeconds) + ')', 'check') + stat('Velocidade média', summary.averageRate + 'x', 'chart') + '</div>';
}
function quizResultsSection() {
  const rows = lessons.filter(item => quizMap.get(item.id)?.attempts).map(item => {
    const stats = quizMap.get(item.id);
    return '<div class="row">' + tile('check') + '<span><strong>' + esc(item.title) + '</strong><small>Primeira tentativa ' + stats.first_percent + '% · melhor ' + stats.best_percent + '% · ' + stats.attempts + ' ' + (stats.attempts === 1 ? 'tentativa' : 'tentativas') + '</small></span><span class="pill">' + stats.last_percent + '% na última</span></div>';
  });
  return rows.length ? '<section class="section"><h2>Meus resultados nos quizzes dos vídeos</h2><div class="rows">' + rows.join('') + '</div></section>' : '';
}
function myProgress() {
  const recent = [...progress.values()].sort((a, b) => b.opened_at.localeCompare(a.opened_at)).map(row => lessons.find(item => item.id === row.lesson_id)).filter(Boolean);
  const totalLessons = lessons.length;
  const doneLessons = completed(lessons);
  const totalModules = state.catalog.length;
  const doneModules = state.catalog.filter(group => completed(group.lessons) === group.lessons.length).length;
  const globalPct = totalLessons ? Math.round(100 * doneLessons / totalLessons) : 0;
  const nextLesson = pickResume(lessons, progress);
  const firstName = (state.user.name || 'Aluno').split(/\s+/)[0];
  const summary = watchSummary(lessons, state.watch);

  const heroCard = `
    <div class="panel module-hero" style="background:linear-gradient(135deg, rgba(4,11,45,0.03) 0%, rgba(4,21,93,0.07) 100%);border-left:4px solid var(--brand-mint,#2fd39a);padding:1.5rem;margin-bottom:1.5rem;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:1.25rem;">
        <div style="display:flex;align-items:center;gap:1rem;">
          <span class="avatar" style="width:54px;height:54px;font-size:1.25rem;flex-shrink:0;">${esc(state.user.name.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase())}</span>
          <div>
            <span class="eyebrow" style="color:var(--brand-royal,#04155d);font-weight:700;font-size:0.8rem;text-transform:uppercase;">Trilhas de Aprendizagem</span>
            <h1 class="page-title" style="margin:0.25rem 0 0.35rem 0;font-size:1.65rem;">Olá, ${esc(firstName)}!</h1>
            <p class="sub" style="margin:0;">Você já concluiu <strong>${doneLessons} de ${totalLessons}</strong> conteúdos disponíveis (${globalPct}% de aproveitamento geral).</p>
          </div>
        </div>
        <div>
          ${nextLesson
      ? `<button class="btn" data-lesson="${esc(nextLesson.id)}">${icon('play')}Continuar de onde parou</button>`
      : '<span class="pill done" style="font-size:0.9rem;padding:0.4rem 0.8rem;">Parabéns! Todos os cursos concluídos</span>'
    }
        </div>
      </div>
      <div style="margin-top:1.25rem;">
        <div class="progress" style="height:8px;max-width:100%;margin-bottom:0.5rem;" role="progressbar" aria-valuenow="${doneLessons}" aria-valuemax="${totalLessons}">
          <span style="width:${globalPct}%"></span>
        </div>
      </div>
      <div class="stats" style="margin-top:1.25rem;margin-bottom:0;">
        ${stat('Conteúdos concluídos', `${doneLessons} de ${totalLessons}`, 'check')}
        ${stat('Horas de estudo', summary.wall ? formatDuration(summary.wall) : '—', 'play')}
        ${stat('Módulos finalizados', `${doneModules} de ${totalModules}`, 'book')}
        ${stat('Certificados conquistados', state.certificates.length, 'file')}
        ${stat('Velocidade média', `${summary.averageRate}x`, 'chart')}
      </div>
    </div>
  `;

  const certificatesSection = `
    <section class="panel section">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-bottom:1rem;">
        <div>
          <h2 style="margin:0;">Meus certificados</h2>
          <p class="sub" style="margin:0.25rem 0 0 0;">Comprovações oficiais de conclusão emitidas pela Controlla Academy.</p>
        </div>
        <span class="pill done">${state.certificates.length} conquistado(s)</span>
      </div>
      ${state.certificates.length
      ? `<div class="rows">
            ${state.certificates.map(item => `
              <a class="row" href="/api/certificados/${esc(item.module_id)}" target="_blank" rel="noopener">
                ${tile('check')}
                <span>
                  <strong>${esc(item.title)}</strong>
                  <small>${esc(item.track)} · Aproveitamento ${item.certified_percent}% · Emitido em ${formatDate(item.certified_at)}</small>
                </span>
                <span class="pill done">Abrir certificado oficial</span>
              </a>
            `).join('')}
          </div>`
      : blank('Seus certificados aparecerão aqui assim que você for aprovado em uma avaliação de módulo (mínimo de 80% de acertos).')
    }
    </section>
  `;

  return `
    ${heroCard}
    <section class="panel section">
      <h2 style="margin:0 0 0.5rem 0;">Atividade recente</h2>
      <p class="sub" style="margin:0 0 1rem 0;">Aulas e conteúdos acessados recentemente no seu portal.</p>
      ${recent.length ? rows(recent) : blank('Suas aulas e materiais acessados aparecerão aqui conforme você avança nos treinamentos.')}
    </section>
    ${certificatesSection}
    ${quizResultsSection()}
    ${historySection()}
    <section class="panel section">
      <h2 style="margin:0 0 0.5rem 0;">Progresso detalhado por módulo</h2>
      <p class="sub" style="margin:0 0 1rem 0;">Selecione um módulo para revisar as aulas ou realizar a avaliação.</p>
      <div class="grid section">${cards(state.catalog)}</div>
    </section>
  `;
}
function profilePage() {
  const companyNames = state.companies.map(company => company.name).join(', ');
  const initials = (state.user.name || '').split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'U';
  const roleLabelText = state.manager ? 'Administrador' : 'Aluno';
  const certifiedCount = state.certificates.length;
  const modulesCount = state.catalog.filter(group => completed(group.lessons) === group.lessons.length).length;

  const profileHero = `
    <div class="panel module-hero" style="background:linear-gradient(135deg, rgba(4,11,45,0.03) 0%, rgba(4,21,93,0.07) 100%);border-left:4px solid var(--brand-mint,#2fd39a);padding:1.5rem;margin-bottom:1.5rem;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:1.25rem;">
        <div style="display:flex;align-items:center;gap:1rem;">
          <span class="avatar" style="width:60px;height:60px;font-size:1.4rem;flex-shrink:0;">${esc(initials)}</span>
          <div>
            <span class="eyebrow" style="color:var(--brand-royal,#04155d);font-weight:700;font-size:0.8rem;text-transform:uppercase;">Configurações do Aluno</span>
            <h1 class="page-title" style="margin:0.25rem 0 0.35rem 0;font-size:1.75rem;">${esc(state.user.name)}</h1>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;margin-top:0.4rem;">
              <span class="pill ${state.manager ? 'doing' : 'done'}" style="${state.manager ? 'background:#04155d;color:#fff;' : ''}">${roleLabelText}</span>
              ${companyNames ? `<span class="pill" style="background:#f1f5f9;color:#334155;">${esc(companyNames)}</span>` : ''}
              <span class="pill done">Conta ativa</span>
            </div>
          </div>
        </div>
      </div>
      <div class="stats" style="margin-top:1.25rem;margin-bottom:0;">
        ${stat('Certificados emitidos', certifiedCount, 'file')}
        ${stat('Módulos concluídos', modulesCount, 'book')}
        ${stat('Aulas completadas', completed(lessons), 'check')}
      </div>
    </div>
  `;

  return `
    ${profileHero}
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(340px, 1fr));gap:1.5rem;align-items:start;">
      <section class="panel section" style="margin:0;">
        <h2 style="margin:0 0 0.5rem 0;">Dados pessoais</h2>
        <p class="sub" style="margin:0 0 1.25rem 0;">Mantenha seu nome atualizado para emissão correta dos seus certificados oficiais.</p>
        <form class="admin-form" id="profile-form">
          <label>Nome completo (como sairá nos certificados)
            <input name="name" required minlength="2" maxlength="200" autocomplete="name" placeholder="Seu nome completo" value="${esc(state.user.name)}">
          </label>
          <label>E-mail de acesso (definido pela administração)
            <input value="${esc(state.user.email)}" readonly style="background:#f8fafc;cursor:not-allowed;">
          </label>
          ${companyNames ? `<label>Empresas vinculadas<input value="${esc(companyNames)}" readonly style="background:#f8fafc;cursor:not-allowed;"></label>` : ''}
          <div style="background:rgba(4,21,93,0.04);border-radius:8px;padding:0.75rem 1rem;border-left:3px solid var(--brand-royal,#04155d);margin:0.5rem 0 1rem 0;">
            <p class="sub" style="margin:0;font-size:0.8rem;line-height:1.45;color:var(--text-muted,#475569);">
              <strong>Importante:</strong> Os certificados são emitidos com o nome cadastrado no momento da aprovação. Atualize seu nome antes de realizar as avaliações.
            </p>
          </div>
          <div class="actions">
            <button class="btn">Salvar dados pessoais</button>
          </div>
        </form>
      </section>

      <section class="panel section" style="margin:0;">
        <h2 style="margin:0 0 0.5rem 0;">Segurança e senha</h2>
        <p class="sub" style="margin:0 0 1.25rem 0;">Altere sua senha de acesso ao portal para manter sua conta protegida.</p>
        <form class="admin-form" id="password-form">
          <input class="vh" type="text" name="username" autocomplete="username" tabindex="-1" aria-hidden="true" value="${esc(state.user.email)}">
          <label>Senha atual
            <input type="password" name="current_password" autocomplete="current-password" required maxlength="256" placeholder="Digite sua senha atual">
          </label>
          <label>Nova senha (mínimo de 8 caracteres)
            <input type="password" name="new_password" autocomplete="new-password" required minlength="8" maxlength="128" placeholder="Digite a nova senha segura">
          </label>
          <label>Confirmar nova senha
            <input type="password" name="confirm_password" autocomplete="new-password" required minlength="8" maxlength="128" placeholder="Repita a nova senha">
          </label>
          <div style="background:#fef2f2;border-radius:8px;padding:0.75rem 1rem;border-left:3px solid #ef4444;margin:0.5rem 0 1rem 0;">
            <p class="sub" style="margin:0;font-size:0.8rem;line-height:1.45;color:#991b1b;">
              Ao alterar sua senha, todas as outras sessões ativas serão encerradas imediatamente por motivos de segurança.
            </p>
          </div>
          <div class="actions">
            <button class="btn">Alterar senha com segurança</button>
          </div>
        </form>
      </section>
    </div>
  `;
}
const panelQuery = (extra = {}) => {
  const query = new URLSearchParams(extra);
  if (teamCompany) query.set('empresa', teamCompany);
  if (teamTrack) query.set('trilha', teamTrack);
  const text = query.toString();
  return text ? '?' + text : '';
};
async function loadTeam() { team = await api('admin/painel' + panelQuery()); }
const hours = seconds => formatDuration(seconds);
function qualitySection() {
  const rows = (team.quality || []).map(row => '<tr><td><strong>' + esc(row.lesson) + '</strong><small>' + esc(row.module) + ' · ' + esc(row.track) + '</small>' + (row.comments.length ? '<details><summary>Comentários (' + row.comments.length + ')</summary><ul>' + row.comments.map(item => '<li>' + esc(item.user) + ' (' + item.stars + '★): ' + esc(item.comment) + '</li>').join('') + '</ul></details>' : '') + '</td><td>' + (row.average !== null ? row.average + ' ★ <small>(' + row.ratings + ' ' + (row.ratings === 1 ? 'avaliação' : 'avaliações') + ')</small>' : '—') + '</td><td>' + (row.quizTakers ? row.quizFirstAverage + '% <small>na 1ª tentativa · melhor ' + row.quizBestAverage + '% · ' + row.quizTakers + ' ' + (row.quizTakers === 1 ? 'pessoa' : 'pessoas') + '</small>' : '—') + '</td></tr>').join('') || '<tr><td colspan="3">Ainda não há notas nem quizzes respondidos.</td></tr>';
  return '<section class="panel section"><h2>Qualidade dos vídeos</h2><p class="sub">Notas de 1 a 5 estrelas e acerto nos quizzes. Os vídeos com menor nota aparecem primeiro, para você saber o que melhorar.</p><div class="table-wrap"><table><thead><tr><th>Vídeo</th><th>Nota média</th><th>Acerto no quiz</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
}
function overdueSection() {
  const rows = team.overdue || [];
  const late = rows.filter(row => row.status === 'atrasado');
  const label = row => row.status === 'atrasado' ? 'Atrasado há ' + row.daysLate + (row.daysLate === 1 ? ' dia' : ' dias') : row.status === 'concluido' ? 'Concluído' : row.daysLeft === 0 ? 'Vence hoje' : 'Em dia (faltam ' + row.daysLeft + (row.daysLeft === 1 ? ' dia)' : ' dias)');
  const body = rows.slice(0, 200).map(row => '<tr><td><strong>' + esc(row.user) + '</strong><small>' + esc(row.email) + ' · ' + esc(row.companies) + '</small></td><td>' + esc(row.track) + '</td><td>' + esc(row.due.split('-').reverse().join('/')) + '</td><td><span class="pill ' + (row.status === 'atrasado' ? 'off' : row.status === 'concluido' ? 'done' : 'doing') + '">' + esc(label(row)) + '</span></td><td>' + row.done + ' de ' + row.total + ' (' + row.percent + '%)</td></tr>').join('') || '<tr><td colspan="5">Nenhuma trilha com prazo. Defina o prazo em Liberações.</td></tr>';
  return '<section class="panel section' + (late.length ? ' alert' : '') + '"><h2>Prazos e atrasos</h2><p class="sub">' + (rows.length ? late.length + ' de ' + rows.length + ' acompanhamentos estão atrasados. Os atrasados vêm primeiro.' : 'Defina um prazo por empresa e trilha em Liberações para acompanhar quem está atrasado.') + '</p><div class="table-wrap"><table><thead><tr><th>Usuário</th><th>Trilha</th><th>Prazo</th><th>Situação</th><th>Progresso</th></tr></thead><tbody>' + body + '</tbody></table></div></section>';
}
function teamRows() {
  const query = teamPerson.trim().toLocaleLowerCase('pt-BR');
  const users = team.users.filter(user => !query || (user.name + ' ' + user.email).toLocaleLowerCase('pt-BR').includes(query));
  const byUser = Map.groupBy(team.details, row => row.userId);
  return users.map(user => {
    const items = byUser.get(user.id) || [];
    const initials = user.name.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'U';
    const detail = items.length ? '<details style="margin-top:0.4rem;"><summary style="cursor:pointer;color:var(--brand-royal,#04155d);font-size:0.8rem;font-weight:600;">Ver aulas acompanhadas (' + items.length + ')</summary><ul style="font-size:0.8rem;margin:0.4rem 0 0.5rem 1rem;padding:0;">' + items.map(row => '<li>' + esc(row.lesson) + ' · <span class="pill ' + (row.status === 'Concluído' ? 'done' : 'doing') + '" style="font-size:0.75rem;">' + esc(row.status) + '</span>' + (row.watchedPercent !== null ? ' · ' + row.watchedPercent + '% assistido' : '') + (row.wallSeconds ? ' · ' + hours(row.wallSeconds) + (row.maxRate ? ' (' + row.maxRate + 'x)' : '') : '') + (row.stars ? ' · nota ' + row.stars + '★' : '') + (row.quizFirstPercent !== null && row.quizFirstPercent !== undefined ? ' · quiz: ' + row.quizFirstPercent + '%' : '') + '</li>').join('') + '</ul></details>' : '';

    const completionRate = user.lessonsTotal ? Math.round(100 * user.lessonsCompleted / user.lessonsTotal) : 0;
    const coveredRate = user.coveredPercent || 0;

    return `<tr>
      <td>
        <div style="display:flex;align-items:center;gap:0.75rem;">
          <span class="avatar" style="width:34px;height:34px;font-size:0.8rem;flex-shrink:0;">${esc(initials)}</span>
          <div>
            <strong>${esc(user.name)}</strong>${user.active ? '' : ' <span class="pill off">Inativo</span>'}
            <small style="display:block;color:var(--text-muted,#64748b);">${esc(user.email)}</small>
            ${detail}
          </div>
        </div>
      </td>
      <td><span class="pill" style="background:#f1f5f9;color:#334155;">${esc(user.companies || '—')}</span></td>
      <td><span style="font-size:0.85rem;">${formatDate(user.lastAccess)}</span></td>
      <td>
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <div class="progress" style="width:60px;height:6px;" role="progressbar" aria-valuenow="${user.lessonsCompleted}" aria-valuemax="${user.lessonsTotal}"><span style="width:${completionRate}%"></span></div>
          <span style="font-size:0.85rem;font-weight:600;">${user.lessonsCompleted}/${user.lessonsTotal}</span>
          <small style="color:var(--text-muted);font-size:0.75rem;">(${user.completedPercent}%)</small>
        </div>
      </td>
      <td><strong>${hours(user.wallSeconds)}</strong></td>
      <td>
        ${user.totalSeconds
        ? `<div style="display:flex;align-items:center;gap:0.5rem;"><div class="progress" style="width:50px;height:6px;"><span style="width:${coveredRate}%"></span></div><span style="font-size:0.85rem;">${coveredRate}%</span></div>`
        : '—'
      }
      </td>
      <td>${user.wallSeconds ? `<span class="pill" style="background:#e0f2fe;color:#0369a1;font-weight:600;">${user.averageRate}x</span>` : '—'}</td>
      <td>${user.quizzesTaken ? `<span style="font-weight:600;">${user.quizFirstAverage}%</span> <small style="color:var(--text-muted);">(${user.quizzesTaken})</small>` : '—'}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="8">Nenhum usuário encontrado.</td></tr>';
}
function teamPage() {
  if (!state.manager) return blank('O painel está disponível para administradores.');
  if (!team) return '<p role="status">Carregando acompanhamento…</p>';
  const active = team.users.filter(user => user.active);
  const activeWithActivity = active.filter(user => user.lessonsAccessed > 0).length;
  const engagementPercent = active.length ? Math.round(100 * activeWithActivity / active.length) : 0;
  const totalWall = team.users.reduce((sum, user) => sum + (user.wallSeconds || 0), 0);
  const totalCertificates = team.byCompany.reduce((sum, c) => sum + (c.certificates || 0), 0);
  const totalLessonsDone = active.reduce((sum, user) => sum + user.lessonsCompleted, 0);
  const activeWithRate = team.users.filter(u => u.wallSeconds > 0);
  const avgRate = activeWithRate.length ? (activeWithRate.reduce((s, u) => s + (u.averageRate || 1), 0) / activeWithRate.length).toFixed(1) : '1.0';

  const options = (items, key, label, selected) => items.map(item => '<option value="' + esc(item[key]) + '" ' + (selected === item[key] ? 'selected' : '') + '>' + esc(item[label]) + '</option>').join('');
  const exportLink = kind => '/api/admin/relatorio' + panelQuery({ tipo: kind });

  const companyRows = team.byCompany.map(row => {
    const avgPct = row.averageCompletedPercent || 0;
    return `<tr>
      <td><strong>${esc(row.name)}</strong></td>
      <td><span class="pill ${row.type === 'interna' ? 'doing' : 'done'}">${row.type === 'interna' ? 'Interna' : 'Externa'}</span></td>
      <td><strong>${row.users}</strong> <small style="color:var(--text-muted);">${row.withActivity} ativos</small></td>
      <td>
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <div class="progress" style="width:70px;height:6px;"><span style="width:${avgPct}%"></span></div>
          <span style="font-weight:600;font-size:0.85rem;">${avgPct}%</span>
        </div>
      </td>
      <td><strong>${hours(row.wallSeconds)}</strong></td>
      <td><span class="pill done" style="font-weight:600;">${row.certificates}</span></td>
    </tr>`;
  }).join('') || '<tr><td colspan="6">Nenhuma empresa.</td></tr>';

  const trackRows = team.byTrack.map(row => {
    const rate = row.started ? Math.min(100, Math.round(100 * row.completed / row.started)) : 0;
    return `<tr>
      <td><strong>${esc(row.title)}</strong></td>
      <td>${row.withAccess}</td>
      <td>${row.started}</td>
      <td>
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <div class="progress" style="width:60px;height:6px;"><span style="width:${rate}%"></span></div>
          <span style="font-weight:600;font-size:0.85rem;">${row.completed}</span>
        </div>
      </td>
      <td><strong>${hours(row.wallSeconds)}</strong></td>
    </tr>`;
  }).join('') || '<tr><td colspan="5">Nenhuma trilha.</td></tr>';

  return `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:1rem;margin-bottom:1.5rem;">
      <div>
        <span class="eyebrow" style="color:var(--brand-mint,#2fd39a);font-weight:700;text-transform:uppercase;font-size:0.8rem;letter-spacing:0.05em;">Inteligência & Gestão</span>
        <h1 class="page-title" style="margin:0.25rem 0 0.5rem 0;">Painel de Acompanhamento</h1>
        <p class="sub" style="margin:0;">Progresso, tempo assistido e velocidade por empresa, trilha e usuário. Use os filtros e exporte em CSV para planilha.</p>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <a class="btn quiet" href="${esc(exportLink('resumo'))}">Exportar resumo (CSV)</a>
        <a class="btn quiet" href="${esc(exportLink('detalhe'))}">Exportar aulas (CSV)</a>
        <a class="btn quiet" href="${esc(exportLink('qualidade'))}">Exportar qualidade (CSV)</a>
        <a class="btn quiet" href="${esc(exportLink('prazos'))}">Exportar prazos (CSV)</a>
      </div>
    </div>

    <div class="stats" style="margin-bottom:1.5rem;">
      ${stat('Usuários ativos', `${active.length} (${engagementPercent}% engajados)`, 'people')}
      ${stat('Tempo assistido', hours(totalWall), 'play')}
      ${stat('Aulas concluídas', totalLessonsDone, 'check')}
      ${stat('Certificados emitidos', totalCertificates, 'book')}
      ${stat('Velocidade média', `${avgRate}x`, 'chart')}
    </div>

    <section class="panel section">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;">
        <h2 style="margin:0;font-size:1.15rem;">Filtros de visualização</h2>
        <div class="toolbar" style="margin:0;">
          <select id="team-company" aria-label="Filtrar por empresa"><option value="">Todas as empresas</option>${options(team.companies, 'id', 'name', teamCompany)}</select>
          <select id="team-track" aria-label="Filtrar por trilha"><option value="">Todas as trilhas</option>${options(team.tracks, 'id', 'title', teamTrack)}</select>
        </div>
      </div>
    </section>

    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(360px, 1fr));gap:1.5rem;margin-bottom:1.5rem;">
      <section class="panel section" style="margin:0;">
        <h2>Desempenho por empresa</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Empresa</th><th>Tipo</th><th>Usuários</th><th>% Concluído</th><th>Tempo</th><th>Certificados</th></tr></thead>
            <tbody>${companyRows}</tbody>
          </table>
        </div>
      </section>

      <section class="panel section" style="margin:0;">
        <h2>Adesão por trilha</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Trilha</th><th>Com acesso</th><th>Iniciaram</th><th>Concluíram</th><th>Tempo</th></tr></thead>
            <tbody>${trackRows}</tbody>
          </table>
        </div>
      </section>
    </div>

    ${overdueSection()}

    ${qualitySection()}

    <section class="panel section">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-bottom:1rem;">
        <h2 style="margin:0;">Acompanhamento individual por usuário</h2>
        <div class="toolbar" style="margin:0;">
          <input id="person" type="search" aria-label="Buscar usuário" placeholder="Buscar por nome ou e-mail..." value="${esc(teamPerson)}" style="max-width:320px;">
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Usuário</th>
              <th>Empresas</th>
              <th>Último acesso</th>
              <th>Aulas concluídas</th>
              <th>Tempo assistido</th>
              <th>Vídeo coberto</th>
              <th>Velocidade</th>
              <th>Quiz</th>
            </tr>
          </thead>
          <tbody id="team-rows">${teamRows()}</tbody>
        </table>
      </div>
    </section>
  `;
}
function render() {
  const [page, query] = route().split('?');
  const active = (page.startsWith('modulo/') || page.startsWith('avaliacao/')) ? 'catalogo' : page;
  const links = [['inicio', 'Início', 'home'], ['catalogo', 'Treinamentos', 'book'], ['progresso', 'Meu progresso', 'chart'], ['perfil', 'Meu perfil', 'user']];
  if (state.manager) links.push(['empresas', 'Empresas', 'people'], ['usuarios', 'Usuários', 'people'], ['trilhas', 'Trilhas', 'book'], ['cadastro', 'Cadastro de treinamentos', 'file'], ['liberacoes', 'Liberações', 'check'], ['gestao', 'Painel', 'chart']);
  nav.innerHTML = links.map(([id, label, symbol]) => '<a href="#' + id + '" ' + (id === active ? 'aria-current="page"' : '') + '>' + icon(symbol) + esc(label) + '</a>').join('');
  let body;
  if (page === 'catalogo') body = '<h1 class="page-title">Treinamentos</h1><p class="sub">Encontre aulas e materiais das suas trilhas.</p>' + catalogSection();
  else if (page.startsWith('modulo/')) body = modulePage(page.split('/')[1], new URLSearchParams(query).get('q'));
  else if (page.startsWith('avaliacao/')) body = quizPage(page.split('/')[1]);
  else if (page === 'progresso') body = myProgress();
  else if (page === 'perfil') body = profilePage();
  else if (page === 'gestao') body = teamPage();
  else if (adminPages.includes(page) && state.manager) body = adminBody ?? '<p role="status">Carregando…</p>';
  else body = home();
  const crumbs = {
    inicio: 'Início', catalogo: 'Treinamentos', progresso: 'Meu progresso', perfil: 'Meu perfil',
    gestao: 'Painel', empresas: 'Empresas', usuarios: 'Usuários', trilhas: 'Trilhas',
    cadastro: 'Cadastro de treinamentos', liberacoes: 'Liberações'
  };
  const sectionLabel = page.startsWith('modulo/') ? 'Módulo' : page.startsWith('avaliacao/') ? 'Avaliação' : (crumbs[page] || 'Treinamento');
  main.innerHTML = '<p class="crumb"><span>Controlla Group</span><span class="crumb-sep">/</span><span>' + esc(sectionLabel) + '</span></p>' + body;
  updateCards();
}
async function go() {
  if (!state) return;
  if (dialog.open) dialog.close();
  team = null;
  adminBody = null;
  quiz = null;
  result = null;
  quizRun = null;
  stopQuizTimer();
  render();
  window.scrollTo({ top: 0 });
  const assessmentRoute = route();
  const match = /^avaliacao\/([a-z0-9-]+)$/.exec(assessmentRoute);
  if (match && state.catalog.some(group => group.id === match[1])) {
    try {
      const data = await api('avaliacoes/' + match[1]);
      if (route() === assessmentRoute) { quiz = data; render(); }
    } catch (error) { if (route() === assessmentRoute) main.innerHTML = blank(error.message); }
  }
  if (route() === 'gestao' && state.manager) {
    try { await loadTeam(); if (route() === 'gestao') render(); }
    catch (error) { if (route() === 'gestao') main.innerHTML = blank(error.message); }
  }
  const adminRoute = route(), [adminPage, adminQuery] = adminRoute.split('?');
  if (adminPages.includes(adminPage) && state.manager) {
    try { const html = await adminHtml(adminPage, adminQuery || ''); if (route() === adminRoute) { adminBody = html; render(); } }
    catch (error) { if (route() === adminRoute) main.innerHTML = blank(error.message); }
  }
}
function lessonActions(item) {
  return '<a class="btn quiet" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">' + (item.type === 'video' ? 'Abrir no YouTube' : 'Abrir material no Drive') + '</a><button class="btn" id="complete" ' + (busy ? 'disabled' : '') + '>' + icon('check') + (progress.get(item.id)?.completed_at ? 'Desmarcar conclusão' : 'Marcar como concluído') + '</button>';
}
function updateWatchBar(id) {
  const row = watchByLesson.get(id), total = lessons.find(lesson => lesson.id === id)?.duration || row?.duration;
  const fill = dialog.querySelector('#watch-bar-fill');
  if (!fill) return;
  const percent = row && total ? Math.min(100, Math.round(100 * row.unique_seconds / total)) : 0;
  fill.style.width = percent + '%';
}
async function openLesson(id) {
  const item = lessons.find(lesson => lesson.id === id);
  if (!item || busy) return;
  if (watcher) { watcher.stop(); watcher = null; }
  currentLesson = item;
  busy = true;

  const parentGroup = state.catalog.find(g => g.lessons.some(l => l.id === id));
  const groupLessons = parentGroup?.lessons || [];
  const currentIndex = groupLessons.findIndex(l => l.id === id);
  const prevLesson = currentIndex > 0 ? groupLessons[currentIndex - 1] : null;
  const nextLesson = currentIndex >= 0 && currentIndex < groupLessons.length - 1 ? groupLessons[currentIndex + 1] : null;

  const navBar = `
    <div class="dialog-nav-bar" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;padding:0.75rem 0;border-bottom:1px solid var(--border-color,#e2e8f0);margin-bottom:1rem;">
      <span style="font-size:0.8rem;font-weight:600;color:var(--brand-royal,#04155d);">
        ${parentGroup ? `${esc(parentGroup.title)} · Aula ${currentIndex + 1} de ${groupLessons.length}` : 'Aula'}
      </span>
      <div style="display:flex;gap:0.5rem;align-items:center;">
        ${prevLesson ? `<button class="btn quiet" data-nav-lesson="${esc(prevLesson.id)}" style="padding:0.35rem 0.75rem;font-size:0.85rem;">← Aula anterior</button>` : ''}
        ${nextLesson
      ? `<button class="btn quiet" data-nav-lesson="${esc(nextLesson.id)}" style="padding:0.35rem 0.75rem;font-size:0.85rem;">Próxima aula →</button>`
      : parentGroup?.has_assessment
        ? `<a class="btn quiet" href="#avaliacao/${esc(parentGroup.id)}" id="dialog-to-quiz" style="padding:0.35rem 0.75rem;font-size:0.85rem;">Fazer avaliação →</a>`
        : ''
    }
      </div>
    </div>
  `;

  const videoArea = item.video
    ? `<div class="player"><div id="yt-mount-${(item.mountId = ++playerSeq)}"></div></div>
       <div class="watch-meta" style="margin-top:0.75rem;">
         <div class="watch-progress-bar" style="background:#e2e8f0;border-radius:99px;height:6px;overflow:hidden;margin-bottom:0.4rem;">
           <div id="watch-bar-fill" style="background:var(--brand-mint,#2fd39a);height:100%;width:0%;transition:width 0.3s ease;"></div>
         </div>
         <p class="sub" id="watch-info" aria-live="polite" style="margin:0;font-size:0.85rem;">${watchText(item.id)}</p>
       </div>`
    : `<div class="material-card" style="padding:1.5rem;background:rgba(4,21,93,0.03);border-radius:8px;border:1px dashed var(--border-color,#cbd5e1);text-align:center;margin:1rem 0;">
         <p style="margin:0 0 1rem 0;font-weight:600;color:var(--brand-navy,#040b2d);">Material complementar e documentação de apoio</p>
         <a class="btn" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Abrir documento no Google Drive</a>
       </div>`;

  dialog.innerHTML =
    '<header class="dialog-head"><h2 id="lesson-title">' + esc(item.title) + '</h2><button class="btn quiet" id="close">Fechar</button></header>' +
    navBar +
    (item.description ? '<p class="description" style="color:var(--text-muted,#475569);margin-bottom:1rem;">' + esc(item.description) + '</p>' : '') +
    videoArea +
    '<div id="rating-block">' + ratingHtml(ratingMap.get(item.id)) + '</div>' +
    '<div id="quiz-block">' + quizBlockFor(item) + '</div>' +
    '<p class="sub" id="lesson-status" aria-live="polite">Registrando acesso…</p>' +
    '<div class="actions">' + lessonActions(item) + '</div>';

  draftStars = ratingMap.get(item.id)?.stars ?? 0;
  dialog.showModal();
  updateWatchBar(item.id);
  try { progress.set(id, await api('progress', { id, action: 'open' })); }
  catch (error) { flash(error.message, 'error'); }
  finally { busy = false; refreshLesson(item); }
  if (item.video && currentLesson === item) await startMeasuring(item);
}
const watchText = id => {
  const row = watchByLesson.get(id), total = lessons.find(lesson => lesson.id === id)?.duration || row?.duration;
  if (!row) return total ? 'Duração: ' + formatDuration(total) + '.' : '';
  const percent = total ? Math.min(100, Math.round(100 * row.unique_seconds / total)) : 0;
  return 'Assistido: ' + percent + '% do vídeo · tempo real ' + formatDuration(row.wall_seconds) + ' · velocidade máxima ' + (row.max_rate || 1) + 'x';
};
async function startMeasuring(item) {
  const info = dialog.querySelector('#watch-info');
  const mount = dialog.querySelector('#yt-mount-' + item.mountId);
  if (!mount) return;
  const send = async (report, options) => {
    try {
      const response = await fetch('/api/watch', { method: 'POST', keepalive: Boolean(options.keepalive), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lesson_id: item.id, ...report }) });
      const data = await response.json();
      if (!response.ok) return;
      watchByLesson.set(item.id, { lesson_id: item.id, wall_seconds: data.wall_seconds, content_seconds: data.content_seconds, unique_seconds: data.unique_seconds, duration: data.duration, max_rate: data.max_rate, last_position: report.position });
      if (data.completed && !progress.get(item.id)?.completed_at) { progress.set(item.id, { ...progress.get(item.id), completed_at: new Date().toISOString() }); flash('Aula concluída automaticamente.'); }
      const label = dialog.querySelector('#watch-info');
      if (currentLesson === item && label) label.textContent = watchText(item.id);
      if (currentLesson === item) { updateWatchBar(item.id); refreshLesson(item); }
    } catch { /* sem rede: o próximo envio tenta de novo */ }
  };
  const { startWatching } = await import('/watch.js');
  const cancelled = () => currentLesson !== item;
  const startAt = resumeAt(watchByLesson.get(item.id), item.duration);
  if (startAt && info) info.textContent = 'Retomando de ' + clockText(startAt) + ', de onde você parou.';
  const started = await startWatching({ mount: 'yt-mount-' + item.mountId, video: item.video, onSend: send, cancelled, startAt });
  if (cancelled()) { started?.stop(); return; } // outra aula foi aberta enquanto o player carregava
  watcher = started;
  if (!watcher) {
    mount.outerHTML = '<iframe title="' + esc(item.title) + '" src="https://www.youtube-nocookie.com/embed/' + esc(item.video) + '" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    if (info) info.textContent = 'Não foi possível medir o tempo assistido neste navegador (bloqueador de conteúdo ou rede).';
  }
}
function refreshLesson(item) {
  render();
  if (!dialog.open || currentLesson !== item) return;
  // O quiz libera quando o vídeo é concluído; não mexe no bloco se há um quiz aberto.
  const completedNow = Boolean(progress.get(item.id)?.completed_at);
  if (item.quizCompleted !== completedNow && !dialog.querySelector('#video-quiz,.quiz-result')) {
    item.quizCompleted = completedNow;
    const block = dialog.querySelector('#quiz-block');
    if (block) block.innerHTML = quizBlockFor(item);
  }
  dialog.querySelector('#lesson-status').textContent = status(progress.get(item.id));
  updateWatchBar(item.id);
  const complete = dialog.querySelector('#complete');
  complete.disabled = busy;
  complete.innerHTML = icon('check') + (progress.get(item.id)?.completed_at ? 'Desmarcar conclusão' : 'Marcar como concluído');
}
dialog.addEventListener('close', () => { stopQuizTimer(); watcher?.stop(); watcher = null; currentLesson = null; dialog.innerHTML = ''; });
const quizBlockFor = item => {
  item.quizCompleted = Boolean(progress.get(item.id)?.completed_at);
  return quizBlockHtml({ count: item.quiz_count || 0, completed: item.quizCompleted, stats: quizMap.get(item.id), minutes: item.quiz_minutes || 0 });
};
function paintStars(value) {
  draftStars = value;
  dialog.querySelectorAll('.star').forEach(button => { const on = Number(button.dataset.stars) <= value; button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on)); });
  const hint = dialog.querySelector('#rating-hint');
  if (hint) hint.textContent = value ? 'Sua nota: ' + value + ' de 5 (' + STAR_LABELS[value - 1] + ').' : 'Toque em uma estrela de 1 a 5.';
}
async function sendRating() {
  const item = currentLesson;
  if (!draftStars) { flash('Escolha de 1 a 5 estrelas.', 'error'); return; }
  const send = dialog.querySelector('#send-rating');
  if (send) send.disabled = true;
  try {
    const data = await api('nota', { lesson_id: item.id, stars: draftStars, comment: dialog.querySelector('#rating-comment')?.value ?? '' });
    ratingMap.set(item.id, { stars: data.stars, comment: data.comment });
    flash('Obrigado! Sua nota foi registrada.');
    if (currentLesson === item && send) send.textContent = 'Atualizar nota';
  } catch (error) { flash(error.message, 'error'); }
  finally { if (send) send.disabled = false; }
}
async function openQuiz() {
  const item = currentLesson;
  try {
    const timed = (item.quiz_minutes || 0) > 0;
    const data = timed ? await api('quiz-video/' + item.id + '/iniciar', {}) : await api('quiz-video/' + item.id);
    if (currentLesson !== item || !dialog.open) return;
    if (!timed && !data.ready) { flash('Conclua o vídeo para liberar o quiz.', 'error'); return; }
    const area = dialog.querySelector('#quiz-area');
    area.innerHTML = quizFormHtml(data.questions, timed ? data.seconds : 0);
    area.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (timed) runQuizTimer(data.seconds, () => {
      const form = dialog.querySelector('#video-quiz');
      if (form) { flash('O tempo acabou. Enviando as respostas marcadas…', 'error'); form.noValidate = true; form.requestSubmit(); }
    });
  } catch (error) { flash(error.message, 'error'); }
}
dialog.addEventListener('submit', async event => {
  if (event.target.id !== 'video-quiz' || !currentLesson) return;
  event.preventDefault();
  const item = currentLesson, form = event.target, fields = new FormData(form), button = form.querySelector('button');
  button.disabled = true;
  try {
    const answers = Array.from({ length: form.querySelectorAll('fieldset').length }, (_, index) => fields.has('q' + index) ? Number(fields.get('q' + index)) : null);
    const result = await api('quiz-video/' + item.id, { answers });
    stopQuizTimer();
    quizMap.set(item.id, result.stats);
    if (currentLesson !== item || !dialog.open) return;
    dialog.querySelector('#quiz-area').innerHTML = quizResultHtml(result);
  } catch (error) {
    if (currentLesson !== item || !dialog.open) return;
    flash(error.message, 'error');
    // Prazo vencido ou quiz não iniciado: volta para o botão de começar.
    if (/Comece de novo|Começar/.test(error.message)) { stopQuizTimer(); dialog.querySelector('#quiz-area').innerHTML = ''; }
    else button.disabled = false;
  }
});
dialog.addEventListener('click', async event => {
  const star = event.target.closest('.star');
  if (star && currentLesson) { paintStars(Number(star.dataset.stars)); return; }
  if (event.target.closest('#send-rating') && currentLesson) { await sendRating(); return; }
  if ((event.target.closest('#open-quiz') || event.target.closest('#retry-quiz')) && currentLesson) { await openQuiz(); return; }
  if (event.target.closest('#close')) dialog.close();
  const navBtn = event.target.closest('[data-nav-lesson]');
  if (navBtn) {
    if (watcher) { watcher.stop(); watcher = null; }
    await openLesson(navBtn.dataset.navLesson);
    return;
  }
  if (event.target.closest('#dialog-to-quiz')) { dialog.close(); return; }
  if (!event.target.closest('#complete') || busy || !currentLesson) return;
  const item = currentLesson;
  const action = progress.get(item.id)?.completed_at ? 'undo' : 'complete';
  busy = true;
  dialog.querySelector('#complete').disabled = true;
  try { progress.set(item.id, await api('progress', { id, action })); flash(action === 'undo' ? 'Conclusão removida.' : 'Conclusão registrada.'); }
  catch (error) { flash(error.message, 'error'); }
  finally { busy = false; refreshLesson(item); }
});
main.addEventListener('input', event => {
  if (event.target.id === 'filter') { filter = event.target.value; updateCards(); }
  if (event.target.id === 'person') { teamPerson = event.target.value; document.querySelector('#team-rows').innerHTML = teamRows(); }
});
main.addEventListener('change', event => {
  if (event.target.id === 'track') { track = event.target.value; updateCards(); }
  if (event.target.id === 'team-track' || event.target.id === 'team-company') {
    if (event.target.id === 'team-track') teamTrack = event.target.value; else teamCompany = event.target.value;
    loadTeam().then(() => { if (route() === 'gestao') render(); }).catch(error => flash(error.message, 'error'));
  }
});
main.addEventListener('click', async event => {
  const trackCard = event.target.closest('[data-track-card]');
  if (trackCard) { // filtra o catálogo pela trilha escolhida (sem onclick no HTML: a política de segurança bloqueia)
    event.preventDefault();
    track = trackCard.dataset.trackCard;
    if (route() === 'catalogo') render(); else location.hash = '#catalogo';
    return;
  }
  const begin = event.target.closest('#start-assessment');
  if (begin) {
    const id = begin.dataset.module;
    begin.disabled = true;
    try {
      const data = await api('avaliacoes/' + id + '/iniciar', {});
      if (route() !== 'avaliacao/' + id) return;
      quizRun = { questions: data.questions, seconds: data.seconds };
      result = null;
      render();
      runQuizTimer(data.seconds, () => {
        const form = main.querySelector('#quiz-form');
        if (form) { flash('O tempo acabou. Enviando as respostas marcadas…', 'error'); form.noValidate = true; form.requestSubmit(); }
      });
    } catch (error) { flash(error.message, 'error'); begin.disabled = false; }
    return;
  }
  const statusBtn = event.target.closest('[data-course-status]');
  if (statusBtn) {
    courseStatus = statusBtn.dataset.courseStatus;
    updateCards();
    return;
  }
  const lesson = event.target.closest('[data-lesson]');
  if (lesson) await openLesson(lesson.dataset.lesson);
});
main.addEventListener('submit', async event => {
  if (event.target.dataset.admin) return;
  event.preventDefault();
  const form = event.target, fields = new FormData(form), submit = form.querySelector('button');
  submit.disabled = true;
  try {
    if (form.id === 'profile-form') {
      const data = await api('perfil', { name: fields.get('name') });
      state.user.name = data.name;
      renderAccount();
      render();
      flash('Dados salvos. O novo nome vale para as próximas avaliações.');
    }
    if (form.id === 'password-form') {
      if (fields.get('new_password') !== fields.get('confirm_password')) throw new Error('A confirmação não confere com a nova senha.');
      await api('senha', { current_password: fields.get('current_password'), new_password: fields.get('new_password') });
      form.reset();
      flash('Senha alterada. Voltando ao início…');
      setTimeout(() => location.assign('/'), 1400);
    }
    if (form.id === 'quiz-form') {
      const id = form.dataset.module;
      const count = quizRun ? quizRun.questions.length : quiz.questions.length;
      let response;
      try { response = await api('avaliacoes/' + id, { answers: Array.from({ length: count }, (_, i) => fields.has('q' + i) ? Number(fields.get('q' + i)) : null) }); }
      catch (error) {
        if (quizRun && /Comece de novo|Começar/.test(error.message) && route() === 'avaliacao/' + id) { stopQuizTimer(); quizRun = null; render(); }
        throw error;
      }
      stopQuizTimer();
      if (route() === 'avaliacao/' + id) {
        quizRun = null;
        result = response;
        if (response.passed) quiz = { ...quiz, certified: true };
        render();
        main.querySelector('.assessment-result')?.scrollIntoView({ block: 'center' });
      }
    }
  } catch (error) { flash(error.message, 'error'); }
  finally { submit.disabled = false; }
});
function labelTables() {
  for (const table of main.querySelectorAll('table')) {
    const heads = [...table.querySelectorAll('thead th')].map(cell => cell.textContent.trim());
    for (const row of table.querySelectorAll('tbody tr')) [...row.children].forEach((cell, index) => { if (heads[index] && cell.dataset.label !== heads[index]) cell.dataset.label = heads[index]; });
  }
}
new MutationObserver(labelTables).observe(main, { childList: true, subtree: true });
window.addEventListener('hashchange', go);
try { await load(); await go(); }
catch (error) { main.innerHTML = blank(error.message) + '<div class="actions"><a class="btn quiet" href="/">Tentar novamente</a></div>'; }
