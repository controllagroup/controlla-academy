// Servidor LOCAL de conferência: Firestore falso em memória, sem login e sem credenciais.
// Uso: npm run dev  → http://localhost:3100/?as=admin|controlla|duas|sem
import { createServer } from 'node:http';
import { createFakeDb } from '../test/helpers/fake-db.mjs';
import { createFakeAuth } from '../test/helpers/fake-auth.mjs';
import { createCatalogStore } from '../server/catalog.mjs';
import { dispatch } from '../server/dispatch.mjs';
import { importLegacy } from '../server/migrate.mjs';
import { validOrigin } from './dev-origin.mjs';
import app, { legacyCatalog, legacyQuestionCounts } from '../dist/server/index.js';

if (process.env.VERCEL || process.env.NODE_ENV === 'production') throw new Error('scripts/dev.mjs é só para uso local.');

const db = createFakeDb({
  accounts: {
    'u-admin': { email: 'admin@controlla.local', name: 'Ana Administradora', role: 'admin', active: true, company_ids: ['controlla'] },
    'u-ctl': { email: 'bruno@controlla.local', name: 'Bruno Controlla', role: 'usuario', active: true, company_ids: ['controlla'] },
    'u-duas': { email: 'carla@cliente.local', name: 'Carla Souza', role: 'usuario', active: true, company_ids: ['controlla', 'cliente-exemplo'] },
    'u-sem': { email: 'diego@cliente.local', name: 'Diego Sem Empresa', role: 'usuario', active: true, company_ids: [] }
  },
  companies: { 'cliente-exemplo': { name: 'Cliente Exemplo S.A.', type: 'externa', active: true, track_ids: ['demo'] } },
  tracks: { demo: { title: 'Boas-vindas ao Cliente', description: 'Trilha de exemplo', classification: 'mista', active: true, order: 1 } },
  modules: { 'demo-mod': { track_id: 'demo', title: 'Primeiros passos', active: true, order: 0, lessons: [
    { id: 'demo-a1', title: 'Introdução', description: 'Vídeo de exemplo', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video', active: true, order: 0 }] } }
});
// --nao-migrado reproduz a produção antes do botão "Importar catálogo atual" ser usado.
if (!process.argv.includes('--nao-migrado')) await importLegacy({ db, legacyCatalog, now: new Date().toISOString() });
await db.collection('learners').doc('u-duas').collection('assessments').doc('b1-2').set({
  certificate_id: '3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90', certified_score: 5, certified_at: new Date().toISOString(), certificate_name: 'Carla Souza', best_score: 5
});

const users = {
  admin: { id: 'u-admin', email: 'admin@controlla.local', name: 'Ana Administradora', manager: true, companyIds: ['controlla'] },
  controlla: { id: 'u-ctl', email: 'bruno@controlla.local', name: 'Bruno Controlla', manager: false, companyIds: ['controlla'] },
  duas: { id: 'u-duas', email: 'carla@cliente.local', name: 'Carla Souza', manager: false, companyIds: ['controlla', 'cliente-exemplo'] },
  sem: { id: 'u-sem', email: 'diego@cliente.local', name: 'Diego Sem Empresa', manager: false, companyIds: [] }
};
const store = createCatalogStore(db);
const auth = createFakeAuth(Object.values(users).map(user => ({ uid: user.id, email: user.email, displayName: user.name })));
// Senha de exemplo de todos os usuários locais: Senha@123 (troca de senha funciona só em memória).
const passwords = new Map(Object.values(users).map(user => [user.email, 'Senha@123']));
const updateUser = auth.updateUser.bind(auth);
auth.updateUser = async (uid, props) => {
  const user = Object.values(users).find(item => item.id === uid);
  if (props.password && user) passwords.set(user.email, props.password);
  return updateUser(uid, props);
};
const session = {
  signIn: async (email, password) => (passwords.get(email) === password ? 'dev-token' : null),
  createSession: async () => 'dev-session',
  sessionCookie: () => 'dev-session=1; Path=/',
  rateLimit: async () => true,
  sendInvite: async email => console.log('[dev] convite enviado para', email)
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const as = url.searchParams.get('as');
    if (as && users[as]) {
      url.searchParams.delete('as');
      res.writeHead(302, { 'Set-Cookie': `dev-user=${as}; Path=/`, Location: url.pathname + url.search }).end();
      return;
    }
    const cookie = /dev-user=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    const base = users[cookie] ?? users.admin;
    // Como em produção, o nome vem da conta no banco a cada requisição.
    const user = { ...base, name: (await db.collection('accounts').doc(base.id).get()).data()?.name || base.name };
    if (url.pathname === '/logout') { res.writeHead(302, { Location: '/' }).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request(url, {
      method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => k !== 'content-length')),
      ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body: Buffer.concat(chunks) })
    });
    const response = await dispatch(request, { app, db, auth, store, user, legacyCatalog, validOrigin, session, legacyQuestionCounts });
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Erro no servidor local: ' + error.message);
  }
}).listen(3100, '127.0.0.1', () => console.log('Conferência local: http://localhost:3100/?as=admin  (controlla | duas | sem)'));
