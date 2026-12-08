// Tests del store puro de decisiones sobre recurrentes y de su estado derivado
// (SPEC-app-local§suscripciones, PR 3): confirmar exige días observados; el ciclo de gracia;
// la huérfana; «subió desde que conservaste»; el store no admite campos desconocidos.
// Datos inventados: ningún test lee `data/`.
//
// Correr: node --test scripts/lib/decisiones-recurrentes.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  storeVacio, validarDecision, validarStore, indexar, poner, quitar, decisionDe, huerfanas,
  estadoDeDecision, cambioDePrecio, finDelCiclo, bajasDeConfirmadas, DECISIONES, ESTADOS_DE_DECISION,
  CICLOS_DE_GRACIA, VERSION,
} from "./decisiones-recurrentes.mjs";

const H = (c) => c.repeat(64);
const [HA, HB, HC, HD, HX] = ["a", "b", "c", "d", "e"].map(H);
const cobro = (linea_hash, fecha, importe_centavos = 19900) => ({ linea_hash, fecha, importe_centavos });
// Un servicio mensual inventado: cobra el 10 de ago, sep y oct.
const mensual = (extra = []) => ({ ciclo: "mensual", cobros: [cobro(HA, "2026-08-10"), cobro(HB, "2026-09-10"), cobro(HC, "2026-10-10"), ...extra] });
const cancelar = (ancla = HC) => ({ ancla, decision: "cancelar", fecha: "2026-10-20" });
const obs = (desde, hasta) => [{ desde, hasta }];

test("los catálogos son cerrados y conocidos", () => {
  assert.deepEqual([...DECISIONES], ["conservar", "cancelar", "revisar"]);
  assert.deepEqual([...ESTADOS_DE_DECISION], [
    "sin-decidir", "conservar", "conservar-subio", "cancelar-esperando", "cancelar-confirmada",
    "cancelar-sigue-cobrando", "revisar", "huerfana",
  ]);
  assert.equal(CICLOS_DE_GRACIA, 1);
  assert.ok(Object.isFrozen(DECISIONES) && Object.isFrozen(ESTADOS_DE_DECISION));
});

test("validarDecision: forma exacta {ancla, decision, fecha}", () => {
  assert.deepEqual(validarDecision(cancelar()), { ok: true, errores: [] });
  assert.deepEqual(validarDecision(null).errores, ["decision-vacia"]);
  assert.ok(validarDecision({ ...cancelar(), ancla: "corto" }).errores.includes("ancla-invalida"));
  assert.ok(validarDecision({ ...cancelar(), decision: "pausar" }).errores.includes("decision-invalida:pausar"));
  assert.ok(validarDecision({ ...cancelar(), fecha: "2026-02-30" }).errores.includes("fecha-invalida"));
  // «Sin decidir» NO es un valor: es la ausencia del registro.
  assert.ok(validarDecision({ ...cancelar(), decision: "sin-decidir" }).errores.includes("decision-invalida:sin-decidir"));
  const { fecha, ...sinFecha } = cancelar();
  assert.ok(validarDecision(sinFecha).errores.includes("fecha-invalida"));
});

test("el store no admite campos desconocidos: ni en el registro ni arriba", () => {
  // Un nombre o un monto colados en el registro se rechazan: el store guarda hashes, palabras y fechas.
  assert.ok(validarDecision({ ...cancelar(), comercio: "Servicio X" }).errores.includes("campo-desconocido:comercio"));
  assert.ok(validarDecision({ ...cancelar(), importe_centavos: 19900 }).errores.includes("campo-desconocido:importe_centavos"));
  assert.ok(validarDecision({ ...cancelar(), decison: "cancelar" }).errores.includes("campo-desconocido:decison"));
  const arriba = validarStore({ version: VERSION, decisiones: [], notas: "x" });
  assert.equal(arriba.ok, false);
  assert.ok(arriba.errores.includes("campo-desconocido:notas"));
  const adentro = validarStore({ version: VERSION, decisiones: [{ ...cancelar(), monto: 1 }] });
  assert.ok(adentro.errores.includes("decisiones[0]:campo-desconocido:monto"));
  assert.ok(validarStore({ version: 2, decisiones: [] }).errores.includes("version-desconocida:2"));
  assert.ok(validarStore({ version: VERSION }).errores.includes("decisiones-no-es-lista"));
  assert.ok(validarStore({ version: VERSION, decisiones: [cancelar(), cancelar()] }).errores.includes("decisiones[1]:ancla-repetida"));
  assert.equal(validarStore(storeVacio()).ok, true);
  // Toda operación sobre un store inválido NIEGA, no lo «arregla».
  assert.throws(() => poner({ version: VERSION, decisiones: [], notas: "x" }, cancelar()), /campo-desconocido:notas/);
  assert.throws(() => indexar({ decisiones: [] }), /version-desconocida/);
});

