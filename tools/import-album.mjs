#!/usr/bin/env node
// Trae los discos de un mundo del portal luisfadermusica (data.js) a albums/<carpeta>/album.json.
// Los MP3 no se copian: se reproducen desde el sitio donde ya están.
//
//   node tools/import-album.mjs maschera     (o volny, onde…)
//
// Volvé a correrlo cuando el disco sume canciones.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";

const SITE = "https://luisfader.github.io/luisfadermusica/";
const DATA = "https://raw.githubusercontent.com/luisfader/luisfadermusica/main/data.js";
const [id, local] = process.argv.slice(2);
if (!/^[\w-]+$/.test(id || "")) { console.error("Uso: node tools/import-album.mjs <id del mundo> [data.js local]"); process.exit(1); }

let js;
if (local) js = readFileSync(local, "utf8");
else {
  const r = await fetch(DATA);
  if (!r.ok) { console.error("No se pudo bajar data.js: " + r.status); process.exit(1); }
  js = await r.text();
}
// data.js es "window.PORTAL={...};": se lee como JSON, sin ejecutarlo.
const from = js.indexOf("{", js.indexOf("window.PORTAL"));
const { worlds } = JSON.parse(js.slice(from, js.lastIndexOf("}") + 1));
const world = worlds.find(w => w.id === id);
if (!world) { console.error(`No existe el mundo «${id}» en data.js`); process.exit(1); }

const dir = new URL(`../albums/${id}/`, import.meta.url);
const hasSubs = src => existsSync(new URL("subs/" + src.split("/").pop().replace(/\.mp3$/, ".json"), dir));
// Títulos que en data.js tienen un error de tipeo. Se puede borrar cuando se corrija allá.
const FIXED = { "Zorito, zorito": "Zorrito, zorrito" };
const seconds = d => d.split(":").reduce((a, x) => a * 60 + +x, 0);
const tracks = world.discs.flatMap((d, disc) => d.tracks.map((t, k) => ({
  title: (FIXED[t.t] || t.t) + (t.o ? ` (${t.o})` : ""),
  seconds: seconds(t.d),
  src: new URL(t.src, SITE).href,
  ...(d.mood?.[k] && { mood: d.mood[k] }), // A amor, L lluvia, F lucha, M misterio, E esperanza
  ...(disc && { disc }), // posición en «discs»; sin el campo, es el primero
  ...(hasSubs(t.src) && { subs: true }), // los genera tools/sync-lyrics.py
})));
const discs = world.discs.map(d => d.name[world.lang] || d.name.es);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("album.json", dir), JSON.stringify({ id, title: world.title, author: world.author, lang: world.lang, discs, tracks }, null, 1) + "\n");
console.log(`${world.title}: ${tracks.length} canciones, ${Math.round(tracks.reduce((a, t) => a + t.seconds, 0) / 60)} min.`);
