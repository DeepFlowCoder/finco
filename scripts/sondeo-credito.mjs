#!/usr/bin/env node
// sondeo-credito — LAS CUATRO MEDICIONES del recibo 0146 §4 sobre estados de santander-crédito.
//
// El recibo 0146 cierra así: «hasta que alguna de esas cuatro se mida, cualquier cambio a la
// captura de este perfil es ADIVINAR». Este es el instrumento que las mide. NO arregla nada: no
// toca la captura, la segmentación, el perfil ni el cuadre — los CONSULTA y los cuenta.
//
// Uso (el atajo corto es `sh ops/dev/sondeo.sh`, que entra en tu terminal):
//   node scripts/sondeo-credito.mjs --dir data/estados_cuenta/santander/likeu --ocr
//   node scripts/sondeo-credito.mjs --file <estado.pdf> --institucion santander/likeu --ocr
//
// SÓLO LECTURA. No ingiere, no escribe en el ledger, no mueve un archivo, no abre una base de
// datos. Lee PDFs y cuenta.
//
// LEAK-SAFE POR CONSTRUCCIÓN, no por disciplina. Salen CONTEOS, POSICIONES (`p2:7`),
// COORDENADAS, FORMAS de token (el vocabulario cerrado de `formaToken`) y literales de nuestro
// propio código. NO puede salir un importe, una descripción, un folio, una fecha de fila, un
// nombre ni un RFC — ni con una bandera, ni en un modo de depuración, ni en un mensaje de error:
// el censo que arma `lib/sondeo-credito.mjs` no tiene dónde ponerlos. Lo que no se puede
// contestar sin mirar contenido NO se contesta y se dice por qué.
//
// NI SIQUIERA EL NOMBRE DEL ARCHIVO. Cada estado se rotula con su PERIODO (`YYYY-MM`, derivado
// del nombre por `periodoDesdeNombre`) y nada más. Un periodo es el mes del documento, no la
// fecha de una fila; una ruta, en cambio, lleva el nombre de la carpeta del capitán.
//
// SE LEE COMO LEE LA INGESTA, o no se mide nada útil. El dpi, las regiones y la capa de trazos
// salen del MISMO sitio del que los saca `ingesta-pdf`: el perfil del artefacto. Medir a 300 dpi
// un perfil que se ingiere a 450 sería contar filas de una lectura que nadie corre.
//
// Exit: 0 = ok · 1 = ningún estado se pudo sondear · 2 = uso · 3 = falta una herramienta.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, basename, relative, resolve, sep } from "node:path";
import { extraerPaginas, LANG_OCR, MOTORES, MOTOR_DEFAULT } from "./lib/extraer-paginas.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import {
  resolverPerfil, dpiOcrDeArtefacto, lecturaOcrDeArtefacto, sinTrazosDeArtefacto, rayasDeArtefacto,
  psmOcrDeArtefacto,
} from "./lib/perfil-de-artefacto.mjs";
import {
  sondearEstado, agregarSondeos, lineasDeSondeo, lineasDeAgregado, PERFIL_SONDEABLE,
} from "./lib/sondeo-credito.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA obligatoria (AGENTS.md). Una bandera que el parser se traga cae al default y
// devuelve exit 0 con una salida de aspecto normal: el instrumento mintiendo en la dirección
// que tranquiliza. Lo que no está acá se RECHAZA nombrado.
const BANDERAS = new Set(["dir", "file", "institucion", "perfil", "ocr", "lang", "dpi", "motor", "raiz", "psm"]);

