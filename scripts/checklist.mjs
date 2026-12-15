#!/usr/bin/env node
// checklist — "¿qué está considerado y qué no?" — TODA la deuda de datos en una vista.
//
// SÓLO LECTURA. No escribe nada, no mueve nada. Junta lo que cada pieza ya sabe:
//   documentos  ← mapaDesdeDisco (lib/cobertura-disco.mjs: el armado vive UNA vez)
//   verificados ← resumen(estadoDeEntidad) sobre tarjeta/prestamo + lo NO cubrible
//   lectores    ← matrizDeCobertura(perfiles.json)
//   pendientes  ← surfacePendientes(data/pendientes.json)
//   boda        ← boda_pago (vencidos y sin-parsear)
//   documentos registrados ← leerDocumentosDeDisco (lib/documentos-disco.mjs): sin leer, vencidas
// y lo clasifica con lib/checklist.mjs (el guard: ciego ≠ verde).
//
// Uso: node scripts/checklist.mjs [--html [--abrir]] [--db <ruta>] [--raiz <ruta>] [--hoy YYYY-MM-DD]
//   --html → output/checklist.html: la misma foto, con casillas de NOTA PERSONAL
//   (localStorage) y comandos copiables. Marcar NO cambia la realidad: la página
//   confronta tus palomitas contra el estado derivado en cada regeneración.
// Salida leak-safe SIEMPRE: conteos, meses, etiquetas de campo. Ni un peso.
// Exit: 0 sin ✗ ni ? · 4 hay ✗ o ? (mismo contrato de alerta que calendario-pagos) · 2 uso
//
// NOTA (no derivado, dicho aparte al pie): los recibos de nómina AÚN no se ingieren.
// Diseño elegido: lector de CFDI XML (estructurado, sin OCR); PDF como fallback.

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { abrirLedgerLectura, tablaExiste, leerTarjetas, leerPrestamos, leerCuentas, leerGastosFijos, leerEventos, leerIngresos, leerPrestaciones, leerVerificaciones, leerBodaPagos, leerAserciones, movimientosPorEstado } from "./lib/ledger.mjs";
import { evaluarAserciones, clasificarParaBackfill } from "./lib/aserciones.mjs";
import { mapaDesdeDisco } from "./lib/cobertura-disco.mjs";
import { declararCobertura, pctTexto } from "./lib/cobertura-declarada.mjs";
import { indexar, resumenDeTodo } from "./lib/verificacion.mjs";
import { matrizDeCobertura } from "./lib/perfiles.mjs";
import { surfacePendientes } from "./lib/pendientes.mjs";
import { armarChecklist, SIMBOLO_NIVEL, lineasDeArreglo } from "./lib/checklist.mjs";
import { generarChecklistHtml } from "./lib/checklist-html.mjs";
import { evaluarFrescura, hashLibsHorneadas, LIBS_HORNEADAS } from "./lib/frescura-html.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { leerDocumentosDeDisco } from "./lib/documentos-disco.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ_DEFAULT = join(HERE, "..");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["abrir", "db", "hoy", "html", "raiz"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--html") out.html = true;
    else if (a === "--abrir") out.abrir = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`checklist: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`checklist: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const raiz = args.raiz || RAIZ_DEFAULT;
const HOY = args.hoy || hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(HOY)) { console.error("checklist: --hoy debe ser YYYY-MM-DD"); process.exit(2); }

// ── documentos ──
// El armado (caminar el árbol, hashear, medir la capa de texto, cruzar contra el ledger) vivía
// COPIADO acá y en cargar.mjs. Ahora sale de `lib/cobertura-disco.mjs`, que es esa misma
// derivación en un solo lugar: el tablero y la calculadora declaran cobertura por la misma
// función, y cuatro copias del mismo cruce no pueden decir cuatro números distintos.
// Si algo falla, el insumo queda null y se DICE (ciego ≠ verde).
let cobertura = null;
let coberturaHasta = null;
let coberturaLegibilidadMedida = false;
let enBandeja = null;
let docsEnDisco = null;
{
  const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), raiz);
  const mapa = mapaDesdeDisco({ raiz, dbPath, hoy: HOY, rutaRelativaA: raiz });
  coberturaHasta = mapa.hasta;
  if (mapa.cobertura) {
    cobertura = mapa.cobertura;
    coberturaLegibilidadMedida = mapa.legibilidadMedida;
    enBandeja = mapa.insumos.enBandeja;
    // P4 — los archivos EN DISCO (sha no ingerido) y de TEXTO (ingeribles por ingesta-pdf): el
    // checklist emitirá para cada uno el comando ejecutable con --institucion/--perfil derivados
    // de su carpeta. Los de imagen no van acá (necesitan OCR, no ingesta-pdf).
    docsEnDisco = mapa.insumos.archivos
      .filter((a) => !mapa.insumos.shasIngeridos.has(a.sha) && a.legible === "texto")
      .map((a) => ({ institucion: a.cuenta, periodo: a.periodo, ruta: a.ruta }));
  }
}

