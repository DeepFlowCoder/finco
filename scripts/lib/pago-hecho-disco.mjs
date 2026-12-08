// pago-hecho-disco — la CÁSCARA de «ya lo pagué» para quien no arma el `ModeloPagos` entero: la
// ingesta (`ingesta-pdf`, `actividad-provisional`) y el canary (`self-audit`). LEE el ledger que ya
// tiene abierto y le pregunta a la MISMA lib (`pago-hecho.mjs`); acá no se decide nada.
//
// El armado vive UNA vez: si cada CLI leyera marcas y evidencia por su cuenta, uno se olvidaría de
// los estados vigentes o de la actividad y dirían dos estados distintos de la misma marca.
//
// LEAK-SAFE: devuelve conteos, estados, etiquetas y meses. Ni un monto.

import { leerPagosHechos, evidenciaDePagosHechos, leerTarjetas, leerPrestamos, leerGastosFijos, tablaExiste } from "./ledger.mjs";
import { evaluarPagosHechos, evaluacionesDeCarpeta, resumenDeMarcas, lineaDeAnuncio } from "./pago-hecho.mjs";

/** Las evaluaciones de TODAS las marcas, contra la evidencia que el ledger tiene hoy. [] sin la 0037. */
export function evaluacionesDelLedger(db) {
  if (!tablaExiste(db, "pago_hecho")) return [];
  return evaluarPagosHechos({
    marcas: leerPagosHechos(db), tarjetas: leerTarjetas(db), prestamos: leerPrestamos(db), gastosFijos: leerGastosFijos(db),
    evidencia: evidenciaDePagosHechos(db),
  });
}

/**
 * EL ANUNCIO DE UNA INGESTA (§pago-hecho-5): qué pasó con las marcas de la carpeta que se acaba de
 * ingerir. `null` si esa carpeta no tiene ninguna marca viva (no se anuncia un cero que nadie pidió).
 * Las alertas salen NOMBRADAS, una por renglón.
 */
export function anuncioDePagosHechos(db, institucion) {
  const evs = evaluacionesDeCarpeta(evaluacionesDelLedger(db), institucion).filter((ev) => ev.estado !== "retirado");
  if (!evs.length) return null;
  const r = resumenDeMarcas(evs);
  return [
    `  ${lineaDeAnuncio(r)}`,
    ...r.alertas.map((x) => `    ⚠ marca #${x.id} ${x.etiqueta} (${x.mes}): ${x.estado} — míralo con: sh ops/pagos.sh pagos`),
  ];
}
