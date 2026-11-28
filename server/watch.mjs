import { ALLOWED_RATES, intervalsLength, mergeIntervals } from '../src/watch-core.js';

export const COMPLETE_RATIO = 0.9;
const MAX_WALL = 120, FIRST_WALL = 40, MAX_RANGES = 20, MAX_DURATION = 6 * 3600, MAX_INTERVALS = 400;

const ok = value => ({ ok: true, value });
const fail = error => ({ ok: false, error });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const round3 = value => Math.round(value * 1000) / 1000;

// Valida um relato enviado pelo navegador. Não dá para provar que o vídeo foi visto, mas dá para
// recusar o que é fisicamente impossível: mais tempo que o relógio, trechos além do conteúdo avançado etc.
export function validateReport(input = {}, { nowMs, lastReportMs }) {
  const lessonId = String(input.lesson_id ?? '');
  if (!/^[a-z0-9-]{1,80}$/.test(lessonId)) return fail('Aula inválida.');
  const { wall, duration, position } = input;
  if (!finite(wall) || wall <= 0 || wall > MAX_WALL) return fail('Tempo assistido inválido.');
  const elapsed = lastReportMs ? Math.max(0, (nowMs - lastReportMs) / 1000) : null;
  const allowed = elapsed === null ? FIRST_WALL : Math.min(MAX_WALL, elapsed + 3);
  if (wall > allowed) return fail('Tempo assistido acima do possível.');
  if (!finite(duration) || duration < 1 || duration > MAX_DURATION) return fail('Duração inválida.');
  if (!finite(position) || position < 0 || position > duration + 1) return fail('Posição inválida.');

  const rates = {};
  let sum = 0, content = 0;
  for (const [key, seconds] of Object.entries(input.rates && typeof input.rates === 'object' ? input.rates : {})) {
    const rate = Number(key);
    if (!ALLOWED_RATES.includes(rate) || !finite(seconds) || seconds < 0) return fail('Velocidade inválida.');
    rates[rate] = seconds;
    sum += seconds;
    content += seconds * rate;
  }
  if (sum > wall + 1) return fail('Tempos por velocidade inconsistentes.');

  const rawRanges = Array.isArray(input.ranges) ? input.ranges : null;
  if (!rawRanges || rawRanges.length > MAX_RANGES) return fail('Trechos inválidos.');
  const ranges = [];
  for (const pair of rawRanges) {
    if (!Array.isArray(pair) || pair.length !== 2 || !finite(pair[0]) || !finite(pair[1])) return fail('Trechos inválidos.');
    const start = Math.floor(pair[0]), end = Math.floor(pair[1]);
    if (start < 0 || end <= start || end > duration + 1) return fail('Trechos inválidos.');
    ranges.push([start, end]);
  }
  // Cobertura só existe se houve conteúdo avançado; folga de 2 s para arredondamentos.
  if (ranges.length && content <= 0) return fail('Trechos sem tempo assistido.');
  if (intervalsLength(ranges) > content + 2) return fail('Trechos acima do conteúdo assistido.');
  return ok({ lessonId, wall: round3(wall), rates, content: round3(content), ranges, duration: Math.round(duration), position });
}

// Junta o relato ao que já estava guardado.
export function applyReport(existing, report, { duration, nowMs }) {
  const prev = existing ?? {};
  const rates = { ...(prev.rates ?? {}) };
  for (const [key, seconds] of Object.entries(report.rates)) rates[key] = round3((rates[key] ?? 0) + seconds);
  let intervals = mergeIntervals([...(prev.intervals ?? []), ...report.ranges]);
  // Acima do limite, descarta os menores trechos (nunca preenche lacunas: isso criaria cobertura que não existiu).
  let capped = Boolean(prev.capped);
  while (intervals.length > MAX_INTERVALS) {
    let smallest = 0;
    for (let index = 1; index < intervals.length; index++) if (intervals[index][1] - intervals[index][0] < intervals[smallest][1] - intervals[smallest][0]) smallest = index;
    intervals.splice(smallest, 1);
    capped = true;
  }
  const clipped = intervals.map(([a, b]) => [Math.min(a, duration), Math.min(b, duration)]);
  const coverage = Math.min(duration, intervalsLength(clipped));
  const fast = Object.entries(report.rates).filter(([, seconds]) => seconds > 0).map(([key]) => Number(key));
  return {
    wall_seconds: round3((prev.wall_seconds ?? 0) + report.wall),
    content_seconds: round3((prev.content_seconds ?? 0) + report.content),
    rates, intervals, duration,
    capped,
    unique_seconds: capped ? Math.min(duration, Math.max(prev.unique_seconds ?? 0, coverage)) : coverage,
    max_rate: Math.max(prev.max_rate ?? 0, ...fast),
    last_position: report.position,
    last_report_ms: nowMs,
    first_played_at: prev.first_played_at ?? new Date(nowMs).toISOString(),
    updated_at: new Date(nowMs).toISOString()
  };
}

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
const deny = (error, status = 400) => json({ error }, status);

