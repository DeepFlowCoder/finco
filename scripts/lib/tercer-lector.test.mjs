// Tests del TERCER LECTOR — la cadena de saldo corrido como PROPONENTE (§DL). Fixtures
// SINTÉTICAS.
//   node --test scripts/lib/tercer-lector.test.mjs
//
// Toda cifra de este archivo es INVENTADA acá, redonda y en centavos. Ningún dato viene de un
// estado real, ni recortado.
//
// LAS DOS DIRECCIONES SE MIDEN, y la segunda es la que hace que esto sea un árbitro y no otro
// espejo: acierta donde los dos lectores del ráster coinciden en el error, y SE CALLA donde no
// tiene fundamento.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { acusarPorCadena } from "./filas-sospechosas.mjs";
import { propuestasDeLaCadena, lineasDeTercerLector, PROPONENTE } from "./tercer-lector.mjs";
import { arbitrarPorElCuadre, compararLecturas } from "./doble-lectura.mjs";
import { subChequeoComposicion } from "./movimientos-composicion.mjs";
import { parsePaginas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const DEB = PERFILES["santander-débito"];

/** Levanta un fixture entero por el camino real: extractor → totales → cadena. */
function delDocumento(fixture) {
  const pgs = parsePaginas(leer(fixture));
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: DEB });
  const totales = extraerTotales(pgs, DEB);
  const acusacion = acusarPorCadena(r.filas, { convencion: DEB.convencionSaldo, omitidas: r.omitidas, totales });
  return { filas: r.filas, totales, acusacion };
}

/** Una cuenta que cierra: 10000 → +5000 → −1200 → −2300 → +500. */
const SANA = [
  { ref: "p2:2", monto_centavos: 500000, saldo_centavos: 1500000 },
  { ref: "p2:3", monto_centavos: -120000, saldo_centavos: 1380000 },
  { ref: "p2:4", monto_centavos: -230000, saldo_centavos: 1150000 },
  { ref: "p2:5", monto_centavos: 50000, saldo_centavos: 1200000 },
];
const EXTREMOS = { totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1200000 } };
const acusarMalLeida = () => acusarPorCadena(
  SANA.map((f) => (f.ref === "p2:4" ? { ...f, monto_centavos: -280000 } : f)),
  { convencion: "activo", ...EXTREMOS },
);

// ─── DIRECCIÓN 1: ACIERTA DONDE LOS DOS LECTORES DEL RÁSTER COINCIDEN EN EL ERROR ───────────

test("§TL-1 — EL CASO REAL: los dos lectores COINCIDEN y los dos están mal; la cadena lo resuelve", () => {
  // El lector 1 y el lector 2 son dos segmentaciones del MISMO ráster. Cuando la imagen está
  // mala en un punto los dos leen igual de mal, no discrepan, y `compararLecturas` no produce
  // ninguna propuesta: un espejo, no una segunda opinión. La cadena de saldo es la única señal
  // del documento que NO depende de leer bien ese renglón.
  const { filas, totales, acusacion } = delDocumento("estado-santander-debito-mal-leido.xhtml");
  const refs = acusacion.acusadas.map((a) => a.ref);
  assert.equal(refs.length, 1, "la cadena acusa exactamente una fila");

  // EL ESPEJO, medido: se le da al segundo lector EXACTAMENTE lo que leyó el primero.
  const lecturas2 = new Map(filas.map((f) => [f.ref, { centavos: f.monto_centavos, motivo: null }]));
  const comp = compararLecturas(filas, lecturas2, refs);
  assert.deepEqual(comp.discrepancias, [], "dos espejos NO discrepan");
  assert.deepEqual(comp.acuerdos, refs, "…coinciden, y ese acuerdo se lee como confirmación");

  // EL TERCER LECTOR, sobre ese mismo mes.
  const tl = propuestasDeLaCadena(acusacion, { yaPropuestas: [] });
  assert.equal(tl.propuestas.length, 1);
  assert.equal(tl.propuestas[0].ref, refs[0]);
  assert.equal(tl.propuestas[0].por, PROPONENTE);

  // Y el juez es el de siempre: cuadre EXACTO, tolerancia cero, los DOS lados.
  const arb = arbitrarPorElCuadre({ filas, acusadas: refs, totales, propuestas: tl.propuestas });
  assert.equal(arb.resuelto, true, "el mes que se quedaba afuera para siempre CUADRA");
  assert.equal(verificarContraTotales(arb.filas, totales, 0).direccion, "cuadra");
  assert.deepEqual({ c: arb.composicion.cargos, p: arb.composicion.pagos }, { c: "cuadra", p: "cuadra" });
});

