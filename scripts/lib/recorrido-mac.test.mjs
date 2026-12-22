// tanda: lenta
// Intent: FINC-132, part «recorrido-mac»: the household journey runs against an INSTALLED finco.app (its own servidor, datos
// and apagar programs, its own code folder), after the previous version has updated to the candidate, and the go-back
// follows on that household. It runs the REAL runner (`ops/dev/publicacion/recorrido-mac.mjs`) on fake packages built from
// this repository's code and stand-in Mac programs (tests/herramientas/ensayo-falso.mjs). What it does not prove, the real
// dmg, Gatekeeper or the bundled Homebrew programs, only the Mac of the runner shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { paqueteFalso, sustitutosDeMac } from "../../tests/herramientas/ensayo-falso.mjs";

const NOTAS = `---
version: v1.8
desde: v1.7
hasta: ${"a".repeat(40)}
fecha: 2026-12-17
---

# v1.8 — 17 Dec 2026

## What's new

- Open matters appear as «Por decidir» cards above the household board.

## Fixes

- Importing a backup into a fresh install asks for one «sí».

Under the hood: 0 changes you don't see.
`;
/** The folder tesseract reads its languages from on this machine: the package of the real Mac carries its own copy. */
const tessdataDelSistema = () => /"([^"]+)"/.exec(execFileSync("tesseract", ["--list-langs"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n")[0])[1];

const RUNNER = fileURLToPath(new URL("../../ops/dev/publicacion/recorrido-mac.mjs", import.meta.url));

/**
 * Runs the runner as the workflow does (its own process, its own exit code) on a fake v1.7 → v1.8 pair; `ajustarNuevo`
 * touches the candidate's code. A child process, because a failed step of the runner is a failed subtest of its own test
 * run, which would fail this file too.
 */
function recorrido({ ajustarNuevo }) {
  const dir = mkdtempSync(join(tmpdir(), "recorrido-mac-"));
  try {
    const sust = sustitutosDeMac(join(dir, "sust"));
    const previo = join(dir, "previo"), nuevo = join(dir, "nuevo"), capturas = join(dir, "capturas");
    paqueteFalso({ version: "v1.7", destino: previo, sustitutos: sust, ajustar: (c) => { const m = join(c, "db/migrations"); unlinkSync(join(m, readdirSync(m).sort().at(-1))); } });
    const { sha } = paqueteFalso({ version: "v1.8", destino: nuevo, sustitutos: sust, ajustar: ajustarNuevo, tessdata: tessdataDelSistema() });
    const notas = join(dir, "notas.md");
    writeFileSync(notas, NOTAS);
    // `node --test` marks its children; without removing it the runner's own test run would speak the parent's protocol.
    const { NODE_TEST_CONTEXT, ...entorno } = process.env;
    const r = spawnSync(process.execPath, [RUNNER, "--version", "v1.8", "--sha", sha, "--nuevo", nuevo, "--previo", previo, "--previa", "v1.7", "--notas", notas, "--capturas", capturas, "--chip", "x86_64"], {
      encoding: "utf8", timeout: 540_000, env: { ...entorno, PATH: `${sust}:${process.env.PATH}` },
    });
    return { estado: r.status, salida: `${r.stdout}${r.stderr}`, paginas: existsSync(join(capturas, "html")) ? readdirSync(join(capturas, "html")).filter((f) => f.endsWith(".html")) : [] };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("the journey runs on the installed candidate after the update, and going back opens the household", { timeout: 600_000 }, () => {
  const r = recorrido({ ajustarNuevo: () => {} });
  assert.equal(r.estado, 0, r.salida.slice(-3000));
  for (const paso of ["0 · el dmg de v1.8", "2 · v1.7 instala v1.8", "2 · un estado que es sólo imagen entra por el OCR", "7 · la segunda persona", "8 · todo el recorrido corrió sin red", "9 · vuelvo a v1.7"]) {
    assert.match(r.salida, new RegExp(`✔ ${paso.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), `el paso «${paso}» no pasó`);
  }
  assert.ok(r.paginas.some((f) => /ocr/.test(f)), `no page of the OCR step was kept: ${r.paginas.join()}`);
});

test("a candidate that does not start fails the run before the journey and names the step", { timeout: 600_000 }, () => {
  const r = recorrido({ ajustarNuevo: (c) => unlinkSync(join(c, "scripts/onboarding-formulario.mjs")) });
  assert.notEqual(r.estado, 0);
  assert.match(r.salida, /✖ 0 · el dmg de v1\.8 se instala en una carpeta vacía/);
  assert.doesNotMatch(r.salida, /✔ 1 · el arranque guiado/, "the journey must not run on a candidate that did not open");
});
