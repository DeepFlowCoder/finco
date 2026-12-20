// base-refuerzo.test — el carril MANUAL puede arrancar desde la lectura del REFUERZO del detalle
// que declara el perfil (`ingesta-pdf --base-refuerzo`, `ops/dev/corregir.sh manual <e> <m> refuerzo`).
//
// Todo lo de acá se mide SIN correr un OCR: las negativas del CLI muerden antes de extraer, y el
// guion se juzga por el argv con que llama a `ingesta-pdf` (un `node` falso en el PATH) y por sus
// rechazos, que llegan antes de resolver el plan. El CI corre sólo `node --test`, en ubuntu, sin Vision: por eso este archivo
// existe además del falsador en vivo (`tests/herramientas/falsar-miles-con-punto.sh`).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "ingesta-pdf.mjs");
const GUION = join(RAIZ, "ops", "dev", "corregir.sh");

function correrCLI(extra) {
  const dir = mkdtempSync(join(tmpdir(), "base-refuerzo-"));
  try {
    // Un `.pdf` cualquiera: las negativas de --base-refuerzo muerden ANTES de extraer una página.
    const pdf = join(dir, "x.pdf");
    writeFileSync(pdf, "%PDF-1.4\n");
    const db = join(dir, "l.sqlite");
    const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--periodo", "2026-01", "--db", db, ...extra],
      { encoding: "utf8", cwd: RAIZ });
    assert.equal(existsSync(db), false, "una negativa no crea ni toca el ledger");
    return { status: r.status, err: r.stderr };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("--base-refuerzo exige --ocr, exige --manual y NO convive con --motor/--dpi", () => {
  const sc = ["--institucion", "santander/likeu", "--base-refuerzo"];
  let r = correrCLI(sc);
  assert.equal(r.status, 2); assert.match(r.err, /\[base-refuerzo-sin-ocr\]/);
  r = correrCLI([...sc, "--ocr"]);
  assert.equal(r.status, 2); assert.match(r.err, /\[base-refuerzo-sin-manual\]/);
  r = correrCLI([...sc, "--ocr", "--manual", "--motor", "vision"]);
  assert.equal(r.status, 2); assert.match(r.err, /\[base-refuerzo-con-motor-o-dpi\]/);
  r = correrCLI([...sc, "--ocr", "--manual", "--dpi", "600"]);
  assert.equal(r.status, 2); assert.match(r.err, /\[base-refuerzo-con-motor-o-dpi\]/);
});

test("--base-refuerzo sobre un perfil SIN refuerzo se rechaza nombrado, ANTES que las otras negativas", () => {
  for (const extra of [["--ocr", "--manual"], [], ["--ocr"]]) {
    const r = correrCLI(["--institucion", "bbva", "--base-refuerzo", ...extra]);
    assert.equal(r.status, 1, r.err);
    assert.match(r.err, /\[perfil-sin-refuerzo\]/);
    assert.match(r.err, /NADA se escribió/);
  }
});

// Un `node` FALSO primero en el PATH: contesta la resolución del plan (`cargar.mjs plan-item`) y
// GRABA el argv con que el guion llama a `ingesta-pdf`, sin leer un documento ni tocar un ledger.
// `PLAN_SOLO_OCR=1` hace que la vía de siempre no resuelva, para que el guion caiga a la de OCR.
function correrGuion(palabras, { soloOcr = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "corregir-"));
  try {
    const registro = join(dir, "argv.txt");
    const stub = join(dir, "node");
    writeFileSync(stub, [
      "#!/bin/sh",
      'case "$1" in',
      "  scripts/cargar.mjs)",
      '    case " $* " in *" --ocr "*) ;; *) [ "$PLAN_SOLO_OCR" = 1 ] && exit 1 ;; esac',
      "    printf '/tmp/x.pdf\\tsantander/likeu\\tsantander-crédito\\n' ;;",
      '  scripts/ingesta-pdf.mjs) printf \'%s\\n\' "$@" > "$REGISTRO" ;;',
      "  *) exit 9 ;;",
      "esac",
      "",
    ].join("\n"), { mode: 0o755 });
    const r = spawnSync("sh", [GUION, ...palabras], {
      encoding: "utf8", cwd: RAIZ,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REGISTRO: registro,
        PLAN_SOLO_OCR: soloOcr ? "1" : "0", FC_DB: join(dir, "l.sqlite") },
    });
    const argv = existsSync(registro) ? readFileSync(registro, "utf8").split("\n").filter(Boolean) : null;
    return { status: r.status, err: r.stderr, argv };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("ops/dev/corregir.sh manual … refuerzo: pasa --base-refuerzo y --manual, y JAMÁS --motor ni --dpi", () => {
  const r = correrGuion(["manual", "likeu", "2026-03", "refuerzo"], { soloOcr: true });
  assert.equal(r.status, 0, r.err);
  assert.ok(r.argv, "el guion llamó a ingesta-pdf");
  for (const b of ["--base-refuerzo", "--manual", "--ocr"]) assert.ok(r.argv.includes(b), `falta ${b}: ${r.argv}`);
  assert.equal(r.argv.some((a) => a === "--motor" || a === "--dpi"), false, `la configuración es del PERFIL: ${r.argv}`);
  assert.ok("sh ops/dev/corregir.sh manual likeu 2026-03 refuerzo".length <= 56);
});

test("ops/dev/corregir.sh fila … refuerzo también la pasa; sin la palabra, no", () => {
  let r = correrGuion(["fila", "likeu", "2026-03", "refuerzo"], { soloOcr: true });
  assert.equal(r.status, 0, r.err);
  assert.ok(r.argv.includes("--base-refuerzo"));
  r = correrGuion(["manual", "likeu", "2026-03"], { soloOcr: true });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.argv.includes("--base-refuerzo"), false);
});

