// pagos-puente — the payments model's reading of the bridge to the parents' shared book (FC-Entry 153). PURE: it receives
// the book's answer already read (puente-cliente.mjs `leerVistaDelPuente`), and only for the administrator's own view.
// «Por cobrar» is what each sibling owes the administrator in the book; «Por pagar», what the administrator owes each one.
// Neither is money in hand: the first stays out of what is available, the second has no date and stays out of the verdict.

import { declarado, sinDato } from "./pagos-modelo-celdas.mjs";
import { posicionesDelPuente } from "./puente-modelo.mjs";

/** The reimbursements block from the book, or null when there is no bridge to read (the block keeps «sin-entidad»). */
export function reembolsosDelPuente(puente) {
  if (!puente) return null;
  const bloque = { estado: "agregado", n: null, plazo: null, plazo_motivo: "sin-evento-ligado" };
  // A book that could not be read is a gap, never a zero.
  if (!puente.ok) return { ...bloque, recuperable: sinDato("puente-sin-leer"), por_persona: [] };
  const { porCobrar } = posicionesDelPuente(puente.vista);
  return {
    ...bloque,
    recuperable: declarado(porCobrar.reduce((a, x) => a + x.centavos, 0)),
    por_persona: porCobrar.map((x) => ({ nombre: x.nombre, centavos: declarado(x.centavos) })),
  };
}

/** One undated agenda line per sibling the administrator owes. */
export function porPagarDelPuente(puente) {
  if (!puente?.ok) return [];
  return posicionesDelPuente(puente.vista).porPagar.map((x) => ({ entidad: "familiar", etiqueta: x.nombre, motivo: "familiar-por-pagar", monto: declarado(x.centavos) }));
}
