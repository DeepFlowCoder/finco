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

function negar(motivo, extra = "") {
  const g = glosaDeCsv(motivo);
  console.error(`ingesta-pdf: RECHAZADO — [${motivo}]${g ? ` — ${g}` : ""}.${extra} NADA se corrigió, NADA se ingirió.`);
  process.exit(1);
}

export function correrCarrilCsv({ args, perfil, r, totales, ver, sub, diagnostico, veredicto }) {
  const sin = { ver, sub, diagnostico, veredicto, sustituciones: [] };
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
  if (!allow.ok && allow.motivo !== "archivo-ausente") negar("allowlist-ilegible");
  const prop = proponerDesdeCsv(r.filas, filasCSV, { cuentas: allow.ok ? allow.cuentas : undefined });
  if (!prop.ok) negar(prop.motivo);

  const arbitraje = arbitrarPorElCuadre({ filas: r.filas, propuestas: prop.propuestas, acusadas: prop.acusadas, totales });
  if (!arbitraje.resuelto) negar(arbitraje.motivo, ` (${prop.conteos.propuestas} fila(s) propuesta(s) por el CSV)`);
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
