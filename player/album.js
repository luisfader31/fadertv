// Disco en pantalla: reproduce un álbum en lugar del vivo, con la escena animada.
// Este archivo solo se carga cuando alguien toca «Escuchar».
import { mmss } from "./grid.js";
import { createStage, pickScenes, BARS } from "./scene.js";

const FPS = 24;          // alcanza para agua y barras, y gasta menos de la mitad que 60
const MAX_WIDTH = 1280;  // más resolución no se nota en movimiento
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Abre el disco. `screen` es la pantalla del canal y `panel` el lugar de los controles.
export async function openAlbum({ dir, screen, panel, onClose }) {
  const [album, scenes] = await Promise.all(["album.json", "scenes.json"].map(async f => {
    const r = await fetch(dir + f, { cache: "no-cache" });
    if (!r.ok) throw new Error(f + " " + r.status);
    return r.json();
  }));

  const view = document.createElement("div");
  view.className = "album-view";
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const caption = document.createElement("p");
  caption.className = "album-sub";
  caption.hidden = true;
  if (album.lang) caption.lang = album.lang;
  view.append(canvas, caption);
  screen.append(view);

  panel.innerHTML = `
    <div class="album-head"><span class="album-kicker"></span><button type="button" class="album-btn" data-do="close">Volver al vivo</button></div>
    <h1 class="album-title"></h1>
    <input class="album-seek" type="range" min="0" max="1000" value="0" aria-label="Posición en la canción">
    <div class="album-row"><span class="album-time">0:00</span><span class="album-note" role="status"></span><span class="album-total"></span></div>
    <div class="album-ctl">
      <button type="button" class="album-btn" data-do="prev">Anterior</button>
      <button type="button" class="album-btn album-main" data-do="play">Reproducir</button>
      <button type="button" class="album-btn" data-do="next">Siguiente</button>
      <button type="button" class="album-btn album-cc" data-do="subs">Subtítulos</button>
    </div>
    <div class="album-list"></div>`;
  const $ = s => panel.querySelector(s);
  $(".album-kicker").textContent = `${album.title} · ${album.author}`;
  // Un disco solo va como lista; si hay varios, cada uno se pliega con su nombre.
  const lists = album.discs.map(name => {
    const ol = document.createElement("ol");
    if (album.discs.length === 1) $(".album-list").append(ol);
    else {
      const box = document.createElement("details"), head = document.createElement("summary");
      head.textContent = name;
      box.append(head, ol);
      $(".album-list").append(box);
    }
    return ol;
  });
  album.tracks.forEach((t, k) => {
    const b = document.createElement("button"), num = document.createElement("small"), name = document.createElement("span"), dur = document.createElement("small");
    b.type = "button"; b.dataset.track = k;
    const ol = lists[t.disc || 0];
    num.textContent = ol.children.length + 1; name.textContent = t.title; dur.textContent = mmss(t.seconds);
    b.append(num, name, dur);
    const li = document.createElement("li");
    li.append(b);
    ol.append(li);
  });

  const sceneOf = pickScenes(album.tracks, scenes);

  // ── Audio ────────────────────────────────────────────────────────────────
  const audio = new Audio();
  audio.crossOrigin = "anonymous"; // necesario para poder leer el espectro
  audio.preload = "auto";
  let i = 0, ctx, analyser, bins, edges, failed = 0, closed = false;

  function connect() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "playback" });
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = .72;
      analyser.minDecibels = -78; analyser.maxDecibels = -18;
      ctx.createMediaElementSource(audio).connect(analyser).connect(ctx.destination);
      bins = new Uint8Array(analyser.frequencyBinCount);
      // Barras repartidas por octavas, de 45 Hz a 14 kHz, como se escucha.
      const hz = ctx.sampleRate / analyser.fftSize;
      edges = Array.from({ length: BARS + 1 }, (_, k) => 45 * (14000 / 45) ** (k / BARS) / hz);
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
  }
  const duration = () => audio.duration || album.tracks[i].seconds;

  function load(k) {
    i = (k + album.tracks.length) % album.tracks.length;
    const t = album.tracks[i];
    audio.src = t.src;
    $(".album-title").textContent = t.title;
    $(".album-note").textContent = "";
    panel.querySelectorAll("[data-track]").forEach((b, n) => n === i ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current"));
    const box = lists[t.disc || 0].closest("details");
    if (box && !box.open) lists.forEach(ol => { ol.parentNode.open = ol.parentNode === box; });
    setScene(sceneOf[i]);
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: album.author, album: album.title });
    loadSubs(t);
    showTime();
  }
  function play() {
    connect();
    // Si el navegador no deja sonar sin un toque, queda en pausa con el botón a la vista.
    audio.play().catch(() => {});
  }
  const go = k => { load(k); play(); };
  function showTime() {
    if (closed) return;
    const d = duration();
    $(".album-seek").value = 1000 * audio.currentTime / d;
    $(".album-time").textContent = mmss(audio.currentTime);
    $(".album-total").textContent = mmss(d);
  }

  // ── Subtítulos ───────────────────────────────────────────────────────────
  // Cada verso es [desde, hasta, texto]. No hay reloj propio: se programa un solo
  // aviso para el próximo cambio, y solo mientras suena.
  let lines = null, subsOn = true, subTimer = 0;
  try { subsOn = localStorage.getItem("fadertv-subs") !== "off"; } catch {}
  const subsUrl = t => `${dir}subs/${t.src.split("/").pop().replace(/\.mp3$/, ".json")}`;

  async function loadSubs(t) {
    lines = null;
    paintSubsButton(); showLine();
    if (!t.subs || !subsOn) return;
    try {
      const r = await fetch(subsUrl(t));
      if (!r.ok) return;
      const got = await r.json();
      if (closed || t !== album.tracks[i]) return; // ya se pasó a otra canción
      lines = got;
      showLine();
    } catch {} // sin subtítulos, la canción suena igual
  }
  function showLine() {
    clearTimeout(subTimer);
    const at = audio.currentTime, now = subsOn && lines?.find(l => at >= l[0] && at < l[1]);
    caption.hidden = !now;
    if (now && caption.textContent !== now[2]) caption.textContent = now[2];
    if (!subsOn || !lines || closed || audio.paused) return;
    const next = now ? now[1] : lines.find(l => l[0] > at)?.[0];
    if (next !== undefined) subTimer = setTimeout(showLine, Math.max(20, (next - at) * 1000 + 10));
  }
  function paintSubsButton() {
    const b = $(".album-cc"), has = !!album.tracks[i].subs;
    b.disabled = !has;
    b.textContent = has ? "Subtítulos" : "Sin subtítulos";
    b.setAttribute("aria-pressed", has && subsOn);
  }
  function toggleSubs() {
    subsOn = !subsOn;
    try { localStorage.setItem("fadertv-subs", subsOn ? "on" : "off"); } catch {}
    if (subsOn && !lines) loadSubs(album.tracks[i]);
    else { paintSubsButton(); showLine(); }
  }
  for (const e of ["playing", "pause", "seeked", "waiting"]) audio.addEventListener(e, showLine);

  audio.addEventListener("timeupdate", showTime);
  audio.addEventListener("ended", () => go(i + 1));
  audio.addEventListener("play", () => { $(".album-main").textContent = "Pausar"; start(); });
  audio.addEventListener("pause", () => { $(".album-main").textContent = "Reproducir"; });
  audio.addEventListener("playing", () => { failed = 0; });
  audio.addEventListener("error", () => {
    if (closed) return;
    // Una canción que no carga se saltea; si fallan todas, no insiste.
    if (++failed < album.tracks.length) go(i + 1);
    else $(".album-note").textContent = "No se pudo cargar la música";
  });

  // ── Dibujo ───────────────────────────────────────────────────────────────
  // El reloj de dibujo solo existe mientras suena y la pestaña está a la vista.
  const bars = new Float32Array(BARS);
  const stage = createStage(canvas);
  if (!stage) canvas.remove();
  let timer = 0, clock = 0, last = 0;
  function frame() {
    const at = performance.now();
    clock += Math.min(.1, (at - last) / 1000); last = at;
    let peak = 0;
    if (analyser && !audio.paused) analyser.getByteFrequencyData(bins);
    else bins?.fill(0);
    for (let k = 0; k < BARS; k++) {
      let v = 0;
      if (bins) {
        const a = edges[k], z = edges[k + 1];
        if (z - a < 1) { const n = Math.floor(a), q = a - n; v = bins[n] * (1 - q) + bins[n + 1] * q; } // graves: entre dos valores
        else for (let n = Math.floor(a); n < z; n++) v = Math.max(v, bins[n]);
      }
      v = (v / 255) ** 1.5;
      bars[k] = Math.max(v, bars[k] * .82);
      peak = Math.max(peak, bars[k]);
    }
    const bass = (bars[2] + bars[4] + bars[6] + bars[8]) / 4;
    stage.draw({ time: still ? 0 : clock, progress: audio.currentTime / duration(), bass: still ? 0 : bass, bars });
    if (audio.paused && peak < .004) stop(); // en pausa: las barras bajan y no se dibuja más
  }
  // La imagen fija queda detrás: es lo que se ve sin WebGL o mientras carga.
  function setScene(next) {
    view.style.backgroundImage = `url("${dir}${next.image}")`;
    stage?.show(next, dir).then(() => {
      if (closed) return;
      if (audio.paused) { last = performance.now(); frame(); } else start();
    }).catch(() => canvas.remove());
  }
  canvas.addEventListener("webglcontextlost", () => { stop(); canvas.remove(); });
  function start() {
    if (!stage?.ready || timer || document.hidden) return;
    last = performance.now();
    timer = setInterval(frame, 1000 / FPS);
  }
  function stop() { clearInterval(timer); timer = 0; }
  const onVisible = () => {
    if (document.hidden) stop();
    else if (!audio.paused) { connect(); start(); }
  };
  document.addEventListener("visibilitychange", onVisible);
  const fit = new ResizeObserver(() => {
    const w = Math.min(MAX_WIDTH, Math.round(view.clientWidth * Math.min(2, devicePixelRatio)));
    if (!w) return;
    canvas.width = w; canvas.height = Math.round(w * 9 / 16);
    if (stage?.ready) frame();
  });

  // ── Controles ────────────────────────────────────────────────────────────
  function close() {
    closed = true;
    stop(); fit.disconnect(); clearTimeout(subTimer);
    document.removeEventListener("visibilitychange", onVisible);
    audio.pause(); audio.removeAttribute("src"); audio.load();
    ctx?.close(); stage?.destroy();
    panel.removeEventListener("click", onClick);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = null;
      for (const a of ["previoustrack", "nexttrack"]) navigator.mediaSession.setActionHandler(a, null);
    }
    view.remove(); panel.replaceChildren();
    onClose();
  }
  const actions = { close, prev: () => go(i - 1), next: () => go(i + 1), play: () => audio.paused ? play() : audio.pause(), subs: toggleSubs };
  function onClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.track) go(+b.dataset.track);
    else actions[b.dataset.do]?.();
  }
  panel.addEventListener("click", onClick);
  $(".album-seek").addEventListener("input", e => { audio.currentTime = duration() * e.target.value / 1000; });
  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("previoustrack", actions.prev);
    navigator.mediaSession.setActionHandler("nexttrack", actions.next);
  }

  fit.observe(view);
  go(0);
}
