import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { lightAt, boltAt, pickScenes, BOLT_EVERY } from "../player/scene.js";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ids = [...read("index.html").matchAll(/data-album="([\w-]+)"/g)].map(m => m[1]);

test("la página ofrece los cuatro discos", () => assert.deepEqual(ids, ["misterio", "volny", "onde", "maschera"]));

for (const id of ids) {
  const A = JSON.parse(read(`albums/${id}/album.json`)), S = JSON.parse(read(`albums/${id}/scenes.json`));

  test(`${id}: canciones con audio por https, duración y disco`, () => {
    assert.ok(A.tracks.length >= 20);
    for (const t of A.tracks) {
      assert.ok(t.title);
      assert.ok(t.seconds > 30, t.title);
      assert.match(t.src, /^https:\/\/[\w-]+\.github\.io\/.+\.mp3$/);
      assert.ok(A.discs[t.disc || 0], t.title);
    }
    assert.equal(new Set(A.tracks.map(t => t.src)).size, A.tracks.length);
  });

  test(`${id}: los subtítulos están en orden y dentro de la canción`, () => {
    assert.match(A.lang, /^(ru|it|es)$/);
    const dir = new URL(`../albums/${id}/subs/`, import.meta.url);
    const marked = A.tracks.filter(t => t.subs).map(t => t.src.split("/").pop().replace(/\.mp3$/, ".json"));
    assert.deepEqual(marked.sort(), readdirSync(dir).sort());
    for (const f of marked) {
      let end = 0;
      const lines = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
      const { seconds } = A.tracks.find(t => t.src.endsWith("/" + f.replace(/\.json$/, ".mp3")));
      assert.ok(lines.length > 5, f);
      for (const [from, to, text] of lines) {
        assert.ok(from >= end && to > from && text, `${f}: ${text}`);
        end = to;
      }
      assert.ok(end <= seconds + 2, f);
    }
  });

  test(`${id}: están las imágenes y la luz cambia sin saltos`, () => {
    assert.ok(existsSync(new URL(`../albums/${id}/tapa.webp`, import.meta.url)));
    for (const s of S) {
      for (const f of [s.image, s.mask]) assert.ok(existsSync(new URL(`../albums/${id}/${f}`, import.meta.url)), f);
      assert.equal(s.light[0][0], 0);
      assert.equal(s.light.at(-1)[0], 1);
      const sum = p => lightAt(s.light, p).tint.reduce((a, x) => a + x);
      for (let p = 0; p < 1; p += .01) assert.ok(Math.abs(sum(p + .01) - sum(p)) < .15, s.image);
      assert.equal(sum(2), sum(1));
    }
  });
}

test("las canciones misteriosas de Волны любви van con las escenas de lluvia, y solo ellas", () => {
  const A = JSON.parse(read("albums/volny/album.json")), S = JSON.parse(read("albums/volny/scenes.json"));
  const got = pickScenes(A.tracks, S);
  assert.ok(A.tracks.some(t => t.mood === "M"));
  A.tracks.forEach((t, i) => assert.equal(got[i].effect === "rain", t.mood === "M", t.title));
  assert.equal(new Set(got).size, S.length); // se usan todas
});

test("cada canción de El misterio de los Fader tiene su imagen y se usan todas", () => {
  const A = JSON.parse(read("albums/misterio/album.json")), S = JSON.parse(read("albums/misterio/scenes.json"));
  const files = A.tracks.map(t => t.src.split("/").pop());
  assert.deepEqual(S.flatMap(s => s.track).sort(), files.sort()); // ninguna falta ni se repite
  assert.equal(new Set(pickScenes(A.tracks, S)).size, S.length);
});

test("los relámpagos son suaves: nunca más de uno por ciclo ni cambios bruscos", () => {
  const dt = 1 / 24;
  let last = 0, rising = false, count = 0;
  for (let t = 0; t < BOLT_EVERY * 40; t += dt) {
    const [f] = boltAt(t);
    assert.ok(Math.abs(f - last) < .1, `salto en ${t}`);
    if (f > last && !rising) count++;
    rising = f > last; last = f;
  }
  assert.ok(count <= 40);
});

test("«I tuoi occhi», «Amore lunare» y «Baci fantasma» tienen su propia escena y las demás siguen con la góndola", () => {
  const A = JSON.parse(read("albums/maschera/album.json")), S = JSON.parse(read("albums/maschera/scenes.json"));
  const own = { "I tuoi occhi": "occhi.webp", "Amore lunare": "luna.webp", "Baci fantasma": "bacio.webp" };
  pickScenes(A.tracks, S).forEach((s, i) => assert.equal(s.image, own[A.tracks[i].title] || "escena.webp"));
});