test("ops/dev/corregir.sh: una 4ª palabra desconocida, o `refuerzo` fuera de manual/fila, se RECHAZA", () => {
  const sh = (...a) => spawnSync("sh", [GUION, ...a], { encoding: "utf8", cwd: RAIZ, env: { ...process.env, FC_DB: join(tmpdir(), "base-refuerzo-sin-libro.sqlite") } });
  let r = sh("manual", "likeu", "2026-03", "vision");
  assert.equal(r.status, 2); assert.match(r.stderr, /palabra desconocida/);
  r = sh("ver", "likeu", "2026-03", "refuerzo");
  assert.equal(r.status, 2); assert.match(r.stderr, /sólo vale con manual o fila/);
  r = sh("auto", "likeu", "2026-03", "refuerzo");
  assert.equal(r.status, 2);
});

test("ops/dev/corregir.sh reenvía un dpi explícito por su interfaz pública", () => {
  const r = correrGuion(["ver", "corriente", "2026-01", "dpi", "450"], { soloOcr: true });
  assert.equal(r.status, 0, r.err);
  assert.ok(r.argv, "el guion llamó a ingesta-pdf");
  assert.deepEqual(r.argv.filter((a) => a === "--dpi" || a === "450"), ["--dpi", "450"]);
  assert.ok("sh ops/dev/corregir.sh ver corriente 2026-01 dpi 450".length <= 56);
});

test("ops/dev/corregir.sh conserva el default y rechaza un dpi no positivo nombrándolo", () => {
  let r = correrGuion(["ver", "corriente", "2026-01"], { soloOcr: true });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.argv.includes("--dpi"), false);

  for (const dpi of ["", "0", "-1", "3.5", "abc"]) {
    const args = ["ver", "corriente", "2026-01", "dpi"];
    if (dpi) args.push(dpi);
    r = correrGuion(args, { soloOcr: true });
    assert.equal(r.status, 2, `dpi=${JSON.stringify(dpi)}\n${r.err}`);
    assert.match(r.err, /dpi inválido:/);
    assert.match(r.err, /entero positivo/);
  }
});

test("ops/dev/corregir.sh rechaza un dpi sobre un documento con capa de texto, sin llamar a ingesta-pdf", () => {
  const r = correrGuion(["ver", "bbva", "2025-12", "dpi", "450"]);
  assert.equal(r.status, 2, r.err);
  assert.match(r.err, /dpi sin OCR:/);
  assert.equal(r.argv, null);

  const sinDpi = correrGuion(["ver", "bbva", "2025-12"]);
  assert.equal(sinDpi.status, 0, sinDpi.err);
  assert.equal(sinDpi.argv.includes("--ocr"), false);
  assert.equal(sinDpi.argv.includes("--dpi"), false);
});
