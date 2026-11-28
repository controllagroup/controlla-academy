// Player do YouTube com medição de tempo assistido. Usa a API oficial de player (IFrame Player API)
// e o núcleo puro watch-core.js. Se a API não carregar (bloqueador, rede), devolve null e o app usa o iframe simples.
import { createTracker } from '/watch-core.js';

let apiPromise;
function loadApi() {
  apiPromise ??= new Promise(resolve => {
    if (window.YT?.Player) return resolve(window.YT);
    const timeout = setTimeout(() => resolve(null), 8000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); resolve(window.YT); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { clearTimeout(timeout); resolve(null); };
    document.head.append(script);
  }).then(api => { if (!api) apiPromise = null; return api; }); // falhou: tenta de novo na próxima aula
  return apiPromise;
}

const PLAYING = 1;
const SEND_EVERY_MS = 15000;

// startWatching({ mount: id do elemento, video: id do vídeo, onSend(report, { keepalive }) })
// Devolve { stop() } ou null se não foi possível iniciar o player com medição.
// cancelled(): true se o diálogo já foi fechado/trocado enquanto a API carregava.
export async function startWatching({ mount, video, onSend, cancelled = () => false, startAt = 0 }) {
  const YT = await loadApi();
  if (!YT || cancelled()) return null;
  const tracker = createTracker();
  let player, state = -1, timer, lastSend = Date.now(), stopped = false;

  const sample = () => {
    if (stopped || typeof player?.getCurrentTime !== 'function') return;
    tracker.sample({ playing: state === PLAYING, position: player.getCurrentTime(), rate: player.getPlaybackRate(), duration: player.getDuration(), t: Date.now() });
  };
  const flush = options => {
    sample();
    const report = tracker.flush();
    if (report) onSend(report, options ?? {});
    lastSend = Date.now();
  };

  const ready = await new Promise(resolve => {
    const guard = setTimeout(() => resolve(false), 10000);
    try {
      player = new YT.Player(mount, {
        host: 'https://www.youtube-nocookie.com', videoId: video, width: '100%', height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, ...(startAt > 0 ? { start: Math.floor(startAt) } : {}) },
        events: {
          onReady: () => { clearTimeout(guard); resolve(true); },
          onError: () => { clearTimeout(guard); resolve(false); },
          onStateChange: event => {
            sample(); // fecha o intervalo com o estado anterior
            state = event.data;
            sample();
            if (state !== PLAYING) flush();
          }
        }
      });
    } catch { clearTimeout(guard); resolve(false); }
  });
  if (!ready || cancelled()) { try { player?.destroy?.(); } catch { /* sem player */ } return null; }

  timer = setInterval(() => {
    sample();
    if (state === PLAYING && Date.now() - lastSend >= SEND_EVERY_MS) flush();
  }, 1000);
  const onHide = () => { if (document.visibilityState === 'hidden') flush({ keepalive: true }); };
  document.addEventListener('visibilitychange', onHide);
  addEventListener('pagehide', onHide);

  return {
    stop() {
      if (stopped) return;
      flush({ keepalive: true });
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      removeEventListener('pagehide', onHide);
      try { player.destroy(); } catch { /* o diálogo já foi fechado */ }
    }
  };
}
