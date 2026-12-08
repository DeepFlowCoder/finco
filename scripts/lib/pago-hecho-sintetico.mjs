// pago-hecho-sintetico — el ARNÉS de las pruebas de «ya lo pagué» (SPEC-finanzas§pago-hecho). TODO
// sintético: una tarjeta, un préstamo, un gasto fijo y los estados de cuenta que cada prueba pida,
// sobre el esquema REAL (las migraciones del repo). Lo comparten la prueba del constructor, la de los
// CLI y la de la app local, para que las tres midan el MISMO ledger.
//
// Ningún número de acá es de nadie: son cifras redondas inventadas. Se escribe por las funciones del
// ledger (`openLedger`, `insertEstado`, …), jamás con `DatabaseSync` a mano.

import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, insertEstado, insertTransacciones, upsertAsercion, guardarDeclaracion } from "./ledger.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MIGRACIONES = join(RAIZ, "db", "migrations");

/** El HOY de las pruebas puras (las de los CLI usan el reloj real: el escritor fecha con él). */
export const HOY_SINT = "2026-10-20";

const sha = (t) => createHash("sha256").update(t).digest("hex");

/**
 * Siembra el modelo. `azul`: la tarjeta (saldo, carpeta `bbva`, corta el 19 y se paga el 10);
 * `marcaSaldo`: la marca de verificación de su saldo (`null` = sin marca: la cifra sin fecha);
 * `ambigua`: una SEGUNDA tarjeta declara la misma carpeta; `disponible`: lo disponible declarado por
 * mes. Devuelve el `db`.
 */
export function sembrarPagos(db, {
  saldo = 1000000, marcaSaldo = { fuente: "estado-de-cuenta", en: "2026-09-01" }, ambigua = false,
  prestamo = { monto: 5000000, plazo: "24", tasa: "12" }, marcaPrestamo = { fuente: "contrato", en: "2026-09-15" },
  disponible = { "2026-10": 3000000, "2026-11": 3000000, "2026-12": 3000000 },
  estadoSeptiembre = true, minimo = 50000,
} = {}) {
  migrate(db, MIGRACIONES);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id, pago_minimo_centavos) VALUES (?,?,?,?,?,?,?,?,?,?)");
  t.run("Azul", 1, saldo, 5000000, "45.5", 19, 10, "bbva", "s1", minimo);
  if (ambigua) t.run("Gemela", 1, 200000, 1000000, "40.0", 19, 10, "bbva", "s1", null);
  if (prestamo) {
    db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)")
      .run("Auto", 1, prestamo.monto, prestamo.plazo, prestamo.tasa, 0, "s1");
  }
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, clase_flujo, sesion_id) VALUES (?,?,?,?)").run("Renta", 1200000, "gasto-real", "s1");
  const v = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  if (marcaSaldo) v.run("tarjeta", "Azul", "saldo", marcaSaldo.fuente, marcaSaldo.en);
  for (const campo of ["tasa", "corte", "pago"]) v.run("tarjeta", "Azul", campo, "contrato", "2026-08-01");
  if (prestamo && marcaPrestamo) v.run("prestamo", "Auto", "monto", marcaPrestamo.fuente, marcaPrestamo.en);
  for (const [mes, centavos] of Object.entries(disponible ?? {})) {
    guardarDeclaracion(db, { clase: "disponible-mes", mes, centavos, declarado_en: "2026-10-01" });
  }
  if (estadoSeptiembre) {
    estadoConMovimientos(db, {
      institucion: "bbva", periodo: "2026-09", cierre: saldo,
      movimientos: [{ fecha: "2026-09-12", monto: -20000 }, { fecha: "2026-09-19", monto: -5000 }],
    });
  }
  return db;
}

/**
 * Un estado de cuenta INGERIDO de la carpeta: su fila, sus movimientos (monto POSITIVO baja la deuda,
 * la convención `deuda`) y su aserción de saldo. Su CORTE, para el libro, es su último movimiento.
 */
export function estadoConMovimientos(db, { institucion, periodo, cierre, aMeses = 0, movimientos = [] }) {
  const origen = sha(`sint|${institucion}|${periodo}|${movimientos.length}`);
  const id = insertEstado(db, { institucion, periodo, archivo: `${periodo}.pdf`, origen_sha256: origen, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
  insertTransacciones(db, id, movimientos.map((m, i) => ({
    fecha: m.fecha, descripcion: `MOVIMIENTO SINTETICO ${i + 1}`, monto_centavos: m.monto, moneda: "MXN",
  })), origen);
  upsertAsercion(db, {
    institucion, periodo, convencion: "deuda", saldo_anterior_centavos: cierre, saldo_cierre_centavos: cierre,
    origen_sha256: origen, fuente: "estado-de-cuenta", creada_en: "2026-10-01T00:00:00Z", saldo_a_meses_centavos: aMeses,
  });
  return origen;
}

/** Una fila de actividad provisional (el export de la tarjeta antes del estado). */
export function filaDeActividad(db, { institucion = "bbva", fecha, monto }) {
  const n = db.prepare("SELECT COUNT(*) AS n FROM actividad_provisional").get().n;
  db.prepare(
    `INSERT INTO actividad_provisional (institucion, periodo, fecha, descripcion, monto_centavos, moneda, archivo, origen_sha256, linea_hash, ordinal, ingerido_en)
     VALUES (?, ?, ?, ?, ?, 'MXN', 'actividad.csv', ?, ?, ?, '2026-10-19T00:00:00Z')`,
  ).run(institucion, fecha.slice(0, 7), fecha, `ACTIVIDAD SINTETICA ${n + 1}`, monto, sha("actividad-sint"), sha(`act|${n}|${fecha}|${monto}`), n);
}

/** Una marca escrita DIRECTO (para las pruebas del constructor; la puerta real es el CLI). */
export function marcarDirecto(db, { entidad = "tarjeta", etiqueta = "Azul", fecha, centavos, tipo = "otro", declarado_en = HOY_SINT, retirado_en = null, retiro_motivo = null, traspaso_de = null }) {
  return Number(db.prepare(
    "INSERT INTO pago_hecho (entidad, etiqueta, fecha, centavos, tipo, fuente, declarado_en, retirado_en, retiro_motivo, traspaso_de) VALUES (?,?,?,?,?,'declarado',?,?,?,?)",
  ).run(entidad, etiqueta, fecha, centavos, tipo, declarado_en, retirado_en, retiro_motivo, traspaso_de).lastInsertRowid);
}

/** Un ledger en un temporal (para los CLI), sembrado. Devuelve `{dir, ruta}`. */
export function ledgerDePagosEnDisco(opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pago-hecho-"));
  const ruta = join(dir, "ledger.sqlite");
  const db = sembrarPagos(openLedger(ruta), opts);
  db.close();
  return { dir, ruta };
}
