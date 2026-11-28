import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreRequestUrl } from '../server/request-url.mjs';

const req = (url, headers = {}) => ({ url, headers: { host: 'app.vercel.app', ...headers } });

test('sem __path devolve a URL da requisição', () => {
  assert.equal(restoreRequestUrl(req('/login')).href, 'https://app.vercel.app/login');
});

test('__path legítimo restaura caminho e preserva a query', () => {
  const url = restoreRequestUrl(req('/api/handler?__path=/api/home&x=1'));
  assert.equal(url.href, 'https://app.vercel.app/api/home?x=1');
});

test('usa o primeiro __path e o primeiro host/proto da lista', () => {
  const url = restoreRequestUrl(req('/api/handler?__path=/a&__path=/b', { 'x-forwarded-host': 'app.vercel.app, other.com', 'x-forwarded-proto': 'https, http' }));
  assert.equal(url.pathname, '/a');
  assert.equal(url.host, 'app.vercel.app');
});

test('__path não pode trocar o site: //outro, /\\outro e URL absoluta são recusados', () => {
  for (const path of ['//evil.com/api/admin/usuarios', '/\\evil.com/x', 'https://evil.com/x', 'api/home', '/%5Cevil.com']) {
    const attempt = () => restoreRequestUrl(req('/api/handler?__path=' + encodeURIComponent(path)));
    try {
      const url = attempt();
      assert.equal(url.origin, 'https://app.vercel.app', `origem trocada por ${path}`);
    } catch (error) {
      assert.equal(error.status, 400, path);
    }
  }
  assert.throws(() => restoreRequestUrl(req('/api/handler?__path=' + encodeURIComponent('//evil.com/x'))), { status: 400 });
  assert.throws(() => restoreRequestUrl(req('/api/handler?__path=' + encodeURIComponent('/\\evil.com/x'))), { status: 400 });
});

test('host ausente, host com caracteres estranhos e protocolo inválido são recusados', () => {
  assert.throws(() => restoreRequestUrl({ url: '/', headers: {} }), { status: 400 });
  assert.throws(() => restoreRequestUrl(req('/', { 'x-forwarded-host': 'evil.com/@x' })), { status: 400 });
  assert.throws(() => restoreRequestUrl(req('/', { 'x-forwarded-proto': 'javascript' })), { status: 400 });
});
