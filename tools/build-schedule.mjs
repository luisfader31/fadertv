#!/usr/bin/env node
// Genera schedule.json: una semana fija (domingo a sábado) a partir de
// catalog/videos.json y channel.json. Todos los espectadores ven lo mismo
// en el mismo momento porque el reproductor solo mira el reloj y esta grilla.
//
//   node tools/build-schedule.mjs
//
// Cada video va precedido por una cortina de Fader TV ("_ident"), que da
// tiempo a cargar el video siguiente.
import { readFileSync, writeFileSync } from "node:fs";

const DAY = 86400;
const root = new URL("../", import.meta.url);
const C = JSON.parse(readFileSync(new URL("channel.json", root)));
const { videos } = JSON.parse(readFileSync(new URL("catalog/videos.json", root)));
const pool = videos.filter(v => v.include);
if (!pool.length) { console.error("No hay videos con include: true en catalog/videos.json"); process.exit(1); }

// PRNG con semilla: la grilla sale igual cada vez que se genera con el mismo catálogo.
function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const shuffle = (a, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const identSec = C.ident.seconds;
const gap = Math.min(C.rules.noRepeatWithin, pool.length - 1);
const r = rng(C.seed);
const recent = [];
let deck = [];
const days = [];
for (let wd = 0; wd < 7; wd++) {
  const items = [];
  let t = 0;
  while (t < DAY) {
    if (!deck.length) deck = shuffle(pool, r);
    let k = deck.findIndex(v => !recent.slice(-gap).includes(v.id));
    if (k < 0) k = 0;
    const [v] = deck.splice(k, 1);
    recent.push(v.id);
    items.push([t, "_ident"]); t += identSec;
    if (t >= DAY) break;
    items.push([t, v.id]); t += v.seconds;
  }
  days.push({ weekday: wd, items });
}

const used = new Set(days.flatMap(d => d.items.map(i => i[1])));
const library = { _ident: { title: C.name, seconds: identSec, ident: true } };
for (const v of pool) if (used.has(v.id)) library[v.id] = { title: v.title, seconds: v.seconds, youtube: v.id };

writeFileSync(new URL("schedule.json", root), JSON.stringify({
  channel: C.id, name: C.name, timezone: C.timezone,
  note: "Generado por tools/build-schedule.mjs. No editar a mano.",
  dayparts: C.dayparts, library, days,
}) + "\n");

const plays = days.flatMap(d => d.items).filter(i => i[1] !== "_ident").length;
console.log(`Semana generada: ${pool.length} videos, ${plays} emisiones (${Math.round(plays / 7)} por día).`);
