// Fader TV: reproductor del "vivo".
// Mira la hora del canal, busca en schedule.json qué está al aire y desde qué segundo,
// y lo reproduce con el reproductor de YouTube. Si un video se atrasa (red lenta,
// publicidad) lo vuelve a poner en hora; si no se puede reproducir, muestra la cortina
// hasta que empiece lo siguiente.
import { channelTime, locate, upcoming, daypart, clock, mmss } from "./grid.js";

const $ = s => document.querySelector(s);
const getJSON = async f => { const r = await fetch(f, { cache: "no-cache" }); if (!r.ok) throw new Error(f + " " + r.status); return r.json(); };

let G, C;
for (let k = 0; ; k++) {
  try { [G, C] = await Promise.all([getJSON("schedule.json"), getJSON("channel.json")]); break; }
  catch { await new Promise(r => setTimeout(r, Math.min(30000, 2000 * 2 ** k))); }
}
document.title = C.name;
$("#name").textContent = C.name;
$("#tagline").textContent = C.tagline;
$("#tz").textContent = C.timeNote;

const now = () => channelTime(G.timezone);
const lib = id => G.library[id];
const DRIFT = 4; // segundos de desfase tolerados antes de corregir

// La grilla se vuelve a pedir cada 15 minutos, por si se publicó una nueva.
setInterval(async () => { try { G = await getJSON("schedule.json"); } catch {} }, 15 * 60000);

// ── Reproductor de YouTube ──────────────────────────────────────────────────
let yt, ready = false, cur = null, broken = null;
window.onYouTubeIframeAPIReady = () => {
  yt = new YT.Player("yt", {
    width: "100%", height: "100%",
    playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 1 },
    events: {
      onReady: () => { ready = true; cur = null; tick(); },
      // La cortina queda puesta hasta que el video realmente arranca: nunca pantalla negra.
      onStateChange: e => { if (e.data === YT.PlayerState.PLAYING && cur && !lib(cur.id).ident) $("#ident").hidden = true; },
      onError: () => { if (cur && !lib(cur.id).ident) { broken = cur.key; showIdent("Volvemos enseguida"); } },
    },
  });
};
const s = document.createElement("script");
s.src = "https://www.youtube.com/iframe_api";
document.head.appendChild(s);

// Los navegadores no reproducen con sonido sin un toque: arrancamos en silencio.
let muted = true;
$("#sound").addEventListener("click", () => {
  if (!ready) return;
  muted = !muted;
  if (muted) yt.mute(); else { yt.unMute(); yt.setVolume(100); yt.playVideo(); }
  $("#sound").textContent = muted ? "🔇 Activar sonido" : "🔊 Silenciar";
});

// Cortina de Fader TV: tapa la pantalla con el logo y un texto.
function showIdent(text) {
  $("#ident").hidden = false;
  $("#identText").textContent = text;
}
const nextTitle = L => { const nx = upcoming(G, L, 1)[0]; return nx ? "Enseguida: " + lib(nx.id).title : ""; };

function render(L) {
  const item = lib(L.id);
  $("#clock").textContent = clock(now().s);
  $("#part").textContent = daypart(G, L.start).name;
  $("#title").textContent = item.ident ? nextTitle(L) : item.title;
  const total = L.end - L.start;
  $("#bar").style.width = (item.ident ? 0 : Math.min(100, 100 * L.offset / total)) + "%";
  $("#time").textContent = item.ident ? "" : mmss(L.offset) + " / " + mmss(total);
  $("#status").textContent = broken === L.key ? "Este video no se puede mostrar acá" : "";
  $("#nextList").innerHTML = upcoming(G, L, 5)
    .map(x => `<li><span class="t">${clock(x.start)}</span> ${escapeHTML(lib(x.id).title)}</li>`).join("");
}
const escapeHTML = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function tick() {
  if (!G) return;
  const L = locate(G, now());
  render(L);
  if (!ready) return;
  const item = lib(L.id);
  if (cur?.key !== L.key) {
    cur = L;
    if (item.ident) {
      // Cortina: tapamos la pantalla y dejamos cargado el video siguiente.
      showIdent(nextTitle(L));
      const nx = upcoming(G, L, 1)[0];
      if (nx) yt.cueVideoById({ videoId: lib(nx.id).youtube, startSeconds: 0 });
    } else {
      broken = null;
      showIdent("Sintonizando…");
      yt.loadVideoById({ videoId: item.youtube, startSeconds: Math.floor(L.offset) });
      if (muted) yt.mute();
    }
    return;
  }
  // Mismo video: lo mantenemos en hora.
  if (!item.ident && broken !== L.key) {
    const st = yt.getPlayerState?.();
    if (st === YT.PlayerState.PLAYING && Math.abs(yt.getCurrentTime() - L.offset) > DRIFT) yt.seekTo(L.offset, true);
    else if (st === YT.PlayerState.PAUSED || st === YT.PlayerState.CUED) yt.playVideo();
    else if (st === YT.PlayerState.ENDED) showIdent(nextTitle(L));
  }
}
setInterval(tick, 1000);
tick();
