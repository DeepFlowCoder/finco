// tanda: rapida
// Integración de seguro en el modelo reconstruible. Sólo datos sintéticos y temporales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { primaMensualizada, validarSeguro } from "./seguros.mjs";
import { FUENTES, FUENTES_QUE_VERIFICAN, CAMPOS, CADUCA_DIAS, ENTIDADES_VERIFICABLES } from "./verificacion.mjs";
import { FUENTES_POR_CAMPO, SUBCOMANDO } from "./plan-verificacion.mjs";
import { TABLAS_MODELO, openLedger, migrate, persistirModelo, leerSeguros, leerVerificaciones, totalEntidadesDB } from "./ledger.mjs";
import { proyectarEntidades, totalEntidades } from "./onboarding-proyeccion.mjs";
import { LISTA_DE_TABLA, vaciamientosDelModelo } from "./vaciamiento-modelo.mjs";
import { normalizarCompromisos } from "./compromisos.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const ENV = { ...process.env, NODE_NO_WARNINGS: "1" };

function conBase(fn) {
  const dir = mkdtempSync(join(tmpdir(), "seguro-sint-"));
  try { return fn({ db: join(dir, "ledger.sqlite"), store: join(dir, "sesiones.jsonl") }); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
function mant(args, opts = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: RAIZ, env: ENV, encoding: "utf8", ...opts });
}

test("SABOTAJE prima sin periodicidad: el compromiso no inventa mensual", () => {
  assert.deepEqual(primaMensualizada({ prima_centavos: 120000 }), { ok: false, motivo: "sin-periodicidad" });
  const r = normalizarCompromisos({
    seguros: [{ etiqueta: "poliza-sintetica", estado: "contratado", prima_centavos: 120000, vigencia_hasta: "2026-12-31" }],
    periodo: "2026-01", hoy: "2026-01-01",
  });
  assert.equal(r.compromisos.length, 0);
  assert.deepEqual(r.sinHorizonte, [{ origen: "seguro", etiqueta: "poliza-sintetica", motivo: "sin-periodicidad" }]);
});

test("SABOTAJE no-contratado con prima: la fila resultante se rechaza", () => {
  assert.ok(validarSeguro({ tipo: "vida", estado: "no-contratado", prima_centavos: 120000 }).errores.includes("estado-con-prima"));
});

test("SABOTAJE poliza verifica: es fuente documental y jamás estado-de-cuenta para seguro", () => {
  assert.ok(FUENTES.has("poliza"));
  assert.ok(FUENTES_QUE_VERIFICAN.has("poliza"));
  assert.deepEqual(FUENTES_POR_CAMPO.seguro.prima, ["poliza", "declarado"]);
  assert.deepEqual(FUENTES_POR_CAMPO.seguro.suma_asegurada, ["poliza"]);
  assert.ok(Object.values(FUENTES_POR_CAMPO.seguro).every((fs) => !fs.includes("estado-de-cuenta")));
  assert.ok(CAMPOS.seguro.prima);
  assert.equal(CADUCA_DIAS["seguro.prima"], 365);
  assert.ok(ENTIDADES_VERIFICABLES.includes("seguro"));
  assert.equal(SUBCOMANDO.seguro, "set-seguro");
});

test("SABOTAJE seguro en TABLAS_MODELO: proyección, conteos, persistencia y vaciamiento lo cubren", () => {
  assert.ok(TABLAS_MODELO.includes("seguro"));
  assert.equal(LISTA_DE_TABLA.seguro, "seguros");
  const proy = proyectarEntidades({
    "seguro[poliza-sintetica].tipo": "vida",
    "seguro[poliza-sintetica].estado": "contratado",
    "seguro[poliza-sintetica].prima": "1200.00",
    "seguro[poliza-sintetica].periodicidad_pago": "anual",
  });
  assert.equal(totalEntidades(proy), 1);
  assert.equal(proy.seguros[0].prima_centavos, 120000);
  const vacios = vaciamientosDelModelo({ seguro: [{ etiqueta: "poliza-sintetica", prima_centavos: 120000 }] },
    { ...proy, seguros: [{ etiqueta: "poliza-sintetica", tipo: "vida", estado: "contratado" }] });
  assert.deepEqual(vacios, [{ tabla: "seguro", clave: "poliza-sintetica", columna: "prima_centavos" }]);

  // Re-proyectar DOS veces con titular: la tabla se vacía antes que `participante` (FK) y no
  // choca consigo misma (UNIQUE de etiqueta).
  const db = openLedger(":memory:");
  migrate(db, join(RAIZ, "db", "migrations"));
  const conTitular = proyectarEntidades({
    "participante[ana].laboral": "x",
    "seguro[poliza-sintetica].tipo": "gmm",
    "seguro[poliza-sintetica].estado": "contratado",
    "seguro[poliza-sintetica].titular": "ana",
  });
  persistirModelo(db, conTitular, "s1");
  persistirModelo(db, conTitular, "s2");
  assert.equal(leerSeguros(db).length, 1);
  assert.notEqual(leerSeguros(db)[0].participante_id, null);
});

