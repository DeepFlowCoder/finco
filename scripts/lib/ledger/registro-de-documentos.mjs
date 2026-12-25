// @ts-check
// ledger/registro-de-documentos — the register of documents and their retirements.

import { citaDocumento } from "../documentos.mjs";
import { tablaExiste } from "./comun.mjs";
import { leerVerificaciones, borrarVerificacion } from "./entidades.mjs";

// --- El REGISTRO de documentos (SPEC-finanzas§documentos-2, migración 0041) -----------------

/** Los documentos registrados. [] si la tabla aún no existe. `archivo` jamás sale de `/dev/tty`. */
export function leerDocumentos(db) {
  if (!tablaExiste(db, "documento")) return [];
  return db.prepare(
    `SELECT id, tipo, sujeto_entidad, sujeto_etiqueta, archivo, origen_sha256, legible, paginas,
            vigencia_desde, vigencia_hasta, registrado_en
       FROM documento ORDER BY id`,
  ).all();
}

/** La huella append-only de los retiros. [] si la tabla aún no existe. */
export function leerDocumentosRetirados(db) {
  if (!tablaExiste(db, "documento_retirado")) return [];
  return db.prepare(
    `SELECT origen_sha256, tipo, sujeto_entidad, sujeto_etiqueta, marcas_borradas, motivo, retirado_en
       FROM documento_retirado ORDER BY id`,
  ).all();
}

/** Registra un documento. La huella es UNIQUE: un duplicado LANZA (el CLI lo atrapa y lo dice). */
export function insertDocumento(db, d) {
  return Number(db.prepare(
    `INSERT INTO documento (tipo, sujeto_entidad, sujeto_etiqueta, archivo, origen_sha256, legible, paginas, registrado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(d.tipo, d.sujeto_entidad, d.sujeto_etiqueta, d.archivo, d.origen_sha256, d.legible, d.paginas ?? null, d.registrado_en)
    .lastInsertRowid);
}

/**
 * La VIGENCIA que la LECTURA leyó de un documento (SPEC-finanzas§documentos-2: «las llena la
 * lectura»). Escribe SÓLO las que llegan (un `undefined` no pisa lo que había) y por `id`: el
 * registro no es tabla del modelo, así que esto no es un UPDATE suelto sobre una proyección.
 * Devuelve cuántas filas cambió (0 = el documento ya no está).
 */
export function fijarVigenciaDeDocumento(db, { id, vigencia_desde, vigencia_hasta }) {
  const sets = [];
  const vals = [];
  if (vigencia_desde !== undefined) { sets.push("vigencia_desde = ?"); vals.push(vigencia_desde); }
  if (vigencia_hasta !== undefined) { sets.push("vigencia_hasta = ?"); vals.push(vigencia_hasta); }
  if (!sets.length) return 0;
  return Number(db.prepare(`UPDATE documento SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id).changes);
}

/**
 * RETIRA un documento: borra su fila, BORRA las marcas de verificación que lo citan (una marca que
 * sobrevive a su documento es un sello sin papel) y deja la HUELLA en `documento_retirado`, todo en
 * UNA transacción. El archivo NO se toca: retirar del registro no es borrar del disco. Devuelve
 * conteos y el sujeto; nunca el nombre del archivo.
 */
export function retirarDocumento(db, { id, motivo, retirado_en }) {
  const doc = db.prepare("SELECT id, tipo, sujeto_entidad, sujeto_etiqueta, origen_sha256 FROM documento WHERE id = ?").get(id);
  if (!doc) return { ok: false, motivo: "no-encontrado" };
  const citan = leerVerificaciones(db).filter((v) => citaDocumento(v.nota, doc.origen_sha256));
  db.exec("BEGIN");
  try {
    for (const v of citan) borrarVerificacion(db, v);
    db.prepare("DELETE FROM documento WHERE id = ?").run(id);
    db.prepare(
      `INSERT INTO documento_retirado (origen_sha256, tipo, sujeto_entidad, sujeto_etiqueta, marcas_borradas, motivo, retirado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(doc.origen_sha256, doc.tipo, doc.sujeto_entidad, doc.sujeto_etiqueta, citan.length, motivo, retirado_en);
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* la transacción ya pudo abortar */ }
    throw e;
  }
  return { ok: true, id: doc.id, tipo: doc.tipo, sujeto_entidad: doc.sujeto_entidad, sujeto_etiqueta: doc.sujeto_etiqueta, marcas_borradas: citan.length };
}
