// oraculo-csv — SPEC-F2§B6: el CSV de actividad del emisor como ORÁCULO DE VERIFICACIÓN.
//
// Es la primera fuente INDEPENDIENTE del PDF (dos caminos del mismo emisor al mismo hecho).
// NO se ingiere: cero escrituras al ledger, cero aserciones, cero dedup. Sólo cruza el extract
// clasificado de un estado contra el CSV recortado a su ciclo, con UNICIDAD ESTRICTA (lección Q3,
// ya dos veces pagada: un match por monto+fecha sin unicidad es ruido; un candidato con >1
// contraparte es `colision`, jamás `match`).
//
// LEAK-SAFE POR CONSTRUCCIÓN: monto, fecha y descripción se usan ADENTRO; la salida es SOLO
// conteos y direcciones por archivo. Ni un token con forma de monto/fecha/descripción sale.
//
// Convención del CSV (medida en disco, radiografía §B6): `Importe` cargo = POSITIVO, crédito =
// NEGATIVO (opuesta al extract, cuyo cargo es −1 y crédito +1). El cruce usa |monto|+fecha.

import { readFileSync } from "node:fs";
import { parseCsv } from "./csv-parse.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

// Ruta canónica de la allowlist local (gitignored). La llena el titular con los valores EXACTOS de la
// columna `Cuenta` de SU export (titular + adicionales). Formato: JSON válido — un array pelón
// `["v1","v2"]`, un objeto `{ "cuentas": ["v1","v2"] }`, o el MAPA `{ "cuentas": { "v1": "amex",
// "v2": "amex/Amex2" } }` que además dice a qué carpeta va cada tarjeta (lo exige la actividad
// provisional cuando hay más de una). Valores opacos: se comparan, jamás se imprimen.
export const RUTA_ALLOWLIST = "config/oraculo-cuentas.json";

/**
 * Parsea/valida el texto de la allowlist. FAIL-CLOSED: JSON malformado, forma inesperada, o lista
 * vacía ⇒ { ok:false, motivo } (el llamador la trata como sin-allowlist ⇒ NO-VERIFICABLE).
 * LEAK-SAFE: nunca devuelve ni imprime los valores en un error — solo la forma/el motivo.
 */
export function parseAllowlistCuentas(text) {
  let j;
  try { j = JSON.parse(text); } catch { return { ok: false, motivo: "json-malformado" }; }
  const mapa = j && !Array.isArray(j) && j.cuentas && typeof j.cuentas === "object" && !Array.isArray(j.cuentas)
    ? j.cuentas : null;
  const cuentas = Array.isArray(j) ? j : (j && Array.isArray(j.cuentas) ? j.cuentas : (mapa ? Object.keys(mapa) : null));
  if (!cuentas) return { ok: false, motivo: "forma-inesperada" }; // ni array pelón, ni {cuentas:[]}, ni {cuentas:{}}
  if (!cuentas.every((x) => typeof x === "string" && x.trim() !== "")) return { ok: false, motivo: "valores-no-string-o-vacios" };
  if (cuentas.length === 0) return { ok: false, motivo: "allowlist-vacia" };
  if (!mapa) return { ok: true, cuentas };
  // El destino es una CARPETA (`amex`, `amex/Amex2`): texto no vacío, sin espacios en los bordes.
  if (!Object.values(mapa).every((x) => typeof x === "string" && x.trim() !== "" && x === x.trim())) {
    return { ok: false, motivo: "carpeta-no-string-o-vacia" };
  }
  return { ok: true, cuentas, institucionDe: { ...mapa } };
}

/** Lee la allowlist del disco. Archivo ausente o ilegible ⇒ fail-closed { ok:false, motivo }. */
export function cargarAllowlistCuentas(ruta = RUTA_ALLOWLIST) {
  let text;
  try { text = readFileSync(rutaHogar(ruta), "utf8"); } catch { return { ok: false, motivo: "archivo-ausente" }; }
  return parseAllowlistCuentas(text);
}

// El CSV imprime la fecha como "DD Mon YYYY" con mes ABREVIADO EN INGLÉS (medido: jan/feb/…/aug).
// El orden lexicográfico de ese texto MIENTE ("apr" < "jan"): se parsea SIEMPRE a ISO.
const MESES = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };

// Cobertura DECLARADA del archivo (radiografía §B6, metadata del archivo — no una fila).
export const CSV_COBERTURA = { desde: "2026-01-03", hasta: "2026-08-05" };