test("set-seguro: `-` lee el importe de stdin; el ledger conserva la póliza y su marca", () => {
  conBase(({ db, store }) => {
    let r = mant(["set-seguro", "--etiqueta", "poliza-sintetica", "--tipo", "vida", "--estado", "contratado",
      "--periodicidad-pago", "anual", "--vigencia-desde", "2026-01-01", "--vigencia-hasta", "2026-12-31",
      "--db", db, "--store", store]);
    assert.equal(r.status, 0, r.stderr);
    r = mant(["set-seguro", "--etiqueta", "poliza-sintetica", "--prima", "-", "--fuente", "declarado", "--db", db, "--store", store],
      { input: "1200.00\n" });
    assert.equal(r.status, 0, r.stderr);
    const l = openLedger(db);
    assert.equal(leerSeguros(l)[0].prima_centavos, 120000);
    assert.equal(totalEntidadesDB(l), 1);
    assert.equal(leerVerificaciones(l).find((v) => v.entidad === "seguro" && v.campo === "prima")?.fuente, "declarado");

    // Un solo importe por stdin por acto: dos `-` no saben cuál línea es cuál.
    const antes = leerSeguros(l)[0].prima_centavos;
    r = mant(["set-seguro", "--etiqueta", "poliza-sintetica", "--prima", "-", "--deducible", "-", "--db", db, "--store", store],
      { input: "999.00\n" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /un-monto-por-acto/);
    r = mant(["set-seguro", "--etiqueta", "poliza-sintetica", "--prima", "-", "--db", db, "--store", store], { input: "" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /monto-stdin-ausente/);
    assert.equal(leerSeguros(openLedger(db))[0].prima_centavos, antes);
  });
});

test("set-seguro: el titular previo no bloquea editar otro campo; uno inventado se niega", () => {
  conBase(({ db, store }) => {
    let r = mant(["slot-set", "--slot", "participante[ana].laboral", "--valor", "x", "--db", db, "--store", store]);
    assert.equal(r.status, 0, r.stderr);
    r = mant(["set-seguro", "--etiqueta", "poliza-sintetica", "--tipo", "gmm", "--estado", "contratado",
      "--titular", "ana", "--db", db, "--store", store]);
    assert.equal(r.status, 0, r.stderr);
    r = mant(["set-seguro", "--etiqueta", "poliza-sintetica", "--periodicidad-pago", "anual", "--db", db, "--store", store]);
    assert.equal(r.status, 0, r.stderr);
    assert.notEqual(leerSeguros(openLedger(db))[0].participante_id, null);
    r = mant(["set-seguro", "--etiqueta", "poliza-sintetica", "--titular", "nadie", "--db", db, "--store", store]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /titular-seguro-inexistente/);
  });
});

test("compromisos gana origen seguro y la declaración queda rotulada", () => {
  const seguro = { etiqueta: "poliza-sintetica", tipo: "vida", estado: "contratado", prima_centavos: 120000,
    periodicidad_pago: "anual", vigencia_hasta: "2026-12-31" };
  const verificadoEn = new Map([["seguro|poliza-sintetica|prima", { fecha: "2026-01-01", fuente: "declarado" }]]);
  const r = normalizarCompromisos({ seguros: [seguro], verificadoEn, periodo: "2026-01", hoy: "2026-01-01" });
  assert.deepEqual(r.compromisos[0], {
    origen: "seguro", etiqueta: "poliza-sintetica", mensual_centavos: 10000, restantes: 11,
    hasta: "2026-12", fuente: "declarado", horizonte: "derivado-de-declarado",
    partes: [{ mensual_centavos: 10000, restantes: 11 }],
  });
});
