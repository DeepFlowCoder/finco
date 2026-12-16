// boda-ledger-disco — el armado IMPURO, una sola vez, de lo que `boda-ledger.mjs` juzga: lee la
// taxonomía, el store de overrides y los movimientos del ledger. Lo comparten `boda.mjs --estado` y
// `compromisos.mjs`; dos copias de este armado terminarían leyendo dos stores distintos.
//
// SÓLO LEE. Un store o una taxonomía ilegible NO cae a «cero pagos»: se devuelve con motivo, para que
// la superficie diga que no pudo medir en vez de afirmar que no hay pagos.

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tablaExiste } from "./ledger.mjs";
import { normalizarStore } from "./reclasificacion.mjs";
import { pagosDeBodaEnLedger } from "./boda-ledger.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const STORE_DEFAULT = "data/reclasificaciones.json";
export const TAXONOMIA_DEFAULT = join(RAIZ, "taxonomy.json");

/** @returns {{ok, motivo, pagos, contradichos}} (la forma de `pagosDeBodaEnLedger`) */
export function pagosDeBodaDesdeDisco(db, { storePath = rutaHogar(STORE_DEFAULT), taxPath = TAXONOMIA_DEFAULT } = {}) {
  let tax;
  try { tax = JSON.parse(readFileSync(taxPath, "utf8")); } catch { return { ok: false, motivo: "taxonomia-ilegible", pagos: [], contradichos: 0 }; }
  let store = { version: 1, overrides: [] };
  if (existsSync(storePath)) {
    try { store = normalizarStore(JSON.parse(readFileSync(storePath, "utf8"))); } catch { return { ok: false, motivo: "store-ilegible", pagos: [], contradichos: 0 }; }
  }
  if (!tablaExiste(db, "transaccion")) return { ok: false, motivo: "sin-transacciones", pagos: [], contradichos: 0 };
  const movimientos = db.prepare("SELECT fecha, linea_hash, monto_centavos FROM transaccion").all();
  return pagosDeBodaEnLedger({ tax, store, movimientos });
}
