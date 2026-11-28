import { validatePassword, validateProfile } from './validate.mjs';

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', ...headers } });
const deny = (error, status = 400) => json({ error }, status);

async function readBody(request) {
  const text = await request.text();
  if (text.length > 4096) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

// Rotas do próprio usuário: POST /api/perfil e POST /api/senha.
// ctx = { db, auth, user, validOrigin, signIn(email,password)->idToken|null, createSession(idToken)->cookie,
//         sessionCookie(token)->header, rateLimit(key,limit,windowMs)->boolean }
export async function handleProfile(request, url, ctx) {
  if (request.method !== 'POST' || !['/api/perfil', '/api/senha'].includes(url.pathname)) return deny('Página indisponível.', 404);
  if (!ctx.validOrigin(request, url)) return deny('Origem inválida.', 403);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return deny('Formato de solicitação inválido.', 415);
  const body = await readBody(request);
  if (!body) return deny('Conteúdo inválido ou acima do limite.');
  const { user } = ctx;

  if (url.pathname === '/api/perfil') {
    const parsed = validateProfile(body);
    if (!parsed.ok) return deny(parsed.error);
    const { name } = parsed.value;
    const now = new Date().toISOString();
    await ctx.db.collection('accounts').doc(user.id).set({ name, updated_at: now, updated_by: user.id }, { merge: true });
    await ctx.db.collection('learners').doc(user.id).set({ name }, { merge: true });
    await ctx.auth.updateUser(user.id, { displayName: name });
    return json({ name });
  }

  const parsed = validatePassword(body.current_password, body.new_password);
  if (!parsed.ok) return deny(parsed.error);
  if (!(await ctx.rateLimit('password:' + user.id, 5, 15 * 60 * 1000))) return deny('Muitas tentativas. Aguarde alguns minutos.', 429);
  if (!(await ctx.signIn(user.email, parsed.value.current))) return deny('Senha atual incorreta.');
  await ctx.auth.updateUser(user.id, { password: parsed.value.next });
  await ctx.auth.revokeRefreshTokens(user.id); // encerra as outras sessões
  const idToken = await ctx.signIn(user.email, parsed.value.next);
  if (!idToken) return json({ ok: true, relogin: true });
  const session = await ctx.createSession(idToken);
  return json({ ok: true }, 200, { 'Set-Cookie': ctx.sessionCookie(session) });
}
