#!/usr/bin/env node
// sondeo-transferencias — ¿el estado de `santander-débito` imprime el DESTINO de una transferencia en
// renglones que la ingesta tira? Lee PDFs y CUENTA. (recibo 0325; decide D4 del informe del lado
// contradicho)
//
// Uso (el atajo corto es `sh ops/dev/sondeo-transferencias.sh`, que entra en tu terminal):
//   node scripts/sondeo-transferencias.mjs --dir data/estados_cuenta/_cuentas/santander/captacion
//   node scripts/sondeo-transferencias.mjs --file <estado.pdf> --institucion <ruta> [--ocr]
//
// SÓLO LECTURA. No ingiere, no escribe en el ledger, no mueve un archivo, no abre una base de
// datos, no toca una categoría. Lee PDFs y cuenta.
//
// LEAK-SAFE POR CONSTRUCCIÓN: salen CONTEOS, motivos de este código y MÁSCARAS de renglón sobre un
// vocabulario cerrado (`lib/sondeo-transferencias.mjs`). No puede salir un importe, una
// descripción, un nombre, un banco, una cuenta ni una clave de rastreo — ni con una bandera, ni en
// un mensaje de error. NI EL NOMBRE DEL ARCHIVO: cada estado se rotula con su PERIODO.
//
// SE LEE COMO LEE LA INGESTA: el dpi, las regiones, la segmentación y la capa de trazos salen del
// perfil del artefacto, por la misma resolución que usa `ingesta-pdf`.
//
// Exit: 0 = ok · 1 = ningún estado se pudo sondear · 2 = uso · 3 = falta una herramienta.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, basename, relative, resolve, sep } from "node:path";
import { extraerPaginas, LANG_OCR, MOTORES, MOTOR_DEFAULT } from "./lib/extraer-paginas.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { extraerMovimientos } from "./lib/pdf-estado.mjs";
import {
  resolverPerfil, dpiOcrDeArtefacto, lecturaOcrDeArtefacto, sinTrazosDeArtefacto, psmOcrDeArtefacto,
} from "./lib/perfil-de-artefacto.mjs";
import {
  sondearEstado, cruceConExtractor, agregarSondeos, lineasDeSondeo, lineasDeAgregado,
  LEYENDA_POR_ESTADO, PERFIL_SONDEABLE,
} from "./lib/sondeo-transferencias.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const NOMBRE = "sondeo-transferencias";
// LISTA BLANCA obligatoria (AGENTS.md): lo que no está acá se RECHAZA nombrado.
const BANDERAS = new Set(["dir", "file", "institucion", "perfil", "ocr", "lang", "dpi", "motor", "raiz"]);

