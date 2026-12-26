// @ts-check
// ledger/reconciliacion — the categorized ledger, its snapshots, goals and profile reads, and the debt
// trajectory.

import { tablaExiste } from "./comun.mjs";

// --- Reconciliación / snapshot (SPEC-finanzas§reconciliación) -----------------

/** Lee las transacciones con su categoría (join transaccion + categorizacion). */
export function leerLedgerCategorizado(db, ventana = null) {
  // VENTANA TEMPORAL (A6): sin ella, esta función devuelve TODA la historia y quien la
  // compare contra un presupuesto MENSUAL obtiene "SOBRE" en todo, siempre. El filtro es
  // por `t.fecha` (fecha del movimiento), NO por el periodo del estado: un export de
  // actividad puede traer 7 meses declarados bajo un solo periodo de ingesta.
  const cond = [];
  const args = [];
  if (ventana && ventana.desde) { cond.push("t.fecha >= ?"); args.push(ventana.desde); }
  if (ventana && ventana.hasta) { cond.push("t.fecha <= ?"); args.push(ventana.hasta); }
  const where = cond.length ? `WHERE ${cond.join(" AND ")}` : "";
  return db
    .prepare(
      `SELECT t.id, t.fecha, t.monto_centavos, t.saldo_centavos,
              COALESCE(c.categoria, 'sin-categoria') AS categoria, c.meta
       FROM transaccion t LEFT JOIN categorizacion c ON c.transaccion_id = t.id
       ${where}
       ORDER BY t.id`,
    )
    .all(...args);
}

/** Rango real de fechas del ledger (para declarar la ventana por default). AGREGADO, no filas. */
export function rangoDeFechas(db) {
  const r = db.prepare("SELECT MIN(fecha) desde, MAX(fecha) hasta, COUNT(*) n FROM transaccion").get();
  return { desde: r.desde || null, hasta: r.hasta || null, n: r.n || 0 };
}

