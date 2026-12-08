// La cadena ENTERA del sondeo de transferencias (recibo 0325): fixture sintética → PDF →
// `ops/dev/sondeo-transferencias.sh` → CLI → censo. Árbol temporal vía `FC_RAIZ`; jamás `data/`.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const FIX = join(RAIZ, "tests", "fixtures", "pdf-estado");
const TMP = mkdtempSync(join(tmpdir(), "sondeo-transferencias-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

const CARPETA = "_cuentas/santander/sintetica";

function arbol(nombre, { imagen = false } = {}) {
  const raiz = join(TMP, nombre);
  const dir = join(raiz, "data", "estados_cuenta", CARPETA);
  mkdirSync(dir, { recursive: true });
  const pares = [["con-cola", "2026-01-15.pdf"], ["sin-cola", "2026-02-15.pdf"]];
  for (const [f, pdf] of pares) {
    const r = spawnSync("node", [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"),
      join(FIX, `estado-santander-debito-transferencias-${f}.xhtml`), join(dir, pdf),
      ...(imagen ? ["--imagen"] : [])], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  return raiz;
}

const guion = (raiz, ...a) => spawnSync("sh", ["ops/dev/sondeo-transferencias.sh", ...a],
  { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_RAIZ: raiz } });
const cli = (...a) => spawnSync("node", ["scripts/sondeo-transferencias.mjs", ...a], { cwd: RAIZ, encoding: "utf8" });

// Lo que la fixture CON cola imprime y NADA de la salida puede repetir: nombres, cuentas, claves,
// importes, folios y la fecha de una fila.
const CENTINELAS = ["SINTETICA", "SINTETICO", "XXXXXX4321", "XXXXXX8765", "ABC123XYZ", "DEF456UVW",
  "RENTA", "1,200.00", "2,300.00", "1000002", "07-ENE-2026", "2026-01-15.pdf"];

const TEXTO = arbol("texto");

test("sin carpeta: lista las carpetas de cuentas y no mide nada", () => {
  const r = guion(TEXTO);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /_cuentas\/santander\/sintetica/);
  assert.doesNotMatch(r.stdout, /AGREGADO/);
});

test("la cadena entera distingue el estado CON cola del estado SIN cola", () => {
  const r = guion(TEXTO, CARPETA);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /camino: CAPA DE TEXTO/);
  assert.match(r.stdout, /^2026-01 {2}sal 2\/2 · ent 1\/1 · otros 0\/1$/m);
  assert.match(r.stdout, /^2026-02 {2}sal 0\/2 · ent 0\/1 · otros 0\/1$/m);
  assert.match(r.stdout, /salidas con dato de destino: 2 de 4/);
  assert.match(r.stdout, /a la cuenta #/);
  assert.doesNotMatch(r.stdout, /⚠ cruce/);
});

test("FUGA: ni stdout ni stderr llevan contenido del documento", () => {
  const r = guion(TEXTO, CARPETA);
  const salida = r.stdout + r.stderr;
  for (const s of CENTINELAS) assert.ok(!salida.includes(s), `se fugó ${s}`);
});

test("una bandera desconocida se RECHAZA nombrada (exit 2)", () => {
  const r = cli("--dir", join(TEXTO, "data", "estados_cuenta", CARPETA), "--bd", "x");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--bd/);
});

test("otro perfil se niega NOMBRADO (exit 2), sin un censo con forma de respuesta", () => {
  const r = cli("--dir", join(TEXTO, "data", "estados_cuenta", CARPETA), "--institucion", "santander/likeu");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /perfil-fuera-de-alcance/);
  assert.doesNotMatch(r.stdout, /AGREGADO/);
});

const sinTesseract = spawnSync("tesseract", ["--version"]).status !== 0;
test("el carril OCR (PDF de IMAGEN fabricado) cuenta lo mismo que la capa de texto", { skip: sinTesseract && "sin tesseract" }, () => {
  const r = guion(arbol("imagen", { imagen: true }), CARPETA);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /camino: OCR/);
  assert.match(r.stdout, /^2026-01 {2}sal 2\/2 · ent 1\/1 · otros 0\/1$/m);
  assert.match(r.stdout, /^2026-02 {2}sal 0\/2 · ent 0\/1 · otros 0\/1$/m);
  for (const s of CENTINELAS) assert.ok(!(r.stdout + r.stderr).includes(s), `se fugó ${s}`);
});
