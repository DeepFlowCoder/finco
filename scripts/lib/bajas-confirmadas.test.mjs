// Tests del PR 8 de `SPEC-app-local§suscripciones` (D3 = b, canon FC-Entry 046): el plan cuenta la
// cancelación CONFIRMADA. Sobre el hogar SINTÉTICO del tablero (variante `categorias`) más una
// suscripción inventada que cobra dos meses y para (SPOTIFY sint, jul y ago), con su decisión
// «cancelar» anclada en el último cobro:
//
//   · SIN decisiones (o sin «cancelar»), el `ModeloPagos` es IDÉNTICO byte a byte y los insumos no
//     traen `gasto_por_mes_plan`;
//   · con la confirmada, el abono de cada nivel sube lo que dice el FACTOR de la cubeta de la
//     categoría (mixto: X·(pct + (1−pct)·nivel)) — ni un centavo más — y el tope baja sólo por su
//     parte libre;
//   · lo OBSERVADO no se toca: `gasto_por_mes` queda crudo («Tu gasto», el teléfono);
//   · la base del escenario usa la MISMA ventana ajustada (`identidadConElPlan` sigue cierta);
//   · el desglose por categoría del tablero cuadra con el tope del plan (no cae en
//     `desglose-no-cuadra`);
//   · un store ilegible vale «sin bajas»: el plan se queda como está, jamás inventa una baja.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal; ningún test lee `data/`.
//
// Correr: node --test scripts/lib/bajas-confirmadas.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, insertTransacciones } from "./ledger.mjs";
import { leerModeloPagos } from "./pagos-disco.mjs";
import { leerEscenario } from "./escenario-disco.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { identidadConElPlan, calcularEscenario, variablesVigentes } from "./escenario.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const X = 20_000; // lo que cobra al mes la suscripción cancelada (centavos)

/** El hogar del tablero + SPOTIFY en jul y ago (dos ciclos: «probable») y su ancla de agosto. */
const conHogar = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "bajas-confirmadas-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: RAIZ, variante: "categorias" });
    const h = openLedger(db);
    let ancla;
    try {
      for (const periodo of ["2026-07", "2026-08"]) {
        const e = h.prepare("SELECT id FROM estado_cuenta WHERE institucion = 'bbva' AND periodo = ?").get(periodo).id;
        insertTransacciones(h, e, [{ fecha: `${periodo}-14`, descripcion: "SPOTIFY sint", monto_centavos: -X, moneda: "MXN" }], `${periodo.replace("-", "")}`.padEnd(64, "7"));
      }
      ancla = h.prepare("SELECT linea_hash FROM transaccion WHERE fecha = '2026-08-14' AND descripcion LIKE 'SPOTIFY%'").get().linea_hash;
    } finally { h.close(); }
    await fn(dir, ancla);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

const categorizacion = (dir) => ({ taxonomyPath: join(RAIZ, "taxonomy.json"), localPath: join(dir, "local.json"), storePath: join(dir, "recl.json") });
const leer = (dir) => {
  const r = leerModeloPagos({ dbPath: join(dir, "l.sqlite"), raiz: dir, hoy: HOY, categorizacion: categorizacion(dir), extra: (db, insumos) => ({ insumos }) });
  assert.ok(r.ok, JSON.stringify(r));
  return r;
};
const escribirStore = (dir, decisiones) => {
  mkdirSync(join(dir, "data"), { recursive: true });
  writeFileSync(join(dir, "data", "recurrentes.json"), `${JSON.stringify({ version: 1, decisiones }, null, 2)}\n`, { mode: 0o600 });
};
/** Los abonos a deuda y los topes de los tres niveles, del `ModeloPagos`. */
const cifras = (modelo) => modelo.plan.escenarios.map((e) => ({ nivel: e.nombre, a_deuda: e.a_deuda.centavos, tope: e.tope.centavos }));

test("sin «cancelar» en el store, el modelo es IDÉNTICO byte a byte y no viaja gasto_por_mes_plan", async () => {
  await conHogar(async (dir, ancla) => {
    const sinStore = leer(dir);
    assert.equal("gasto_por_mes_plan" in sinStore.insumos.presupuesto, false);
    escribirStore(dir, [{ ancla, decision: "conservar", fecha: "2026-08-20" }]);
    const conConservar = leer(dir);
    assert.equal(JSON.stringify(conConservar.modelo), JSON.stringify(sinStore.modelo), "una decisión que no es «cancelar» no mueve ni un byte");
    assert.equal("gasto_por_mes_plan" in conConservar.insumos.presupuesto, false);
  });
});

