#!/usr/bin/env node
// Pone en index.html la versión de los archivos de player/ (sale de su contenido).
// GitHub Pages deja que el navegador los guarde 10 minutos: sin esto, justo después de
// publicar se pueden mezclar archivos viejos y nuevos, y los discos no arrancan.
//
//   node tools/version.mjs     (después de tocar algo en player/)
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url), page = new URL("index.html", root);
export function version() {
  const hash = createHash("sha256");
  for (const f of readdirSync(new URL("player/", root)).sort()) hash.update(f).update(readFileSync(new URL("player/" + f, root)));
  return hash.digest("hex").slice(0, 8);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const v = version();
  writeFileSync(page, readFileSync(page, "utf8").replace(/(player\/[\w.]+\?v=)\w+/g, `$1${v}`));
  console.log("Versión " + v);
}
