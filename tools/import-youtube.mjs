#!/usr/bin/env node
// Arma catalog/videos.json a partir de la lista del canal de YouTube.
//
//   yt-dlp --flat-playlist -J "https://www.youtube.com/@LocodelSur/videos" > /tmp/canal.json
//   node tools/import-youtube.mjs /tmp/canal.json
//
// Conserva lo que se haya editado a mano en el catálogo ("include", "title").
// Los videos nuevos entran o no según "selection" de channel.json.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const src = process.argv[2];
if (!src) { console.error("Uso: node tools/import-youtube.mjs <salida de yt-dlp -J>"); process.exit(1); }
const root = new URL("../", import.meta.url);
const C = JSON.parse(readFileSync(new URL("channel.json", root)));
const catPath = new URL("catalog/videos.json", root);
const old = existsSync(catPath) ? JSON.parse(readFileSync(catPath)) : { videos: [] };
const prev = new Map(old.videos.map(v => [v.id, v]));
const sel = C.selection;

const dump = JSON.parse(readFileSync(src));
const videos = dump.entries.filter(e => e.duration).map(e => {
  const p = prev.get(e.id);
  const auto = e.duration >= sel.minSeconds && (e.view_count ?? 0) >= sel.minViews && !sel.excludeTitles.includes(e.title);
  return {
    id: e.id,
    title: p?.title ?? e.title,
    seconds: Math.round(e.duration),
    views: e.view_count ?? 0,
    include: p && "manual" in p ? p.include : auto,
    ...(p?.manual ? { manual: true } : {}),
  };
}).sort((a, b) => b.views - a.views);

writeFileSync(catPath, JSON.stringify({
  source: dump.channel_url || dump.webpage_url,
  channel: dump.channel || dump.uploader,
  updated: new Date().toISOString().slice(0, 10),
  videos,
}, null, 1) + "\n");
const on = videos.filter(v => v.include);
console.log(`${videos.length} videos en el catálogo, ${on.length} al aire (${Math.round(on.reduce((s, v) => s + v.seconds, 0) / 60)} min).`);