// POST /api/watch. ctx = { db, user, access, validOrigin, rateLimit, now? }
export async function handleWatch(request, url, ctx) {
  if (request.method !== 'POST') return deny('Página indisponível.', 404);
  if (!ctx.validOrigin(request, url)) return deny('Origem inválida.', 403);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return deny('Formato de solicitação inválido.', 415);
  const text = await request.text();
  if (text.length > 8192) return deny('Conteúdo acima do limite.');
  let body;
  try { body = JSON.parse(text); } catch { return deny('Conteúdo inválido.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return deny('Conteúdo inválido.');
  if (!(await ctx.rateLimit('watch:' + ctx.user.id, 30, 60 * 1000))) return deny('Muitos envios. Aguarde um instante.', 429);

  const lesson = ctx.access.catalog.flatMap(module => module.lessons).find(item => item.id === body.lesson_id && item.type === 'video');
  if (!lesson) return deny('Conteúdo indisponível.', 404);

  const nowMs = ctx.now ? ctx.now() : Date.now();
  const refs = {
    watch: ctx.db.collection('learners').doc(ctx.user.id).collection('watch').doc(lesson.id),
    meta: ctx.db.collection('lesson_meta').doc(lesson.id),
    progress: ctx.db.collection('learners').doc(ctx.user.id).collection('progress').doc(lesson.id)
  };
  let outcome;
  await ctx.db.runTransaction(async transaction => {
    const [watch, meta, progress] = await Promise.all([transaction.get(refs.watch), transaction.get(refs.meta), transaction.get(refs.progress)]);
    const parsed = validateReport(body, { nowMs, lastReportMs: watch.exists ? watch.data().last_report_ms : null });
    if (!parsed.ok) { outcome = deny(parsed.error); return; }
    const report = parsed.value;
    // A duração só vale se vier do administrador ou for confirmada por duas pessoas diferentes (±3 s);
    // um relato isolado nunca define o tamanho do vídeo para os outros.
    const metaData = meta.exists ? meta.data() : {};
    const known = lesson.duration ?? metaData.duration ?? null;
    const duration = known ?? report.duration;
    if (known === null) {
      const candidates = (metaData.candidates ?? []).map(item => ({ ...item, users: [...item.users] }));
      let match = candidates.find(item => Math.abs(item.duration - report.duration) <= 3);
      if (!match && candidates.length < 5) { match = { duration: report.duration, users: [] }; candidates.push(match); }
      if (match && !match.users.includes(ctx.user.id)) match.users = [...match.users, ctx.user.id].slice(0, 5);
      const confirmed = match && match.users.length >= 2;
      transaction.set(refs.meta, confirmed
        ? { duration: match.duration, candidates, confirmed_at: new Date(nowMs).toISOString() }
        : { candidates }, { merge: true });
    }
    const doc = applyReport(watch.exists ? watch.data() : null, report, { duration, nowMs });
    transaction.set(refs.watch, doc);
    const completed = known !== null && doc.unique_seconds / duration >= COMPLETE_RATIO;
    if (completed && !progress.data()?.completed_at) {
      transaction.set(refs.progress, { opened_at: progress.data()?.opened_at ?? new Date(nowMs).toISOString(), completed_at: new Date(nowMs).toISOString() }, { merge: true });
    }
    outcome = json({
      unique_seconds: doc.unique_seconds, duration, percent: Math.min(100, Math.round(100 * doc.unique_seconds / duration)),
      completed, wall_seconds: doc.wall_seconds, content_seconds: doc.content_seconds, max_rate: doc.max_rate
    });
  });
  return outcome;
}
