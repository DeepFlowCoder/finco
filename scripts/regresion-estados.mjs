#!/usr/bin/env node
// regresion-estados — el riel: cada estado real, una vez que cuadra, deja un EXTRACT CANÓNICO
// bendecido, y en cada corrida se re-extrae y se compara. Un extract que cambia sin que nadie
// lo pida = ROJO, ANTES de que el dato malo entre al ledger (SPEC-F2§B1).
//
// EXTRAE POR EL MISMO CAMINO QUE LA INGESTA: extraerPaginas + extraerMovimientos + perfil. Un
// runner que extrae distinto no prueba nada.
//
// Lo BENDECIDO vive en data/regresion/<institucion>/<periodo>.json — dentro de data/,
// gitignored, local-only. El repo NUNCA trackea un extract (ahí van cifras). La salida de este
// CLI es leak-safe por construcción: archivo, conteos, ordinales, nombres de campo, shas.
//
// Uso:
//   node scripts/regresion-estados.mjs                 (corre: compara TODO lo bendecido)
//   node scripts/regresion-estados.mjs --bendecir      (bendice SOLO lo que no tiene esperado)
//   node scripts/regresion-estados.mjs --rebendecir --file <ruta> --motivo "…"   (pisa UNO, con huella)
//   [--perfil <id>] [--corte DD] [--mes-inicio YYYY-MM] [--raiz <ruta>]
//
// Exit: 0 todo verde · 1 divergencia o sin-bendecir · 2 uso · 3 extractor ausente.

import { readdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join, relative, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { extraerPaginas } from "./lib/extraer-paginas.mjs";
import { extraerMovimientos } from "./lib/pdf-estado.mjs";
import { resolverPerfil } from "./lib/perfil-de-artefacto.mjs";
import { sha256 } from "./lib/custodia.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import {
  construirExtracto, serializar, comparar, reporteDivergencia,
  rutaEsperado, validarBendicion, entradaBendicion, exitDeCorrida,
} from "./lib/regresion-estados.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ_DEFAULT = join(HERE, "..");
const BOOLEANAS = new Set(["bendecir", "rebendecir"]);
// LISTA BLANCA de banderas: lo que no está acá se RECHAZA nombrado (exit 2). Antes se guardaba
// sin usarse y la corrida seguía como si la bandera hubiera hecho algo.
const BANDERAS = new Set(["corte", "file", "mes-inicio", "motivo", "perfil", "raiz", ...BOOLEANAS]);
const args = parseArgsCLI("regresion-estados", process.argv.slice(2), BOOLEANAS, BANDERAS);

const raiz = args.raiz || RAIZ_DEFAULT;
const dirEstados = rutaHogar(join("data", "estados_cuenta"), raiz);
const baseRegresion = rutaHogar(join("data", "regresion"), raiz);
const HOY = hoyLocal();

if (!existsSync(dirEstados)) { console.error(`regresion-estados: no encuentro ${relative(raiz, dirEstados)}`); process.exit(2); }

// P1 — el perfil YA NO es un flag global del árbol: se resuelve POR ARTEFACTO dentro de
// extraerArchivo, por la MISMA función que la ingesta (lib/perfil-de-artefacto.mjs). En la
// corrida que camina TODO el árbol, `--perfil` se IGNORA a propósito (cada archivo lo decide su
// carpeta); sólo aplica como override de un --file puntual en --rebendecir.
// El aviso NO cambia comportamiento: sólo corta la memoria muscular de `--rebendecir --perfil amex`
// / `--perfil amex` global — antes se descartaba en silencio y parecía que hacía algo.
if (args.perfil && !args.file) {
  console.error(`regresion-estados: ⚠ --perfil '${args.perfil}' IGNORADO — sin --file, cada archivo resuelve su perfil por su carpeta (P1). --perfil sólo aplica como override de un --file puntual (--rebendecir).`);
}
const opcExtraccion = { periodo: null, mesInicio: args["mes-inicio"], corte: args.corte != null ? Number(args.corte) : undefined };

// --- caminar el árbol de estados (excluye _bandeja: sin clasificar, sin institución) ---
const bandejaDir = join(dirEstados, "_bandeja");
function caminar(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) caminar(p, acc);
    else if (e.isFile() && e.name.toLowerCase().endsWith(".pdf")) acc.push(p);
  }
  return acc;
}
const archivos = caminar(dirEstados).filter((p) => !p.startsWith(bandejaDir));

