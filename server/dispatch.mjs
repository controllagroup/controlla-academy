import { handleAdmin } from './admin.mjs';
import { loadAccess } from './catalog.mjs';
import { certificateHtml } from './certificate.mjs';
import { handleProfile } from './profile.mjs';
import { handleFeedback } from './feedback.mjs';
import { handleVerify } from './verify.mjs';
import { handleWatch } from './watch.mjs';

const STATIC_PATHS = new Set(['/', '/style.css', '/app.js', '/admin.js', '/watch.js', '/watch-core.js', '/feedback.js', '/controlla-logo.png']);

// Decide para onde vai cada requisição já autenticada.
// ctx = { app, db, auth, store, user, legacyCatalog, legacyQuestionCounts, validOrigin, session }
// session = { signIn, createSession, sessionCookie, rateLimit, sendInvite } (rotas de senha, convite e limites)
export async function dispatch(request, ctx) {
  const { app, db, auth, store, user, legacyCatalog, legacyQuestionCounts, validOrigin, session } = ctx;
  const url = new URL(request.url);
  const failed = error => {
    console.error('Falha em', url.pathname, error.code || error.message);
    return Response.json({ error: 'Não foi possível concluir a operação. Tente novamente.' }, {
      status: 500, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
    });
  };
  // Verificação pública de certificado: não exige login.
  if (url.pathname.startsWith('/verificar/')) {
    return handleVerify(request, url, { db, rateLimit: session?.rateLimit ?? (async () => true) }).catch(failed);
  }
  if (!user) return app.fetch(request, {}, null);
  if (url.pathname.startsWith('/api/admin/')) {
    return handleAdmin(request, url, { db, auth, store, user, legacyCatalog, legacyQuestionCounts, validOrigin, sendInvite: session?.sendInvite, rateLimit: session?.rateLimit }).catch(failed);
  }
  if (url.pathname === '/api/perfil' || url.pathname === '/api/senha') {
    return handleProfile(request, url, { db, auth, user, validOrigin, ...session }).catch(failed);
  }
  // Páginas e arquivos do próprio app não dependem de permissões: sem leitura no Firestore.
  if (request.method === 'GET' && STATIC_PATHS.has(url.pathname)) return app.fetch(request, { rateLimit: session?.rateLimit }, user);
  const access = await loadAccess(db, store, user, legacyCatalog);
  if (url.pathname === '/api/watch') {
    return handleWatch(request, url, { db, user, access, validOrigin, rateLimit: session?.rateLimit ?? (async () => true) }).catch(failed);
  }
  if (url.pathname === '/api/nota' || url.pathname.startsWith('/api/quiz-video/')) {
    return handleFeedback(request, url, { db, user, access, validOrigin, rateLimit: session?.rateLimit ?? (async () => true) }).catch(failed);
  }
  return app.fetch(request, { firestore: db, access, certificateHtml, rateLimit: session?.rateLimit }, user);
}
