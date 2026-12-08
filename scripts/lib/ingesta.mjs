// ingesta — normalizador puro de estados de cuenta CSV → filas de ledger
// (SPEC-finanzas§ingesta). Funciones puras → node-testables.
//
// ALCANCE Fase 1: CSV. Define UN esquema canónico de estado (cabecera
// `fecha,descripcion,cargo,abono[,saldo]`) al que los adaptadores por banco
// mapean después. PDF NO se normaliza aún (custodia lo acepta; el normalizador
// PDF es Fase 1+). Ver decisión de diseño en receipts/0004.
//
// LEAK RULE (regla de hierro, heredada del gate): los errores cargan
// FILA + CATEGORÍA-de-motivo, NUNCA el valor crudo (ni un monto, ni un número de
// cuenta). El normalizador jamás imprime la cifra que rechaza.
//
// FAIL-CLOSED (FC decisión 6): columnas requeridas ausentes, fecha inválida,
// cargo Y abono simultáneos, o monto ausente ⇒ el estado se RECHAZA entero
// (`ok:false`). El costo de un falso rechazo es fricción; el de ingerir basura,
// corromper el ledger.

import { createHash } from "node:crypto";

const REQ_MIN = ["fecha", "descripcion"]; // + al menos uno de cargo/abono

/** Monto (string) → centavos enteros, o null si no parseable. Acepta `1,234.56`. */
export function parseAmountToCentavos(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (s === "") return null;
  if (!/^-?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

function esFechaISO(s) {
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s);
}

// CSV naïve suficiente para el esquema canónico (sin comas citadas). Salta líneas
// vacías y comentarios `#` (preámbulo que algunos exports bancarios traen).
function filasCrudas(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
}

/**
 * Normaliza un estado CSV a filas de ledger. Devuelve un resultado LEAK-SAFE:
 * nunca incluye el valor crudo de un campo rechazado, sólo `{fila, motivo}`.
 *
 * @returns {{ok:boolean, filas:Array, errores:Array<{fila:number,motivo:string}>,
 *            omitidas:Array<{fila:number,motivo:string}>}}
 */
export function normalizeEstadoCsv(text) {
  const errores = [];
  const omitidas = [];
  const filas = [];

  const lineas = filasCrudas(text);
  if (lineas.length === 0) {
    return { ok: false, filas, errores: [{ fila: 0, motivo: "archivo-vacio" }], omitidas };
  }

  const cols = lineas[0].split(",").map((c) => c.trim().toLowerCase());
  const idx = (name) => cols.indexOf(name);
  const faltanMin = REQ_MIN.filter((c) => !cols.includes(c));
  const tieneMonto = cols.includes("cargo") || cols.includes("abono");
  if (faltanMin.length > 0 || !tieneMonto) {
    return { ok: false, filas, errores: [{ fila: 0, motivo: "columnas-requeridas-ausentes" }], omitidas };
  }

  const iFecha = idx("fecha");
  const iDesc = idx("descripcion");
  const iCargo = idx("cargo");
  const iAbono = idx("abono");
  const iSaldo = idx("saldo");

  for (let r = 1; r < lineas.length; r++) {
    const fila = r + 1; // número de línea 1-based sobre las líneas no-comentario
    const cells = lineas[r].split(",").map((c) => c.trim());
    const fecha = cells[iFecha] ?? "";
    const descripcion = cells[iDesc] ?? "";
    const cargo = iCargo >= 0 ? parseAmountToCentavos(cells[iCargo]) : null;
    const abono = iAbono >= 0 ? parseAmountToCentavos(cells[iAbono]) : null;
    const saldo = iSaldo >= 0 ? parseAmountToCentavos(cells[iSaldo]) : null;
    const cargoRaw = iCargo >= 0 ? (cells[iCargo] ?? "").trim() : "";
    const abonoRaw = iAbono >= 0 ? (cells[iAbono] ?? "").trim() : "";

    if (!esFechaISO(fecha)) {
      errores.push({ fila, motivo: "fecha-invalida" });
      continue;
    }
    if (descripcion === "") {
      errores.push({ fila, motivo: "descripcion-ausente" });
      continue;
    }
    if (cargo != null && abono != null) {
      errores.push({ fila, motivo: "cargo-y-abono-simultaneos" });
      continue;
    }
    if (cargo == null && abono == null) {
      // Sin movimiento: si trae saldo, es marcador de saldo (se omite, no es error).
      if (saldo != null && cargoRaw === "" && abonoRaw === "") {
        omitidas.push({ fila, motivo: "saldo-sin-movimiento" });
      } else {
        errores.push({ fila, motivo: "monto-ausente" });
      }
      continue;
    }
    const monto_centavos = cargo != null ? -cargo : abono;
    filas.push({ fecha, descripcion, monto_centavos, moneda: "MXN", saldo_centavos: saldo });
  }

  const ok = errores.length === 0 && filas.length > 0;
  return { ok, filas, errores, omitidas };
}

/**
 * Hash de idempotencia de una fila. Incluye el ORDINAL (índice del registro en el archivo,
 * determinista) — así dos movimientos idénticos en (fecha+desc+monto) NO colapsan (RESERVA 1 de
 * FC-027), pero re-ingerir el MISMO archivo (mismos ordinales) sigue siendo idempotente.
 */
export function lineHash(origenSha, fila, ordinal) {
  return createHash("sha256")
    .update(`${origenSha}|${ordinal}|${fila.fecha}|${fila.descripcion}|${fila.monto_centavos}`)
    .digest("hex");
}
