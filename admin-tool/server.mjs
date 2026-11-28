import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = 43121;
const origin = `http://127.0.0.1:${port}`;
const maxBody = 1024 * 1024;
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/logo.png', ['../src/controlla-logo.png', 'image/png']]
]);

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"
};
function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { ...headers, 'Content-Type': type });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBody) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const normalizeEmail = value => String(value || '').trim().toLowerCase();
const validEmail = value => value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);

async function sendPasswordSetup(apiKey, email) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail?.error?.message || 'EMAIL_NOT_SENT');
  }
}

async function createAccounts(data) {
  const projectId = String(data.projectId || '').trim();
  const apiKey = String(data.apiKey || '').trim();
  const serviceAccount = data.serviceAccount;
  if (projectId !== 'controlla-academy' || !apiKey || apiKey.length > 512 || !serviceAccount ||
      serviceAccount.project_id !== projectId || !serviceAccount.client_email || !serviceAccount.private_key) {
    return { status: 400, body: { error: 'Confira o ID do projeto, a chave Web e o JSON da conta de serviço.' } };
  }
  if (!Array.isArray(data.people) || data.people.length < 1 || data.people.length > 50) {
    return { status: 400, body: { error: 'Inclua de 1 a 50 participantes.' } };
  }
  const people = data.people.map(person => ({
    name: String(person?.name || '').trim(),
    email: normalizeEmail(person?.email),
    role: String(person?.role || '')
  }));
  if (people.some(person => !person.name || person.name.length > 200 || !validEmail(person.email) ||
      !['colaborador', 'gestor'].includes(person.role))) {
    return { status: 400, body: { error: 'Confira nome, e-mail e perfil de cada participante.' } };
  }
  const emails = people.map(person => person.email);
  if (new Set(emails).size !== emails.length) {
    return { status: 400, body: { error: 'Há e-mails repetidos na lista.' } };
  }

  const app = initializeApp({ credential: cert(serviceAccount), projectId }, `academy-user-admin-${randomUUID()}`);
  try {
    const auth = getAuth(app);
    const firestore = getFirestore(app);
    const results = [];
    for (const person of people) {
      try {
        let user;
        let created = false;
        try {
          user = await auth.getUserByEmail(person.email);
          user = await auth.updateUser(user.uid, { displayName: person.name });
        } catch (error) {
          if (error.code !== 'auth/user-not-found') throw error;
          user = await auth.createUser({ email: person.email, displayName: person.name, emailVerified: false });
          created = true;
        }
        // Contas novas entram na empresa Controlla; contas que já têm empresas não são alteradas.
        const accountRef = firestore.collection('accounts').doc(user.uid);
        const current = await accountRef.get();
        const link = current.exists && current.data().company_ids !== undefined ? {} : { company_ids: ['controlla'] };
        await accountRef.set({
          email: person.email,
          name: person.name,
          role: person.role,
          ...link,
          updated_at: new Date().toISOString()
        }, { merge: true });
        let emailSent = false;
        let emailMessage = '';
        try {
          await sendPasswordSetup(apiKey, person.email);
          emailSent = true;
        } catch (error) {
          emailMessage = String(error.message || 'EMAIL_NOT_SENT').slice(0, 120);
        }
        results.push({ email: person.email, ok: true, created, emailSent, emailMessage });
      } catch (error) {
        results.push({ email: person.email, ok: false, message: String(error.message || 'Falha no cadastro.').slice(0, 180) });
      }
    }
    return { status: 200, body: { results } };
  } finally {
    await deleteApp(app).catch(() => {});
  }
}

const server = createServer(async (req, res) => {
  const host = String(req.headers.host || '').toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: 'Acesso permitido apenas neste computador.' });
  const url = new URL(req.url || '/', origin);
  if (req.method === 'GET' && staticFiles.has(url.pathname)) {
    const [file, type] = staticFiles.get(url.pathname);
    try { return send(res, 200, await readFile(path.join(root, file)), type); }
    catch { return send(res, 404, { error: 'Arquivo da interface não encontrado.' }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/cadastrar') {
    if (req.headers.origin !== origin) return send(res, 403, { error: 'Origem inválida.' });
    if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'Formato de solicitação inválido.' });
    try {
      const result = await createAccounts(await readJson(req));
      return send(res, result.status, result.body);
    } catch (error) {
      const status = error.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      return send(res, status, { error: status === 413 ? 'Arquivo muito grande.' : 'Não foi possível processar. Confira o JSON e as permissões da conta de serviço.' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/encerrar') {
    if (req.headers.origin !== origin) return send(res, 403, { error: 'Origem inválida.' });
    send(res, 200, { ok: true });
    setTimeout(() => server.close(), 100);
    return;
  }
  return send(res, 404, { error: 'Página não encontrada.' });
});
server.on('error', error => {
  if (error.code === 'EADDRINUSE') console.error(`O painel já está aberto em ${origin}`);
  else console.error('Falha ao iniciar o painel local:', error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log(`Painel local disponível em ${origin}`));
