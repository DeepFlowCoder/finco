// @ts-check
// ledger/aprendizaje — what the manual lane learns, and the manual load written in one transaction.

import { insertEstado, insertTransacciones, insertMovimientosFueraDeDetalle } from "./estados.mjs";
import { upsertAsercion } from "./aserciones-de-saldo.mjs";

// --- Aprendizaje del carril manual (SPEC: reporte «Carril manual de ingesta») --------------

/**
 * Inserta los eventos de aprendizaje del carril manual. APPEND-ONLY: no hay UPDATE ni DELETE
 * desde las superficies de producto. La fila ya viene validada por `aprendizaje-ingesta.mjs`;
 * acá se escribe tal cual. Devuelve cuántas filas se insertaron.
 *
 * PRIVACIDAD: `delta_glifos` y `campos_provistos` viajan como JSON; jamás un importe, una
 * descripción, una fecha financiera, un token ni un motivo libre — el esquema NO tiene esas
 * columnas (migración 0027). `ancla_de_clase` (migración 0028) es UN bit de la forma de una
 * dirección mal leída, jamás la clase ni el texto que matcheó.
 */
export function insertAprendizajeIngesta(db, eventos = []) {
  const stmt = db.prepare(
    `INSERT INTO aprendizaje_ingesta
       (creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion, campo_asercion,
        delta_glifos, n_cambios_glifo, campos_provistos, ancla_de_clase, fuente_estado,
        decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let n = 0;
  for (const e of eventos) {
    n += stmt.run(
      e.creado_en, e.estado_id, e.perfil, e.fila_ref ?? null, e.modo_fallo, e.operacion,
      e.direccion ?? null, e.campo_asercion ?? null, e.delta_glifos ?? "[]", e.n_cambios_glifo ?? 0,
      e.campos_provistos ?? null, e.ancla_de_clase ?? null, e.fuente_estado, e.decidido_por_capitan,
      e.asercion_posible, e.cuadre_exacto, e.composicion_cierra,
    ).changes;
  }
  return n;
}

/**
 * Lee los eventos de aprendizaje (sólo lectura; los consume el CLI de `resumen`). Devuelve las
 * filas tal cual están, sin el `estado_id` hacia afuera más que como llave: `perfil`, `modo_fallo`,
 * `direccion`, `campo_asercion`, `delta_glifos` y las tres postcondiciones. Devuelve [] si la tabla
 * aún no existe (migración 0027 sin aplicar): mismo patrón degradable que `leerVerificaciones`.
 * Sin la 0028, `ancla_de_clase` sale NULL (no se aprendió esa forma), jamás «sin-datos».
 */
export function leerAprendizajeIngesta(db) {
  try {
    // El lector de `resumen` abre la base en SÓLO LECTURA y no migra: un ledger que todavía no
    // corrió la 0028 no tiene `ancla_de_clase`. Pedirla a ciegas haría fallar el SELECT y el
    // `catch` devolvería [] — o sea «sin-datos» sobre una base CON correcciones, la mentira
    // tranquilizadora que el resumen existe para no decir. Se mira el esquema y se degrada a NULL.
    const columnas = new Set(db.prepare("PRAGMA table_info(aprendizaje_ingesta)").all().map((c) => c.name));
    if (!columnas.size) return [];
    const ancla = columnas.has("ancla_de_clase") ? "ancla_de_clase" : "NULL AS ancla_de_clase";
    return db.prepare(
      `SELECT id, creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion,
              campo_asercion, delta_glifos, n_cambios_glifo, campos_provistos, ${ancla},
              fuente_estado, decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra
         FROM aprendizaje_ingesta ORDER BY id`,
    ).all();
  } catch {
    return [];
  }
}

/**
 * LA TRANSACCIÓN DEL CARRIL MANUAL: ingesta, aserción y aprendizaje como UN acto.
 *
 * Un JSONL escrito después del ledger perdería el aprendizaje en un corte; escrito antes,
 * registraría una corrección que nunca entró. Por eso los TRES viven en la MISMA transacción
 * SQLite: un fallo en cualquier punto revierte las dos partes (lo prueba el falsador
 * `tests/herramientas/falsar-correccion-manual.sh`).
 *
 * @param {object} o
 * @param {object} o.estado         lo que `insertEstado` necesita (meta del estado).
 * @param {Array}  o.filas          las filas CORREGIDAS (van a `transaccion`).
 * @param {Array}  o.fueraDelDetalle lo que va al cajón de §D1.
 * @param {object|null} o.asercion  el PAYLOAD de `payloadDeAsercionDeIngesta` (o null si no hay).
 * @param {Array}  o.aprendizaje    eventos YA construidos (sin `estado_id`, se llena acá).
 * @param {string} o.ahora          instante del acto (para el cajón y el aprendizaje).
 * @returns {{estadoId, nuevas, cajon, asercionId, aprendizaje}}
 */
export function insertarIngestaManualCompleta(db, { estado, filas = [], fueraDelDetalle = [], asercion = null, aprendizaje = [], ahora }) {
  db.exec("BEGIN");
  try {
    const estadoId = insertEstado(db, estado);
    const nuevas = insertTransacciones(db, estadoId, filas, estado.origen_sha256);
    const cajon = insertMovimientosFueraDeDetalle(db, estadoId, fueraDelDetalle, ahora);
    let asercionId = null;
    if (asercion) asercionId = upsertAsercion(db, asercion);
    const conEstado = (aprendizaje || []).map((e) => ({ ...e, estado_id: estadoId }));
    const nAprendizaje = insertAprendizajeIngesta(db, conEstado);
    db.exec("COMMIT");
    return { estadoId, nuevas, cajon, asercionId, aprendizaje: nAprendizaje };
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* la transacción ya pudo abortar */ }
    throw e;
  }
}
