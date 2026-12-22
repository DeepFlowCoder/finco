// A throwaway TCP port for a test that starts a server in another process, which then listens on 127.0.0.1.
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";

// Draws come from [DESDE, HASTA): below 32768, where Linux's ephemeral ports start (macOS's start at 49152). The
// kernel hands ephemeral ports to outgoing connections, and one that closed first stays in TIME_WAIT for a minute
// holding its port: lsof's LISTEN filter does not show it, yet the server's listen fails with EADDRINUSE. No client
// connection is given a port from this range, so none can take it between the draw and the server's listen.
export const DESDE = 20000;
export const HASTA = 32768;

const sortearEnRango = () => DESDE + Math.floor(Math.random() * (HASTA - DESDE));

/**
 * A port from [DESDE, HASTA) with no listener lsof can see (what the app's shell wrappers ask before they start a
 * server) that also accepts a listen on 127.0.0.1 (what the server does). `sortear` exists so a test can aim the
 * draw at a port it holds.
 *
 * @param {{ sortear?: () => number, intentos?: number }} [opciones]
 * @returns {Promise<number>}
 */
export async function puertoDeDescarte({ sortear = sortearEnRango, intentos = 50 } = {}) {
  for (let i = 0; i < intentos; i++) {
    const p = sortear();
    if (sinOyente(p) && (await sePuedeEscuchar(p))) return p;
  }
  throw new Error(`no free throwaway port from ${DESDE} to ${HASTA - 1} after ${intentos} draws`);
}

// Without lsof (stdout null) only the listen decides, which is all the server itself needs.
const sinOyente = (p) => (spawnSync("lsof", ["-nP", `-tiTCP:${p}`, "-sTCP:LISTEN"], { encoding: "utf8" }).stdout ?? "").trim() === "";

const sePuedeEscuchar = (p) => new Promise((ok) => {
  const s = createServer();
  s.once("error", () => ok(false));
  s.listen(p, "127.0.0.1", () => s.close(() => ok(true)));
});
