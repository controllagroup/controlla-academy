const catalog = JSON.parse(catalogText);
export const legacyCatalog = catalog;
const assets = new Map([
  ['/', [html, 'text/html']],
  ['/style.css', [css, 'text/css']],
  ['/app.js', [app, 'text/javascript']],
  ['/admin.js', [adminJs, 'text/javascript']],
  ['/watch-core.js', [watchCoreJs, 'text/javascript']],
  ['/watch.js', [watchJs, 'text/javascript']],
  ['/feedback.js', [feedbackJs, 'text/javascript']]
]);
const securityHeaders = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
};
const pagePolicy = [
  "default-src 'none'", "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com", "img-src 'self'",
  "connect-src 'self'", "frame-src https://www.youtube-nocookie.com",
  "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'"
].join('; ');
// O app carrega a API de player do YouTube (medição de tempo assistido); as demais páginas, não.
const appPolicy = pagePolicy.replace("script-src 'self'", "script-src 'self' https://www.youtube.com https://s.ytimg.com")
  .replace('frame-src https://www.youtube-nocookie.com', 'frame-src https://www.youtube-nocookie.com https://www.youtube.com')
  .replace("img-src 'self'", "img-src 'self' data:"); // ícones SVG embutidos no CSS
// Perguntas cadastradas só substituem o banco antigo a partir deste mínimo (evita liberar certificado com 1 pergunta).
const MIN_QUESTIONS = 5;
const questionsFor = (env, id) => { const own = env.access.questions?.get(id); return own?.length >= MIN_QUESTIONS ? own : bank[id]; };
const json = (data, status = 200) => Response.json(data, {status, headers:securityHeaders});
const deny = (message, status) => json({error:message}, status);
const escapeHtml = value => String(value??'').replace(/[&<>"']/g,character=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[character]));
const allowedOrigins = new Set([
  'https://controlla-academy.vercel.app',
  'https://controlla-academy-controlla-group.vercel.app',
  ...(typeof process !== 'undefined' ? (process.env.ACADEMY_ALLOWED_ORIGINS || '').split(',').map(value=>value.trim()).filter(Boolean) : [])
]);
const validOrigin = (request,url) => {
  const origin=request.headers.get('origin');
  return origin===url.origin||allowedOrigins.has(origin);
};

async function readPayload(request) {
  const reader=request.body?.getReader();
  if(!reader)return null;
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,text='';
  try {
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>4096){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    const data=JSON.parse(text+decoder.decode());
    return data&&typeof data==='object'&&!Array.isArray(data)?data:null;
  } catch { return null; }
}

function certificate(env, group, record, currentName, origin) {
  // Usa o nome atual do perfil; o nome gravado na emissão é só reserva.
  // O nome é o da emissão (o cadastro público mostra o mesmo); o do perfil é só reserva.
  const body=env.certificateHtml({name:record.certificate_name||currentName,moduleTitle:group.title,trackTitle:group.track,
    score:record.certified_score,total:record.certified_total??5,issuedAt:record.certified_at,certificateId:record.certificate_id,
    verifyUrl:origin+'/verificar/'+record.certificate_id});
  return new Response(body,{headers:{...securityHeaders,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':pagePolicy}});
}

async function assessment(env, db, group, user, get, post, payload, now, wantsCertificate, origin, starting=false) {
  const ref=db.collection('learners').doc(user.id).collection('assessments').doc(group.id);
  const snapshot=await ref.get();
  const record=snapshot.exists?snapshot.data():null;
  if(wantsCertificate&&get){
    if(!record?.certificate_id)return deny('Certificado ainda indisponível.',404);
    // Garante o cadastro público (certificados emitidos antes da verificação existir).
    const registryRef=db.collection('certificates').doc(record.certificate_id);
    if(!(await registryRef.get()).exists)await registryRef.set({user_id:user.id,module_id:group.id,name:record.certificate_name||user.name,score:record.certified_score,total:record.certified_total??5,
      issued_at:record.certified_at,module_title:group.title,track_title:group.track??''});
    return certificate(env,group,record,user.name,origin);
  }
  if(wantsCertificate||(!get&&!post))return deny('Página indisponível.',404);
  const progressSnapshot=await db.collection('learners').doc(user.id).collection('progress').get();
  const completed=new Set(progressSnapshot.docs.filter(doc=>doc.data().completed_at).map(doc=>doc.id));
  const videos=group.lessons.filter(lesson=>lesson.type==='video');
  const ready=videos.length>0&&videos.every(lesson=>completed.has(lesson.id));
  const questions=questionsFor(env,group.id);
  if(!questions)return post?deny('Este módulo não tem avaliação.',404):json({title:group.title,ready:false,best:null,certified:false,questions:[],unavailable:true});
  const limitMinutes=Number(group.assessment_minutes??0),limitSeconds=limitMinutes*60;
  const publicQuestions=()=>questions.map(({question,options})=>({question,options}));
  if(post&&starting){
    if(!ready)return deny('Conclua os vídeos do módulo antes de iniciar.',403);
    if(record?.certificate_id)return deny('A avaliação já foi aprovada.',409);
    const startedAt=Date.now();
    if(limitSeconds)await ref.set({attempt_started_ms:startedAt,attempt_limit_seconds:limitSeconds},{merge:true});
    return json({seconds:limitSeconds,expires_at:limitSeconds?startedAt+limitSeconds*1000:null,questions:publicQuestions()});
  }
  if(post){
    if(!ready)return deny('Conclua os vídeos do módulo antes de responder.',403);
    if(record?.certificate_id)return deny('A avaliação já foi aprovada.',409);
    // Limita tentativas para que ninguém consiga o certificado chutando respostas em massa.
    if(env.rateLimit&&!(await env.rateLimit('quiz:'+user.id+':'+group.id,6,60*60*1000)))
      return deny('Muitas tentativas. Aguarde um pouco antes de tentar de novo.',429);
    const {answers}=payload;
    if(!Array.isArray(answers)||answers.length!==questions.length||
      answers.some((value,index)=>!(limitSeconds>0&&value===null)&&(!Number.isInteger(value)||value<0||value>=questions[index].options.length))){
      return deny('Responda a todas as perguntas.',400);
    }
    const score=questions.reduce((count,question,index)=>count+Number(answers[index]===question.answer),0);
    const total=questions.length,passed=score>=Math.ceil(total*0.8),certificateId=passed?crypto.randomUUID():null;
    try{
      await db.runTransaction(async transaction=>{
        const current=await transaction.get(ref);
        if(current.data()?.certificate_id)throw new Error('ASSESSMENT_ALREADY_PASSED');
        if(limitSeconds){
          const started=current.data()?.attempt_started_ms;
          if(!started)throw new Error('ASSESSMENT_NOT_STARTED');
          if(Date.now()-started>(current.data().attempt_limit_seconds??limitSeconds)*1000+15000){
            transaction.set(ref,{attempt_started_ms:null,attempt_limit_seconds:null},{merge:true});
            throw new Error('ASSESSMENT_EXPIRED');
          }
        }
        transaction.set(ref,{
          attempt_started_ms:null,attempt_limit_seconds:null,
          best_score:Math.max(current.data()?.best_score??0,score),
          best_total:score>=(current.data()?.best_score??0)?total:(current.data()?.best_total??5),
          certified_score:passed?score:null,
          certified_total:passed?total:null,
          certificate_id:certificateId,
          certified_at:passed?now:null,
          certificate_name:passed?user.name:null
        },{merge:true});
        // Cadastro público mínimo para a página de verificação do certificado.
        if(passed)transaction.set(db.collection('certificates').doc(certificateId),{user_id:user.id,module_id:group.id,name:user.name,score,total,
          issued_at:now,module_title:group.title,track_title:group.track??''});
      });
    }catch(error){
      if(error.message==='ASSESSMENT_ALREADY_PASSED')return deny('A avaliação já foi aprovada.',409);
      if(error.message==='ASSESSMENT_NOT_STARTED')return deny('Clique em "Começar" para iniciar a avaliação com tempo.',409);
      if(error.message==='ASSESSMENT_EXPIRED')return json({error:'O tempo para responder acabou. Comece de novo.',expired:true},409);
      throw error;
    }
    return json({score,passed,total});
  }
  return json({title:group.title,ready,best:record?.best_score??null,best_total:record?.best_total??5,total:questions.length,certified:Boolean(record?.certificate_id),time_limit_minutes:limitMinutes,
    questions:ready&&!record?.certificate_id&&!limitSeconds?publicQuestions():[]});
}

async function api(request, env, url, user) {
  const get=request.method==='GET',post=request.method==='POST';
  let payload;
  if(post){
    const mediaType=request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
    if(!validOrigin(request,url)||mediaType!=='application/json')return deny('Solicitação inválida.',403);
    payload=await readPayload(request);
    if(!payload)return deny('Conteúdo inválido ou acima do limite.',400);
  }
  const db=env.firestore,now=new Date().toISOString();
  const assessmentRoute=/^\/api\/(avaliacoes|certificados)\/([a-z0-9-]+)(\/iniciar)?$/.exec(url.pathname);
  if(assessmentRoute){
    const wantsCertificate=assessmentRoute[1]==='certificados';
    // Certificados já emitidos valem mesmo se o módulo deixou de estar visível.
    const group=wantsCertificate?env.access.allModules.get(assessmentRoute[2]):env.access.moduleById.get(assessmentRoute[2]);
    if(assessmentRoute[3]&&(wantsCertificate||!post))return deny('Página indisponível.',404);
    return group?assessment(env,db,group,user,get,post,payload,now,wantsCertificate,url.origin,Boolean(assessmentRoute[3])):deny('Conteúdo indisponível.',404);
  }
  if(get&&url.pathname==='/api/home'){
    const learnerRef=db.collection('learners').doc(user.id);
    await db.runTransaction(async transaction=>{
      const current=await transaction.get(learnerRef);
      transaction.set(learnerRef,{id:user.id,email:user.email,name:user.name,
        first_access:current.data()?.first_access??now,last_access:now},{merge:true});
    });
    const progressSnapshot=await learnerRef.collection('progress').get();
    const allProgress=progressSnapshot.docs.map(doc=>({lesson_id:doc.id,...doc.data()}));
    const progress=allProgress.filter(row=>env.access.lessonIds.has(row.lesson_id));
    const watchSnapshot=await learnerRef.collection('watch').get();
    const watch=watchSnapshot.docs.map(doc=>({lesson_id:doc.id,wall_seconds:doc.data().wall_seconds??0,content_seconds:doc.data().content_seconds??0,
      unique_seconds:doc.data().unique_seconds??0,duration:doc.data().duration??0,max_rate:doc.data().max_rate??0,last_position:doc.data().last_position??0}));
    // Notas e resultados de quiz dos vídeos, só os da própria pessoa.
    const [ratingsSnapshot,quizSnapshot]=await Promise.all([learnerRef.collection('ratings').get(),learnerRef.collection('lessonquiz').get()]);
    const ratings=Object.fromEntries(ratingsSnapshot.docs.map(doc=>[doc.id,{stars:doc.data().stars,comment:doc.data().comment??''}]));
    const lesson_quiz=Object.fromEntries(quizSnapshot.docs.map(doc=>[doc.id,{attempts:doc.data().attempts??0,first_percent:doc.data().first_percent??null,
      best_percent:doc.data().best_percent??null,last_percent:doc.data().last_percent??null}]));
    const assessmentsSnapshot=await learnerRef.collection('assessments').get();
    const certificates=assessmentsSnapshot.docs.map(doc=>({module_id:doc.id,...doc.data()})).filter(row=>row.certificate_id)
      .map(row=>({module_id:row.module_id,title:env.access.allModules.get(row.module_id)?.title??row.module_id,
        track:env.access.allModules.get(row.module_id)?.track??'',certified_at:row.certified_at,certified_score:row.certified_score,
        certified_percent:Math.round(100*row.certified_score/(row.certified_total??5))}));
    // Histórico de módulos que deixaram de estar visíveis (trilha ocultada, empresa removida...).
    const visibleModules=new Set(env.access.catalog.map(module=>module.id));
    const assessmentById=new Map(assessmentsSnapshot.docs.map(doc=>[doc.id,doc.data()]));
    const history=[...env.access.allModules.values()].filter(module=>!visibleModules.has(module.id)).map(module=>{
      const rows=allProgress.filter(row=>module.lesson_ids?.includes(row.lesson_id)),assessed=assessmentById.get(module.id);
      return {module_id:module.id,title:module.title,track:module.track,lessons_total:module.lesson_ids?.length??0,lessons_accessed:rows.length,
        lessons_completed:rows.filter(row=>row.completed_at).length,best_score:assessed?.best_score??null,best_total:assessed?.best_total??5};
    }).filter(item=>item.lessons_accessed>0||item.best_score!==null);
    const withAssessment=env.access.catalog.map(module=>{
      const count=questionsFor(env,module.id)?.length||0;
      return {...module,has_assessment:count>0&&module.lessons.some(lesson=>lesson.type==='video'),question_count:count};
    });
    return json({user:{email:user.email,name:user.name},catalog:withAssessment,companies:env.access.companies,certificates,watch,history,ratings,lesson_quiz,
      progress,manager:user.manager,legacy:env.access.legacy,migrated:!env.access.legacy,isOwner:false,setup:false});
  }
  if(post&&url.pathname==='/api/progress'){
    const {id,action}=payload;
    if(!['open','complete','undo'].includes(action)||typeof id!=='string')return deny('Aula ou ação inválida.',400);
    if(!env.access.lessonIds.has(id))return deny('Conteúdo indisponível.',404);
    if(action==='complete'){
      // Trilhas que exigem assistir: a conclusão manual só vale com pelo menos 90% do vídeo coberto.
      const owner=env.access.catalog.find(module=>module.lessons.some(item=>item.id===id));
      const target=owner?.lessons.find(item=>item.id===id);
      if(owner?.require_watch&&target?.type==='video'){
        const watched=(await db.collection('learners').doc(user.id).collection('watch').doc(id).get()).data();
        if(!target.duration)return deny('A duração deste vídeo ainda não foi confirmada. Peça à Controlla para informá-la.',409);
        if(!watched||watched.unique_seconds/target.duration<0.9)return deny('Assista pelo menos 90% do vídeo para concluir.',409);
      }
    }
    const progressRef=db.collection('learners').doc(user.id).collection('progress').doc(id);
    await db.runTransaction(async transaction=>{
      const current=await transaction.get(progressRef),completedAt=action==='undo'?null:
        action==='complete'?(current.data()?.completed_at??now):(current.data()?.completed_at??null);
      transaction.set(progressRef,{opened_at:now,completed_at:completedAt},{merge:true});
    });
    const updated=await progressRef.get();
    return json({lesson_id:id,...updated.data()});
  }
  return deny('Página indisponível.',404);
}

export default {
  async fetch(request, env, user) {
    const url=new URL(request.url);
    if(!user){
      if(url.pathname==='/')return Response.redirect(new URL('/login',url),302);
      return deny('Entre com sua conta para acessar a Academia.',401);
    }
    if(request.method==='GET'&&url.pathname==='/controlla-logo.png'){
      return new Response(Uint8Array.from(atob(logo),character=>character.charCodeAt(0)),{
        headers:{...securityHeaders,'Content-Type':'image/png','Cache-Control':'private, max-age=86400'}
      });
    }
    if(url.pathname==='/admin.js'&&!user.manager)return deny('Disponível para administradores.',403);
    if(request.method==='GET'&&assets.has(url.pathname)){
      const [body,type]=assets.get(url.pathname);
      return new Response(body,{headers:{...securityHeaders,'Content-Type':type+'; charset=utf-8',
        ...(type==='text/html'?{'Content-Security-Policy':appPolicy}:{})}});
    }
    try{return await api(request,env,url,user);}
    catch(error){
      console.error('Academia API',url.pathname,error instanceof Error?error.message:'unknown');
      return deny('Não foi possível acessar os dados. Tente novamente.',503);
    }
  }
};

export const legacyQuestionCounts = Object.fromEntries(Object.entries(bank).map(([id, list]) => [id, list.length]));
