// puente-disco — this household's own record of the bridge to the shared book of the administrator's parents
// (FC-Entry 153): the two tables of migration 0057, read for the composition and the cards, and written only under the
// household's write lock by the bridge's acts (acciones/puente.mjs). The shared book's side is scripts/lib/puente-libro.mjs.
//
// The record holds a row's hash, the other book's id, numbers and states; never a name, a concept or bank text.
// A ledger from before 0057 has neither table: reading it is «nothing linked», never an error.

import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tablaExiste, openLedger, migrate, exigirEscrituraSegura } from "./ledger.mjs";

const MIGRACIONES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");

/** A fresh one-use send number: 16 random bytes in hex, the shape the shared book's judge accepts. */
const envioNuevo = () => randomBytes(16).toString("hex");

/**
 * What this ledger links: `gastos` and `pagos`, each a Map from `linea_hash` to its row. Empty without the tables.
 * @returns {{gastos: Map<string, object>, pagos: Map<string, object>}}
 */
export function leerPuente(db) {
  const leer = (tabla) => (tablaExiste(db, tabla) ? db.prepare(`SELECT * FROM ${tabla}`).all() : []);
  return {
    gastos: new Map(leer("puente_gasto").map((r) => [r.linea_hash, { ...r }])),
    pagos: new Map(leer("puente_pago").map((r) => [r.linea_hash, { ...r }])),
  };
}

/**
 * The same record keyed by the statement transaction each row is, for the advisor's reading (asesor/disco.mjs), whose rows
 * carry the transaction id and never the row's hash. Empty without the tables.
 * @returns {{gastos: Map<number, object>, pagos: Map<number, object>}}
 */
export function puentePorTransaccion(db) {
  const leer = (tabla) => (tablaExiste(db, tabla)
    ? db.prepare(`SELECT t.id AS transaccion_id, p.* FROM transaccion t JOIN ${tabla} p ON p.linea_hash = t.linea_hash`).all() : []);
  return {
    gastos: new Map(leer("puente_gasto").map(({ transaccion_id, ...r }) => [transaccion_id, r])),
    pagos: new Map(leer("puente_pago").map(({ transaccion_id, ...r }) => [transaccion_id, r])),
  };
}

/**
 * Runs `f(db)` on this household's ledger opened for writing, with the schema brought up to date first. The caller
 * already holds the household's write lock (the app takes it for every route that saves).
 */
export function conLibroPropio(rutaDb, f) {
  const db = openLedger(rutaDb);
  try {
    exigirEscrituraSegura(db, "puente", { rechazar: true });
    migrate(db, MIGRACIONES);
    return f(db);
  } finally { db.close(); }
}

/**
 * The expense row of `linea_hash` about to be sent: the one already waiting («enviando», so a tap cut short sends the
 * same number again and the book saves it once), or a new one. A row the book already answered is returned as it is.
 */
export function reservarGasto(db, { linea_hash, libro, destino, centavos, en }) {
  const previo = db.prepare("SELECT * FROM puente_gasto WHERE linea_hash = ?").get(linea_hash);
  if (previo) return { ...previo };
  const envio = envioNuevo();
  db.prepare("INSERT INTO puente_gasto (linea_hash, libro, destino, centavos, estado, envio, en) VALUES (?, ?, ?, ?, 'enviando', ?, ?)")
    .run(linea_hash, libro, destino, centavos, envio, en);
  return { ...db.prepare("SELECT * FROM puente_gasto WHERE linea_hash = ?").get(linea_hash) };
}

/** The book's answer for an expense: its number, the administrator's share and its state there. */
export function guardarRespuestaDeGasto(db, linea_hash, { gasto_id, parte, estado, en }) {
  db.prepare("UPDATE puente_gasto SET gasto_id = ?, parte = ?, estado = ?, en = ? WHERE linea_hash = ?").run(gasto_id, parte, estado, en, linea_hash);
}

/** Like `reservarGasto`, for an incoming transfer answered «Sí, es su pago». */
export function reservarPago(db, { linea_hash, libro, centavos, en }) {
  const previo = db.prepare("SELECT * FROM puente_pago WHERE linea_hash = ?").get(linea_hash);
  if (previo) return { ...previo };
  db.prepare("INSERT INTO puente_pago (linea_hash, libro, centavos, estado, envio, en) VALUES (?, ?, ?, 'enviando', ?, ?)")
    .run(linea_hash, libro, centavos, envioNuevo(), en);
  return { ...db.prepare("SELECT * FROM puente_pago WHERE linea_hash = ?").get(linea_hash) };
}

export function guardarPagoConfirmado(db, linea_hash, { pago_id, en }) {
  db.prepare("UPDATE puente_pago SET pago_id = ?, estado = 'confirmado', en = ? WHERE linea_hash = ?").run(pago_id, en, linea_hash);
}

/** «No es su pago»: decided here, sent nowhere. A row already waiting or decided keeps its state (the table refuses). */
export function guardarNoEsPago(db, { linea_hash, libro, centavos, en }) {
  db.prepare("INSERT INTO puente_pago (linea_hash, libro, centavos, estado, en) VALUES (?, ?, ?, 'no-es', ?)").run(linea_hash, libro, centavos, en);
}
