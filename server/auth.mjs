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
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};
const html=(status,title,body,headers={})=>new Response(
  '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+
  title+' | Controlla Academy</title><style>*{box-sizing:border-box}body{background:radial-gradient(circle at 50% 0%,#091752 0%,#040b2d 80%);color:#182341;font:1rem -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}main{background:#ffffff;border-radius:18px;width:100%;max-width:440px;padding:36px 32px;box-shadow:0 20px 48px -10px rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.12)}.brand{font-size:.72rem;letter-spacing:.22em;color:#04155d;font-weight:700;text-transform:uppercase;margin:0 0 6px}h1{margin:0 0 16px;font-size:1.75rem;font-weight:700;color:#040b2d;letter-spacing:-.03em}form,label{display:grid;gap:8px;margin:16px 0;font-weight:500;font-size:.92rem}input,button{font:inherit;padding:11px 13px;border-radius:9px;border:1px solid #ccd5e5;transition:border-color .15s ease,box-shadow .15s ease}input:focus{outline:none;border-color:#04155d;box-shadow:0 0 0 3px rgba(4,21,93,0.12)}button{background:#04155d;color:#ffffff;font-weight:600;border:none;cursor:pointer;margin-top:8px;box-shadow:0 2px 6px rgba(4,21,93,0.25);transition:background .15s ease,transform .15s ease}button:hover{background:#082285;transform:translateY(-1px);box-shadow:0 4px 12px rgba(4,21,93,0.3)}a{color:#04155d;text-decoration:none;font-size:.9rem;font-weight:500}a:hover{text-decoration:underline}@media(max-width:520px){main{padding:28px 20px}}</style><main><p class="brand">Controlla Academy</p><h1>'+
  title+'</h1>'+body+'</main></html>',{status,headers:{...htmlHeaders,...headers}});
const emailField='<label>E-mail <input type="email" name="email" autocomplete="username" maxlength="254" required></label>';
const back='<p><a href="/login">Voltar para o login</a></p>';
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
  return html(status,'Entrar',error+'<form method="post" action="/login">'+emailField+
    '<label>Senha <input type="password" name="password" maxlength="256" autocomplete="current-password" required></label><button>Entrar</button></form><a href="/senha">Criar ou redefinir senha</a>');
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
      '<p>Informe o e-mail cadastrado para receber um link.</p><form method="post" action="/senha">'+emailField+'<button>Enviar link</button></form>'+back);
    if(path==='/nova-senha'){
      return html(200,'Definir nova senha','<p>Solicite um link de redefinição e siga as instruções recebidas por e-mail.</p><a href="/senha">Solicitar link de senha</a>');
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
      return html(200,'Solicitação recebida','<p>Se o e-mail estiver cadastrado, você receberá um link para redefinir sua senha.</p>'+back);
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
