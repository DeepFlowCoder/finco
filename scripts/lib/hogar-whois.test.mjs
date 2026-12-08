// Intención: el teléfono del capitán emparejaba con «nodo desconocido» porque whois (más de 3 s con la
// Mac cargada; su duración real no se midió) rebasaba el tope de 3 s; un whois lento pero válido debe resolver el nodo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quienEsHogar } from "./hogar-receptor.mjs";

test("whois que tarda 4 s aún resuelve nodo y login", () => {
  const d = mkdtempSync(join(tmpdir(), "whois-"));
  const salida = JSON.stringify({ Node: { StableID: "nSINTETICO1", ComputedName: "iphone-sintetico" }, UserProfile: { LoginName: "persona@ejemplo" } });
  writeFileSync(join(d, "tailscale"), `#!/bin/sh\nsleep 4\ncat <<'X'\n${salida}\nX\n`);
  chmodSync(join(d, "tailscale"), 0o755);
  const antes = process.env.PATH;
  process.env.PATH = `${d}:${antes}`;
  try {
    assert.deepEqual(quienEsHogar("100.64.0.9"), { id: "nSINTETICO1", nombre: "iphone-sintetico", login: "persona@ejemplo" });
  } finally { process.env.PATH = antes; }
});
