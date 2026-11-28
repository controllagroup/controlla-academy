// Verificação pública de certificado: GET /verificar/{identificador}. Não exige login e não expõe e-mail.
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

const headers = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin'
};

const page = (status, title, body, tone = '#04155d') => new Response(
  '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escapeHtml(title) + ' | Controlla Academy</title>' +
  '<style>body{margin:0;background:#040b2d;color:#182341;font:1rem system-ui,sans-serif}main{background:#fff;border-radius:16px;max-width:560px;margin:8vh auto;padding:28px;border-top:6px solid ' + tone + '}' +
  'h1{margin:6px 0 14px;font-size:1.7rem;color:' + tone + '}dl{display:grid;grid-template-columns:max-content 1fr;gap:8px 16px;margin:18px 0}dt{color:#505d78}dd{margin:0;font-weight:600;overflow-wrap:anywhere}' +
  '.brand{font-size:.8rem;letter-spacing:.2em;color:#04155d;font-weight:700}small{color:#505d78}@media(max-width:520px){main{margin:16px}dl{grid-template-columns:1fr}}</style>' +
  '<main><p class="brand">CONTROLLA ACADEMY</p><h1>' + escapeHtml(title) + '</h1>' + body + '</main></html>', { status, headers });

const notFound = () => page(404, 'Certificado não encontrado', '<p>Não existe certificado com este identificador. Confira o endereço impresso no documento.</p>', '#9a3412');

// ctx = { db, rateLimit(key, limit, windowMs) }
export async function handleVerify(request, url, ctx) {
  if (request.method !== 'GET') return new Response('Método não permitido.', { status: 405, headers: { ...headers, Allow: 'GET' } });
  const id = url.pathname.slice('/verificar/'.length);
  if (!ID.test(id)) return notFound();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  if (!(await ctx.rateLimit('verify:' + ip, 60, 10 * 60 * 1000))) return page(429, 'Muitas consultas', '<p>Aguarde alguns minutos e tente de novo.</p>', '#9a3412');

  const snapshot = await ctx.db.collection('certificates').doc(id.toLowerCase()).get();
  if (!snapshot.exists) return notFound();
  const cert = snapshot.data();
  const [account, module] = await Promise.all([ctx.db.collection('accounts').doc(cert.user_id).get(), ctx.db.collection('modules').doc(cert.module_id).get()]);
  const track = module.exists && module.data().track_id ? await ctx.db.collection('tracks').doc(module.data().track_id).get() : null;
  // Nome da emissão; registros antigos sem nome usam o nome da conta.
  const name = cert.name || (account.exists ? account.data().name : null);
  const moduleTitle = module.exists ? module.data().title : cert.module_title;
  const trackTitle = track?.exists ? track.data().title : cert.track_title;
  const total = cert.total || 5;
  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date(cert.issued_at));
  return page(200, 'Certificado válido',
    '<p>Este certificado foi emitido pela Controlla Academy.</p><dl>' +
    '<dt>Nome</dt><dd>' + escapeHtml(name ?? '—') + '</dd>' +
    '<dt>Módulo</dt><dd>' + escapeHtml(moduleTitle) + '</dd>' +
    (trackTitle ? '<dt>Trilha</dt><dd>' + escapeHtml(trackTitle) + '</dd>' : '') +
    '<dt>Aproveitamento</dt><dd>' + Math.round(100 * cert.score / total) + '% (' + Number(cert.score) + ' de ' + Number(total) + ' acertos)</dd>' +
    '<dt>Emitido em</dt><dd>' + escapeHtml(date) + '</dd>' +
    '<dt>Identificador</dt><dd>' + escapeHtml(id.toLowerCase()) + '</dd></dl>' +
    '<small>Por privacidade, esta página não mostra e-mail nem outros dados da pessoa.</small>', '#137556');
}
