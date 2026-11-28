import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const projectId=process.env.FIREBASE_PROJECT_ID?.trim();
const serviceAccountJson=process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if(projectId!=='controlla-academy')throw new Error('FIREBASE_PROJECT_ID deve ser controlla-academy.');
if(!serviceAccountJson)throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON não foi configurado.');

let serviceAccount;
try{serviceAccount=JSON.parse(serviceAccountJson);}
catch{throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON não contém JSON válido.');}
if(serviceAccount.project_id!==projectId||!serviceAccount.client_email||!serviceAccount.private_key){
  throw new Error('A credencial de serviço deve pertencer ao projeto Firebase configurado.');
}

const app=getApps()[0]??initializeApp({credential:cert(serviceAccount),projectId});
export const firestore=getFirestore(app);
export const auth=getAuth(app);
export const timestampFromMillis=Timestamp.fromMillis;
