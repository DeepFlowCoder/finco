// The live-test port picker must reject both listeners and closed client sockets that still prevent a bind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { once } from "node:events";
import { promisify } from "node:util";
import { DESDE, HASTA, puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";

const has = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const loopback = "127.0.0.1";
const listen = async (server, host, port = 0) => {
  server.listen(port, host);
  await once(server, "listening");
  return server.address().port;
};
const expectPortRefused = (port) => assert.rejects(
  puertoDeDescarte({ sortear: () => port, intentos: 1 }), /no free throwaway port/,
);

test("every draw lands below Linux's ephemeral range (32768) and macOS's (49152)", async () => {
  for (let i = 0; i < 30; i++) {
    const p = await puertoDeDescarte();
    assert.ok(Number.isInteger(p) && p >= DESDE && p < 32768, `drew ${p}`);
  }
});

test("two identical draws skip the listening port and accept it only after the listener closes", async (t) => {
  const server = createServer();
  const port = await listen(server, loopback);
  t.after(() => { if (server.listening) server.close(); });
  let draws = 0;
  const picked = await puertoDeDescarte({ intentos: 2, sortear() {
    if (++draws === 2) server.close();
    return port;
  } });
  assert.equal(draws, 2);
  assert.equal(picked, port);
});

test("a port someone listens on only over IPv6 is skipped: 127.0.0.1 would take it, but app.sh's lsof sees a listener", { skip: !has("lsof") && "needs lsof" }, async (t) => {
  const server = createServer();
  let port;
  // Below the ephemeral range an unrelated IPv4 client cannot claim the IPv4 half of this fixture.
  const candidate = await puertoDeDescarte();
  try { port = await listen(server, "::1", candidate); } catch (error) {
    if (!["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)) throw error;
    return t.skip(`no IPv6 loopback here (${error.code})`);
  }
  t.after(() => server.close());
  const ipv4 = createServer();
  await listen(ipv4, loopback, port);
  await new Promise(resolve => ipv4.close(resolve));
  await expectPortRefused(port);
});

test("a port a closed client connection still holds in TIME_WAIT is skipped, though lsof shows no listener", { skip: process.platform !== "linux" || !has("curl") }, async (t) => {
  const http = createHttpServer((_, r) => r.end());
  const port = await listen(http, loopback);
  t.after(() => http.close());
  // Use the port the kernel gave curl, not a purportedly free port sampled before curl connected.
  const { stdout } = await promisify(execFile)("curl", ["-fsS", "--noproxy", "*", "-o", "/dev/null", "--max-time", "5",
    "--write-out", "%{local_port}", `http://${loopback}:${port}/`]);
  const held = Number(stdout);
  assert.ok(Number.isInteger(held) && held > 0 && held !== port, "curl reported its client port");
  const probe = createServer();
  t.after(() => { if (probe.listening) probe.close(); });
  await assert.rejects(listen(probe, loopback, held), { code: "EADDRINUSE" });
  if (has("lsof")) {
    const listeners = spawnSync("lsof", ["-nP", `-tiTCP:${held}`, "-sTCP:LISTEN"], { encoding: "utf8" });
    assert.equal(listeners.stdout, "");
    assert.equal(listeners.status, 1);
  }
  await expectPortRefused(held);
});

test("when every draw is held it fails naming the range instead of handing back a busy port", async (t) => {
  const server = createServer();
  const port = await listen(server, loopback);
  t.after(() => server.close());
  await assert.rejects(puertoDeDescarte({ sortear: () => port, intentos: 3 }), new RegExp(`no free throwaway port from ${DESDE} to ${HASTA - 1} after 3 draws`));
});
