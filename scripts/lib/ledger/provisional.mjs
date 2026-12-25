// @ts-check
// ledger/provisional — the provisional activity of a month whose statement has not arrived, and the last
// cut each folder's statements already cover.

import { lineHash } from "../ingesta.mjs";
import { cubiertaPorCorte } from "../actividad-provisional.mjs";
import { casadoDisponible, sincronizarCasado } from "../casado-gastos-disco.mjs";
import { tablaExiste } from "./comun.mjs";

// --- Actividad provisional intra-mes (plan de salida de deudas, PR-5) -----------------------

/**
 * El último CORTE ingerido de cada carpeta: la fecha del último movimiento de sus estados (la misma
 * derivación de `ultimasFechasDeEstados`). Es lo que el libro sabe que un estado CUBRE: todo lo que
 * el estado trae tiene fecha ≤ ese día. METADATO por institución, sin importes ni descripciones.
 * `{}` si las tablas aún no existen.
 */
export function cortesProvisionales(db) {
  try {
    const rows = db.prepare(
      `SELECT ec.institucion AS institucion, MAX(t.fecha) AS corte
         FROM estado_cuenta ec
         JOIN transaccion t ON t.estado_id = ec.id
        GROUP BY ec.institucion`,
    ).all();
    return Object.fromEntries(rows.map((r) => [r.institucion, r.corte]));
  } catch {
    return {};
  }
}

/**
 * Las carpetas que el libro conoce (estados ingeridos o `tarjeta.institucion` del modelo). Una
 * carpeta fuera de esta lista no tiene corte que la acote ni estado que la descarte: atarle filas
 * provisionales sería contarlas dos veces el día que su estado llegue con otro nombre.
 */
export function institucionesConocidas(db) {
  const conocidas = new Set();
  for (const sql of [
    "SELECT DISTINCT institucion AS i FROM estado_cuenta",
    "SELECT DISTINCT institucion AS i FROM tarjeta WHERE institucion IS NOT NULL",
  ]) {
    try { for (const r of db.prepare(sql).all()) conocidas.add(r.i); } catch { /* tabla ausente */ }
  }
  return conocidas;
}

/**
 * Reemplaza la foto provisional de las carpetas que trae `filas` (cada fila lleva su
 * `institucion`; sin ella vale `meta.institucion`). Vive fuera de `transaccion`: estas filas no son
 * un estado, no entran al cuadre y sólo las leen las superficies del presupuesto.
 *
 * VENTANA POR CORTE (decisión del capitán 2026-10-07): lo que el estado ya ingerido de esa carpeta
 * CUBRE (`cubiertaPorCorte`) no se escribe aunque venga en el export; lo posterior sí, aunque el
 * estado de ese mes ya esté en el libro. Así una carga tardía no resucita lo que el trigger de la
 * migración 0035 descartó y tampoco pierde los días posteriores al corte.
 *
 * El reemplazo es atómico y POR CARPETA: o quedan todas las filas del export nuevo, o permanece
 * intacta la foto anterior; una carpeta que el export no trae no se toca.
 */
export function reemplazarActividadProvisional(db, meta, filas = []) {
  if (!tablaExiste(db, "actividad_provisional")) throw new Error("actividad-provisional-sin-migracion");
  const cortes = cortesProvisionales(db);
  const grupos = new Map();
  for (const f of filas) {
    const inst = f.institucion ?? meta.institucion;
    if (!inst) throw new Error("actividad-provisional-sin-institucion");
    if (!grupos.has(inst)) grupos.set(inst, []);
    grupos.get(inst).push(f);
  }

  db.exec("BEGIN");
  try {
    const borrar = db.prepare("DELETE FROM actividad_provisional WHERE institucion = ?");
    const insertar = db.prepare(
      `INSERT INTO actividad_provisional
         (institucion, periodo, fecha, descripcion, monto_centavos, moneda, archivo,
          origen_sha256, linea_hash, ordinal, ingerido_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let reemplazadas = 0;
    let insertadas = 0;
    let cubiertas = 0;
    const porInstitucion = [];
    for (const [inst, delGrupo] of grupos) {
      reemplazadas += borrar.run(inst).changes;
      let n = 0;
      delGrupo.forEach((f, ordinal) => {
        if (!casadoDisponible(db) && cubiertaPorCorte(f.fecha, cortes[inst] ?? null)) { cubiertas += 1; return; }
        n += insertar.run(
          inst, String(f.fecha).slice(0, 7), f.fecha, f.descripcion, f.monto_centavos,
          f.moneda ?? "MXN", meta.archivo, meta.origen_sha256,
          lineHash(meta.origen_sha256, f, ordinal), ordinal, meta.ingerido_en,
        ).changes;
      });
      insertadas += n;
      porInstitucion.push({ institucion: inst, insertadas: n, corte: cortes[inst] != null });
    }
    sincronizarCasado(db);
    db.exec("COMMIT");
    return { ok: true, reemplazadas, insertadas, cubiertas, por_institucion: porInstitucion };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Lee la actividad provisional como las DOS vistas que espera `categorizarLedger`. Los ids llevan
 * prefijo `p:` para no colisionar con un id real; las descripciones y montos siguen en memoria.
 * Un ledger anterior a la migración devuelve una foto vacía, no falla una superficie de lectura.
 */
export function leerActividadProvisional(db, { periodo = null } = {}) {
  if (!tablaExiste(db, "actividad_provisional")) return { texto: [], movimientos: [], base: [], n: 0 };
  const where = periodo == null ? "" : "WHERE periodo = ?";
  const rows = db.prepare(
    `SELECT id, institucion, periodo, fecha, descripcion, monto_centavos, linea_hash
       FROM actividad_provisional ${where}
      ORDER BY fecha, institucion, ordinal`,
  ).all(...(periodo == null ? [] : [periodo]));
  const texto = rows.map((r) => ({
    id: `p:${r.id}`, descripcion: r.descripcion,
    lado: r.monto_centavos < 0 ? "cargo" : r.monto_centavos > 0 ? "abono" : null,
    institucion: r.institucion,
  }));
  const movimientos = rows.map((r) => ({
    id: `p:${r.id}`, linea_hash: r.linea_hash, fecha: r.fecha,
    monto_centavos: r.monto_centavos, institucion: r.institucion, periodo: r.periodo,
    provisional: true,
  }));
  const porId = new Map(movimientos.map((m) => [m.id, m]));
  return { texto, movimientos, base: texto.map((t) => ({ ...porId.get(t.id), ...t })), n: rows.length };
}
