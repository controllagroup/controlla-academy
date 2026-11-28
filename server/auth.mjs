import { waitUntil } from '@vercel/functions';
import { Timestamp } from 'firebase-admin/firestore';
import { auth, firestore } from './firebase.mjs';
import { digest,normalizeEmail,validEmail,validToken } from './accounts.mjs';
import { normalizeRole } from './access.mjs';

const sessionCookie='__Host-academy-session';
const sessionTtl=60*60*1000;
const firebaseApiKey=process.env.FIREBASE_API_KEY?.trim();
const allowedOrigins=new Set([
  'https://controlla-academy.vercel.app',
  'https://controlla-academy-controlla-group.vercel.app',
  ...[process.env.VERCEL_PROJECT_PRODUCTION_URL,process.env.VERCEL_URL]
    .filter(Boolean).map(value=>'https://'+value.replace(/^https?:\/\//,'')),
  ...(process.env.ACADEMY_ALLOWED_ORIGINS||'').split(',').map(value=>value.trim()).filter(Boolean)
]);
export const validOrigin=(request,url)=>{
  const origin=request.headers.get('origin');
  return origin===url.origin||allowedOrigins.has(origin);
};

const htmlHeaders={
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin',
  'Strict-Transport-Security':'max-age=63072000; includeSubDomains',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};

const loginStyles = `
:root{--dark:#040b2d;--primary:#04155d;--primary-hover:#072288;--accent:#2fd39a;--accent-light:#8af0cd;--line:#dfe5f2;--muted:#536280;--text:#151d38}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 50% 15%,#0b1a59 0%,#040b2d 85%);color:var(--text);font-family:"Ubuntu",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;display:flex;align-items:center;justify-content:center;padding:24px 16px;position:relative;overflow-x:hidden}
body::before{content:"";position:absolute;width:520px;height:520px;border-radius:65px;border:1px solid rgba(47,211,154,0.18);transform:rotate(38deg);box-shadow:0 0 0 30px rgba(47,211,154,0.04),0 0 0 65px rgba(47,211,154,0.02);top:-120px;right:-120px;pointer-events:none}
body::after{content:"";position:absolute;width:440px;height:440px;border-radius:50%;background:radial-gradient(circle,rgba(47,211,154,0.09) 0%,transparent 70%);bottom:-100px;left:-100px;pointer-events:none}
main{position:relative;z-index:1;background:#ffffff;border-radius:20px;width:100%;max-width:440px;padding:38px 34px 30px;box-shadow:0 25px 60px -12px rgba(0,0,0,0.55),0 0 0 1px rgba(255,255,255,0.1)}
.brand-header{display:flex;flex-direction:column;align-items:center;text-align:center;margin-bottom:20px}
.brand-badge{display:inline-flex;align-items:center;gap:10px;background:#040b2d;color:#ffffff;padding:8px 16px;border-radius:12px;border:1px solid rgba(47,211,154,0.25);margin-bottom:14px}
.brand-text{display:flex;align-items:center;gap:8px}
.brand-text strong{font-size:.92rem;letter-spacing:.18em;font-weight:700;color:#ffffff}
.brand-text span{font-size:.65rem;letter-spacing:.22em;font-weight:700;color:var(--accent);background:rgba(47,211,154,0.15);padding:2px 7px;border-radius:4px}
h1{font-size:1.65rem;font-weight:700;color:var(--dark);letter-spacing:-.03em;margin:0 0 6px;text-align:center}
.lead{font-size:.92rem;color:var(--muted);line-height:1.55;margin:0;text-align:center}
form{display:grid;gap:16px;margin:22px 0 16px}
label{display:grid;gap:6px;font-size:.88rem;font-weight:600;color:#27344e;text-align:left}
input{font:inherit;font-size:.95rem;padding:12px 14px;border-radius:10px;border:1px solid var(--line);background:#ffffff;color:var(--text);min-height:46px;transition:border-color .15s ease,box-shadow .15s ease}
input:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 3px rgba(4,21,93,0.14)}
button{font:inherit;font-size:.95rem;font-weight:600;padding:12px 20px;min-height:46px;border-radius:10px;border:none;background:linear-gradient(135deg,#04155d 0%,#082285 100%);color:#ffffff;cursor:pointer;margin-top:4px;box-shadow:0 4px 14px rgba(4,21,93,0.3);transition:all .18s cubic-bezier(0.16,1,0.3,1)}
button:hover{background:linear-gradient(135deg,#061e80 0%,#0a2eb0 100%);transform:translateY(-1px);box-shadow:0 6px 18px rgba(4,21,93,0.4)}
button:active{transform:translateY(1px)}
.footer-links{display:flex;flex-direction:column;align-items:center;gap:10px;margin-top:16px;padding-top:16px;border-top:1px solid #f1f4f9}
a{color:var(--primary);text-decoration:none;font-size:.9rem;font-weight:500;transition:color .15s ease}
a:hover{color:#082285;text-decoration:underline}
.error-box{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:12px 16px;border-radius:10px;font-size:.88rem;font-weight:500;line-height:1.45;margin-bottom:16px;text-align:left}
.error-box p{margin:0}
.footer-tag{font-size:.76rem;color:#8b99b5;margin-top:4px}
@media(max-width:520px){main{padding:28px 20px 24px;border-radius:16px}}
`;

const html=(status,title,body,headers={})=>new Response(
  '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#040b2d"><title>'+
  title+' | Controlla Academy</title><link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Ubuntu:400,500,700&amp;display=swap"><style>'+loginStyles+'</style></head><body><main>'+
  '<div class="brand-header"><div class="brand-badge"><div class="brand-text"><strong>CONTROLLA</strong><span>ACADEMY</span></div></div><h1>'+title+'</h1></div>'+body+'</main></body></html>',{status,headers:{...htmlHeaders,...headers}});
const emailField='<label>E-mail <input type="email" name="email" autocomplete="username" maxlength="254" placeholder="seu.email@empresa.com.br" required></label>';
const passwordField='<label>Senha <input type="password" name="password" maxlength="256" autocomplete="current-password" placeholder="••••••••" required></label>';
const back='<div class="footer-links"><a href="/login">← Voltar para o login</a></div>';
const safeToken=value=>validToken(value)?value:'';
const sessionValue=request=>(request.headers.get('cookie')||'').split(';').map(value=>value.trim())
  .find(value=>value.startsWith(sessionCookie+'='))?.slice(sessionCookie.length+1);
const setCookie=(token,maxAge)=>sessionCookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+maxAge;
const redirect=(path,cookie)=>new Response(null,{status:303,headers:{
  Location:path,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
  'Strict-Transport-Security':'max-age=63072000; includeSubDomains',
  ...(cookie?{'Set-Cookie':cookie}:{})
}});
function loginPage(status=200,error=''){
  const errorBox = error ? '<div class="error-box" role="alert">'+error+'</div>' : '';
  return html(status,'Entrar',errorBox+
    '<p class="lead">Acesse com suas credenciais para continuar seu treinamento.</p>'+
    '<form method="post" action="/login">'+emailField+passwordField+
    '<button>Entrar na Academia</button></form>'+
    '<div class="footer-links"><a href="/senha">Criar ou redefinir senha</a><span class="footer-tag">Controlla Group · Portal de Treinamento</span></div>');
}
function formData(text){
  try{return new URLSearchParams(text);}
  catch{return null;}
}
async function rateLimit(key,limit,windowMs){
  const ref=firestore.collection('rateLimits').doc(digest(key));
  const now=Date.now(),until=now+windowMs;
  return firestore.runTransaction(async transaction=>{
    const snapshot=await transaction.get(ref);
    const record=snapshot.exists?snapshot.data():null;
    const count=record?.expires_at?.toMillis()>now?(record.count||0)+1:1;
    transaction.set(ref,{count,expires_at:Timestamp.fromMillis(until)});
    return count<=limit;
  });
}
async function sendReset(email){
  if(!firebaseApiKey)throw new Error('FIREBASE_API_KEY_NOT_CONFIGURED');
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='+
    encodeURIComponent(firebaseApiKey),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({requestType:'PASSWORD_RESET',email})
    });
  if(!response.ok)throw new Error('FIREBASE_PASSWORD_RESET_REQUEST_FAILED');
}
export async function signInWithPassword(email,password){
  if(!firebaseApiKey)throw new Error('FIREBASE_API_KEY_NOT_CONFIGURED');
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+
    encodeURIComponent(firebaseApiKey),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email,password,returnSecureToken:true})
    });
  return response.ok?(await response.json()).idToken:null;
}
export const createSessionToken=idToken=>auth.createSessionCookie(idToken,{expiresIn:sessionTtl});
export const sessionCookieHeader=token=>setCookie(token,sessionTtl/1000);
export {rateLimit,sendReset};
async function authenticate(request){
  const token=sessionValue(request);
  if(!validToken(token))return null;
  const claims=await auth.verifySessionCookie(token,true);
  const snapshot=await firestore.collection('accounts').doc(claims.uid).get();
  if(!snapshot.exists)return null;
  const data=snapshot.data();
  if(data.active===false)return null;
  const email=data.email||claims.email;
  const name=String(data.name||claims.name||email||'').trim();
  if(!email||!name)return null;
  return {id:snapshot.id,email,name,manager:normalizeRole(data.role)==='admin',
    companyIds:Array.isArray(data.company_ids)?data.company_ids:[]};
}

