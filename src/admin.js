// Telas de administração. Carregado sob demanda e só entregue a administradores.
import { formatDuration } from '/watch-core.js';
let ctx, data;
let qualityByLesson = new Map();

const roleLabel = role => (role === 'admin' || role === 'gestor' ? 'Administrador' : 'Usuário');
const typeLabel = type => (type === 'interna' ? 'Interna' : 'Externa');
const classLabel = value => ({ interna: 'Interna', externa: 'Externa', mista: 'Mista' }[value] ?? value);
const statusPill = active => `<span class="pill ${active === false ? 'off' : 'done'}">${active === false ? 'Inativo' : 'Ativo'}</span>`;
const select = (name, options, selected) => `<select name="${name}">${options.map(([value, label]) =>
  `<option value="${ctx.esc(value)}" ${value === selected ? 'selected' : ''}>${ctx.esc(label)}</option>`).join('')}</select>`;
const field = (label, control) => `<label>${label}${control}</label>`;
const checkbox = (name, label, checked, extra = '') => `<label class="check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''} ${extra}> ${label}</label>`;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${ctx.esc(value)}">`;
const table = (head, body, empty) => `<div class="table-wrap"><table><thead><tr>${head.map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${head.length}">${empty}</td></tr>`}</tbody></table></div>`;
const panel = (title, content) => `<section class="panel section"><h2>${title}</h2>${content}</section>`;

function migrationBanner() {
  if (data.migrated) {
    return '<details class="panel section"><summary><strong>Manutenção do catálogo</strong></summary><p class="sub">Reaplica a importação do catálogo antigo: só acrescenta o que falta (trilhas, módulos e certificados antigos no cadastro público) e corrige trilhas importadas antes. Use Simular primeiro.</p>' +
      '<div class="actions"><form data-admin="migrar" data-simular="1"><button class="btn quiet">Simular</button></form><form data-admin="migrar"><button class="btn quiet">Aplicar importação</button></form></div></details>';
  }
  const total = Object.keys(data.legacy_questions ?? {}).length;
  return '<section class="panel section alert"><h2>Seus treinamentos atuais ainda não foram importados</h2>' +
    `<p>${total ? `Os ${total} treinamentos que as pessoas já veem no portal` : 'Os treinamentos que as pessoas já veem no portal'} ainda estão no catálogo antigo, por isso não aparecem aqui para você editar, vincular a trilhas ou liberar a empresas. ` +
    'Clique em <strong>Importar catálogo atual</strong>: o sistema cria a empresa Controlla, as trilhas "SAP Business One" e "Especializações" com todos os treinamentos e aulas, e vincula as contas existentes. A importação só acrescenta dados, não muda o que as pessoas veem e pode ser repetida. Use "Simular" para ver os números antes.</p>' +
    '<div class="actions"><form data-admin="migrar" data-simular="1"><button class="btn quiet">Simular</button></form>' +
    '<form data-admin="migrar"><button class="btn">Importar catálogo atual</button></form></div></section>';
}

const membersOf = company => data.users.filter(user => (user.company_ids ?? []).includes(company.id));
const membersHtml = company => {
  const members = membersOf(company);
  return `<h3>Usuários desta empresa (${members.length})</h3>` + (members.length
    ? `<ul class="members">${members.map(user => `<li><a href="#usuarios?editar=${ctx.esc(user.id)}">${ctx.esc(user.name)}</a> <small>${ctx.esc(user.email)}${user.active === false ? ' · inativo' : ''}</small></li>`).join('')}</ul>`
    : '<p class="sub">Nenhum usuário vinculado ainda.</p>');
};

function companiesPage(params) {
  const edit = data.companies.find(company => company.id === params.get('editar')) ?? null;
  const rows = data.companies.map(company => `<tr><td><strong>${ctx.esc(company.name)}</strong></td><td>${typeLabel(company.type)}</td><td>${statusPill(company.active)}</td><td>${(company.track_ids ?? []).length}</td><td>${membersOf(company).length}</td><td><a class="btn quiet" href="#empresas?editar=${ctx.esc(company.id)}">Editar</a></td></tr>`).join('');
  return '<h1 class="page-title">Empresas</h1><p class="sub">Clientes e a própria Controlla. Empresas externas só recebem trilhas externas ou mistas.</p>' +
    panel('Empresas cadastradas', table(['Empresa', 'Tipo', 'Situação', 'Trilhas liberadas', 'Usuários', ''], rows, 'Nenhuma empresa cadastrada.')) +
    panel(edit ? 'Editar empresa' : 'Nova empresa',
      `<form class="admin-form" data-admin="empresa">${edit ? hidden('id', edit.id) : ''}` +
      field('Nome da empresa', `<input name="name" required maxlength="120" value="${ctx.esc(edit?.name ?? '')}">`) +
      field('Tipo', select('type', [['externa', 'Externa (cliente)'], ['interna', 'Interna (Controlla)']], edit?.type ?? 'externa')) +
      checkbox('active', 'Empresa ativa', edit?.active !== false) +
      `<div class="actions"><button class="btn">${edit ? 'Salvar alterações' : 'Cadastrar empresa'}</button>${edit ? '<a class="btn quiet" href="#empresas">Cancelar</a>' : ''}</div></form>` + (edit ? membersHtml(edit) : ''));
}

function usersPage(params) {
  const edit = data.users.find(user => user.id === params.get('editar')) ?? null;
  const names = new Map(data.companies.map(company => [company.id, company.name]));
  const rows = [...data.users].sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR')).map(user =>
    `<tr><td><strong>${ctx.esc(user.name)}</strong><small>${ctx.esc(user.email)}</small></td><td>${roleLabel(user.role)}</td><td>${ctx.esc((user.company_ids ?? []).map(id => names.get(id) ?? id).join(', ') || '—')}</td><td>${statusPill(user.active)}</td><td><a class="btn quiet" href="#usuarios?editar=${ctx.esc(user.id)}">Editar</a> <form class="inline" data-admin="convite">${hidden('email', user.email)}<button class="btn quiet" title="Envia o e-mail para a pessoa definir a senha">Reenviar convite</button></form> <form class="inline" data-admin="certificado-nome">${hidden('user_id', user.id)}<button class="btn quiet" title="Usa o nome atual do cadastro nos certificados já emitidos desta pessoa">Atualizar nome nos certificados</button></form></td></tr>`).join('');
  const checks = data.companies.map(company => checkbox('company', ctx.esc(company.name) + (company.active ? '' : ' (inativa)'), (edit?.company_ids ?? []).includes(company.id), `value="${ctx.esc(company.id)}"`)).join('');
  return '<h1 class="page-title">Usuários</h1><p class="sub">Cadastre quem pode entrar e a quais empresas a pessoa pertence. Não há cadastro público.</p>' +
    panel('Usuários cadastrados', table(['Usuário', 'Papel', 'Empresas', 'Situação', ''], rows, 'Nenhum usuário cadastrado.')) +
    panel(edit ? 'Editar usuário' : 'Novo usuário',
      `<form class="admin-form" data-admin="usuario">${edit ? '' : hidden('merge', '1')}` +
      field('E-mail', `<input name="email" type="email" required maxlength="254" ${edit ? 'readonly' : ''} value="${ctx.esc(edit?.email ?? '')}">`) +
      field('Nome completo', `<input name="name" required maxlength="200" value="${ctx.esc(edit?.name ?? '')}">`) +
      field('Papel', select('role', [['usuario', 'Usuário'], ['admin', 'Administrador (Controlla)']], edit && roleLabel(edit.role) === 'Administrador' ? 'admin' : 'usuario')) +
      `<fieldset><legend>Empresas</legend><div class="checks">${checks || '<span class="sub">Cadastre uma empresa primeiro.</span>'}</div></fieldset>` +
      checkbox('active', 'Usuário ativo (pode entrar)', edit?.active !== false) +
      '<p class="sub">Depois de cadastrar, a pessoa usa "Criar ou redefinir senha" na tela de login para definir a própria senha.</p>' +
      `<div class="actions"><button class="btn">${edit ? 'Salvar alterações' : 'Cadastrar usuário'}</button>${edit ? '<a class="btn quiet" href="#usuarios">Cancelar</a>' : ''}</div></form>`);
}

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const trackTitle = id => data.tracks.find(track => track.id === id)?.title;

// ---- Trilhas: só as trilhas; os treinamentos são cadastrados em "Cadastro de treinamentos" ----
function tracksPage(params) {
  const track = data.tracks.find(item => item.id === params.get('trilha')) ?? null;
  const rows = [...data.tracks].sort(byOrder).map(item =>
    `<tr><td><strong>${ctx.esc(item.title)}</strong></td><td>${classLabel(item.classification)}</td><td>${data.modules.filter(module => module.track_id === item.id).length}</td><td>${statusPill(item.active)}</td><td><a class="btn quiet" href="#trilhas?trilha=${ctx.esc(item.id)}">Editar</a></td></tr>`).join('');
  const form = panel(track ? `Editar trilha: ${ctx.esc(track.title)}` : 'Nova trilha',
    `<form class="admin-form" data-admin="trilha">${track ? hidden('id', track.id) : ''}` +
    field('Título', `<input name="title" required maxlength="120" value="${ctx.esc(track?.title ?? '')}">`) +
    field('Descrição', `<textarea name="description" maxlength="500" rows="2">${ctx.esc(track?.description ?? '')}</textarea>`) +
    field('Classificação', select('classification', [['interna', 'Interna (só equipe Controlla)'], ['externa', 'Externa (clientes)'], ['mista', 'Mista (interna e clientes)']], track?.classification ?? 'externa')) +
    field('Ordem', `<input name="order" type="number" min="0" value="${track?.order ?? data.tracks.length}">`) +
    checkbox('active', 'Trilha ativa', track?.active !== false) +
    checkbox('require_watch', 'Exigir 90% do vídeo assistido para concluir a aula', track?.require_watch === true) +
    `<div class="actions"><button class="btn">${track ? 'Salvar trilha' : 'Criar trilha'}</button>${track ? '<a class="btn quiet" href="#trilhas">Cancelar</a>' : ''}</div></form>`);
  const intro = '<h1 class="page-title">Trilhas</h1><p class="sub">Uma trilha agrupa treinamentos. Cadastre o treinamento em <a href="#cadastro">Cadastro de treinamentos</a> e vincule-o a uma trilha.</p>';
  if (!track) return intro + panel('Trilhas cadastradas', table(['Trilha', 'Classificação', 'Treinamentos', 'Situação', ''], rows, 'Nenhuma trilha cadastrada.')) + form;

  const mine = data.modules.filter(module => module.track_id === track.id).sort(byOrder);
  const others = data.modules.filter(module => module.track_id !== track.id).sort((a, b) => String(a.title).localeCompare(String(b.title), 'pt-BR'));
  const mineRows = mine.map(module => `<tr><td><strong>${ctx.esc(module.title)}</strong></td><td>${(module.lessons ?? []).length}</td><td>${statusPill(module.active)}</td><td><a class="btn quiet" href="#cadastro?editar=${ctx.esc(module.id)}">Editar</a></td></tr>`).join('');
  return intro + '<p><a class="btn quiet" href="#trilhas">← Todas as trilhas</a></p>' + form +
    panel(`Treinamentos desta trilha (${mine.length})`, table(['Treinamento', 'Aulas', 'Situação', ''], mineRows, 'Nenhum treinamento vinculado ainda.') +
      `<div class="actions"><a class="btn" href="#cadastro?nova=${ctx.esc(track.id)}">Novo treinamento nesta trilha</a></div>`) +
    panel('Vincular um treinamento já cadastrado',
      others.length
        ? `<form class="admin-form" data-admin="vincular">${hidden('track_id', track.id)}` +
          field('Treinamento', select('module_id', others.map(module => [module.id, `${module.title} — ${trackTitle(module.track_id) ?? 'sem trilha'}`]), others[0].id)) +
          '<p class="sub">Se o treinamento estiver em outra trilha, ele passa para esta.</p><div class="actions"><button class="btn">Vincular a esta trilha</button></div></form>'
        : '<p class="sub">Todos os treinamentos já estão nesta trilha.</p>');
}

const shapes = {
  book: '<path d="M4 5h6a2 2 0 0 1 2 2v13a3 3 0 0 0-3-3H4zM20 5h-6a2 2 0 0 0-2 2v13a3 3 0 0 1 3-3h5z"/>',
  play: '<path d="m8 5 12 7-12 7z"/>',
  check: '<path d="m4 12 5 5L20 6"/>'
};
const iconSvg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name]}</svg>`;
const statCard = (label, value, shape) => `<div class="stat"><span class="tile">${iconSvg(shape)}</span><div><strong>${ctx.esc(value)}</strong><small>${ctx.esc(label)}</small></div></div>`;

