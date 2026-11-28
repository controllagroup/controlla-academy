import { randomInt } from 'node:crypto';
import { normalizeEmail, validEmail } from './accounts.mjs';
import { normalizeRole } from './access.mjs';

const ok = value => ({ ok: true, value });
const fail = error => ({ ok: false, error });
const text = (value, max) => String(value ?? '').trim().slice(0, max + 1);
const ID = /^[a-z0-9-]+$/;
const YOUTUBE_HOSTS = new Set(['youtu.be', 'youtube.com', 'www.youtube.com']);

function parseHttpsUrl(raw) {
  try {
    const url = new URL(String(raw ?? '').trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return url;
  } catch { return null; }
}

function videoIdFromUrl(url) {
  const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) : url.searchParams.get('v');
  return /^[\w-]{11}$/.test(id ?? '') ? id : null;
}

const flag = value => value === undefined ? true : Boolean(value);
const order = value => Number.isInteger(value) && value >= 0 ? value : 0;

export function validateCompany(input = {}) {
  const name = text(input.name, 120);
  if (!name || name.length > 120) return fail('Informe o nome da empresa (até 120 caracteres).');
  if (!['interna', 'externa'].includes(input.type)) return fail('O tipo da empresa deve ser interna ou externa.');
  return ok({ name, type: input.type, active: flag(input.active) });
}

export function validateTrack(input = {}) {
  const title = text(input.title, 120), description = text(input.description, 500);
  if (!title || title.length > 120) return fail('Informe o título da trilha (até 120 caracteres).');
  if (description.length > 500) return fail('A descrição da trilha aceita até 500 caracteres.');
  if (!['interna', 'externa', 'mista'].includes(input.classification)) return fail('A classificação deve ser interna, externa ou mista.');
  return ok({ title, description, classification: input.classification, active: flag(input.active), order: order(input.order), require_watch: Boolean(input.require_watch) });
}

// Tempo para responder (minutos): vazio ou 0 = sem limite. Retorna undefined se o campo não veio.
function minutesField(value, label) {
  if (value === undefined || value === null) return { absent: true };
  if (String(value).trim() === '') return { minutes: 0 };
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 180) return { error: `O tempo ${label} deve ser um número inteiro de minutos (1 a 180), ou vazio para sem limite.` };
  return { minutes };
}

// Prazos por trilha: { trilha: 'AAAA-MM-DD' }. Só trilhas liberadas contam; vazio remove o prazo.
// Sem o campo (undefined) o valor fica undefined, e quem chama mantém os prazos que já existiam.
export function validateDeadlines(input, releasedIds = []) {
  if (input === undefined) return ok(undefined);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('Prazos inválidos.');
  const value = {};
  for (const [trackId, date] of Object.entries(input)) {
    if (!releasedIds.includes(trackId) || date === '' || date === null) continue;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Informe o prazo no formato de data (AAAA-MM-DD).');
    const parsed = new Date(date + 'T00:00:00Z');
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return fail('Prazo com data inexistente.');
    value[trackId] = date;
  }
  return ok(value);
}

export function validateModule(input = {}) {
  const title = text(input.title, 120);
  if (!title || title.length > 120) return fail('Informe o título do módulo (até 120 caracteres).');
  // track_id vazio = treinamento ainda sem trilha (não aparece para ninguém até ser vinculado).
  if (input.track_id !== '' && !ID.test(input.track_id ?? '')) return fail('Trilha inválida.');
  const time = minutesField(input.assessment_minutes, 'da avaliação final');
  if (time.error) return fail(time.error);
  return ok({ track_id: input.track_id, title, active: flag(input.active), order: order(input.order), ...(time.absent ? {} : { assessment_minutes: time.minutes }) });
}

export function validateLesson(input = {}) {
  const title = text(input.title, 200), description = text(input.description, 1000);
  if (!title || title.length > 200) return fail('Informe o título da aula (até 200 caracteres).');
  if (description.length > 1000) return fail('A descrição da aula aceita até 1000 caracteres.');
  if (!['video', 'material'].includes(input.type)) return fail('O tipo da aula deve ser vídeo ou material.');
  const url = parseHttpsUrl(input.url);
  if (!url) return fail('Informe um link https válido, sem usuário, senha ou porta.');
  let video = '';
  if (input.type === 'video') {
    if (!YOUTUBE_HOSTS.has(url.hostname)) return fail('Vídeos devem ser links do YouTube.');
    video = videoIdFromUrl(url);
    if (!video) return fail('Não foi possível identificar o vídeo no link do YouTube.');
  } else if (url.hostname !== 'drive.google.com') {
    return fail('Materiais devem ser links do Google Drive.');
  }
  let duration;
  if (input.duration !== undefined && input.duration !== null && String(input.duration).trim() !== '') {
    duration = Number(input.duration);
    if (!Number.isInteger(duration) || duration < 1 || duration > 21600) return fail('A duração deve ser um número inteiro de segundos (1 a 21600).');
  }
  const time = minutesField(input.quiz_minutes, 'do quiz');
  if (time.error) return fail(time.error);
  return ok({ title, description, url: url.href, type: input.type, video, active: flag(input.active), order: order(input.order), ...(duration === undefined ? {} : { duration }), ...(time.absent ? {} : { quiz_minutes: time.minutes }) });
}