async function handleAuth(request,url){
  const path=url.pathname,method=request.method;
  if(method==='GET'){
    if(path==='/login')return loginPage();
    if(path==='/senha')return html(200,'Criar ou redefinir senha',
      '<p class="lead">Informe o e-mail cadastrado para receber um link seguro de redefinição de senha.</p><form method="post" action="/senha">'+emailField+'<button>Enviar link de redefinição</button></form>'+back);
    if(path==='/nova-senha'){
      return html(200,'Definir nova senha','<p class="lead">Solicite um link de redefinição e siga as instruções recebidas por e-mail.</p><div class="footer-links"><a href="/senha">Solicitar link de senha</a></div>'+back);
    }
  }
  if(method==='POST'&&['/login','/senha','/nova-senha','/logout'].includes(path)){
    if(!validOrigin(request,url))return html(403,'Origem inválida',back);
    const raw=await request.text();
    if(raw.length>4096)return html(400,'Solicitação inválida',back);
    const fields=formData(raw);
    if(!fields)return html(400,'Solicitação inválida',back);
    const token=sessionValue(request);
    if(path==='/logout'){
      return redirect('/login',setCookie('',0));
    }
    if(path==='/senha'){
      const email=normalizeEmail(fields.get('email'));
      const ip=request.headers.get('x-forwarded-for')?.split(',')[0].trim()||'unknown';
      const allowed=validEmail(email)&&await rateLimit('reset-email:'+email,3,30*60*1000)&&
        await rateLimit('reset-ip:'+ip,20,30*60*1000);
      if(allowed){
        waitUntil(sendReset(email).catch(error=>{
          console.error('Firebase password reset email could not be sent:',error.message);
        }));
      }
      return html(200,'Solicitação recebida','<p class="lead">Se o e-mail estiver cadastrado, você receberá um link da Controlla para definir ou redefinir sua senha.</p>'+back);
    }
    const email=normalizeEmail(fields.get('email')),password=fields.get('password');
    if(!validEmail(email)||!password||password.length>256||!firebaseApiKey)
      return loginPage(401,'<p>E-mail ou senha inválidos.</p>');
    const ip=request.headers.get('x-forwarded-for')?.split(',')[0].trim()||'unknown';
    if(!await rateLimit('login-email:'+email,10,10*60*1000)||!await rateLimit('login-ip:'+ip,60,10*60*1000))
      return loginPage(429,'<p>Limite de tentativas. Aguarde e tente novamente.</p>');
    const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+
      encodeURIComponent(firebaseApiKey),{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email,password,returnSecureToken:true})
      });
    if(!response.ok)return loginPage(401,'<p>E-mail ou senha inválidos.</p>');
    const identity=await response.json();
    const account=await firestore.collection('accounts').doc(identity.localId).get();
    if(!account.exists)return loginPage(403,'<p>Esta conta ainda não foi liberada para a Controlla Academy.</p>');
    if(account.data().active===false)return loginPage(403,'<p>Esta conta está desativada.</p>');
    const session=await auth.createSessionCookie(identity.idToken,{expiresIn:sessionTtl});
    return redirect('/',setCookie(session,sessionTtl/1000));
  }
  return null;
}
export async function resolveUser(request){
  try{return await authenticate(request);}
  catch(error){console.error('Session validation failed:',error.message);return null;}
}
export async function authenticateRequest(request,url){
  return handleAuth(request,url);
}