test("poner reemplaza por ancla, niega lo inválido y es determinista; quitar vuelve a «sin decidir»", () => {
  let s = poner(storeVacio(), cancelar(HC));
  s = poner(s, { ancla: HA, decision: "revisar", fecha: "2026-10-01" });
  s = poner(s, { ancla: HC, decision: "conservar", fecha: "2026-10-21" });
  assert.equal(s.decisiones.length, 2);
  assert.equal(indexar(s).get(HC).decision, "conservar");
  // Mismo contenido en otro orden ⇒ los mismos bytes.
  const t = poner(poner(storeVacio(), { ancla: HC, decision: "conservar", fecha: "2026-10-21" }), { ancla: HA, decision: "revisar", fecha: "2026-10-01" });
  assert.equal(JSON.stringify(s), JSON.stringify(t));
  assert.throws(() => poner(s, { ...cancelar(), extra: 1 }), /campo-desconocido:extra/);
  assert.equal(s.decisiones.length, 2, "poner no muta el store de entrada");
  s = quitar(s, HC);
  assert.equal(indexar(s).get(HC), undefined);
  assert.equal(quitar(s, HX).decisiones.length, 1);
  assert.equal(validarStore(s).ok, true);
});

test("decisionDe: rige la decisión anclada en el cobro más reciente del grupo", () => {
  let s = poner(storeVacio(), { ancla: HA, decision: "conservar", fecha: "2026-08-15" });
  assert.equal(decisionDe(s, mensual()).ancla, HA);
  s = poner(s, cancelar(HC));
  assert.equal(decisionDe(s, mensual()).decision, "cancelar");
  assert.equal(decisionDe(storeVacio(), mensual()), null);
});

test("sin registro ⇒ sin-decidir; revisar ⇒ revisar", () => {
  assert.equal(estadoDeDecision(null, mensual(), { hoy: "2026-11-17" }).estado, "sin-decidir");
  assert.equal(estadoDeDecision({ ancla: HC, decision: "revisar", fecha: "2026-10-20" }, mensual(), { hoy: "2026-11-17" }).estado, "revisar");
});

test("huérfana: el ancla ya no está en el libro — jamás se aplica a ciegas", () => {
  // Una re-ingesta cambió los hashes: el grupo existe pero ningún cobro es el ancla.
  assert.equal(estadoDeDecision(cancelar(HX), mensual(), { hoy: "2026-11-17" }).estado, "huerfana");
  // …o el grupo entero dejó de detectarse.
  assert.equal(estadoDeDecision(cancelar(HX), null, { hoy: "2026-11-17" }).estado, "huerfana");
  // La huérfana gana sobre la decisión: un «conservar» huérfano tampoco se dice «conservar».
  assert.equal(estadoDeDecision({ ancla: HX, decision: "conservar", fecha: "2026-10-20" }, mensual(), {}).estado, "huerfana");
  const s = poner(poner(storeVacio(), cancelar(HC)), cancelar(HX));
  assert.deepEqual(huerfanas(s, [mensual()]).map((d) => d.ancla), [HX]);
});

