// @ts-check
// ingesta-pdf/sin-cuadrar — the load lane for a statement whose movements do not add up to the totals it
// prints, entered only by the person's own decision (`--cargar-sin-cuadrar`, FINC-322). It never fixes a
// row and never certifies: the statement enters with its mark, no balance assertion and no observed balance.

import { MOTIVO_MINIMO } from "../ledger.mjs";

export const MOTIVO_DE_HUELLA_SIN_CUADRAR = "por-decision-de-la-persona";

const RECHAZO = (motivo, texto) => ({ ok: false, motivo, texto });

/**
 * Judges the flag against the reading, after every lane has had its chance to make the month exact.
 * Returns null when the flag is absent. The difference the person saw must be the one this reading
 * produces: a different reading of the same file is a different decision.
 */
export function decidirSinCuadrar({ args, ver, veredicto }) {
  if (!args["cargar-sin-cuadrar"]) return null;
  if (!ver?.verificable) return RECHAZO("no-verificable", `el cuadre no es verificable [${ver?.motivo ?? "sin-totales"}]: no hay total impreso contra el que medir una diferencia.`);
  if (ver.delta_centavos === 0 || veredicto?.veredicto === "descuadre-explicable") return RECHAZO("nada-que-marcar", "el mes no tiene una diferencia sin explicar: entra por el camino de siempre y no lleva la marca.");
  if (String(args.motivo ?? "").trim().length < MOTIVO_MINIMO) return RECHAZO("motivo-obligatorio", `--cargar-sin-cuadrar exige --motivo "…" de al menos ${MOTIVO_MINIMO} caracteres: tu razón es lo que hace auditable la decisión.`);
  if (!args.dryRun && String(args.diferencia ?? "") !== String(ver.delta_centavos)) {
    return RECHAZO("diferencia-distinta", "--diferencia no es la diferencia que esta lectura produce: la decisión es sobre la cifra que viste, no sobre otra.");
  }
  return { ok: true, diferencia_centavos: ver.delta_centavos };
}
