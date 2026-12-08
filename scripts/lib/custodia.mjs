// custodia — verificación de ingreso de estados de cuenta (SPEC-finanzas§custodia-carril).
//
// El carril `Downloads → data/estados_cuenta/` es MANUAL por el titular: el agente
// NUNCA descarga ni accede a portales bancarios. Este módulo hace la parte
// mecanizable del INGRESO: verificar formato, cotejar institución+periodo
// declarados vs detectados en el NOMBRE (metadato, jamás el contenido), y
// rechazar duplicados por hash. Funciones puras → node-testables.
//
// LEAK RULE (heredada del gate, regla de hierro): la salida carga METADATOS +
// CATEGORÍA-DE-MOTIVO, NUNCA el contenido del estado de cuenta, ni un monto, ni
// un número de cuenta. `verificarIngreso` recibe el buffer sólo para hashearlo;
// no devuelve ni imprime un solo byte de él.
//
// FAIL-CLOSED (FC decisión 6): metadato requerido ausente, formato no soportado,
// periodo declarado que contradice al detectado, o hash duplicado ⇒ RECHAZADO.
// El costo de un falso rechazo es fricción local (el titular re-declara); el de un
// ingreso ciego, corromper la bitácora.

import { createHash } from "node:crypto";
import { basename } from "node:path";

// Formatos que el sistema acepta como estado de cuenta.
const FORMATOS = new Set(["pdf", "csv"]);

/** Formato por extensión, o null si no soportado. */
export function detectFormato(filename) {
  const m = /\.([a-z0-9]+)$/i.exec(filename || "");
  const ext = m ? m[1].toLowerCase() : null;
  return FORMATOS.has(ext) ? ext : null;
}

/** sha256 hex del contenido (huella de deduplicación; un digest no es sensible). */
export function sha256(contenido) {
  return createHash("sha256").update(contenido).digest("hex");
}

/** Periodo declarado bien formado = YYYY-MM (mes 01–12). */
export function periodoValido(p) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(p || "");
}

/**
 * Periodo detectado en el NOMBRE del archivo (metadato, no contenido). Acepta
 * `YYYY-MM` o `YYYYMM`. Devuelve null si no hay señal — no se fabrica un dato
 * que no está.
 */
export function detectPeriodo(filename) {
  const a = /(?<!\d)(\d{4})-(0[1-9]|1[0-2])(?!\d)/.exec(filename || "");
  if (a) return `${a[1]}-${a[2]}`;
  const b = /(?<!\d)(\d{4})(0[1-9]|1[0-2])(?!\d)/.exec(filename || "");
  if (b) return `${b[1]}-${b[2]}`;
  return null;
}

/**
 * Parsea la bitácora append-only (`data/registro_ingreso.md`) a registros. Sólo
 * levanta filas cuya 4ª celda es un sha256 (64-hex) — así el header y el
 * separador de la tabla se saltan solos.
 * @returns {Array<{fecha,institucion,periodo,sha256,archivo,formato}>}
 */
export function parseRegistro(text) {
  const records = [];
  for (const line of (text || "").split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|")) continue;
    const cells = t.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length !== 6) continue;
    const [fecha, institucion, periodo, sha, archivo, formato] = cells;
    if (!/^[0-9a-f]{64}$/i.test(sha)) continue;
    records.push({ fecha, institucion, periodo, sha256: sha, archivo, formato });
  }
  return records;
}

/** ¿El hash ya está en la bitácora? (deduplicación). */
export function esDuplicado(sha, registro) {
  const s = String(sha).toLowerCase();
  return registro.some((r) => r.sha256.toLowerCase() === s);
}

/**
 * Verifica un ingreso candidato. Devuelve un veredicto LEAK-SAFE: `ok`, la lista
 * de `motivos` (CATEGORÍAS de rechazo, no valores), el `sha` (digest), y el
 * `record` de metadatos a registrar si pasa. NUNCA incluye el contenido.
 *
 * @param {{filename:string, contenido:Buffer|string, institucion:string,
 *          periodo:string, registro?:Array}} args
 * @returns {{ok:boolean, motivos:string[], sha:string, record:object|null}}
 */
export function verificarIngreso({ filename, contenido, institucion, periodo, registro = [] }) {
  const motivos = [];

  // 1. Metadatos requeridos (declarados por el titular al depositar).
  const inst = institucion == null ? "" : String(institucion).trim();
  const per = periodo == null ? "" : String(periodo).trim();
  if (!inst) motivos.push("institucion-ausente");
  if (!per) motivos.push("periodo-ausente");
  else if (!periodoValido(per)) motivos.push("periodo-mal-formado");

  // 2. Formato esperado.
  const formato = detectFormato(filename);
  if (!formato) motivos.push("formato-no-soportado");

  // 3. Declarado vs detectado (sólo si el nombre trae señal — no se fabrica).
  const detectado = detectPeriodo(filename);
  if (detectado && per && detectado !== per) motivos.push("periodo-declarado-vs-detectado");

  // 4. Duplicado por hash.
  const sha = sha256(contenido);
  if (esDuplicado(sha, registro)) motivos.push("duplicado-por-hash");

  const ok = motivos.length === 0;
  const record = ok
    ? { institucion: inst, periodo: per, sha256: sha, archivo: basename(filename), formato }
    : null;
  return { ok, motivos, sha, record };
}

/**
 * Línea de bitácora (markdown table row) para un record ya verificado. SÓLO
 * metadatos; la `fecha_ingreso` la estampa el llamador (mantiene la función pura).
 */
export function formatRegistroLine(record, fechaIngreso) {
  return `| ${fechaIngreso} | ${record.institucion} | ${record.periodo} | ${record.sha256} | ${record.archivo} | ${record.formato} |`;
}

/** Header de una bitácora nueva. Documenta el contrato leak-safe en el propio archivo. */
export const REGISTRO_HEADER = [
  "# registro_ingreso.md — bitácora append-only de ingresos verificados.",
  "# SPEC-finanzas§custodia-carril. SÓLO metadatos; NUNCA montos ni números de cuenta.",
  "# Vive en la clase raw-data (data/, gitignored): el nombre de un archivo bancario",
  "# puede portar un fragmento de cuenta, así que la bitácora nunca se trackea.",
  "",
  "| fecha_ingreso | institucion | periodo | sha256 | archivo | formato |",
  "|---|---|---|---|---|---|",
  "",
].join("\n");