test("§TL-2 — el importe propuesto es EL DEL DOCUMENTO: el mismo que el capitán tendría que teclear", () => {
  // El control positivo del acierto: la propuesta de la cadena coincide, fila por fila, con lo
  // que dice el documento SANO. Sin esto, "cuadra" sólo diría que los números se compensaron.
  const malo = delDocumento("estado-santander-debito-mal-leido.xhtml");
  const bueno = delDocumento("estado-santander-debito-sintetico.xhtml");
  const porRef = new Map(bueno.filas.map((f) => [f.ref, f.monto_centavos]));
  const tl = propuestasDeLaCadena(malo.acusacion, {});
  assert.equal(tl.propuestas.length, 1);
  for (const p of tl.propuestas) assert.equal(p.centavos, porRef.get(p.ref), `la cadena acierta el importe de ${p.ref}`);
});

// ─── DIRECCIÓN 2: NO PROPONE CUANDO NO TIENE FUNDAMENTO ─────────────────────────────────────

test("§TL-3 — el saldo de la fila acusada sin corroborar: se APARTA, con motivo", () => {
  // Es el caso del fixture de los dos lados cortos: la fila acusada es la ÚLTIMA con saldo, y su
  // vecina de abajo es MUDA. La cadena no tiene con qué sostener ese saldo y no habla.
  const { acusacion } = delDocumento("estado-santander-debito-dos-lados-cortos.xhtml");
  const tl = propuestasDeLaCadena(acusacion, {});
  assert.deepEqual(tl.propuestas, [], "un tercer lector que siempre opina es otro espejo");
  assert.deepEqual(tl.sinFundamento, [{ ref: "p2:4", fundamento: "saldo-de-la-fila-sin-corroborar" }]);
});

test("§TL-4 — un SALDO acusado no produce propuesta: el importe saldría de la cifra sospechosa", () => {
  const filas = SANA.map((f) => (f.ref === "p2:3" ? { ...f, saldo_centavos: 1390000 } : f));
  const tl = propuestasDeLaCadena(acusarPorCadena(filas, { convencion: "activo", ...EXTREMOS }), {});
  assert.deepEqual(tl.propuestas, []);
  assert.deepEqual(tl.sinFundamento, [{ ref: "p2:3", fundamento: "el-saldo-es-lo-acusado" }]);
});

test("§TL-5 — una TARJETA no tiene cadena, y se dice por su nombre en vez de rodearlo", () => {
  const tl = propuestasDeLaCadena(acusarPorCadena(SANA, { convencion: "deuda" }), {});
  assert.equal(tl.puede, false);
  assert.equal(tl.motivo, "convencion-sin-cadena-de-saldo");
  assert.deepEqual(tl.propuestas, []);
  assert.deepEqual(propuestasDeLaCadena(null, {}), { puede: false, motivo: "sin-acusacion", propuestas: [], cedidas: [], sinFundamento: [] });
});

test("§TL-6 — un mes SANO no produce ninguna propuesta: sin acusación no hay nada que proponer", () => {
  const { acusacion } = delDocumento("estado-santander-debito-sintetico.xhtml");
  const tl = propuestasDeLaCadena(acusacion, {});
  assert.equal(tl.puede, true);
  assert.deepEqual(tl.propuestas, []);
  assert.deepEqual(tl.sinFundamento, []);
});

// ─── EL LISTÓN NO BAJA POR EL PROPONENTE NUEVO ──────────────────────────────────────────────

test("§TL-7 — una propuesta de la cadena que cuadra el NETO y deja la composición coja se RECHAZA", () => {
  // El guard del recibo 0126, visto desde este carril: dos errores iguales y opuestos en el
  // tramo mudo se cancelan en el neto. Acá la cadena SÍ propone —la fila acusada está
  // bracketeada por dos pasos que cierran— el neto sale EXACTO, y el mes NO entra igual.
  const { filas, totales, acusacion } = delDocumento("estado-santander-debito-cadena-propone-lados-cortos.xhtml");
  const tl = propuestasDeLaCadena(acusacion, {});
  assert.equal(tl.propuestas.length, 1, "acá la cadena sí tiene fundamento");

  const arb = arbitrarPorElCuadre({ filas, acusadas: acusacion.acusadas.map((a) => a.ref), totales, propuestas: tl.propuestas });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "composicion-no-cuadra-por-lados");
  // Y la medición que lo prueba: el NETO sí cerraba. La negativa no viene del neto.
  const corregidas = filas.map((f) => (f.ref === tl.propuestas[0].ref ? { ...f, monto_centavos: tl.propuestas[0].centavos } : f));
  assert.equal(verificarContraTotales(corregidas, totales, 0).delta_centavos, 0, "el neto cuadraba EXACTO");
  const sub = subChequeoComposicion(corregidas, totales);
  assert.equal(sub.cargosDetalle_vs_nuevosCargos, "falta");
  assert.equal(sub.pagosDetalle_vs_pagosResumen, "falta");
});

test("§TL-8 — el árbitro sigue rechazando una propuesta sobre una fila que NADIE acusó", () => {
  // La cadena no puede abrir esa puerta: sus propuestas salen de `acusacion.implicaciones`, que
  // se derivan de las acusadas. El árbitro lo vuelve a comprobar igual.
  const { filas, totales } = delDocumento("estado-santander-debito-mal-leido.xhtml");
  const arb = arbitrarPorElCuadre({
    filas, acusadas: [], totales,
    propuestas: [{ ref: "p2:2", centavos: 1, por: PROPONENTE }],
  });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "propuesta-fuera-de-las-acusadas");
});