function parseArgs(argv) {
  const out = { file: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ocr") out.ocr = true;
    else if (a === "--file") out.file.push(argv[++i]);
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) {
        console.error(`${NOMBRE}: ${mensajeBanderaDesconocida(a, BANDERAS)}`);
        process.exit(2);
      }
      out[a.slice(2)] = argv[++i];
    } else { console.error(`${NOMBRE}: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

// ── qué archivos ────────────────────────────────────────────────────────────────────────────
let archivos = [];
if (args.dir) {
  if (!existsSync(args.dir) || !statSync(args.dir).isDirectory()) {
    console.error(`${NOMBRE}: no es una carpeta: ${args.dir}`);
    process.exit(2);
  }
  archivos = readdirSync(args.dir)
    .filter((f) => f.toLowerCase().endsWith(".pdf")).sort()
    .map((f) => join(args.dir, f));
} else {
  archivos = args.file;
}
if (!archivos.length) {
  console.error(`${NOMBRE}: uso: --dir <carpeta de estados> [--ocr]`);
  console.error("                            --file <estado.pdf> --institucion <ruta bajo estados_cuenta> [--ocr]");
  console.error(`  Sólo sondea el perfil '${PERFIL_SONDEABLE}' (la columna RETIRO es la salida, §A2).`);
  process.exit(2);
}
for (const f of archivos) {
  if (!existsSync(f)) { console.error(`${NOMBRE}: archivo no existe: ${f}`); process.exit(2); }
}

// ── LA INSTITUCIÓN decide el perfil: se DERIVA de la carpeta, jamás se adivina ──────────────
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
  console.error(`${NOMBRE}: ABORTA — [institucion-no-derivable] la carpeta no cuelga de data/estados_cuenta/.`);
  console.error("  Pasa --institucion <ruta relativa>. El perfil NO se adivina.");
  process.exit(2);
}

let resuelto;
try {
  resuelto = resolverPerfil({ institucion: institucion || "", override: args.perfil });
} catch (e) {
  console.error(`${NOMBRE}: ABORTA — [${e.codigo || "perfil"}] ${e.message}`);
  process.exit(2);
}
const perfil = resuelto.perfil;

console.log(`${NOMBRE} — ¿el estado imprime el destino?`);
console.log(`  perfil=${resuelto.perfilId} (via ${resuelto.via})  estados=${archivos.length}`);
if (resuelto.perfilId !== PERFIL_SONDEABLE) {
  console.error(`${NOMBRE}: ABORTA — [perfil-fuera-de-alcance] sólo sondea '${PERFIL_SONDEABLE}'.`);
  console.error("  La pregunta es de ESE lector: su columna RETIRO, su encabezado, su pie.");
  console.error("  Ampliar el alcance es una MEDICIÓN nueva, no una bandera.");
  process.exit(2);
}

// ── CÓMO SE LEE: exactamente como lo lee la ingesta ──────────────────────────────────────────
const motor = args.motor || MOTOR_DEFAULT;
if (!MOTORES.has(motor)) {
  console.error(`${NOMBRE}: ABORTA — [motor-desconocido] motor '${motor}' (${[...MOTORES].join(" | ")})`);
  process.exit(3);
}
const sel = { institucion, override: args.perfil };
const dpiDelPerfil = args.ocr ? dpiOcrDeArtefacto(sel) : null;
const dpiEfectivo = Number(args.dpi) || dpiDelPerfil || undefined;
const lecturaDelPerfil = args.ocr ? lecturaOcrDeArtefacto(sel) : null;
const usaRegiones = motor === MOTOR_DEFAULT && lecturaDelPerfil;
const psm = args.ocr && !usaRegiones && motor === MOTOR_DEFAULT ? psmOcrDeArtefacto(sel) : null;
const sinTrazos = !!args.ocr && sinTrazosDeArtefacto(sel);
console.log(args.ocr
  ? `  lectura: OCR motor=${motor}${dpiEfectivo ? ` dpi=${dpiEfectivo}` : ""}${usaRegiones ? ` lecturas=${1 + lecturaDelPerfil.regiones.length}` : ""}`
  : "  lectura: capa de texto (sin --ocr)");

function leer(f) {
  try {
    return extraerPaginas(f, {
      ocr: !!args.ocr, lang: args.lang || LANG_OCR, dpi: dpiEfectivo, motor, sinTrazos,
      ...(usaRegiones ? { lectura: lecturaDelPerfil.fondo, regiones: lecturaDelPerfil.regiones } : {}),
      ...(psm ? { lectura: { psm } } : {}),
    });
  } catch (e) {
    const abortan = ["pdftotext-ausente", "ocr-ausente", "ocr-idioma-ausente", "motor-desconocido",
      "motor-sin-ocr", "vision-ausente", "vision-compilacion-fallo", "vision-idioma-desconocido",
      "sin-trazos-sin-ocr"];
    return { error: e.codigo || "extraccion", aborta: abortan.includes(e.codigo) };
  }
}

// ── LA ETIQUETA: el PERIODO y nada más (dos del mismo mes: un ordinal, que es una posición) ──
const usados = new Map();
function etiquetaDe(f) {
  const p = periodoDesdeNombre(basename(f)) || "sin-periodo";
  const n = (usados.get(p) || 0) + 1;
  usados.set(p, n);
  return n === 1 ? p : `${p}#${n}`;
}

console.log("");
console.log(`  ${LEYENDA_POR_ESTADO}`);
const censos = [];
let abortoDuro = null;
for (const f of archivos) {
  const etiqueta = etiquetaDe(f);
  const paginas = leer(f);
  if (paginas?.error) {
    console.log(`${etiqueta}  NO LEÍDO [${paginas.error}]`);
    if (paginas.aborta) abortoDuro = paginas.error;
    censos.push({ ok: false, motivo: paginas.error });
    continue;
  }
  const censo = sondearEstado(paginas, { perfil });
  if (censo.ok) censo.cruce = cruceConExtractor(censo, extraerMovimientos(paginas, { perfil }));
  censos.push(censo);
  for (const l of lineasDeSondeo(censo, etiqueta)) console.log(l);
}

console.log("");
for (const l of lineasDeAgregado(agregarSondeos(censos))) console.log(l);
console.log("");
console.log("  Sólo MIDE: no cambia el lector ni una categoría.");
if (!args.ocr) console.log("  ⚠ sin --ocr: si son PDFs de imagen, un cero no es evidencia.");
console.log("  (sólo conteos y formas: no puede imprimir un monto ni un nombre)");

if (abortoDuro) process.exit(3);
process.exit(censos.some((c) => c?.ok) ? 0 : 1);
