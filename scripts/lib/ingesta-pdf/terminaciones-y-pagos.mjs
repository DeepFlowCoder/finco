// @ts-check
// ingesta-pdf/terminaciones-y-pagos — what both write paths do after a statement enters: keep the card
// endings it prints, and announce what happened to the folder's payment marks.

import { insertTerminaciones } from "../ledger.mjs";
import { terminacionesDelPdf } from "../terminaciones-disco.mjs";
import { anuncioDePagosHechos } from "../pago-hecho-disco.mjs";

// «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho-5): qué pasó con las marcas de pago de esta carpeta ahora
// que su estado entró — confirmadas, monto distinto, no encontradas, ambiguas —, con la MISMA lib que
// el modelo. Sólo LEE `pago_hecho` (el estado de una marca no se guarda: se deriva). Leak-safe.
export function anunciarPagosHechos(db, institucion) {
  for (const l of anuncioDePagosHechos(db, institucion) ?? []) console.log(l);
}

// Migración 0036 — las tarjetas que el estado IMPRIME (terminación + rol, jamás el número), para que
// la actividad provisional ate cada cuenta del export a su carpeta sola. Se lee la capa de texto del
// MISMO archivo, en sólo lectura, con la misma función que usa el relleno de estados ya ingeridos.
// No decide nada de la ingesta: un PDF sin capa de texto (o sin tarjetas reconocibles) no escribe
// ninguna fila y la ingesta sigue igual.
export function insertarTerminacionesDelEstado(db, estadoId, ruta) {
  const ts = terminacionesDelPdf(ruta);
  insertTerminaciones(db, estadoId, ts, "ingesta");
  return ts;
}

// Leak-safe: roles y conteos. Callado cuando no hay ninguna (la inmensa mayoría de los perfiles).
export function anunciarTerminaciones(ts) {
  if (!ts.length) return;
  const titular = ts.filter((t) => t.rol === "titular").length;
  const adicionales = ts.filter((t) => t.rol === "adicional").length;
  console.log(`  tarjetas que imprime el estado: titular=${titular} adicionales=${adicionales} (sólo su terminación, guardada en el libro)`);
}
