// csv-de-referencia — the bank's own CSV for the same month as a SECOND witness for a statement the
// totals reject. It only PROPOSES amounts; the one judge stays `arbitrarPorElCuadre` (exact match
// against the totals the statement prints, both sides of the composition, all or nothing).
//
// What counts as evidence that a row is wrong: after the strict cross of §B6 (date + |amount|,
// uniqueness on both sides) removes every row both sources agree on, a date that keeps exactly ONE
// leftover row in the statement and exactly ONE in the CSV, in the same direction, says that the
// statement misread that row's amount. A date with any other count proposes nothing: "the same day"
// is not an identity when two rows could be swapped. It never adds or drops a row.
//
// PURE and LEAK-SAFE: dates, amounts and descriptions stay inside; the result carries refs, counts
// and closed reasons.

import { fechaDeOraculo, importeCsvCentavos } from "./oraculo-csv.mjs";

/** The `por` a proposal carries into the arbiter and the correction trail. */
export const POR_CSV = "csv-del-banco";

const GLOSAS_DE_CSV = {
  "csv-sin-columnas": "el CSV no trae las columnas «Fecha» e «Importe»: no se puede leer como referencia",
  "csv-sin-filas-del-mes": "el CSV no trae ningún movimiento en las fechas de este estado: no es el del mismo mes",
  "csv-no-explica-la-diferencia": "el CSV coincide fila por fila con lo leído, o no deja ningún día con una sola fila distinta de cada lado: no hay un importe que proponer",
  "csv-sin-pareja-unica": "hay filas distintas, pero ningún día tiene una sola de cada lado: elegir pareja sería adivinar",
  "sigue-sin-cuadrar": "con los importes del CSV el mes TAMPOCO cuadra contra los totales que el estado imprime: no se corrigió nada",
  "composicion-no-cuadra-por-lados": "el neto cuadra con el CSV pero un lado no cierra: dos errores que se cancelan no son un cuadre",
  "composicion-sin-total-por-lado": "el estado no da uno de los dos totales por separado: no se puede juzgar por lados",
  "cuadre-no-verificable": "el estado no imprime totales contra los que cuadrar",
  "propuesta-en-conflicto": "dos propuestas sobre la misma fila",
};

export function glosaDeCsv(motivo) {
  return GLOSAS_DE_CSV[motivo] || null;
}

/**
 * @typedef {{filas_pdf:number, filas_csv:number, coinciden:number, sin_pareja_pdf:number, sin_pareja_csv:number,
 *   propuestas:number}} ConteosCsv
 */

/**
 * @param {Array<{ref:string, fecha:string, monto_centavos:number}>} filas  the statement's rows (credit +, charge −)
 * @param {string[][]} filasCSV  `parseCsv` output; row 0 = headers. The CSV's `Importe` is charge +, credit −.
 * @param {{cuentas?:string[]}} [opts]  when given and the CSV has a `Cuenta` column, only those accounts count
 * @returns {{ok:true, propuestas:Array<{ref,centavos,por}>, acusadas:string[], conteos:ConteosCsv}
 *   | {ok:false, motivo:string, conteos?:ConteosCsv}}
 */
export function proponerDesdeCsv(filas, filasCSV, { cuentas } = {}) {
  const header = filasCSV?.[0] || [];
  const iFecha = header.indexOf("Fecha");
  const iImporte = header.indexOf("Importe");
  if (iFecha < 0 || iImporte < 0) return { ok: false, motivo: "csv-sin-columnas" };
  const iCuenta = header.indexOf("Cuenta");
  const permitidas = cuentas && iCuenta >= 0 ? new Set(cuentas) : null;

  const fechas = filas.map((f) => f.fecha).filter(Boolean).sort();
  if (!fechas.length) return { ok: false, motivo: "csv-sin-filas-del-mes" };
  const [desde, hasta] = [fechas[0], fechas[fechas.length - 1]];

  const delCsv = [];
  for (const reg of filasCSV.slice(1)) {
    if (permitidas && !permitidas.has(String(reg[iCuenta] ?? "").trim())) continue;
    const fecha = fechaDeOraculo(reg[iFecha]);
    const importe = importeCsvCentavos(reg[iImporte]);
    if (!fecha || importe === null || fecha < desde || fecha > hasta) continue;
    delCsv.push({ fecha, centavos: -importe });
  }
  if (!delCsv.length) return { ok: false, motivo: "csv-sin-filas-del-mes" };

  // Rows both sources agree on leave first, in multiset terms: two equal purchases on one day match two.
  const cuentaCsv = new Map();
  for (const c of delCsv) {
    const k = `${c.fecha}|${c.centavos}`;
    cuentaCsv.set(k, (cuentaCsv.get(k) || 0) + 1);
  }
  const sobranPdf = [];
  let coinciden = 0;
  for (const f of filas) {
    const k = `${f.fecha}|${f.monto_centavos}`;
    if (cuentaCsv.get(k) > 0) { cuentaCsv.set(k, cuentaCsv.get(k) - 1); coinciden += 1; }
    else sobranPdf.push(f);
  }
  const sobranCsv = [];
  for (const [k, n] of cuentaCsv) {
    const [fecha, c] = k.split("|");
    for (let i = 0; i < n; i++) sobranCsv.push({ fecha, centavos: Number(c) });
  }

  const porFecha = (lista) => lista.reduce((m, x) => m.set(x.fecha, [...(m.get(x.fecha) || []), x]), new Map());
  const pdfPorFecha = porFecha(sobranPdf);
  const csvPorFecha = porFecha(sobranCsv);
  const propuestas = [];
  for (const [fecha, deP] of pdfPorFecha) {
    const deC = csvPorFecha.get(fecha);
    if (deP.length !== 1 || !deC || deC.length !== 1) continue;
    if (Math.sign(deP[0].monto_centavos) !== Math.sign(deC[0].centavos)) continue;
    propuestas.push({ ref: deP[0].ref, centavos: deC[0].centavos, por: POR_CSV });
  }
  const conteos = {
    filas_pdf: filas.length, filas_csv: delCsv.length, coinciden,
    sin_pareja_pdf: sobranPdf.length - propuestas.length, sin_pareja_csv: sobranCsv.length - propuestas.length,
    propuestas: propuestas.length,
  };
  if (!propuestas.length) {
    return { ok: false, motivo: sobranPdf.length || sobranCsv.length ? "csv-sin-pareja-unica" : "csv-no-explica-la-diferencia", conteos };
  }
  return { ok: true, propuestas, acusadas: propuestas.map((p) => p.ref), conteos };
}
