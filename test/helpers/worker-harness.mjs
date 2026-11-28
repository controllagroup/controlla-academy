// Auxiliar dos testes que exercitam o worker real (dist/server/index.js) com Firestore falso.
import { execFileSync } from 'node:child_process';
import { createFakeDb } from './fake-db.mjs';
import { createCatalogStore, loadAccess } from '../../server/catalog.mjs';
import { certificateHtml } from '../../server/certificate.mjs';

execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: new URL('../..', import.meta.url) });
const built = await import('../../dist/server/index.js');
export const app = built.default;
export const legacyCatalog = built.legacyCatalog;
export { createFakeDb };

export const lesson = (id, over = {}) => ({ id, title: id, description: '', url: 'https://youtu.be/UrP9RoujCHY', video: 'UrP9RoujCHY', type: 'video', active: true, order: 0, ...over });

export const seed = () => ({
  meta: { migration: { done_at: 'x' } },
  tracks: { sap: { title: 'SAP', classification: 'mista', active: true, order: 0 }, oculta: { title: 'Oculta', classification: 'mista', active: true, order: 1 } },
  modules: {
    'b1-2': { track_id: 'sap', title: 'Funcionalidades', active: true, order: 0, lessons: [lesson('s0-r3'), lesson('s0-r4'), lesson('s0-r7')] },
    'b1-3': { track_id: 'oculta', title: 'Módulo oculto', active: true, order: 0, lessons: [lesson('s0-r12')] }
  },
  companies: { alfa: { name: 'Alfa', type: 'externa', active: true, track_ids: ['sap'] } },
  accounts: {
    u1: { email: 'u1@x.com', name: 'Maria Souza', role: 'usuario', company_ids: ['alfa'] },
    u9: { email: 'adm@x.com', name: 'Admin', role: 'admin', company_ids: [] }
  },
  learners: { u1: { id: 'u1', email: 'u1@x.com', name: 'Maria Souza', last_access: '2026-01-01' } }
});

export const user = { id: 'u1', email: 'u1@x.com', name: 'Maria Souza', manager: false, companyIds: ['alfa'] };
export const admin = { id: 'u9', email: 'adm@x.com', name: 'Admin', manager: true, companyIds: [] };

export async function call(db, who, method, path, body, extraEnv = {}) {
  const access = await loadAccess(db, createCatalogStore(db), who, legacyCatalog);
  const request = new Request('https://x.test' + path, {
    method, headers: { origin: 'https://x.test', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return app.fetch(request, { firestore: db, access, certificateHtml, rateLimit: async () => true, ...extraEnv }, who);
}

export async function readyForQuiz(db, who = user) {
  for (const id of ['s0-r3', 's0-r4', 's0-r7']) await call(db, who, 'POST', '/api/progress', { id, action: 'complete' });
}
