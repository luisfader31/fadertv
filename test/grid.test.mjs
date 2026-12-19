import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { locate, upcoming, channelTime, DAY } from "../player/grid.js";

const G = JSON.parse(readFileSync(new URL("../schedule.json", import.meta.url)));

test("cada día cubre las 24 horas sin huecos ni solapamientos", () => {
  assert.equal(G.days.length, 7);
  for (const d of G.days) {
    assert.equal(d.items[0][0], 0);
    for (let i = 1; i < d.items.length; i++) {
      const [prevStart, prevId] = d.items[i - 1];
      assert.equal(d.items[i][0], prevStart + G.library[prevId].seconds, `día ${d.weekday}, ítem ${i}`);
    }
    const [lastStart, lastId] = d.items.at(-1);
    assert.ok(lastStart < DAY && lastStart + G.library[lastId].seconds >= DAY);
  }
});

test("todos los videos de la grilla están en la biblioteca y tienen id de YouTube", () => {
  for (const d of G.days) for (const [, id] of d.items) {
    assert.ok(G.library[id], id);
    if (!G.library[id].ident) assert.match(G.library[id].youtube, /^[\w-]{11}$/);
  }
});

test("locate encuentra el ítem y el segundo exactos", () => {
  const d = G.days[3], [start, id] = d.items[10];
  const L = locate(G, { wd: 3, s: start + 2.5 });
  assert.equal(L.id, id);
  assert.equal(L.offset, 2.5);
  assert.equal(locate(G, { wd: 3, s: 0 }).i, 0);
  assert.equal(locate(G, { wd: 3, s: DAY - 0.1 }).i, d.items.length - 1);
});

test("dos espectadores en el mismo instante ven lo mismo", () => {
  const t = new Date("2026-12-19T18:00:00Z");
  const a = locate(G, channelTime(G.timezone, t)), b = locate(G, channelTime(G.timezone, new Date(t)));
  assert.deepEqual(a, b);
});

test("no se repite un video antes de 20 emisiones", () => {
  const seq = G.days.flatMap(d => d.items.map(i => i[1])).filter(id => id !== "_ident");
  for (let i = 0; i < seq.length; i++) assert.ok(!seq.slice(Math.max(0, i - 20), i).includes(seq[i]), `posición ${i}`);
});

test("upcoming cruza la medianoche y salta las cortinas", () => {
  const last = G.days[6].items.length - 1;
  const L = locate(G, { wd: 6, s: G.days[6].items[last][0] });
  const next = upcoming(G, L, 3);
  assert.equal(next.length, 3);
  assert.equal(next[0].wd, 0);
  assert.ok(next.every(x => !G.library[x.id].ident));
});