// ── verificación + boda (una sola apertura de db; fallo = insumo null, jamás verde) ──
let verificacion = null;
let boda = null;
try {
  const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), raiz);
  if (existsSync(dbPath)) {
    const db = abrirLedgerLectura(dbPath);
    const idx = indexar(leerVerificaciones(db));
    // SPEC-F1§B3: las cinco entidades verificables entran al resumen — cuenta/gasto_fijo/evento
    // ya no son "no-cubribles" (§B1/§B2 les dieron cobertura); el denominador crece.
    // SPEC-PL§E3 suma `ingreso`/`prestacion`: si acá no entraran, el % del checklist y el de
    // `verificar` dirían cosas distintas del mismo modelo, y dos números que se contradicen
    // valen menos que uno solo.
    verificacion = resumenDeTodo({
      tarjeta: leerTarjetas(db), prestamo: leerPrestamos(db), cuenta: leerCuentas(db),
      gasto_fijo: leerGastosFijos(db), evento: leerEventos(db),
      ingreso: leerIngresos(db), prestacion: leerPrestaciones(db),
    }, idx, HOY);
    if (tablaExiste(db, "boda_pago")) {
      const pagos = leerBodaPagos(db).filter((p) => p.restante_centavos > 0);
      boda = {
        pendientes: pagos.length,
        vencidos: pagos.filter((p) => p.fecha_estimada && p.fecha_estimada < HOY).length,
        sinParsear: pagos.filter((p) => p.regla_fecha === "sin-parsear").length,
      };
    }
  }
} catch { verificacion = null; boda = null; }

// ── lectores ──
let lectores = null;
try {
  const perfilesPath = join(raiz, "perfiles.json");
  if (existsSync(perfilesPath)) lectores = matrizDeCobertura(JSON.parse(readFileSync(perfilesPath, "utf8")));
} catch { lectores = null; }

// ── pendientes ──
let pendientes = null;
try {
  const pPath = rutaHogar(join("data", "pendientes.json"), raiz);
  pendientes = existsSync(pPath) ? surfacePendientes(JSON.parse(readFileSync(pPath, "utf8")), HOY) : [];
} catch { pendientes = null; }

// ── aserciones de saldo (SPEC-F1§A5): insumo ilegible ⇒ null ⇒ sin-datos (ciego ≠ verde) ──
let aserciones = null;
try {
  const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), raiz);
  if (existsSync(dbPath)) {
    const db = abrirLedgerLectura(dbPath);
    if (tablaExiste(db, "estado_cuenta")) {
      const ase = leerAserciones(db);
      const filas = evaluarAserciones(ase, movimientosPorEstado(db));
      const rotas = filas.filter((f) => [f.E1, f.E2, f.E3].some((e) => e.estado === "rota")).length;
      const { derivables, noDerivables } = clasificarParaBackfill(db);
      aserciones = { aserciones: ase.length, rotas, derivables: derivables.length, noDerivables: noDerivables.length };
    }
  }
} catch { aserciones = null; }

// ── frescura de la calculadora HTML (SPEC-DP§P5): se lee SÓLO el meta.json (jamás el HTML) y
// se compara su hash contra el de las libs horneadas EN DISCO. Cualquier fallo ⇒ insumo null
// (ciego ≠ verde). El hash se recalcula del disco: un meta con hash viejo no engaña. ──
let frescuraHtml = null;
try {
  const metaPath = rutaHogar(join("output", "escenarios-prestamo.meta.json"), raiz);
  const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, "utf8")) : null;
  let hashActual = null;
  try {
    const contenidos = {};
    for (const ruta of LIBS_HORNEADAS) contenidos[ruta] = readFileSync(join(raiz, "scripts", ruta), "utf8");
    hashActual = hashLibsHorneadas(contenidos);
  } catch { hashActual = null; }
  frescuraHtml = evaluarFrescura({ meta, hashActual });
} catch { frescuraHtml = null; }

