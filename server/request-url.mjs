// Reconstrói a URL original da requisição a partir dos cabeçalhos do Vercel e do parâmetro __path
// (colocado pelas regras de rewrite do vercel.json). Qualquer tentativa de trocar o site é recusada:
// sem isso, "?__path=//outro.com/..." faria a checagem de Origin comparar com o site do atacante.
const bad = message => Object.assign(new Error(message), { status: 400 });

export function restoreRequestUrl(req) {
  const first = value => String(value ?? '').split(',')[0].trim();
  const host = first(req.headers['x-forwarded-host'] || req.headers.host);
  const protocol = first(req.headers['x-forwarded-proto']) || 'https';
  if (!host) throw bad('Host ausente.');
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) throw bad('Host inválido.');
  if (protocol !== 'https' && protocol !== 'http') throw bad('Protocolo inválido.');
  const url = new URL(req.url || '/', `${protocol}://${host}`);
  const original = url.searchParams.get('__path');
  if (!original) return url;
  if (!original.startsWith('/') || original.startsWith('//') || original.includes('\\')) throw bad('Caminho inválido.');
  const query = url.searchParams;
  query.delete('__path');
  const restored = new URL(original, url.origin);
  if (restored.origin !== url.origin) throw bad('Caminho inválido.');
  query.forEach((value, key) => restored.searchParams.append(key, value));
  return restored;
}
