// tanda: rapida
// Tests del exigible POR CUENTA (recibo 0223) por las interfaces públicas: el CLI `cargar.mjs`
// (terminal y página) y `mapaDesdeDisco` (lo que leen checklist, tablero, calculadora y la vista
// de descargas), contra un árbol y una base SINTÉTICOS creados acá. La fecha entra fija por
// `--hoy` / `hoy`: nada lee el reloj.
//
// El caso que se fija: al 2026-10-01 el calendario exige septiembre de TODAS las cuentas, y una
// tarjeta que corta el 30 todavía no lo emitió (se publica el 2026-10-02). Esa cuenta deja de
// contar septiembre como «sin bajar»; la que corta el 5 sí lo exige; la cuenta de débito, sin
// corte en el modelo, exige por la COTA del cierre de mes + el margen (recibo 0233: tampoco pide
// septiembre el día 1) y la salida lo DICE.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { openLedger, migrate } from "./ledger.mjs";
import { mapaDesdeDisco } from "./cobertura-disco.mjs";
import { pctCobertura } from "./cobertura.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-10-01";

function arbolYBase() {
  const raiz = mkdtempSync(join(tmpdir(), "cobertura-por-corte-"));
  const est = join(raiz, "data", "estados_cuenta");
  const escribir = (rel, mes) => {
    mkdirSync(join(est, rel), { recursive: true });
    writeFileSync(join(est, rel, `${mes}.pdf`), `documento sintetico ${rel}/${mes}\n`);
  };
  // Nombres INVENTADOS. banco-tarde corta el 30, banco-temprano el 5, la cuenta no tiene corte.
  escribir("banco-tarde", "2026-07");
  escribir("banco-tarde", "2026-08");
  escribir("banco-temprano", "2026-07");
  escribir("banco-temprano", "2026-08");
  escribir("_cuentas/banco-dos/ahorro", "2026-08");

  const dbPath = join(raiz, "base.sqlite");
  const db = openLedger(dbPath);
  migrate(db, MIGRATIONS);
  const ins = db.prepare(
    "INSERT INTO tarjeta (etiqueta, institucion, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
  );
  ins.run("tarde", "banco-tarde", null, null, null, 30, 20, "s");
  ins.run("temprano", "banco-temprano", null, null, null, 5, 25, "s");
  db.close();
  return { raiz, dbPath };
}

const correr = (args) => execFileSync(process.execPath, ["scripts/cargar.mjs", ...args],
  { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** El bloque de una cuenta en la terminal: su renglón y los indentados que le siguen. */
function bloqueDe(out, cuenta) {
  const lineas = out.split("\n");
  const i = lineas.findIndex((l) => l.startsWith(`  ${cuenta} `));
  assert.ok(i >= 0, `la cuenta ${cuenta} no salió`);
  const fin = lineas.findIndex((l, k) => k > i && !l.startsWith(`  ${" ".repeat(24)}`));
  return lineas.slice(i, fin < 0 ? undefined : fin).join("\n");
}

test("cargar: cada cuenta dice hasta dónde se le exige y de dónde sale", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    const out = correr(["--raiz", raiz, "--db", dbPath, "--hoy", HOY]);
    assert.match(out, /exigible POR CUENTA: corte \+ 2 d de publicación · sin corte ligado: cierre de mes \+ 2 d \(hoy: hasta 2026-08\)/);
    const tarde = bloqueDe(out, "banco-tarde");
    assert.match(tarde, /exigible hasta 2026-08 \(corte día 30\)/);
    assert.match(tarde, /0 sin bajar/, "septiembre de un banco que corta el 30 se contó sin bajar el 1 de octubre");
    const temprano = bloqueDe(out, "banco-temprano");
    assert.match(temprano, /exigible hasta 2026-09 \(corte día 5\)/);
    assert.match(temprano, /1 sin bajar/);
    const ahorro = bloqueDe(out, "_cuentas/banco-dos/ahorro");
    assert.match(ahorro, /exigible hasta 2026-08 \(sin corte ligado: cierre de mes \+ 2 d\)/);
    assert.match(ahorro, /0 sin bajar/, "septiembre de una cuenta sin corte se exigió la mañana siguiente a su cierre");
    assert.match(ahorro, /aún no exigible: 2026-09 — se exige desde 2026-10-02/);
    assert.match(tarde, /aún no publicado: 2026-09 — corta el 2026-09-30, se espera ~2026-10-02/);
    assert.match(out, /⚠ 1 cuenta\(s\) sin día de corte ligado/);
    // 5 en disco; exigibles: tarde 2 + temprano 3 + ahorro 1 = 6. Con el calendario eran 8.
    assert.match(out, /TOTAL: 0\/6 meses cargados/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("cargar pagina: la tarjeta de cada cuenta lleva su exigencia, y la banda la regla", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    const salida = join(raiz, "cobertura.html");
    correr(["pagina", "--raiz", raiz, "--db", dbPath, "--hoy", HOY, "--salida", salida]);
    const html = readFileSync(salida, "utf8");
    assert.match(html, /se exige documento POR CUENTA: hasta su último corte \+ <b>2<\/b> día\(s\) de publicación/);
    assert.match(html, /se exige hasta <b>2026-08<\/b> — corte el día <b>30<\/b>/);
    assert.match(html, /<b>sin día de corte ligado<\/b>/);
    assert.ok(!html.includes("(el mes en curso todavía no cerró)"), "la banda vieja afirma una regla que ya no es la única");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("mapaDesdeDisco: los demás consumidores ven el MISMO exigible por cuenta", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    const r = mapaDesdeDisco({ raiz, dbPath, hoy: HOY, medirLegibilidad: false });
    assert.equal(r.hasta, "2026-08", "lo que exige una cuenta sin corte (cierre de mes + margen) cambió");
    const c = Object.fromEntries(r.cobertura.cuentas.map((x) => [x.cuenta, x]));
    assert.deepEqual([c["banco-tarde"].exigibleHasta, c["banco-tarde"].via], ["2026-08", "corte"]);
    assert.deepEqual([c["banco-temprano"].exigibleHasta, c["banco-temprano"].via], ["2026-09", "corte"]);
    assert.deepEqual([c["_cuentas/banco-dos/ahorro"].exigibleHasta, c["_cuentas/banco-dos/ahorro"].via], ["2026-08", "calendario"]);
    assert.equal(r.cobertura.total.exigibles, 6);
    assert.equal(pctCobertura(r.cobertura.total), 0);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("sin ledger no hay corte: todas las cuentas por la cota del cierre de mes + el margen", () => {
  const { raiz } = arbolYBase();
  try {
    const r = mapaDesdeDisco({ raiz, dbPath: join(raiz, "no-existe.sqlite"), hoy: HOY, medirLegibilidad: false });
    assert.ok(r.cobertura.cuentas.every((c) => c.via === "calendario" && c.exigibleHasta === "2026-08"));
    // tarde 07-08 · temprano 07-08 · ahorro 08 — septiembre todavía no se exige a nadie el día 1.
    assert.equal(r.cobertura.total.exigibles, 5);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
