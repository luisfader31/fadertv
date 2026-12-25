import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { version } from "../tools/version.mjs";

test("index.html pide la versión actual de cada archivo de player/", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const v = version();
  for (const f of readdirSync(new URL("../player/", import.meta.url)))
    assert.ok(html.includes(`player/${f}?v=${v}"`), `${f}: corré «node tools/version.mjs»`);
});
