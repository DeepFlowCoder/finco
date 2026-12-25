// @ts-check
// ledger/categorizacion — the two views of a transaction that categorizing reads (text without amounts,
// structure without descriptions), the convention per institution, and the category written for each.

import { tablaExiste } from "./comun.mjs";

// --- Categorización (SPEC-finanzas§categorización) ---------------------------

/**
 * Lee `{id, descripcion, lado, institucion}` de las transacciones: lo que ve la mitad de TEXTO de
 * la categorización. SIN MONTOS, y eso no cambió: `lado` es el SIGNO (`cargo`/`abono`, `null` para
 * un importe cero) calculado ACÁ, en SQL, para que el categorizador de texto no reciba un monto ni
 * por accidente. Es el contrato de lado (recibo 0236): sin él la regla `spei` de
 * `ingreso.transferencia` gana sobre todo SPEI de SALIDA.
 */
export function leerTransacciones(db) {
  return db.prepare(
    `SELECT t.id, t.descripcion,
            CASE WHEN t.monto_centavos < 0 THEN 'cargo' WHEN t.monto_centavos > 0 THEN 'abono' ELSE NULL END AS lado,
            e.institucion
     FROM transaccion t LEFT JOIN estado_cuenta e ON e.id = t.estado_id
     ORDER BY t.id`,
  ).all();
}

/**
 * Lo que ve la mitad de ESTRUCTURA (`emparejar.mjs`: par de traspasos y ligadura MSI) y las
 * reglas locales con importe: fecha, periodo, institución, monto y `linea_hash`. SIN descripción.
 * Va aparte de `leerTransacciones` a propósito: las dos mitades leen dos vistas distintas de la
 * misma fila, y las junta por `id` quien las compone (`categorizacion-ledger.mjs`).
 */
export function leerMovimientosParaEstructura(db) {
  return db.prepare(
    `SELECT t.id, t.linea_hash, t.fecha, t.monto_centavos, e.institucion, e.periodo
     FROM transaccion t LEFT JOIN estado_cuenta e ON e.id = t.estado_id
     ORDER BY t.id`,
  ).all();
}

/**
 * `institucion → convencion` (`deuda`|`activo`) desde `asercion_saldo`, la misma fuente que usa el
 * puente a beancount. Una institución con DOS convenciones declaradas vale `"ambigua"`: el par de
 * traspasos no puede juzgar su lado y se niega. Sin la tabla, mapa vacío (fail-closed: sin
 * convención no hay par).
 */
export function convencionesPorInstitucion(db) {
  const m = new Map();
  if (!tablaExiste(db, "asercion_saldo")) return m;
  for (const r of db.prepare("SELECT DISTINCT institucion, convencion FROM asercion_saldo WHERE convencion IS NOT NULL").all()) {
    m.set(r.institucion, m.has(r.institucion) && m.get(r.institucion) !== r.convencion ? "ambigua" : r.convencion);
  }
  return m;
}

/** Escribe/actualiza la categorización de una transacción (capa derivada, re-ejecutable). */
export function insertCategorizacion(db, transaccionId, cat) {
  db.prepare(
    `INSERT OR REPLACE INTO categorizacion (transaccion_id, categoria, meta, regla)
     VALUES (?, ?, ?, ?)`,
  ).run(transaccionId, cat.categoria, cat.meta ?? null, cat.regla ?? null);
}
