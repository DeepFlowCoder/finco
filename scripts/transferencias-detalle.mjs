#!/usr/bin/env node
// transferencias-detalle — RELLENA el detalle de las transferencias de los estados YA
// ingeridos (migración 0043, recibo 0327; las ENTRADAS, 0044 y recibo 0332), sin re-ingerir nada: relee cada PDF de `santander-débito`
// en SÓLO LECTURA, lo casa con su estado por la huella (sha256), lee los renglones que el banco
// imprime debajo de cada transferencia (a dónde fue una salida, de quién vino una entrada) y los
// ata a SU movimiento del libro por (fecha,
// descripción, importe). La descripción y el `linea_hash` del libro no se tocan.
//
// Uso (el atajo es `sh ops/transferencias.sh rellenar [ya]`):
//   node scripts/transferencias-detalle.mjs [--escribir] [--db <ledger.sqlite>] [--raiz <estados>]
//
// DRY-RUN por default: abre el libro en sólo lectura y dice, por carpeta, cuántos estados hay,
// cuántos tienen su PDF, cuántas salidas traen detalle en el papel, cuántas casan con su movimiento
// y qué datos traen. `--escribir` migra y escribe; idempotente (no duplica, no pisa lo que la
// ingesta ya guardó).
//
// SE LEE COMO LEE LA INGESTA: con capa de texto, el texto; un PDF de IMAGEN, por OCR con el dpi, las
// regiones y la segmentación que declara el perfil. Si la lectura de base deja salidas sin casar y
// el perfil declara un refuerzo del detalle (`refuerzoDetalleOcr`), se intenta también esa lectura:
// un estado que entró por el refuerzo sólo casa con ella.
//
// LEAK-SAFE: carpetas y conteos. Nunca un banco, una terminación, un beneficiario, un concepto, un
// monto, una descripción ni un nombre de archivo.
//
// Exit: 0 = ok · 1 = el libro no se pudo abrir · 2 = uso · 3 = falta una herramienta (poppler, tesseract).

import { parseArgsCLI } from "./lib/cli-args.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  openLedger, abrirLedgerLectura, migrate, exigirEscrituraSegura,
  estadosParaDetalleDeTransferencia, movimientosDelEstado, insertDetallesDeTransferencia,
} from "./lib/ledger.mjs";
import { pdfsPorHuella } from "./lib/terminaciones-disco.mjs";
import { extraerPaginas, LANG_OCR, MOTOR_DEFAULT } from "./lib/extraer-paginas.mjs";
import { extraerMovimientos } from "./lib/pdf-estado.mjs";
import {
  resolverPerfil, dpiOcrDeArtefacto, lecturaOcrDeArtefacto, sinTrazosDeArtefacto, psmOcrDeArtefacto,
  refuerzoDetalleOcrDeArtefacto,
} from "./lib/perfil-de-artefacto.mjs";
import { detallesParaFilas, casarConElLibro, conteoPorCampo, PERFIL_CON_DETALLE } from "./lib/transferencia-detalle.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const NOMBRE = "transferencias-detalle";
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");
const BOOLEANAS = new Set(["escribir"]);
const BANDERAS = new Set(["db", "raiz", ...BOOLEANAS]);
const args = parseArgsCLI(NOMBRE, process.argv.slice(2), BOOLEANAS, BANDERAS);
if (args._.length) {
  console.error(`${NOMBRE}: uso: [--escribir] [--db <ruta>] [--raiz <estados>]`);
  process.exit(2);
}
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const raiz = args.raiz || rutaHogar("data/estados_cuenta");

// Las herramientas que faltan ABORTAN (exit 3): sin ellas no se lee ningún estado, y un «0 casadas»
// diría que no hay detalle cuando lo que no hay es lector.
const ABORTAN = new Set(["pdftotext-ausente", "ocr-ausente", "ocr-idioma-ausente", "motor-desconocido",
  "motor-sin-ocr", "sin-trazos-sin-ocr"]);

/** La lectura de base de un PDF, como la de la ingesta: texto si lo trae; si es imagen, OCR del perfil. */
function lecturaDeBase(ruta, institucion) {
  try {
    return { paginas: extraerPaginas(ruta, { ocr: false }), lectura: "texto" };
  } catch (e) {
    if (e.codigo !== "sin-capa-de-texto") throw e;
  }
  const sel = { institucion };
  const lect = lecturaOcrDeArtefacto(sel);
  const psm = lect ? null : psmOcrDeArtefacto(sel);
  return {
    paginas: extraerPaginas(ruta, {
      ocr: true, lang: LANG_OCR, dpi: dpiOcrDeArtefacto(sel) || undefined, motor: MOTOR_DEFAULT,
      sinTrazos: sinTrazosDeArtefacto(sel),
      ...(lect ? { lectura: lect.fondo, regiones: lect.regiones } : {}),
      ...(psm ? { lectura: { psm } } : {}),
    }),
    lectura: "ocr",
  };
}

/** La lectura del REFUERZO que declara el perfil (la segunda lectura de la ingesta), o null. */
function lecturaDeRefuerzo(ruta, institucion) {
  const r = refuerzoDetalleOcrDeArtefacto({ institucion });
  if (!r) return null;
  // ⚠ `?? undefined`, como en la ingesta: un refuerzo sin dpi es «el default», y `dpi: null` aborta.
  return { paginas: extraerPaginas(ruta, { ocr: true, lang: LANG_OCR, dpi: r.dpi ?? undefined, motor: r.motor }), lectura: "ocr" };
}

