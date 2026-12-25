// @ts-check
// ledger/declaraciones-del-capitan — what the person declares: declarations and «Ya lo pagué» marks.

import { tablaExiste } from "./comun.mjs";
import { leerActividadProvisional } from "./provisional.mjs";

// --- Declaraciones del capitán (SPEC-tablero§14-H, D2; migración 0031) -----------------------

/**
 * Las declaraciones guardadas (disponible del mes, abono extra, diferido, parcialidad), con su
 * fecha. [] si la tabla aún no existe: un libro sin la 0031 no tiene ninguna, y eso es ausencia,
 * no error. Qué declaración VALE hoy lo decide `declaracionesVigentes` (lib/declaraciones.mjs).
 */
export function leerDeclaraciones(db) {
  if (!tablaExiste(db, "declaracion")) return [];
  // Un libro sin la 0033 no tiene la columna `pct` (ni ninguna declaración de porcentaje): se lee
  // como NULL en vez de fallar — los lectores de este módulo degradan, jamás migran.
  const conPct = db.prepare("PRAGMA table_info(declaracion)").all().some((c) => c.name === "pct");
  return db.prepare(
    `SELECT clase, sujeto, mes, centavos, ${conPct ? "pct" : "NULL AS pct"}, fuente, declarado_en FROM declaracion ORDER BY clase, sujeto, mes`,
  ).all();
}

/**
 * Guarda (o reemplaza) UNA declaración por su clave (clase, sujeto, mes): la última palabra gana
 * y se re-fecha, como `marcarVerificacion`. Borrar e insertar en UNA transacción porque la clave
 * única cubre los NULL con COALESCE (en SQLite dos NULL no chocan), y un `ON CONFLICT` no puede
 * apuntar a esa expresión. La forma y el vocabulario los juzga `erroresDeDeclaracion` antes; el
 * CHECK de la migración los vuelve a exigir acá. Devuelve si ya había una (reemplazo).
 */
