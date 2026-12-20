// documentos-lectura — la LECTURA de un documento contra un libro y un store de DESCARTE
// (SPEC-finanzas§documentos-3, PR 4): la identidad terminal↔puerta (los actos que arma
// `actosDeEscritura`, corridos por las puertas, escriben los MISMOS bytes que esas puertas
// tecleadas a mano), y el CLI que sin terminal no lee ni escribe. Material sintético; el camino con
// terminal (texto, imagen, centinelas, sabotajes) lo corre `falsar-lectura-documentos.sh`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { CWD_DE_PRUEBA } from "../../tests/herramientas/hogar-de-prueba.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerLectura, openLedger, migrate, insertDocumento } from "./ledger.mjs";
import { actosDeEscritura } from "./documento-campos.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const SHA = "c3".repeat(32);

function nodo(script, argv, input = "", env = {}) {
  return spawnSync(process.execPath, [join(ROOT, "scripts", script), ...argv], {
    cwd: CWD_DE_PRUEBA, encoding: "utf8", input, env: { ...process.env, ...env },
  });
}

/** Un libro y un store de descarte con un préstamo y un gasto fijo (con su evento) dados de alta. */
function libro(dir) {
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "sesiones.jsonl");
  const env = { FC_REGISTRO_ESCRITURA: join(dir, "registro.log") };
  const par = ["--db", db, "--store", store];
  for (const argv of [
    ["set-prestamo", "--etiqueta", "credito-auto", "--prioritaria", "no"],
    ["set-gasto-fijo", "--etiqueta", "renta-casa", "--clase-flujo", "gasto-real"],
    ["set-seguro", "--etiqueta", "gmm-familia", "--tipo", "gmm", "--estado", "contratado"],
  ]) {
    const r = nodo("onboarding-mantenimiento.mjs", [...argv, ...par], "", env);
    assert.equal(r.status, 0, r.stderr);
  }
  return { db, store, env, par };
}

/** Lo que importa comparar: el modelo y las marcas, sin ids ni sesiones (que nacen distintos). */
function volcado(ruta) {
  const db = abrirLedgerLectura(ruta);
  try {
    const sin = (filas) => filas.map(({ id, sesion_id, ...r }) => r);
    return {
      prestamo: sin(db.prepare("SELECT * FROM prestamo ORDER BY etiqueta").all()),
      gasto_fijo: sin(db.prepare("SELECT * FROM gasto_fijo ORDER BY etiqueta").all()),
      evento: sin(db.prepare("SELECT * FROM evento ORDER BY etiqueta").all()),
      seguro: sin(db.prepare("SELECT * FROM seguro ORDER BY etiqueta").all()),
      verificacion: sin(db.prepare("SELECT * FROM verificacion ORDER BY entidad, etiqueta, campo").all()),
    };
  } finally { db.close(); }
}

/** Corre los actos como los corre `documentos.mjs leer`: set-* (con su stdin) y, si hay, el marcar. */
function correrActos(actos, { db, par, env }) {
  for (const a of actos) {
    const r = nodo("onboarding-mantenimiento.mjs", [...a.set, ...par], a.stdin ?? "", env);
    assert.equal(r.status, 0, `${a.campo}: ${r.stderr}`);
    if (a.marca) {
      const m = nodo("verificar.mjs", [...a.marca, "--db", db], "", env);
      assert.equal(m.status, 0, `${a.campo}: ${m.stderr}`);
    }
  }
}

