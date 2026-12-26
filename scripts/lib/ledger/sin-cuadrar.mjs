// ledger/sin-cuadrar — the mark of a statement the person loaded by their own decision although its
// movements do not add up to the totals it prints (migration 0054, FINC-322).

import { tablaExiste } from "./comun.mjs";

/** The shortest reason that counts as one: the same floor as the table's CHECK. */
export const MOTIVO_MINIMO = 10;

/**
 * Writes the mark of a statement already inserted. Only the load lane `--cargar-sin-cuadrar` calls it:
 * the table's CHECKs refuse a zero difference, a short reason and any author but the person, so a
 * caller that forgets one fails loudly instead of marking a statement that is exact.
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {{ diferencia_centavos: number, motivo: string, csv_intentado: boolean, decidido_en: string }} m
 */
export function marcarSinCuadrar(db, estadoId, m) {
  db.prepare(
    `INSERT INTO estado_sin_cuadrar (estado_id, diferencia_centavos, motivo, csv_intentado, decidido_por, decidido_en)
     VALUES (?, ?, ?, ?, 'persona', ?)`,
  ).run(estadoId, m.diferencia_centavos, m.motivo, m.csv_intentado ? 1 : 0, m.decidido_en);
}

/**
 * The statements marked, oldest period first. [] on a ledger without the table.
 * @param {import("node:sqlite").DatabaseSync} db
 */
export function leerSinCuadrar(db) {
  if (!tablaExiste(db, "estado_sin_cuadrar")) return [];
  return db.prepare(
    `SELECT e.institucion, e.periodo, s.diferencia_centavos, s.motivo, s.csv_intentado, s.decidido_en
       FROM estado_sin_cuadrar s JOIN estado_cuenta e ON e.id = s.estado_id
      ORDER BY e.periodo, e.institucion`,
  ).all().map((r) => ({ ...r, csv_intentado: r.csv_intentado === 1 }));
}
