import { canRelease } from './access.mjs';
import { importLegacy } from './migrate.mjs';
import { upsertUser } from './users.mjs';
import { makeId, validateCompany, validateUser } from './validate.mjs';

const MAX_BODY = 16384;
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const deny = (error, status = 400) => json({ error }, status);

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

const rows = async (db, name) => (await db.collection(name).get()).docs.map(doc => ({ id: doc.id, ...doc.data() }));
const stamp = ctx => ({ updated_at: new Date().toISOString(), updated_by: ctx.user.id });

const routes = new Map();
const route = (method, path, handler) => routes.set(`${method} ${path}`, handler);

route('GET', '/api/admin/overview', async ctx => {
  const [companies, tracks, modules, users, migrated] = await Promise.all([
    rows(ctx.db, 'companies'), rows(ctx.db, 'tracks'), rows(ctx.db, 'modules'), rows(ctx.db, 'accounts'), ctx.store.isMigrated()
  ]);
  return json({ migrated, companies, tracks, modules, users });
});

route('POST', '/api/admin/empresas', async (ctx, body) => {
  const parsed = validateCompany(body);
  if (!parsed.ok) return deny(parsed.error);
  const companies = await rows(ctx.db, 'companies');
  if (body.id !== undefined) {
    const current = companies.find(company => company.id === body.id);
    if (!current) return deny('Empresa não encontrada.', 404);
    if (parsed.value.type === 'externa') {
      const tracks = await rows(ctx.db, 'tracks');
      const internal = (current.track_ids ?? []).some(id => tracks.find(track => track.id === id)?.classification === 'interna');
      if (internal) return deny('Remova primeiro as trilhas internas liberadas a esta empresa.');
    }
    await ctx.db.collection('companies').doc(body.id).set({ ...parsed.value, ...stamp(ctx) }, { merge: true });
    ctx.store.invalidate();
    return json({ id: body.id, ...current, ...parsed.value });
  }
  const id = makeId(parsed.value.name, new Set(companies.map(company => company.id)));
  const data = { ...parsed.value, track_ids: [], created_at: new Date().toISOString(), ...stamp(ctx) };
  await ctx.db.collection('companies').doc(id).set(data);
  ctx.store.invalidate();
  return json({ id, ...data });
});

route('POST', '/api/admin/liberacoes', async (ctx, body) => {
  const companyRef = ctx.db.collection('companies').doc(String(body.company_id ?? ''));
  const company = await companyRef.get();
  if (!company.exists) return deny('Empresa não encontrada.', 404);
  const ids = [...new Set(Array.isArray(body.track_ids) ? body.track_ids.map(String) : [])];
  const tracks = new Map((await rows(ctx.db, 'tracks')).map(track => [track.id, track]));
  for (const id of ids) {
    const track = tracks.get(id);
    if (!track) return deny('Trilha não encontrada.', 404);
    if (!canRelease(track.classification, company.data().type)) {
      return deny(`A trilha "${track.title}" é interna e não pode ser liberada a uma empresa externa.`);
    }
  }
  await companyRef.set({ track_ids: ids, ...stamp(ctx) }, { merge: true });
  ctx.store.invalidate();
  return json({ company_id: company.id, track_ids: ids });
});

route('POST', '/api/admin/usuarios', async (ctx, body) => {
  const parsed = validateUser(body);
  if (!parsed.ok) return deny(parsed.error);
  const known = new Set((await rows(ctx.db, 'companies')).map(company => company.id));
  if (parsed.value.company_ids.some(id => !known.has(id))) return deny('Empresa inexistente.');
  try {
    return json(await upsertUser({ auth: ctx.auth, db: ctx.db }, body, ctx.user.id));
  } catch (error) {
    return deny(error.message);
  }
});

route('POST', '/api/admin/migrar', async (ctx, body) => {
  const dryRun = Boolean(body.simular);
  const result = await importLegacy({ db: ctx.db, legacyCatalog: ctx.legacyCatalog, now: new Date().toISOString(), dryRun });
  if (!dryRun) ctx.store.invalidate();
  return json(result);
});

// ctx = { db, auth, store, user, legacyCatalog, validOrigin }
export async function handleAdmin(request, url, ctx) {
  if (!ctx.user?.manager) return deny('Disponível para administradores.', 403);
  const handler = routes.get(`${request.method} ${url.pathname}`);
  if (!handler) return deny('Página indisponível.', 404);
  let body = {};
  if (request.method !== 'GET') {
    if (!ctx.validOrigin(request, url)) return deny('Origem inválida.', 403);
    body = await readBody(request);
    if (!body) return deny('Conteúdo inválido ou acima do limite.');
  }
  return handler(ctx, body);
}

export { route, rows, stamp, json, deny };
