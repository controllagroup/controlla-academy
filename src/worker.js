const catalog = JSON.parse(catalogText);
const lessonIds = new Set(catalog.flatMap(group => group.lessons.map(lesson => lesson.id)));
const assets = new Map([
  ['/', [html, 'text/html']],
  ['/style.css', [css, 'text/css']],
  ['/app.js', [app, 'text/javascript']]
]);
const securityHeaders = {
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
const json = (data, status = 200) => Response.json(data, {status, headers:securityHeaders});
const deny = (message, status) => json({error:message}, status);
const escapeHtml = value => String(value??'').replace(/[&<>"']/g,character=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[character]));
const modules = new Map(catalog.map(group=>[group.id,group]));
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

function certificate(group, record) {
  const date=new Intl.DateTimeFormat('pt-BR',{dateStyle:'long',timeZone:'America/Sao_Paulo'})
    .format(new Date(record.certified_at));
  const body='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width"><title>Certificado | Controlla Academy</title>'+
    '<style>@page{size:A4 landscape;margin:12mm}body{margin:0;background:#f7f8fb;color:#040b2d;font:1rem system-ui}'+
    'main{max-width:900px;margin:32px auto;padding:48px 28px;text-align:center;background:white;border:3px solid #04155d}'+
    'header{background:#040b2d;padding:16px;display:inline-block;border-radius:8px}img{width:150px;height:auto}'+
    'h1{font-size:clamp(1.8rem,5vw,3.3rem)}h2{font-size:2rem;overflow-wrap:anywhere}strong{color:#04155d}'+
    'footer{border-top:1px solid #dce1ed;margin-top:28px;padding-top:18px}p{line-height:1.5}'+
    '@media print{body{background:white}main{margin:0;padding:20px;border:2px solid #04155d;break-inside:avoid}aside{display:none}'+
    'header{print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body><main>'+
    '<header><img src="/controlla-logo.png" alt="Controlla"></header><p>CONTROLLA ACADEMY</p>'+
    '<h1>Certificado de aproveitamento</h1><p>Certificamos que</p><h2>'+escapeHtml(record.certificate_name)+'</h2>'+
    '<p>concluiu o módulo <strong>'+escapeHtml(group.title)+'</strong> da trilha de SAP Business One.</p>'+
    '<p><strong>Aproveitamento de '+(record.certified_score*20)+'%</strong> · '+record.certified_score+' de 5 acertos</p>'+
    '<footer><p>Emitido em '+escapeHtml(date)+' · Identificador '+escapeHtml(record.certificate_id)+'</p></footer>'+
    '<aside>Use a opção Imprimir do navegador para salvar em PDF.</aside></main></body></html>';
  return new Response(body,{headers:{...securityHeaders,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':pagePolicy}});
}

async function assessment(db, group, user, get, post, payload, now, wantsCertificate) {
  const ref=db.collection('learners').doc(user.id).collection('assessments').doc(group.id);
  const snapshot=await ref.get();
  const record=snapshot.exists?snapshot.data():null;
  if(wantsCertificate&&get)return record?.certificate_id?certificate(group,record):deny('Certificado ainda indisponível.',404);
  if(wantsCertificate||(!get&&!post))return deny('Página indisponível.',404);
  const progressSnapshot=await db.collection('learners').doc(user.id).collection('progress').get();
  const completed=new Set(progressSnapshot.docs.filter(doc=>doc.data().completed_at).map(doc=>doc.id));
  const ready=group.lessons.filter(lesson=>lesson.type==='video').every(lesson=>completed.has(lesson.id));
  const questions=bank[group.id];
  if(post){
    if(!ready)return deny('Conclua os vídeos do módulo antes de responder.',403);
    if(record?.certificate_id)return deny('A avaliação já foi aprovada.',409);
    const {answers}=payload;
    if(!Array.isArray(answers)||answers.length!==questions.length||
      answers.some((value,index)=>!Number.isInteger(value)||value<0||value>=questions[index].options.length)){
      return deny('Responda às cinco perguntas.',400);
    }
    const score=questions.reduce((count,question,index)=>count+Number(answers[index]===question.answer),0);
    const passed=score>=4;
    try{
      await db.runTransaction(async transaction=>{
        const current=await transaction.get(ref);
        if(current.data()?.certificate_id)throw new Error('ASSESSMENT_ALREADY_PASSED');
        transaction.set(ref,{
          best_score:Math.max(current.data()?.best_score??0,score),
          certified_score:passed?score:null,
          certificate_id:passed?crypto.randomUUID():null,
          certified_at:passed?now:null,
          certificate_name:passed?user.name:null
        },{merge:true});
      });
    }catch(error){
      if(error.message==='ASSESSMENT_ALREADY_PASSED')return deny('A avaliação já foi aprovada.',409);
      throw error;
    }
    return json({score,passed});
  }
  return json({title:group.title,ready,best:record?.best_score??null,certified:Boolean(record?.certificate_id),
    questions:ready&&!record?.certificate_id?questions.map(({question,options})=>({question,options})):[]});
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
  const assessmentRoute=/^\/api\/(avaliacoes|certificados)\/([a-z0-9-]+)$/.exec(url.pathname);
  if(assessmentRoute){
    const group=modules.get(assessmentRoute[2]);
    return group?assessment(db,group,user,get,post,payload,now,assessmentRoute[1]==='certificados'):deny('Módulo indisponível.',404);
  }
  if(get&&url.pathname==='/api/home'){
    const learnerRef=db.collection('learners').doc(user.id);
    await db.runTransaction(async transaction=>{
      const current=await transaction.get(learnerRef);
      transaction.set(learnerRef,{id:user.id,email:user.email,name:user.name,
        first_access:current.data()?.first_access??now,last_access:now},{merge:true});
    });
    const progressSnapshot=await learnerRef.collection('progress').get();
    const progress=progressSnapshot.docs.map(doc=>({lesson_id:doc.id,...doc.data()}))
      .filter(row=>lessonIds.has(row.lesson_id));
    return json({user:{email:user.email,name:user.name},catalog,progress,manager:user.manager,isOwner:false,setup:false});
  }
  if(post&&url.pathname==='/api/progress'){
    const {id,action}=payload;
    if(!lessonIds.has(id)||!['open','complete','undo'].includes(action))return deny('Aula ou ação inválida.',400);
    const progressRef=db.collection('learners').doc(user.id).collection('progress').doc(id);
    await db.runTransaction(async transaction=>{
      const current=await transaction.get(progressRef),completedAt=action==='undo'?null:
        action==='complete'?(current.data()?.completed_at??now):(current.data()?.completed_at??null);
      transaction.set(progressRef,{opened_at:now,completed_at:completedAt},{merge:true});
    });
    const updated=await progressRef.get();
    return json({lesson_id:id,...updated.data()});
  }
  if(get&&url.pathname==='/api/team'){
    if(!user.manager)return deny('Disponível para gestores.',403);
    const [learnersSnapshot,progressSnapshot]=await Promise.all([
      db.collection('learners').get(),db.collectionGroup('progress').get()
    ]);
    const learners=learnersSnapshot.docs.map(doc=>doc.data())
      .sort((a,b)=>String(b.last_access).localeCompare(String(a.last_access)));
    const progress=progressSnapshot.docs.map(doc=>({user_id:doc.ref.parent.parent.id,
      lesson_id:doc.id,...doc.data()})).filter(row=>lessonIds.has(row.lesson_id));
    return json({learners,progress,managers:[]});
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
        headers:{'Content-Type':'image/png','Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'}
      });
    }
    if(request.method==='GET'&&assets.has(url.pathname)){
      const [body,type]=assets.get(url.pathname);
      return new Response(body,{headers:{...securityHeaders,'Content-Type':type+'; charset=utf-8',
        ...(type==='text/html'?{'Content-Security-Policy':pagePolicy}:{})}});
    }
    try{return await api(request,env,url,user);}
    catch(error){
      console.error('Academia API',url.pathname,error instanceof Error?error.message:'unknown');
      return deny('Não foi possível acessar os dados. Tente novamente.',503);
    }
  }
};
