import { formatDuration, watchSummary } from '/watch-core.js';
import { ratingHtml, quizBlockHtml, quizFormHtml, quizResultHtml, clockText, timerHtml, minutesLabel, STAR_LABELS } from '/feedback.js';
const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const dialog = document.querySelector('#lesson');
const notice = document.querySelector('#notice');
const shapes = {
 home:'<path d="M3 10l9-7 9 7v10H3zM9 20v-6h6v6"/>',
 book:'<path d="M4 5h6a2 2 0 0 1 2 2v13a3 3 0 0 0-3-3H4zM20 5h-6a2 2 0 0 0-2 2v13a3 3 0 0 1 3-3h5z"/>',
 chart:'<path d="M4 4v16h16M8 15v-4m5 4V7m5 8V5"/>',
 people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-15a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2"/>',
 play:'<path d="m8 5 12 7-12 7z"/>',
 check:'<path d="m4 12 5 5L20 6"/>',
 user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
 file:'<path d="M6 3h8l4 4v14H6zM9 12h6m-6 4h6M14 3v5h4"/>'
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shapes[name]+'</svg>';
const tile = name => '<span class="tile">'+icon(name)+'</span>';
const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const status = row => row?.completed_at ? 'Concluído' : row ? 'Em andamento' : 'Não iniciado';
const statusClass = row => row?.completed_at ? 'done' : row ? 'doing' : 'todo';
const blank = message => '<p class="empty">'+esc(message)+'</p>';
const formatDate = value => value ? new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value)) : '—';
const route = () => location.hash.slice(1)||'inicio';
const menuToggle = document.querySelector('#menu-toggle');
const scrim = document.querySelector('#scrim');
const setMenu = open => {
  document.body.classList.toggle('menu-open',open);
  menuToggle.setAttribute('aria-expanded',String(open));
  menuToggle.setAttribute('aria-label',open?'Fechar menu':'Abrir menu');
};
menuToggle.addEventListener('click',()=>setMenu(!document.body.classList.contains('menu-open')));
scrim.addEventListener('click',()=>setMenu(false));
nav.addEventListener('click',event=>{if(event.target.closest('a'))setMenu(false);});
addEventListener('keydown',event=>{if(event.key==='Escape')setMenu(false);});
matchMedia('(min-width:901px)').addEventListener('change',event=>{if(event.matches)setMenu(false);});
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
const adminPages = ['empresas','usuarios','trilhas','cadastro','liberacoes'];
async function adminHtml(page,query) {
  if (!adminModule) {
    adminModule = await import('/admin.js');
    adminModule.initAdmin({main,api,esc,flash,refresh:async()=>{await load();await go();},reloadState:()=>load()});
  }
  return adminModule.adminPage(page,query);
}
let filter = '', track = '', teamTrack = '', teamPerson = '', teamCompany = '';
async function api(path,body) {
  const response = await fetch('/api/'+path,body===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error||'Não foi possível concluir a operação.');
  return data;
}
// kind 'error': fica mais tempo e em vermelho; as mensagens de sucesso somem em poucos segundos.
function flash(message,kind) {
  notice.textContent=message;
  notice.classList.toggle('error',kind==='error');
  clearTimeout(timer);
  timer=setTimeout(()=>{notice.textContent='';notice.classList.remove('error');},kind==='error'?12000:5500);
}
function renderAccount() {
  const initials=state.user.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
  document.querySelector('#account').innerHTML='<span class="avatar">'+esc(initials)+'</span><span><strong>'+esc(state.user.name)+'</strong><small>'+(state.manager?'Administrador':'Usuário')+(state.companies.length?' · '+esc(state.companies.map(company=>company.name).join(', ')):'')+'</small><form method="post" action="/logout"><button class="btn quiet">Sair</button></form></span>';
}
async function load() {
  state=await api('home');
  lessons=state.catalog.flatMap(group=>group.lessons);
  progress=new Map(state.progress.map(row=>[row.lesson_id,row]));
  watchByLesson=new Map(state.watch.map(row=>[row.lesson_id,row]));
  ratingMap=new Map(Object.entries(state.ratings??{}));
  quizMap=new Map(Object.entries(state.lesson_quiz??{}));
  renderAccount();
}
const completed = items => items.filter(item=>progress.get(item.id)?.completed_at).length;
function stat(label,value,symbol) {
  return '<div class="stat">'+tile(symbol)+'<div><strong>'+esc(value)+'</strong><small>'+esc(label)+'</small></div></div>';
}
function cards(groups, query='') {
  return groups.map((group,index)=>{
    const total=group.lessons.length, done=completed(group.lessons);
    const href='#modulo/'+group.id+(query?'?q='+encodeURIComponent(query):'');
    return '<a class="card" href="'+esc(href)+'">'+tile(['book','file','chart'][index%3])+'<h3>'+esc(group.title)+'</h3>'+(group.companies?.length?'<span class="chips">'+group.companies.map(name=>'<em>'+esc(name)+'</em>').join('')+'</span>':'')+'<small>'+total+' conteúdos · '+done+' concluídos</small><div class="progress" role="progressbar" aria-label="Progresso do módulo" aria-valuenow="'+done+'" aria-valuemax="'+total+'"><span style="width:'+(total?Math.round(100*done/total):0)+'%"></span></div></a>';
  }).join('');
}
function rowWatch(item) {
  const row=watchByLesson.get(item.id), total=item.duration||row?.duration;
  if(!row||!total)return total?' · '+formatDuration(total):'';
  return ' · '+Math.min(100,Math.round(100*row.unique_seconds/total))+'% assistido';
}
function rows(items) {
  return '<div class="rows">'+items.map(item=>'<button class="row" data-lesson="'+esc(item.id)+'">'+tile(item.type==='video'?'play':'file')+'<span><strong>'+esc(item.title)+'</strong><small>'+(item.type==='video'?'Vídeo'+rowWatch(item):'Material de apoio')+'</small></span><span class="pill '+statusClass(progress.get(item.id))+'">'+status(progress.get(item.id))+'</span></button>').join('')+'</div>';
}
function filtered() {
  const norm = value => value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('pt-BR');
  const q=norm(filter.trim());
  return state.catalog.filter(group=>(!track || track===group.track) && (!q || norm(group.title).includes(q)||group.lessons.some(item=>norm(item.title+' '+item.description).includes(q))));
}
function catalogSection() {
  if (!state.catalog.length) return '<section class="section"><h2>Módulos de treinamento</h2>'+blank('Você ainda não tem trilhas liberadas. Fale com a Controlla.')+'</section>';
  return '<section class="section"><h2>Módulos de treinamento</h2><div class="toolbar"><input id="filter" class="search" type="search" aria-label="Buscar módulos e aulas" placeholder="Buscar módulos e aulas" value="'+esc(filter)+'"><select id="track" aria-label="Filtrar por trilha"><option value="">Todas as trilhas</option>'+[...new Set(state.catalog.map(group=>group.track))].map(value=>'<option value="'+esc(value)+'" '+(track===value?'selected':'')+'>'+esc(value)+'</option>').join('')+'</select></div><div class="grid" id="cards"></div></section>';
}
function updateCards() {
  const grid=document.querySelector('#cards');
  if (!grid) return;
  const groups=filtered();
  grid.innerHTML=groups.length?cards(groups,filter.trim()):blank('Nenhum módulo encontrado.');
}
function home() {
  const latest=[...progress.values()].filter(row=>!row.completed_at).sort((a,b)=>b.opened_at.localeCompare(a.opened_at))[0];
  const next=lessons.find(item=>item.id===latest?.lesson_id)||lessons.find(item=>!progress.get(item.id)?.completed_at);
  return '<section class="hero"><div><span class="eyebrow">Treinamento</span><h1>Controlla Academy</h1><p>Aprenda no seu ritmo e acompanhe seu progresso nas trilhas liberadas para você.</p>'+(next?'<button class="btn" data-lesson="'+esc(next.id)+'">'+icon('play')+(progress.size?'Continuar treinamento':'Começar treinamento')+'</button>':'<a class="btn" href="#catalogo">Revisar módulos</a>')+'</div></section><div class="stats">'+stat('Módulos',state.catalog.length,'book')+stat('Vídeos',lessons.filter(item=>item.type==='video').length,'play')+stat('Conteúdos concluídos',completed(lessons),'check')+'</div>'+catalogSection();
}
function allVideosDone(group) {
  const videos=group.lessons.filter(item=>item.type==='video');
  return videos.length>0&&videos.every(item=>progress.get(item.id)?.completed_at);
}
function modulePage(id,query) {
  const group=state.catalog.find(item=>item.id===id);
  if (!group) return blank('Módulo indisponível.');
  const normalize=value=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
  const matches=query&&!normalize(group.title).includes(normalize(query))?group.lessons.filter(item=>normalize(item.title+' '+item.description).includes(normalize(query))):[];
  return '<a class="btn quiet" href="#catalogo">Todos os módulos</a><section class="section"><h1 class="page-title">'+esc(group.title)+'</h1><p class="sub">'+completed(group.lessons)+' de '+group.lessons.length+' conteúdos concluídos</p>'+(matches.length?'<h2 class="section">Resultados de busca</h2>'+rows(matches)+'<h2 class="section">Todas as aulas</h2>':'')+rows(group.lessons)+'</section>'+(group.has_assessment&&allVideosDone(group)?'<section class="panel section"><h2>Avaliação do módulo</h2><p class="sub">Responda às '+group.question_count+' perguntas. Com 80% de acertos ou mais, você recebe o certificado.'+(group.assessment_minutes?' Você terá <strong>'+minutesLabel(group.assessment_minutes)+'</strong> para responder depois de começar.':'')+'</p><div class="actions"><a class="btn" href="#avaliacao/'+esc(group.id)+'">Abrir avaliação</a></div></section>':'')+'';
}
function quizPage(id) {
  const group=state.catalog.find(item=>item.id===id);
  if (!group) return blank('Módulo indisponível.');
  const start='<a class="btn quiet" href="#modulo/'+id+'">Voltar ao módulo</a><section class="section"><h1 class="page-title">Avaliação do módulo</h1><p class="sub">'+esc(group.title)+'</p>';
  if (!quiz) return start+'<p class="sub" role="status">Carregando avaliação…</p></section>';
  const score=result?'<p class="assessment-result" role="status">'+(result.passed?'Aprovado':'Tente novamente')+' · '+result.score+' de '+result.total+' acertos ('+Math.round(100*result.score/result.total)+'%)</p>':'';
  if (quiz.unavailable) return start+'<p class="sub">Este módulo ainda não tem avaliação.</p></section>';
  if (quiz.certified) return start+score+'<p class="sub">Seu certificado de aproveitamento está disponível.</p><div class="actions"><a class="btn" href="/api/certificados/'+id+'" target="_blank" rel="noopener">Abrir certificado</a></div></section>';
  if (!quiz.ready) return start+'<p class="sub">Marque todos os vídeos do módulo como concluídos para liberar a avaliação.</p></section>';
  const timed=(quiz.time_limit_minutes||0)>0;
  if (timed&&!quizRun) return start+score+'<p class="sub">A avaliação tem <strong>'+minutesLabel(quiz.time_limit_minutes)+'</strong> para responder, contados a partir do clique em "Começar". Se o tempo acabar, as respostas marcadas até ali são enviadas.</p><div class="actions"><button class="btn" id="start-assessment" data-module="'+id+'">Começar a avaliação</button></div></section>';
  const questions=timed?quizRun.questions:quiz.questions;
  return start+score+'<p class="sub">Selecione uma alternativa por pergunta. A aprovação exige pelo menos 80% de acertos.</p><form class="quiz-form" id="quiz-form" data-module="'+id+'">'+(timed?timerHtml(quizRun.seconds):'')+questions.map((item,index)=>'<fieldset class="panel"><legend>'+esc((index+1)+'. '+item.question)+'</legend>'+item.options.map((option,value)=>'<label><input type="radio" name="q'+index+'" value="'+value+'" required> '+esc(option)+'</label>').join('')+'</fieldset>').join('')+'<button class="btn">Enviar respostas</button></form></section>';
}
function historySection() {
  if(!state.history?.length)return '';
  return '<section class="section"><h2>Histórico de conteúdos ocultados</h2><p class="sub">Você acessou estes módulos, mas eles não estão mais liberados. Seu progresso fica guardado.</p><div class="rows">'+state.history.map(item=>'<div class="row">'+tile('book')+'<span><strong>'+esc(item.title)+'</strong><small>'+esc(item.track)+' · '+item.lessons_completed+' de '+item.lessons_total+' aulas concluídas'+(item.best_score!==null?' · melhor nota '+item.best_score+' de '+item.best_total:'')+'</small></span></div>').join('')+'</div></section>';
}
function watchStats() {
  const summary=watchSummary(lessons,state.watch);
  if(!summary.wall&&!summary.totalSeconds)return '';
  return '<div class="stats">'+stat('Tempo assistido',formatDuration(summary.wall),'play')+stat('Vídeo coberto',summary.coveredPercent+'% ('+formatDuration(summary.coveredSeconds)+' de '+formatDuration(summary.totalSeconds)+')','check')+stat('Velocidade média',summary.averageRate+'x','chart')+'</div>';
}
function quizResultsSection() {
  const rows=lessons.filter(item=>quizMap.get(item.id)?.attempts).map(item=>{
    const stats=quizMap.get(item.id);
    return '<div class="row">'+tile('check')+'<span><strong>'+esc(item.title)+'</strong><small>Primeira tentativa '+stats.first_percent+'% · melhor '+stats.best_percent+'% · '+stats.attempts+' '+(stats.attempts===1?'tentativa':'tentativas')+'</small></span><span class="pill">'+stats.last_percent+'% na última</span></div>';
  });
  return rows.length?'<section class="section"><h2>Meus resultados nos quizzes dos vídeos</h2><div class="rows">'+rows.join('')+'</div></section>':'';
}
function myProgress() {
  const recent=[...progress.values()].sort((a,b)=>b.opened_at.localeCompare(a.opened_at)).map(row=>lessons.find(item=>item.id===row.lesson_id)).filter(Boolean);
  return '<h1 class="page-title">Meu progresso</h1><div class="stats">'+stat('Conteúdos acessados',recent.length,'play')+stat('Conteúdos concluídos',completed(lessons),'check')+stat('Módulos concluídos',state.catalog.filter(group=>completed(group.lessons)===group.lessons.length).length,'book')+'</div>'+watchStats()+'<section class="section"><h2>Atividade recente</h2>'+(recent.length?rows(recent):blank('Suas aulas e materiais acessados aparecerão aqui.'))+'</section><section class="section"><h2>Meus certificados</h2>'+(state.certificates.length?'<div class="rows">'+state.certificates.map(item=>'<a class="row" href="/api/certificados/'+esc(item.module_id)+'" target="_blank" rel="noopener">'+tile('check')+'<span><strong>'+esc(item.title)+'</strong><small>'+esc(item.track)+' · '+item.certified_percent+'% · '+formatDate(item.certified_at)+'</small></span><span class="pill done">Abrir certificado</span></a>').join('')+'</div>':blank('Seus certificados aparecerão aqui quando você for aprovado em uma avaliação.'))+'</section>'+quizResultsSection()+historySection()+'<section class="section"><h2>Progresso por módulo</h2><div class="grid section">'+cards(state.catalog)+'</div></section>';
}
function profilePage() {
  const companyNames=state.companies.map(company=>company.name).join(', ');
  return '<h1 class="page-title">Meu perfil</h1><p class="sub">Seus dados aparecem nos certificados.</p>'+
    '<section class="panel section"><h2>Dados pessoais</h2><form class="admin-form" id="profile-form">'+
    '<label>Nome completo (como deve aparecer no certificado)<input name="name" required minlength="2" maxlength="200" autocomplete="name" value="'+esc(state.user.name)+'"></label>'+
    '<label>E-mail<input value="'+esc(state.user.email)+'" readonly></label>'+
    (companyNames?'<label>Empresas<input value="'+esc(companyNames)+'" readonly></label>':'')+
    '<p class="sub">O e-mail e as empresas são definidos pela Controlla. O certificado traz o nome da data da aprovação: corrija o nome antes de fazer a avaliação. Para atualizar um certificado já emitido, peça à Controlla.</p>'+
    '<div class="actions"><button class="btn">Salvar dados</button></div></form></section>'+
    '<section class="panel section"><h2>Alterar senha</h2><form class="admin-form" id="password-form">'+
    '<input class="vh" type="text" name="username" autocomplete="username" tabindex="-1" aria-hidden="true" value="'+esc(state.user.email)+'">'+
    '<label>Senha atual<input type="password" name="current_password" autocomplete="current-password" required maxlength="256"></label>'+
    '<label>Nova senha (mínimo de 8 caracteres)<input type="password" name="new_password" autocomplete="new-password" required minlength="8" maxlength="128"></label>'+
    '<label>Confirmar nova senha<input type="password" name="confirm_password" autocomplete="new-password" required minlength="8" maxlength="128"></label>'+
    '<p class="sub">Ao alterar a senha, as outras sessões abertas são encerradas.</p>'+
    '<div class="actions"><button class="btn">Alterar senha</button></div></form></section>';
}
const panelQuery = (extra = {}) => {
  const query = new URLSearchParams(extra);
  if (teamCompany) query.set('empresa', teamCompany);
  if (teamTrack) query.set('trilha', teamTrack);
  const text = query.toString();
  return text ? '?' + text : '';
};
async function loadTeam() { team=await api('admin/painel'+panelQuery()); }
const hours = seconds => formatDuration(seconds);
function qualitySection() {
  const rows=(team.quality||[]).map(row=>'<tr><td><strong>'+esc(row.lesson)+'</strong><small>'+esc(row.module)+' · '+esc(row.track)+'</small>'+(row.comments.length?'<details><summary>Comentários ('+row.comments.length+')</summary><ul>'+row.comments.map(item=>'<li>'+esc(item.user)+' ('+item.stars+'★): '+esc(item.comment)+'</li>').join('')+'</ul></details>':'')+'</td><td>'+(row.average!==null?row.average+' ★ <small>('+row.ratings+' '+(row.ratings===1?'avaliação':'avaliações')+')</small>':'—')+'</td><td>'+(row.quizTakers?row.quizFirstAverage+'% <small>na 1ª tentativa · melhor '+row.quizBestAverage+'% · '+row.quizTakers+' '+(row.quizTakers===1?'pessoa':'pessoas')+'</small>':'—')+'</td></tr>').join('')||'<tr><td colspan="3">Ainda não há notas nem quizzes respondidos.</td></tr>';
  return '<section class="panel section"><h2>Qualidade dos vídeos</h2><p class="sub">Notas de 1 a 5 estrelas e acerto nos quizzes. Os vídeos com menor nota aparecem primeiro, para você saber o que melhorar.</p><div class="table-wrap"><table><thead><tr><th>Vídeo</th><th>Nota média</th><th>Acerto no quiz</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
}
function teamRows() {
  const query=teamPerson.trim().toLocaleLowerCase('pt-BR');
  const users=team.users.filter(user=>!query||(user.name+' '+user.email).toLocaleLowerCase('pt-BR').includes(query));
  const byUser=Map.groupBy(team.details,row=>row.userId);
  return users.map(user=>{
    const items=byUser.get(user.id)||[];
    const detail=items.length?'<details><summary>Ver aulas</summary><ul>'+items.map(row=>'<li>'+esc(row.lesson)+' · '+esc(row.status)+(row.watchedPercent!==null?' · '+row.watchedPercent+'% assistido':'')+(row.wallSeconds?' · '+hours(row.wallSeconds)+(row.maxRate?' (até '+row.maxRate+'x)':''):'')+(row.stars?' · nota '+row.stars+'★':'')+(row.quizFirstPercent!==null&&row.quizFirstPercent!==undefined?' · quiz: '+row.quizFirstPercent+'% na 1ª tentativa (melhor '+row.quizBestPercent+'%, '+row.quizAttempts+' '+(row.quizAttempts===1?'tentativa':'tentativas')+')':'')+'</li>').join('')+'</ul></details>':'';
    return '<tr><td><strong>'+esc(user.name)+'</strong>'+(user.active?'':' <span class="pill off">Inativo</span>')+'<small>'+esc(user.email)+'</small>'+detail+'</td><td>'+esc(user.companies||'—')+'</td><td>'+formatDate(user.lastAccess)+'</td><td>'+user.lessonsCompleted+' / '+user.lessonsTotal+' ('+user.completedPercent+'%)</td><td>'+hours(user.wallSeconds)+'</td><td>'+(user.totalSeconds?user.coveredPercent+'%':'—')+'</td><td>'+(user.wallSeconds?user.averageRate+'x':'—')+'</td><td>'+(user.quizzesTaken?user.quizFirstAverage+'% <small>('+user.quizzesTaken+' '+(user.quizzesTaken===1?'quiz':'quizzes')+')</small>':'—')+'</td></tr>';
  }).join('')||'<tr><td colspan="8">Nenhum usuário encontrado.</td></tr>';
}
function teamPage() {
  if (!state.manager) return blank('O painel está disponível para administradores.');
  if (!team) return '<p role="status">Carregando acompanhamento…</p>';
  const active=team.users.filter(user=>user.active);
  const options=(items,key,label,selected)=>items.map(item=>'<option value="'+esc(item[key])+'" '+(selected===item[key]?'selected':'')+'>'+esc(item[label])+'</option>').join('');
  const exportLink=kind=>'/api/admin/relatorio'+panelQuery({tipo:kind});
  const companyRows=team.byCompany.map(row=>'<tr><td><strong>'+esc(row.name)+'</strong><small>'+(row.type==='interna'?'Interna':'Externa')+'</small></td><td>'+row.users+'</td><td>'+row.withActivity+'</td><td>'+row.averageCompletedPercent+'%</td><td>'+hours(row.wallSeconds)+'</td><td>'+row.certificates+'</td></tr>').join('')||'<tr><td colspan="6">Nenhuma empresa.</td></tr>';
  const trackRows=team.byTrack.map(row=>'<tr><td><strong>'+esc(row.title)+'</strong></td><td>'+row.withAccess+'</td><td>'+row.started+'</td><td>'+row.completed+'</td><td>'+hours(row.wallSeconds)+'</td></tr>').join('')||'<tr><td colspan="5">Nenhuma trilha.</td></tr>';
  return '<h1 class="page-title">Painel de acompanhamento</h1><p class="sub">Progresso, tempo assistido e velocidade por empresa, trilha e usuário. Use os filtros e exporte em CSV para planilha.</p>'+
    '<div class="stats">'+stat('Usuários ativos',active.length,'people')+stat('Com atividade',active.filter(user=>user.lessonsAccessed>0).length,'play')+stat('Aulas concluídas',active.reduce((sum,user)=>sum+user.lessonsCompleted,0),'check')+'</div>'+
    '<section class="panel section"><div class="toolbar"><select id="team-company" aria-label="Filtrar por empresa"><option value="">Todas as empresas</option>'+options(team.companies,'id','name',teamCompany)+'</select><select id="team-track" aria-label="Filtrar por trilha"><option value="">Todas as trilhas</option>'+options(team.tracks,'id','title',teamTrack)+'</select><span class="actions"><a class="btn quiet" href="'+esc(exportLink('resumo'))+'">Exportar resumo (CSV)</a><a class="btn quiet" href="'+esc(exportLink('detalhe'))+'">Exportar detalhe por aula (CSV)</a><a class="btn quiet" href="'+esc(exportLink('qualidade'))+'">Exportar qualidade dos vídeos (CSV)</a></span></div></section>'+
    '<section class="panel section"><h2>Por empresa</h2><div class="table-wrap"><table><thead><tr><th>Empresa</th><th>Usuários</th><th>Com atividade</th><th>% concluído (média)</th><th>Tempo assistido</th><th>Certificados</th></tr></thead><tbody>'+companyRows+'</tbody></table></div></section>'+
    '<section class="panel section"><h2>Por trilha</h2><div class="table-wrap"><table><thead><tr><th>Trilha</th><th>Usuários com acesso</th><th>Iniciaram</th><th>Concluíram</th><th>Tempo assistido</th></tr></thead><tbody>'+trackRows+'</tbody></table></div></section>'+
    qualitySection()+
    '<section class="panel section"><h2>Por usuário</h2><div class="toolbar"><input id="person" type="search" aria-label="Buscar usuário" placeholder="Buscar nome ou e-mail" value="'+esc(teamPerson)+'"></div><div class="table-wrap"><table><thead><tr><th>Usuário</th><th>Empresas</th><th>Último acesso</th><th>Aulas concluídas</th><th>Tempo assistido</th><th>Vídeo coberto</th><th>Velocidade média</th><th>Quizzes dos vídeos</th></tr></thead><tbody id="team-rows">'+teamRows()+'</tbody></table></div></section>';
}
function render() {
  const [page,query]=route().split('?');
  const active=(page.startsWith('modulo/')||page.startsWith('avaliacao/'))?'catalogo':page;
  const links=[['inicio','Início','home'],['catalogo','Treinamentos','book'],['progresso','Meu progresso','chart'],['perfil','Meu perfil','user']];
  if (state.manager) links.push(['empresas','Empresas','people'],['usuarios','Usuários','people'],['trilhas','Trilhas','book'],['cadastro','Cadastro de treinamentos','file'],['liberacoes','Liberações','check'],['gestao','Painel','chart']);
  nav.innerHTML=links.map(([id,label,symbol])=>'<a href="#'+id+'" '+(id===active?'aria-current="page"':'')+'>'+icon(symbol)+esc(label)+'</a>').join('');
  let body;
  if(page==='catalogo') body='<h1 class="page-title">Treinamentos</h1><p class="sub">Encontre aulas e materiais das suas trilhas.</p>'+catalogSection();
  else if(page.startsWith('modulo/')) body=modulePage(page.split('/')[1],new URLSearchParams(query).get('q'));
  else if(page.startsWith('avaliacao/')) body=quizPage(page.split('/')[1]);
  else if(page==='progresso') body=myProgress();
  else if(page==='perfil') body=profilePage();
  else if(page==='gestao') body=teamPage();
  else if(adminPages.includes(page)&&state.manager) body=adminBody??'<p role="status">Carregando…</p>';
  else body=home();
  const crumbs = {
    inicio: 'Início', catalogo: 'Treinamentos', progresso: 'Meu progresso', perfil: 'Meu perfil',
    gestao: 'Painel', empresas: 'Empresas', usuarios: 'Usuários', trilhas: 'Trilhas',
    cadastro: 'Cadastro de treinamentos', liberacoes: 'Liberações'
  };
  const sectionLabel = page.startsWith('modulo/') ? 'Módulo' : page.startsWith('avaliacao/') ? 'Avaliação' : (crumbs[page] || 'Treinamento');
  main.innerHTML='<p class="crumb"><span>Controlla Group</span><span class="crumb-sep">/</span><span>'+esc(sectionLabel)+'</span></p>'+body;
  updateCards();
}
async function go() {
  if(!state)return;
  if(dialog.open)dialog.close();
  team=null;
  adminBody=null;
  quiz=null;
  result=null;
  quizRun=null;
  stopQuizTimer();
  render();
  window.scrollTo({top:0});
  const assessmentRoute = route();
  const match = /^avaliacao\/([a-z0-9-]+)$/.exec(assessmentRoute);
  if (match && state.catalog.some(group=>group.id===match[1])) {
    try {
      const data=await api('avaliacoes/'+match[1]);
      if(route()===assessmentRoute){quiz=data;render();}
    } catch(error) { if(route()===assessmentRoute) main.innerHTML=blank(error.message); }
  }
  if(route()==='gestao'&&state.manager) {
    try { await loadTeam();if(route()==='gestao')render(); }
    catch(error) { if(route()==='gestao')main.innerHTML=blank(error.message); }
  }
  const adminRoute=route(), [adminPage,adminQuery]=adminRoute.split('?');
  if(adminPages.includes(adminPage)&&state.manager) {
    try { const html=await adminHtml(adminPage,adminQuery||'');if(route()===adminRoute){adminBody=html;render();} }
    catch(error) { if(route()===adminRoute)main.innerHTML=blank(error.message); }
  }
}
function lessonActions(item) {
  return '<a class="btn quiet" href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">'+(item.type==='video'?'Abrir no YouTube':'Abrir material no Drive')+'</a><button class="btn" id="complete" '+(busy?'disabled':'')+'>'+icon('check')+(progress.get(item.id)?.completed_at?'Desmarcar conclusão':'Marcar como concluído')+'</button>';
}
async function openLesson(id) {
  const item=lessons.find(lesson=>lesson.id===id);
  if(!item||busy)return;
  currentLesson=item;
  busy=true;
  dialog.innerHTML='<header class="dialog-head"><h2 id="lesson-title">'+esc(item.title)+'</h2><button class="btn quiet" id="close">Fechar</button></header>'+(item.description?'<p class="description">'+esc(item.description)+'</p>':'')+(item.video?'<div class="player"><div id="yt-mount-'+(item.mountId=++playerSeq)+'"></div></div><p class="sub" id="watch-info" aria-live="polite">'+watchText(item.id)+'</p>':'')+'<div id="rating-block">'+ratingHtml(ratingMap.get(item.id))+'</div><div id="quiz-block">'+quizBlockFor(item)+'</div><p class="sub" id="lesson-status" aria-live="polite">Registrando acesso…</p><div class="actions">'+lessonActions(item)+'</div>';
  draftStars=ratingMap.get(item.id)?.stars??0;
  dialog.showModal();
  try { progress.set(id,await api('progress',{id,action:'open'})); }
  catch(error) { flash(error.message,'error'); }
  finally { busy=false;refreshLesson(item); }
  if(item.video&&currentLesson===item)await startMeasuring(item);
}
const watchText = id => {
  const row=watchByLesson.get(id), total=lessons.find(lesson=>lesson.id===id)?.duration||row?.duration;
  if(!row) return total?'Duração: '+formatDuration(total)+'.':'';
  const percent=total?Math.min(100,Math.round(100*row.unique_seconds/total)):0;
  return 'Assistido: '+percent+'% do vídeo · tempo real '+formatDuration(row.wall_seconds)+' · velocidade máxima '+(row.max_rate||1)+'x';
};
async function startMeasuring(item) {
  const info=dialog.querySelector('#watch-info');
  const mount=dialog.querySelector('#yt-mount-'+item.mountId);
  if(!mount)return;
  const send=async(report,options)=>{
    try {
      const response=await fetch('/api/watch',{method:'POST',keepalive:Boolean(options.keepalive),headers:{'Content-Type':'application/json'},body:JSON.stringify({lesson_id:item.id,...report})});
      const data=await response.json();
      if(!response.ok)return;
      watchByLesson.set(item.id,{lesson_id:item.id,wall_seconds:data.wall_seconds,content_seconds:data.content_seconds,unique_seconds:data.unique_seconds,duration:data.duration,max_rate:data.max_rate});
      if(data.completed&&!progress.get(item.id)?.completed_at){progress.set(item.id,{...progress.get(item.id),completed_at:new Date().toISOString()});flash('Aula concluída automaticamente.');}
      const label=dialog.querySelector('#watch-info');
      if(currentLesson===item&&label)label.textContent=watchText(item.id);
      if(currentLesson===item)refreshLesson(item);
    } catch { /* sem rede: o próximo envio tenta de novo */ }
  };
  const { startWatching }=await import('/watch.js');
  const cancelled=()=>currentLesson!==item;
  const started=await startWatching({mount:'yt-mount-'+item.mountId,video:item.video,onSend:send,cancelled});
  if(cancelled()){started?.stop();return;} // outra aula foi aberta enquanto o player carregava
  watcher=started;
  if(!watcher){
    mount.outerHTML='<iframe title="'+esc(item.title)+'" src="https://www.youtube-nocookie.com/embed/'+esc(item.video)+'" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';
    if(info)info.textContent='Não foi possível medir o tempo assistido neste navegador (bloqueador de conteúdo ou rede).';
  }
}
function refreshLesson(item) {
  render();
  if(!dialog.open||currentLesson!==item)return;
  // O quiz libera quando o vídeo é concluído; não mexe no bloco se há um quiz aberto.
  const completedNow=Boolean(progress.get(item.id)?.completed_at);
  if(item.quizCompleted!==completedNow&&!dialog.querySelector('#video-quiz,.quiz-result')){
    item.quizCompleted=completedNow;
    const block=dialog.querySelector('#quiz-block');
    if(block)block.innerHTML=quizBlockFor(item);
  }
  dialog.querySelector('#lesson-status').textContent=status(progress.get(item.id));
  const complete=dialog.querySelector('#complete');
  complete.disabled=busy;
  complete.innerHTML=icon('check')+(progress.get(item.id)?.completed_at?'Desmarcar conclusão':'Marcar como concluído');
}
dialog.addEventListener('close',()=>{stopQuizTimer();watcher?.stop();watcher=null;currentLesson=null;dialog.innerHTML='';});
const quizBlockFor = item => {
  item.quizCompleted=Boolean(progress.get(item.id)?.completed_at);
  return quizBlockHtml({count:item.quiz_count||0,completed:item.quizCompleted,stats:quizMap.get(item.id),minutes:item.quiz_minutes||0});
};
function paintStars(value) {
  draftStars=value;
  dialog.querySelectorAll('.star').forEach(button=>{const on=Number(button.dataset.stars)<=value;button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));});
  const hint=dialog.querySelector('#rating-hint');
  if(hint)hint.textContent=value?'Sua nota: '+value+' de 5 ('+STAR_LABELS[value-1]+').':'Toque em uma estrela de 1 a 5.';
}
async function sendRating() {
  const item=currentLesson;
  if(!draftStars){flash('Escolha de 1 a 5 estrelas.','error');return;}
  const send=dialog.querySelector('#send-rating');
  if(send)send.disabled=true;
  try {
    const data=await api('nota',{lesson_id:item.id,stars:draftStars,comment:dialog.querySelector('#rating-comment')?.value??''});
    ratingMap.set(item.id,{stars:data.stars,comment:data.comment});
    flash('Obrigado! Sua nota foi registrada.');
    if(currentLesson===item&&send)send.textContent='Atualizar nota';
  } catch(error) { flash(error.message,'error'); }
  finally { if(send)send.disabled=false; }
}
async function openQuiz() {
  const item=currentLesson;
  try {
    const timed=(item.quiz_minutes||0)>0;
    const data=timed?await api('quiz-video/'+item.id+'/iniciar',{}):await api('quiz-video/'+item.id);
    if(currentLesson!==item||!dialog.open)return;
    if(!timed&&!data.ready){flash('Conclua o vídeo para liberar o quiz.','error');return;}
    const area=dialog.querySelector('#quiz-area');
    area.innerHTML=quizFormHtml(data.questions,timed?data.seconds:0);
    area.scrollIntoView({block:'nearest',behavior:'smooth'});
    if(timed)runQuizTimer(data.seconds,()=>{
      const form=dialog.querySelector('#video-quiz');
      if(form){flash('O tempo acabou. Enviando as respostas marcadas…','error');form.noValidate=true;form.requestSubmit();}
    });
  } catch(error) { flash(error.message,'error'); }
}
dialog.addEventListener('submit',async event=>{
  if(event.target.id!=='video-quiz'||!currentLesson)return;
  event.preventDefault();
  const item=currentLesson, form=event.target, fields=new FormData(form), button=form.querySelector('button');
  button.disabled=true;
  try {
    const answers=Array.from({length:form.querySelectorAll('fieldset').length},(_,index)=>fields.has('q'+index)?Number(fields.get('q'+index)):null);
    const result=await api('quiz-video/'+item.id,{answers});
    stopQuizTimer();
    quizMap.set(item.id,result.stats);
    if(currentLesson!==item||!dialog.open)return;
    dialog.querySelector('#quiz-area').innerHTML=quizResultHtml(result);
  } catch(error) {
    if(currentLesson!==item||!dialog.open)return;
    flash(error.message,'error');
    // Prazo vencido ou quiz não iniciado: volta para o botão de começar.
    if(/Comece de novo|Começar/.test(error.message)){stopQuizTimer();dialog.querySelector('#quiz-area').innerHTML='';}
    else button.disabled=false;
  }
});
dialog.addEventListener('click',async event=>{
  const star=event.target.closest('.star');
  if(star&&currentLesson){paintStars(Number(star.dataset.stars));return;}
  if(event.target.closest('#send-rating')&&currentLesson){await sendRating();return;}
  if((event.target.closest('#open-quiz')||event.target.closest('#retry-quiz'))&&currentLesson){await openQuiz();return;}
  if(event.target.closest('#close'))dialog.close();
  if(!event.target.closest('#complete')||busy||!currentLesson)return;
  const item=currentLesson;
  const action=progress.get(item.id)?.completed_at?'undo':'complete';
  busy=true;
  dialog.querySelector('#complete').disabled=true;
  try { progress.set(item.id,await api('progress',{id:item.id,action}));flash(action==='undo'?'Conclusão removida.':'Conclusão registrada.'); }
  catch(error) { flash(error.message,'error'); }
  finally { busy=false;refreshLesson(item); }
});
main.addEventListener('input',event=>{
  if(event.target.id==='filter'){filter=event.target.value;updateCards();}
  if(event.target.id==='person'){teamPerson=event.target.value;document.querySelector('#team-rows').innerHTML=teamRows();}
});
main.addEventListener('change',event=>{
  if(event.target.id==='track'){track=event.target.value;updateCards();}
  if(event.target.id==='team-track'||event.target.id==='team-company'){
    if(event.target.id==='team-track')teamTrack=event.target.value;else teamCompany=event.target.value;
    loadTeam().then(()=>{if(route()==='gestao')render();}).catch(error=>flash(error.message,'error'));
  }
});
main.addEventListener('click',async event=>{
  const begin=event.target.closest('#start-assessment');
  if(begin){
    const id=begin.dataset.module;
    begin.disabled=true;
    try {
      const data=await api('avaliacoes/'+id+'/iniciar',{});
      if(route()!=='avaliacao/'+id)return;
      quizRun={questions:data.questions,seconds:data.seconds};
      result=null;
      render();
      runQuizTimer(data.seconds,()=>{
        const form=main.querySelector('#quiz-form');
        if(form){flash('O tempo acabou. Enviando as respostas marcadas…','error');form.noValidate=true;form.requestSubmit();}
      });
    } catch(error) { flash(error.message,'error');begin.disabled=false; }
    return;
  }
  const lesson=event.target.closest('[data-lesson]');
  if(lesson)await openLesson(lesson.dataset.lesson);
});
main.addEventListener('submit',async event=>{
  if(event.target.dataset.admin)return;
  event.preventDefault();
  const form=event.target, fields=new FormData(form), submit=form.querySelector('button');
  submit.disabled=true;
  try {
    if(form.id==='profile-form'){
      const data=await api('perfil',{name:fields.get('name')});
      state.user.name=data.name;
      renderAccount();
      render();
      flash('Dados salvos. O novo nome vale para as próximas avaliações.');
    }
    if(form.id==='password-form'){
      if(fields.get('new_password')!==fields.get('confirm_password'))throw new Error('A confirmação não confere com a nova senha.');
      await api('senha',{current_password:fields.get('current_password'),new_password:fields.get('new_password')});
      form.reset();
      flash('Senha alterada. Voltando ao início…');
      setTimeout(()=>location.assign('/'),1400);
    }
    if(form.id==='quiz-form'){
      const id=form.dataset.module;
      const count=quizRun?quizRun.questions.length:quiz.questions.length;
      let response;
      try { response=await api('avaliacoes/'+id,{answers:Array.from({length:count},(_,i)=>fields.has('q'+i)?Number(fields.get('q'+i)):null)}); }
      catch(error) {
        if(quizRun&&/Comece de novo|Começar/.test(error.message)&&route()==='avaliacao/'+id){stopQuizTimer();quizRun=null;render();}
        throw error;
      }
      stopQuizTimer();
      if(route()==='avaliacao/'+id){
        quizRun=null;
        result=response;
        if(response.passed)quiz={...quiz,certified:true};
        render();
        main.querySelector('.assessment-result')?.scrollIntoView({block:'center'});
      }
    }
  } catch(error){flash(error.message,'error');}
  finally {submit.disabled=false;}
});
function labelTables() {
  for (const table of main.querySelectorAll('table')) {
    const heads=[...table.querySelectorAll('thead th')].map(cell=>cell.textContent.trim());
    for (const row of table.querySelectorAll('tbody tr')) [...row.children].forEach((cell,index)=>{if(heads[index]&&cell.dataset.label!==heads[index])cell.dataset.label=heads[index];});
  }
}
new MutationObserver(labelTables).observe(main,{childList:true,subtree:true});
window.addEventListener('hashchange',go);
try { await load();await go(); }
catch(error) { main.innerHTML=blank(error.message)+'<div class="actions"><a class="btn quiet" href="/">Tentar novamente</a></div>'; }