export function guardarDeclaracion(db, d) {
  const sujeto = d.sujeto ?? null;
  const mes = d.mes ?? null;
  db.exec("BEGIN");
  try {
    const previa = db.prepare(
      "DELETE FROM declaracion WHERE clase = ? AND COALESCE(sujeto, '') = COALESCE(?, '') AND COALESCE(mes, '') = COALESCE(?, '')",
    ).run(d.clase, sujeto, mes).changes;
    // Una clase de dinero lleva `centavos`; una de porcentaje lleva `pct` (migración 0033). El CHECK
    // de la base exige que la otra columna vaya en NULL.
    db.prepare(
      "INSERT INTO declaracion (clase, sujeto, mes, centavos, pct, fuente, declarado_en) VALUES (?, ?, ?, ?, ?, 'declarado', ?)",
    ).run(d.clase, sujeto, mes, d.centavos ?? null, d.pct ?? null, d.declarado_en);
    db.exec("COMMIT");
    return { reemplazo: previa > 0 };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// --- «Ya lo pagué» (SPEC-finanzas§pago-hecho, migración 0037) -------------------------------

/**
 * Las marcas de pago, vivas y retiradas, en orden de fecha. [] si la tabla aún no existe: un libro
 * sin la 0037 no tiene ninguna, y eso es ausencia, no error. El ESTADO de cada una no está acá: lo
 * deriva `evaluarPagosHechos` (lib/pago-hecho.mjs) contra `evidenciaDePagosHechos`.
 */
export function leerPagosHechos(db) {
  if (!tablaExiste(db, "pago_hecho")) return [];
  // `traspaso_de` (0051, recibo 0402): un libro de lectura sin migrar no la tiene, y entonces ninguna
  // marca es un traspaso (NULL), que es exactamente lo que ese libro decía.
  const conTraspaso = db.prepare("PRAGMA table_info(pago_hecho)").all().some((c) => c.name === "traspaso_de");
  return db.prepare(
    `SELECT id, entidad, etiqueta, fecha, centavos, tipo, fuente, declarado_en, retirado_en, retiro_motivo,
            ${conTraspaso ? "traspaso_de" : "NULL AS traspaso_de"}
       FROM pago_hecho ORDER BY fecha, id`,
  ).all();
}

/**
 * Escribe UNA marca. La forma la juzga `erroresDePagoHecho` antes y los CHECK de la 0037 la vuelven
 * a exigir acá; una marca viva idéntica la niega el índice único (quien llama la busca antes con
 * `pagoHechoVivoIdentico` para decirlo con palabras). Devuelve el `id`.
 */
export function guardarPagoHecho(db, m) {
  const r = db.prepare(
    "INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, fuente, declarado_en, traspaso_de) VALUES (?, ?, ?, ?, ?, 'declarado', ?, ?)",
  ).run(m.entidad, m.etiqueta, m.fecha, m.centavos, m.tipo, m.declarado_en, m.traspaso_de ?? null);
  return Number(r.lastInsertRowid);
}

/** ¿Ya hay una marca VIVA con la misma (entidad, etiqueta, fecha, centavos)? Devuelve su id o null. */
export function pagoHechoVivoIdentico(db, m) {
  if (!tablaExiste(db, "pago_hecho")) return null;
  const r = db.prepare(
    "SELECT id FROM pago_hecho WHERE entidad = ? AND etiqueta = ? AND fecha = ? AND centavos = ? AND retirado_en IS NULL",
  ).get(m.entidad, m.etiqueta, m.fecha, m.centavos);
  return r ? r.id : null;
}

/** Retira UNA marca viva (no se borra: queda como historia). Devuelve cuántas filas cambió (0 ó 1). */
export function retirarPagoHecho(db, { id, motivo, fecha }) {
  return db.prepare(
    "UPDATE pago_hecho SET retirado_en = ?, retiro_motivo = ? WHERE id = ? AND retirado_en IS NULL",
  ).run(fecha, motivo, id).changes;
}

/**
 * LA EVIDENCIA contra la que se confirma una marca (§pago-hecho-3), en SÓLO LECTURA:
 *   · cada estado de cuenta VIGENTE (los que siguen en `estado_cuenta`) con su CORTE —el último
 *     movimiento que el libro conoce de él, la derivación de `ultimasFechasDeEstados`— y sus
 *     movimientos que BAJAN una deuda (monto positivo, convención `deuda`);
 *   · la actividad provisional, también sólo lo que baja una deuda.
 * Sólo fecha, monto e id: ni una descripción (la categoría no es evidencia, y el texto no se lee).
 */
export function evidenciaDePagosHechos(db) {
  const estados = [];
  if (tablaExiste(db, "estado_cuenta") && tablaExiste(db, "transaccion")) {
    const filas = db.prepare(
      `SELECT ec.id AS estado_id, ec.institucion, ec.periodo, ec.origen_sha256 AS sha,
              (SELECT MAX(t2.fecha) FROM transaccion t2 WHERE t2.estado_id = ec.id) AS corte
         FROM estado_cuenta ec ORDER BY ec.institucion, ec.periodo, ec.id`,
    ).all();
    const movs = db.prepare("SELECT id, fecha, monto_centavos FROM transaccion WHERE estado_id = ? AND monto_centavos > 0 ORDER BY fecha, id");
    for (const e of filas) {
      estados.push({ sha: e.sha, institucion: e.institucion, periodo: e.periodo, corte: e.corte ?? null, movimientos: movs.all(e.estado_id) });
    }
  }
  const actividad = leerActividadProvisional(db).movimientos
    .filter((m) => Number.isInteger(m.monto_centavos) && m.monto_centavos > 0)
    .map((m) => ({ id: m.id, institucion: m.institucion, fecha: m.fecha, monto_centavos: m.monto_centavos }));
  return { estados, actividad };
}
