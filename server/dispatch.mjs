import { handleAdmin } from './admin.mjs';
import { loadAccess } from './catalog.mjs';
import { certificateHtml } from './certificate.mjs';

// Decide para onde vai cada requisição já autenticada.
// ctx = { app, db, auth, store, user, legacyCatalog, validOrigin }
export async function dispatch(request, ctx) {
  const { app, db, auth, store, user, legacyCatalog, validOrigin } = ctx;
  if (!user) return app.fetch(request, {}, null);
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/admin/')) {
    return handleAdmin(request, url, { db, auth, store, user, legacyCatalog, validOrigin });
  }
  const access = await loadAccess(db, store, user, legacyCatalog);
  return app.fetch(request, { firestore: db, access, certificateHtml }, user);
}
