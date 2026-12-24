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
let album = false; // hay un disco puesto en lugar del vivo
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
  const b = $("#sound");
  b.classList.toggle("is-muted", muted);
  b.innerHTML = muted ? '<svg><use href="#i-muted"/></svg><span>Tocá para escuchar</span>' : '<svg><use href="#i-sound"/></svg><span>Silenciar</span>';
  b.setAttribute("aria-label", muted ? "Activar sonido" : "Silenciar");
});

// Cortina de Fader TV: tapa la pantalla con el logo y un texto.
function showIdent(text) {
  $("#ident").hidden = false;
  $("#identText").textContent = text;
}
const nextTitle = L => { const nx = upcoming(G, L, 1)[0]; return nx ? "Enseguida: " + lib(nx.id).title : ""; };

const YT_CHANNEL = $("#ytLink").href;
const LOWER = 8;    // segundos que el zócalo con el título queda en pantalla al empezar un video
const SOON = 10;    // segundos antes del final en que se anuncia lo que viene
let guideKey = "", dayKey = "";

function render(L) {
  const item = lib(L.id);
  const t = now().s;
  const part = daypart(G, L.start);
  $("#clock").textContent = clock(t);
  $("#part").textContent = part.name;
  $("#title").textContent = item.ident ? nextTitle(L) : item.title;
  const total = L.end - L.start;
  $("#bar").style.width = (item.ident ? 0 : Math.min(100, 100 * L.offset / total)) + "%";
  $("#time").textContent = item.ident ? "" : mmss(L.offset) + " / " + mmss(total);
  $("#left").textContent = item.ident ? "" : "faltan " + mmss(L.left);
  $("#status").textContent = broken === L.key ? "Este video no se puede mostrar acá" : "";
  $("#ytLink").href = item.youtube ? "https://www.youtube.com/watch?v=" + item.youtube : YT_CHANNEL;

  // Zócalo: el título al empezar, y lo que viene cuando el video está por terminar.
  const nx = upcoming(G, L, 1)[0];
  const intro = !item.ident && broken !== L.key && L.offset < LOWER;
  const outro = !item.ident && broken !== L.key && nx && L.left < SOON && total > 3 * SOON;
  $("#lower").classList.toggle("on", intro || outro);
  if (intro || outro) {
    $("#lowerTag").textContent = intro ? "Ahora" : "Enseguida";
    $("#lowerTag").classList.toggle("next", !intro);
    $("#lowerTitle").textContent = intro ? item.title : lib(nx.id).title;
  }

  const next = upcoming(G, L, 6);
  const gk = next.map(x => x.wd + ":" + x.start).join();
  if (gk !== guideKey) {
    guideKey = gk;
    $("#nextList").innerHTML = next.map((x, i) => {
      const v = lib(x.id);
      return `<li><div class="thumb" style="--h:${hue(v.title)}">${escapeHTML([...v.title.trim()][0] || "")}` +
        `<img src="https://i.ytimg.com/vi/${encodeURIComponent(v.youtube)}/mqdefault.jpg" alt="" loading="lazy">` +
        `<span class="dur">${mmss(v.seconds)}</span></div>` +
        `<div class="meta"><span class="t">${i === 0 ? "Enseguida · " : ""}${clock(x.start)}</span>` +
        `<span class="ttl">${escapeHTML(v.title)}</span></div></li>`;
    }).join("");
  }

  // Franjas del día, con una aguja en la hora actual.
  const hm = x => { const [h, m] = x.split(":").map(Number); return h * 3600 + m * 60; };
  if (dayKey !== part.name) {
    dayKey = part.name;
    $("#dayStrip").innerHTML = G.dayparts.map(p =>
      `<div class="slot${p === part ? " on" : ""}" style="--w:${hm(p.to) - hm(p.from)}"><b>${escapeHTML(p.name)}</b><small>${p.from} – ${p.to}</small></div>`
    ).join("") + `<span class="needle"></span>`;
  }
  $("#dayStrip .needle").style.left = (100 * t / 86400) + "%";
}
// Si la miniatura de YouTube no carga, queda el color con la inicial.
$("#nextList").addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.remove(); }, true);
const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) % 360; return h; };
const escapeHTML = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function tick() {
  if (!G) return;
  const L = locate(G, now());
  render(L);
  if (!ready || album) return;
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

// ── Discos ──────────────────────────────────────────────────────────────────
// Un disco reemplaza al vivo en la pantalla: YouTube se detiene del todo mientras
// suena, y al cerrarlo se vuelve al vivo en el segundo que corresponde.
async function playAlbum(id) {
  if (album) return;
  album = true;
  if (ready) yt.stopVideo();
  document.body.classList.add("on-album");
  const leave = () => {
    album = false; cur = null;
    document.body.classList.remove("on-album");
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    tick();
  };
  try {
    const { openAlbum } = await import("./album.js");
    await openAlbum({ dir: `albums/${id}/`, screen: $(".screen"), panel: $("#albumPanel"), onClose: leave });
  } catch { leave(); }
}
for (const b of document.querySelectorAll("[data-album]")) {
  b.addEventListener("click", () => playAlbum(b.dataset.album));
  if (location.hash === "#" + b.dataset.album) playAlbum(b.dataset.album); // enlace directo al disco
}

setInterval(tick, 1000);
tick();
