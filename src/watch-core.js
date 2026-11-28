// Núcleo puro da medição de tempo assistido (sem DOM). Usado pelo navegador (watch.js) e pelo servidor.

// Velocidades aceitas. O player padrão do YouTube chega a 2x; valores maiores só aparecem com extensões.
export const ALLOWED_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4];

export function snapRate(rate) {
  const value = Number(rate);
  if (!Number.isFinite(value)) return 1;
  return ALLOWED_RATES.reduce((best, item) => (Math.abs(item - value) < Math.abs(best - value) ? item : best), ALLOWED_RATES[0]);
}

// Junta trechos [início, fim] que se tocam ou se sobrepõem.
export function mergeIntervals(list) {
  const sorted = list.map(([a, b]) => [a, b]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const out = [];
  for (const [a, b] of sorted) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const intervalsLength = list => list.reduce((sum, [a, b]) => sum + (b - a), 0);

const round3 = value => Math.round(value * 1000) / 1000;

// Acompanha amostras do player (a cada ~1 s e a cada mudança de estado) e acumula:
// tempo real assistido, segundos reais por velocidade e trechos do vídeo cobertos.
export function createTracker() {
  let wall = 0, rates = {}, ranges = [], duration = 0, position = 0, current = null, last = null;

  const closeRange = () => {
    if (!current) return;
    const start = Math.floor(current.start), end = Math.floor(current.end);
    if (end > start) ranges.push([start, end]);
    current = null;
  };

  return {
    // sample({ playing, position (s), rate, duration (s), t (ms) })
    sample({ playing, position: now, rate, duration: total, t }) {
      if (Number.isFinite(total) && total > 0) duration = total;
      position = now;
      const speed = snapRate(rate);
      if (last?.playing) {
        const dt = (t - last.t) / 1000, advance = now - last.pos;
        // Intervalo plausível: o vídeo avançou aproximadamente (tempo real × velocidade).
        const plausible = dt > 0 && advance >= 0.5 * dt * last.rate - 1.5 && advance <= 1.25 * dt * last.rate + 1.5;
        if (plausible && current) {
          wall += dt;
          rates[last.rate] = (rates[last.rate] ?? 0) + dt;
          current.end = now;
        } else {
          closeRange(); // salto, volta ou aba suspensa: nada é contado
          if (playing) current = { start: now, end: now };
        }
      }
      if (!playing) closeRange();
      else if (!current) current = { start: now, end: now };
      last = { t, pos: now, rate: speed, playing };
    },

    // Devolve o que foi acumulado desde o último flush (ou null) e continua acompanhando.
    flush() {
      const wasPlaying = Boolean(current);
      closeRange();
      const out = wall > 0 || ranges.length
        ? { wall: round3(wall), rates: Object.fromEntries(Object.entries(rates).map(([key, value]) => [key, round3(value)])), ranges, duration, position }
        : null;
      wall = 0; rates = {}; ranges = [];
      if (wasPlaying && last?.playing) current = { start: position, end: position };
      return out;
    }
  };
}

// Texto curto para tempos: "45 s", "12 min", "2 h 3 min".
export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return total === 0 ? '0 min' : `${total} s`;
  const hours = Math.floor(total / 3600), minutes = Math.round((total % 3600) / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

// Resumo do que a pessoa assistiu, considerando só as aulas dadas (visíveis para ela).
export function watchSummary(lessons, watch) {
  const known = new Map(lessons.filter(lesson => lesson.type === 'video').map(lesson => [lesson.id, lesson]));
  let wall = 0, content = 0, covered = 0, total = 0;
  for (const row of watch) {
    if (!known.has(row.lesson_id)) continue;
    wall += row.wall_seconds ?? 0;
    content += row.content_seconds ?? 0;
  }
  for (const lesson of known.values()) {
    const row = watch.find(item => item.lesson_id === lesson.id);
    const duration = lesson.duration ?? row?.duration ?? 0;
    if (!duration) continue;
    total += duration;
    covered += Math.min(duration, row?.unique_seconds ?? 0);
  }
  return {
    wall, coveredSeconds: covered, totalSeconds: total,
    coveredPercent: total ? Math.round(100 * covered / total) : 0,
    averageRate: wall ? Math.round(content / wall * 100) / 100 : 1
  };
}

// Ponto para retomar o vídeo: volta onde a pessoa parou, exceto no começo (10 s) e no fim (15 s).
export function resumeAt(row, fallbackDuration = 0) {
  const position = Number(row?.last_position), duration = Number(row?.duration) || Number(fallbackDuration) || 0;
  if (!Number.isFinite(position) || position < 10) return 0;
  if (duration && position > duration - 15) return 0;
  return Math.floor(position);
}

// Aula para "Continuar": a aberta mais recentemente e ainda não concluída; senão a primeira pendente.
export function pickResume(lessons, progress) {
  const pending = lessons.filter(item => !progress.get(item.id)?.completed_at);
  const opened = pending.filter(item => progress.get(item.id)?.opened_at)
    .sort((a, b) => String(progress.get(b.id).opened_at).localeCompare(String(progress.get(a.id).opened_at)));
  return opened[0] ?? pending[0] ?? null;
}
