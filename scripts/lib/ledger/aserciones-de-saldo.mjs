// @ts-check
// ledger/aserciones-de-saldo — dated balance assertions and the reads that check a statement against them.

// --- Aserciones de saldo (SPEC-F1§A1: balance assertions fechadas) ------------

/**
 * Inserta/reemplaza una aserción de saldo por su clave natural (institucion, periodo).
 * ON CONFLICT REPLACE: la nueva gana — un documento re-ingerido reemplaza su aserción,
 * el documento manda siempre (misma semántica que marcarVerificacion).
 * NO valida `convencion` acá el DDL; el guard fail-closed vive en la lib de §A3 y en el
 * llamador. Devuelve el id de la fila resultante.
 */
export function upsertAsercion(db, a) {
  // SPEC-F2§B10 — el veredicto (tipo/dirección/residual) viaja con la aserción. NULL por default.
  // SPEC-F2§D1/§H1 (migración 0030) — y el término de alcance pie↔resumen: una re-ingesta lo
  // REEMPLAZA como a los saldos, porque es un hecho del MISMO documento.
  const info = db.prepare(
    `INSERT INTO asercion_saldo
       (institucion, periodo, convencion, saldo_anterior_centavos, saldo_cierre_centavos, origen_sha256, fuente, creada_en,
        veredicto_tipo, veredicto_direccion, residual_centavos, saldo_a_meses_centavos, alcance_pie_resumen_centavos)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(institucion, periodo) DO UPDATE SET
       convencion = excluded.convencion,
       saldo_anterior_centavos = excluded.saldo_anterior_centavos,
       saldo_cierre_centavos = excluded.saldo_cierre_centavos,
       origen_sha256 = excluded.origen_sha256,
       fuente = excluded.fuente,
       creada_en = excluded.creada_en,
       veredicto_tipo = excluded.veredicto_tipo,
       veredicto_direccion = excluded.veredicto_direccion,
       residual_centavos = excluded.residual_centavos,
       saldo_a_meses_centavos = excluded.saldo_a_meses_centavos,
       alcance_pie_resumen_centavos = excluded.alcance_pie_resumen_centavos`,
  ).run(
    a.institucion, a.periodo, a.convencion,
    a.saldo_anterior_centavos ?? null, a.saldo_cierre_centavos,
    a.origen_sha256, a.fuente, a.creada_en,
    a.veredicto_tipo ?? null, a.veredicto_direccion ?? null, a.residual_centavos ?? null,
    a.saldo_a_meses_centavos ?? null, a.alcance_pie_resumen_centavos ?? null,
  );
  return Number(info.lastInsertRowid);
}

/**
 * SPEC-F2§D1/§H1 (migración 0030) — el RELLENO del término de alcance de UNA aserción ya
 * persistida. Escribe SÓLO ese campo, y SÓLO donde hoy es NULL y la huella coincide con la del
 * documento que se releyó: un relleno jamás pisa un valor, jamás toca un saldo y jamás escribe
 * sobre la aserción de otro documento. El `WHERE` es la garantía, no el llamador.
 *
 * Devuelve las filas afectadas: 0 ⇒ no había una aserción con esa huella y el campo en NULL (el
 * caller lo dice, no inventa éxito).
 */
export function rellenarAlcanceDeAsercion(db, { institucion, periodo, origen_sha256, alcance_pie_resumen_centavos }) {
  if (!Number.isInteger(alcance_pie_resumen_centavos)) throw new Error("rellenarAlcanceDeAsercion: el término tiene que ser un entero de centavos");
  const info = db.prepare(
    `UPDATE asercion_saldo SET alcance_pie_resumen_centavos = ?
       WHERE institucion = ? AND periodo = ? AND origen_sha256 = ? AND alcance_pie_resumen_centavos IS NULL`,
  ).run(alcance_pie_resumen_centavos, institucion, periodo, origen_sha256);
  return info.changes;
}

/**
 * SPEC-F2§B10 (fork A1 live) — `re-veredicto`: actualiza SÓLO las columnas de veredicto de una
 * aserción YA existente (tipo/dirección/residual), JAMÁS los saldos ni los movimientos. Es la
 * contraparte no-destructiva de la re-ingesta: cuando cambia la LÓGICA de veredicto (p. ej. A1) pero
 * el extract es idéntico al bendecido, el mes se re-etiqueta sin borrar/reinsertar nada. `ok` ⇒ las
 * tres columnas a NULL (curado); `descuadre-explicable` ⇒ sus valores. Devuelve filas afectadas:
 * 0 ⇒ no había aserción (el caller rechaza — re-veredicto no CREA aserciones).
 */
