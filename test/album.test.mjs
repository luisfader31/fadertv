import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { lightAt, boltAt, pickScenes, BOLT_EVERY } from "../player/scene.js";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const ids = [...read("index.html").matchAll(/data-album="([\w-]+)"/g)].map(m => m[1]);

test("la página ofrece los tres discos", () => assert.deepEqual(ids, ["volny", "onde", "maschera"]));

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