test("con la cancelación CONFIRMADA el abono sube lo que dice el factor de su cubeta, ni un centavo más", async () => {
  await conHogar(async (dir, ancla) => {
    const antes = cifras(leer(dir).modelo);
    escribirStore(dir, [{ ancla, decision: "cancelar", fecha: "2026-08-20" }]);
    const despues = leer(dir);
    // Suscripciones es cubeta MIXTA con pct 50 por defecto: el abono sube X·(0.5 + 0.5·nivel) y el
    // tope baja X·(1−0.5)·nivel. Niveles: conservador 100, moderado 60, agresivo 30.
    const sube = [X, X * 0.8, X * 0.65];
    const bajaTope = [X * 0.5, X * 0.3, X * 0.15];
    despues.modelo.plan.escenarios.forEach((e, i) => {
      assert.equal(e.a_deuda.centavos - antes[i].a_deuda, sube[i], `a_deuda de ${e.nombre}`);
      assert.equal(antes[i].tope - e.tope.centavos, bajaTope[i], `tope de ${e.nombre}`);
    });
    // La ventana del PLAN va ajustada; la OBSERVADA queda cruda (jul: 49 900 → 29 900; sep: 29 900 → 9 900).
    const pres = despues.insumos.presupuesto;
    assert.equal(pres.gasto_por_mes["2026-07"].porCategoria["gasto.suscripciones"], 49_900, "lo observado NO se ajusta");
    assert.equal(pres.gasto_por_mes["2026-09"].porCategoria["gasto.suscripciones"], 29_900);
    assert.equal(pres.gasto_por_mes_plan["2026-07"].porCategoria["gasto.suscripciones"], 29_900);
    assert.equal(pres.gasto_por_mes_plan["2026-08"].porCategoria["gasto.suscripciones"], 29_900);
    assert.equal(pres.gasto_por_mes_plan["2026-09"].porCategoria["gasto.suscripciones"], 9_900);
  });
});

test("la base del escenario usa la MISMA ventana ajustada: la identidad con el plan sigue cierta", async () => {
  await conHogar(async (dir, ancla) => {
    escribirStore(dir, [{ ancla, decision: "cancelar", fecha: "2026-08-20" }]);
    const r = leerEscenario({ dbPath: join(dir, "l.sqlite"), raiz: dir, hoy: HOY, categorizacion: categorizacion(dir) });
    assert.ok(r.ok, JSON.stringify(r));
    const identidad = identidadConElPlan(r.base, calcularEscenario(r.base, variablesVigentes(r.base)));
    assert.ok(identidad.ok, `el escenario con los valores vigentes ya no reproduce el plan: ${JSON.stringify(identidad)}`);
    assert.equal(r.base.porMes["2026-09"].porCategoria["gasto.suscripciones"], 9_900, "la base ya trae la baja restada");
  });
});

test("el desglose por categoría del tablero cuadra con el tope del plan (su juez ya cuenta la baja)", async () => {
  await conHogar(async (dir, ancla) => {
    escribirStore(dir, [{ ancla, decision: "cancelar", fecha: "2026-08-20" }]);
    const r = leerTableroHogar({ dbPath: join(dir, "l.sqlite"), raiz: dir, hoy: HOY, categorizacion: categorizacion(dir), asesor: false });
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok(r.tablero, `el tablero no se armó: ${r.tablero_motivo}`);
    assert.equal(r.tablero.categorias.motivo, null, `el desglose cayó: ${r.tablero.categorias.glosa}`);
  });
});

test("un store ilegible o inválido vale «sin bajas»: el plan se queda como está", async () => {
  await conHogar(async (dir, ancla) => {
    const base = JSON.stringify(leer(dir).modelo);
    mkdirSync(join(dir, "data"), { recursive: true });
    writeFileSync(join(dir, "data", "recurrentes.json"), "{esto no es json", { mode: 0o600 });
    assert.equal(JSON.stringify(leer(dir).modelo), base, "JSON roto: sin bajas, sin romper el plan");
    writeFileSync(join(dir, "data", "recurrentes.json"), JSON.stringify({ version: 1, decisiones: [{ ancla, decision: "cancelar", fecha: "2026-08-20", extra: 1 }] }), { mode: 0o600 });
    assert.equal(JSON.stringify(leer(dir).modelo), base, "store inválido (campo desconocido): sin bajas");
  });
});