test("confirmar exige días OBSERVADOS: un mes sin estado cargado no es un mes sin cobro", () => {
  const r = mensual();
  // El ciclo siguiente al 10 oct cierra el 10 nov + 4 = 14 nov.
  assert.equal(finDelCiclo("2026-10-10", "mensual"), "2026-11-14");
  // Sin ningún día observado tras el ancla: esperando, aunque hoy ya pasó el ciclo.
  const sinEstado = estadoDeDecision(cancelar(), r, { intervalos: obs("2026-09-11", "2026-10-10"), hoy: "2026-11-17" });
  assert.deepEqual(sinEstado, { estado: "cancelar-esperando", cobros_despues: 0, confirma_hasta: "2026-11-14" });
  // Observado hasta el 13 nov: falta UN día del ciclo con su tolerancia ⇒ esperando.
  assert.equal(estadoDeDecision(cancelar(), r, { intervalos: obs("2026-10-11", "2026-11-13"), hoy: "2026-11-17" }).estado, "cancelar-esperando");
  // Un hueco en medio del ciclo también impide confirmar.
  const conHueco = [{ desde: "2026-10-11", hasta: "2026-10-31" }, { desde: "2026-11-02", hasta: "2026-11-20" }];
  assert.equal(estadoDeDecision(cancelar(), r, { intervalos: conHueco, hoy: "2026-11-17" }).estado, "cancelar-esperando");
  // Todo el ciclo observado y sin cobro ⇒ confirmada.
  assert.deepEqual(estadoDeDecision(cancelar(), r, { intervalos: obs("2026-10-11", "2026-11-20"), hoy: "2026-11-17" }),
    { estado: "cancelar-confirmada", cobros_despues: 0, confirma_hasta: "2026-11-14" });
  // Un intervalo que dice cubrir días que todavía no llegan NO los observa.
  assert.equal(estadoDeDecision(cancelar(), r, { intervalos: obs("2026-10-11", "2026-12-31"), hoy: "2026-11-12" }).estado, "cancelar-esperando");
  // Juzgar una cancelación sin `hoy` NIEGA (no se adivina el día).
  assert.throws(() => estadoDeDecision(cancelar(), r, { intervalos: obs("2026-10-11", "2026-11-20") }), /hoy/);
});

test("ciclo de gracia: un cobro tras cancelar es el ya facturado; el segundo es «sigue cobrando»", () => {
  const unaVez = mensual([cobro(HD, "2026-11-10")]);
  // Un cobro de gracia: se espera el ciclo SIGUIENTE a él, no al ancla.
  const g = estadoDeDecision(cancelar(), unaVez, { intervalos: obs("2026-10-11", "2026-11-20"), hoy: "2026-11-20" });
  assert.deepEqual(g, { estado: "cancelar-esperando", cobros_despues: 1, confirma_hasta: "2026-12-14" });
  assert.equal(estadoDeDecision(cancelar(), unaVez, { intervalos: obs("2026-10-11", "2026-12-15"), hoy: "2026-12-16" }).estado, "cancelar-confirmada");
  const dosVeces = mensual([cobro(HD, "2026-11-10"), cobro(HX, "2026-12-10")]);
  assert.deepEqual(estadoDeDecision(cancelar(), dosVeces, { intervalos: obs("2026-10-11", "2026-12-31"), hoy: "2026-12-31" }),
    { estado: "cancelar-sigue-cobrando", cobros_despues: 2, confirma_hasta: null });
  // Los cobros ANTERIORES al ancla no cuentan: decidir sobre el de septiembre deja dos «después».
  assert.equal(estadoDeDecision(cancelar(HB), mensual([cobro(HD, "2026-11-10")]), { hoy: "2026-11-20" }).estado, "cancelar-sigue-cobrando");
});

test("anual: el ciclo dura un año y la confirmación tarda un año", () => {
  const r = { ciclo: "anual", cobros: [cobro(HA, "2025-03-05", 99900), cobro(HB, "2026-03-04", 99900)] };
  assert.equal(finDelCiclo("2026-03-04", "anual"), "2027-03-19");
  const reg = { ancla: HB, decision: "cancelar", fecha: "2026-04-01" };
  assert.equal(estadoDeDecision(reg, r, { intervalos: obs("2026-03-05", "2026-11-17"), hoy: "2026-11-17" }).estado, "cancelar-esperando");
  assert.equal(estadoDeDecision(reg, r, { intervalos: obs("2026-03-05", "2027-03-31"), hoy: "2027-04-01" }).estado, "cancelar-confirmada");
});

test("finDelCiclo: el día que no existe en el mes siguiente cae a fin de mes; ciclo desconocido niega", () => {
  assert.equal(finDelCiclo("2026-01-31", "mensual"), "2026-03-04"); // 28 feb + 4
  assert.equal(finDelCiclo("2026-12-15", "mensual"), "2027-01-19");
  assert.throws(() => finDelCiclo("2026-01-31", "semanal"), /ciclo desconocido/);
});