// ---- Cadastro de treinamentos (módulos): cadastrar, editar, trocar de trilha, aulas e avaliação ----
function lessonQuizPanel(module, lesson, editId, base) {
  const questions = lesson.questions ?? [];
  const edit = questions.find(item => item.id === editId) ?? null;
  const here = `${base}&aula=${ctx.esc(lesson.id)}`;
  const rows = questions.map((item, index) =>
    `<tr><td><strong>${index + 1}. ${ctx.esc(item.question)}</strong><small>Correta: ${ctx.esc(item.options[item.answer])}</small></td><td><a class="btn quiet" href="${here}&vp=${ctx.esc(item.id)}">Editar</a> <form class="inline" data-admin="pergunta-video-remover">${hidden('module_id', module.id)}${hidden('lesson_id', lesson.id)}${hidden('id', item.id)}<button class="btn quiet">Remover</button></form></td></tr>`).join('');
  const wrong = edit ? edit.options.filter((_, index) => index !== edit.answer).join('\n') : '';
  const quality = qualityByLesson.get(lesson.id);
  const comments = quality?.comments?.length
    ? `<h3>O que as pessoas disseram sobre este vídeo</h3><ul class="members">${quality.comments.map(item => `<li>${ctx.esc(item.user)} (${item.stars}★): ${ctx.esc(item.comment)}</li>`).join('')}</ul>` : '';
  return panel(`Quiz deste vídeo: ${ctx.esc(lesson.title)}`,
      '<p class="sub">Perguntas rápidas que a pessoa responde depois de concluir o vídeo. O sistema guarda o percentual de acerto de cada pessoa (primeira tentativa, melhor e última) e mostra a média no Painel. Até 10 perguntas.</p>' +
      (quality ? `<p class="sub">Nota média: <strong>${quality.average ?? '—'}★</strong> (${quality.ratings} ${quality.ratings === 1 ? 'avaliação' : 'avaliações'}) · acerto médio no quiz: <strong>${quality.quizFirstAverage ?? '—'}${quality.quizTakers ? '%' : ''}</strong> (${quality.quizTakers} ${quality.quizTakers === 1 ? 'pessoa' : 'pessoas'})</p>` : '') +
      (rows ? table(['Pergunta', ''], rows, '') : '<p class="sub">Este vídeo ainda não tem quiz.</p>') + comments) +
    panel(edit ? 'Editar pergunta do vídeo' : 'Nova pergunta do vídeo',
      `<form class="admin-form" data-admin="pergunta-video">${hidden('module_id', module.id)}${hidden('lesson_id', lesson.id)}${edit ? hidden('id', edit.id) : ''}` +
      field('Pergunta', `<textarea name="question" required minlength="5" maxlength="300" rows="2">${ctx.esc(edit?.question ?? '')}</textarea>`) +
      field('Alternativa correta', `<input name="correct" required maxlength="150" value="${ctx.esc(edit ? edit.options[edit.answer] : '')}">`) +
      field('Alternativas incorretas (uma por linha, de 1 a 4)', `<textarea name="wrong" required rows="4">${ctx.esc(wrong)}</textarea>`) +
      '<p class="sub">As alternativas são embaralhadas automaticamente.</p>' +
      `<div class="actions"><button class="btn">${edit ? 'Salvar pergunta' : 'Adicionar pergunta'}</button>${edit ? `<a class="btn quiet" href="${here}">Cancelar</a>` : ''}</div></form>`);
}

