// ingesta-adaptador — adaptadores por banco → esquema canónico del ledger (SPEC-finanzas§ingesta).
//
// `§ingesta` (línea 5) ya anticipa: "define UN esquema canónico ... al que los adaptadores por
// banco mapean después". El canónico (`fecha,descripcion,cargo,abono[,saldo]`, split naïve) se
// QUEDA como está para CSVs canónicos. Un adaptador es el dueño del PARSER REAL (RFC-4180) y del
// MAPEO de un export real → filas canónicas. Función pura → node-testable, sin red.
//
// INVARIANTES FAIL-CLOSED (lo más importante — un fix parcial fallaría ABIERTO, ingiriendo
// fragmentos como transacciones y reportando éxito, peor que el rechazo actual):
//   1. Todo registro tiene EXACTAMENTE el nº de columnas del header, o se OMITE con motivo.
//   2. `filas + errores + omitidos === registros de entrada` (reconciliación de conteo). Si no
//      cuadra → `ok:false` (no se ingiere).
//   3. Cualquier error de campo (fecha/desc/importe) → RECHAZO del estado entero (fail-closed
//      canónico): el costo de un falso rechazo es fricción; el de un ledger con basura, corrupción.
//
// LEAK-SAFE: errores/omitidos = {fila, motivo}, nunca el valor. `meta` = solo conteos.

import { parseCsv } from "./csv-parse.mjs";
import { parseAmountToCentavos } from "./ingesta.mjs";

/** Normaliza una clave de header: sin acentos, minúsculas, espacios colapsados. */
export function normalizarClave(s) {
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita diacríticos (Descripción → Descripcion)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// Meses por abreviatura de 3 letras. El shape real es `DD mmm YYYY`. La corrida real destapó
// que el export es de locale INGLÉS (usa `jan`/`apr`, no `ene`/`abr`), así que se aceptan AMBOS
// idiomas — es/en — para robustez ante la config de idioma de la cuenta.
const MESES = {
  // español
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
  // inglés (los que difieren del español)
  jan: 1, apr: 4, aug: 8, dec: 12,
};

/**
 * `DD mmm YYYY` (mes textual español, p.ej. "19 Jul 2026") → `YYYY-MM-DD`, o null si no parsea.
 * Acepta el mes con/sin punto y en cualquier caso. También ISO directo (por robustez).
 */
export function fechaTextualAISO(s) {
  const t = String(s).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t; // ya ISO
  const m = /^(\d{1,2})\s+([A-Za-zÀ-ÿ]{3,4})\.?\s+(\d{4})$/.exec(t);
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = MESES[normalizarClave(m[2]).slice(0, 3)];
  const anio = Number(m[3]);
  if (!mes || dia < 1 || dia > 31) return null;
  return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

// Registro de adaptadores por id. Cada uno declara el mapeo canónico y qué descarta.
const ADAPTADORES = {
  // Export de ACTIVIDAD de tarjeta de crédito (es-MX). 15 columnas; sin saldo corrido.
  "tarjeta-actividad": {
    // canónico ← header real (normalizado)
    fecha: "fecha",
    descripcion: "descripcion",
    importe: "importe", // 1 columna FIRMADA (no cargo/abono)
    // Convención de signo (DECISIÓN D-sign, revisable por el titular contra la semántica del estado):
    //   Importe (+) = cargo/compra → ledger monto (−);  Importe (−) = abono/pago → ledger (+).
    signo: -1,
    // Columnas extra: qué se DESCARTA y por qué (decisión explícita, GO §B):
    //   'Titular de la Tarjeta' → dato de §titularidad, pero la tabla `transaccion` no tiene
    //      columna por-titular; su hogar es `tarjeta.participante_id` (modelo onboarding). Descarta.
    //   'Cuenta', 'Referencia' → identificadores sensibles; provenance vive a nivel estado_cuenta. Descarta.
    //   'Monto en moneda extranjera' + 'Tipo de Cambio' → cláusula FX futura (GO: no forzar). Descarta.
    //   'Dirección'/'Población'/'Código postal'/'País'/'Información Adicional'/'Aparece como'/
    //      'Fecha de Compra' → fuera del modelo canónico. Descarta.
  },
};

export function adaptadoresDisponibles() {
  return Object.keys(ADAPTADORES);
}

/**
 * Adapta un CSV real (por id de adaptador) al esquema canónico del ledger.
 * @returns {{ok:boolean, filas:Array, errores:Array<{fila,motivo}>, omitidas:Array<{fila,motivo}>,
 *            meta:{adaptador:string, registros:number, columnas:number, reconciliado:boolean}}}
 */
export function adaptar(text, adaptadorId) {
  const cfg = ADAPTADORES[adaptadorId];
  const meta = { adaptador: adaptadorId, registros: 0, columnas: 0, reconciliado: false };
  if (!cfg) return { ok: false, filas: [], errores: [{ fila: 0, motivo: "adaptador-desconocido" }], omitidas: [], meta };

  const registros = parseCsv(text);
  if (registros.length === 0) return { ok: false, filas: [], errores: [{ fila: 0, motivo: "archivo-vacio" }], omitidas: [], meta };

  const header = registros[0].map(normalizarClave);
  const nCols = header.length;
  meta.columnas = nCols;
  const iFecha = header.indexOf(cfg.fecha);
  const iDesc = header.indexOf(cfg.descripcion);
  const iImporte = header.indexOf(cfg.importe);
  if (iFecha < 0 || iDesc < 0 || iImporte < 0) {
    return { ok: false, filas: [], errores: [{ fila: 0, motivo: "columnas-requeridas-ausentes" }], omitidas: [], meta };
  }

  // Registros de datos: descarta filas totalmente vacías (blancos de fin de archivo).
  const dataRecs = registros.slice(1).filter((r) => r.some((c) => c.trim() !== ""));
  meta.registros = dataRecs.length;

  const filas = [];
  const errores = [];
  const omitidas = [];
  for (let r = 0; r < dataRecs.length; r++) {
    const rec = dataRecs[r];
    const fila = r + 2; // 1-based sobre registros (header = 1)
    // INVARIANTE 1: nº de columnas exacto o se OMITE (no se ingiere un fragmento).
    if (rec.length !== nCols) { omitidas.push({ fila, motivo: "columnas-inconsistentes" }); continue; }
    const fechaISO = fechaTextualAISO(rec[iFecha]);
    if (!fechaISO) { errores.push({ fila, motivo: "fecha-invalida" }); continue; }
    const desc = String(rec[iDesc] ?? "").trim().replace(/\s+/g, " ");
    if (desc === "") { errores.push({ fila, motivo: "descripcion-ausente" }); continue; }
    const importe = parseAmountToCentavos(rec[iImporte]);
    if (importe == null) { errores.push({ fila, motivo: "importe-invalido" }); continue; }
    filas.push({ fecha: fechaISO, descripcion: desc, monto_centavos: cfg.signo * importe, moneda: "MXN", saldo_centavos: null });
  }

  // INVARIANTE 2: reconciliación de conteo. Cada registro cae en filas | errores | omitidas.
  meta.reconciliado = filas.length + errores.length + omitidas.length === dataRecs.length;
  // INVARIANTE 3: cualquier error de campo rechaza el estado entero (fail-closed).
  const ok = meta.reconciliado && errores.length === 0 && filas.length > 0;
  return { ok, filas, errores, omitidas, meta };
}
