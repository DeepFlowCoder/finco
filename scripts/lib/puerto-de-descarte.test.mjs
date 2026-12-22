// The throwaway port picker the live tests share (tests/herramientas/puerto-de-descarte.mjs): its draws stay below
// the ephemeral range, and it skips a port someone listens on and one a closed client connection still holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer as servidorHttp } from "node:http";
import { createServer } from "node:net";
import { once } from "node:events";
import { DESDE, HASTA, puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";

const tiene = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const enSecuencia = (...puertos) => () => puertos.shift() ?? assert.fail("the picker drew past the aimed ports");
const escucha = (p) => new Promise((ok) => {
  const s = createServer();
  s.once("error", (e) => ok(e.code));
  s.listen(p, "127.0.0.1", () => s.close(() => ok("ok")));
});
const oyentes = (p) => spawnSync("sh", ["-c", `lsof -nP -tiTCP:${p} -sTCP:LISTEN 2>/dev/null || true`], { encoding: "utf8" }).stdout.trim();

test("every draw lands below Linux's ephemeral range (32768) and macOS's (49152)", async () => {
  for (let i = 0; i < 30; i++) {
    const p = await puertoDeDescarte();
    assert.ok(Number.isInteger(p) && p >= DESDE && p < 32768, `drew ${p}`);
  }
});

test("a port someone listens on is skipped", async () => {
  const ocupado = await puertoDeDescarte(), libre = await puertoDeDescarte();
  const s = createServer();
  s.listen(ocupado, "127.0.0.1");
  await once(s, "listening");
  try {
    assert.equal(await puertoDeDescarte({ sortear: enSecuencia(ocupado, libre) }), libre);
  } finally { s.close(); }
});

test("a port someone listens on only over IPv6 is skipped: 127.0.0.1 would take it, but app.sh's lsof sees a listener", { skip: !tiene("lsof") && "needs lsof" }, async (t) => {
  const ocupado = await puertoDeDescarte(), libre = await puertoDeDescarte();
  const s = createServer();
  const error = await new Promise((ok) => { s.once("error", ok); s.listen(ocupado, "::1", () => ok(null)); });
  if (error) { t.skip(`no IPv6 loopback here (${error.code})`); return; }
  try {
    assert.equal(await escucha(ocupado), "ok", "a listen on 127.0.0.1 alone would accept the port");
    assert.equal(await puertoDeDescarte({ sortear: enSecuencia(ocupado, libre) }), libre);
  } finally { s.close(); }
});

test("a port a closed client connection still holds in TIME_WAIT is skipped, though lsof shows no listener", { skip: process.platform !== "linux" ? "Linux's case: its ephemeral range starts at 32768" : !tiene("curl") && "needs curl" }, async () => {
  // curl binds its local port without SO_REUSEADDR, like any client the kernel gives a port to, and closes first.
  // Linux then refuses a listen on that port even with the server's SO_REUSEADDR, which Node always sets.
  const tomado = await puertoDeDescarte(), libre = await puertoDeDescarte();
  const http = servidorHttp((_, r) => r.end());
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  try {
    const curl = spawn("curl", ["-s", "-o", "/dev/null", "--max-time", "5", "--local-port", String(tomado), `http://127.0.0.1:${http.address().port}/`]);
    assert.equal((await once(curl, "exit"))[0], 0, "curl reached the local server");
    assert.equal(await escucha(tomado), "EADDRINUSE", "the closed connection holds the port");
    assert.equal(oyentes(tomado), "", "lsof sees no listener on it");
    assert.equal(await puertoDeDescarte({ sortear: enSecuencia(tomado, libre) }), libre);
  } finally { http.close(); }
});

test("when every draw is held it fails naming the range instead of handing back a busy port", async () => {
  const ocupado = await puertoDeDescarte();
  const s = createServer();
  s.listen(ocupado, "127.0.0.1");
  await once(s, "listening");
  try {
    await assert.rejects(puertoDeDescarte({ sortear: () => ocupado, intentos: 3 }), new RegExp(`no free throwaway port from ${DESDE} to ${HASTA - 1} after 3 draws`));
  } finally { s.close(); }
});