/** Inserta un snapshot (append-only, inmutable). Devuelve su id. */
export function insertSnapshot(db, snap) {
  const info = db
    .prepare(
      `INSERT INTO snapshot (fecha, generado_en, neto_centavos, ingreso_centavos, gasto_centavos, recuperable_centavos, n_transacciones)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(snap.fecha, snap.generado_en, snap.neto_centavos, snap.ingreso_centavos, snap.gasto_centavos, snap.recuperable_centavos, snap.n_transacciones);
  return Number(info.lastInsertRowid);
}

/** Inserta las líneas por-categoría de un snapshot. */
export function insertSnapshotLineas(db, snapshotId, porCategoria) {
  const stmt = db.prepare(
    `INSERT INTO snapshot_linea (snapshot_id, categoria, tipo, total_centavos, presupuesto_centavos, variance_centavos)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  let n = 0;
  for (const [categoria, info] of Object.entries(porCategoria)) {
    stmt.run(snapshotId, categoria, info.tipo ?? "sin-categoria", info.total_centavos, info.presupuesto_centavos ?? null, info.variance_centavos ?? null);
    n++;
  }
  return n;
}

/** Conteo de snapshots (append-only). Nunca devuelve valores. */
export function contarSnapshots(db) {
  return db.prepare("SELECT COUNT(*) c FROM snapshot").get().c;
}

/** Metas vigentes del modelo, tal cual están declaradas; NULL nunca se convierte en cero. */
export function leerMetas(db) {
  try {
    return db.prepare(
      "SELECT etiqueta, target_centavos, deadline FROM meta ORDER BY etiqueta",
    ).all();
  } catch {
    return [];
  }
}

/**
 * Las metas ENTERAS —con la cadena de la migración 0039 (`orden`, `depende_de`, `estado`, `cuenta`)
 * y la `descripcion`—, para la puerta `set-meta` y `ops/metas.sh ver`. `leerMetas` sigue siendo la
 * forma corta que leen la reconciliación y el asesor, sin cambios.
 *
 * Un libro anterior a la 0039 se lee SIN explotar: `SELECT *` trae lo que haya y lo que falta sale
 * `null` (no declarado), nunca un valor por omisión. Sin tabla, `[]`.
 */
export function leerMetasModelo(db) {
  if (!tablaExiste(db, "meta")) return [];
  // El orden se aplica ACÁ y no en SQL: un `ORDER BY orden` revienta en un libro sin la columna.
  return db.prepare("SELECT * FROM meta").all().map((m) => ({
    etiqueta: m.etiqueta ?? null, descripcion: m.descripcion ?? null,
    target_centavos: m.target_centavos ?? null, deadline: m.deadline ?? null,
    orden: m.orden ?? null, depende_de: m.depende_de ?? null, estado: m.estado ?? null, cuenta: m.cuenta ?? null,
  })).sort((a, b) => Number(a.orden == null) - Number(b.orden == null) || (a.orden ?? 0) - (b.orden ?? 0)
    || String(a.etiqueta).localeCompare(String(b.etiqueta)));
}

/**
 * Los escalares del perfil del hogar que la entrevista del asesor pregunta (`dependientes`,
 * `caja_chica`), tal cual están: NULL nunca se vuelve cero. `null` si no hay fila (o tabla).
 * El modelo materializa UNA fila; si hubiera más, manda la última.
 */
export function leerPerfil(db) {
  if (!tablaExiste(db, "perfil")) return null;
  return db.prepare("SELECT dependientes, caja_chica FROM perfil ORDER BY id DESC LIMIT 1").get() ?? null;
}

/**
 * Inserta el snapshot entero (núcleo + deuda + metas) en UNA transacción.
 * Si falla cualquier satélite no queda una cabecera con apariencia de foto completa.
 */
export function insertSnapshotCompleto(db, { fecha, generado_en, core, deuda, metas = [] }) {
  db.exec("BEGIN");
  try {
    const snapshotId = insertSnapshot(db, { fecha, generado_en, ...core });
    insertSnapshotLineas(db, snapshotId, core.porCategoria);
    db.prepare(
      `INSERT INTO snapshot_deuda_resumen
         (snapshot_id, metodo, politica, completo, deuda_centavos, a_favor_centavos,
          n_deudas, n_listos, n_sin_dato)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      snapshotId, deuda.metodo, deuda.politica, deuda.completo ? 1 : 0,
      deuda.deuda_centavos, deuda.a_favor_centavos, deuda.n_deudas,
      deuda.n_listos, deuda.n_sin_dato,
    );
    const hitoStmt = db.prepare(
      `INSERT INTO snapshot_deuda_hito
         (snapshot_id, etiqueta, tipo, estado, posicion, precedida_por, motivo, saldo_centavos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const h of deuda.trayectoria) {
      hitoStmt.run(
        snapshotId, h.etiqueta, h.tipo, h.estado, h.posicion ?? null,
        h.precedida_por ?? null, h.motivo ?? null, h.saldo_centavos ?? null,
      );
    }
    const metaStmt = db.prepare(
      `INSERT INTO snapshot_meta
         (snapshot_id, etiqueta, declarado, motivo, target_centavos, acumulado_centavos,
          brecha_centavos, progreso_pct, deadline, estado, n_movimientos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const m of metas) {
      metaStmt.run(
        snapshotId, m.etiqueta, m.declarado ? 1 : 0, m.motivo ?? null,
        m.target_centavos ?? null, m.acumulado_centavos ?? null, m.brecha_centavos ?? null,
        m.progreso_pct ?? null, m.deadline ?? null, m.estado, m.n_movimientos,
      );
    }
    db.exec("COMMIT");
    return snapshotId;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* la transacción ya pudo abortar */ }
    throw e;
  }
}

/** Serie de deuda total por snapshot; la salida al usuario decide si muestra los valores. */
export function leerTrayectoriaDeuda(db) {
  try {
    return db.prepare(
      `SELECT d.snapshot_id, s.fecha, d.deuda_centavos, d.completo
         FROM snapshot_deuda_resumen d JOIN snapshot s ON s.id = d.snapshot_id
        ORDER BY d.snapshot_id`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Lo que cada foto de la deuda dijo de cada cuenta (etiqueta, tipo, saldo): la ÚNICA historia por
 * cuenta del libro, y la única que alcanza a los préstamos. Sin montos de otra cosa.
 */
export function leerHistorialHitosDeuda(db) {
  try {
    return db.prepare(
      `SELECT snapshot_id, tipo, etiqueta, estado, saldo_centavos
         FROM snapshot_deuda_hito ORDER BY snapshot_id, id`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Estados y sus movimientos para reportar intereses/IVA por tarjeta y periodo.
 * LEFT JOIN conserva un estado sin cargos explícitos: ése es un cero medido, distinto de
 * no haber ingerido el periodo. No devuelve archivo, hash ni ninguna credencial.
 */
export function leerMovimientosParaCostoTarjetas(db, { periodo = null } = {}) {
  try {
    const where = periodo ? "WHERE e.periodo = ?" : "";
    return db.prepare(
      `SELECT e.id AS estado_id, e.institucion, e.periodo,
              t.descripcion, t.monto_centavos
         FROM estado_cuenta e
         LEFT JOIN transaccion t ON t.estado_id = e.id
         ${where}
        ORDER BY e.institucion, e.periodo, e.id, t.ordinal`,
    ).all(...(periodo ? [periodo] : []));
  } catch {
    return [];
  }
}