// ─── CONVIVENCIA: LA CADENA NO DESEMPATA ────────────────────────────────────────────────────

test("§TL-9 — donde otro ya propuso, la cadena SE APARTA y dice si lo respalda", () => {
  const a = acusarMalLeida();
  const respaldo = propuestasDeLaCadena(a, { yaPropuestas: [{ ref: "p2:4", centavos: -230000, por: "doble-lectura" }] });
  assert.deepEqual(respaldo.propuestas, [], "no se duplica la propuesta: sería `propuesta-en-conflicto`");
  assert.deepEqual(respaldo.cedidas, [{ ref: "p2:4", por: "doble-lectura", respalda: true }]);

  const desacuerdo = propuestasDeLaCadena(a, { yaPropuestas: [{ ref: "p2:4", centavos: -999999, por: "capitan" }] });
  assert.deepEqual(desacuerdo.propuestas, [], "tampoco desempata: eso lo juzga el CUADRE");
  assert.deepEqual(desacuerdo.cedidas, [{ ref: "p2:4", por: "capitan", respalda: false }]);
});

test("§TL-10 — consecuencia: este carril NO puede empeorar un caso que hoy se resuelve", () => {
  // Con el tercer lector encendido, el conjunto de propuestas sobre una fila que la doble
  // lectura ya resolvía es EXACTAMENTE el mismo que sin él.
  const { filas, totales, acusacion } = delDocumento("estado-santander-debito-mal-leido.xhtml");
  const refs = acusacion.acusadas.map((x) => x.ref);
  const deLaMaquina = [{ ref: refs[0], centavos: -230000, por: "doble-lectura" }];
  const conTercero = [...deLaMaquina, ...propuestasDeLaCadena(acusacion, { yaPropuestas: deLaMaquina }).propuestas];
  assert.deepEqual(conTercero, deLaMaquina);
  assert.equal(arbitrarPorElCuadre({ filas, acusadas: refs, totales, propuestas: conTercero }).resuelto, true);
});

// ─── LEAK-SAFE ──────────────────────────────────────────────────────────────────────────────

test("§TL-11 — el reporte es LEAK-SAFE: refs, motivos y conteos; ni un importe", () => {
  const a = acusarMalLeida();
  const textos = [
    lineasDeTercerLector(propuestasDeLaCadena(a, {})).join("\n"),
    lineasDeTercerLector(propuestasDeLaCadena(a, { yaPropuestas: [{ ref: "p2:4", centavos: -230000, por: "doble-lectura" }] })).join("\n"),
    lineasDeTercerLector(propuestasDeLaCadena(acusarPorCadena(SANA, { convencion: "deuda" }), {})).join("\n"),
  ];
  for (const t of textos) {
    for (const cifra of ["230000", "280000", "2300", "2800", "1150000", "11500"]) {
      assert.ok(!t.includes(cifra), `se filtró ${cifra}: ${t}`);
    }
  }
  assert.match(textos[0], /p2:4 {2}PROPONE/);
  assert.match(textos[1], /p2:4 {2}RESPALDA/);
  assert.match(textos[2], /NO PUEDE OPINAR \[convencion-sin-cadena-de-saldo\]/);
});

// ─── §DL, recibo 0216 — EL SALTO PUEDE SER LA SUMA DE DOS MOVIMIENTOS ───────────────────────

test("§TL-12 — un renglón AUSENTE SIN RASTRO junto a su vecino de la MISMA columna: la cadena NO lo funde", () => {
  // La reproducción del defecto, por el camino real y SIN la geometría de la página (la forma en
  // que este archivo llama a la cadena desde siempre). El extractor entrega seis filas de siete y
  // no reporta nada; la cadena acusa al VECINO, y su salto es `leído + ausente`. Proponerlo
  // cuadraba EXACTO por los DOS lados: un renglón con el importe de dos movimientos, exit 0.
  // Sin la página, el implicado MAYOR que el leído no se puede distinguir de esa suma — y por eso
  // no se emite. El veto con la página delante lo miden `renglon-ausente.test.mjs` y el falsador.
  const { filas, totales, acusacion } = delDocumento("estado-santander-debito-ausente-sin-rastro.xhtml");
  assert.equal(filas.length, 6, "el defecto está: falta un renglón");
  assert.deepEqual(acusacion.acusadas, [{ ref: "p2:4", motivo: "monto-sospechoso" }]);
  const tl = propuestasDeLaCadena(acusacion, {});
  assert.deepEqual(tl.propuestas, [], "la cadena NO propone fundir dos movimientos");
  assert.deepEqual(tl.sinFundamento.map((s) => s.ref), ["p2:4"]);
  const arb = arbitrarPorElCuadre({ filas, acusadas: ["p2:4"], totales, propuestas: tl.propuestas });
  assert.equal(arb.resuelto, false, "y el mes NO entra por el carril automático");
});