// ── registro de documentos (SPEC-finanzas§documentos-2): el MISMO armado que `sh ops/documentos.sh`.
// Sin libro o cualquier fallo ⇒ null ⇒ sin-datos (ciego ≠ verde). ──
let documentos = null;
try {
  const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), raiz);
  documentos = leerDocumentosDeDisco({ raiz: rutaHogar(join("data", "documentos"), raiz), dbPath, hoy: HOY });
} catch { documentos = null; }

// ── clasificar e imprimir ──
// `aserciones` y `frescuraHtml` se pasan SIEMPRE (aunque null): así las secciones aparecen en
// el CLI. El test del guard central llama armarChecklist SIN esas claves y sigue viendo sus 5.
const check = armarChecklist({ hoy: HOY, cobertura, enBandeja, docsEnDisco, verificacion, lectores, pendientes, boda, aserciones, frescuraHtml, documentos });
if (!check.ok) { console.error(`checklist: ${check.motivo}`); process.exit(2); }

// La declaración de cobertura: la MISMA que rinden el tablero y la calculadora, desde el mismo
// mapa. El checklist ya listaba los huecos abajo, en su sección; lo que faltaba era el
// DENOMINADOR arriba — cuántos son en total, sobre qué meses y qué cuentas.
const declCobertura = declararCobertura({ cobertura, hasta: coberturaHasta, legibilidadMedida: coberturaLegibilidadMedida });

if (args.html) {
  const { writeFileSync, mkdirSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const salida = rutaHogar(join("output", "checklist.html"), raiz);
  tomarHogarParaEscribir([salida], "checklist.pagina", "checklist");
  mkdirSync(rutaHogar(join("output"), raiz), { recursive: true });
  writeFileSync(salida, generarChecklistHtml({ check, generadoEn: HOY, cobertura: declCobertura }));
  console.log(`checklist --html: escrito output/checklist.html (gitignored, sin red)`);
  console.log("  las casillas son notas TUYAS; el estado real solo cambia corriendo el comando y regenerando.");
  if (args.abrir) {
    const abridor = process.platform === "darwin" ? "open" : "xdg-open";
    try { execFileSync(abridor, [resolve(salida)], { stdio: "ignore" }); }
    catch { console.log(`  (no pude abrirlo solo; ábrelo a mano: ${salida})`); }
  }
  process.exit(0);
}

console.log(`checklist — qué está considerado y qué no, al ${HOY}`);
console.log(`  ${SIMBOLO_NIVEL.ok} en orden · ${SIMBOLO_NIVEL.atencion} atención · ${SIMBOLO_NIVEL.falta} falta · ${SIMBOLO_NIVEL["sin-datos"]} esa fuente no pudo mirarse (ciego ≠ verde)`);
console.log(`  ${declCobertura.frase}`);
for (const s of check.secciones) {
  console.log(`\n  ${s.nombre.toUpperCase()}`);
  for (const i of s.items) {
    console.log(`  ${SIMBOLO_NIVEL[i.nivel]} ${i.linea}`);
    for (const l of lineasDeArreglo(i.arreglo)) console.log(l);
  }
}
console.log(`\n  resumen: ${check.conteos.ok} ✓ · ${check.conteos.atencion} ⚠ · ${check.conteos.falta} ✗ · ${check.conteos["sin-datos"]} ?`);
console.log("\n  FUERA DEL CHECKLIST (todavía no es una fuente): recibos de nómina — diseño");
console.log("  elegido: CFDI XML (estructurado, calibra el neto solo); el titular busca los XML.");
if (check.todoVerde) { console.log("\n  ✓ nada pendiente de tu lado según las fuentes que sí pude mirar."); process.exit(0); }
process.exit(check.conteos.falta > 0 || check.conteos["sin-datos"] > 0 ? 4 : 0);
