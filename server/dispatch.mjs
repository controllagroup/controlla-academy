import { handleAdmin } from './admin.mjs';
import { loadAccess } from './catalog.mjs';
import { certificateHtml } from './certificate.mjs';
import { handleProfile } from './profile.mjs';
import { handleWatch } from './watch.mjs';

// Decide para onde vai cada requisição já autenticada.
// ctx = { app, db, auth, store, user, legacyCatalog, validOrigin, session }
// session = { signIn, createSession, sessionCookie, rateLimit } (usado só pelas rotas de senha)
export async function dispatch(request, ctx) {
  const { app, db, auth, store, user, legacyCatalog, legacyQuestionCounts, validOrigin, session } = ctx;
  if (!user) return app.fetch(request, {}, null);
  const url = new URL(request.url);
  const failed = error => {
    console.error('Falha em', url.pathname, error.code || error.message);
    return Response.json({ error: 'Não foi possível concluir a operação. Tente novamente.' }, {
      status: 500, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
    });
  };
  if (url.pathname.startsWith('/api/admin/')) {
    return handleAdmin(request, url, { db, auth, store, user, legacyCatalog, legacyQuestionCounts, validOrigin, sendInvite: session?.sendInvite, rateLimit: session?.rateLimit }).catch(failed);
  }
  if (url.pathname === '/api/perfil' || url.pathname === '/api/senha') {
    return handleProfile(request, url, { db, auth, user, validOrigin, ...session }).catch(failed);
  }
  const access = await loadAccess(db, store, user, legacyCatalog);
  if (url.pathname === '/api/watch') {
    return handleWatch(request, url, { db, user, access, validOrigin, rateLimit: session?.rateLimit ?? (async () => true) }).catch(failed);
  }
  return app.fetch(request, { firestore: db, access, certificateHtml, rateLimit: session?.rateLimit }, user);
}