// Extrae un archivo por el MISMO camino que la ingesta. Devuelve
// { estado, obtenido?, institucion, periodo, sha, ruta } donde estado ∈
// {extraible, sin-periodo, imagen, no-extraible, extractor-ausente}.
function extraerArchivo(ruta, override) {
  const institucion = relative(dirEstados, dirname(ruta)) || "(raiz)";
  const periodo = periodoDesdeNombre(basename(ruta));
  const sha = sha256(readFileSync(ruta));
  const base = { institucion, periodo, sha, archivo: basename(ruta), rutaAbs: ruta };
  if (!periodo) return { ...base, estado: "sin-periodo" };
  // P1 — el perfil se DERIVA de la institución del archivo (su carpeta), por la misma función
  // que la ingesta. `institucion` (la ruta relativa completa, p.ej. "amex/Amex2") sigue siendo
  // la CLAVE de bendición; sólo el perfil sale de su primer segmento. `override` sólo en --file.
  let perfil;
  try {
    ({ perfil } = resolverPerfil({ institucion, override }));
  } catch (e) {
    return { ...base, estado: "no-extraible", motivo: e.codigo || "perfil-desconocido" };
  }
  let paginas;
  try {
    paginas = extraerPaginas(ruta, { ocr: false });
  } catch (e) {
    if (e.codigo === "pdftotext-ausente" || e.codigo === "ocr-ausente") return { ...base, estado: "extractor-ausente" };
    if (e.codigo === "sin-capa-de-texto") return { ...base, estado: "imagen" }; // Santander: fuera de F2
    return { ...base, estado: "no-extraible", motivo: e.codigo || "extraccion" };
  }
  const r = extraerMovimientos(paginas, { ...opcExtraccion, periodo, perfil });
  if (!r.ok) return { ...base, estado: "no-extraible", motivo: r.errores.map((x) => x.motivo).join(",") };
  const obtenido = construirExtracto({ institucion, periodo, formato: "pdf", origen_sha256: sha }, r.filas);
  return { ...base, estado: "extraible", obtenido };
}

// ─── modo REBENDECIR: pisa UN esperado, exige --file y --motivo, deja huella ───────────────
if (args.rebendecir) {
  const val = validarBendicion({ existeEsperado: true, rebendecir: true, file: args.file, motivo: args.motivo });
  if (!val.ok) {
    console.error(`regresion-estados: RECHAZADO — [${val.motivo}] rebendecir exige --file <ruta> y --motivo "…". Cero cambios.`);
    process.exit(2);
  }
  if (!existsSync(args.file)) { console.error(`regresion-estados: archivo no existe: ${args.file}`); process.exit(2); }
  const ex = extraerArchivo(args.file, args.perfil); // --perfil override SÓLO acá (--file puntual)
  if (ex.estado === "extractor-ausente") { console.error("regresion-estados: ABORTA — [pdftotext-ausente] brew install poppler"); process.exit(3); }
  if (ex.estado !== "extraible") { console.error(`regresion-estados: RECHAZADO — [${ex.estado}${ex.motivo ? `:${ex.motivo}` : ""}] no hay extract fresco que bendecir. Cero cambios.`); process.exit(1); }
  tomarHogarParaEscribir([baseRegresion], "regresion-estados.rebendecir", "regresion-estados");
  const ruta = rutaEsperado(baseRegresion, ex.institucion, ex.periodo);
  const shaViejo = existsSync(ruta) ? (JSON.parse(readFileSync(ruta, "utf8")).origen_sha256 ?? null) : null;
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, serializar(ex.obtenido));
  appendFileSync(join(baseRegresion, "bendiciones.log"), entradaBendicion({ fecha: HOY, archivo: ex.archivo, shaViejo, shaNuevo: ex.sha, motivo: args.motivo }));
  console.log(`regresion-estados: REBENDECIDO — ${ex.institucion} ${ex.periodo} (${ex.archivo}) · sha ${String(shaViejo).slice(0, 8)}…→${ex.sha.slice(0, 8)}… · motivo="${args.motivo}"`);
  console.log("  (huella append-only en data/regresion/bendiciones.log)");
  process.exit(0);
}

