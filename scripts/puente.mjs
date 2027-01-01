#!/usr/bin/env node
// puente — the shared book's door for the bridge from the administrator's own household on the same Mac (FC-Entry 153).
//   node scripts/puente.mjs estado|gasto|pago < acto.json
// The other installation runs it (scripts/lib/puente-cliente.mjs), never a person: it answers one line of JSON and only to
// a pipe; with stdout on a file or a screen it writes nothing there and ends with exit 3. Exit 1 = refused (its code on the
// pipe), 2 = usage.
import { fstatSync, readSync, writeSync } from "node:fs";
import { ejecutarPuente } from "./lib/puente-libro.mjs";
import { MAX_ENTRADA_BYTES } from "./lib/puente-contrato.mjs";

/** stdin, read until it ends or passes the cap: past the cap the act is refused, never cut and read. */
function entrada() {
  const trozos = [];
  const buf = Buffer.alloc(MAX_ENTRADA_BYTES + 1);
  for (let total = 0, n; (n = readSync(0, buf, 0, buf.length, null)) > 0;) {
    total += n;
    if (total > MAX_ENTRADA_BYTES) return null;
    trozos.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(trozos);
}

process.exitCode = ejecutarPuente(process.argv.slice(2), {
  // A pipe or a socket pair: the two ways one program hands its output straight to another.
  esTubo: () => { const s = fstatSync(1); return s.isFIFO() || s.isSocket(); },
  entrada,
  salida: (linea) => { writeSync(1, linea + "\n"); },
  err: (t) => console.error(t),
});
