// volumen.test — what `scripts/volumen.mjs abrir --si-hace-falta` (the step of `ops/app.sh abrir` that opens the household)
// prints for the Mac window. Intent: with the household in the encrypted volume, the window does not report «finco tardó
// demasiado en abrir.» while the fingerprint is pending; it can only tell the open started from this line, written before
// the touch is asked for. The chip helper is a stand-in that refuses the way the real one does when the person cancels
// (`llave-chip.swift`, `autenticar`); every household here is invented.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "volumen.mjs");
let base;
before(() => { base = mkdtempSync(join(tmpdir(), "volumen-cli-")); });
after(() => rmSync(base, { recursive: true, force: true }));

/** An installation whose volume exists, with `activo` as given; the chip files are only names the helper is handed. */
function instalacion(activo) {
  const raiz = mkdtempSync(join(base, "inst-"));
  mkdirSync(join(raiz, "volumen"), { mode: 0o700 });
  writeFileSync(join(raiz, "volumen", "estado.json"), JSON.stringify({ formato: 1, activo }) + "\n", { mode: 0o600 });
  for (const f of ["llave.blob", "codigo.envuelto"]) writeFileSync(join(raiz, "volumen", f), "x", { mode: 0o600 });
  return raiz;
}

/**
 * The chip helper when the person cancels the touch. When it is asked, it copies what the CLI had already written to its
 * stdout (a file here) into `visto`, so the test can tell the start line was out before the touch.
 */
function llaveQueCancela(raiz) {
  const bin = join(raiz, "llave-falsa.sh");
  writeFileSync(bin, `#!/bin/sh
cat "$FC_SALIDA_DEL_CLI" > "$FC_VISTO_AL_PEDIR"
echo '{"error":"autenticacion-cancelada","ok":false,"paso":"autenticar"}' >&2
exit 8
`);
  chmodSync(bin, 0o700);
  return bin;
}

function abrir(raiz) {
  const salida = join(raiz, "salida.txt"), visto = join(raiz, "visto.txt");
  const fd = openSync(salida, "w");
  try {
    const r = spawnSync(process.execPath, [CLI, "abrir", "--si-hace-falta"], {
      stdio: ["ignore", fd, "pipe"], encoding: "utf8", timeout: 30_000,
      env: { ...process.env, FC_HOGAR_RAIZ: raiz, FC_LLAVE_BIN: llaveQueCancela(raiz), FC_SALIDA_DEL_CLI: salida, FC_VISTO_AL_PEDIR: visto },
    });
    return { estado: r.status, salida: readFileSync(salida, "utf8"), errores: r.stderr, visto: existsSync(visto) ? readFileSync(visto, "utf8") : null };
  } finally { closeSync(fd); }
}

test("an active volume's open says it started before the touch is asked, and a cancelled touch ends the launch", () => {
  const r = abrir(instalacion(true));
  assert.equal(r.visto, "volumen: abriendo tu hogar\n", "the start line was already out when the helper asked for the touch");
  assert.equal(r.salida, "volumen: abriendo tu hogar\n", "nothing else reaches the window: the refusal goes to stderr");
  assert.equal(r.estado, 1);
  assert.match(r.errores, /No se confirmó tu huella: el hogar sigue cerrado\./);
});

test("with no active volume the launcher's open step prints nothing and asks for no touch", () => {
  const r = abrir(instalacion(false));
  assert.deepEqual([r.estado, r.salida, r.visto], [0, "", null]);
});