function lessonsPanels(module, lesson, base, quizEditId) {
  const rows = [...(module.lessons ?? [])].sort(byOrder).map(item =>
    `<tr>
      <td><strong>${ctx.esc(item.title)}</strong>${item.description ? `<small>${ctx.esc(item.description)}</small>` : ''}</td>
      <td><span class="pill ${item.type === 'video' ? 'doing' : 'todo'}">${item.type === 'video' ? 'Vídeo' : 'Material'}</span></td>
      <td>${item.duration || data.durations?.[item.id] ? formatDuration(item.duration || data.durations[item.id]) : '—'}</td>
      <td>${(item.questions ?? []).length ? `${(item.questions ?? []).length} perg.${qualityByLesson.get(item.id)?.quizTakers ? ` · ${qualityByLesson.get(item.id).quizFirstAverage}% de acerto` : ''}` : '—'}</td>
      <td>${qualityByLesson.get(item.id)?.ratings ? `${qualityByLesson.get(item.id).average} ★ (${qualityByLesson.get(item.id).ratings})` : '—'}</td>
      <td>${statusPill(item.active)}</td>
      <td><a class="btn quiet" href="${base}&aula=${ctx.esc(item.id)}">${lesson?.id === item.id ? 'Editando' : 'Editar aula'}</a></td>
    </tr>`).join('');

  return panel(`2. Aulas deste treinamento (${(module.lessons ?? []).length})`,
      table(['Aula', 'Tipo', 'Duração', 'Quiz', 'Nota dos alunos', 'Situação', ''], rows, 'Este treinamento ainda não tem aulas cadastradas.') +
      `<div class="actions"><a class="btn ${lesson ? 'quiet' : ''}" href="${base}">+ Nova aula</a></div>`) +
    panel(lesson ? `Editar aula: ${ctx.esc(lesson.title)}` : 'Adicionar nova aula',
      `<p class="sub">${lesson ? 'Faça as alterações desejadas e clique em Salvar.' : 'Adicione vídeos do YouTube ou links de materiais no Google Drive.'}</p>` +
      `<form class="admin-form" data-admin="aula">${hidden('module_id', module.id)}${lesson ? hidden('id', lesson.id) : ''}` +
      field('Título da aula', `<input name="title" required maxlength="200" placeholder="Ex: Aula 1 - Introdução aos conceitos" value="${ctx.esc(lesson?.title ?? '')}">`) +
      field('Descrição da aula (opcional)', `<textarea name="description" maxlength="1000" rows="2" placeholder="Breve resumo do conteúdo da aula...">${ctx.esc(lesson?.description ?? '')}</textarea>`) +
      field('Tipo de conteúdo', select('type', [['video', 'Vídeo do YouTube'], ['material', 'Material no Google Drive']], lesson?.type ?? 'video')) +
      field('Link (URL https)', `<input name="url" type="url" required value="${ctx.esc(lesson?.url ?? '')}" placeholder="https://youtu.be/... ou https://drive.google.com/...">`) +
      field('Ordem da aula', `<input name="order" type="number" min="0" value="${lesson?.order ?? (module.lessons ?? []).length}">`) +
      field('Duração em segundos (opcional; informe para trilhas que exigem 90% assistido)', `<input name="duration" type="number" min="1" max="21600" placeholder="Ex: 300 para 5 minutos" value="${ctx.esc(lesson?.duration ?? '')}">`) +
      field('Tempo para responder o quiz deste vídeo, em minutos (opcional; vazio = sem limite)', `<input name="quiz_minutes" type="number" min="0" max="180" placeholder="Ex: 5" value="${ctx.esc(lesson?.quiz_minutes || '')}">`) +
      checkbox('active', 'Aula ativa (visível para os alunos)', lesson?.active !== false) +
      `<div class="actions"><button class="btn">${lesson ? 'Salvar aula' : 'Adicionar aula'}</button>${lesson ? `<a class="btn quiet" href="${base}">Cancelar edição</a>` : ''}</div></form>`) + (lesson ? lessonQuizPanel(module, lesson, quizEditId, base) : '');
}