export function validateUser(input = {}) {
  const email = normalizeEmail(input.email), name = text(input.name, 200);
  if (!validEmail(email)) return fail('Informe um e-mail válido.');
  if (!name || name.length > 200) return fail('Informe o nome da pessoa (até 200 caracteres).');
  const ids = Array.isArray(input.company_ids) ? input.company_ids : [];
  if (ids.length > 50 || ids.some(id => !ID.test(id ?? ''))) return fail('Empresas inválidas.');
  return ok({ email, name, role: normalizeRole(input.role), company_ids: [...new Set(ids)], active: flag(input.active) });
}

// Lista colada ou carregada de planilha: uma pessoa por linha ("nome;e-mail", em qualquer ordem; separador ;  , ou tab).
// A primeira linha é ignorada se for cabeçalho (sem e-mail). Devolve { rows: [{ line, name, email }], errors: [{ line, error, raw }] }.
export function parseUserList(input) {
  const rows = [], errors = [], seen = new Set();
  const lines = String(input ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  let first = true;
  lines.forEach((raw, index) => {
    const line = index + 1;
    if (!raw.trim()) return;
    const delimiter = raw.includes('\t') ? '\t' : raw.includes(';') ? ';' : ',';
    const fields = raw.split(delimiter).map(field => field.trim().replace(/^"(.*)"$/, '$1').trim()).filter(Boolean);
    const emailAt = fields.findIndex(field => field.includes('@'));
    const wasFirst = first;
    first = false;
    if (wasFirst && emailAt === -1) return; // cabeçalho
    const shown = raw.trim().slice(0, 80);
    if (emailAt === -1) { errors.push({ line, raw: shown, error: 'Informe o e-mail da pessoa.' }); return; }
    const email = normalizeEmail(fields[emailAt]);
    const name = text(fields.find((_, position) => position !== emailAt) ?? '', 200);
    if (!validEmail(email)) { errors.push({ line, raw: shown, error: 'E-mail inválido.' }); return; }
    if (!name) { errors.push({ line, raw: shown, error: 'Informe o nome da pessoa junto com o e-mail.' }); return; }
    if (seen.has(email)) { errors.push({ line, raw: shown, error: 'E-mail repetido na lista.' }); return; }
    seen.add(email);
    rows.push({ line, name, email });
  });
  return { rows, errors };
}

export function makeId(title, taken = new Set()) {
  const slug = String(title ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'item';
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (;;) {
    const suffix = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
    const id = `${slug}-${suffix}`;
    if (!taken.has(id)) return id;
  }
}

export function validateProfile(input = {}) {
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 2) return fail('Informe seu nome completo.');
  if (name.length > 200) return fail('O nome aceita até 200 caracteres.');
  return ok({ name });
}

export function validatePassword(current, next) {
  const now = String(current ?? ''), wanted = String(next ?? '');
  if (!now) return fail('Informe a senha atual.');
  if (wanted.length < 8) return fail('A nova senha deve ter pelo menos 8 caracteres.');
  if (wanted.length > 128) return fail('A nova senha aceita até 128 caracteres.');
  if (wanted === now) return fail('A nova senha deve ser diferente da atual.');
  return ok({ current: now, next: wanted });
}

// Pergunta de avaliação: informa a alternativa correta e 1 a 4 incorretas; o servidor embaralha
// as alternativas e guarda o índice da correta (a resposta nunca vai ao navegador).
export function validateQuestion(input = {}) {
  const question = text(input.question, 300), correct = text(input.correct, 150);
  if (question.length < 5 || question.length > 300) return fail('A pergunta deve ter de 5 a 300 caracteres.');
  if (!correct || correct.length > 150) return fail('Informe a alternativa correta (até 150 caracteres).');
  const wrong = (Array.isArray(input.wrong) ? input.wrong : []).map(value => text(value, 150)).filter(Boolean);
  if (wrong.length < 1 || wrong.length > 4) return fail('Informe de 1 a 4 alternativas incorretas.');
  if (wrong.some(value => value.length > 150)) return fail('Cada alternativa aceita até 150 caracteres.');
  const all = [correct, ...wrong];
  if (new Set(all.map(value => value.toLowerCase())).size !== all.length) return fail('As alternativas não podem se repetir.');
  const options = [...all];
  for (let index = options.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [options[index], options[other]] = [options[other], options[index]];
  }
  return ok({ question, options, answer: options.indexOf(correct) });
}

// Nota do vídeo: estrelas inteiras de 1 a 5 e comentário opcional.
export function validateRating(input = {}) {
  const { stars } = input;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return fail('A nota deve ser de 1 a 5 estrelas.');
  const comment = String(input.comment ?? '').trim();
  if (comment.length > 300) return fail('O comentário aceita até 300 caracteres.');
  return ok({ stars, comment });
}
