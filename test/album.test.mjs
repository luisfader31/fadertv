import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { lightAt } from "../player/scene.js";

const dir = new URL("../albums/maschera/", import.meta.url);
const A = JSON.parse(readFileSync(new URL("album.json", dir)));

test("el disco tiene sus canciones con audio por https y duración", () => {
  assert.ok(A.tracks.length >= 22);
  for (const t of A.tracks) {
    assert.ok(t.title);
    assert.ok(t.seconds > 30, t.title);
    assert.match(t.src, /^https:\/\/[\w-]+\.github\.io\/.+\.mp3$/);
  }
  assert.equal(new Set(A.tracks.map(t => t.src)).size, A.tracks.length);
});

test("están la escena, la máscara y la tapa", () => {
  for (const f of ["escena.webp", "mascara.webp", "tapa.webp"]) assert.ok(existsSync(new URL(f, dir)), f);
});

test("la luz va del atardecer a la noche y al amanecer sin saltos", () => {
  const sum = p => lightAt(p).tint.reduce((a, x) => a + x);
  assert.equal(sum(0), 3);
  assert.ok(sum(.4) < sum(0) * .6);
  assert.ok(sum(1) > sum(.4));
  for (let p = 0; p < 1; p += .01) assert.ok(Math.abs(sum(p + .01) - sum(p)) < .15);
  assert.ok(Number.isFinite(sum(NaN || 0)) && Number.isFinite(sum(2)));
});
