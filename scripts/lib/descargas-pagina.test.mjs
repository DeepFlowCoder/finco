// tanda: rapida
// Tests de descargas-pagina — la vista de descargas como página, más el cableado del CLI.
// TODO EL MATERIAL ES INVENTADO ACÁ: etiquetas de cuenta, meses y días de corte fabricados;
// el árbol y la base se arman en un directorio temporal. Ni un monto, ni un número de cuenta,
// ni un PDF real. Es la regla dura del repo.
//
// Se fija:
//   1. Lo VENCIDO se dibuja con glifo y palabra adentro, y lo vencido va a la vista.
//   2. Una cuenta SIN día de corte se dice y no se le predice fecha.
//   3. El render es PURO (sin disco ni base) y la página no trae nada externo ni `<script>`.
//   4. El CLI junta los dos insumos (cobertura + tarjeta.corte) sin un segundo mapa.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { renderPaginaDescargas } from "./descargas-pagina.mjs";
import { vistaDeDescargas, cortesPorInstitucion, GRACIA_DIAS } from "./descargas.mjs";
import { openLedger, migrate } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-09-15";

// ── material INVENTADO ───────────────────────────────────────────────────────────────────
function vistaSintetica() {
  const cortes = cortesPorInstitucion([
    { etiqueta: "amex", institucion: "amex", corte: 19 },
    { etiqueta: "hsbc", institucion: "hsbc", corte: 11 },
  ]);
  return vistaDeDescargas({
    hoy: HOY,
    cortes,
    cuentas: [
      { cuenta: "amex", filas: [{ periodo: "2026-07", estado: "en-disco" }, { periodo: "2026-08", estado: "falta" }] },
      { cuenta: "hsbc", filas: [{ periodo: "2026-07", estado: "en-disco" }, { periodo: "2026-08", estado: "en-disco" }] },
      { cuenta: "_cuentas/santander/captacion", filas: [{ periodo: "2026-08", estado: "falta" }] },
    ],
  });
}

test("lo vencido se dibuja con ⚠ y la palabra, y la cuenta sin corte lo dice", () => {
  const html = renderPaginaDescargas(vistaSintetica(), { hasta: "2026-08", ledgerLeido: true });
  assert.match(html, /VENCIDO/, "la palabra VENCIDO no aparece");
  assert.match(html, /<span class="glifo" aria-hidden="true">⚠<\/span> VENCIDO/, "el glifo ⚠ no va adentro del renglón vencido");
  assert.match(html, /2026-08/, "el mes vencido no aparece");
  assert.match(html, /corte el día <b>19<\/b>/, "el día de corte de la tarjeta no aparece");
  assert.match(html, /día de corte <b>no establecido<\/b>/, "la cuenta sin corte no se declara");
  assert.match(html, /no se puede predecir/, "sin corte la página no debe predecir fecha");
  assert.match(html, /margen de gracia: <b>7<\/b>/, "el margen de gracia tiene que estar visible");
});

test("sin ledger la página dice que no hay corte que leer, y no marca nada vencido", () => {
  const html = renderPaginaDescargas(vistaSintetica(), { hasta: "2026-08", ledgerLeido: false });
  assert.match(html, /No pude leer el ledger/, "sin ledger la página tiene que decirlo");
});

test("sin mapa la página declara ceguera y no dibuja cuentas", () => {
  const vista = vistaDeDescargas({ hoy: HOY, cuentas: [] });
  const html = renderPaginaDescargas(vista, { ledgerLeido: true, sinMapa: true });
  assert.match(html, /No pude leer el mapa de cobertura/, "sin mapa se declara ceguera");
});

