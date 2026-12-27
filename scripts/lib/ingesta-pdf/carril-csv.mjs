// @ts-check
// ingesta-pdf/carril-csv — the lane for a month the totals reject when the person attaches the bank's
// CSV (`--csv`): the CSV proposes amounts and the same arbiter as every other lane decides, all or
// nothing. A month that does not reconcile exactly keeps its rejection and writes nothing.

import { readFileSync } from "node:fs";
import { parseCsv } from "../csv-parse.mjs";
import { RUTA_ALLOWLIST, cargarAllowlistCuentas } from "../oraculo-csv.mjs";
import { verificarContraTotales } from "../pdf-estado.mjs";
import { subChequeoComposicion } from "../movimientos-composicion.mjs";
import { diagnosticoDelReporte, veredictoIngesta } from "../veredicto-explicable.mjs";
import { arbitrarPorElCuadre } from "../doble-lectura.mjs";
import { proponerDesdeCsv, glosaDeCsv } from "../csv-de-referencia.mjs";

// With `--cargar-sin-cuadrar` a CSV that does not reconcile is not the end of the road: the person may
// still decide to load the month marked, so the refusal is reported and the lane returns instead of exiting.
class CsvNoResuelve extends Error {}

/** @typedef {{ ok: false, motivo: string }} Negativa */

/** @returns {never} */
function negar(motivo, extra = "", { seguir = false } = {}) {
  const g = glosaDeCsv(motivo);
  if (seguir) {
    console.error(`ingesta-pdf: el CSV no resolvió la diferencia — [${motivo}]${g ? ` — ${g}` : ""}.${extra}`);
    throw new CsvNoResuelve(motivo);
  }
  console.error(`ingesta-pdf: RECHAZADO — [${motivo}]${g ? ` — ${g}` : ""}.${extra} NADA se corrigió, NADA se ingirió.`);
  process.exit(1);
}

export function correrCarrilCsv(entrada) {
  try { return { ...carrilCsv(entrada), csvIntentado: Boolean(entrada.args.csv) }; }
  catch (e) {
    if (!(e instanceof CsvNoResuelve)) throw e;
    const { ver, sub, diagnostico, veredicto } = entrada;
    return { ver, sub, diagnostico, veredicto, sustituciones: [], csvIntentado: true };
  }
}

function carrilCsv({ args, perfil, r, totales, ver, sub, diagnostico, veredicto }) {
  const sin = { ver, sub, diagnostico, veredicto, sustituciones: [] };
  const seguir = args["cargar-sin-cuadrar"] === true;
  if (!args.csv) return sin;
  if (args["doble-lectura"] || args["tercer-lector"] || args.reconstruir || (args.corregir || []).length) {
    console.error("ingesta-pdf: --csv no se combina con las banderas del carril §DL: cada lectura corrige por su cuenta. Cero cambios.");
    process.exit(2);
  }
  // Exact, not `ver.ok`: a difference inside `tolerancia_centavos` that §B10 cannot type is rejected too, so the CSV
  // has to be able to resolve it.
  if (!(ver.verificable && ver.delta_centavos !== 0)) {
    console.error(`ingesta-pdf: RECHAZADO — [nada-que-arbitrar] el cuadre de '${args.institucion}' ${args.periodo} ${ver.verificable ? "ya cuadra" : `no es verificable [${ver.motivo}]`}: no hay diferencia que el CSV deba resolver. Cero cambios.`);
    process.exit(1);
  }
  let filasCSV;
  try { filasCSV = parseCsv(readFileSync(args.csv, "utf8")); }
  catch { console.error("ingesta-pdf: RECHAZADO — [csv-ausente-o-invalido] el CSV no se pudo leer. Cero cambios."); process.exit(1); }

  // An allowlist that is absent does not deny: the CSV is then read whole. One that exists but does not parse does.
  const allow = cargarAllowlistCuentas(RUTA_ALLOWLIST);
  if (!allow.ok && allow.motivo !== "archivo-ausente") negar("allowlist-ilegible", "", { seguir });
  const prop = proponerDesdeCsv(r.filas, filasCSV, { cuentas: allow.ok ? allow.cuentas : undefined });
  if (!prop.ok) negar(/** @type {Negativa} */ (prop).motivo, "", { seguir });

  const arbitraje = arbitrarPorElCuadre({ filas: r.filas, propuestas: prop.propuestas, acusadas: prop.acusadas, totales });
  if (!arbitraje.resuelto) negar(arbitraje.motivo, ` (${prop.conteos.propuestas} fila(s) propuesta(s) por el CSV)`, { seguir });
  console.log(`  csv del banco: ${arbitraje.aplicadas.length} importe(s) corregido(s) contra el CSV; el mes cuadra EXACTO contra los totales del propio estado.`);
  r.filas = arbitraje.filas;
  const ver2 = verificarContraTotales(r.filas, totales, 0);
  const sub2 = subChequeoComposicion(r.filas, totales);
  const diag2 = diagnosticoDelReporte(ver2, sub2);
  return {
    ver: ver2, sub: sub2, diagnostico: diag2,
    veredicto: veredictoIngesta({ totales, verif: ver2, diagnostico: diag2, convencion: perfil.convencionSaldo, perfil: perfil.id }),
    sustituciones: arbitraje.aplicadas.map((a) => ({ ...a, acusacion: "csv-difiere" })),
  };
}