function trainingsPage(params) {
  const module = data.modules.find(item => item.id === params.get('editar')) ?? null;
  const isNew = params.get('novo') === '1';
  const filter = params.get('trilha') ?? '';
  const preset = params.get('nova') ?? (filter && filter !== '_sem' ? filter : '');
  const trackOptions = [['', 'Sem trilha (vincular depois)'], ...data.tracks.map(track => [track.id, track.title + (track.active ? '' : ' (inativa)')])];

  // Caso esteja editando um treinamento existente
  if (module) {
    const base = `#cadastro?editar=${ctx.esc(module.id)}`;
    const questionsCount = (module.questions ?? []).length || data.legacy_questions?.[module.id] || 0;
    const lessonsCount = (module.lessons ?? []).length;
    const trackName = trackTitle(module.track_id) ?? 'Sem trilha';

    const header = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:20px;flex-wrap:wrap">
        <a class="btn quiet" href="#cadastro">← Voltar para todos os treinamentos</a>
        <a class="btn" href="#cadastro?novo=1">+ Novo treinamento</a>
      </div>
      <section class="hero" style="min-height:auto;padding:28px 32px;margin-bottom:28px">
        <div style="width:100%">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <span class="eyebrow">${module.track_id ? 'Treinamento' : 'Treinamento sem trilha'}</span>
            ${statusPill(module.active)}
            <span class="pill doing" style="background:#eaf1ff;color:#1e3a8a;border-color:#c7dbfc">${ctx.esc(trackName)}</span>
          </div>
          <h1 style="font-size:clamp(1.6rem,3.2vw,2.4rem);margin:6px 0 10px">${ctx.esc(module.title)}</h1>
          <p style="color:#dbe4fc;font-size:.95rem">${lessonsCount} aula(s) cadastrada(s) · ${questionsCount} pergunta(s) de avaliação</p>
        </div>
      </section>`;

    const form = panel('1. Dados do Treinamento',
      `<p class="sub">Atualize o título, troque de trilha ou ative/desative este treinamento.</p>` +
      `<form class="admin-form" data-admin="modulo">${hidden('id', module.id)}` +
      field('Título do treinamento', `<input name="title" required maxlength="120" value="${ctx.esc(module.title)}">`) +
      field('Trilha', select('track_id', trackOptions, module.track_id ?? '')) +
      field('Ordem dentro da trilha', `<input name="order" type="number" min="0" value="${module.order ?? 0}">`) +
      field('Tempo para responder a avaliação final, em minutos (opcional; vazio = sem limite)', `<input name="assessment_minutes" type="number" min="0" max="180" placeholder="Ex: 30" value="${ctx.esc(module.assessment_minutes || '')}">`) +
      checkbox('active', 'Treinamento ativo (visível para quem tem acesso à trilha)', module.active !== false) +
      `<div class="actions"><button class="btn">Salvar alterações do treinamento</button><a class="btn quiet" href="#cadastro">Voltar</a></div></form>`);

    return header + form +
      lessonsPanels(module, (module.lessons ?? []).find(item => item.id === params.get('aula')) ?? null, base, params.get('vp')) +
      questionsPanel(module, params.get('pergunta'), base);
  }

  // Visualização da Lista ou Formulário de Novo Treinamento
  const totalLessons = data.modules.reduce((sum, item) => sum + (item.lessons ?? []).length, 0);
  const activeTracks = data.tracks.filter(item => item.active !== false).length;

  const newForm = (isNew || preset) ? `
    <section class="panel section" style="border:2px solid var(--accent);background:#ffffff;box-shadow:var(--shadow-md)">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h2 style="color:var(--primary)">Novo Treinamento</h2>
        <a class="btn quiet" href="#cadastro">Fechar</a>
      </div>
      <p class="sub">Informe os dados básicos. Ao cadastrar, você será direcionado para adicionar as aulas (vídeos ou materiais) e a avaliação.</p>
      <form class="admin-form" data-admin="modulo">
        ${field('Título do treinamento', '<input name="title" required maxlength="120" placeholder="Ex: Contabilidade e Finanças">')}
        ${field('Trilha', select('track_id', trackOptions, preset))}
        ${field('Ordem dentro da trilha', `<input name="order" type="number" min="0" value="${data.modules.filter(item => item.track_id === preset).length}">`)}
        ${field('Tempo para responder a avaliação final, em minutos (opcional)', '<input name="assessment_minutes" type="number" min="0" max="180" placeholder="Ex: 30">')}
        ${checkbox('active', 'Treinamento ativo (visível para as empresas que tiverem a trilha liberada)', true)}
        <div class="actions">
          <button class="btn">Cadastrar e adicionar aulas</button>
          <a class="btn quiet" href="#cadastro">Cancelar</a>
        </div>
      </form>
    </section>` : '';

  const chip = (value, label) => `<a class="btn ${filter === value ? '' : 'quiet'}" href="#cadastro${value ? `?trilha=${ctx.esc(value)}` : ''}">${ctx.esc(label)}</a>`;
  const shown = data.modules.filter(item => !filter || (filter === '_sem' ? !item.track_id : item.track_id === filter))
    .sort((a, b) => String(trackTitle(a.track_id) ?? '').localeCompare(String(trackTitle(b.track_id) ?? ''), 'pt-BR') || byOrder(a, b));

  const rows = shown.map(item => {
    const track = trackTitle(item.track_id);
    const searchKey = `${item.title} ${track ?? 'Sem trilha'}`.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    const lCount = (item.lessons ?? []).length;
    const qCount = (item.questions ?? []).length || data.legacy_questions?.[item.id] || 0;
    return `<tr data-search="${ctx.esc(searchKey)}">
      <td><strong>${ctx.esc(item.title)}</strong><small>Ordem: ${item.order ?? 0}</small></td>
      <td><span class="pill ${track ? 'doing' : 'off'}">${ctx.esc(track ?? 'Sem trilha')}</span></td>
      <td><span class="pill done">${lCount} aula(s)</span></td>
      <td><span class="pill ${qCount >= 5 ? 'done' : qCount ? 'doing' : 'todo'}">${qCount ? `${qCount} perguntas` : 'Sem avaliação'}</span></td>
      <td>${statusPill(item.active)}</td>
      <td><a class="btn quiet" href="#cadastro?editar=${ctx.esc(item.id)}" title="Editar dados, aulas e avaliação">Editar e Aulas</a></td>
    </tr>`;
  }).join('');

  return `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap">
      <div>
        <h1 class="page-title">Cadastro de treinamentos</h1>
        <p class="sub">Cadastre novos treinamentos, gerencie suas aulas e configure avaliações para emissão de certificado.</p>
      </div>
      <div class="actions">
        <a class="btn" href="#cadastro?novo=1">+ Novo treinamento</a>
      </div>
    </div>
    <div class="stats">
      ${statCard('Treinamentos cadastrados', data.modules.length, 'book')}
      ${statCard('Aulas no catálogo', totalLessons, 'play')}
      ${statCard('Trilhas ativas', activeTracks, 'check')}
    </div>
    ${newForm}
    <section class="panel section">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px">
        <h2>Treinamentos cadastrados</h2>
        <span class="sub" id="admin-trainings-count">${shown.length} de ${data.modules.length} treinamento(s)</span>
      </div>
      <div class="toolbar" style="margin-top:0">
        <input id="admin-trainings-search" type="search" class="search" placeholder="Filtrar por nome ou trilha..." aria-label="Buscar treinamentos">
        <div class="actions" style="margin:0">${chip('', 'Todas as trilhas')}${chip('_sem', 'Sem trilha')}${data.tracks.map(track => chip(track.id, track.title)).join('')}</div>
      </div>
      <div class="table-wrap">
        <table id="admin-trainings-table">
          <thead>
            <tr><th>Treinamento</th><th>Trilha</th><th>Aulas</th><th>Avaliação</th><th>Situação</th><th></th></tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="6">Nenhum treinamento encontrado.</td></tr>'}</tbody>
        </table>
      </div>
    </section>
    ${!isNew && !preset ? `
    <section class="panel section">
      <h2>Criar novo treinamento</h2>
      <p class="sub">Dica rápida: você também pode cadastrar diretamente por aqui.</p>
      <form class="admin-form" data-admin="modulo">
        ${field('Título do treinamento', '<input name="title" required maxlength="120" placeholder="Ex: Contabilidade e Finanças">')}
        ${field('Trilha', select('track_id', trackOptions, ''))}
        ${field('Ordem dentro da trilha', `<input name="order" type="number" min="0" value="${data.modules.length}">`)}
        ${field('Tempo para responder a avaliação final, em minutos (opcional)', '<input name="assessment_minutes" type="number" min="0" max="180" placeholder="Ex: 30">')}
        ${checkbox('active', 'Treinamento ativo', true)}
        <div class="actions">
          <button class="btn">Cadastrar treinamento</button>
        </div>
      </form>
    </section>` : ''}
  `;
}

function questionsPanel(module, editId, base) {
  const questions = module.questions ?? [];
  const edit = questions.find(item => item.id === editId) ?? null;
  const legacy = data.legacy_questions?.[module.id] ?? 0;
  const note = questions.length >= 5
    ? `Este treinamento usa as ${questions.length} perguntas cadastradas abaixo. Aprovação com 80% de acertos.`
    : questions.length
      ? `Há ${questions.length} pergunta(s) cadastrada(s). A avaliação própria só vale a partir de 5 perguntas${legacy ? `; até lá continua valendo o banco antigo (${legacy} perguntas)` : ''}.`
    : legacy
      ? `Este treinamento usa as ${legacy} perguntas do banco antigo (somente leitura). Ao cadastrar uma pergunta aqui, as perguntas cadastradas passam a valer no lugar delas.`
      : 'Este treinamento ainda não tem avaliação. Cadastre pelo menos 5 perguntas abaixo para liberar a avaliação e a emissão do certificado.';

  const rows = questions.map((item, index) =>
    `<tr>
      <td><strong>${index + 1}. ${ctx.esc(item.question)}</strong><small>Correta: <span style="color:#0c6145;font-weight:600">${ctx.esc(item.options[item.answer])}</span></small></td>
      <td><a class="btn quiet" href="${base}&pergunta=${ctx.esc(item.id)}">${edit?.id === item.id ? 'Editando' : 'Editar'}</a> <form class="inline" data-admin="pergunta-remover">${hidden('module_id', module.id)}${hidden('id', item.id)}<button class="btn quiet">Remover</button></form></td>
    </tr>`).join('');
  const wrong = edit ? edit.options.filter((_, index) => index !== edit.answer).join('\n') : '';

  return panel(`3. Avaliação do treinamento (${questions.length} perguntas cadastradas)`,
      `<p class="sub">${note}</p>` + (rows ? table(['Pergunta', ''], rows, '') : '<p class="empty">Nenhuma pergunta cadastrada ainda.</p>') +
      `<div class="actions"><a class="btn ${edit ? 'quiet' : ''}" href="${base}">+ Nova pergunta</a></div>`) +
    panel(edit ? `Editar pergunta: ${ctx.esc(edit.question.slice(0, 40))}…` : 'Adicionar nova pergunta',
      `<form class="admin-form" data-admin="pergunta">${hidden('module_id', module.id)}${edit ? hidden('id', edit.id) : ''}` +
      field('Pergunta (enunciado)', `<textarea name="question" required minlength="5" maxlength="300" rows="2" placeholder="Digite a pergunta da avaliação...">${ctx.esc(edit?.question ?? '')}</textarea>`) +
      field('Alternativa correta', `<input name="correct" required maxlength="150" placeholder="Alternativa que será a resposta certa" value="${ctx.esc(edit ? edit.options[edit.answer] : '')}">`) +
      field('Alternativas incorretas (uma por linha, de 1 a 4)', `<textarea name="wrong" required rows="4" placeholder="Alternativa incorreta 1&#10;Alternativa incorreta 2&#10;Alternativa incorreta 3">${ctx.esc(wrong)}</textarea>`) +
      '<p class="sub">As alternativas são embaralhadas automaticamente na prova. Cada treinamento aceita até 30 perguntas.</p>' +
      `<div class="actions"><button class="btn">${edit ? 'Salvar pergunta' : 'Adicionar pergunta'}</button>${edit ? `<a class="btn quiet" href="${base}">Cancelar edição</a>` : ''}</div></form>`);
}

function releasesPage() {
  const byOrder = (x, y) => (x.order ?? 0) - (y.order ?? 0);
  const tag = item => (item.active === false ? ' <small>(inativo)</small>' : '');
  const cards = data.companies.map(company => {
    const hiddenModules = new Set(company.hidden_modules ?? []), hiddenLessons = new Set(company.hidden_lessons ?? []);
    const tree = [...data.tracks].sort(byOrder).map(track => {
      const blocked = track.classification === 'interna' && company.type !== 'interna';
      const released = (company.track_ids ?? []).includes(track.id) && !blocked;
      const modules = data.modules.filter(module => module.track_id === track.id).sort(byOrder).map(module => {
        const moduleOn = !hiddenModules.has(module.id);
        const lessons = [...(module.lessons ?? [])].sort(byOrder).map(lesson =>
          `<label class="check"><input type="checkbox" name="lesson" value="${ctx.esc(lesson.id)}" data-module="${ctx.esc(module.id)}" ${moduleOn && !hiddenLessons.has(lesson.id) ? 'checked' : ''} ${released && moduleOn ? '' : 'disabled'}> ${ctx.esc(lesson.title)}${tag(lesson)}</label>`).join('');
        return `<details class="tree-module"><summary><label class="check"><input type="checkbox" name="module" value="${ctx.esc(module.id)}" data-track="${ctx.esc(track.id)}" ${moduleOn ? 'checked' : ''} ${released ? '' : 'disabled'}> ${ctx.esc(module.title)}${tag(module)} <small>(${(module.lessons ?? []).length} aulas)</small></label></summary><div class="tree-lessons">${lessons || '<span class="sub">Sem aulas.</span>'}</div></details>`;
      }).join('');
      return `<details class="tree-track" ${released ? 'open' : ''}><summary><label class="check"><input type="checkbox" name="track" value="${ctx.esc(track.id)}" ${released ? 'checked' : ''} ${blocked ? 'disabled title="Trilha interna não pode ser liberada a empresa externa"' : ''}> <strong>${ctx.esc(track.title)}</strong> <small>(${classLabel(track.classification)}${track.active ? '' : ', inativa'})</small></label></summary><div class="tree-body">${modules || '<span class="sub">Sem módulos.</span>'}</div></details>`;
    }).join('');
    return `<form class="panel admin-form" data-admin="liberacao" data-company="${ctx.esc(company.id)}"><h3>${ctx.esc(company.name)} <small>${typeLabel(company.type)}${company.active ? '' : ' · inativa'}</small></h3><div class="tree">${tree || '<span class="sub">Cadastre uma trilha primeiro.</span>'}</div><p class="sub">Marque a trilha para liberar; desmarque treinamentos ou aulas que esta empresa não deve ver.</p><div class="actions"><button class="btn">Salvar liberações</button></div></form>`;
  }).join('');
  return '<h1 class="page-title">Liberações</h1><p class="sub">Escolha o que cada empresa pode ver: trilhas inteiras ou só alguns treinamentos e aulas. Trilhas internas só podem ser liberadas a empresas internas.</p>' +
    (cards || '<p class="empty">Cadastre uma empresa primeiro.</p>');
}

const pages = { empresas: companiesPage, usuarios: usersPage, trilhas: tracksPage, cadastro: trainingsPage, liberacoes: releasesPage };

let autoImportTried = false;

export async function adminPage(section, query = '') {
  data = await ctx.api('admin/overview');
  // Enquanto o catálogo antigo não foi importado, o cadastro ficaria vazio. A importação só acrescenta dados
  // (não muda o que as pessoas veem) e pode ser repetida, então é feita automaticamente na primeira abertura.
  if (!data.migrated && !autoImportTried) {
    autoImportTried = true;
    try {
      const result = await ctx.api('admin/migrar', {});
      data = await ctx.api('admin/overview');
      await ctx.reloadState?.();
      ctx.flash(`Seus treinamentos atuais foram importados automaticamente: ${result.tracks} trilhas e ${result.modules} treinamentos.`);
    } catch (error) {
      ctx.flash('Não foi possível importar o catálogo automaticamente. Use o botão "Importar catálogo atual" no topo da página.', 'error');
    }
  }
  const params = new URLSearchParams(query);
  qualityByLesson = new Map();
  if (section === 'cadastro' && params.get('editar')) { // notas e acerto médio dos vídeos deste treinamento
    try { qualityByLesson = new Map((await ctx.api('admin/qualidade')).quality.map(row => [row.lessonId, row])); } catch { /* segue sem as médias */ }
  }
  return migrationBanner() + pages[section](params);
}

const number = value => { const n = parseInt(value, 10); return Number.isInteger(n) && n >= 0 ? n : 0; };
const optional = (form, name) => (form.has(name) ? { id: form.get(name) } : {});

function request(kind, form, element) {
  const text = name => String(form.get(name) ?? '').trim();
  const on = name => form.has(name);
  switch (kind) {
    case 'empresa': return ['admin/empresas', { ...optional(form, 'id'), name: text('name'), type: text('type'), active: on('active') }, 'Empresa salva.'];
    case 'usuario': return ['admin/usuarios', { email: text('email'), name: text('name'), role: text('role'), company_ids: form.getAll('company'), active: on('active'), merge: on('merge') }, 'Usuário salvo.'];
    case 'trilha': return ['admin/trilhas', { ...optional(form, 'id'), title: text('title'), description: text('description'), classification: text('classification'), order: number(form.get('order')), active: on('active'), require_watch: on('require_watch') }, 'Trilha salva.'];
    case 'modulo': return ['admin/modulos', { ...optional(form, 'id'), track_id: text('track_id'), title: text('title'), order: number(form.get('order')), active: on('active'), assessment_minutes: text('assessment_minutes') }, 'Treinamento salvo.'];
    case 'aula': return ['admin/aulas', { module_id: text('module_id'), lesson: { ...optional(form, 'id'), title: text('title'), description: text('description'), type: text('type'), url: text('url'), duration: text('duration'), quiz_minutes: text('quiz_minutes'), order: number(form.get('order')), active: on('active') } }, 'Aula salva.'];
    case 'liberacao': {
      const trackIds = form.getAll('track'), keepModules = new Set(form.getAll('module')), keepLessons = new Set(form.getAll('lesson'));
      const modules = data.modules.filter(module => trackIds.includes(module.track_id));
      const hiddenModules = modules.filter(module => !keepModules.has(module.id)).map(module => module.id);
      const hiddenLessons = modules.filter(module => keepModules.has(module.id)).flatMap(module => (module.lessons ?? []).filter(lesson => !keepLessons.has(lesson.id)).map(lesson => lesson.id));
      return ['admin/liberacoes', { company_id: element.dataset.company, track_ids: trackIds, hidden_modules: hiddenModules, hidden_lessons: hiddenLessons }, 'Liberações salvas.'];
    }
    case 'pergunta': return ['admin/perguntas', { module_id: text('module_id'), question: { ...optional(form, 'id'), question: text('question'), correct: text('correct'), wrong: String(form.get('wrong') ?? '').split('\n').map(line => line.trim()).filter(Boolean) } }, 'Pergunta salva.'];
    case 'pergunta-video': return ['admin/perguntas-video', { module_id: text('module_id'), lesson_id: text('lesson_id'), question: { ...optional(form, 'id'), question: text('question'), correct: text('correct'), wrong: String(form.get('wrong') ?? '').split('\n').map(line => line.trim()).filter(Boolean) } }, 'Pergunta do vídeo salva.'];
    case 'pergunta-video-remover': return ['admin/perguntas-video/remover', { module_id: text('module_id'), lesson_id: text('lesson_id'), id: text('id') }, 'Pergunta removida.'];
    case 'pergunta-remover': return ['admin/perguntas/remover', { module_id: text('module_id'), id: text('id') }, 'Pergunta removida.'];
    case 'certificado-nome': return ['admin/certificados/atualizar-nome', { user_id: text('user_id') }, null];
    case 'vincular': {
      const target = data.modules.find(module => module.id === text('module_id'));
      return ['admin/modulos', { id: target?.id, track_id: text('track_id'), title: target?.title, order: target?.order ?? 0, active: target?.active !== false }, 'Treinamento vinculado à trilha.'];
    }
    case 'convite': return ['admin/convites', { email: text('email') }, 'Convite enviado por e-mail.'];
    case 'migrar': return ['admin/migrar', { simular: element.dataset.simular === '1' }, null];
    default: return null;
  }
}

async function onSubmit(event) {
  const element = event.target.closest('form[data-admin]');
  if (!element) return;
  event.preventDefault();
  const [path, body, message] = request(element.dataset.admin, new FormData(element), element) ?? [];
  if (!path) return;
  if (['pergunta-remover', 'pergunta-video-remover'].includes(element.dataset.admin) && !window.confirm('Remover esta pergunta?')) return;
  const button = element.querySelector('button');
  button.disabled = true;
  try {
    const result = await ctx.api(path, body);
    const note = element.dataset.admin === 'usuario' && result.created ? (result.invited ? ' Convite enviado por e-mail.' : ' Não foi possível enviar o convite; use "Reenviar convite".') : '';
    const summary = element.dataset.admin === 'migrar'
      ? `${body.simular ? 'Simulação' : 'Importação concluída'}: ${result.tracks} trilhas, ${result.modules} treinamentos, ${result.moved} treinamentos movidos de trilha, ${result.certificates} certificados antigos e ${result.accounts} contas ${body.simular ? 'seriam' : 'foram'} acrescentados.`
      : element.dataset.admin === 'certificado-nome' ? `${result.updated} certificado(s) atualizado(s) com o nome atual.` : null;
    ctx.flash(summary ?? (message + note));
    // Depois de criar, abre o que foi criado para continuar o cadastro (aulas, perguntas, treinamentos da trilha).
    if (element.dataset.admin === 'modulo' && !body.id && result.id) location.hash = `#cadastro?editar=${result.id}`;
    if (element.dataset.admin === 'trilha' && !body.id && result.id) location.hash = `#trilhas?trilha=${result.id}`;
    await ctx.refresh();
  } catch (error) {
    ctx.flash(error.message, 'error');
  } finally {
    button.disabled = false;
  }
}

