// tanda: lenta
// Intent: FINC-132 (the plan step «volver aunque la nueva no abra» included), part «recorrido-mac»: the household journey runs against an INSTALLED finco.app (its own servidor, datos
// and apagar programs, its own code folder), after the previous version has updated to the candidate, and the go-back
// follows on that household. It runs the REAL runner (`ops/dev/publicacion/recorrido-mac.mjs`) on fake packages built from
// this repository's code and stand-in Mac programs (tests/herramientas/ensayo-falso.mjs). What it does not prove, the real
// dmg, Gatekeeper or the bundled Homebrew programs, only the Mac of the runner shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";
import { CHIP_DE_ESTA_MAQUINA, paqueteFalso, sustitutosDeMac } from "../../tests/herramientas/ensayo-falso.mjs";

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
async function recorrido({ ajustarNuevo }) {
  const dir = mkdtempSync(join(tmpdir(), "recorrido-mac-"));
  try {
    const sust = sustitutosDeMac(join(dir, "sust"));
    const previo = join(dir, "previo"), nuevo = join(dir, "nuevo"), capturas = join(dir, "capturas");
    paqueteFalso({ version: "v1.7", destino: previo, sustitutos: sust, ajustar: (c) => { const m = join(c, "db/migrations"); unlinkSync(join(m, readdirSync(m).sort().at(-1))); } });
    const { sha } = paqueteFalso({ version: "v1.8", destino: nuevo, sustitutos: sust, ajustar: (c) => ajustarNuevo(c, dir), tessdata: tessdataDelSistema() });
    const notas = join(dir, "notas.md");
    writeFileSync(notas, NOTAS);
    // `node --test` marks its children; without removing it the runner's own test run would speak the parent's protocol.
    const { NODE_TEST_CONTEXT, ...entorno } = process.env;
    const puerto = await puertoDeDescarte();
    const r = spawnSync(process.execPath, [RUNNER, "--version", "v1.8", "--con-ensayo", "--sha", sha, "--nuevo", nuevo, "--previo", previo, "--previa", "v1.7", "--notas", notas, "--capturas", capturas, "--chip", CHIP_DE_ESTA_MAQUINA], {
      encoding: "utf8", timeout: 540_000, env: { ...entorno, PUERTO_APP: String(puerto), PATH: `${sust}:${process.env.PATH}` },
    });
    return { estado: r.status, salida: `${r.stdout}${r.stderr}`, rivalCorrio: existsSync(join(dir, "rival-corrio")), candidatoArranco: existsSync(join(dir, "candidato-arranco")), paginas: existsSync(join(capturas, "html")) ? readdirSync(join(capturas, "html")).filter((f) => f.endsWith(".html")) : [] };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("the journey runs on the candidate installed fresh from its dmg, then a keyed previous version refuses the unsigned candidate", { timeout: 600_000 }, async () => {
  const r = await recorrido({ ajustarNuevo: () => {} });
  assert.equal(r.estado, 0, r.salida.slice(-3000));
  for (const paso of ["0 · el dmg de v1.8", "2 · un estado que es sólo imagen entra por el OCR", "7 · la segunda persona", "8 · todo el recorrido corrió sin red", "2 · v1.7 recibe v1.8: se actualiza y vuelve, o lo rechaza si la previa exige firma"]) {
    assert.match(r.salida, new RegExp(`✔ ${paso.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), `el paso «${paso}» no pasó`);
  }
  // Intent: FINC-70 (the captain chose «comprobar que rechaza la versión sin firma y saltar ese ensayo»): the candidate built from main
  // carries no signature, so the previous version that demands one must refuse it, and the update rehearsal is skipped with a say-so.
  assert.match(r.salida, /2 · v1\.7 rechazó v1\.8 sin firma; NO se probó actualizar ni volver/);
  assert.doesNotMatch(r.salida, /v1\.7 se actualizó a v1\.8/);
  assert.doesNotMatch(r.salida, /4\/5 v1\.7 instala v1\.8/);
  assert.ok(r.paginas.some((f) => /ocr/.test(f)), `no page of the OCR step was kept: ${r.paginas.join()}`);
});

test("a candidate whose first start fails turns the journey red at that step and skips the rehearsal", { timeout: 600_000 }, async () => {
  const r = await recorrido({ ajustarNuevo: (c) => unlinkSync(join(c, "scripts/onboarding-formulario.mjs")) });
  assert.notEqual(r.estado, 0);
  assert.match(r.salida, /hogar-no-abre/);
  assert.match(r.salida, /✔ 0 · el dmg de v1\.8 se instala/);
  assert.doesNotMatch(r.salida, /2 · v1\.7 recibe/, "the rehearsal must not run after a red journey");
});

// Intent (FINC-349 buscar-claude): the journey runs with the advisor off. If the candidate's code started the client it finds,
// that is the recorder in the install's HOME, which leaves its mark and turns step 8 red; without a call the same step passes
// (the first test above).
test("a candidate that starts the advisor it finds leaves the recorder's mark and turns step 8 red", { timeout: 600_000 }, async () => {
  const r = await recorrido({ ajustarNuevo: (c) => appendFileSync(join(c, "scripts/onboarding-formulario.mjs"),
    '\nimport { spawnSync as _lanzar } from "node:child_process";\nimport { buscarClaude as _buscar } from "./lib/buscar-claude.mjs";\nimport { join as _unir } from "node:path";\nconst _cliente = _buscar(); if (_cliente === _unir(process.env.HOME, ".local", "bin", "claude")) _lanzar(_cliente, ["ping"]);\n') });
  assert.notEqual(r.estado, 0);
  assert.match(r.salida, /✖ 8 · todo el recorrido corrió sin red hacia afuera y sin asesor/);
  assert.match(r.salida, /el asesor estaba apagado y alguien lo llamó/);
});

// Intent (FINC-349 buscar-claude): a client the package's PATH reaches before the recorder would answer instead of it, so the
// journey refuses to open the household at all (`asesor-alcanzable`) and never runs that client.
test("a client in the package's bin ahead of the recorder stops the journey before any household opens, and is not run", { timeout: 600_000 }, async () => {
  // The rival's mark path goes into the script as a single-quoted shell word, and the candidate's start mark as a JSON string,
  // so no character of the temp path is read as code.
  const r = await recorrido({ ajustarNuevo: (c, dir) => {
    const rival = join(c, "..", "bin", "claude");
    const palabra = `'${join(dir, "rival-corrio").replaceAll("'", "'\\''")}'`;
    writeFileSync(rival, `#!/bin/sh\n: > ${palabra}\nexit 1\n`); chmodSync(rival, 0o755);
    appendFileSync(join(c, "scripts/onboarding-formulario.mjs"),
      `\nimport { writeFileSync as _marcar } from "node:fs";\n_marcar(${JSON.stringify(join(dir, "candidato-arranco"))}, "");\n`);
  } });
  assert.notEqual(r.estado, 0);
  assert.match(r.salida, /asesor-alcanzable/);
  assert.equal(r.candidatoArranco, false, "the candidate started before the refusal");
  assert.equal(r.rivalCorrio, false, "the rival client ran");
});