// ─── recorrer todos los archivos una vez ───────────────────────────────────────────────────
const extraidos = archivos.map((ruta) => extraerArchivo(ruta)); // sin override: cada uno por su carpeta
if (extraidos.some((e) => e.estado === "extractor-ausente")) {
  console.error("regresion-estados: ABORTA — [pdftotext-ausente] no puedo re-extraer nada.");
  console.error("  brew install poppler   (binario local; sin red en runtime)");
  process.exit(3);
}
// Solo los INGERIBLES (texto, con periodo) entran al riel. Imagen (Santander) queda fuera de F2.
const ingeribles = extraidos.filter((e) => e.estado === "extraible" || e.estado === "no-extraible");

// ─── modo BENDECIR: escribe SOLO donde no hay esperado ─────────────────────────────────────
if (args.bendecir) {
  tomarHogarParaEscribir([baseRegresion], "regresion-estados.bendecir", "regresion-estados");
  let bendecidos = 0, yaTenian = 0, noExtraibles = 0;
  for (const e of ingeribles) {
    const ruta = rutaEsperado(baseRegresion, e.institucion, e.periodo);
    if (existsSync(ruta)) { yaTenian++; continue; } // no se pisa: eso es --rebendecir
    if (e.estado !== "extraible") { noExtraibles++; console.error(`  · no-bendecible ${e.institucion} ${e.periodo} [${e.motivo}] — el extract no cuadra; diagnostica antes de bendecir`); continue; }
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, serializar(e.obtenido));
    bendecidos++;
    console.log(`  ✓ bendecido ${e.institucion} ${e.periodo} (${e.archivo}) · filas=${e.obtenido.filas.length}`);
  }
  console.log(`regresion-estados --bendecir: bendecidos=${bendecidos} · ya-tenían=${yaTenian} · no-bendecibles=${noExtraibles}`);
  console.log("  (bendecir NO pisa: re-bendecir un archivo con esperado exige --rebendecir --file --motivo)");
  process.exit(noExtraibles > 0 ? 1 : 0);
}

// ─── modo CORRER (default): compara todo lo bendecido contra extracción fresca ──────────────
if (ingeribles.length === 0) {
  console.log("regresion-estados: no hay estados de texto bajo data/estados_cuenta/ para comparar.");
  process.exit(0);
}
const resultados = [];
let verdes = 0, divergentes = 0, sinBendecir = 0;
for (const e of ingeribles) {
  const ruta = rutaEsperado(baseRegresion, e.institucion, e.periodo);
  if (!existsSync(ruta)) {
    resultados.push({ estado: "sin-bendecir" });
    sinBendecir++;
    console.error(`  ⚠ sin-bendecir ${e.institucion} ${e.periodo} (${e.archivo}) — ciego ≠ verde; bendícelo con --bendecir`);
    continue;
  }
  if (e.estado !== "extraible") {
    // tenía esperado pero YA no extrae: es la regresión más grave (el extract se rompió)
    resultados.push({ estado: "divergencia" });
    divergentes++;
    console.error(`regresion-estados: DIVERGENCIA — ${e.institucion} ${e.periodo} (${e.archivo}): el extract dejó de producirse [${e.motivo}]`);
    continue;
  }
  const esperado = JSON.parse(readFileSync(ruta, "utf8"));
  const cmp = comparar(esperado, e.obtenido);
  if (cmp.ok) {
    resultados.push({ estado: "verde" });
    verdes++;
  } else {
    resultados.push({ estado: "divergencia" });
    divergentes++;
    for (const l of reporteDivergencia(cmp, { archivo: e.archivo, institucion: e.institucion, periodo: e.periodo })) console.error(l);
  }
}
const exit = exitDeCorrida(resultados);
console.log(`\nregresion-estados: ${verdes} verde(s) · ${divergentes} divergencia(s) · ${sinBendecir} sin-bendecir`);
console.log(exit === 0 ? "  ✓ todo lo bendecido re-extrae idéntico." : "  ✗ hay regresiones o archivos ciegos: revisa antes de ingerir nada nuevo.");
process.exit(exit);