test("la página no trae nada externo, no lleva script y declara su viewport", () => {
  const html = renderPaginaDescargas(vistaSintetica(), { hasta: "2026-08", ledgerLeido: true });
  for (const prohibido of ["://", "src=", "@import", "url(", "<link", "<iframe", "fetch(", "XMLHttpRequest", "<script", "$"]) {
    assert.ok(!html.includes(prohibido), `la página referencia algo externo o un monto: ${prohibido}`);
  }
  assert.match(html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
});

test("el render es PURO: no abre disco ni base", () => {
  const fuente = readFileSync(join(HERE, "descargas-pagina.mjs"), "utf8");
  for (const prohibido of ["node:fs", "node:child_process", "./ledger.mjs", "./ledger/", "openLedger", "readFileSync", "writeFileSync"]) {
    assert.ok(!fuente.includes(prohibido), `el render dejó de ser puro: usa ${prohibido}`);
  }
});

test("la lib de la vista es PURA: el join no abre disco ni base", () => {
  const fuente = readFileSync(join(HERE, "descargas.mjs"), "utf8");
  for (const prohibido of ["node:fs", "node:child_process", "node:sqlite", "./ledger.mjs", "./ledger/", "openLedger", "readFileSync"]) {
    assert.ok(!fuente.includes(prohibido), `el join dejó de ser puro: usa ${prohibido}`);
  }
});

// ── el cableado, contra un árbol y una base SINTÉTICOS ───────────────────────────────────

function arbolYBase() {
  const raiz = mkdtempSync(join(tmpdir(), "descargas-"));
  const est = join(raiz, "data", "estados_cuenta");
  const escribir = (rel, mes) => {
    mkdirSync(join(est, rel), { recursive: true });
    writeFileSync(join(est, rel, `${mes}.pdf`), `documento sintetico ${rel}/${mes}\n`);
  };
  // amex: 2026-07 bajado, 2026-08 falta ⇒ con corte 19 está VENCIDO al 2026-09-15.
  escribir("amex", "2026-07");
  // hsbc: 2026-07 y 2026-08 bajados ⇒ al día.
  escribir("hsbc", "2026-07");
  escribir("hsbc", "2026-08");
  // cuenta de débito: 2026-07 bajado, 2026-08 falta, sin corte ⇒ se dice, no se predice.
  escribir("_cuentas/santander/captacion", "2026-07");

  const dbPath = join(raiz, "base.sqlite");
  const db = openLedger(dbPath);
  migrate(db, MIGRATIONS);
  db.prepare(
    "INSERT INTO tarjeta (etiqueta, institucion, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
  ).run("amex", "amex", null, null, null, 19, 10, "s");
  db.prepare(
    "INSERT INTO tarjeta (etiqueta, institucion, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
  ).run("hsbc", "hsbc", null, null, null, 11, 28, "s");
  db.close();
  return { raiz, dbPath };
}

test("el CLI escribe la página desde el mismo join, sin un segundo mapa", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    const salida = join(raiz, "descargas.html");
    execFileSync(process.execPath, [
      "scripts/descargas.mjs", "pagina", "--raiz", raiz, "--db", dbPath,
      "--hoy", HOY, "--salida", salida,
    ], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const html = readFileSync(salida, "utf8");
    assert.ok(html.includes("amex"), "la cuenta amex no salió");
    assert.match(html, /VENCIDO: <b>2026-08<\/b>/, "lo vencido no quedó marcado");
    assert.ok(html.includes("_cuentas/santander/captacion"), "la cuenta de débito no salió");
    assert.ok(!html.includes("$"), "se coló un monto");
    assert.ok(!html.includes("://"), "se coló una referencia externa");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("el CLI imprime la terminal con lo vencido y lo no establecido", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    const out = execFileSync(process.execPath, [
      "scripts/descargas.mjs", "--raiz", raiz, "--db", dbPath, "--hoy", HOY,
    ], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    assert.match(out, /VENCIDO/, "la terminal no marca lo vencido");
    assert.match(out, /amex/, "la cuenta amex no sale en la terminal");
    assert.match(out, /no establecido/, "la cuenta sin corte no se declara honesta");
    assert.match(out, /día 19/, "el día de corte no sale");
    assert.ok(!out.includes("$"), "se coló un monto en la terminal");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("sin directorio de estados el CLI rechaza nombrado, no muestra un mapa vacío", () => {
  const raiz = mkdtempSync(join(tmpdir(), "descargas-vacia-"));
  try {
    const r = execFileSync(process.execPath, [
      "scripts/descargas.mjs", "--raiz", raiz, "--hoy", HOY,
    ], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.fail("esperaba exit ≠ 0");
  } catch (e) {
    assert.equal(e.status, 2);
    assert.match(String(e.stderr || e.stdout || ""), /sin mapa de cobertura/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("una bandera desconocida se rechaza y no cae al default", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    execFileSync(process.execPath, [
      "scripts/descargas.mjs", "--bd", "--raiz", raiz, "--db", dbPath, "--hoy", HOY,
    ], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.fail("esperaba exit 2 por bandera desconocida");
  } catch (e) {
    assert.equal(e.status, 2);
    assert.match(String(e.stderr || ""), /bandera no reconocida: --bd/, "la bandera tiene que nombrarse, no fallar por otra cosa");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("--gracia inválido se rechaza en vez de correr con un margen inventado", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    execFileSync(process.execPath, [
      "scripts/descargas.mjs", "--gracia", "siete", "--raiz", raiz, "--db", dbPath, "--hoy", HOY,
    ], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.fail("esperaba exit 2 por gracia inválida");
  } catch (e) {
    assert.equal(e.status, 2);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