test("«subió desde que conservaste»: sólo un cambio mayor que lo acotado, y sólo DESPUÉS del ancla", () => {
  const conservar = { ancla: HB, decision: "conservar", fecha: "2026-09-15" };
  // Sin cobros después ⇒ conservar, en silencio.
  assert.equal(estadoDeDecision({ ...conservar, ancla: HC }, mensual(), {}).estado, "conservar");
  // Un cobro en dólares que varía 3 % NO subió.
  const dolar = { ciclo: "mensual", cobros: [cobro(HB, "2026-09-10", 20000), cobro(HC, "2026-10-10", 20600)] };
  assert.equal(estadoDeDecision(conservar, dolar, {}).estado, "conservar");
  // Justo en la vara (5 %) sigue siendo acotado; arriba de ella, subió.
  assert.equal(cambioDePrecio(20000, 21000), false);
  assert.equal(cambioDePrecio(20000, 21001), true);
  assert.equal(cambioDePrecio(20000, 18999), true, "bajar también es cambiar de precio");
  const subio = { ciclo: "mensual", cobros: [cobro(HB, "2026-09-10", 20000), cobro(HC, "2026-10-10", 24900)] };
  assert.deepEqual(estadoDeDecision(conservar, subio, {}), { estado: "conservar-subio", cobros_despues: 1, confirma_hasta: null });
  // Un precio distinto ANTES del ancla no es «desde que conservaste».
  const antes = { ciclo: "mensual", cobros: [cobro(HA, "2026-08-10", 15000), cobro(HB, "2026-09-10", 20000)] };
  assert.equal(estadoDeDecision(conservar, antes, {}).estado, "conservar");
});

test("leak-safe: ni el store ni el estado derivado llevan montos ni nombres", () => {
  const r = { ciclo: "mensual", cobros: [cobro(HC, "2026-10-10", 31337)] };
  const s = poner(storeVacio(), cancelar(HC));
  const e = estadoDeDecision(decisionDe(s, r), r, { intervalos: obs("2026-10-11", "2026-11-20"), hoy: "2026-11-17" });
  const texto = JSON.stringify([s, e]);
  assert.ok(!texto.includes("31337"));
  assert.deepEqual(Object.keys(e).sort(), ["cobros_despues", "confirma_hasta", "estado"]);
  assert.ok(ESTADOS_DE_DECISION.includes(e.estado));
});

// ── bajasDeConfirmadas (D3 = b, PR 8): sólo lo CONFIRMADO alimenta al plan ─────────────────

const REC = (over = {}) => ({
  id: "comercio|bbva|gym sint", institucion: "bbva", confianza: "probable",
  categoria: "gasto.suscripciones", cadencia: "mensual",
  cobros: [cobro(HA, "2026-07-15", 20000), cobro(HB, "2026-08-15", 20000)],
  costo: { al_mes_centavos: 20000, al_anio_centavos: 240000, aproximado: false },
  ...over,
});
// La carpeta observada de jul a sep: el ciclo que sigue al cobro de agosto queda entero a la vista.
const OBS_BBVA = [{ institucion: "bbva", desde: "2026-07-16", hasta: "2026-09-28" }];
const HOY_PLAN = "2026-10-06";
const decidir = (ancla, decision = "cancelar", fecha = "2026-08-20") => poner(storeVacio(), { ancla, decision, fecha });

test("bajasDeConfirmadas: sólo `cancelar-confirmada` suma, por su categoría y a su costo al mes", () => {
  const r = REC();
  assert.deepEqual(
    bajasDeConfirmadas({ recurrentes: [r], store: decidir(HB), intervalos: OBS_BBVA, hoy: HOY_PLAN }),
    { "gasto.suscripciones": 20000 },
  );
  // Confirmada con la carpeta observada hasta el fin del ciclo y ningún cobro después.
  assert.equal(
    bajasDeConfirmadas({ recurrentes: [REC()], store: decidir(HB), intervalos: OBS_BBVA, hoy: HOY_PLAN })["gasto.suscripciones"],
    20000,
  );
});