test("IDENTIDAD terminal↔puerta: los actos de la lectura escriben los MISMOS bytes que las puertas tecleadas", () => {
  const dir = mkdtempSync(join(tmpdir(), "lectura-"));
  try {
    mkdirSync(join(dir, "a"));
    mkdirSync(join(dir, "b"));
    const A = libro(join(dir, "a")), B = libro(join(dir, "b"));
    const credito = actosDeEscritura({ tipo: "contrato-credito", etiqueta: "credito-auto", sha: SHA,
      confirmados: { tasa: "38.4", plazo: "36", dia_pago: "17", fecha_disposicion: "2026-04-10" } });
    const renta = actosDeEscritura({ tipo: "contrato-renta", etiqueta: "renta-casa", sha: SHA,
      confirmados: { monto: "14275.00", dia_pago: "5", vigencia_desde: "2026-05-01", deadline: "2027-04-30", fecha_firma: "2026-04-20" } });
    const poliza = actosDeEscritura({ tipo: "poliza-gmm", etiqueta: "gmm-familia", sha: SHA,
      confirmados: { prima: "8642.17", vigencia_desde: "2026-03-01", deducible: "17530.00" } });
    correrActos([...credito.actos, ...renta.actos, ...poliza.actos], A);

    // B: lo mismo, TECLEADO como lo teclearía el capitán con el papel en la mano.
    const nota = `doc: documento ${SHA}`;
    const tecleo = [
      [["set-prestamo", "--etiqueta", "credito-auto", "--tasa", "38.4"]],
      [["set-prestamo", "--etiqueta", "credito-auto", "--plazo", "36"]],
      [["set-prestamo", "--etiqueta", "credito-auto", "--dia-pago", "17"]],
      [["set-gasto-fijo", "--etiqueta", "renta-casa", "--monto", "14275.00"]],
      [["set-gasto-fijo", "--etiqueta", "renta-casa", "--dia-pago", "5"]],
      [["set-evento", "--etiqueta", "renta-casa", "--deadline", "2027-04-30"]],
      [["set-seguro", "--etiqueta", "gmm-familia", "--prima", "-"], "8642.17\n"],
      [["set-seguro", "--etiqueta", "gmm-familia", "--vigencia-desde", "2026-03-01"]],
      [["set-seguro", "--etiqueta", "gmm-familia", "--deducible", "-"], "17530.00\n"],
    ];
    for (const [argv, input] of tecleo) assert.equal(nodo("onboarding-mantenimiento.mjs", [...argv, ...B.par], input ?? "", B.env).status, 0, argv.join(" "));
    for (const [ent, etq, campo, fuente, fecha] of [
      ["prestamo", "credito-auto", "tasa", "contrato", "2026-04-10"], ["prestamo", "credito-auto", "plazo", "contrato", "2026-04-10"],
      ["gasto_fijo", "renta-casa", "monto", "contrato", "2026-04-20"], ["evento", "renta-casa", "deadline", "contrato", "2026-04-20"],
      ["seguro", "gmm-familia", "prima", "poliza", "2026-03-01"], ["seguro", "gmm-familia", "deducible", "poliza", "2026-03-01"],
    ]) {
      const m = nodo("verificar.mjs", ["marcar", "--entidad", ent, "--etiqueta", etq, "--campo", campo, "--fuente", fuente, "--fecha", fecha, "--nota", nota, "--db", B.db], "", B.env);
      assert.equal(m.status, 0, m.stderr);
    }
    assert.deepEqual(volcado(A.db), volcado(B.db));
    // y lo escrito es lo del papel, fechado con el papel
    const v = volcado(A.db);
    assert.deepEqual([v.prestamo[0].tasa, v.prestamo[0].plazo, v.prestamo[0].dia_pago].map(Number), [38.4, 36, 17]);
    assert.equal(v.evento.find((e) => e.etiqueta === "renta-casa").deadline, "2027-04-30");
    assert.equal(v.seguro[0].prima_centavos, 864217);
    assert.deepEqual([...new Set(v.verificacion.filter((x) => x.nota === nota).map((x) => x.verificado_en))].sort(), ["2026-03-01", "2026-04-10", "2026-04-20"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const cli = (args, env = {}) => nodo("documentos.mjs", args, "", env);

test("CLI leer: uso y banderas fallan nombradas (exit 2) antes de tocar nada", () => {
  assert.equal(cli(["leer"]).status, 2);
  assert.equal(cli(["leer", "x"]).status, 2);
  assert.equal(cli(["leer", "1", "--dpi", "5"]).status, 2);
  const r = cli(["leer", "1", "--ocrr"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--ocrr/);
});

const hayTerminal = spawnSync("sh", ["-c", ": > /dev/tty"], { stdio: "ignore" }).status === 0;

test("CLI leer: sin terminal se NIEGA (exit 3) y no escribe una marca", { skip: hayTerminal ? "hay terminal en esta corrida (lo fija el falsador)" : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lectura-"));
  try {
    const L = libro(dir);
    const db = openLedger(L.db);
    migrate(db, MIGRATIONS);
    insertDocumento(db, { tipo: "contrato-credito", sujeto_entidad: "prestamo", sujeto_etiqueta: "credito-auto", archivo: "x.pdf",
      origen_sha256: SHA, legible: "texto", paginas: 1, registrado_en: "2026-10-08T00:00:00.000Z" });
    db.close();
    const r = cli(["leer", "1", "--raiz", join(dir, "documentos"), "--db", L.db, "--store", L.store], L.env);
    assert.equal(r.status, 3, r.stderr);
    assert.match(r.stderr, /sin-terminal/);
    assert.equal(volcado(L.db).verificacion.filter((v) => v.fuente === "contrato").length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