/** "DD Mon YYYY" (mes inglés, con/sin punto) → "YYYY-MM-DD", o null. */
export function fechaCsvISO(raw) {
  const m = /^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const mes = MESES[m[2].slice(0, 3).toLowerCase()];
  if (!mes) return null;
  const dia = Number(m[1]);
  if (dia < 1 || dia > 31) return null;
  return `${m[3]}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** "Importe" textual → centavos enteros con signo, o null. */
export function importeCsvCentavos(raw) {
  let s = String(raw ?? "").trim().replace(/[$\s]/g, "");
  let neg = false;
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  if (s.endsWith("-")) { neg = true; s = s.slice(0, -1); }
  s = s.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return neg ? -c : c;
}

/** Ciclo del estado para `corte` (día corte+1 del mes anterior → día corte del periodo). */
export function cicloDelPeriodo(periodo, corte) {
  const mm = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(periodo || ""));
  if (!mm || !Number.isInteger(corte) || corte < 1 || corte > 28) return null;
  const Y = Number(mm[1]), M = Number(mm[2]);
  let py = Y, pm = M - 1;
  if (pm === 0) { pm = 12; py -= 1; }
  const hasta = `${Y}-${String(M).padStart(2, "0")}-${String(corte).padStart(2, "0")}`;
  const desde = `${py}-${String(pm).padStart(2, "0")}-${String(corte + 1).padStart(2, "0")}`;
  return { desde, hasta };
}

/**
 * Cruza el extract de un estado contra el CSV, recortado al ciclo. UNICIDAD ESTRICTA.
 * @param {{filas:Array<{fecha:string,monto_centavos:number}>}} extract  salida de extraerMovimientos
 * @param {string[][]} filasCSV  salida de parseCsv (registros crudos; fila 0 = encabezados)
 * @param {{periodo:string, corte:number}} opts
 * @returns {object}  { verificable, motivo?, ciclo?, csv_total, csv_creditos, capturados,
 *                      matches_unicos, sin_contraparte_csv, sin_contraparte_extract, colisiones }
 *   — SOLO conteos y direcciones. Leak-safe.
 */
export function cruzarConOraculo(extract, filasCSV, { periodo, corte, allowlist } = {}) {
  const ciclo = cicloDelPeriodo(periodo, corte);
  if (!ciclo) return { verificable: false, motivo: "periodo-o-corte-invalido" };

  // Cobertura: el ciclo COMPLETO debe caer dentro de lo que el archivo cubre. Un ciclo parcial
  // o fuera ⇒ NO-VERIFICABLE explícito — jamás un cruce parcial silencioso que "cuadre".
  if (ciclo.desde < CSV_COBERTURA.desde || ciclo.hasta > CSV_COBERTURA.hasta) {
    return { verificable: false, motivo: "ciclo-no-cubierto", ciclo };
  }

  const header = filasCSV[0] || [];
  const iFecha = header.indexOf("Fecha");
  const iImporte = header.indexOf("Importe");
  if (iFecha < 0 || iImporte < 0) return { verificable: false, motivo: "csv-sin-columnas" };

  // SPEC-F2§B6 (enmienda allowlist) — el export es MULTI-TARJETA de una sola cuenta (titular +
  // adicionales, que SÍ facturan al estado). Un valor de `Cuenta` FUERA de la allowlist declarada
  // (config local del dueño) ⇒ NO-VERIFICABLE explícito: así un export futuro que mezcle otra
  // cuenta (p. ej. Amex2) no entra en silencio. La allowlist es dato local opaco: se compara,
  // JAMÁS se imprime (salida = solo conteos). Sin columna `Cuenta` ⇒ no aplica (fixtures sintéticas).
  const iCuenta = header.indexOf("Cuenta");
  let cuentas_en_csv;
  if (iCuenta >= 0) {
    const permitidas = new Set(allowlist || []);
    const vistas = new Set();
    let desconocidas = 0;
    for (const r of filasCSV.slice(1)) {
      const iso = fechaCsvISO(r[iFecha]);
      if (!iso || iso < ciclo.desde || iso > ciclo.hasta) continue;
      const cuenta = String(r[iCuenta] ?? "").trim();
      if (cuenta === "" || vistas.has(cuenta)) continue;
      vistas.add(cuenta);
      if (!permitidas.has(cuenta)) desconocidas += 1;
    }
    cuentas_en_csv = vistas.size;
    if (desconocidas > 0) {
      return { verificable: false, motivo: "cuentas-desconocidas", ciclo, cuentas_en_csv, cuentas_desconocidas: desconocidas };
    }
  }

  // CSV recortado al ciclo: parse tipado, clave (fecha|abs-centavos), crédito = Importe < 0.
  const csvKeys = new Map(); // key → count
  let csv_total = 0, csv_creditos = 0;
  for (const r of filasCSV.slice(1)) {
    const iso = fechaCsvISO(r[iFecha]);
    if (!iso || iso < ciclo.desde || iso > ciclo.hasta) continue;
    const cent = importeCsvCentavos(r[iImporte]);
    if (cent === null) continue;
    csv_total += 1;
    if (cent < 0) csv_creditos += 1;
    const key = `${iso}|${Math.abs(cent)}`;
    csvKeys.set(key, (csvKeys.get(key) || 0) + 1);
  }

  // Extract capturado: clave (fecha|abs-centavos).
  const extKeys = new Map();
  const filas = (extract && extract.filas) || [];
  for (const f of filas) {
    const key = `${f.fecha}|${Math.abs(f.monto_centavos)}`;
    extKeys.set(key, (extKeys.get(key) || 0) + 1);
  }

  let matches_unicos = 0, colisiones = 0, sin_contraparte_csv = 0, sin_contraparte_extract = 0;
  const claves = new Set([...csvKeys.keys(), ...extKeys.keys()]);
  for (const k of claves) {
    const a = csvKeys.get(k) || 0; // en el CSV
    const b = extKeys.get(k) || 0; // en el extract
    if (a === 1 && b === 1) matches_unicos += 1;
    else if (a >= 1 && b >= 1) colisiones += 1;            // >1 de un lado ⇒ colisión, jamás match
    else if (a >= 1 && b === 0) sin_contraparte_extract += a; // el CSV lo tiene, el extract no (crédito perdido)
    else if (a === 0 && b >= 1) sin_contraparte_csv += b;     // el extract lo tiene, el CSV no
  }

  return {
    verificable: true, ciclo,
    csv_total, csv_creditos, capturados: filas.length,
    matches_unicos, sin_contraparte_csv, sin_contraparte_extract, colisiones,
    ...(cuentas_en_csv != null ? { cuentas_en_csv } : {}),
  };
}

/** Fecha del export usada sólo como llave opaca del cruce. AMEX imprime `DD Mon YYYY`; el
 * export BBVA sintético (y el adaptador normalizado) ya entrega ISO. Ninguna fecha viaja a la
 * salida. */
export function fechaDeOraculo(raw) {
  const s = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return fechaCsvISO(s);
}

/**
 * SPEC-F2§B6 para BBVA — localiza un residuo contra el PIE sin firmar ni ingerir nada.
 *
 * Recibe el veredicto del CUADRE real: no vuelve a calcularlo, no lee tolerancias y no cambia su
 * resultado. Sobre el mismo cruce estricto de §B6 (fecha + |importe|, unicidad en LOS DOS lados),
 * pregunta si hay UNA sola fila o UN solo par confirmado por la fuente independiente cuya suma
 * sea exactamente el residuo. Cero o más de una explicación ⇒ se niega; "suma" no es identidad.
 *
 * El techo de dos filas es la forma medida del caso BBVA 2026-04. No se generaliza a buscar
 * combinaciones arbitrarias: eso convertiría coincidencias combinatorias en diagnóstico. La
 * salida es leak-safe: conteos y posiciones ordinales, nunca fechas, textos ni importes.
 */
export function localizarResiduoContraPie(extract, filasCSV, cuadre) {
  if (!cuadre?.verificable || cuadre.ok !== false || !Number.isInteger(cuadre.delta_centavos)) {
    return { verificable: false, motivo: "cuadre-sin-residuo" };
  }
  const header = filasCSV?.[0] || [];
  const iFecha = header.indexOf("Fecha");
  const iImporte = header.indexOf("Importe");
  if (iFecha < 0 || iImporte < 0) return { verificable: false, motivo: "csv-sin-columnas" };

  const csvKeys = new Map();
  for (const r of filasCSV.slice(1)) {
    const fecha = fechaDeOraculo(r[iFecha]);
    const centavos = importeCsvCentavos(r[iImporte]);
    if (!fecha || centavos === null) continue;
    const key = `${fecha}|${Math.abs(centavos)}`;
    csvKeys.set(key, (csvKeys.get(key) || 0) + 1);
  }

  const filas = extract?.filas || [];
  const extKeys = new Map();
  for (const f of filas) {
    const key = `${f.fecha}|${Math.abs(f.monto_centavos)}`;
    extKeys.set(key, (extKeys.get(key) || 0) + 1);
  }

  const candidatos = [];
  filas.forEach((f, i) => {
    const key = `${f.fecha}|${Math.abs(f.monto_centavos)}`;
    if (csvKeys.get(key) === 1 && extKeys.get(key) === 1) {
      candidatos.push({ posicion: i + 1, monto: f.monto_centavos });
    }
  });

  const soluciones = [];
  for (let i = 0; i < candidatos.length; i++) {
    if (candidatos[i].monto === cuadre.delta_centavos) soluciones.push([candidatos[i]]);
    for (let j = i + 1; j < candidatos.length; j++) {
      if (candidatos[i].monto + candidatos[j].monto === cuadre.delta_centavos) {
        soluciones.push([candidatos[i], candidatos[j]]);
      }
    }
  }
  if (soluciones.length !== 1) {
    return {
      verificable: true,
      localizado: false,
      motivo: soluciones.length === 0 ? "residuo-sin-contraparte" : "residuo-ambiguo",
      candidatos_unicos: candidatos.length,
      explicaciones: soluciones.length,
    };
  }
  const unica = soluciones[0];
  return {
    verificable: true,
    localizado: true,
    veredicto: "cuadra",
    filas_localizadas: unica.length,
    posiciones: unica.map((x) => x.posicion),
    candidatos_unicos: candidatos.length,
  };
}