test("bajasDeConfirmadas: esperando, sigue cobrando, conservar, revisar y sin decidir NO suman", () => {
  const conSep = REC({ cobros: [...REC().cobros, cobro(HC, "2026-09-15", 20000)] });
  // Cancelada con el ancla en el ÚLTIMO cobro: el ciclo siguiente aún no se observa entero.
  assert.deepEqual(bajasDeConfirmadas({ recurrentes: [conSep], store: decidir(HC, "cancelar", "2026-09-20"), intervalos: OBS_BBVA, hoy: HOY_PLAN }), {});
  // Cancelada en julio pero cobró dos veces después: sigue cobrando.
  assert.deepEqual(bajasDeConfirmadas({ recurrentes: [conSep], store: decidir(HA, "cancelar", "2026-07-20"), intervalos: OBS_BBVA, hoy: HOY_PLAN }), {});
  for (const decision of ["conservar", "revisar"]) {
    assert.deepEqual(bajasDeConfirmadas({ recurrentes: [REC()], store: decidir(HB, decision), intervalos: OBS_BBVA, hoy: HOY_PLAN }), {});
  }
  assert.deepEqual(bajasDeConfirmadas({ recurrentes: [REC()], store: storeVacio(), intervalos: OBS_BBVA, hoy: HOY_PLAN }), {});
});

test("bajasDeConfirmadas: lo «Posible» queda fuera (D5) y sin ciclo observado no hay baja", () => {
  assert.deepEqual(
    bajasDeConfirmadas({ recurrentes: [REC({ confianza: "posible" })], store: decidir(HB), intervalos: OBS_BBVA, hoy: HOY_PLAN }),
    {},
  );
  // Sin la carpeta observada hasta el fin del ciclo, la cancelación queda «esperando»: sin baja.
  assert.deepEqual(
    bajasDeConfirmadas({ recurrentes: [REC()], store: decidir(HB), intervalos: [{ institucion: "bbva", desde: "2026-08-16", hasta: "2026-09-10" }], hoy: HOY_PLAN }),
    {},
  );
  // Los intervalos de OTRA carpeta no confirman nada.
  assert.deepEqual(
    bajasDeConfirmadas({ recurrentes: [REC()], store: decidir(HB), intervalos: [{ institucion: "otro", desde: "2026-07-16", hasta: "2026-09-28" }], hoy: HOY_PLAN }),
    {},
  );
});

test("bajasDeConfirmadas: sin categoría cae en la llave de la taxonomía; varias suman y las llaves van ordenadas", () => {
  const tax = { sin_categoria: "sin-categoria" };
  const sinCat = REC({ id: "comercio|bbva|misterio", categoria: null });
  const otra = REC({ id: "comercio|bbva|nube", categoria: "gasto.hogar", cobros: [cobro(HC, "2026-07-20", 5000), cobro(HD, "2026-08-20", 5000)], costo: { al_mes_centavos: 5000, al_anio_centavos: 60000, aproximado: false } });
  const store = poner(poner(storeVacio(), { ancla: HB, decision: "cancelar", fecha: "2026-08-20" }), { ancla: HD, decision: "cancelar", fecha: "2026-08-25" });
  const bajas = bajasDeConfirmadas({ recurrentes: [REC(), sinCat, otra], store, intervalos: OBS_BBVA, hoy: HOY_PLAN, tax });
  assert.deepEqual(bajas, { "gasto.hogar": 5000, "gasto.suscripciones": 20000, "sin-categoria": 20000 });
  assert.deepEqual(Object.keys(bajas), ["gasto.hogar", "gasto.suscripciones", "sin-categoria"], "llaves ordenadas: mismo insumo, mismos bytes");
});

test("bajasDeConfirmadas: dos confirmadas en la MISMA categoría suman; un costo no entero no suma", () => {
  const a = REC();
  const b = REC({ id: "comercio|bbva|otro gym", cobros: [cobro(HC, "2026-07-18", 10000), cobro(HD, "2026-08-18", 10000)], costo: { al_mes_centavos: 10000, al_anio_centavos: 120000, aproximado: false } });
  const store = poner(poner(storeVacio(), { ancla: HB, decision: "cancelar", fecha: "2026-08-20" }), { ancla: HD, decision: "cancelar", fecha: "2026-08-25" });
  assert.deepEqual(bajasDeConfirmadas({ recurrentes: [a, b], store, intervalos: OBS_BBVA, hoy: HOY_PLAN }), { "gasto.suscripciones": 30000 });
  const sinCosto = REC({ costo: null });
  assert.deepEqual(bajasDeConfirmadas({ recurrentes: [sinCosto], store: decidir(HB), intervalos: OBS_BBVA, hoy: HOY_PLAN }), {});
});
