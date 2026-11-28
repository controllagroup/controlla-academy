import { Readable } from 'node:stream';
import app, { legacyCatalog, legacyQuestionCounts } from '../dist/server/index.js';
import { auth, firestore } from '../server/firebase.mjs';
import { resolveUser, authenticateRequest, validOrigin, signInWithPassword, createSessionToken, sessionCookieHeader, rateLimit, sendReset } from '../server/auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { dispatch } from '../server/dispatch.mjs';
import { restoreRequestUrl as requestUrl } from '../server/request-url.mjs';

const store=createCatalogStore(firestore);
const session={signIn:signInWithPassword,createSession:createSessionToken,sessionCookie:sessionCookieHeader,rateLimit,sendInvite:sendReset};

function requestHeaders(headers){
  const result=new Headers();
  for(const [key,value] of Object.entries(headers)){
    if(key==='host'||key==='content-length'||value===undefined)continue;
    if(Array.isArray(value))for(const item of value)result.append(key,item);
    else result.set(key,String(value));
  }
  return result;
}
export default async function handler(req,res){
  try{
    const url=requestUrl(req);
    const request=new Request(url,{
      method:req.method,
      headers:requestHeaders(req.headers),
      ...(req.method==='POST'||req.method==='PUT'||req.method==='PATCH'
        ?{body:Readable.toWeb(req),duplex:'half'}:{})
    });
    const authResponse=await authenticateRequest(request,url);
    if(authResponse){
      const headers=Object.fromEntries(authResponse.headers);
      const cookies=authResponse.headers.getSetCookie();
      if(cookies.length)headers['Set-Cookie']=cookies;
      res.writeHead(authResponse.status,headers).end(Buffer.from(await authResponse.arrayBuffer()));
      return;
    }
    const user=await resolveUser(request);
    const response=await dispatch(request,{app,db:firestore,auth,store,user,legacyCatalog,legacyQuestionCounts,validOrigin,session});
    const headers=Object.fromEntries(response.headers);
    const cookies=response.headers.getSetCookie();
    if(cookies.length)headers['Set-Cookie']=cookies;
    res.writeHead(response.status,headers).end(Buffer.from(await response.arrayBuffer()));
  }catch(error){
    console.error('Academia request failed:',error.message);
    if(!res.headersSent)res.writeHead(error.status===400?400:500,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
    res.end('Não foi possível concluir a solicitação.');
  }
}
export const config={api:{bodyParser:false}};
