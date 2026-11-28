// Só para scripts/dev.mjs: aceita Origin igual ao endereço local.
export const validOrigin = (request, url) => request.headers.get('origin') === url.origin;