function parseArgs(argv) {
  const out = { file: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ocr") out.ocr = true;
    else if (a === "--file") out.file.push(argv[++i]);
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) {
        console.error(`sondeo-credito: ${mensajeBanderaDesconocida(a, BANDERAS)}`);
        process.exit(2);
      }
      out[a.slice(2)] = argv[++i];
    } else { console.error(`sondeo-credito: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

// ── qué archivos ────────────────────────────────────────────────────────────────────────────
let archivos = [];
if (args.dir) {
  if (!existsSync(args.dir) || !statSync(args.dir).isDirectory()) {
    console.error(`sondeo-credito: no es una carpeta: ${args.dir}`);
    process.exit(2);
  }
  archivos = readdirSync(args.dir)
    .filter((f) => f.toLowerCase().endsWith(".pdf")).sort()
    .map((f) => join(args.dir, f));
} else {
  archivos = args.file;
}
if (!archivos.length) {
  console.error("sondeo-credito: uso: --dir <carpeta de estados> [--ocr]");
  console.error("                     --file <estado.pdf> --institucion <ruta bajo estados_cuenta> [--ocr]");
  console.error(`  Sólo sondea el perfil '${PERFIL_SONDEABLE}'. Las cuatro preguntas son suyas (recibo 0146 §4).`);
  process.exit(2);
}
for (const f of archivos) {
  if (!existsSync(f)) { console.error(`sondeo-credito: archivo no existe: ${f}`); process.exit(2); }
}

// ── LA INSTITUCIÓN: la ruta relativa bajo data/estados_cuenta, que es lo que decide el perfil ──
// Se DERIVA de la carpeta y se IMPRIME. Un perfil elegido en silencio es el defecto de siempre:
// medir con el lector equivocado devuelve cuatro números con forma de respuesta.
function institucionDerivada() {
  if (args.institucion) return args.institucion;
  const raiz = resolve(rutaHogar("data/estados_cuenta", args.raiz || process.cwd()));
  const base = args.dir ? resolve(args.dir) : resolve(archivos[0], "..");
  const rel = relative(raiz, base);
  if (!rel || rel.startsWith("..")) return null;
  return rel.split(sep).join("/");
}
const institucion = institucionDerivada();
if (!institucion && !args.perfil) {
  console.error("sondeo-credito: ABORTA — [institucion-no-derivable] la carpeta no cuelga de data/estados_cuenta/.");
  console.error("  Pasa --institucion <ruta relativa> (p.ej. santander/likeu). El perfil NO se adivina:");
  console.error("  sondear con el lector equivocado devuelve cuatro números con forma de respuesta.");
  process.exit(2);
}

let resuelto;
try {
  resuelto = resolverPerfil({ institucion: institucion || "", override: args.perfil });
} catch (e) {
  console.error(`sondeo-credito: ABORTA — [${e.codigo || "perfil"}] ${e.message}`);
  process.exit(2);
}
const perfil = resuelto.perfil;

console.log(`sondeo-credito — las cuatro mediciones del recibo 0146 §4`);
console.log(`  institucion=${institucion ?? "—"}  perfil=${resuelto.perfilId} (via ${resuelto.via})  estados=${archivos.length}`);
if (resuelto.perfilId !== PERFIL_SONDEABLE) {
  console.error(`sondeo-credito: ABORTA — [perfil-fuera-de-alcance] este instrumento sólo sondea '${PERFIL_SONDEABLE}'.`);
  console.error("  Las cuatro preguntas son de ESE perfil: su pie, su silueta, su alcance. Correrlas sobre");
  console.error("  otro emisor devolvería conteos sobre un lector que no es el que se está diagnosticando.");
  console.error("  Ampliar el alcance es una MEDICIÓN nueva, no una bandera.");
  process.exit(2);
}

// ── CÓMO SE LEE: exactamente como lo lee la ingesta ──────────────────────────────────────────
const motor = args.motor || MOTOR_DEFAULT;
if (!MOTORES.has(motor)) {
  console.error(`sondeo-credito: ABORTA — [motor-desconocido] motor '${motor}' (${[...MOTORES].join(" | ")})`);
  process.exit(3);
}
const dpiDelPerfil = args.ocr ? dpiOcrDeArtefacto({ institucion, override: args.perfil }) : null;
const dpiEfectivo = Number(args.dpi) || dpiDelPerfil || undefined;
const lecturaDelPerfil = args.ocr ? lecturaOcrDeArtefacto({ institucion, override: args.perfil }) : null;
const usaRegiones = motor === MOTOR_DEFAULT && lecturaDelPerfil;
// `--psm N` es una bandera de MEDICIÓN (recibo 0208, Parte A): lee el FONDO con otra segmentación
// para decidir con números si se declara por artefacto. Sólo tiene sentido con --ocr, y se DICE en
// la línea de lectura: una medición que calla sus condiciones no se puede comparar con otra.
// Sin bandera, el fondo es el que el artefacto DECLARA (`psmOcrPorProducto`, la quinta hermana):
// el sondeo mide lo que la ingesta lee, o no mide nada útil.
const psmDeclarado = args.ocr && !usaRegiones
  ? psmOcrDeArtefacto({ institucion, override: args.perfil }) : null;
const psmCandidato = args.psm ? String(args.psm) : null;
if (psmCandidato && !args.ocr) {
  console.error("sondeo-credito: ABORTA — [psm-sin-ocr] --psm segmenta el RÁSTER: necesita --ocr.");
  process.exit(2);
}
const psmFondo = psmCandidato || psmDeclarado;
const sinTrazos = !!args.ocr && sinTrazosDeArtefacto({ institucion, override: args.perfil });
// SPEC-F2§B11-GEO — la capa VECTORIAL. No cuelga de `--ocr`: se lee del archivo, no del ráster.
const conRayas = rayasDeArtefacto({ institucion, override: args.perfil });
if (args.ocr) {
  console.log(`  lectura: OCR motor=${motor}${dpiEfectivo ? ` dpi=${dpiEfectivo}` : ""}` +
    `${usaRegiones ? ` lecturas=${1 + lecturaDelPerfil.regiones.length}` : ""}${sinTrazos ? " sin-trazos" : ""}` +
    `${psmFondo ? ` psm=${psmFondo}${psmCandidato ? " (MEDICIÓN: el fondo NO es el declarado)" : " (declarado por el artefacto)"}` : ""}`);
  console.log("  lo que se cuenta es UNA LECTURA del estado, no el estado: un dígito mal leído se ve acá igual que en la ingesta.");
} else {
  // NO se afirma que estos PDFs sean imágenes: eso es un hecho de los archivos del capitán, y
  // quien lo MIDE es `ops/dev/sondeo.sh`. Acá se dice la consecuencia, que es lo que se sabe.
  console.log("  lectura: capa de texto (sin --ocr). Si estos PDFs son de imagen, no habrá nada que contar.");
}
// La geometría se anuncia APARTE del OCR porque no depende de él: la capa vectorial se lee del
// archivo. Es la única evidencia de este instrumento que ninguna lectura puede dañar.
console.log(conRayas
  ? "  geometría: SÍ — el bloque (f) lee la capa VECTORIAL, que no pasa por el OCR."
  : "  geometría: no (el perfil no declara `rayasDeTabla`) — el bloque (f) no se contesta.");

function leer(f) {
  try {
    return extraerPaginas(f, {
      ocr: !!args.ocr, lang: args.lang || LANG_OCR, dpi: dpiEfectivo, motor, sinTrazos,
      rayas: conRayas,
      ...(usaRegiones ? { lectura: lecturaDelPerfil.fondo, regiones: lecturaDelPerfil.regiones } : {}),
      ...(psmFondo ? { lectura: { psm: psmFondo } } : {}),
    });
  } catch (e) {
    const abortan = ["pdftotext-ausente", "ocr-ausente", "ocr-idioma-ausente", "motor-desconocido",
      "motor-sin-ocr", "vision-ausente", "vision-compilacion-fallo", "vision-idioma-desconocido",
      "sin-trazos-sin-ocr"];
    return { error: e.codigo || "extraccion", aborta: abortan.includes(e.codigo) };
  }
}

// ── LA ETIQUETA: el PERIODO y nada más ───────────────────────────────────────────────────────
// Nunca la ruta ni el nombre del archivo. Dos archivos del mismo mes se distinguen con un
// ordinal (`2026-05#2`), que es una posición, no un nombre.
const usados = new Map();
function etiquetaDe(f) {
  const p = periodoDesdeNombre(basename(f)) || "sin-periodo";
  const n = (usados.get(p) || 0) + 1;
  usados.set(p, n);
  return n === 1 ? p : `${p}#${n}`;
}

const censos = [];
let abortoDuro = null;
for (const f of archivos) {
  const etiqueta = etiquetaDe(f);
  const paginas = leer(f);
  if (paginas?.error) {
    console.log(`\n${etiqueta}  NO LEÍDO — [${paginas.error}]`);
    if (paginas.aborta) abortoDuro = paginas.error;
    censos.push({ ok: false, motivo: paginas.error });
    continue;
  }
  const censo = sondearEstado(paginas, { perfil });
  censos.push(censo);
  console.log("");
  for (const l of lineasDeSondeo(censo, etiqueta)) console.log(l);
}

const sondeados = censos.filter((c) => c && c.ok).length;
console.log("");
for (const l of lineasDeAgregado(agregarSondeos(censos))) console.log(l);

console.log("");
console.log("  Este instrumento MIDE: no cambia la captura, la segmentación, el perfil ni el cuadre.");
console.log("  Un conteo en cero es una MEDICIÓN («se miró y no hay»); un ⚠ de los de arriba es CEGUERA");
console.log("  («no se pudo mirar»). No son lo mismo y por eso salen con nombres distintos.");
if (!args.ocr) {
  console.log("  ⚠ corriste SIN --ocr. Si estos PDFs son de imagen, ningún cero de arriba es evidencia.");
}
console.log("  (sólo conteos, posiciones y formas — este modo no puede imprimir un monto ni una descripción)");

if (abortoDuro) process.exit(3);
process.exit(sondeados ? 0 : 1);