// Árvore de liberações: marcar/desmarcar um nível propaga para os níveis abaixo.
function onTreeChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.closest('.tree')) return;
  if (input.name === 'track') {
    const scope = input.closest('.tree-track');
    scope.querySelectorAll('input[name=module]').forEach(box => { box.disabled = !input.checked; if (input.checked) box.checked = true; });
    scope.querySelectorAll('input[name=lesson]').forEach(box => { box.disabled = !input.checked; if (input.checked) box.checked = true; });
    if (input.checked) scope.open = true;
  }
  if (input.name === 'module') {
    input.closest('.tree-module').querySelectorAll('input[name=lesson]').forEach(box => { box.checked = input.checked; box.disabled = !input.checked; });
  }
}

function onAdminInput(event) {
  if (event.target.id === 'admin-trainings-search') {
    const q = event.target.value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
    const rows = ctx.main.querySelectorAll('#admin-trainings-table tbody tr[data-search]');
    let count = 0;
    rows.forEach(row => {
      const match = !q || (row.dataset.search || '').includes(q);
      row.style.display = match ? '' : 'none';
      if (match) count++;
    });
    const countEl = ctx.main.querySelector('#admin-trainings-count');
    if (countEl) countEl.textContent = `${count} treinamento(s) encontrado(s)`;
  }
}

export function initAdmin(context) {
  ctx = context;
  ctx.main.addEventListener('submit', onSubmit);
  ctx.main.addEventListener('change', onTreeChange);
  ctx.main.addEventListener('input', onAdminInput);
}