/** Lo que una lectura casa contra el libro: los detalles atados a un `linea_hash` y cuántos traía el papel. */
function casarLectura(l, perfil, periodo, libro) {
  const r = extraerMovimientos(l.paginas, { perfil, periodo });
  if (!r.ok) return { ok: false, en_papel: 0, casados: [], ambiguos: 0 };
  const d = detallesParaFilas(l.paginas, r.filas, { perfil });
  if (!d.ok) return { ok: false, en_papel: 0, casados: [], ambiguos: 0 };
  const c = casarConElLibro(d.pares, r.filas, libro);
  return { ok: true, en_papel: d.pares.length, casados: c.casados.map((x) => ({ ...x, lectura: l.lectura })), ambiguos: c.ambiguos };
}

let db;
try {
  if (args.escribir) {
    tomarHogarParaEscribir([dbPath], "transferencias-detalle", NOMBRE);
    db = openLedger(dbPath);
    exigirEscrituraSegura(db, NOMBRE);
    migrate(db, MIGRATIONS);
  } else {
    db = abrirLedgerLectura(dbPath);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const carpetaVacia = () => ({
  estados: 0, con_pdf: 0, texto: 0, ocr: 0, no_leidos: 0, en_papel: 0, casadas: 0, salidas: 0, entradas: 0, ambiguas: 0, ya: 0, nuevas: 0, detalles: [],
});

let codigo = 0;
try {
  const pdfs = pdfsPorHuella(raiz);
  const porCarpeta = new Map();
  let otras = 0;
  for (const e of estadosParaDetalleDeTransferencia(db)) {
    let perfil;
    try { ({ perfil } = resolverPerfil({ institucion: e.institucion })); } catch { perfil = null; }
    if (perfil?.id !== PERFIL_CON_DETALLE) { otras += 1; continue; }
    const c = porCarpeta.get(e.institucion) ?? carpetaVacia();
    porCarpeta.set(e.institucion, c);
    c.estados += 1;
    if (e.detalles > 0) c.ya += 1;
    const ruta = pdfs.get(e.origen_sha256);
    if (!ruta) continue;
    c.con_pdf += 1;
    const libro = movimientosDelEstado(db, e.id);
    let base;
    try {
      base = lecturaDeBase(ruta, e.institucion);
    } catch (err) {
      if (ABORTAN.has(err.codigo)) {
        console.error(`${NOMBRE}: ABORTA — [${err.codigo}] sin esa herramienta no se lee ningún estado.`);
        codigo = 3;
        break;
      }
      c.no_leidos += 1;
      continue;
    }
    c[base.lectura] += 1;
    const b = casarLectura(base, perfil, e.periodo, libro);
    const casados = new Map(b.casados.map((x) => [x.linea_hash, x]));
    let ambiguas = b.ambiguos;
    // El refuerzo: sólo si la base no casó todo lo que el papel trae (o no se pudo extraer).
    if (base.lectura === "ocr" && (!b.ok || casados.size < b.en_papel)) {
      try {
        const ref = lecturaDeRefuerzo(ruta, e.institucion);
        if (ref) {
          const x = casarLectura(ref, perfil, e.periodo, libro);
          for (const k of x.casados) if (!casados.has(k.linea_hash)) casados.set(k.linea_hash, k);
          if (!b.ok) ambiguas = x.ambiguos;
        }
      } catch { /* el refuerzo es una oportunidad: si no corre, la base es lo que hay */ }
    }
    if (!b.ok && casados.size === 0) { c.no_leidos += 1; continue; }
    c.en_papel += Math.max(b.en_papel, casados.size);
    c.casadas += casados.size;
    for (const x of casados.values()) c[x.lado === "entrada" ? "entradas" : "salidas"] += 1;
    c.ambiguas += ambiguas;
    c.detalles.push(...[...casados.values()].map((x) => x.detalle));
    if (args.escribir) {
      for (const lectura of ["texto", "ocr"]) {
        const lote = [...casados.values()].filter((x) => x.lectura === lectura).map((x) => ({ linea_hash: x.linea_hash, ...x.detalle, lado: x.lado }));
        c.nuevas += insertDetallesDeTransferencia(db, e.id, lote, { fuente: "relleno", lectura });
      }
    }
  }

  console.log(`${NOMBRE}: ${args.escribir ? "ESCRITO" : "DRY-RUN (nada se escribe)"}`);
  if (!porCarpeta.size) console.log(`  ninguna carpeta de '${PERFIL_CON_DETALLE}' en el libro`);
  for (const [carpeta, c] of [...porCarpeta].sort(([a], [b]) => a.localeCompare(b))) {
    const k = conteoPorCampo(c.detalles);
    console.log(`  ${carpeta}`);
    console.log(`    estados ${c.estados} · con PDF ${c.con_pdf} · texto ${c.texto} · OCR ${c.ocr}`);
    if (c.no_leidos) console.log(`    ⚠ no leídos: ${c.no_leidos}`);
    console.log(`    transferencias con detalle en el papel: ${c.en_papel}`);
    console.log(`      casadas con su movimiento: ${c.casadas} (salidas ${c.salidas} · entradas ${c.entradas})`);
    const sinCasar = c.en_papel - c.casadas;
    if (sinCasar > 0) console.log(`      sin casar: ${sinCasar}${c.ambiguas ? ` (${c.ambiguas} ambiguas)` : ""}`);
    console.log(`      con banco ${k.banco} · cuenta ${k.terminacion} · beneficiario ${k.beneficiario}`);
    console.log(`      con concepto ${k.concepto} · con rastreo ${k.con_rastreo}`);
    console.log(`    estados que ya tenían detalle: ${c.ya}`);
    if (args.escribir) console.log(`    filas nuevas: ${c.nuevas}`);
  }
  if (otras) console.log(`  (${otras} estado(s) de otros perfiles: sin detalle que leer)`);
  console.log("  (sólo conteos: el detalle vive en el libro y no se imprime)");
} finally {
  db.close();
}
process.exit(codigo);