export function actualizarVeredictoAsercion(db, { institucion, periodo, veredicto_tipo = null, veredicto_direccion = null, residual_centavos = null }) {
  const info = db.prepare(
    `UPDATE asercion_saldo SET veredicto_tipo = ?, veredicto_direccion = ?, residual_centavos = ?
       WHERE institucion = ? AND periodo = ?`,
  ).run(veredicto_tipo, veredicto_direccion, residual_centavos, institucion, periodo);
  return info.changes;
}

/**
 * Todas las aserciones de saldo (filas completas — las consume la lib de §A3, nunca un
 * CLI directo). Devuelve [] si la tabla aún no existe (migración 0011): mismo patrón
 * degradable que leerRetiradas / leerVerificaciones.
 */
export function leerAserciones(db) {
  try {
    // Degradación GRACEFUL a un esquema más viejo: si la columna de deuda a-meses (0017) aún no
    // existe, se selecciona NULL en su lugar — así `verificar saldos` (sólo-lectura, no migra)
    // sigue leyendo las aserciones de un ledger sin esa migración en vez de devolver [] por error.
    const cols = db.prepare("PRAGMA table_info(asercion_saldo)").all().map((c) => c.name);
    const aMeses = cols.includes("saldo_a_meses_centavos") ? "saldo_a_meses_centavos" : "NULL AS saldo_a_meses_centavos";
    // Misma degradación para el término de alcance (0030): un ledger sin migrar se lee con NULL,
    // que es exactamente "este documento no declaró el término" y E1/E2 se evalúan como siempre.
    const alcance = cols.includes("alcance_pie_resumen_centavos") ? "alcance_pie_resumen_centavos" : "NULL AS alcance_pie_resumen_centavos";
    return db.prepare(
      `SELECT institucion, periodo, convencion, saldo_anterior_centavos, saldo_cierre_centavos, origen_sha256, fuente, creada_en,
              veredicto_tipo, veredicto_direccion, residual_centavos, ${aMeses}, ${alcance}
         FROM asercion_saldo ORDER BY institucion, periodo`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Suma AGREGADA de movimientos por (institucion, periodo) del estado que los contiene.
 * La aserción de §A1 se juzga contra esta suma (§A3). Devuelve conteo `n` para distinguir
 * "sin transacciones" (aserción huérfana) de "suma cero". Un estado sin transacciones
 * igual aparece (LEFT JOIN) con n=0 y suma=0. AGREGADO, jamás filas ni descripciones.
 */
export function movimientosPorEstado(db) {
  try {
    return db.prepare(
      `SELECT ec.institucion AS institucion, ec.periodo AS periodo,
              COALESCE(SUM(t.monto_centavos), 0) AS suma_centavos,
              COUNT(t.id) AS n
         FROM estado_cuenta ec
         LEFT JOIN transaccion t ON t.estado_id = ec.id
        GROUP BY ec.institucion, ec.periodo`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Por cada estado_cuenta con movimientos: su etiqueta y la fecha de su ÚLTIMO movimiento. Es lo
 * que MIDE la convención de etiqueta de una cuenta (`desfaseDeEtiqueta`, `lib/cobertura.mjs`):
 * dónde cae el cierre del periodo respecto del mes que lo nombra. METADATO: ni un importe, ni una
 * descripción. Un estado sin movimientos no aparece (no dice nada de dónde cierra). [] si la
 * tabla aún no existe.
 */
export function ultimasFechasDeEstados(db) {
  try {
    return db.prepare(
      `SELECT ec.institucion AS institucion, ec.periodo AS periodo, MAX(t.fecha) AS ultima
         FROM estado_cuenta ec
         JOIN transaccion t ON t.estado_id = ec.id
        GROUP BY ec.id`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * Por cada estado_cuenta: el `saldo_centavos` de su transacción de MAYOR ordinal (el cierre
 * DERIVABLE del backfill §A4 — el ordinal es determinista por construcción, la fecha no
 * ordena dentro de un ciclo) y el conteo de transacciones. `saldo_ultima` NULL ⇒ no-derivable.
 * AGREGADO por estado; jamás filas ni descripciones. [] si la tabla aún no existe.
 */
export function estadosConSaldoUltimo(db) {
  try {
    return db.prepare(
      `SELECT ec.institucion AS institucion, ec.periodo AS periodo, ec.origen_sha256 AS origen_sha256,
              (SELECT t.saldo_centavos FROM transaccion t WHERE t.estado_id = ec.id ORDER BY t.ordinal DESC LIMIT 1) AS saldo_ultima,
              (SELECT COUNT(*) FROM transaccion t WHERE t.estado_id = ec.id) AS n
         FROM estado_cuenta ec
        ORDER BY ec.institucion, ec.periodo`,
    ).all();
  } catch {
    return [];
  }
}
